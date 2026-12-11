'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const projectChatMessages = require('./chat-projection');

test('projects one ordered assistant turn with text, visualization, and tool activity', () => {
  const messages = [
    { role: 'user', content: 'cart?', seq: 1 },
    { role: 'assistant', content: 'ini cart-nya:', turnId: 'turn-1', seq: 2 },
    { role: 'assistant', content: 'selesai.', turnId: 'turn-1', seq: 5 }
  ];
  const activities = [
    { kind: 'visualization', id: 'viz-1', turnId: 'turn-1', spec: { title: 'Cart' }, seq: 3 },
    { kind: 'tool', id: 'tool-1', turnId: 'turn-1', result: 'ok', seq: 4 }
  ];

  const result = projectChatMessages(messages, activities);
  assert.equal(result.length, 2);
  assert.deepEqual(result[1].parts.map(part => [part.seq, part.type]), [
    [2, 'text'],
    [3, 'visualization'],
    [4, 'activity'],
    [5, 'text']
  ]);
});

test('keeps ungrouped assistant records separate and excludes visualization interaction updates', () => {
  const result = projectChatMessages([
    { role: 'assistant', content: 'first', seq: 1 },
    { role: 'assistant', content: 'second', seq: 3 }
  ], [
    { kind: 'visualization_interaction_result', id: 'form-result', seq: 2 }
  ]);

  assert.equal(result.length, 2);
  assert.deepEqual(result.map(message => message.parts.map(part => part.text)), [['first'], ['second']]);
});

test('merges approval status into the matching tool activity without changing its position', () => {
  const result = projectChatMessages([], [
    { kind: 'approval', id: 'tool-1', turnId: 'turn-1', approvalState: 'approved', seq: 2 },
    { kind: 'tool', id: 'tool-1', turnId: 'turn-1', name: 'read_file', output: 'ok', seq: 3 }
  ]);
  const part = result[0].parts[0];
  assert.equal(part.seq, 2);
  assert.equal(part.activity.name, 'read_file');
  assert.equal(part.activity.approval.state, 'approved');
});

test('attaches legacy tool activities without turn ids to the surrounding assistant turn', () => {
  const result = projectChatMessages([
    { role: 'user', content: 'jalankan ls', seq: 1 },
    { role: 'assistant', content: 'hasilnya:', turnId: 'turn-1', seq: 4 },
    { role: 'assistant', content: 'selesai.', turnId: 'turn-1', seq: 6 }
  ], [
    { kind: 'approval', id: 'command-1', approvalState: 'approved', seq: 2 },
    { kind: 'command', id: 'command-1', command: 'ls', seq: 3 },
    { kind: 'tool', id: 'title-1', name: 'set_title', seq: 5 }
  ]);

  assert.equal(result.length, 2);
  assert.deepEqual(result[1].parts.map(part => [part.seq, part.type]), [
    [2, 'activity'],
    [4, 'text'],
    [6, 'text']
  ]);
  assert.equal(result[1].parts[0].activity.kind, 'command');
  assert.equal(result[1].parts[0].activity.approval.state, 'approved');
  assert.equal(result[1].turnId, 'turn-1');
});

test('keeps an MCP approval and its tool result together in the assistant turn', () => {
  const result = projectChatMessages([
    { role: 'user', content: 'cari dokumentasi', seq: 1 },
    { role: 'assistant', content: 'ketemu.', turnId: 'turn-mcp', seq: 4 }
  ], [
    { kind: 'approval', id: 'mcp-1', approvalType: 'mcp', approvalState: 'approved', seq: 2 },
    { kind: 'tool', id: 'mcp-1', name: 'search', serverName: 'docs', output: 'hasil', seq: 3 }
  ]);

  assert.equal(result.length, 2);
  assert.equal(result[1].parts.length, 2);
  assert.equal(result[1].parts[0].activity.name, 'search');
  assert.equal(result[1].parts[0].activity.approval.type, 'mcp');
  assert.deepEqual(result[1].parts.map(part => part.seq), [2, 4]);
});

test('starts a new assistant message after every user message even if SDK turn ids repeat', () => {
  const result = projectChatMessages([
    { role: 'user', content: 'halo', seq: 1 },
    { role: 'assistant', content: 'hai', turnId: 'sdk-turn', seq: 2 },
    { role: 'user', content: 'jalankan ls', seq: 3 },
    { role: 'assistant', content: 'hasil ls', turnId: 'sdk-turn', seq: 5 }
  ], [
    { kind: 'command', id: 'command-2', turnId: 'sdk-turn', command: 'ls', seq: 4 }
  ]);

  assert.deepEqual(result.map(message => message.role), [
    'user', 'assistant', 'user', 'assistant'
  ]);
  assert.deepEqual(result.map(message => message.parts.map(part => part.seq)), [
    [1], [2], [3], [4, 5]
  ]);
});

test('places visualization after the first assistant text when the tool runs first', () => {
  const result = projectChatMessages([
    { role: 'user', content: 'buat cart', seq: 1 },
    { role: 'assistant', content: 'berikut cart-nya:', turnId: 'turn-cart', seq: 3 }
  ], [
    { kind: 'visualization', id: 'cart-1', turnId: 'turn-cart', spec: {}, seq: 2 }
  ]);
  const parts = result[1].parts;

  assert.deepEqual(parts.map(part => part.type), ['text', 'visualization']);
  assert.deepEqual(parts.map(part => part.seq), [3, 2]);
  assert.deepEqual(parts.map(part => part.displaySeq), [1, 2]);
});
