import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { detectLang, getLang, setLang, t } from './i18n.js';
import { apkLocalPath, apkStoragePath } from './storage.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const coreScript = join(root, 'dist', 'cli', 'main.js');
const bundledRegistry = join(root, 'registry.json');

let mainWindow: BrowserWindow | null = null;
let running = false;

function registryPath(): string {
  return join(app.getPath('userData'), 'registry.json');
}

function readLang(): Lang {
  try {
    const saved = (JSON.parse(readFileSync(join(app.getPath('userData'), 'settings.json'), 'utf8')) as { lang?: unknown }).lang;
    if (saved === 'ru' || saved === 'en') {
      return saved;
    }
  } catch {
    // no settings file yet; fall through to the system locale
  }
  return detectLang(app.getLocale());
}

// a crash mid-write would truncate the file, so write beside it and rename over
function writeJson(path: string, value: unknown): void {
  const json = JSON.stringify(value, null, 2);
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, json);
    try {
      renameSync(temporary, path);
    } catch {
      // Windows can refuse to rename over a file another process holds open; write in place instead
      writeFileSync(path, json);
    }
  } finally {
    rmSync(temporary, { force: true });
  }
}

function saveLang(lang: Lang): void {
  writeJson(join(app.getPath('userData'), 'settings.json'), { lang });
}

function ensureRegistry(): string {
  const target = registryPath();
  if (!existsSync(target)) {
    copyFileSync(bundledRegistry, target);
  }
  return target;
}

function readRegistry(): Registry {
  return JSON.parse(readFileSync(ensureRegistry(), 'utf8')) as Registry;
}

function writeRegistry(registry: Registry): void {
  writeJson(registryPath(), registry);
}

async function identifyPackage(event: IpcMainInvokeEvent, source: string, destination?: string, userAgent?: string, allowUnauthorized = false): Promise<string> {
  const args = [coreScript, '--lang', getLang(), '--identify', source];
  if (destination) {
    args.push(destination);
  }
  if (userAgent) {
    args.push('--user-agent', userAgent);
  }
  if (allowUnauthorized) {
    args.push('--insecure');
  }
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, args, { env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    for (const stream of [child.stdout, child.stderr]) {
      if (!stream) {
        continue;
      }
      const reader = createInterface({ input: stream });
      reader.on('line', (line) => {
        if (stream === child.stdout) {
          out += `${line}\n`;
        } else {
          err += `${line}\n`;
        }
        if (!line.startsWith('{"packageName"')) {
          event.sender.send('log', line);
        }
      });
    }
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim() || t('identifyExited', { code })))));
  });
  let result: { packageName?: string } = {};
  try {
    result = JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as { packageName?: string };
  } catch {
    // fall through to the check below
  }
  if (!result.packageName) {
    throw new Error(t('cannotReadPackageName'));
  }
  return result.packageName;
}

async function savePackageAndIdentify(event: IpcMainInvokeEvent, payload: unknown): Promise<string> {
  if (running) {
    throw new Error(t('updateRunning'));
  }
  const { name, entry } = payload as { name?: unknown; entry?: unknown };
  if (typeof name !== 'string') {
    throw new Error(t('appIdRequired'));
  }
  if (typeof entry !== 'object' || entry === null) {
    throw new Error(t('urlRequired'));
  }
  const fields = entry as { url?: unknown; apkPath?: unknown; userAgent?: unknown; allowUnauthorized?: unknown };
  const registryDir = dirname(registryPath());
  let saved: PackageEntry;
  let identifySource: string;
  let identifyDestination: string | undefined;
  if (typeof fields.apkPath === 'string' && fields.apkPath.trim()) {
    const picked = isAbsolute(fields.apkPath.trim()) ? fields.apkPath.trim() : resolve(registryDir, fields.apkPath.trim());
    if (!existsSync(picked) || !statSync(picked).isFile()) {
      throw new Error(t('apkMissing', { path: picked }));
    }
    const stored = join(registryDir, 'apks', basename(picked));
    if (resolve(picked) !== resolve(stored)) {
      mkdirSync(dirname(stored), { recursive: true });
      copyFileSync(picked, stored);
    }
    saved = { apk: apkLocalPath(stored, registryDir) };
    identifySource = stored;
  } else {
    if (typeof fields.url !== 'string') {
      throw new Error(t('urlRequired'));
    }
    let url: URL;
    try {
      url = new URL(fields.url);
    } catch {
      throw new Error(t('urlRequired'));
    }
    if (url.protocol !== 'https:') {
      throw new Error(t('urlMustBeHttps'));
    }
    let apk: string;
    try {
      apk = apkStoragePath(url);
    } catch {
      throw new Error(t('apkNameFromUrl', { url: String(url) }));
    }
    saved = { url: fields.url, apk };
    if (typeof fields.userAgent === 'string' && fields.userAgent.trim()) {
      saved.userAgent = fields.userAgent;
    }
    if (fields.allowUnauthorized === true) {
      saved.allowUnauthorized = true;
    }
    identifySource = fields.url;
    identifyDestination = resolve(registryDir, saved.apk);
  }
  const key = name.trim();
  let packageName = key;
  if (!packageName) {
    packageName = await identifyPackage(event, identifySource, identifyDestination, saved.userAgent, saved.allowUnauthorized === true);
  } else {
    const previous = readRegistry().packages[key];
    if (previous !== undefined && (previous.url ?? resolve(registryDir, previous.apk)) !== identifySource) {
      // the source changed, so re-read the App ID instead of trusting the key
      const identified = await identifyPackage(event, identifySource, identifyDestination, saved.userAgent, saved.allowUnauthorized === true);
      if (identified !== packageName) {
        throw new Error(t('apkPackageMismatch', { actual: identified, expected: packageName }));
      }
    }
  }
  const registry = readRegistry();
  registry.packages[packageName] = saved;
  writeRegistry(registry);
  return packageName;
}

