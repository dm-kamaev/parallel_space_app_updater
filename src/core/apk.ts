import { UpdateError } from './core.ts';
import { run } from './exec.ts';
import { t } from './i18n.ts';

export function apkInfo(apk: string): { packageName: string; versionCode: number; nativeCodes: string[] } {
  const badging = run(['aapt', 'dump', 'badging', apk]);
  const match = /^package: name='([^']+)' versionCode='(\d+)'/m.exec(badging);
  if (!match) {
    throw new UpdateError(t('cannotReadApk'));
  }
  const nativeCodeLine = /^native-code: (.*)$/m.exec(badging)?.[1] ?? '';
  const nativeCodes = Array.from(nativeCodeLine.matchAll(/'([^']+)'/g), (code) => code[1]!);
  return { packageName: match[1]!, versionCode: Number(match[2]), nativeCodes };
}

export function certificateDigests(apk: string): Set<string> {
  const output = run(['apksigner', 'verify', '--print-certs', apk]);
  const digests = new Set(Array.from(output.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/g), (match) => match[1]!));
  if (digests.size === 0) {
    throw new UpdateError(t('cannotVerifySignature', { path: apk }));
  }
  return digests;
}
