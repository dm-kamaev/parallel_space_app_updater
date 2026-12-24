import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deviceState, getAirplaneMode, installApk, packageState, pullApk, setAirplaneMode, uninstallMainUser } from './adb.ts';
import { apkInfo, certificateDigests } from './apk.ts';
import { dataIdentity, sameCertificates, UpdateError, validateInitialState, validateSplitSupport } from './core.ts';
import { downloadApk, downloadToFile } from './download.ts';
import { requireTools } from './exec.ts';
import { paint } from './style.ts';

export async function identify(source: string, destination: string | undefined, userAgent?: string, allowUnauthorized = false): Promise<string> {
  if (existsSync(source) && statSync(source).isFile()) {
    requireTools(['aapt']);
    console.log(paint('text', `Read package name from ${source}`));
    return apkInfo(source).packageName;
  }
  let target: URL;
  try {
    target = new URL(source);
  } catch {
    throw new UpdateError('Download URL required');
  }
  if (target.protocol !== 'https:') {
    throw new UpdateError('APK downloads must use HTTPS');
  }
  if (destination === undefined) {
    throw new UpdateError('APK destination required');
  }
  requireTools(['aapt']);
  await downloadToFile(target, destination, userAgent, allowUnauthorized);
  return apkInfo(destination).packageName;
}

export async function update(packageName: string | undefined, apk: string | undefined, apply: boolean, registryPath: string, user: number): Promise<void> {
  requireTools(['adb', 'aapt', 'apksigner']);
  if (deviceState() !== 'device') {
    throw new UpdateError('Connect exactly one authorized Android device');
  }
  if (apk === undefined && packageName === undefined) {
    throw new UpdateError('Provide PACKAGE or an APK file');
  }
  const apkPath = apk === undefined ? await downloadApk(packageName!, registryPath) : resolve(apk);
  if (!existsSync(apkPath) || !statSync(apkPath).isFile()) {
    throw new UpdateError(`APK does not exist: ${apkPath}`);
  }

  const info = apkInfo(apkPath);
  if (packageName !== undefined && info.packageName !== packageName) {
    throw new UpdateError(`APK package is ${info.packageName}, expected ${packageName}`);
  }
  packageName = info.packageName;
  console.log(paint('text', `Checking ${packageName}`));
  const before = packageState(packageName);
  const parallelUser = validateInitialState(before, packageName, info.versionCode, user);
  validateSplitSupport(before, info.nativeCodes);

  const directory = mkdtempSync(join(tmpdir(), 'parallel-update-'));
  try {
    const installedApk = join(directory, 'installed.apk');
    pullApk(`${before.codePath}/base.apk`, installedApk);
    if (!sameCertificates(certificateDigests(installedApk), certificateDigests(apkPath))) {
      throw new UpdateError('APK signing certificate differs from the installed app');
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  console.log(paint('success', `Checks passed: ${packageName} version ${before.versionCode} -> ${info.versionCode}`));
  if (!apply) {
    console.log(paint('text', 'Read-only mode; rerun with --apply to update'));
    return;
  }

  const originalAirplane = getAirplaneMode();
  let airplaneChanged = false;
  let installAttempted = false;
  let mainRemoved = false;
  try {
    if (originalAirplane === '0') {
      airplaneChanged = true;
      await setAirplaneMode(true);
    }
    installAttempted = true;
    installApk(apkPath);
    uninstallMainUser(packageName);
    mainRemoved = true;
    const after = packageState(packageName);
    validateInitialState(after, packageName, info.versionCode, parallelUser);
    if (after.splits.length !== 1 || after.splits[0] !== 'base') {
      throw new UpdateError('Update did not remove the obsolete split APKs');
    }
    if (after.versionCode !== info.versionCode) {
      throw new UpdateError(`Installed version is ${after.versionCode}, expected ${info.versionCode}`);
    }
    if (JSON.stringify(dataIdentity(after, parallelUser)) !== JSON.stringify(dataIdentity(before, parallelUser))) {
      throw new UpdateError('Parallel Space data directory changed; app data may have been reset');
    }
    console.log(paint('success', `Updated ${packageName}; main space removed and Parallel Space data preserved`));
  } finally {
    if (installAttempted && !mainRemoved) {
      const result = uninstallMainUser(packageName, false);
      if (!result.includes('Success')) {
        console.error(paint('warning', 'WARNING: remove the temporarily installed main-space app manually'));
      }
    }
    if (airplaneChanged) {
      await setAirplaneMode(false);
    }
  }
}