function removePackage(_event: IpcMainInvokeEvent, name: unknown): void {
  if (running) {
    throw new Error(t('updateRunning'));
  }
  if (typeof name !== 'string') {
    throw new Error(t('unknownPackage', { name: String(name) }));
  }
  const registry = readRegistry();
  if (!(name in registry.packages)) {
    throw new Error(t('unknownPackage', { name }));
  }
  delete registry.packages[name];
  writeRegistry(registry);
}

function toolPaths(): string[] {
  const home = app.getPath('home');
  const sdk = [
    process.env['ANDROID_HOME'],
    process.env['ANDROID_SDK_ROOT'],
    join(home, 'Android', 'Sdk'),
    join(home, 'Library', 'Android', 'sdk'),
    process.env['LOCALAPPDATA'] && join(process.env['LOCALAPPDATA'], 'Android', 'Sdk'),
  ].find((path) => path && existsSync(path));
  const dirs: string[] = [];
  if (sdk) {
    dirs.push(join(sdk, 'platform-tools'));
    try {
      // numeric, not lexicographic: string sort ranks "9.0.0" above "35.0.0"
      const versions = readdirSync(join(sdk, 'build-tools')).sort((a, b) => Number.parseInt(b, 10) - Number.parseInt(a, 10));
      if (versions.length > 0) {
        dirs.push(join(sdk, 'build-tools', versions[0]!));
      }
    } catch {
      // no build-tools directory; the CLI will report the missing tool
    }
  }
  dirs.push('/opt/homebrew/bin', '/usr/local/bin');
  return dirs;
}

function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  env['ELECTRON_RUN_AS_NODE'] = '1';
  // Windows env keys are case-insensitive; drop every PATH variant so the child sees only the prepended one
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === 'PATH') {
      delete env[key];
    }
  }
  env['PATH'] = [...toolPaths(), process.env['PATH'] ?? ''].join(delimiter);
  return env;
}

function runUpdate(event: IpcMainInvokeEvent, options: unknown): void {
  if (running) {
    throw new Error(t('updateRunning'));
  }
  running = true;
  const send = (line: unknown) => event.sender.send('log', String(line));
  let finished = false;
  const finish = (code: number) => {
    // spawn can fail without ever emitting close; running must not stay stuck
    if (finished) {
      return;
    }
    finished = true;
    running = false;
    event.sender.send('exit', code);
  };
  try {
    const { packageName, apply, user } = options as { packageName?: unknown; apply?: unknown; user?: unknown };
    const name = typeof packageName === 'string' ? packageName.trim() : '';
    if (!name) {
      throw new Error(t('packageNameRequired'));
    }
    const args = [coreScript, '--lang', getLang(), '--registry', ensureRegistry()];
    if (apply) {
      args.push('--apply');
    }
    if (typeof user !== 'number' || !Number.isInteger(user) || user <= 0) {
      throw new Error(t('spaceRequired'));
    }
    args.push('--user', String(user));
    args.push(name);
    const child = spawn(process.execPath, args, { env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) {
      if (!stream) {
        continue;
      }
      const reader = createInterface({ input: stream });
      reader.on('line', send);
    }
    child.on('error', (error) => {
      send(error.message);
      finish(1);
    });
    child.on('close', (code) => finish(code ?? 1));
  } catch (error) {
    send(error instanceof Error ? error.message : String(error));
    finish(1);
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 760,
    height: 640,
    backgroundColor: '#f5f5f7',
    icon: join(root, 'build', 'icon.png'),
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(join(here, 'index.html'));
}

// Electron withholds `ready` until the ESM entry finishes evaluating, so a top-level `await app.whenReady()` here would deadlock.
app.on('ready', () => {
  setLang(readLang());
  ipcMain.handle('lang', (_event, current?: unknown) => {
    if (current === 'ru' || current === 'en') {
      setLang(current);
      saveLang(current);
    }
    return getLang();
  });
  ipcMain.handle('registry:list', () => readRegistry().packages);
  ipcMain.handle('registry:save', savePackageAndIdentify);
  ipcMain.handle('registry:remove', removePackage);
  ipcMain.handle('pick-apk', async () => {
    const downloaded = join(app.getPath('userData'), 'apks');
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      filters: [{ name: 'APK', extensions: ['apk'] }],
      ...(existsSync(downloaded) ? { defaultPath: downloaded } : {}),
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle('run-update', runUpdate);
  ipcMain.handle('users:list', async () => {
    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        const child = spawn(process.execPath, [coreScript, '--lang', getLang(), '--users'], { env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        child.stdout.on('data', (chunk: Buffer) => (out += chunk));
        child.stderr.on('data', (chunk: Buffer) => (err += chunk));
        child.on('error', reject);
        child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim() || t('usersExited', { code })))));
      });
      // --users exits 0 with {"error": …} when adb fails; only a real list is a list
      const parsed: unknown = JSON.parse(stdout);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  ipcMain.handle('device-info', async () => {
    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        const child = spawn(process.execPath, [coreScript, '--lang', getLang(), '--device-info'], { env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        child.stdout.on('data', (chunk: Buffer) => (out += chunk));
        child.stderr.on('data', (chunk: Buffer) => (err += chunk));
        child.on('error', reject);
        child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim() || t('deviceInfoExited', { code })))));
      });
      return JSON.parse(stdout) as DeviceInfo;
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) } as DeviceInfo;
    }
  });
  createWindow();
});

app.on('window-all-closed', () => app.quit());
