'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const registerCopilotAuthRoutes = require('./auth');

function createRouteHarness(options = {}) {
  const routes = new Map();
  const defaultSettings = {
    language: 'auto',
    verbosity: 'balanced',
    instructions: '',
    approvalMode: 'manual',
    timeContext: false,
    autoCommandProfiles: ['inspection', 'checks'],
    maxBrowserTabs: 2
  };
  const app = {
    get: (route, handler) => routes.set('GET ' + route, handler),
    post: (route, handler) => routes.set('POST ' + route, handler),
    put: (route, handler) => routes.set('PUT ' + route, handler),
    delete: (route, handler) => routes.set('DELETE ' + route, handler)
  };
  const store = {
    settings: { ...defaultSettings, autoCommandProfiles: [...defaultSettings.autoCommandProfiles] },
    chats: [],
    copilotAccounts: [{
      id: 'primary', name: 'Akun utama', createdAt: 1, authenticated: true, login: 'user1'
    }],
    activeCopilotAccountId: 'primary'
  };
  const loginJobs = new Map();
  registerCopilotAuthRoutes(app, {
    wrap: handler => handler,
    HttpError: class HttpError extends Error {
      constructor(status, message) { super(message); this.status = status; }
    },
    scope: '/',
    getClient: options.getClient || (async () => ({
      getAuthStatus: async () => ({ isAuthenticated: true, login: 'user1', authType: 'user' })
    })),
    loginJobs,
    startLogin: accountId => ({ id: 'job-' + accountId, accountId, running: true }),
    enablePlaintextTokenStorage() {},
    store,
    SETTINGS_LANGUAGES: new Set(['auto', 'id', 'en']),
    SETTINGS_VERBOSITIES: new Set(['concise', 'balanced', 'detailed']),
    MAX_CUSTOM_INSTRUCTIONS: 12000,
    DEFAULT_SETTINGS: defaultSettings,
    AUTO_COMMAND_PROFILES: new Set(['inspection', 'checks']),
    sessions: new Map(),
    saveStore() {},
    refreshClientAfterLogin: options.refreshClientAfterLogin || (async () => ({})),
    beginSessionConfigChange() { return () => {}; },
    createCopilotAccount: name => ({ id: 'a'.repeat(24), name, createdAt: 2 }),
    removeCopilotAccount: id => ({ removed: true, id }),
    cancelLogin: id => ({ id, cancelled: true, running: false, done: true }),
    activateCopilotAccount: async id => {
      store.activeCopilotAccountId = id;
      return { activeAccountId: id };
    },
    assertNoRunningLogin() {},
    MAX_COPILOT_ACCOUNTS: 10
  });
  routes.loginJobs = loginJobs;
  routes.store = store;
  return routes;
}

function responseHarness() {
  const response = { statusCode: 200, headers: {} };
  return {
    response,
    status(code) { response.statusCode = code; return this; },
    json(value) { response.body = value; },
    type(value) { response.contentType = value; return this; },
    set(headers) { Object.assign(response.headers, headers); return this; },
    removeHeader(name) { response.removedHeader = name; },
    send(value) { response.body = value; }
  };
}

test('serves HTML previews with a single-use sandboxed CSP ticket', async () => {
  const routes = createRouteHarness();
  const createRes = responseHarness();
  await routes.get('POST /api/copilot/previews')({
    body: { html: '<!doctype html><p>isolated</p>' }
  }, createRes, error => { throw error; });
  assert.match(createRes.response.body.url, /^\/copilot-preview\/[a-f0-9]{32}$/);

  const id = createRes.response.body.url.split('/').pop();
  const frameRes = responseHarness();
  await routes.get('GET /copilot-preview/:id')({ params: { id } }, frameRes, error => { throw error; });
  assert.equal(frameRes.response.body, '<!doctype html><p>isolated</p>');
  assert.equal(frameRes.response.removedHeader, 'X-Frame-Options');
  assert.equal(frameRes.response.headers['Cache-Control'], 'no-store');
  assert.match(frameRes.response.headers['Content-Security-Policy'], /connect-src 'none'/);
  assert.match(frameRes.response.headers['Content-Security-Policy'], /sandbox allow-scripts/);
  assert.match(frameRes.response.headers['Content-Security-Policy'], /frame-ancestors 'self'/);

  const replayRes = responseHarness();
  await routes.get('GET /copilot-preview/:id')({ params: { id } }, replayRes, error => { throw error; });
  assert.equal(replayRes.response.statusCode, 404);
});

