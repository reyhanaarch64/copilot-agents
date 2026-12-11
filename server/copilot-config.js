'use strict';

const net = require('node:net');

function option(argv, name) {
  const prefix = name + '=';
  const inline = argv.find(value => value.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = argv.indexOf(name);
  return index >= 0 ? (argv[index + 1] || '') : undefined;
}

function loadCopilotConfig(argv = process.argv.slice(2), env = process.env) {
  const host = option(argv, '--host') ?? env.COPILOT_HOST ?? 'localhost';
  const rawPort = option(argv, '--port') ?? env.COPILOT_PORT ?? '7777';
  const port = Number(rawPort);
  const scope = option(argv, '--scope') ?? 'root';

  const hostname = typeof host === 'string' ? host.trim() : '';
  const validHostname = hostname.length <= 253 && hostname.split('.').every(label =>
    label.length > 0 && label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)
  );
  if (!hostname || (net.isIP(hostname) === 0 && !validHostname)) {
    throw new Error('COPILOT_HOST harus berupa hostname atau alamat IP yang valid');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('COPILOT_PORT harus berupa angka antara 1 dan 65535');
  }
  if (!['root', 'full'].includes(scope)) {
    throw new Error('--scope harus bernilai root atau full');
  }

  return Object.freeze({ host: hostname, port, scope });
}

module.exports = { loadCopilotConfig };
