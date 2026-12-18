import { isAbsolute, relative } from 'node:path';

export function apkStoragePath(url: URL): string {
  const segment = url.pathname.split('/').filter(Boolean).at(-1) ?? '';
  let name = segment;
  try {
    name = decodeURIComponent(segment);
  } catch {
    // keep the raw segment when it is not valid percent-encoding
  }
  name = name.replace(/[^A-Za-z0-9._-]/g, '_');
  if (!name || name === '.' || name === '..') {
    throw new Error(`Cannot derive an APK file name from ${url}`);
  }
  const fileName = name.toLowerCase().endsWith('.apk') ? name : `${name}.apk`;
  return `apks/${fileName}`;
}

export function apkLocalPath(picked: string, registryDir: string): string {
  const rel = relative(registryDir, picked);
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : picked;
}
