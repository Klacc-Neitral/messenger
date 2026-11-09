const { spawn } = require('node:child_process');
const path = require('node:path');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');

// ELECTRON_RUN_AS_NODE иногда наследуется из среды редактора; для теста нужен Chromium.
async function run() {
  const entry = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '../tests/smoke.cjs');
  const directory = await mkdtemp(path.join(tmpdir(), 'messenger-electron-'));
  try {
    const env = { ...process.env, MESSENGER_SMOKE_USER_DATA: directory };
    delete env.ELECTRON_RUN_AS_NODE;
    const code = await new Promise((resolve, reject) => {
      const child = spawn(require('electron'), [entry], {
        env, stdio: 'inherit', windowsHide: true,
      });
      child.on('error', reject);
      child.on('exit', (exitCode) => resolve(exitCode ?? 1));
    });
    process.exitCode = code;
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}

run().catch((error) => { console.error('Ошибка проверки Electron:', error); process.exitCode = 1; });