test('exposes account labels without auth material and reports the active account', async () => {
  const routes = createRouteHarness();
  const res = responseHarness();
  await routes.get('GET /api/copilot/status')({}, res);
  assert.equal(res.response.body.activeAccountId, 'primary');
  assert.equal(res.response.body.accounts[0].login, 'user1');
  assert.equal('token' in res.response.body.accounts[0], false);
  assert.equal(res.response.body.maxAccounts, 10);
});

test('requires plaintext consent to add an account and supports explicit switching', async () => {
  const routes = createRouteHarness();
  await assert.rejects(routes.get('POST /api/copilot/accounts')({
    body: { name: 'Akun kedua' }
  }, responseHarness()), error => error.status === 400);

  const addRes = responseHarness();
  await routes.get('POST /api/copilot/accounts')({
    body: { name: 'Akun kedua', allowPlaintext: true }
  }, addRes);
  assert.equal(addRes.response.statusCode, 202);
  assert.equal(addRes.response.body.account.name, 'Akun kedua');
  assert.equal(addRes.response.body.id, 'job-' + 'a'.repeat(24));

  const switchRes = responseHarness();
  await routes.get('PUT /api/copilot/accounts/active')({
    body: { accountId: 'a'.repeat(24) }
  }, switchRes);
  assert.equal(switchRes.response.body.activeAccountId, 'a'.repeat(24));
});

test('cancels the requested device login job', async () => {
  const routes = createRouteHarness();
  const res = responseHarness();
  await routes.get('DELETE /api/copilot/login/:id')({ params: { id: 'login-job' } }, res);
  assert.deepEqual(res.response.body, {
    id: 'login-job', cancelled: true, running: false, done: true
  });
});

test('refreshes auth status after a completed login when the UI reconnects', async () => {
  const routes = createRouteHarness({
    getClient: async () => ({
      getAuthStatus: async () => ({ isAuthenticated: false, login: null })
    }),
    refreshClientAfterLogin: async () => ({
      getAuthStatus: async () => ({ isAuthenticated: true, login: 'signed-in-user', authType: 'user' })
    })
  });
  routes.loginJobs.set('completed-login', {
    id: 'completed-login', accountId: 'primary', running: false, done: true, exitCode: 0
  });
  const res = responseHarness();
  await routes.get('GET /api/copilot/status')({}, res);
  assert.equal(res.response.body.authenticated, true);
  assert.equal(res.response.body.login, 'signed-in-user');
  assert.equal(res.response.body.loginFlow, null);
  assert.equal(routes.store.copilotAccounts[0].authenticated, true);
});

test('settings accept only unique supported auto command profiles', async () => {
  const invalidRoutes = createRouteHarness();
  const invalid = invalidRoutes.get('PUT /api/copilot/settings');
  await assert.rejects(invalid({
    body: {
      language: 'auto',
      verbosity: 'balanced',
      instructions: '',
      approvalMode: 'manual',
      timeContext: false,
      autoCommandProfiles: ['shell'],
      maxBrowserTabs: 2
    }
  }, responseHarness()), error => error.status === 400);
  await assert.rejects(invalid({
    body: {
      language: 'auto',
      verbosity: 'balanced',
      instructions: '',
      approvalMode: 'manual',
      timeContext: false,
      autoCommandProfiles: ['inspection', 'inspection'],
      maxBrowserTabs: 2
    }
  }, responseHarness()), error => error.status === 400);

  const routes = createRouteHarness();
  const res = responseHarness();
  await routes.get('PUT /api/copilot/settings')({
    body: {
      language: 'auto',
      verbosity: 'balanced',
      instructions: '',
      approvalMode: 'manual',
      timeContext: false,
      autoCommandProfiles: ['inspection'],
      maxBrowserTabs: 3
    }
  }, res);
  assert.deepEqual(res.response.body.settings.autoCommandProfiles, ['inspection']);
  assert.equal(res.response.body.settings.maxBrowserTabs, 3);
});
