import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dataIdentity, parseDeviceProps, parsePackageDump, parseUsersList, resolveTarget, UpdateError, validateInitialState, validateSplitSupport } from '../src/core/core.ts';
import { DEFAULT_USER_AGENT, downloadApk, loadRegistry } from '../src/core/download.ts';
import { toolCommand } from '../src/core/exec.ts';
import { paint, sgr } from '../src/core/style.ts';
import { apkLocalPath, apkStoragePath } from '../src/desktop/storage.ts';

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
  assert.equal(validateInitialState(state, PACKAGE_NAME, 21, 100), 100);
  assert.equal(state.versionCode, 20);
  assert.equal(state.users[100]?.['installed'], 'true');
  assert.deepEqual(dataIdentity(state, 100), ['/data/user/100/example.app', '123', '456']);
});

test('refuses to remove existing main-space data', () => {
  const dump = DUMP.replace('User 0: ceDataInode=-1 deDataInode=-1 installed=false', 'User 0: ceDataInode=1 deDataInode=2 installed=true');
  const state = parsePackageDump(dump, PACKAGE_NAME);
  assert.throws(() => validateInitialState(state, PACKAGE_NAME, 21, 100), UpdateError);
});

test('validates a parallel space that is not user 100', () => {
  const dump = DUMP.replaceAll('User 100', 'User 10').replaceAll('/data/user/100/', '/data/user/10/');
  const state = parsePackageDump(dump, PACKAGE_NAME);
  assert.equal(validateInitialState(state, PACKAGE_NAME, 21, 10), 10);
  assert.deepEqual(dataIdentity(state, 10), ['/data/user/10/example.app', '123', '456']);
});

test('refuses when the chosen space does not have the app', () => {
  const dump = DUMP.replace('User 100: ceDataInode=123 deDataInode=456 installed=true', 'User 100: ceDataInode=-1 deDataInode=-1 installed=false');
  const state = parsePackageDump(dump, PACKAGE_NAME);
  assert.throws(() => validateInitialState(state, PACKAGE_NAME, 21, 100), /not installed in user 100.*Parallel Space UI/);
});

test('points to the Parallel Space UI when the package is unknown', () => {
  assert.throws(() => parsePackageDump('Packages:\n', PACKAGE_NAME), /Package is not installed.*Parallel Space UI/);
});

test('uses an explicit user among multiple secondary spaces', () => {
  const dump = DUMP.replace('User 100:', 'User 10: ceDataInode=1 deDataInode=2 installed=true\n      dataDir=/data/user/10/example.app\n    User 100:');
  const state = parsePackageDump(dump, PACKAGE_NAME);
  assert.equal(validateInitialState(state, PACKAGE_NAME, 21, 100), 100);
  assert.equal(validateInitialState(state, PACKAGE_NAME, 21, 10), 10);
  assert.throws(() => validateInitialState(state, PACKAGE_NAME, 21, 42), /not installed in user 42/);
  assert.throws(() => validateInitialState(state, PACKAGE_NAME, 21, 0), /Main space cannot be/);
});

test('parses pm list users output', () => {
  const output = 'Users:\n\tUserInfo{0:Owner:c13} running\n\tUserInfo{100:Parallel Space:430} running\n';
  assert.deepEqual(parseUsersList(output), [
    { id: 0, name: 'Owner' },
    { id: 100, name: 'Parallel Space' },
  ]);
  assert.throws(() => parseUsersList('no users here'), UpdateError);
});

test('detects recreated Parallel Space data', () => {
  const before = parsePackageDump(DUMP, PACKAGE_NAME);
  const after = parsePackageDump(DUMP.replace('ceDataInode=123', 'ceDataInode=999'), PACKAGE_NAME);
  assert.notDeepEqual(dataIdentity(before, 100), dataIdentity(after, 100));
});

