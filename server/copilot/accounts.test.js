'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  MAX_COPILOT_ACCOUNTS,
  PRIMARY_COPILOT_ACCOUNT_ID,
  copilotAccountHome,
  defaultCopilotAccount,
  normalizeCopilotAccounts
} = require('./accounts');

test('defaults to one primary account with auth files at the shared home', () => {
  const normalized = normalizeCopilotAccounts(undefined, null);
  assert.equal(normalized.activeAccountId, PRIMARY_COPILOT_ACCOUNT_ID);
  assert.equal(normalized.accounts[0].id, PRIMARY_COPILOT_ACCOUNT_ID);
  assert.equal(copilotAccountHome('/home/test/.copilot-agents', PRIMARY_COPILOT_ACCOUNT_ID),
    '/home/test/.copilot-agents');
});

test('keeps additional account homes contained under the shared home', () => {
  const id = 'a'.repeat(24);
  assert.equal(copilotAccountHome('/home/test/.copilot-agents', id),
    '/home/test/.copilot-agents/accounts/' + id);
  assert.throws(() => copilotAccountHome('/home/test/.copilot-agents', '../escape'));
});

test('limits account profiles to ten and rejects malformed or duplicate ids', () => {
  const accounts = [defaultCopilotAccount()];
  for (let index = 1; index < MAX_COPILOT_ACCOUNTS; index++) {
    accounts.push({
      id: index.toString(16).padStart(24, '0'),
      name: 'Akun ' + (index + 1),
      createdAt: index,
      authenticated: false
    });
  }
  assert.equal(normalizeCopilotAccounts(accounts, accounts[9].id).accounts.length, 10);
  assert.throws(() => normalizeCopilotAccounts([...accounts, {
    id: 'b'.repeat(24), name: 'Akun 11', createdAt: Date.now()
  }], null), /daftar akun/);
  assert.throws(() => normalizeCopilotAccounts([accounts[0], accounts[0]], null), /data akun/);
});
