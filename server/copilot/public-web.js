'use strict';

const dns = require('node:dns').promises;
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');

const MAX_REDIRECTS = 4;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_PUBLIC_FETCH_BYTES = 2 * 1024 * 1024;

function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const octets = address.split('.').map(Number);
    const [a, b] = octets;
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0) ||
      (a === 255 && b === 255)
    );
  }
  if (family !== 6 || address.includes('%')) return false;
  const first = Number.parseInt(address.split(':')[0], 16);
  if (!Number.isInteger(first) || first < 0x2001 || first > 0x3fff) return false;
  if (first === 0x2001 && /^2001:(?:0|db8|0[1-9a-f]|01[0-9a-f])(?::|$)/i.test(address)) return false;
  if (first === 0x2002 || first === 0x3fff) return false;
  return true;
}

function normalizePublicUrl(input) {
  let url;
  try { url = new URL(input); }
  catch { throw new Error('URL web tidak valid'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      (url.port && url.port !== '80' && url.port !== '443') ||
      (url.protocol === 'https:' && url.port === '80') ||
      (url.protocol === 'http:' && url.port === '443')) {
    throw new Error('hanya URL web publik HTTP/HTTPS standar yang didukung');
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') ||
      host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('host lokal tidak dapat diakses melalui web');
  }
  if (net.isIP(host) && !isPublicAddress(host)) {
    throw new Error('alamat IP privat tidak dapat diakses melalui web');
  }
  url.hash = '';
  return url;
}

async function resolvePublicAddresses(hostname) {
  if (net.isIP(hostname)) return [{ address: hostname, family: net.isIP(hostname) }];
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records.length || records.some(record => !isPublicAddress(record.address))) {
    throw new Error('host web tidak mengarah hanya ke alamat IP publik');
  }
  return records;
}

function requestOnce(url, addresses, maxBytes) {
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      error ? reject(error) : resolve(value);
    };
    const options = {
      protocol: url.protocol,
      hostname: url.hostname.replace(/^\[|\]$/g, ''),
      port: url.port || undefined,
      path: url.pathname + url.search,
      method: 'GET',
      headers: {
        'user-agent': 'CopilotAgents/1.0 (+safe public fetch)',
        accept: 'text/html, text/plain, application/xhtml+xml, image/png, image/jpeg, image/gif, image/webp, image/avif, image/x-icon, image/vnd.microsoft.icon, video/mp4, video/webm, video/ogg, video/quicktime',
        'accept-encoding': 'identity'
      },
      lookup(hostname, lookupOptions, callback) {
        const selected = addresses[0];
        if (lookupOptions && lookupOptions.all) callback(null, addresses);
        else callback(null, selected.address, selected.family);
      }
    };
    const request = transport.request(options, response => {
      const status = response.statusCode || 0;
      const location = response.headers.location;
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        response.resume();
        finish(null, { status, location, headers: response.headers, body: Buffer.alloc(0) });
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) {
          request.destroy(new Error('respons web melewati batas ukuran'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => finish(null, {
        status,
        headers: response.headers,
        body: Buffer.concat(chunks)
      }));
      response.on('error', error => finish(error));
    });
    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error('request web timeout')));
    request.on('error', error => finish(error));
    request.end();
  });
}

async function safeFetch(input, options = {}) {
  const maxBytes = options.maxBytes || MAX_PUBLIC_FETCH_BYTES;
  let currentUrl = normalizePublicUrl(input);
  if (options.httpsOnly && currentUrl.protocol !== 'https:') {
    throw new Error('media remote hanya mendukung URL HTTPS');
  }
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
    const addresses = await resolvePublicAddresses(currentUrl.hostname.replace(/^\[|\]$/g, ''));
    const response = await requestOnce(currentUrl, addresses, maxBytes);
    if (![301, 302, 303, 307, 308].includes(response.status)) {
      return {
        url: currentUrl.href,
        status: response.status,
        contentType: String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase(),
        body: response.body
      };
    }
    if (!response.location || redirect === MAX_REDIRECTS) {
      throw new Error('terlalu banyak redirect saat mengambil halaman web');
    }
    currentUrl = normalizePublicUrl(new URL(response.location, currentUrl).href);
    if (options.httpsOnly && currentUrl.protocol !== 'https:') {
      throw new Error('redirect media remote harus tetap memakai HTTPS');
    }
  }
  throw new Error('redirect halaman web tidak valid');
}

module.exports = { isPublicAddress, normalizePublicUrl, safeFetch };
