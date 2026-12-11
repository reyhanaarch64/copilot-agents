'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { prepareCopilotHome } = require('./home');

test('moves the existing data home and app token into the unified private home', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-home-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const homeDir = path.join(root, '.copilot-agents');
  const legacyDataDir = path.join(root, '.vpsacc-copilot-standalone');
  const legacyTokenPath = path.join(root, 'project', 'token.txt');
  fs.mkdirSync(path.join(legacyDataDir, 'accounts'), { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.join(legacyDataDir, 'chats'), { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.dirname(legacyTokenPath), { recursive: true });
  fs.writeFileSync(path.join(legacyDataDir, 'config.json'), '{"auth":true}');
  fs.writeFileSync(path.join(legacyDataDir, 'chats', 'chat.sqlite'), 'chat');
  fs.writeFileSync(legacyTokenPath, 'app-secret');

  const result = prepareCopilotHome({ homeDir, legacyDataDir, legacyTokenPath });

  assert.equal(result.dataDir, homeDir);
  assert.equal(fs.readFileSync(path.join(homeDir, 'config.json'), 'utf8'), '{"auth":true}');
  assert.equal(fs.readFileSync(path.join(homeDir, 'chats', 'chat.sqlite'), 'utf8'), 'chat');
  assert.equal(fs.readFileSync(result.tokenPath, 'utf8'), 'app-secret');
  assert.equal(fs.existsSync(legacyDataDir), false);
  assert.equal(fs.existsSync(legacyTokenPath), false);
  assert.equal(fs.statSync(homeDir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(result.tokenPath).mode & 0o777, 0o600);
});

test('does not overwrite conflicting data during migration', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-home-conflict-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const homeDir = path.join(root, '.copilot-agents');
  const legacyDataDir = path.join(root, '.vpsacc-copilot-standalone');
  fs.mkdirSync(homeDir);
  fs.mkdirSync(legacyDataDir);
  fs.writeFileSync(path.join(homeDir, 'config.json'), 'new');
  fs.writeFileSync(path.join(legacyDataDir, 'config.json'), 'old');
  const legacyTokenPath = path.join(root, 'token.txt');
  fs.writeFileSync(legacyTokenPath, 'app-secret');

  assert.throws(
    () => prepareCopilotHome({ homeDir, legacyDataDir, legacyTokenPath }),
    /konflik data/
  );
  assert.equal(fs.readFileSync(path.join(homeDir, 'config.json'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(legacyDataDir, 'config.json'), 'utf8'), 'old');
  assert.equal(fs.existsSync(legacyTokenPath), true);
});
