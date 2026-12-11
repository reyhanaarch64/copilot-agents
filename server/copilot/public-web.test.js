'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { isPublicAddress, normalizePublicUrl, safeFetch } = require('./public-web');
const { createBrowserService, validateBrowserUrl } = require('./browser');

test('allows public web URLs and rejects private or non-web destinations', async () => {
  assert.equal(normalizePublicUrl('https://example.com/article#section').href, 'https://example.com/article');
  for (const address of [
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.1.1/',
    'http://[::1]/',
    'file:///etc/passwd',
    'https://user:pass@example.com/'
  ]) {
    assert.throws(() => normalizePublicUrl(address));
  }
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('10.0.0.1'), false);
  assert.equal(isPublicAddress('2001:4860:4860::8888'), true);
  assert.equal(isPublicAddress('fd00::1'), false);
  await assert.rejects(safeFetch('http://cdn.example/image.png', { httpsOnly: true }), /HTTPS/);
});

test('browser URL validation rejects hosts resolving to private addresses', async () => {
  await assert.rejects(
    validateBrowserUrl('https://public.example/', async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 }
    ]),
    /alamat IP publik/
  );
  assert.equal(
    (await validateBrowserUrl('https://public.example/', async () => [
      { address: '93.184.216.34', family: 4 }
    ])).hostname,
    'public.example'
  );
});

function createBrowserHarness() {
  const context = new EventEmitter();
  context.route = async () => {};
  context.routeWebSocket = async () => {};
  context.newPage = async () => {
    const page = new EventEmitter();
    let closed = false;
    let currentUrl = 'about:blank';
    page.setDefaultTimeout = () => {};
    page.isClosed = () => closed;
    page.close = async () => {
      closed = true;
      page.emit('close');
    };
    page.goto = async url => {
      currentUrl = url;
      return { status: () => 200 };
    };
    page.url = () => currentUrl;
    page.title = async () => 'Example';
    page.locator = () => ({
      first() { return this; },
      click: async () => {},
      fill: async () => {},
      innerText: async () => 'Example page'
    });
    page.keyboard = { press: async () => {} };
    context.emit('page', page);
    return page;
  };
  context.close = async () => context.emit('close');
  const chromium = {
    async launch() {
      return {
        async newContext() { return context; },
        async close() {}
      };
    }
  };
  return { chromium };
}

test('browser service enforces tab limits and requires approval for page actions', async () => {
  const { chromium } = createBrowserHarness();
  const requests = [];
  const service = createBrowserService({
    chromium,
    getMaxTabs: () => 1,
    async requestApproval(chat, request) {
      requests.push({ chatId: chat.id, ...request });
      return false;
    }
  });
  const chat = { id: 'chat-1' };
  const opened = JSON.parse(await service.run(chat, { action: 'open', url: 'https://8.8.8.8/' }, 'tool-1'));
  assert.equal(opened.title, 'Example');
  assert.equal(opened.status, 200);
  await assert.rejects(
    service.run(chat, { action: 'open', url: 'https://8.8.8.8/' }, 'tool-2'),
    /batas tab browser/
  );
  await assert.rejects(
    service.run(chat, { action: 'click', tabId: opened.id, selector: 'button' }, 'tool-3'),
    /ditolak atau tidak dikonfirmasi/
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].chatId, chat.id);
  assert.equal(requests[0].action, 'click');
  await service.close();
});
