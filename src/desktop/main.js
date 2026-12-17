import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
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
  copyFileSync(bundledRegistry, target);
  return target;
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
    height: 560,
    webPreferences: {
      preload: join(here, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(join(here, "index.html"));
}

app.whenReady().then(() => {
  ipcMain.handle("registry:list", () => Object.keys(JSON.parse(readFileSync(ensureRegistry(), "utf8")).packages));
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
