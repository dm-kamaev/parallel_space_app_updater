#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { get as httpsGet } from "node:https";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const PARALLEL_USER = 100;
const MAIN_USER = 0;
const APP_LINKS = fileURLToPath(new URL("./app_links.json", import.meta.url));

interface UserState {
  [key: string]: string | undefined;
}

export interface PackageState {
  versionCode: number;
  codePath: string;
  splits: string[];
  users: Record<number, UserState>;
}

export class UpdateError extends Error {}

function run(command: string[], check = true): string {
  const [executable, ...args] = command;
  if (!executable) throw new UpdateError("Empty command");
  const result = spawnSync(executable, args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const output = result.stdout ?? "";
  const changesPackages = command[0] === "adb" && (command[1] === "install" || command[1] === "shell" && command[2] === "pm" && command[3] === "uninstall");
  if (check && (result.error || result.status !== 0 || changesPackages && !output.includes("Success"))) {
    const details = `${output}${result.stderr ?? ""}`.trim();
    throw new UpdateError(`Command failed: ${command.join(" ")}\n${result.error?.message ?? details}`);
  }
  return output;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parsePackageDump(text: string, packageName: string): PackageState {
  const match = new RegExp(`^  Package \\[${escapeRegExp(packageName)}\\].*$`, "m").exec(text);
  if (!match) throw new UpdateError(`Package is not installed: ${packageName}`);
  let section = text.slice(match.index);
  const nextPackage = /^  Package \[/m.exec(section.slice(match[0].length));
  if (nextPackage) section = section.slice(0, match[0].length + nextPackage.index);

  const version = /^    versionCode=(\d+)/m.exec(section);
  const codePath = /^    codePath=(.+)$/m.exec(section);
  const splits = /^    splits=\[([^\]]*)\]/m.exec(section);
  if (!version || !codePath || !splits) throw new UpdateError(`Cannot parse package details: ${packageName}`);

  const users: Record<number, UserState> = {};
  const userPattern = /^    User (\d+): /gm;
  let userMatch: RegExpExecArray | null;
  while ((userMatch = userPattern.exec(section)) !== null) {
    const blockStart = userPattern.lastIndex;
    const remainder = section.slice(blockStart);
    const blockEnd = remainder.search(/^    User \d+:|^Queries:/m);
    const block = blockEnd === -1 ? remainder : remainder.slice(0, blockEnd);
    const values: UserState = {};
    for (const value of block.matchAll(/(\w+)=([^\s]+)/g)) values[value[1]!] = value[2]!;
    users[Number(userMatch[1])] = values;
  }

  return {
    versionCode: Number(version[1]),
    codePath: codePath[1]!.trim(),
    splits: splits[1]!.split(",").map(split => split.trim()),
    users,
  };
}

function packageState(packageName: string): PackageState {
  return parsePackageDump(run(["adb", "shell", "dumpsys", "package", packageName]), packageName);
}

export function validateInitialState(state: PackageState, packageName: string, newVersion: number): void {
  const parallel = state.users[PARALLEL_USER];
  if (!parallel || parallel.installed !== "true") {
    throw new UpdateError(`${packageName} is not installed in Parallel Space (user ${PARALLEL_USER})`);
  }
  if (state.users[MAIN_USER]?.installed === "true") {
    throw new UpdateError(`Refusing to erase existing main-space data for ${packageName}`);
  }
  if (parallel.dataDir !== `/data/user/${PARALLEL_USER}/${packageName}`) {
    throw new UpdateError("Parallel Space data directory is missing or unexpected");
  }
  if (newVersion < state.versionCode) {
    throw new UpdateError(`Refusing downgrade from ${state.versionCode} to ${newVersion}`);
  }
}

export function validateSplitSupport(state: PackageState, nativeCodes: string[]): void {
  if (state.splits.some(split => split !== "base" && split !== "config.arm64_v8a")) {
    throw new UpdateError("Only base and config.arm64_v8a splits are supported");
  }
  if (state.splits.includes("config.arm64_v8a") && !nativeCodes.includes("arm64-v8a")) {
    throw new UpdateError("New APK lacks ARM64 libraries required to replace the ABI split");
  }
}

export function dataIdentity(state: PackageState): Array<string | undefined> {
  const user = state.users[PARALLEL_USER]!;
  return [user.dataDir, user.ceDataInode, user.deDataInode];
}

function apkInfo(apk: string): { packageName: string; versionCode: number; nativeCodes: string[] } {
  const badging = run(["aapt", "dump", "badging", apk]);
  const match = /^package: name='([^']+)' versionCode='(\d+)'/m.exec(badging);
  if (!match) throw new UpdateError("Cannot read APK package and version");
  const nativeCodeLine = /^native-code: (.*)$/m.exec(badging)?.[1] ?? "";
  const nativeCodes = Array.from(nativeCodeLine.matchAll(/'([^']+)'/g), code => code[1]!);
  return { packageName: match[1]!, versionCode: Number(match[2]), nativeCodes };
}

