import { en, getLang, ru, setLang, t } from './i18n.js';
import type { MessageKey } from './i18n.js';

const select = document.getElementById('package') as HTMLSelectElement;
const spaceSelect = document.getElementById('space') as HTMLSelectElement;
const deviceView = document.getElementById('device')!;
const preflight = document.getElementById('preflight') as HTMLButtonElement;
const updateButton = document.getElementById('update') as HTMLButtonElement;
const status = document.getElementById('status')!;
const logView = document.getElementById('log')!;

const editName = document.getElementById('edit-name') as HTMLInputElement;
const editSource = document.getElementById('edit-source') as HTMLInputElement;
const editUaRow = document.getElementById('edit-ua-row')!;
const editTlsRow = document.getElementById('edit-tls-row')!;
const editBrowse = document.getElementById('edit-browse') as HTMLButtonElement;
const editUa = document.getElementById('edit-ua') as HTMLInputElement;
const editTls = document.getElementById('edit-tls') as HTMLInputElement;
const editSave = document.getElementById('edit-save') as HTMLButtonElement;
const editRemove = document.getElementById('edit-remove') as HTMLButtonElement;
const editor = document.getElementById('editor') as HTMLDetailsElement;
const newPackageButton = document.getElementById('new-package') as HTMLButtonElement;
const langSelect = document.getElementById('lang') as HTMLSelectElement;

let running = false;
let lastApply = false;
let packages: Record<string, PackageEntry> = {};
let usersLoaded = false;
let deviceLoaded = false;
let creatingNew = false;
let noSpaceShown = false;

function newMode(): boolean {
  return creatingNew;
}

function setEnabled(enabled: boolean): void {
  for (const element of [preflight, updateButton, select, spaceSelect, editSave, editRemove, newPackageButton]) {
    element.disabled = !enabled;
  }
  if (newMode() || !select.value || !spaceSelect.value) {
    preflight.disabled = true;
    updateButton.disabled = true;
  }
  if (newMode()) {
    newPackageButton.disabled = true;
  }
}

function sourceIsUrl(): boolean {
  const value = editSource.value.trim();
  if (!value) {
    return true;
  }
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function applySource(): void {
  const urlMode = sourceIsUrl();
  editUaRow.hidden = !urlMode;
  editTlsRow.hidden = !urlMode;
}

function syncUi(): void {
  const entry = newMode() ? undefined : packages[select.value];
  editName.value = entry ? select.value : '';
  editSource.value = entry ? (entry.url ?? entry.apk ?? '') : '';
  editUa.value = entry?.userAgent ?? '';
  editTls.checked = entry?.allowUnauthorized === true;
  applySource();
  if (newMode()) {
    editor.open = true;
  }
  setEnabled(!running);
}

function applyLang(): void {
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    element.textContent = t(element.dataset['i18n'] as MessageKey);
  }
  for (const element of document.querySelectorAll<HTMLInputElement>('[data-i18n-ph]')) {
    element.placeholder = t(element.dataset['i18nPh'] as MessageKey);
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    element.title = t(element.dataset['i18nTitle'] as MessageKey);
  }
  langSelect.value = getLang();
}

async function initLang(): Promise<void> {
  setLang(await window.updater.lang());
  applyLang();
  deviceView.textContent = t('looking');
  status.textContent = t('idle');
}

function switchLang(next: Lang): void {
  if (next === getLang()) {
    return;
  }
  setLang(next);
  void window.updater.lang(next);
  applyLang();
  if (status.textContent === en.idle || status.textContent === ru.idle) {
    status.textContent = t('idle');
  }
}

async function refreshPackages(selected?: string): Promise<void> {
  packages = await window.updater.listPackages();
  select.textContent = '';
  for (const packageName of Object.keys(packages)) {
    const option = document.createElement('option');
    option.value = packageName;
    option.textContent = packageName;
    select.append(option);
  }
  creatingNew = false;
  select.value = selected && selected in packages ? selected : (Object.keys(packages)[0] ?? '');
  syncUi();
}

async function refreshUsers(): Promise<void> {
  if (usersLoaded) {
    return;
  }
  const users = await window.updater.listUsers();
  const spaces = users.filter((user) => user.id !== 0);
  if (spaces.length === 0) {
    if (users.length > 0 && !noSpaceShown) {
      noSpaceShown = true;
      status.textContent = t('noSecondarySpace');
    }
    return;
  }
  for (const user of spaces) {
    const option = document.createElement('option');
    option.value = String(user.id);
    option.textContent = `${user.id} · ${user.name}`;
    spaceSelect.append(option);
  }
  // keep the "Select space…" placeholder selected so nothing auto-picks a space
  spaceSelect.value = '';
  usersLoaded = true;
  syncUi();
}

