import { setTimeout as delay } from 'node:timers/promises';
import type { DeviceInfo, PackageState, SpaceUser } from './core.ts';
import { MAIN_USER, parseDeviceProps, parsePackageDump, parseUsersList, UpdateError } from './core.ts';
import { requireTools, run } from './exec.ts';
import { t } from './i18n.ts';

// adb exits non-zero with no or multiple devices; any answer but "device" means "connect one device"
export function deviceState(): string {
  return run(['adb', 'get-state'], false).trim();
}

export function deviceInfo(): DeviceInfo {
  requireTools(['adb']);
  const state = run(['adb', 'get-state'], false).trim() || 'none';
  const serial = run(['adb', 'get-serialno'], false).trim();
  return { state, serial, ...parseDeviceProps(run(['adb', 'shell', 'getprop'], false)) };
}

export function pullApk(remotePath: string, localPath: string): void {
  run(['adb', 'pull', remotePath, localPath]);
}

export function installApk(apkPath: string): void {
  run(['adb', 'install', '-r', apkPath]);
}

export function uninstallMainUser(packageName: string, check = true): string {
  return run(['adb', 'shell', 'pm', 'uninstall', '--user', String(MAIN_USER), packageName], check);
}

export function packageState(packageName: string): PackageState {
  return parsePackageDump(run(['adb', 'shell', 'dumpsys', 'package', packageName]), packageName);
}

export function listUsers(): SpaceUser[] {
  requireTools(['adb']);
  return parseUsersList(run(['adb', 'shell', 'pm', 'list', 'users']));
}

export function getAirplaneMode(): string {
  const value = run(['adb', 'shell', 'settings', 'get', 'global', 'airplane_mode_on']).trim();
  if (value !== '0' && value !== '1') {
    throw new UpdateError(t('airplaneState'));
  }
  return value;
}

export async function setAirplaneMode(enabled: boolean): Promise<void> {
  run(['adb', 'shell', 'cmd', 'connectivity', 'airplane-mode', enabled ? 'enable' : 'disable']);
  const expected = enabled ? '1' : '0';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (run(['adb', 'shell', 'settings', 'get', 'global', 'airplane_mode_on']).trim() === expected) {
      return;
    }
    await delay(250);
  }
  throw new UpdateError(t('airplaneNotChanged', { value: expected }));
}