function certificateDigests(apk: string): Set<string> {
  const output = run(["apksigner", "verify", "--print-certs", apk]);
  const digests = new Set(Array.from(output.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/g), match => match[1]));
  if (digests.size === 0) throw new UpdateError(`Cannot verify APK signature: ${apk}`);
  return digests;
}

function sameCertificates(left: Set<string>, right: Set<string>): boolean {
  return left.size === right.size && Array.from(left).every(digest => right.has(digest));
}

function httpsResponse(url: URL, headers: Record<string, string>, redirects = 5): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const request = httpsGet(url, { rejectUnauthorized: false, headers }, response => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        if (redirects === 0) {
          reject(new UpdateError("Too many download redirects"));
          return;
        }
        const next = new URL(response.headers.location, url);
        if (next.protocol !== "https:") {
          reject(new UpdateError("APK redirects must use HTTPS"));
          return;
        }
        resolve(httpsResponse(next, headers, redirects - 1));
        return;
      }
      resolve(response);
    });
    request.on("error", reject);
  });
}

async function openDownloadStream(url: URL, userAgent?: string, allowUnauthorized = false): Promise<Readable> {
  const headers: Record<string, string> = userAgent ? { "user-agent": userAgent } : {};
  if (allowUnauthorized) {
    const response = await httpsResponse(url, headers);
    const status = response.statusCode ?? 0;
    if (status !== 200) {
      response.resume();
      throw new UpdateError(`Download failed: HTTP ${status}`);
    }
    return response;
  }
  const response = await fetch(url, { headers });
  if (!response.ok) throw new UpdateError(`Download failed: HTTP ${response.status}`);
  if (!response.body) throw new UpdateError("Download response has no body");
  return Readable.from(response.body);
}

