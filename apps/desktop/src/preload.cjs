const { contextBridge } = require('electron');

// Только сведения об окружении: renderer не получает IPC, Node.js или доступ к диску.
contextBridge.exposeInMainWorld('desktop', Object.freeze({ platform: process.platform }));
