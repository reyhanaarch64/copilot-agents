'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const CHAT_ID_PATTERN = /^[a-f0-9]{24}$/;
const SCHEMA_VERSION = 1;

function nextChatSequence(chat) {
  chat.contentSeq = (Number.isSafeInteger(chat.contentSeq) ? chat.contentSeq : 0) + 1;
  return chat.contentSeq;
}

function appendChatActivity(chat, activity) {
  if (!Array.isArray(chat.activities)) chat.activities = [];
  if (!Number.isSafeInteger(activity.seq)) activity.seq = nextChatSequence(chat);
  chat.activities.push(activity);
  if (chat.activities.length > 1000) {
    const removed = chat.activities.splice(0, chat.activities.length - 1000);
    chat.activityFloorSeq = Math.max(chat.activityFloorSeq || 0,
      ...removed.map(item => Number.isSafeInteger(item.seq) ? item.seq : 0));
  }
  const at = Number.isFinite(activity.startedAt) ? activity.startedAt : Date.now();
  chat.updatedAt = Math.max(Number.isFinite(chat.updatedAt) ? chat.updatedAt : 0, at);
  return activity;
}

function createChatStore({ rootDir }) {
  const chatsDir = path.join(rootDir, 'chats');
  const databases = new Map();
  fs.mkdirSync(chatsDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(chatsDir, 0o700);

  function chatDirectory(id) {
    if (typeof id !== 'string' || !CHAT_ID_PATTERN.test(id)) {
      throw new Error('id chat tidak valid');
    }
    return path.join(chatsDir, id);
  }

  function databaseFor(id) {
    const existing = databases.get(id);
    if (existing) return existing;

    const directory = chatDirectory(id);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    fs.chmodSync(directory, 0o700);
    const databasePath = path.join(directory, 'chat.sqlite');
    const db = new Database(databasePath);
    fs.chmodSync(databasePath, 0o600);
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL');
    db.pragma('busy_timeout = 5000');
    db.exec(`
      CREATE TABLE IF NOT EXISTS chat (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        state_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        seq INTEGER PRIMARY KEY,
        data_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS activities (
        seq INTEGER PRIMARY KEY,
        data_json TEXT NOT NULL
      );
    `);
    const version = db.pragma('user_version', { simple: true });
    if (version > SCHEMA_VERSION) {
      db.close();
      throw new Error('versi database chat lebih baru daripada aplikasi');
    }
    if (version < SCHEMA_VERSION) db.pragma('user_version = ' + SCHEMA_VERSION);
    databases.set(id, db);
    return db;
  }

  function save(chat) {
    if (!chat || typeof chat.id !== 'string') throw new Error('data chat tidak valid');
    const db = databaseFor(chat.id);
    const messages = Array.isArray(chat.messages) ? chat.messages : [];
    const activities = Array.isArray(chat.activities) ? chat.activities : [];
    const state = { ...chat };
    delete state.messages;
    delete state.activities;
    delete state.events;
    delete state.eventBytes;
    delete state.liveAssistant;
    state.running = false;
    state.stopRequested = false;
    state.activeTurnId = null;

    db.transaction(() => {
      db.prepare(`
        INSERT INTO chat (id, session_id, title, created_at, updated_at, state_json)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          session_id = excluded.session_id,
          title = excluded.title,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at,
          state_json = excluded.state_json
      `).run(
        chat.id, chat.sessionId, chat.title, chat.createdAt, chat.updatedAt, JSON.stringify(state)
      );

      const writeMessage = db.prepare(`
        INSERT INTO messages (seq, data_json) VALUES (?, ?)
        ON CONFLICT(seq) DO UPDATE SET data_json = excluded.data_json
      `);
      const messageSequences = [];
      messages.forEach((message, index) => {
        const seq = Number.isSafeInteger(message.seq) ? message.seq : index + 1;
        message.seq = seq;
        messageSequences.push(seq);
        writeMessage.run(seq, JSON.stringify(message));
      });
      if (messageSequences.length) {
        db.prepare('DELETE FROM messages WHERE seq < ? OR seq > ?')
          .run(Math.min(...messageSequences), Math.max(...messageSequences));
      } else db.prepare('DELETE FROM messages').run();

      const writeActivity = db.prepare(`
        INSERT INTO activities (seq, data_json) VALUES (?, ?)
        ON CONFLICT(seq) DO UPDATE SET data_json = excluded.data_json
      `);
      const activitySequences = [];
      activities.forEach((activity, index) => {
        const seq = Number.isSafeInteger(activity.seq) ? activity.seq : messages.length + index + 1;
        activity.seq = seq;
        activitySequences.push(seq);
        writeActivity.run(seq, JSON.stringify(activity));
      });
      if (activitySequences.length) {
        db.prepare('DELETE FROM activities WHERE seq < ? OR seq > ?')
          .run(Math.min(...activitySequences), Math.max(...activitySequences));
      } else db.prepare('DELETE FROM activities').run();
    })();
  }

  function load(id) {
    const directory = chatDirectory(id);
    const databasePath = path.join(directory, 'chat.sqlite');
    if (!fs.existsSync(databasePath)) return null;
    const db = databaseFor(id);
    const row = db.prepare('SELECT * FROM chat WHERE id = ?').get(id);
    if (!row) return null;
    const state = JSON.parse(row.state_json);
    const messages = db.prepare('SELECT seq, data_json FROM messages ORDER BY seq')
      .all().map(item => {
        const message = JSON.parse(item.data_json);
        if (!Number.isSafeInteger(message.seq)) message.seq = item.seq;
        return message;
      });
    const activities = db.prepare('SELECT seq, data_json FROM activities ORDER BY seq')
      .all().map(item => {
        const activity = JSON.parse(item.data_json);
        if (!Number.isSafeInteger(activity.seq)) activity.seq = item.seq;
        return activity;
      });
    const contentSeq = Math.max(0,
      ...messages.map(item => Number.isSafeInteger(item.seq) ? item.seq : 0),
      ...activities.map(item => Number.isSafeInteger(item.seq) ? item.seq : 0),
      Number.isSafeInteger(state.contentSeq) ? state.contentSeq : 0);
    return {
      ...state,
      id: row.id,
      sessionId: row.session_id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      contentSeq,
      messages,
      activities
    };
  }

  function loadAll() {
    return fs.readdirSync(chatsDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && CHAT_ID_PATTERN.test(entry.name))
      .map(entry => load(entry.name))
      .filter(Boolean)
      .sort((left, right) => right.updatedAt - left.updatedAt);
  }

  function remove(id) {
    const directory = chatDirectory(id);
    const db = databases.get(id);
    if (db) {
      db.close();
      databases.delete(id);
    }
    fs.rmSync(directory, { recursive: true, force: true });
  }

  function usage() {
    const chats = fs.readdirSync(chatsDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && CHAT_ID_PATTERN.test(entry.name))
      .map(entry => {
        const directory = path.join(chatsDir, entry.name);
        const bytes = ['chat.sqlite', 'chat.sqlite-wal', 'chat.sqlite-shm'].reduce((total, file) => {
          try { return total + fs.statSync(path.join(directory, file)).size; }
          catch (error) {
            if (error.code === 'ENOENT') return total;
            throw error;
          }
        }, 0);
        return { id: entry.name, bytes };
      });
    return { totalBytes: chats.reduce((total, chat) => total + chat.bytes, 0), chats };
  }

  function closeAll() {
    for (const db of databases.values()) db.close();
    databases.clear();
  }

  return { load, loadAll, save, remove, usage, closeAll };
}

module.exports = { appendChatActivity, createChatStore, nextChatSequence };
