#!/usr/bin/env node
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { deviceInfo } from './src/core/adb.ts';
import { update } from './src/core/update.ts';

const APP_LINKS = fileURLToPath(new URL('./app_links.json', import.meta.url));

function usage(): void {
  console.log('Usage: node update_parallel.ts [--apply] [--registry PATH] PACKAGE [APK]');
  console.log('       node update_parallel.ts --device-info');
  console.log('Without APK, downloads PACKAGE from the registry (app_links.json by default)');
}

function parseCli(args: string[]) {
  return parseArgs({
    args,
    options: {
      apply: { type: 'boolean', default: false },
      registry: { type: 'string' },
      help: { type: 'boolean', default: false },
      'device-info': { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
}

async function main(): Promise<number> {
  let parsed: ReturnType<typeof parseCli>;
  try {
    parsed = parseCli(process.argv.slice(2));
  } catch {
    usage();
    return 1;
  }
  if (parsed.values.help) {
    usage();
    return 0;
  }
  if (parsed.values['device-info']) {
    try {
      console.log(JSON.stringify(deviceInfo()));
    } catch (error) {
      console.log(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    }
    return 0;
  }
  const positionals = parsed.positionals;
  if (positionals.length < 1 || positionals.length > 2) {
    usage();
    return 1;
  }
  try {
    await update(positionals[0]!, positionals[1], parsed.values.apply, parsed.values.registry ? resolve(parsed.values.registry) : APP_LINKS);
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