async function refreshDevice(): Promise<void> {
  if (deviceLoaded) {
    return;
  }
  try {
    const info = await window.updater.deviceInfo();
    if (info.state === 'device') {
      deviceLoaded = true;
      deviceView.classList.remove('missing');
      const line = document.createElement('strong');
      line.textContent = `${info.manufacturer} ${info.model} · Android ${info.android}`;
      deviceView.replaceChildren(line);
    } else {
      deviceView.classList.add('missing');
      deviceView.textContent = info.error ?? t('notConnected');
    }
  } catch (error) {
    deviceView.classList.add('missing');
    deviceView.textContent = String((error as Error).message ?? error);
  }
}

async function run(apply: boolean): Promise<void> {
  if (running) {
    return;
  }
  if (newMode()) {
    status.textContent = t('savePackageFirst');
    return;
  }
  const packageName = select.value;
  if (!spaceSelect.value) {
    status.textContent = t('selectSpaceFirst');
    return;
  }
  if (apply && !confirm(t('installConfirm', { name: packageName }))) {
    return;
  }
  running = true;
  lastApply = apply;
  setEnabled(false);
  status.textContent = t('running');
  logView.textContent = '';
  logView.scrollTop = 0;
  const user = Number(spaceSelect.value);
  try {
    await window.updater.run({ packageName, apply, user });
  } catch (error) {
    appendLog(String((error as Error).message ?? error), 'err');
    running = false;
    setEnabled(true);
    status.textContent = t('failed');
  }
}

function logClass(line: string): string {
  if (line.startsWith('ERROR:') || line.startsWith('ОШИБКА:')) {
    return 'err';
  }
  if (line.startsWith('WARNING:') || line.startsWith('ПРЕДУПРЕЖДЕНИЕ:')) {
    return 'warn';
  }
  if (line.startsWith('Checks passed:') || line.startsWith('Updated ') || line.startsWith('Проверки пройдены:') || line.startsWith('Обновлено ')) {
    return 'ok';
  }
  if (line.startsWith('Usage:') || line.startsWith('Использование:') || line.startsWith('       node ')) {
    return 'accent';
  }
  if (/^\d+% \(/.test(line) || /^\d[\d.]* (MB|kB|B) downloaded$/.test(line) || line.startsWith('загружено ')) {
    return 'dim';
  }
  return '';
}

function appendLog(line: string, className = logClass(line)): void {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = `${line}\n`;
  logView.append(span);
  logView.scrollTop = logView.scrollHeight;
}

window.updater.onLog((line) => {
  if (line === 'Read-only mode; rerun with --apply to update' || line === 'Режим только чтения; повторите с --apply для обновления') {
    appendLog(t('noChanges'), 'ok');
    return;
  }
  appendLog(line);
});

window.updater.onExit((code) => {
  running = false;
  setEnabled(true);
  deviceLoaded = false;
  status.textContent = code !== 0 ? t('exitFailed', { code }) : lastApply ? t('done') : t('checksPassed');
});

preflight.addEventListener('click', () => run(false));
updateButton.addEventListener('click', () => run(true));
select.addEventListener('change', () => {
  creatingNew = false;
  syncUi();
});
spaceSelect.addEventListener('change', syncUi);
editSource.addEventListener('input', applySource);
langSelect.addEventListener('change', () => switchLang(langSelect.value as Lang));

newPackageButton.addEventListener('click', () => {
  creatingNew = true;
  select.value = '';
  syncUi();
});

editor.addEventListener('toggle', () => {
  if (!editor.open && creatingNew) {
    refreshPackages();
  }
});

editBrowse.addEventListener('click', async () => {
  const path = await window.updater.pickApk();
  if (path) {
    editSource.value = path;
    applySource();
  }
});

editSave.addEventListener('click', async () => {
  const name = editName.value.trim();
  const field = editSource.value.trim();
  if (!field) {
    status.textContent = t('sourceRequired');
    return;
  }
  const urlMode = sourceIsUrl();
  status.textContent = name ? t('saving') : urlMode ? t('downloadingId') : t('readingId');
  if (!name) {
    logView.textContent = '';
    logView.scrollTop = 0;
  }
  setEnabled(false);
  try {
    const saved = await window.updater.savePackage(name, urlMode ? { url: field, userAgent: editUa.value.trim(), allowUnauthorized: editTls.checked } : { apkPath: field });
    await refreshPackages(saved);
    status.textContent = t('saved', { name: saved });
  } catch (error) {
    status.textContent = String((error as Error).message ?? error);
  } finally {
    setEnabled(true);
  }
});

editRemove.addEventListener('click', async () => {
  const name = editName.value.trim();
  if (!name || !(name in packages)) {
    status.textContent = t('selectPackageRemove');
    return;
  }
  if (!confirm(t('removeConfirm', { name }))) {
    return;
  }
  try {
    await window.updater.removePackage(name);
    await refreshPackages();
    status.textContent = t('removed', { name });
  } catch (error) {
    status.textContent = String((error as Error).message ?? error);
  }
});

await initLang();
refreshPackages();
refreshDevice();
refreshUsers();
setInterval(() => {
  refreshDevice();
  refreshUsers();
}, 5000);
// the device poll stops while it reports connected, so re-arm it when the window is shown again
window.addEventListener('focus', () => {
  deviceLoaded = false;
});
