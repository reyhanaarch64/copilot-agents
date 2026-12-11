'use strict';

const path = require('node:path');

const MAX_COPILOT_ACCOUNTS = 10;
const PRIMARY_COPILOT_ACCOUNT_ID = 'primary';
const ACCOUNT_ID_PATTERN = /^[a-f0-9]{24}$/;

function defaultCopilotAccount() {
  return {
    id: PRIMARY_COPILOT_ACCOUNT_ID,
    name: 'Akun utama',
    createdAt: Date.now(),
    authenticated: false,
    login: null
  };
}

function normalizeCopilotAccounts(value, activeAccountId) {
  if (value == null) {
    return {
      accounts: [defaultCopilotAccount()],
      activeAccountId: PRIMARY_COPILOT_ACCOUNT_ID
    };
  }
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_COPILOT_ACCOUNTS) {
    throw new Error('daftar akun Copilot tidak valid');
  }
  const ids = new Set();
  const accounts = value.map(account => {
    if (!account || typeof account !== 'object' ||
        (account.id !== PRIMARY_COPILOT_ACCOUNT_ID &&
          (typeof account.id !== 'string' || !ACCOUNT_ID_PATTERN.test(account.id))) ||
        typeof account.name !== 'string' || !account.name.trim() || account.name.length > 64 ||
        !Number.isFinite(account.createdAt) || ids.has(account.id)) {
      throw new Error('data akun Copilot tidak valid');
    }
    ids.add(account.id);
    return {
      id: account.id,
      name: account.name.trim(),
      createdAt: account.createdAt,
      authenticated: account.authenticated === true,
      login: typeof account.login === 'string' && account.login.length <= 128 ? account.login : null
    };
  });
  if (!ids.has(PRIMARY_COPILOT_ACCOUNT_ID)) {
    throw new Error('akun utama Copilot tidak ditemukan');
  }
  return {
    accounts,
    activeAccountId: ids.has(activeAccountId) ? activeAccountId : PRIMARY_COPILOT_ACCOUNT_ID
  };
}

function copilotAccountHome(rootDir, accountId) {
  if (accountId === PRIMARY_COPILOT_ACCOUNT_ID) return rootDir;
  if (typeof accountId !== 'string' || !ACCOUNT_ID_PATTERN.test(accountId)) {
    throw new Error('id akun Copilot tidak valid');
  }
  return path.join(rootDir, 'accounts', accountId);
}

module.exports = {
  ACCOUNT_ID_PATTERN,
  MAX_COPILOT_ACCOUNTS,
  PRIMARY_COPILOT_ACCOUNT_ID,
  copilotAccountHome,
  defaultCopilotAccount,
  normalizeCopilotAccounts
};
