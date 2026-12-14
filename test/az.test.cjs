'use strict';
// Finding the Azure CLI when the app is launched from Finder (tiny PATH).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findAz } = require('../electron/az.cjs');

function fakeAz(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '#!/bin/sh\n');
  fs.chmodSync(file, 0o755);
  return file;
}
const noShell = () => null;

test('findAz: HALCYON_AZ wins', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'halcyon-az-'));
  const az = fakeAz(path.join(home, 'custom/az'));
  assert.equal(findAz({ env: { HALCYON_AZ: az, PATH: '' }, home, lookup: noShell }), az);
});

test('findAz: a venv in the home folder (pip install azure-cli)', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'halcyon-az-'));
  const az = fakeAz(path.join(home, 'azure-cli-venv/bin/az'));
  assert.equal(findAz({ env: { PATH: '' }, home, lookup: noShell, candidates: [] }), az);
});

test('findAz: falls back to the login shell PATH, and ignores files that are not executable', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'halcyon-az-'));
  const notExe = path.join(home, '.venv/bin/az');
  fs.mkdirSync(path.dirname(notExe), { recursive: true });
  fs.writeFileSync(notExe, '');
  const az = fakeAz(path.join(home, 'tools/my-env/bin/az'));
  assert.equal(findAz({ env: { PATH: '/nonexistent' }, home, lookup: () => az, candidates: [] }), az);
  assert.equal(findAz({ env: { PATH: '' }, home, lookup: noShell, candidates: [] }), null);
});
