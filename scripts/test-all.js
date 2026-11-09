import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const project = `messenger-qa-${randomUUID().slice(0, 8)}`;
const compose = ['compose', '-f', 'docker-compose.test.yml', '-p', project];
let running;
let interrupted = false;

function run(command, args, { env = process.env, capture = false, cleanup = false } = {}) {
  if (interrupted && !cleanup) throw new Error('Прогон прерван');
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'], windowsHide: true });
    running = child;
    let output = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk) => { output += chunk; });
    child.once('error', reject);
    child.once('close', (code) => {
      if (running === child) running = undefined;
      if (code === 0) resolve(output.trim());
      else reject(new Error(`${command} ${args.join(' ')} завершился с кодом ${code}`));
    });
  });
}

function interrupt() {
  if (interrupted) return;
  interrupted = true;
  running?.kill();
}

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
let started = false;
let env = process.env;
let scratch;
try {
  const npmPath = process.env.npm_execpath;
  if (!npmPath) throw new Error('Запустите npm run test:all');
  scratch = await mkdtemp(path.join(tmpdir(), 'messenger-qa-'));
  const webDist = path.join(scratch, 'web');
  const port = await freePort();
  env = { ...process.env, MESSENGER_TEST_WEB_PORT: String(port), MESSENGER_TEST_WEB_ORIGIN: `http://127.0.0.1:${port}` };
  console.log(`Тестовый стенд: ${project}`);
  started = true;
  await run('docker', [...compose, 'up', '-d', '--build', '--wait', '--wait-timeout', '90'], { env });
  const address = await run('docker', [...compose, 'port', 'backend', '8000'], { env, capture: true });
  if (!/^127\.0\.0\.1:[1-9][0-9]*$/.test(address)) throw new Error(`Неожиданный адрес тестового API: ${address}`);
  const api = `http://${address}/api/v1`;
  env = { ...env, VITE_API_URL: api, MOBILE_TEST_API_URL: api, MESSENGER_TEST_WEB_DIST: webDist };
  const npm = (...args) => run(process.execPath, [npmPath, ...args], { env });

  await run('docker', [...compose, 'exec', '-T', 'backend', 'pytest', '--tb=short'], { env });
  await npm('test');
  await npm('run', 'build', '--workspace', '@messenger/web', '--', '--outDir', webDist);
  await run(process.execPath, ['apps/desktop/scripts/smoke.cjs', 'apps/web/tests/browser.cjs'], { env });
  await npm('run', 'test', '--workspace', '@messenger/desktop');
  await npm('run', 'test:mobile');
  await npm('run', 'export', '--workspace', '@messenger/mobile', '--', '--output-dir', path.join(scratch, 'mobile'));
  console.log('Полный прогон прошёл.');
} catch (error) {
  console.error(error.message);
  process.exitCode = interrupted ? 130 : 1;
} finally {
  if (started) {
    try { await run('docker', [...compose, 'down', '--volumes', '--rmi', 'local'], { env, cleanup: true }); }
    catch (error) { console.error(error.message); process.exitCode ||= 1; }
  }
  if (scratch) {
    try {
      const target = await realpath(scratch);
      if (path.dirname(target) !== await realpath(tmpdir()) || !path.basename(target).startsWith('messenger-qa-')) {
        throw new Error(`Не удалось проверить временный каталог: ${target}`);
      }
      await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (error) { console.error(error.message); process.exitCode ||= 1; }
  }
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
