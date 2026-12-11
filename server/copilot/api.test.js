'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const test = require('node:test');
const { createCopilotApi } = require('../../copilot');

function createHarness(options = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-api-test-'));
  const { initialState, ...apiOptions } = options;
  if (initialState) {
    fs.writeFileSync(path.join(dataDir, 'copilot-state.json'), JSON.stringify(initialState));
  }
  const routes = new Map();
  const app = new Proxy({}, {
    get(target, method) {
      return (route, handler) => routes.set(method.toUpperCase() + ' ' + route, handler);
    }
  });
  class HttpError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  const api = createCopilotApi(app, {
    wrap: handler => handler,
    HttpError,
    guard: async value => value,
    scope: dataDir,
    block: dataDir,
    validName: name => name,
    dropPublicUnder() {},
    tickets: new Map(),
    TICKET_MS: 60_000,
    dataDir,
    ...apiOptions
  });
  return { api, routes, dataDir };
}

function responseHarness() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; }
  };
}

test('registers account routes during Copilot API initialization', async () => {
  const { api, routes, dataDir } = createHarness();
  try {
    assert.equal(typeof routes.get('POST /api/copilot/accounts'), 'function');
    assert.equal(typeof routes.get('PUT /api/copilot/accounts/active'), 'function');
    assert.equal(typeof routes.get('DELETE /api/copilot/accounts/:id'), 'function');
    assert.equal(typeof routes.get('DELETE /api/copilot/login/:id'), 'function');
  } finally {
    await api.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('starts the Copilot runtime in the selected account home', async () => {
  const secondId = 'a'.repeat(24);
  let clientOptions;
  const { api, routes, dataDir } = createHarness({
    initialState: {
      copilotAccounts: [
        { id: 'primary', name: 'Akun utama', createdAt: 1, authenticated: true, login: 'first' },
        { id: secondId, name: 'Akun kedua', createdAt: 2, authenticated: false, login: null }
      ],
      activeCopilotAccountId: secondId
    },
    CopilotClient: class {
      constructor(options) { clientOptions = options; }
      async start() {}
      async stop() {}
      async getAuthStatus() { return { isAuthenticated: false }; }
    }
  });
  try {
    const response = responseHarness();
    await routes.get('GET /api/copilot/status')({}, response);
    assert.equal(response.body.activeAccountId, secondId);
    assert.equal(clientOptions.baseDirectory, path.join(dataDir, 'accounts', secondId));
  } finally {
    await api.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('enables incremental assistant streaming for new chat sessions', async () => {
  let sessionOptions;
  const session = new EventEmitter();
  session.disconnect = async () => {};
  const { api, routes, dataDir } = createHarness({
    CopilotClient: class {
      async start() {}
      async stop() {}
      async getAuthStatus() { return { isAuthenticated: true }; }
      async createSession(options) {
        sessionOptions = options;
        return session;
      }
    }
  });
  try {
    const response = responseHarness();
    await routes.get('POST /api/copilot/chats')({}, response);
    assert.equal(response.statusCode, 201);
    assert.equal(sessionOptions.streaming, true);
  } finally {
    await api.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('keeps assistant replies in separate turns when the SDK reuses a turn id', async () => {
  let responseNumber = 0;
  const session = new EventEmitter();
  session.disconnect = async () => {};
  session.send = async () => {
    responseNumber++;
    const content = 'jawaban ' + responseNumber;
    session.emit('assistant.message_delta', {
      data: { deltaContent: content, turnId: 'sdk-reused-turn' }
    });
    session.emit('assistant.message', {
      data: { content, turnId: 'sdk-reused-turn', messageId: 'message-' + responseNumber }
    });
    session.emit('session.idle', { data: {} });
    await new Promise(resolve => setImmediate(resolve));
  };
  const { api, routes, dataDir } = createHarness({
    CopilotClient: class {
      async start() {}
      async stop() {}
      async getAuthStatus() { return { isAuthenticated: true }; }
      async createSession() { return session; }
      async deleteSession() {}
    }
  });
  try {
    const createResponse = responseHarness();
    await routes.get('POST /api/copilot/chats')({}, createResponse);
    const chatId = createResponse.body.id;
    for (const message of ['halo', 'jalankan ls']) {
      const messageResponse = responseHarness();
      await routes.get('POST /api/copilot/chats/:id/messages')({
        params: { id: chatId },
        body: { message }
      }, messageResponse);
      assert.equal(messageResponse.statusCode, 202);
    }

    const chatResponse = responseHarness();
    await routes.get('GET /api/copilot/chats/:id')({ params: { id: chatId } }, chatResponse);
    assert.deepEqual(chatResponse.body.uiMessages.map(item => item.role), [
      'user', 'assistant', 'user', 'assistant'
    ]);
    assert.deepEqual(chatResponse.body.uiMessages.map(item => item.parts[0].text), [
      'halo', 'jawaban 1', 'jalankan ls', 'jawaban 2'
    ]);
    assert.notEqual(
      chatResponse.body.uiMessages[1].turnId,
      chatResponse.body.uiMessages[3].turnId
    );
  } finally {
    await api.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('continues a chat under another account with its saved conversation context', async () => {
  const secondId = 'c'.repeat(24);
  const sessions = [];
  class FakeSession extends EventEmitter {
    constructor(home, config) {
      super();
      this.home = home;
      this.config = config;
      this.prompts = [];
    }
    async send({ prompt }) {
      this.prompts.push(prompt);
      if (prompt.includes('pesan dari akun pertama')) {
        this.emit('assistant.message', {
          data: { content: 'jawaban lama', turnId: 'turn-lama', messageId: 'message-lama' }
        });
        this.emit('session.idle', { data: {} });
        await new Promise(resolve => setImmediate(resolve));
      }
    }
    async disconnect() {}
  }
  const { api, routes, dataDir } = createHarness({
    initialState: {
      copilotAccounts: [
        { id: 'primary', name: 'Akun utama', createdAt: 1, authenticated: true, login: 'user1' },
        { id: secondId, name: 'Akun kedua', createdAt: 2, authenticated: true, login: 'user2' }
      ],
      activeCopilotAccountId: 'primary'
    },
    CopilotClient: class {
      constructor(options) { this.home = options.baseDirectory; }
      async start() {}
      async stop() {}
      async getAuthStatus() { return { isAuthenticated: true, login: this.home }; }
      async createSession(config) {
        const session = new FakeSession(this.home, config);
        sessions.push(session);
        return session;
      }
      async resumeSession(sessionId, config) {
        const session = new FakeSession(this.home, { ...config, sessionId });
        sessions.push(session);
        return session;
      }
      async deleteSession() {}
    }
  });
  try {
    const createResponse = responseHarness();
    await routes.get('POST /api/copilot/chats')({}, createResponse);
    const chatId = createResponse.body.id;
    const firstMessageResponse = responseHarness();
    await routes.get('POST /api/copilot/chats/:id/messages')({
      params: { id: chatId },
      body: { message: 'pesan dari akun pertama' }
    }, firstMessageResponse);
    assert.equal(firstMessageResponse.statusCode, 202);

    const switchResponse = responseHarness();
    await routes.get('PUT /api/copilot/accounts/active')({
      body: { accountId: secondId }
    }, switchResponse);
    assert.equal(switchResponse.body.activeAccountId, secondId);

    const nextMessageResponse = responseHarness();
    await routes.get('POST /api/copilot/chats/:id/messages')({
      params: { id: chatId },
      body: { message: 'lanjutkan percakapan ini' }
    }, nextMessageResponse);
    assert.equal(nextMessageResponse.statusCode, 202);
    assert.equal(sessions.length, 2);
    assert.equal(sessions[1].home, path.join(dataDir, 'accounts', secondId));
    assert.notEqual(sessions[1].config.sessionId, sessions[0].config.sessionId);
    assert.match(sessions[1].prompts[0], /pesan dari akun pertama/);
    assert.match(sessions[1].prompts[0], /jawaban lama/);
    assert.match(sessions[1].prompts[0], /lanjutkan percakapan ini/);
  } finally {
    await api.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('cancels a running device-code login and reports the completed cancellation', async () => {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  const signals = [];
  child.kill = signal => {
    signals.push(signal);
    if (signal === 'SIGTERM') setImmediate(() => child.emit('close', null, signal));
    return true;
  };
  const { api, routes, dataDir } = createHarness({ spawnLogin: () => child });
  try {
    const startResponse = responseHarness();
    await routes.get('POST /api/copilot/accounts')({
      body: { name: 'Akun kedua', allowPlaintext: true }
    }, startResponse);
    assert.equal(startResponse.statusCode, 202);

    const cancelResponse = responseHarness();
    await routes.get('DELETE /api/copilot/login/:id')({
      params: { id: startResponse.body.id }
    }, cancelResponse);
    assert.equal(cancelResponse.body.cancelled, true);
    assert.equal(cancelResponse.body.running, true);
    assert.deepEqual(signals, ['SIGTERM']);

    await new Promise(resolve => setImmediate(resolve));
    const pollResponse = responseHarness();
    await routes.get('GET /api/copilot/login/:id')({
      params: { id: startResponse.body.id },
      query: { after: '0' }
    }, pollResponse);
    assert.equal(pollResponse.body.done, true);
    assert.equal(pollResponse.body.cancelled, true);
    assert.equal(pollResponse.body.authenticated, false);
  } finally {
    await api.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('stores plaintext consent in the same private home used by the account login', async () => {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = signal => {
    child.emit('close', null, signal);
    return true;
  };
  let loginOptions;
  const { api, routes, dataDir } = createHarness({
    spawnLogin: (command, args, options) => {
      loginOptions = options;
      return child;
    }
  });
  try {
    const response = responseHarness();
    await routes.get('POST /api/copilot/accounts')({
      body: { name: 'Akun kedua', allowPlaintext: true }
    }, response);
    const accountHome = path.join(dataDir, 'accounts', response.body.account.id);
    const settingsPath = path.join(accountHome, 'settings.json');
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));

    assert.equal(settings.storeTokenPlaintext, true);
    assert.equal(loginOptions.env.COPILOT_HOME, accountHome);
    assert.equal(fs.existsSync(path.join(dataDir, 'settings.json')), false);
    assert.equal(fs.statSync(accountHome).mode & 0o777, 0o700);
    assert.equal(fs.statSync(settingsPath).mode & 0o777, 0o600);
  } finally {
    await api.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('removes an active secondary account and falls back to the primary account', async () => {
  const secondId = 'b'.repeat(24);
  const { api, routes, dataDir } = createHarness({
    initialState: {
      copilotAccounts: [
        { id: 'primary', name: 'Akun utama', createdAt: 1, authenticated: true, login: 'first' },
        { id: secondId, name: 'Akun kedua', createdAt: 2, authenticated: false, login: null }
      ],
      activeCopilotAccountId: secondId
    }
  });
  const accountHome = path.join(dataDir, 'accounts', secondId);
  fs.mkdirSync(accountHome, { recursive: true });
  fs.writeFileSync(path.join(accountHome, 'config.json'), 'account data');
  try {
    const response = responseHarness();
    await routes.get('DELETE /api/copilot/accounts/:id')({
      params: { id: secondId }
    }, response);
    assert.deepEqual(response.body, { removed: true, activeAccountId: 'primary' });
    assert.equal(fs.existsSync(accountHome), false);
  } finally {
    await api.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