test('allows ABI split replacement only when the new APK contains ARM64 libraries', () => {
  const state = parsePackageDump(DUMP.replace('splits=[base]', 'splits=[base, config.arm64_v8a]'), PACKAGE_NAME);
  validateSplitSupport(state, ['arm64-v8a']);
  assert.throws(() => validateSplitSupport(state, []), UpdateError);
});

test('rejects a registry with an unsupported schema version', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-registry-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'registry.json');
  writeFileSync(registryPath, JSON.stringify({ version: 2, packages: {} }));
  assert.throws(() => loadRegistry(registryPath), UpdateError);
  writeFileSync(registryPath, JSON.stringify({ packages: {} }));
  assert.throws(() => loadRegistry(registryPath), UpdateError);
  writeFileSync(registryPath, JSON.stringify({ version: 1, packages: {} }));
  assert.deepEqual(loadRegistry(registryPath), {});
});

function serveHttps(context: TestContext, handler: (request: IncomingMessage, response: ServerResponse) => void): Promise<string> {
  const server = createServer(
    {
      key: readFileSync(new URL('fixtures/key.pem', import.meta.url)),
      cert: readFileSync(new URL('fixtures/cert.pem', import.meta.url)),
    },
    handler,
  );
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      context.after(() => {
        server.closeAllConnections();
        server.close();
      });
      resolve(`https://127.0.0.1:${(server.address() as AddressInfo).port}`);
    });
  });
}

test('downloads a registered APK into its configured directory', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  const registryPath = join(directory, 'registry.json');
  const base = await serveHttps(context, (_request, response) => {
    response.end(Buffer.from([1, 2, 3]));
  });
  writeRegistry(registryPath, { 'example.app': { url: `${base}/app.apk`, apk: 'apks/app.apk', allowUnauthorized: true } });
  context.after(() => rmSync(directory, { recursive: true, force: true }));

  const apkPath = await downloadApk('example.app', registryPath);
  assert.deepEqual(readFileSync(apkPath), Buffer.from([1, 2, 3]));
});

test('sends the default user agent and honors registry overrides', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'registry.json');
  const seen: Array<string | undefined> = [];
  const base = await serveHttps(context, (request, response) => {
    seen.push(request.headers['user-agent']);
    response.end(Buffer.from([1]));
  });
  writeRegistry(registryPath, {
    'default.app': { url: `${base}/a.apk`, apk: 'apks/a.apk', allowUnauthorized: true },
    'custom.app': { url: `${base}/b.apk`, apk: 'apks/b.apk', userAgent: 'CustomAgent/1.0', allowUnauthorized: true },
  });
  await downloadApk('default.app', registryPath);
  await downloadApk('custom.app', registryPath);
  assert.deepEqual(seen, [DEFAULT_USER_AGENT, 'CustomAgent/1.0']);
});

test('rejects a registry without a packages object', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-registry-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'registry.json');
  writeFileSync(registryPath, JSON.stringify({ version: 1 }));
  assert.throws(() => loadRegistry(registryPath), UpdateError);
});

function writeRegistry(registryPath: string, packages: Record<string, unknown>): void {
  writeFileSync(registryPath, JSON.stringify({ version: 1, packages }));
}

test('rejects downloading a package with no registered link', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'registry.json');
  writeRegistry(registryPath, {});
  await assert.rejects(downloadApk(PACKAGE_NAME, registryPath), UpdateError);
});

test('uses the registered APK file when the entry has no download link', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'registry.json');
  mkdirSync(join(directory, 'apks'), { recursive: true });
  writeFileSync(join(directory, 'apks', 'local.apk'), 'payload');
  writeRegistry(registryPath, { [PACKAGE_NAME]: { apk: 'apks/local.apk' } });
  assert.equal(await downloadApk(PACKAGE_NAME, registryPath), join(directory, 'apks', 'local.apk'));
});

test('rejects non-HTTPS download links', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'registry.json');
  writeRegistry(registryPath, { [PACKAGE_NAME]: { url: 'http://example.test/app.apk', apk: 'apks/app.apk' } });
  await assert.rejects(downloadApk(PACKAGE_NAME, registryPath), UpdateError);
});

