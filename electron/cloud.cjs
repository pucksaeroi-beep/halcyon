'use strict';
// The one surface the window talks to. `createCloud()` is the real Azure; mock.cjs offers the same methods.
const { AzCli } = require('./az.cjs');
const { Arm } = require('./arm.cjs');
const { BlobExplorer } = require('./blob.cjs');

function createCloud() {
  const az = new AzCli();
  const arm = new Arm(az);
  const blob = new BlobExplorer(arm);
  return {
    mock: false,
    azPath: () => az.bin,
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
    forget: (p) => { az.forget(p); blob.clients.clear(); },
  };
}

module.exports = { createCloud };
