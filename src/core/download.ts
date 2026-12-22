import { createWriteStream, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { get as httpsGet } from 'node:https';
import { dirname, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { UpdateError } from './core.ts';
import { paint } from './style.ts';

const REGISTRY_VERSION = 1;

export const DEFAULT_USER_AGENT = 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36';

interface RegistryEntry {
  url?: unknown;
  apk?: unknown;
  userAgent?: unknown;
  allowUnauthorized?: unknown;
}

interface Registry {
  version?: unknown;
  packages?: Record<string, RegistryEntry>;
}

export function loadRegistry(registryPath: string): Record<string, RegistryEntry> {
  const registry = JSON.parse(readFileSync(registryPath, 'utf8')) as Registry;
  if (registry.version !== REGISTRY_VERSION) {
    throw new UpdateError(`Unsupported registry version: ${String(registry.version)} (expected ${REGISTRY_VERSION})`);
  }
  if (!registry.packages || typeof registry.packages !== 'object') {
    throw new UpdateError('Registry has no packages object');
  }
  return registry.packages;
}

function parseContentLength(value: string | string[] | null | undefined): number | undefined {
  const parsed = Number(Array.isArray(value) ? value[0] : value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function formatBytes(value: number): string {
  if (value >= 1024 * 1024) {
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (value >= 1024) {
    return `${(value / 1024).toFixed(1)} kB`;
  }
  return `${value} B`;
}

function downloadProgress(total: number | undefined): Transform {
  let received = 0;
  let step = 0;
  let nextReport = 10 * 1024 * 1024;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      if (total !== undefined) {
        const percent = Math.min(100, Math.floor((received / total) * 100));
        const current = Math.floor(percent / 10) * 10;
        if (current > step) {
          step = current;
          console.log(paint('dim', `${current}% (${formatBytes(received)}/${formatBytes(total)})`));
        }
      } else if (received >= nextReport) {
        nextReport += 10 * 1024 * 1024;
        console.log(paint('dim', `${formatBytes(received)} downloaded`));
      }
      callback(null, chunk);
    },
  });
}

function httpsResponse(url: URL, headers: Record<string, string>, allowUnauthorized: boolean, redirects = 5): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const request = httpsGet(url, { rejectUnauthorized: !allowUnauthorized, headers }, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        if (redirects === 0) {
          reject(new UpdateError('Too many download redirects'));
          return;
        }
        const next = new URL(response.headers.location, url);
        if (next.protocol !== 'https:') {
          reject(new UpdateError('APK redirects must use HTTPS'));
          return;
        }
        resolve(httpsResponse(next, headers, allowUnauthorized, redirects - 1));
        return;
      }
      resolve(response);
    });
    request.on('error', (error) => reject(new UpdateError(`Download failed: ${error.message}`)));
  });
}

async function openDownloadStream(url: URL, userAgent?: string, allowUnauthorized = false): Promise<{ stream: Readable; total: number | undefined }> {
  const headers: Record<string, string> = { 'user-agent': userAgent ?? DEFAULT_USER_AGENT };
  const response = await httpsResponse(url, headers, allowUnauthorized);
  const status = response.statusCode ?? 0;
  if (status !== 200) {
    response.resume();
    throw new UpdateError(`Download failed: HTTP ${status}`);
  }
  return { stream: response, total: parseContentLength(response.headers['content-length']) };
}

export async function downloadToFile(url: URL, apkPath: string, userAgent?: string, allowUnauthorized = false): Promise<void> {
  if (url.protocol !== 'https:') {
    throw new UpdateError('APK downloads must use HTTPS');
  }
  mkdirSync(dirname(apkPath), { recursive: true });
  const temporaryPath = `${apkPath}.${process.pid}.download`;

  console.log(paint('text', `Downloading ${url}`));
  if (allowUnauthorized) {
    console.warn(paint('warning', 'WARNING: TLS verification disabled — the CDN cert is issued by Минцифры, not in the global trust store; APK signature is still verified'));
  }
  const { stream: body, total } = await openDownloadStream(url, userAgent, allowUnauthorized);
  try {
    await pipeline(body, downloadProgress(total), createWriteStream(temporaryPath));
    renameSync(temporaryPath, apkPath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
  console.log(paint('text', `Downloaded ${apkPath}`));
}

export async function downloadApk(packageName: string, registryPath: string): Promise<string> {
  const entry = loadRegistry(registryPath)[packageName];
  if (!entry || typeof entry.apk !== 'string') {
    throw new UpdateError(`No download link registered for ${packageName}`);
  }
  const apkPath = resolve(dirname(registryPath), entry.apk);
  if (typeof entry.url !== 'string') {
    return apkPath;
  }
  const userAgent = typeof entry.userAgent === 'string' ? entry.userAgent : undefined;
  const allowUnauthorized = entry.allowUnauthorized === true;
  await downloadToFile(new URL(entry.url), apkPath, userAgent, allowUnauthorized);
  return apkPath;
}