test('rejects a download that fails with an HTTP error', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-download-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const registryPath = join(directory, 'registry.json');
  const base = await serveHttps(context, (_request, response) => {
    response.statusCode = 404;
    response.end('not found');
  });
  writeRegistry(registryPath, { [PACKAGE_NAME]: { url: `${base}/app.apk`, apk: 'apks/app.apk', allowUnauthorized: true } });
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

test('reads the package name from a lone APK argument', () => {
  assert.deepEqual(resolveTarget(['example.app']), { packageName: 'example.app', apk: undefined });
  assert.deepEqual(resolveTarget(['/tmp/app.apk']), { apk: '/tmp/app.apk' });
  assert.deepEqual(resolveTarget(['example.app', '/tmp/app.apk']), { packageName: 'example.app', apk: '/tmp/app.apk' });
});

test('treats an existing file argument as an APK even without the .apk suffix', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'parallel-target-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'payload');
  writeFileSync(file, '');
  assert.deepEqual(resolveTarget([file]), { apk: file });
});

test('derives the registry storage path from the download URL', () => {
  assert.equal(apkStoragePath(new URL('https://acdn.t-bank-app.ru/download_apk/tbank_app.apk')), 'apks/tbank_app.apk');
  assert.equal(apkStoragePath(new URL('https://example.com/dl/app')), 'apks/app.apk');
  assert.equal(apkStoragePath(new URL('https://example.com/app%20v2.apk')), 'apks/app_v2.apk');
  assert.equal(apkStoragePath(new URL('https://example.com/a/..%2Fx.apk')), 'apks/.._x.apk');
  assert.throws(() => apkStoragePath(new URL('https://example.com/')), /APK file name/);
  assert.throws(() => apkStoragePath(new URL('https://example.com/%2e%2e/')), /APK file name/);
});

test('stores picked APK paths relative to the registry directory', () => {
  assert.equal(apkLocalPath('/base/apks/foo.apk', '/base'), 'apks/foo.apk');
  assert.equal(apkLocalPath('/elsewhere/foo.apk', '/base'), '/elsewhere/foo.apk');
});

test('identify rejects URLs that are missing or not HTTPS', (context) => {
  const cli = fileURLToPath(new URL('../src/cli/main.ts', import.meta.url));
  // the runner exports NODE_V8_COVERAGE into inherited envs; point the CLI child at a scratch dir
  // so its coverage is not merged into this test run's report
  const scratch = mkdtempSync(join(tmpdir(), 'parallel-child-coverage-'));
  context.after(() => rmSync(scratch, { recursive: true, force: true }));
  const env = { ...process.env, NODE_V8_COVERAGE: scratch };
  const missing = spawnSync(process.execPath, [cli, '--identify', 'not a url', join(tmpdir(), 'out.apk')], { encoding: 'utf8', env });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Download URL required/);
  const plainHttp = spawnSync(process.execPath, [cli, '--identify', 'http://example.test/app.apk', join(tmpdir(), 'out.apk')], { encoding: 'utf8', env });
  assert.notEqual(plainHttp.status, 0);
  assert.match(plainHttp.stderr, /must use HTTPS/);
  const noDestination = spawnSync(process.execPath, [cli, '--identify', 'https://example.test/app.apk'], { encoding: 'utf8', env });
  assert.notEqual(noDestination.status, 0);
  assert.match(noDestination.stdout, /Usage/);
});

