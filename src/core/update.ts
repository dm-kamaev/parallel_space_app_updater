import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deviceState, getAirplaneMode, installApk, packageState, pullApk, setAirplaneMode, uninstallMainUser } from './adb.ts';
import { apkInfo, certificateDigests } from './apk.ts';
import { dataIdentity, sameCertificates, UpdateError, validateInitialState, validateSplitSupport } from './core.ts';
import { downloadApk, downloadToFile } from './download.ts';
import { requireTools } from './exec.ts';
import { t } from './i18n.ts';
import { paint } from './style.ts';

export async function identify(source: string, destination: string | undefined, userAgent?: string, allowUnauthorized = false): Promise<string> {
  if (existsSync(source) && statSync(source).isFile()) {
    requireTools(['aapt']);
    console.log(paint('text', t('readPackageName', { path: source })));
    return apkInfo(source).packageName;
  }
  let target: URL;
  try {
    target = new URL(source);
  } catch {
    throw new UpdateError(t('urlRequired'));
  }
  if (target.protocol !== 'https:') {
    throw new UpdateError(t('apkMustBeHttps'));
  }
  if (destination === undefined) {
    throw new UpdateError(t('apkDestinationRequired'));
  }
  requireTools(['aapt']);
  await downloadToFile(target, destination, userAgent, allowUnauthorized);
  return apkInfo(destination).packageName;
}

export async function update(packageName: string | undefined, apk: string | undefined, apply: boolean, registryPath: string, user: number): Promise<void> {
  requireTools(['adb', 'aapt', 'apksigner']);
  if (deviceState() !== 'device') {
    throw new UpdateError(t('connectDevice'));
  }
  if (apk === undefined && packageName === undefined) {
    throw new UpdateError(t('providePackageOrApk'));
  }
  const apkPath = apk === undefined ? await downloadApk(packageName!, registryPath) : resolve(apk);
  if (!existsSync(apkPath) || !statSync(apkPath).isFile()) {
    throw new UpdateError(t('apkMissing', { path: apkPath }));
  }

  const info = apkInfo(apkPath);
  if (packageName !== undefined && info.packageName !== packageName) {
    throw new UpdateError(t('apkPackageMismatch', { actual: info.packageName, expected: packageName }));
  }
  packageName = info.packageName;
  console.log(paint('text', t('checking', { packageName })));
  const before = packageState(packageName);
  const parallelUser = validateInitialState(before, packageName, info.versionCode, user);
  validateSplitSupport(before, info.nativeCodes);

  const directory = mkdtempSync(join(tmpdir(), 'parallel-update-'));
  try {
    const installedApk = join(directory, 'installed.apk');
    pullApk(`${before.codePath}/base.apk`, installedApk);
    if (!sameCertificates(certificateDigests(installedApk), certificateDigests(apkPath))) {
      throw new UpdateError(t('certDiffers'));
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  console.log(paint('success', t('checksPassed', { packageName, from: before.versionCode, to: info.versionCode })));
  if (!apply) {
    console.log(paint('text', t('readOnly')));
    return;
  }

  const originalAirplane = getAirplaneMode();
  let airplaneChanged = false;
  let installAttempted = false;
  let mainRemoved = false;
  try {
    if (originalAirplane === '0') {
      // set before the await: a half-applied enable must still be restored in finally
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
      throw new UpdateError(t('splitsRemain'));
    }
    if (after.versionCode !== info.versionCode) {
      throw new UpdateError(t('versionMismatch', { actual: after.versionCode, expected: info.versionCode }));
    }
    if (JSON.stringify(dataIdentity(after, parallelUser)) !== JSON.stringify(dataIdentity(before, parallelUser))) {
      throw new UpdateError(t('dataChanged'));
    }
    console.log(paint('success', t('updated', { packageName })));
  } finally {
    if (installAttempted && !mainRemoved) {
      const result = uninstallMainUser(packageName, false);
      if (!result.includes('Success')) {
        console.error(paint('warning', t('removeMainManually')));
      }
    }
    if (airplaneChanged) {
      try {
        await setAirplaneMode(false);
      } catch (error) {
        console.error(paint('warning', t('airplaneRestoreFailed', { message: error instanceof Error ? error.message : String(error) })));
      }
    }
  }
}
