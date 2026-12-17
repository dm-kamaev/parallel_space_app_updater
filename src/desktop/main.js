import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const coreScript = join(root, "dist", "update_parallel.js");
const bundledRegistry = join(root, "app_links.json");

let mainWindow = null;
let running = false;

function registryPath() {
  return join(app.getPath("userData"), "app_links.json");
}

function ensureRegistry() {
  const target = registryPath();
  if (!existsSync(target)) copyFileSync(bundledRegistry, target);
  return target;
}

function readRegistry() {
  return JSON.parse(readFileSync(ensureRegistry(), "utf8"));
}

function writeRegistry(registry) {
  writeFileSync(registryPath(), JSON.stringify(registry, null, 2));
}

function savePackage(_event, { name, entry }) {
  if (running) throw new Error("An update is running");
  if (typeof name !== "string" || !name.trim()) throw new Error("App ID required");
  let url;
  try {
    url = new URL(entry.url);
  } catch {
    throw new Error("Download URL required");
  }
  if (url.protocol !== "https:") throw new Error("Download URL must use HTTPS");
  if (typeof entry.apk !== "string" || !entry.apk.trim()) throw new Error("Storage path required");
  const saved = { url: entry.url, apk: entry.apk };
  if (typeof entry.userAgent === "string" && entry.userAgent.trim()) saved.userAgent = entry.userAgent;
  if (entry.allowUnauthorized === true) saved.allowUnauthorized = true;
  const registry = readRegistry();
  registry.packages[name.trim()] = saved;
  writeRegistry(registry);
}

function removePackage(_event, name) {
  if (running) throw new Error("An update is running");
  const registry = readRegistry();
  if (!(name in registry.packages)) throw new Error(`Unknown package: ${name}`);
  delete registry.packages[name];
  writeRegistry(registry);
}

function toolPaths() {
  const home = app.getPath("home");
  const sdk = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    join(home, "Android", "Sdk"),
    join(home, "Library", "Android", "sdk"),
  ].find(path => path && existsSync(path));
  const dirs = [];
  if (sdk) {
    dirs.push(join(sdk, "platform-tools"));
    try {
      const versions = readdirSync(join(sdk, "build-tools")).sort().reverse();
      if (versions.length > 0) dirs.push(join(sdk, "build-tools", versions[0]));
    } catch {
      // no build-tools directory; the CLI will report the missing tool
    }
  }
  dirs.push("/opt/homebrew/bin", "/usr/local/bin");
  return dirs;
}

function childEnv() {
  const env = { ...process.env };
  env.ELECTRON_RUN_AS_NODE = "1";
  env.PATH = [...toolPaths(), process.env.PATH ?? ""].join(delimiter);
  return env;
}

function runUpdate(event, { packageName, apk, apply }) {
  if (running) return;
  running = true;
  const send = line => event.sender.send("log", String(line));
  const finish = code => {
    running = false;
    event.sender.send("exit", code);
  };
  try {
    const args = [coreScript, "--registry", ensureRegistry()];
    if (apply) args.push("--apply");
    args.push(packageName);
    if (apk) args.push(apk);
    const child = spawn(process.execPath, args, { env: childEnv(), stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [child.stdout, child.stderr]) {
      const reader = createInterface({ input: stream });
      reader.on("line", send);
    }
    child.on("error", error => send(error.message));
    child.on("close", code => finish(code ?? 1));
  } catch (error) {
    send(error instanceof Error ? error.message : String(error));
    finish(1);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 760,
    height: 640,
    backgroundColor: "#f5f5f7",
    webPreferences: {
      preload: join(here, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(join(here, "index.html"));
}

app.whenReady().then(() => {
  ipcMain.handle("registry:list", () => readRegistry().packages);
  ipcMain.handle("registry:save", savePackage);
  ipcMain.handle("registry:remove", removePackage);
  ipcMain.handle("pick-apk", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openFile"],
      filters: [{ name: "APK", extensions: ["apk"] }],
    });
    return result.canceled ? null : result.filePaths[0];
  });
  ipcMain.handle("run-update", (event, options) => runUpdate(event, options));
  createWindow();
});

app.on("window-all-closed", () => app.quit());
