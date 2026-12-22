#!/usr/bin/env node
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { deviceInfo, listUsers } from '../core/adb.ts';
import { resolveTarget } from '../core/core.ts';
import { paint } from '../core/style.ts';
import { identify, update } from '../core/update.ts';

const APP_LINKS = fileURLToPath(new URL('../../app_links.json', import.meta.url));

function usage(): void {
  const say = (line: string) => console.log(paint('accent', line));
  say('Usage: node src/cli/update_parallel.ts [--apply] [--registry PATH] --user N PACKAGE [APK]');
  say('       node src/cli/update_parallel.ts [--apply] [--registry PATH] --user N APK');
  say('       node src/cli/update_parallel.ts --identify URL DEST [--user-agent UA] [--insecure]');
  say('       node src/cli/update_parallel.ts --identify APK');
  say('       node src/cli/update_parallel.ts --device-info');
  say('       node src/cli/update_parallel.ts --users');
  say('Without APK, downloads PACKAGE from the registry (app_links.json by default)');
  say('With only an APK, PACKAGE is read from the APK');
  say('--identify prints {"packageName": …} as the last stdout line; with a URL it downloads to DEST, with a local APK it reads the file as-is');
  say('--insecure skips TLS verification: some CDN certs are issued by Минцифры, whose roots are not in the global trust store; APK signature is still verified');
  say('--users prints [{"id": …, "name": …}, …] for the connected device');
  say('--user N is required: the secondary space to update');
}

function parseCli(args: string[]) {
  return parseArgs({
    args,
    options: {
      apply: { type: 'boolean', default: false },
      registry: { type: 'string' },
      help: { type: 'boolean', default: false },
      'device-info': { type: 'boolean', default: false },
      users: { type: 'boolean', default: false },
      user: { type: 'string' },
      identify: { type: 'string' },
      'user-agent': { type: 'string' },
      insecure: { type: 'boolean', default: false },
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
  if (parsed.values.users) {
    try {
      console.log(JSON.stringify(listUsers()));
    } catch (error) {
      console.log(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    }
    return 0;
  }
  if (parsed.values.identify !== undefined) {
    const source = parsed.values.identify;
    const destination = parsed.positionals[0];
    const local = existsSync(source) && statSync(source).isFile();
    if (!destination && !local) {
      usage();
      return 1;
    }
    try {
      const packageName = await identify(source, destination ? resolve(destination) : undefined, parsed.values['user-agent'], parsed.values.insecure);
      console.log(JSON.stringify({ packageName }));
      return 0;
    } catch (error) {
      console.error(paint('error', `ERROR: ${error instanceof Error ? error.message : String(error)}`));
      return 1;
    }
  }
  const positionals = parsed.positionals;
  if (positionals.length < 1 || positionals.length > 2) {
    usage();
    return 1;
  }
  try {
    const target = resolveTarget(positionals);
    if (parsed.values.user === undefined) {
      throw new Error('--user N is required');
    }
    const user = Number(parsed.values.user);
    if (!Number.isInteger(user) || user < 0) {
      throw new Error(`Invalid user id: ${parsed.values.user}`);
    }
    await update(target.packageName, target.apk, parsed.values.apply, parsed.values.registry ? resolve(parsed.values.registry) : APP_LINKS, user);
    return 0;
  } catch (error) {
    console.error(paint('error', `ERROR: ${error instanceof Error ? error.message : String(error)}`));
    return 1;
  }
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(resolve(invokedPath)).href) {
  process.exitCode = await main();
}
