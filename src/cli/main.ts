#!/usr/bin/env node
import { existsSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { deviceInfo, listUsers } from '../core/adb.ts';
import { resolveTarget } from '../core/core.ts';
import { setLang, t } from '../core/i18n.ts';
import { paint } from '../core/style.ts';
import { identify, update } from '../core/update.ts';

const REGISTRY = fileURLToPath(new URL('../../registry.json', import.meta.url));

function usage(): void {
  const say = (line: string) => console.log(paint('accent', line));
  say(t('usage'));
  say('       node src/cli/main.ts [--apply] [--registry PATH] --user N APK');
  say('       node src/cli/main.ts --identify URL DEST [--user-agent UA] [--insecure]');
  say('       node src/cli/main.ts --identify APK');
  say('       node src/cli/main.ts --device-info');
  say('       node src/cli/main.ts --users');
  say(t('usageNoApk'));
  say(t('usageOnlyApk'));
  say(t('usageIdentify'));
  say(t('usageInsecure'));
  say(t('usageUsers'));
  say(t('usageLang'));
  say(t('usageUser'));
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
      lang: { type: 'string' },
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
  if (parsed.values.lang !== undefined) {
    const lang = parsed.values.lang;
    if (lang !== 'en' && lang !== 'ru') {
      console.error(paint('error', t('errorLine', { message: t('unsupportedLang', { lang }) })));
      return 1;
    }
    setLang(lang);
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
      console.error(paint('error', t('errorLine', { message: error instanceof Error ? error.message : String(error) })));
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
      throw new Error(t('userRequired'));
    }
    const user = Number(parsed.values.user);
    if (!Number.isInteger(user) || user < 0) {
      throw new Error(t('invalidUserId', { user: parsed.values.user }));
    }
    await update(target.packageName, target.apk, parsed.values.apply, parsed.values.registry ? resolve(parsed.values.registry) : REGISTRY, user);
    return 0;
  } catch (error) {
    console.error(paint('error', t('errorLine', { message: error instanceof Error ? error.message : String(error) })));
    return 1;
  }
}

// realpath both sides: invocation through a symlink (the installed `parallel_space_app_updater`
// command) makes argv[1] differ from import.meta.url, which Node resolves to the real file
const invokedPath = process.argv[1] ? realpathSync(resolve(process.argv[1])) : undefined;
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  process.exitCode = await main();
}
