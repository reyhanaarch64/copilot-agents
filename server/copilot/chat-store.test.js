'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createChatStore, nextChatSequence } = require('./chat-store');

test('stores each chat in its own SQLite folder and reloads ordered records', t => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-chat-store-'));
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const chat = {
    id: 'a'.repeat(24),
    sessionId: 'session-one',
    title: 'Test',
    createdAt: 10,
    updatedAt: 20,
    directory: '/workspace',
    titleSet: true,
    contentSeq: 2,
    messages: [
      { role: 'user', content: 'hello', seq: 1 },
      { role: 'assistant', content: 'hi', turnId: 'turn-one', seq: 2 }
    ],
    activities: [{ kind: 'visualization', id: 'viz-one', turnId: 'turn-one', seq: 3 }],
    events: [{ seq: 9, type: 'live-only' }],
    running: true,
    liveAssistant: 'partial'
  };
  const store = createChatStore({ rootDir });
  chat.contentSeq = nextChatSequence(chat);
  store.save(chat);

  const chatDirectory = path.join(rootDir, 'chats', chat.id);
  assert.equal(fs.statSync(chatDirectory).isDirectory(), true);
  assert.equal(fs.statSync(path.join(chatDirectory, 'chat.sqlite')).isFile(), true);

  store.closeAll();
  const reopened = createChatStore({ rootDir });
  const loaded = reopened.load(chat.id);
  assert.equal(loaded.title, 'Test');
  assert.equal(loaded.directory, '/workspace');
  assert.equal(loaded.contentSeq, 3);
  assert.deepEqual(loaded.messages, chat.messages);
  assert.deepEqual(loaded.activities, chat.activities);
  assert.equal(loaded.events, undefined);
  assert.equal(loaded.running, false);
  assert.equal(loaded.liveAssistant, undefined);
  assert.deepEqual(reopened.loadAll().map(item => item.id), [chat.id]);
  reopened.closeAll();
});

test('rejects unsafe chat ids and removes only the requested chat folder', t => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-chat-store-'));
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const store = createChatStore({ rootDir });
  assert.throws(() => store.remove('../outside'), /id chat tidak valid/);

  const chat = {
    id: 'b'.repeat(24),
    sessionId: 'session-two',
    title: 'Delete',
    createdAt: 1,
    updatedAt: 1,
    messages: [],
    activities: []
  };
  store.save(chat);
  store.remove(chat.id);
  assert.equal(fs.existsSync(path.join(rootDir, 'chats', chat.id)), false);
  store.closeAll();
});
