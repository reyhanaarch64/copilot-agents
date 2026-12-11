'use strict';

const fs = require('node:fs');
const path = require('node:path');

function assertSafeTree(target) {
  const stat = fs.lstatSync(target);
  if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) {
    throw new Error('home Copilot berisi tipe file yang tidak aman untuk dimigrasikan');
  }
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(target)) assertSafeTree(path.join(target, name));
  }
}

function assertMergeable(source, destination) {
  const sourceStat = fs.lstatSync(source);
  if (sourceStat.isSymbolicLink()) {
    throw new Error('tautan simbolik tidak boleh dimigrasikan ke home Copilot');
  }
  if (!fs.existsSync(destination)) return;

  const destinationStat = fs.lstatSync(destination);
  if (destinationStat.isSymbolicLink() || sourceStat.isDirectory() !== destinationStat.isDirectory()) {
    throw new Error('konflik data saat memigrasikan home Copilot');
  }
  if (!sourceStat.isDirectory()) {
    throw new Error('konflik data saat memigrasikan home Copilot');
  }
  for (const name of fs.readdirSync(source)) {
    assertMergeable(path.join(source, name), path.join(destination, name));
  }
}

function moveContents(source, destination) {
  for (const name of fs.readdirSync(source)) {
    const from = path.join(source, name);
    const to = path.join(destination, name);
    if (fs.existsSync(to)) {
      moveContents(from, to);
      fs.rmdirSync(from);
    } else {
      fs.renameSync(from, to);
    }
  }
  fs.rmdirSync(source);
}

function prepareCopilotHome({ homeDir, legacyDataDir, legacyTokenPath }) {
  const resolvedHome = path.resolve(homeDir);
  const resolvedLegacyData = legacyDataDir && path.resolve(legacyDataDir);
  const targetToken = path.join(resolvedHome, 'token.txt');

  if (fs.existsSync(resolvedHome)) assertSafeTree(resolvedHome);
  if (resolvedLegacyData && resolvedLegacyData !== resolvedHome && fs.existsSync(resolvedLegacyData)) {
    assertSafeTree(resolvedLegacyData);
    if (fs.existsSync(resolvedHome)) assertMergeable(resolvedLegacyData, resolvedHome);
    else fs.renameSync(resolvedLegacyData, resolvedHome);
    if (fs.existsSync(resolvedLegacyData)) moveContents(resolvedLegacyData, resolvedHome);
  }

  fs.mkdirSync(resolvedHome, { recursive: true, mode: 0o700 });
  fs.chmodSync(resolvedHome, 0o700);

  if (legacyTokenPath && path.resolve(legacyTokenPath) !== targetToken &&
      fs.existsSync(legacyTokenPath)) {
    assertSafeTree(legacyTokenPath);
    if (fs.existsSync(targetToken)) {
      throw new Error('token tujuan sudah ada saat memigrasikan home Copilot');
    }
    fs.renameSync(legacyTokenPath, targetToken);
  }
  if (!fs.existsSync(targetToken)) {
    throw new Error('token.txt tidak ditemukan di home Copilot');
  }
  fs.chmodSync(targetToken, 0o600);
  return { dataDir: resolvedHome, tokenPath: targetToken };
}

module.exports = { prepareCopilotHome };