export async function downloadApk(packageName: string, registryPath = APP_LINKS): Promise<string> {
  const registry = JSON.parse(readFileSync(registryPath, "utf8")) as Record<string, { url?: unknown; apk?: unknown; userAgent?: unknown; allowUnauthorized?: unknown }>;
  const entry = registry[packageName];
  if (!entry || typeof entry.url !== "string" || typeof entry.apk !== "string") {
    throw new UpdateError(`No download link registered for ${packageName}`);
  }
  const url = new URL(entry.url);
  if (url.protocol !== "https:") throw new UpdateError("APK downloads must use HTTPS");
  const userAgent = typeof entry.userAgent === "string" ? entry.userAgent : undefined;
  const allowUnauthorized = entry.allowUnauthorized === true;
  const apkPath = resolve(dirname(registryPath), entry.apk);
  mkdirSync(dirname(apkPath), { recursive: true });
  const temporaryPath = `${apkPath}.${process.pid}.download`;

  console.log(`Downloading ${url}`);
  if (allowUnauthorized) console.warn("TLS verification is disabled for this download; APK signature verification is still required");
  const body = await openDownloadStream(url, userAgent, allowUnauthorized);
  try {
    await pipeline(body, createWriteStream(temporaryPath));
    renameSync(temporaryPath, apkPath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
  console.log(`Downloaded ${apkPath}`);
  return apkPath;
}

async function setAirplaneMode(enabled: boolean): Promise<void> {
  run(["adb", "shell", "cmd", "connectivity", "airplane-mode", enabled ? "enable" : "disable"]);
  const expected = enabled ? "1" : "0";
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (run(["adb", "shell", "settings", "get", "global", "airplane_mode_on"]).trim() === expected) return;
    await delay(250);
  }
  throw new UpdateError(`Airplane mode did not change to ${expected}`);
}

export async function update(packageName: string, apk: string | undefined, apply: boolean): Promise<void> {
  for (const tool of ["adb", "aapt", "apksigner"]) {
    if (spawnSync(tool, ["--version"], { stdio: "ignore" }).error) throw new UpdateError(`Required tool is missing: ${tool}`);
  }
  if (run(["adb", "get-state"]).trim() !== "device") throw new UpdateError("Connect exactly one authorized Android device");
  const apkPath = apk === undefined ? await downloadApk(packageName) : resolve(apk);
  if (!existsSync(apkPath) || !statSync(apkPath).isFile()) throw new UpdateError(`APK does not exist: ${apkPath}`);

  const info = apkInfo(apkPath);
  if (info.packageName !== packageName) throw new UpdateError(`APK package is ${info.packageName}, expected ${packageName}`);
  const before = packageState(packageName);
  validateInitialState(before, packageName, info.versionCode);
  validateSplitSupport(before, info.nativeCodes);

  const directory = mkdtempSync(join(tmpdir(), "parallel-update-"));
  try {
    const installedApk = join(directory, "installed.apk");
    run(["adb", "pull", `${before.codePath}/base.apk`, installedApk]);
    if (!sameCertificates(certificateDigests(installedApk), certificateDigests(apkPath))) {
      throw new UpdateError("APK signing certificate differs from the installed app");
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  console.log(`Checks passed: ${packageName} ${before.versionCode} -> ${info.versionCode}`);
  if (!apply) {
    console.log("Read-only mode; rerun with --apply to update");
    return;
  }

  const originalAirplane = run(["adb", "shell", "settings", "get", "global", "airplane_mode_on"]).trim();
  if (originalAirplane !== "0" && originalAirplane !== "1") throw new UpdateError("Cannot read airplane mode state");
  let airplaneChanged = false;
  let installAttempted = false;
  let mainRemoved = false;
  try {
    if (originalAirplane === "0") {
      airplaneChanged = true;
      await setAirplaneMode(true);
    }
    installAttempted = true;
    run(["adb", "install", "-r", apkPath]);
    run(["adb", "shell", "pm", "uninstall", "--user", String(MAIN_USER), packageName]);
    mainRemoved = true;
    const after = packageState(packageName);
    validateInitialState(after, packageName, info.versionCode);
    if (after.splits.length !== 1 || after.splits[0] !== "base") {
      throw new UpdateError("Update did not remove the obsolete split APKs");
    }
    if (after.versionCode !== info.versionCode) {
      throw new UpdateError(`Installed version is ${after.versionCode}, expected ${info.versionCode}`);
    }
    if (JSON.stringify(dataIdentity(after)) !== JSON.stringify(dataIdentity(before))) {
      throw new UpdateError("Parallel Space data directory changed; app data may have been reset");
    }
    console.log(`Updated ${packageName}; main space removed and Parallel Space data preserved`);
  } finally {
    if (installAttempted && !mainRemoved) {
      const result = run(["adb", "shell", "pm", "uninstall", "--user", String(MAIN_USER), packageName], false);
      if (!result.includes("Success")) console.error("WARNING: remove the temporarily installed main-space app manually");
    }
    if (airplaneChanged) await setAirplaneMode(false);
  }
}

function usage(): void {
  console.log("Usage: node update_parallel.ts [--apply] PACKAGE [APK]");
  console.log("Without APK, downloads PACKAGE from app_links.json");
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    usage();
    return 0;
  }
  const apply = args.includes("--apply");
  const positional = args.filter(argument => argument !== "--apply");
  if (positional.length < 1 || positional.length > 2 || positional.some(argument => argument.startsWith("--"))) {
    usage();
    return 1;
  }
  try {
    await update(positional[0]!, positional[1], apply);
    return 0;
  } catch (error) {
    console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(resolve(invokedPath)).href) {
  process.exitCode = await main();
}
