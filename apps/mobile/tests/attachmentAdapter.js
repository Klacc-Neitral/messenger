// Модели нативных вызовов; HTTP-запросы идут в настоящий backend.
export const files = new Map();
export const shared = [];
export const Paths = { cache: { uri: 'file:///qa-cache/' } };
let result = { canceled: true, assets: null };
export const choose = (value) => { result = value; };
export const getDocumentAsync = async () => result;
export const isAvailableAsync = async () => true;
export const shareAsync = async (uri) => { shared.push({ uri, bytes: files.get(uri) }); };

function uriFor(segments) {
  return segments.map((segment) => segment?.uri || segment).map((segment, index) => index === 0 ? segment.replace(/\/$/, '') : segment).join('/');
}

export class Directory {
  constructor(...segments) { this.uri = uriFor(segments); }
  create() {}
}

export class File {
  constructor(...segments) { this.uri = uriFor(segments); }
  get size() { return files.get(this.uri)?.length || 0; }
  create() { files.set(this.uri, new Uint8Array()); }
  write(bytes) { files.set(this.uri, bytes.slice()); }
  delete() { files.delete(this.uri); }
}

export const fetch = (url, options) => globalThis.fetch(url, {
  ...options, body: options.body instanceof File ? files.get(options.body.uri) : options.body,
});
