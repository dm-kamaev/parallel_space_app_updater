import { createWriteStream, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { get as httpsGet } from 'node:https';
import { dirname, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { UpdateError } from './core.ts';

const REGISTRY_VERSION = 1;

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
          console.log(`${current}% (${formatBytes(received)}/${formatBytes(total)})`);
        }
      } else if (received >= nextReport) {
        nextReport += 10 * 1024 * 1024;
        console.log(`${formatBytes(received)} downloaded`);
      }
      callback(null, chunk);
    },
  });
}

function httpsResponse(url: URL, headers: Record<string, string>, redirects = 5): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const request = httpsGet(url, { rejectUnauthorized: false, headers }, (response) => {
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
        resolve(httpsResponse(next, headers, redirects - 1));
        return;
      }
      resolve(response);
    });
    request.on('error', reject);
  });
}

async function openDownloadStream(url: URL, userAgent?: string, allowUnauthorized = false): Promise<{ stream: Readable; total: number | undefined }> {
  const headers: Record<string, string> = userAgent ? { 'user-agent': userAgent } : {};
  if (allowUnauthorized) {
    const response = await httpsResponse(url, headers);
    const status = response.statusCode ?? 0;
    if (status !== 200) {
      response.resume();
      throw new UpdateError(`Download failed: HTTP ${status}`);
    }
    return { stream: response, total: parseContentLength(response.headers['content-length']) };
  }
  let response: Response;
  try {
    response = await fetch(url, { headers });
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : '';
    throw new UpdateError(`Download failed${cause}`);
  }
  if (!response.ok) {
    throw new UpdateError(`Download failed: HTTP ${response.status}`);
  }
  if (!response.body) {
    throw new UpdateError('Download response has no body');
  }
  return { stream: Readable.from(response.body), total: parseContentLength(response.headers.get('content-length')) };
}

export async function downloadApk(packageName: string, registryPath: string): Promise<string> {
  const entry = loadRegistry(registryPath)[packageName];
  if (!entry || typeof entry.url !== 'string' || typeof entry.apk !== 'string') {
    throw new UpdateError(`No download link registered for ${packageName}`);
  }
  const url = new URL(entry.url);
  if (url.protocol !== 'https:') {
    throw new UpdateError('APK downloads must use HTTPS');
  }
  const userAgent = typeof entry.userAgent === 'string' ? entry.userAgent : undefined;
  const allowUnauthorized = entry.allowUnauthorized === true;
  const apkPath = resolve(dirname(registryPath), entry.apk);
  mkdirSync(dirname(apkPath), { recursive: true });
  const temporaryPath = `${apkPath}.${process.pid}.download`;

  console.log(`Downloading ${url}`);
  if (allowUnauthorized) {
    console.warn('TLS verification is disabled for this download; APK signature verification is still required');
  }
  const { stream: body, total } = await openDownloadStream(url, userAgent, allowUnauthorized);
  try {
    await pipeline(body, downloadProgress(total), createWriteStream(temporaryPath));
    renameSync(temporaryPath, apkPath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
  console.log(`Downloaded ${apkPath}`);
  return apkPath;
}
