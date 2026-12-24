import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { UpdateError } from './core.ts';
import { t } from './i18n.ts';

export function requireTools(tools: string[]): void {
  for (const tool of tools) {
    const command = toolCommand(tool, ['--version']);
    if (spawnSync(command.executable, command.args, { stdio: 'ignore' }).error) {
      throw new UpdateError(t('toolMissing', { tool }));
    }
  }
}

// build-tools ships apksigner only as a .bat, and Node refuses to spawn .bat files without a shell (CVE-2024-27980); run the jar it wraps instead.
export function toolCommand(executable: string, args: string[]): { executable: string; args: string[] } {
  if (process.platform !== 'win32' || executable !== 'apksigner') {
    return { executable, args };
  }
  const bat = (process.env['PATH'] ?? '')
    .split(delimiter)
    .filter((dir) => dir)
    .map((dir) => join(dir.replace(/^"|"$/g, ''), 'apksigner.bat'))
    .find((candidate) => existsSync(candidate));
  const jar = bat && join(dirname(bat), 'lib', 'apksigner.jar');
  if (!jar || !existsSync(jar)) {
    throw new UpdateError(t('toolMissing', { tool: 'apksigner' }));
  }
  const java = process.env['JAVA_HOME'] ? join(process.env['JAVA_HOME'], 'bin', 'java.exe') : 'java';
  return { executable: java, args: ['-jar', jar, ...args] };
}

export function run(command: string[], check = true): string {
  const [executable, ...rest] = command;
  if (!executable) {
    throw new UpdateError(t('emptyCommand'));
  }
  const tool = toolCommand(executable, rest);
  const result = spawnSync(tool.executable, tool.args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const output = result.stdout ?? '';
  const changesPackages = command[0] === 'adb' && (command[1] === 'install' || (command[1] === 'shell' && command[2] === 'pm' && command[3] === 'uninstall'));
  if (check && (result.error || result.status !== 0 || (changesPackages && !output.includes('Success')))) {
    const details = `${output}${result.stderr ?? ''}`.trim();
    throw new UpdateError(t('commandFailed', { command: command.join(' '), details: result.error?.message ?? details }));
  }
  return output;
}
