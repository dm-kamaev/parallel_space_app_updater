import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { dataIdentity, parseDeviceProps, parsePackageDump, UpdateError, validateInitialState, validateSplitSupport } from '../src/core/core.ts';
import { downloadApk, loadRegistry } from '../src/core/download.ts';

const PACKAGE_NAME = 'example.app';
const DUMP = `Packages:
  Package [example.app] (abc123):
    codePath=/data/app/example
    versionCode=20 minSdk=26
    splits=[base]
    User 0: ceDataInode=-1 deDataInode=-1 installed=false
      dataDir=null
    User 100: ceDataInode=123 deDataInode=456 installed=true
      dataDir=/data/user/100/example.app
Queries:
`;

test('parses and validates a Parallel Space-only installation', () => {
  const state = parsePackageDump(DUMP, PACKAGE_NAME);
  validateInitialState(state, PACKAGE_NAME, 21);
  assert.equal(state.versionCode, 20);
  assert.equal(state.users[100]?.['installed'], 'true');
  assert.deepEqual(dataIdentity(state), ['/data/user/100/example.app', '123', '456']);
});

test('refuses to remove existing main-space data', () => {
  const dump = DUMP.replace('User 0: ceDataInode=-1 deDataInode=-1 installed=false', 'User 0: ceDataInode=1 deDataInode=2 installed=true');
  const state = parsePackageDump(dump, PACKAGE_NAME);
  assert.throws(() => validateInitialState(state, PACKAGE_NAME, 21), UpdateError);
});

test('detects recreated Parallel Space data', () => {
  const before = parsePackageDump(DUMP, PACKAGE_NAME);
  const after = parsePackageDump(DUMP.replace('ceDataInode=123', 'ceDataInode=999'), PACKAGE_NAME);
  assert.notDeepEqual(dataIdentity(before), dataIdentity(after));
});

test('allows ABI split replacement only when the new APK contains ARM64 libraries', () => {
  const state = parsePackageDump(DUMP.replace('splits=[base]', 'splits=[base, config.arm64_v8a]'), PACKAGE_NAME);
  validateSplitSupport(state, ['arm64-v8a']);
  assert.throws(() => validateSplitSupport(state, []), UpdateError);
});

test('rejects a registry with an unsupported schema version', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-registry-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'app_links.json');
  writeFileSync(registryPath, JSON.stringify({ version: 2, packages: {} }));
  assert.throws(() => loadRegistry(registryPath), UpdateError);
  writeFileSync(registryPath, JSON.stringify({ packages: {} }));
  assert.throws(() => loadRegistry(registryPath), UpdateError);
  writeFileSync(registryPath, JSON.stringify({ version: 1, packages: {} }));
  assert.deepEqual(loadRegistry(registryPath), {});
});

test('downloads a registered APK into its configured directory', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  const registryPath = join(directory, 'app_links.json');
  writeFileSync(
    registryPath,
    JSON.stringify({
      version: 1,
      packages: {
        'example.app': { url: 'https://example.test/app.apk', apk: 'apks/app.apk' },
      },
    }),
  );
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(Uint8Array.from([1, 2, 3]));
  context.after(() => {
    globalThis.fetch = originalFetch;
    rmSync(directory, { recursive: true, force: true });
  });

  const apkPath = await downloadApk('example.app', registryPath);
  assert.deepEqual(readFileSync(apkPath), Buffer.from([1, 2, 3]));
});

test('rejects a registry without a packages object', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-registry-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'app_links.json');
  writeFileSync(registryPath, JSON.stringify({ version: 1 }));
  assert.throws(() => loadRegistry(registryPath), UpdateError);
});

function writeRegistry(registryPath: string, packages: Record<string, unknown>): void {
  writeFileSync(registryPath, JSON.stringify({ version: 1, packages }));
}

test('rejects downloading a package with no registered link', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'app_links.json');
  writeRegistry(registryPath, {});
  await assert.rejects(downloadApk(PACKAGE_NAME, registryPath), UpdateError);
});

test('rejects non-HTTPS download links', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'app_links.json');
  writeRegistry(registryPath, { [PACKAGE_NAME]: { url: 'http://example.test/app.apk', apk: 'apks/app.apk' } });
  await assert.rejects(downloadApk(PACKAGE_NAME, registryPath), UpdateError);
});

test('rejects a download that fails with an HTTP error', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'app_links.json');
  writeRegistry(registryPath, { [PACKAGE_NAME]: { url: 'https://example.test/app.apk', apk: 'apks/app.apk' } });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('not found', { status: 404 });
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  await assert.rejects(downloadApk(PACKAGE_NAME, registryPath), UpdateError);
});

test('parses device properties from getprop output', () => {
  const output = ['[ro.product.manufacturer]: [samsung]', '[ro.product.model]: [SM-G991B]', '[ro.build.version.release]: [14]', '[ro.build.version.sdk]: [34]'].join('\n');
  assert.deepEqual(parseDeviceProps(output), {
    manufacturer: 'samsung',
    model: 'SM-G991B',
    android: '14',
  });
});
