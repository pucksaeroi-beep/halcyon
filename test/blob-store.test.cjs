'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { contentTypeOf, isTextType, isImageType, blobNameFor, collectFiles, containerNameError } = require('../electron/blob.cjs');
const { Store } = require('../electron/store.cjs');
const { discoverProfiles, cleanAzError } = require('../electron/az.cjs');
const { createMockCloud, MOCK_PROFILES } = require('../electron/mock.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'halcyon-test-'));

test('content types and previewable kinds', () => {
  assert.equal(contentTypeOf('a/b/photo.JPG'), 'image/jpeg');
  assert.equal(contentTypeOf('notes.md'), 'text/markdown');
  assert.equal(contentTypeOf('backup.dump'), 'application/octet-stream');
  assert.ok(isTextType('application/json'));
  assert.ok(isImageType('image/svg+xml'));
  assert.ok(!isImageType('image/heic'), 'HEIC cannot be shown in Chromium');
});

test('container names follow Azure rules', () => {
  assert.equal(containerNameError('my-files'), null);
  assert.ok(containerNameError('My-Files'));
  assert.ok(containerNameError('ab'));
  assert.ok(containerNameError('a--b'));
  assert.ok(containerNameError('-abc'));
});

test('folder uploads keep sub-folders with forward slashes', () => {
  const d = tmp();
  fs.mkdirSync(path.join(d, 'photos', 'trip'), { recursive: true });
  fs.writeFileSync(path.join(d, 'photos', 'a.png'), 'x');
  fs.writeFileSync(path.join(d, 'photos', 'trip', 'b.png'), 'x');
  fs.writeFileSync(path.join(d, 'photos', '.DS_Store'), 'x');
  fs.writeFileSync(path.join(d, 'single.txt'), 'x');
  const files = collectFiles([path.join(d, 'photos'), path.join(d, 'single.txt')]);
  const names = files.map((f) => blobNameFor('up/', f.root, f.file)).sort();
  assert.deepEqual(names, ['up/photos/a.png', 'up/photos/trip/b.png', 'up/single.txt']);
});

test('store seeds profiles once and validates new ones', () => {
  const d = tmp();
  const s = new Store(d, { seedProfiles: () => [{ id: 'default', name: 'Default', configDir: '~/.azure' }] });
  assert.equal(s.data.profileId, 'default');
  const p = s.addProfile({ name: 'Personal', configDir: '~/.azure-personal' });
  assert.equal(p.id, 'personal');
  assert.throws(() => s.addProfile({ name: 'Dup', configDir: '~/.azure-personal' }), /already uses/);
  assert.throws(() => s.addProfile({ name: 'Bad', configDir: 'relative/path' }), /absolute/);
  const again = new Store(d, { seedProfiles: () => [] });
  assert.equal(again.data.profiles.length, 2, 'settings persist');
  again.removeProfile('default');
  assert.equal(again.data.profileId, 'personal');
});

test('discoverProfiles finds ~/.azure-* folders that hold a login', () => {
  const home = tmp();
  fs.mkdirSync(path.join(home, '.azure-personal'));
  fs.writeFileSync(path.join(home, '.azure-personal', 'azureProfile.json'), '{}');
  fs.mkdirSync(path.join(home, '.azure-empty'));
  const list = discoverProfiles(home);
  assert.deepEqual(list.map((p) => p.id), ['default', 'personal']);
  assert.equal(list[1].configDir, '~/.azure-personal');
});

test('cleanAzError strips prefixes and keeps it short', () => {
  assert.equal(cleanAzError('ERROR: Please run az login\n\n'), 'Please run az login');
});

test('mock cloud: upload, list, download and delete round-trip', async () => {
  const c = createMockCloud({ latency: 0 });
  const p = MOCK_PROFILES[0];
  const subs = await c.subscriptions(p);
  const res = await c.resources(p, subs[0].id);
  const acc = res.find((r) => r.name === 'stlumenassets');
  const src = tmp();
  fs.writeFileSync(path.join(src, 'hello.txt'), 'hi there');
  await c.blobUpload(p, acc.id, 'uploads', 'new/', [path.join(src, 'hello.txt')]);
  const list = await c.blobList(p, acc.id, 'uploads', 'new/');
  assert.deepEqual(list.blobs.map((b) => b.base), ['hello.txt']);
  const pv = await c.blobPreview(p, acc.id, 'uploads', 'new/hello.txt');
  assert.equal(pv.kind, 'text');
  assert.equal(pv.text, 'hi there');
  const out = tmp();
  const written = await c.blobDownload(p, acc.id, 'uploads', ['new/'], out, '');
  assert.equal(fs.readFileSync(written[0], 'utf8'), 'hi there');
  assert.equal(await c.blobDelete(p, acc.id, 'uploads', ['new/']), 1);
  assert.equal((await c.blobList(p, acc.id, 'uploads', 'new/')).blobs.length, 0);
  const sas = await c.blobSas(p, acc.id, 'assets', 'robots.txt', 1);
  assert.match(sas.url, /sp=r/);
});

test('new folders: names are normalised and the marker blob stays hidden', async () => {
  const { folderKey, isMarker } = require('../electron/blob.cjs');
  assert.equal(folderKey('docs/2026'), 'docs/2026/');
  assert.equal(folderKey('/a//b/'), 'a/b/');
  assert.throws(() => folderKey('../x'), /allowed/);
  assert.throws(() => folderKey(''), /allowed/);
  assert.ok(isMarker('a/b/.keep') && isMarker('.keep') && !isMarker('a/keep'));

  const cloud = createMockCloud({ latency: 0 });
  const [p] = MOCK_PROFILES;
  const subs = await cloud.subscriptions(p);
  const acc = (await cloud.resources(p, subs[0].id)).find((r) => r.type === 'Microsoft.Storage/storageAccounts');
  const key = await cloud.blobMkdir(p, acc.id, 'assets', 'reports/2026');
  assert.equal(key, 'reports/2026/');
  const top = await cloud.blobList(p, acc.id, 'assets', '');
  assert.ok(top.folders.some((f) => f.prefix === 'reports/'), 'the new folder shows up');
  const inside = await cloud.blobList(p, acc.id, 'assets', key);
  assert.equal(inside.blobs.length, 0, 'the .keep marker is not listed');
});

test('downloading a folder or a whole container keeps the tree and skips markers', async () => {
  const cloud = createMockCloud({ latency: 0 });
  const [p] = MOCK_PROFILES;
  const subs = await cloud.subscriptions(p);
  const acc = (await cloud.resources(p, subs[0].id)).find((r) => r.type === 'Microsoft.Storage/storageAccounts');
  await cloud.blobMkdir(p, acc.id, 'assets', 'brand/empty');
  const dir = tmp();
  const files = await cloud.blobDownload(p, acc.id, 'assets', ['brand/'], path.join(dir, 'brand'), 'brand/');
  assert.ok(files.length > 0);
  assert.ok(files.every((f) => f.startsWith(path.join(dir, 'brand') + path.sep)));
  assert.ok(!files.some((f) => f.endsWith('.keep')));
  const whole = await cloud.blobDownload(p, acc.id, 'assets', [''], path.join(dir, 'assets'), '');
  assert.ok(whole.length >= files.length, 'an empty name means the whole container');
});
