import { spawnSync } from 'node:child_process';
import { UpdateError } from './core.ts';

export function requireTools(tools: string[]): void {
  for (const tool of tools) {
    if (spawnSync(tool, ['--version'], { stdio: 'ignore' }).error) {
      throw new UpdateError(`Required tool is missing: ${tool}`);
    }
  }
}

export function run(command: string[], check = true): string {
  const [executable, ...args] = command;
  if (!executable) {
    throw new UpdateError('Empty command');
  }
  const result = spawnSync(executable, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const output = result.stdout ?? '';
  const changesPackages = command[0] === 'adb' && (command[1] === 'install' || (command[1] === 'shell' && command[2] === 'pm' && command[3] === 'uninstall'));
  if (check && (result.error || result.status !== 0 || (changesPackages && !output.includes('Success')))) {
    const details = `${output}${result.stderr ?? ''}`.trim();
    throw new UpdateError(`Command failed: ${command.join(' ')}\n${result.error?.message ?? details}`);
  }
  return output;
}
