'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = async (ch, ...args) => {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const on = (ch) => (fn) => { const h = (_e, ...a) => fn(...a); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };

const CHANNELS = [
  'app:state', 'settings:set', 'state:select', 'state:recent',
  'profile:add', 'profile:update', 'profile:remove', 'profile:whoami', 'profile:login', 'profile:logout',
  'arm:subscriptions', 'arm:resources', 'arm:groups', 'arm:resource', 'arm:cost', 'arm:action',
  'blob:containers', 'blob:createContainer', 'blob:deleteContainer', 'blob:list', 'blob:upload', 'blob:download', 'blob:mkdir', 'blob:delete', 'blob:sas', 'blob:preview',
  'mcp:state', 'mcp:set', 'mcp:activity', 'cache:status', 'cache:clear', 'cache:reveal',
  'shell:open', 'shell:reveal', 'file:saveText', 'clipboard:write', 'net:myip', 'net:proxyTest',
];
const api = {};
for (const ch of CHANNELS) {
  const [ns, fn] = ch.split(':');
  (api[ns] ||= {})[fn] = (...a) => call(ch, ...a);
}
api.on = { menu: on('menu'), blobProgress: on('blob:progress'), mcpActivity: on('mcp:activity'), mcpError: on('mcp:error') };
/** Local paths of files dropped onto the window (File.path is gone in modern Electron). */
// Takes one File: a FileList can't cross the context bridge ("files is not iterable"), so the caller maps over it.
api.pathOf = (file) => webUtils.getPathForFile(file) || '';
contextBridge.exposeInMainWorld('halcyon', api);
