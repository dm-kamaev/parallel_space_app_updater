import { existsSync } from 'node:fs';

export const MAIN_USER = 0;

export interface UserState {
  [key: string]: string | undefined;
}

export interface PackageState {
  versionCode: number;
  codePath: string;
  splits: string[];
  users: Record<number, UserState>;
}

export interface DeviceInfo {
  state: string;
  serial: string;
  manufacturer: string;
  model: string;
  android: string;
}

export class UpdateError extends Error {}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function resolveTarget(positionals: string[]): { packageName?: string | undefined; apk?: string | undefined } {
  const single = positionals.length === 1 ? positionals[0]! : undefined;
  if (single !== undefined && (single.toLowerCase().endsWith('.apk') || existsSync(single))) {
    return { apk: single };
  }
  return { packageName: positionals[0], apk: positionals[1] };
}

export function parsePackageDump(text: string, packageName: string): PackageState {
  const match = new RegExp(`^  Package \\[${escapeRegExp(packageName)}\\].*$`, 'm').exec(text);
  if (!match) {
    throw new UpdateError(`Package is not installed: ${packageName}`);
  }
  let section = text.slice(match.index);
  const nextPackage = /^ {2}Package \[/m.exec(section.slice(match[0].length));
  if (nextPackage) {
    section = section.slice(0, match[0].length + nextPackage.index);
  }

  const version = /^ {4}versionCode=(\d+)/m.exec(section);
  const codePath = /^ {4}codePath=(.+)$/m.exec(section);
  const splits = /^ {4}splits=\[([^\]]*)\]/m.exec(section);
  if (!version || !codePath || !splits) {
    throw new UpdateError(`Cannot parse package details: ${packageName}`);
  }

  const users: Record<number, UserState> = {};
  const userPattern = /^ {4}User (\d+): /gm;
  let userMatch: RegExpExecArray | null;
  while ((userMatch = userPattern.exec(section)) !== null) {
    const blockStart = userPattern.lastIndex;
    const remainder = section.slice(blockStart);
    const blockEnd = remainder.search(/^ {4}User \d+:|^Queries:/m);
    const block = blockEnd === -1 ? remainder : remainder.slice(0, blockEnd);
    const values: UserState = {};
    for (const value of block.matchAll(/(\w+)=([^\s]+)/g)) {
      values[value[1]!] = value[2]!;
    }
    users[Number(userMatch[1])] = values;
  }

  return {
    versionCode: Number(version[1]),
    codePath: codePath[1]!.trim(),
    splits: splits[1]!.split(',').map((split) => split.trim()),
    users,
  };
}

export interface SpaceUser {
  id: number;
  name: string;
}

export function parseUsersList(text: string): SpaceUser[] {
  const users: SpaceUser[] = [];
  for (const match of text.matchAll(/UserInfo\{(\d+):([^:}]*):[0-9a-fA-F]+\}/g)) {
    users.push({ id: Number(match[1]), name: match[2]!.trim() });
  }
  if (users.length === 0) {
    throw new UpdateError('Cannot read the device user list');
  }
  return users;
}

export function findParallelUser(state: PackageState, expected?: number): number {
  const installed = Object.entries(state.users)
    .filter(([id, user]) => Number(id) !== MAIN_USER && user['installed'] === 'true')
    .map(([id]) => Number(id));
  if (expected !== undefined) {
    if (expected === MAIN_USER) {
      throw new UpdateError('Main space cannot be the update target');
    }
    if (!installed.includes(expected)) {
      throw new UpdateError(`Target app is not installed in user ${expected}`);
    }
    return expected;
  }
  if (installed.length === 0) {
    throw new UpdateError('Target app is not installed in any secondary space');
  }
  if (installed.length > 1) {
    throw new UpdateError(`Target app is installed in multiple secondary users (${installed.join(', ')}); choose one`);
  }
  return installed[0]!;
}

export function validateInitialState(state: PackageState, packageName: string, newVersion: number, expectedUser?: number): number {
  const parallelUser = findParallelUser(state, expectedUser);
  const parallel = state.users[parallelUser]!;
  if (state.users[MAIN_USER]?.['installed'] === 'true') {
    throw new UpdateError(`Refusing to erase existing main-space data for ${packageName}`);
  }
  if (parallel['dataDir'] !== `/data/user/${parallelUser}/${packageName}`) {
    throw new UpdateError(`Parallel Space data directory is missing or unexpected (user ${parallelUser})`);
  }
  if (newVersion < state.versionCode) {
    throw new UpdateError(`Refusing downgrade from ${state.versionCode} to ${newVersion}`);
  }
  return parallelUser;
}

export function validateSplitSupport(state: PackageState, nativeCodes: string[]): void {
  if (state.splits.some((split) => split !== 'base' && split !== 'config.arm64_v8a')) {
    throw new UpdateError('Only base and config.arm64_v8a splits are supported');
  }
  if (state.splits.includes('config.arm64_v8a') && !nativeCodes.includes('arm64-v8a')) {
    throw new UpdateError('New APK lacks ARM64 libraries required to replace the ABI split');
  }
}

export function dataIdentity(state: PackageState, parallelUser: number): Array<string | undefined> {
  const user = state.users[parallelUser]!;
  return [user['dataDir'], user['ceDataInode'], user['deDataInode']];
}

export function sameCertificates(left: Set<string>, right: Set<string>): boolean {
  return left.size === right.size && Array.from(left).every((digest) => right.has(digest));
}

export function parseDeviceProps(getpropOutput: string): Pick<DeviceInfo, 'manufacturer' | 'model' | 'android'> {
  const props = new Map<string, string>();
  for (const match of getpropOutput.matchAll(/^\[(.+?)]: \[(.*)\]$/gm)) {
    props.set(match[1]!, match[2]!);
  }
  return {
    manufacturer: props.get('ro.product.manufacturer') ?? '',
    model: props.get('ro.product.model') ?? '',
    android: props.get('ro.build.version.release') ?? '',
  };
}
