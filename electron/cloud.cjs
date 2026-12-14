'use strict';
// The one surface the window talks to. `createCloud()` is the real Azure; mock.cjs offers the same methods.
const { AzCli, findAz } = require('./az.cjs');
const { Arm } = require('./arm.cjs');
const { BlobExplorer } = require('./blob.cjs');
const { Network } = require('./network.cjs');

function createCloud({ systemLookup } = {}) {
  const net = new Network({ systemLookup });
  const az = new AzCli({ net });
  const arm = new Arm(az, { net });
  const blob = new BlobExplorer(arm);
  return {
    mock: false,
    azPath: () => az.bin || (az.bin = findAz()), // look again after the user installs it
    whoami: (p) => az.whoami(p),
    login: (p) => az.login(p, { tenant: p.tenant }),
    logout: (p) => az.logout(p),
    subscriptions: (p) => arm.subscriptions(p),
    resources: (p, sub) => arm.resources(p, sub),
    groups: (p, sub) => arm.groups(p, sub),
    resource: (p, id) => arm.resource(p, id),
    cost: (p, sub) => arm.cost(p, sub),
    action: (p, id, action, args) => arm.action(p, id, action, args),
    rest: (p, method, url, body) => arm.rest(p, method, url, body),
    blobContainers: (p, acc) => blob.containers(p, acc),
    blobCreateContainer: (p, acc, name) => blob.createContainer(p, acc, name),
    blobDeleteContainer: (p, acc, name) => blob.deleteContainer(p, acc, name),
    blobList: (p, acc, c, prefix) => blob.list(p, acc, c, prefix),
    blobUpload: (p, acc, c, prefix, paths, onProgress) => blob.upload(p, acc, c, prefix, paths, onProgress),
    blobDownload: (p, acc, c, names, dest, prefix, onProgress) => blob.download(p, acc, c, names, dest, prefix, onProgress),
    blobDelete: (p, acc, c, names) => blob.remove(p, acc, c, names),
    blobMkdir: (p, acc, c, key) => blob.mkdir(p, acc, c, key),
    blobPut: (p, acc, c, name, body, type) => blob.put(p, acc, c, name, body, type),
    blobSas: (p, acc, c, name, hours) => blob.sas(p, acc, c, name, hours),
    blobPreview: (p, acc, c, name) => blob.preview(p, acc, c, name),
    blobListAll: (p, acc, c, prefix, limit) => blob.listFlat(p, acc, c, prefix, limit),
    blobOpen: (p, acc, c, name, opts) => blob.open(p, acc, c, name, opts),
    forget: (p) => { az.forget(p); blob.clients.clear(); },
    proxyChanged: async (p) => { await net.reset(p); blob.clients.clear(); },
    proxyTest: (cfg) => net.test(cfg),
    fetchFor: (p) => net.fetch(p),
    stop: () => net.stopAll(),
  };
}

module.exports = { createCloud };
