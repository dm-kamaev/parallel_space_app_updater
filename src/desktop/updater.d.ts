interface PackageEntry {
  url?: string;
  apk: string;
  userAgent?: string;
  allowUnauthorized?: true;
}

interface Registry {
  packages: Record<string, PackageEntry>;
}

interface DeviceInfo {
  state: string;
  serial: string;
  manufacturer: string;
  model: string;
  android: string;
  error?: string;
}

interface SpaceUser {
  id: number;
  name: string;
}

interface UpdaterApi {
  listPackages(): Promise<Record<string, PackageEntry>>;
  savePackage(name: string, entry: { url: string; userAgent: string; allowUnauthorized: boolean } | { apkPath: string }): Promise<string>;
  removePackage(name: string): Promise<void>;
  pickApk(): Promise<string | null>;
  run(options: { packageName: string; apk?: string | undefined; apply: boolean; user?: number | undefined }): Promise<void>;
  deviceInfo(): Promise<DeviceInfo>;
  listUsers(): Promise<SpaceUser[]>;
  onLog(callback: (line: string) => void): void;
  onExit(callback: (code: number) => void): void;
}

interface Window {
  updater: UpdaterApi;
}