test('identify reads the package name from a local APK without a destination', (context) => {
  const cli = fileURLToPath(new URL('../src/cli/main.ts', import.meta.url));
  const scratch = mkdtempSync(join(tmpdir(), 'parallel-child-coverage-'));
  context.after(() => rmSync(scratch, { recursive: true, force: true }));
  const bin = mkdtempSync(join(tmpdir(), 'parallel-stub-aapt-'));
  context.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(
    join(bin, 'aapt'),
    `#!/bin/sh
if [ "$1" = "--version" ]; then exit 0; fi
echo "package: name='example.app' versionCode='1'"
`,
    { mode: 0o755 },
  );
  const apk = join(scratch, 'any.apk');
  writeFileSync(apk, '');
  const env = { ...process.env, NODE_V8_COVERAGE: scratch, PATH: `${bin}:${process.env['PATH'] ?? ''}` };
  const identified = spawnSync(process.execPath, [cli, '--identify', apk], { encoding: 'utf8', env });
  assert.equal(identified.status, 0, identified.stderr);
  assert.match(identified.stdout, /Read package name from/);
  assert.match(identified.stdout, /"packageName":"example\.app"/);
  assert.match(identified.stdout.trim().split('\n').at(-1) ?? '', /^{"packageName"/);
  assert.ok(!identified.stdout.includes('\x1b'));
  const missingWithoutDestination = spawnSync(process.execPath, [cli, '--identify', join(scratch, 'missing.apk')], { encoding: 'utf8', env });
  assert.notEqual(missingWithoutDestination.status, 0);
  assert.match(missingWithoutDestination.stdout, /Usage/);
});

test('style helper emits truecolor SGR and stays plain off a TTY', () => {
  assert.ok(sgr('success', 'Checks passed').startsWith('\x1b[38;2;127;216;143;48;2;30;33;39m'));
  assert.ok(sgr('error', 'boom').startsWith('\x1b[1;38;2;240;113;120;48;2;30;33;39m'));
  const previous = process.env['NO_COLOR'];
  process.env['NO_COLOR'] = '1';
  try {
    assert.equal(paint('success', 'Checks passed'), 'Checks passed');
  } finally {
    if (previous === undefined) {
      delete process.env['NO_COLOR'];
    } else {
      process.env['NO_COLOR'] = previous;
    }
  }
});

test('resolves the Windows apksigner through its jar', (context) => {
  if (process.platform !== 'win32') {
    assert.deepEqual(toolCommand('apksigner', ['--version']), { executable: 'apksigner', args: ['--version'] });
  }
  const bin = mkdtempSync(join(tmpdir(), 'parallel-stub-apksigner-'));
  context.after(() => rmSync(bin, { recursive: true, force: true }));
  mkdirSync(join(bin, 'lib'), { recursive: true });
  writeFileSync(join(bin, 'apksigner.bat'), '');
  writeFileSync(join(bin, 'lib', 'apksigner.jar'), '');
  const batOnly = mkdtempSync(join(tmpdir(), 'parallel-stub-apksigner-bat-'));
  context.after(() => rmSync(batOnly, { recursive: true, force: true }));
  writeFileSync(join(batOnly, 'apksigner.bat'), '');

  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  const originalPath = process.env['PATH'];
  const originalJavaHome = process.env['JAVA_HOME'];
  delete process.env['JAVA_HOME'];
  Object.defineProperty(process, 'platform', { value: 'win32' });
  process.env['PATH'] = bin;
  context.after(() => {
    Object.defineProperty(process, 'platform', platform!);
    process.env['PATH'] = originalPath;
    if (originalJavaHome === undefined) {
      delete process.env['JAVA_HOME'];
    } else {
      process.env['JAVA_HOME'] = originalJavaHome;
    }
  });

  assert.deepEqual(toolCommand('apksigner', ['verify', 'a b.apk']), { executable: 'java', args: ['-jar', join(bin, 'lib', 'apksigner.jar'), 'verify', 'a b.apk'] });
  assert.deepEqual(toolCommand('adb', ['devices']), { executable: 'adb', args: ['devices'] });
  process.env['JAVA_HOME'] = 'C:\\jdk';
  assert.equal(toolCommand('apksigner', []).executable, join('C:\\jdk', 'bin', 'java.exe'));
  delete process.env['JAVA_HOME'];
  process.env['PATH'] = batOnly;
  assert.throws(() => toolCommand('apksigner', []), UpdateError);
  process.env['PATH'] = '';
  assert.throws(() => toolCommand('apksigner', []), UpdateError);
});
