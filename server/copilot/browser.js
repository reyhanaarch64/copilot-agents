'use strict';

const crypto = require('node:crypto');
const dns = require('node:dns').promises;
const net = require('node:net');
const { isPublicAddress, normalizePublicUrl } = require('./public-web');

const MAX_PAGE_TEXT = 14000;
const MAX_SCREENSHOT_BYTES = 180 * 1024;
const ACTION_TIMEOUT_MS = 10000;
const SAFE_KEYS = new Set([
  'Enter', 'Tab', 'Escape', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Home', 'End', 'PageUp', 'PageDown', 'Backspace', 'Delete'
]);

async function validateBrowserUrl(input, resolveAddresses = hostname => dns.lookup(hostname, { all: true, verbatim: true })) {
  const url = normalizePublicUrl(input);
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const family = net.isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await resolveAddresses(hostname);
  if (!addresses.length || addresses.some(record => !isPublicAddress(record.address))) {
    throw new Error('browser hanya boleh membuka host yang mengarah ke alamat IP publik');
  }
  return url;
}

function createBrowserService({ chromium, requestApproval, getMaxTabs }) {
  const contexts = new Map();
  const contextPromises = new Map();
  const tabs = new Map();
  let browserPromise = null;
  let pendingTabs = 0;

  async function getBrowser() {
    if (!browserPromise) {
      browserPromise = chromium.launch({
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-webrtc',
          '--disable-features=WebRtcHideLocalIpsWithMdns'
        ]
      }).catch(error => {
        browserPromise = null;
        throw error;
      });
    }
    return browserPromise;
  }

  function limit() {
    return Number.isInteger(getMaxTabs()) ? getMaxTabs() : 2;
  }

  function trackPage(chatId, context, page) {
    if ([...tabs.values()].some(tab => tab.page === page)) return;
    if (tabs.size >= limit()) {
      page.close().catch(() => {});
      return;
    }
    const id = crypto.randomBytes(8).toString('hex');
    page.setDefaultTimeout(ACTION_TIMEOUT_MS);
    tabs.set(id, { id, chatId, context, page });
    page.on('close', () => tabs.delete(id));
  }

  async function getContext(chatId) {
    const context = contexts.get(chatId);
    if (context) return context;
    let creation = contextPromises.get(chatId);
    if (!creation) {
      creation = (async () => {
        const browser = await getBrowser();
        const newContext = await browser.newContext({
          acceptDownloads: false,
          permissions: [],
          serviceWorkers: 'block',
          viewport: { width: 1100, height: 760 }
        });
        try {
          newContext.on('page', page => trackPage(chatId, newContext, page));
          newContext.on('close', () => {
            if (contexts.get(chatId) === newContext) contexts.delete(chatId);
          });
          await newContext.route('**/*', async route => {
            const requestUrl = route.request().url();
            if (/^(?:data|blob|about):/i.test(requestUrl)) {
              await route.continue();
              return;
            }
            try {
              await validateBrowserUrl(requestUrl);
              await route.continue();
            } catch {
              await route.abort('blockedbyclient');
            }
          });
          if (typeof newContext.routeWebSocket === 'function') {
            await newContext.routeWebSocket('**/*', socket => socket.close());
          }
          contexts.set(chatId, newContext);
          return newContext;
        } catch (error) {
          try { await newContext.close(); }
          catch (cleanupError) {
            console.error('[copilot] gagal menutup context setelah inisialisasi browser gagal', cleanupError);
          }
          throw error;
        }
      })();
      contextPromises.set(chatId, creation);
    }
    try {
      return await creation;
    } finally {
      if (contextPromises.get(chatId) === creation) contextPromises.delete(chatId);
    }
  }

  function getTab(chatId, tabId) {
    const tab = tabs.get(tabId);
    if (!tab || tab.chatId !== chatId || tab.page.isClosed()) {
      throw new Error('tab browser tidak ditemukan atau sudah ditutup');
    }
    return tab;
  }

  async function navigate(page, input) {
    const url = await validateBrowserUrl(input);
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 20000 });
    return {
      url: page.url(),
      title: (await page.title()).slice(0, 300),
      status: response ? response.status() : null
    };
  }

  async function approveAction(chat, toolCallId, action, summary, url) {
    const allowed = await requestApproval(chat, {
      toolCallId,
      action,
      summary: String(summary).slice(0, 500),
      url: String(url || '').slice(0, 2048)
    });
    if (!allowed) throw new Error('aksi browser ditolak atau tidak dikonfirmasi');
  }

  async function run(chat, input, toolCallId) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new Error('instruksi browser tidak valid');
    }
    const action = input.action;
    if (!['open', 'tabs', 'inspect', 'screenshot', 'navigate', 'click', 'fill', 'press', 'close'].includes(action)) {
      throw new Error('aksi browser tidak didukung');
    }

    if (action === 'tabs') {
      const current = [...tabs.values()].filter(tab => tab.chatId === chat.id && !tab.page.isClosed());
      return JSON.stringify(await Promise.all(current.map(async tab => ({
        id: tab.id,
        url: tab.page.url(),
        title: (await tab.page.title()).slice(0, 300)
      }))));
    }

    if (action === 'open') {
      await validateBrowserUrl(input.url);
      if (tabs.size + pendingTabs >= limit()) {
        throw new Error('batas tab browser tercapai (' + limit() + '); tutup tab dulu atau ubah pengaturan');
      }
      pendingTabs++;
      try {
        const context = await getContext(chat.id);
        const page = await context.newPage();
        trackPage(chat.id, context, page);
        const tab = [...tabs.values()].find(item => item.page === page);
        if (!tab) throw new Error('tab baru melewati batas jumlah tab browser');
        return JSON.stringify({ id: tab.id, ...(await navigate(page, input.url)) });
      } finally {
        pendingTabs--;
      }
    }

    const tab = getTab(chat.id, input.tabId);
    if (action === 'close') {
      await tab.page.close();
      return JSON.stringify({ closed: true, tabId: tab.id });
    }
    if (action === 'navigate') {
      return JSON.stringify(await navigate(tab.page, input.url));
    }
    if (action === 'inspect') {
      const title = await tab.page.title();
      const text = await tab.page.locator('body').innerText({ timeout: ACTION_TIMEOUT_MS });
      return JSON.stringify({
        url: tab.page.url(),
        title: title.slice(0, 300),
        text: text.slice(0, MAX_PAGE_TEXT),
        truncated: text.length > MAX_PAGE_TEXT
      });
    }
    if (action === 'screenshot') {
      const image = await tab.page.screenshot({ type: 'jpeg', quality: 48, animations: 'disabled' });
      if (image.length > MAX_SCREENSHOT_BYTES) {
        throw new Error('screenshot terlalu besar untuk dikirim ke Copilot');
      }
      return {
        textResultForLlm: JSON.stringify({ url: tab.page.url(), title: await tab.page.title() }),
        binaryResultsForLlm: [{
          data: image.toString('base64'),
          mimeType: 'image/jpeg',
          type: 'image',
          description: 'Screenshot tab browser'
        }],
        resultType: 'success'
      };
    }

    if (action === 'click') {
      if (typeof input.selector !== 'string' || !input.selector.trim() || input.selector.length > 500) {
        throw new Error('selector browser tidak valid');
      }
      await approveAction(chat, toolCallId, action, 'klik elemen ' + input.selector, tab.page.url());
      await tab.page.locator(input.selector).first().click({ timeout: ACTION_TIMEOUT_MS });
    } else if (action === 'fill') {
      if (typeof input.selector !== 'string' || !input.selector.trim() || input.selector.length > 500 ||
          typeof input.text !== 'string' || input.text.length > 4000) {
        throw new Error('selector atau teks input browser tidak valid');
      }
      await approveAction(
        chat, toolCallId, action,
        'isi elemen ' + input.selector + ' (' + input.text.length + ' karakter)',
        tab.page.url()
      );
      await tab.page.locator(input.selector).first().fill(input.text, { timeout: ACTION_TIMEOUT_MS });
    } else if (action === 'press') {
      if (typeof input.key !== 'string' || !SAFE_KEYS.has(input.key)) {
        throw new Error('tombol browser tidak diizinkan');
      }
      await approveAction(chat, toolCallId, action, 'tekan tombol ' + input.key, tab.page.url());
      await tab.page.keyboard.press(input.key);
    }

    return JSON.stringify({
      action,
      url: tab.page.url(),
      title: (await tab.page.title()).slice(0, 300),
      text: (await tab.page.locator('body').innerText({ timeout: ACTION_TIMEOUT_MS })).slice(0, 4000)
    });
  }

  async function closeChat(chatId) {
    const context = contexts.get(chatId);
    if (!context) return;
    await context.close();
    contexts.delete(chatId);
    for (const [id, tab] of tabs) if (tab.chatId === chatId) tabs.delete(id);
  }

  async function close() {
    for (const context of contexts.values()) await context.close();
    contexts.clear();
    tabs.clear();
    if (browserPromise) {
      const browser = await browserPromise;
      browserPromise = null;
      await browser.close();
    }
  }

  return { run, closeChat, close };
}

module.exports = { createBrowserService, validateBrowserUrl };
