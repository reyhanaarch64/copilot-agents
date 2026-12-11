'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCopilotConfig } = require('./copilot-config');

test('Copilot server uses a private localhost listener by default', () => {
  assert.deepEqual(loadCopilotConfig([], {}), { host: 'localhost', port: 7777, scope: 'root' });
});

test('CLI options override environment configuration', () => {
  assert.deepEqual(loadCopilotConfig(
    ['--host=127.0.0.1', '--port', '8123', '--scope=full'],
    { COPILOT_HOST: '0.0.0.0', COPILOT_PORT: '8080' }
  ), { host: '127.0.0.1', port: 8123, scope: 'full' });
});

test('invalid host, port, or scope is rejected', () => {
  for (const [argv, env] of [
    [[], { COPILOT_HOST: '' }],
    [[], { COPILOT_PORT: '0' }],
    [[], { COPILOT_HOST: 'invalid host' }],
    [['--port=65536'], {}],
    [['--port'], {}],
    [['--scope=anywhere'], {}]
  ]) {
    assert.throws(() => loadCopilotConfig(argv, env), Error);
  }
});
