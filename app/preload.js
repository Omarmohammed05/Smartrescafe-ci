'use strict';
const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('srcf', {
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
});
