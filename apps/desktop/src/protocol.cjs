const path = require('node:path');
const { stat } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');

const APP_URL = 'app://messenger/';
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' http: https: ws: wss:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function resolveAsset(root, address) {
  const url = new URL(address);
  if (url.protocol !== 'app:' || url.host !== 'messenger' || url.username || url.password) {
    throw new Error('Недопустимый адрес ресурса');
  }
  const pathname = decodeURIComponent(url.pathname);
  // Запрещаем разделители Windows, потоки NTFS и выход из каталога сборки.
  if (/[\\:\0]/.test(pathname) || pathname.split('/').includes('..')) {
    throw new Error('Недопустимый путь ресурса');
  }
  const file = path.resolve(root, pathname === '/' ? 'index.html' : `.${pathname}`);
  const relative = path.relative(root, file);
  if (!relative || relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) {
    throw new Error('Ресурс находится вне каталога сборки');
  }
  return file;
}

function createAssetHandler(root, fetchFile) {
  return async (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    let file;
    try { file = resolveAsset(root, request.url); }
    catch { return new Response(null, { status: 403 }); }
    try {
      if (!(await stat(file)).isFile()) return new Response(null, { status: 404 });
      const response = await fetchFile(pathToFileURL(file).href);
      const headers = new Headers(response.headers);
      headers.set('Content-Security-Policy', CSP);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(request.method === 'HEAD' ? null : response.body, {
        status: response.status, headers,
      });
    } catch { return new Response(null, { status: 404 }); }
  };
}

module.exports = { APP_URL, resolveAsset, createAssetHandler };
