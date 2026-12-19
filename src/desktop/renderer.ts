const select = document.getElementById('package') as HTMLSelectElement;
const spaceSelect = document.getElementById('space') as HTMLSelectElement;
const customRow = document.getElementById('custom')!;
const deviceView = document.getElementById('device')!;
const apkInput = document.getElementById('apk') as HTMLInputElement;
const browse = document.getElementById('browse') as HTMLButtonElement;
const preflight = document.getElementById('preflight') as HTMLButtonElement;
const updateButton = document.getElementById('update') as HTMLButtonElement;
const status = document.getElementById('status')!;
const logView = document.getElementById('log')!;

const editName = document.getElementById('edit-name') as HTMLInputElement;
const editSource = document.getElementById('edit-source') as HTMLSelectElement;
const editUrlRow = document.getElementById('edit-url-row')!;
const editApkRow = document.getElementById('edit-apk-row')!;
const editUaRow = document.getElementById('edit-ua-row')!;
const editTlsRow = document.getElementById('edit-tls-row')!;
const editUrl = document.getElementById('edit-url') as HTMLInputElement;
const editApk = document.getElementById('edit-apk') as HTMLInputElement;
const editBrowse = document.getElementById('edit-browse') as HTMLButtonElement;
const editUa = document.getElementById('edit-ua') as HTMLInputElement;
const editTls = document.getElementById('edit-tls') as HTMLInputElement;
const editSave = document.getElementById('edit-save') as HTMLButtonElement;
const editRemove = document.getElementById('edit-remove') as HTMLButtonElement;
const editor = document.getElementById('editor') as HTMLDetailsElement;

const NEW_PACKAGE = '(new)';

let running = false;
let lastApply = false;
let packages: Record<string, PackageEntry> = {};
let usersLoaded = false;

function customMode(): boolean {
  return select.value === '';
}

function newMode(): boolean {
  return select.value === NEW_PACKAGE;
}

function setEnabled(enabled: boolean): void {
  for (const element of [preflight, updateButton, select, spaceSelect, browse, editSave, editRemove]) {
    element.disabled = !enabled;
  }
  if (newMode() || !spaceSelect.value) {
    preflight.disabled = true;
    updateButton.disabled = true;
  }
}

function applySource(): void {
  const urlMode = editSource.value === 'url';
  editUrlRow.hidden = !urlMode;
  editUaRow.hidden = !urlMode;
  editTlsRow.hidden = !urlMode;
  editApkRow.hidden = urlMode;
}

function syncUi(): void {
  customRow.hidden = !customMode();
  const entry = customMode() || newMode() ? undefined : packages[select.value];
  editName.value = entry ? select.value : '';
  editUrl.value = entry?.url ?? '';
  editApk.value = entry?.apk ?? '';
  editUa.value = entry?.userAgent ?? '';
  editTls.checked = entry?.allowUnauthorized === true;
  editSource.value = entry ? (entry.url ? 'url' : 'apk') : 'url';
  applySource();
  if (newMode()) {
    editor.open = true;
  }
  setEnabled(!running);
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
  const newPackage = document.createElement('option');
  newPackage.value = NEW_PACKAGE;
  newPackage.textContent = '＋ New package…';
  select.append(newPackage);
  const custom = document.createElement('option');
  custom.value = '';
  custom.textContent = 'Custom APK…';
  select.append(custom);
  select.value = selected && selected in packages ? selected : (Object.keys(packages)[0] ?? '');
  syncUi();
}

async function refreshUsers(): Promise<void> {
  if (usersLoaded) {
    return;
  }
  const users = await window.updater.listUsers();
  if (users.length === 0) {
    return;
  }
  usersLoaded = true;
  spaceSelect.textContent = '';
  for (const user of users) {
    if (user.id === 0) {
      continue;
    }
    const option = document.createElement('option');
    option.value = String(user.id);
    option.textContent = `${user.id} · ${user.name}`;
    spaceSelect.append(option);
  }
  if (spaceSelect.options.length === 0) {
    status.textContent = 'No secondary space found on device';
  }
  syncUi();
}

async function refreshDevice(): Promise<void> {
  try {
    const info = await window.updater.deviceInfo();
    if (info.state === 'device') {
      deviceView.classList.remove('missing');
      deviceView.textContent = `${info.manufacturer} ${info.model} · Android ${info.android}`;
    } else {
      deviceView.classList.add('missing');
      deviceView.textContent = info.error ?? 'Not connected';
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
    status.textContent = 'Save the package first';
    return;
  }
  const packageName = customMode() ? '' : select.value;
  const apk = customMode() ? apkInput.value.trim() : '';
  if (customMode() && !apk) {
    status.textContent = 'APK file required';
    return;
  }
  if (!spaceSelect.value) {
    status.textContent = 'Select a space first';
    return;
  }
  if (apply && !confirm(`Install ${packageName || apk}?`)) {
    return;
  }
  running = true;
  lastApply = apply;
  setEnabled(false);
  status.textContent = 'Running…';
  logView.textContent = '';
  logView.scrollTop = 0;
  const user = Number(spaceSelect.value);
  try {
    await window.updater.run({ packageName, apk: apk || undefined, apply, user });
  } catch (error) {
    appendLog(String((error as Error).message ?? error), 'err');
    running = false;
    setEnabled(true);
    status.textContent = 'Failed';
  }
}

function logClass(line: string): string {
  if (line.startsWith('ERROR:')) {
    return 'err';
  }
  if (line.startsWith('WARNING:')) {
    return 'warn';
  }
  if (line.startsWith('Checks passed:') || line.startsWith('Updated ')) {
    return 'ok';
  }
  if (line.startsWith('Usage:') || line.startsWith('       node ')) {
    return 'accent';
  }
  if (/^\d+% \(/.test(line) || /^\d[\d.]* (MB|kB|B) downloaded$/.test(line)) {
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
  appendLog(line);
});

window.updater.onExit((code) => {
  running = false;
  setEnabled(true);
  status.textContent = code !== 0 ? `Failed (exit ${code})` : lastApply ? 'Done' : 'Checks passed — click Update to install';
});

preflight.addEventListener('click', () => run(false));
updateButton.addEventListener('click', () => run(true));
browse.addEventListener('click', async () => {
  const path = await window.updater.pickApk();
  if (path) {
    apkInput.value = path;
  }
});
select.addEventListener('change', syncUi);
spaceSelect.addEventListener('change', syncUi);
editSource.addEventListener('change', applySource);

editBrowse.addEventListener('click', async () => {
  const path = await window.updater.pickApk();
  if (path) {
    editApk.value = path;
  }
});

editSave.addEventListener('click', async () => {
  const name = editName.value.trim();
  const urlMode = editSource.value === 'url';
  const field = urlMode ? editUrl.value.trim() : editApk.value.trim();
  if (!field) {
    status.textContent = urlMode ? 'Download URL required' : 'APK file required';
    return;
  }
  status.textContent = name ? 'Saving…' : urlMode ? 'Downloading to read App ID…' : 'Reading App ID from APK…';
  if (!name) {
    logView.textContent = '';
    logView.scrollTop = 0;
  }
  setEnabled(false);
  try {
    const saved = await window.updater.savePackage(name, urlMode ? { url: field, userAgent: editUa.value.trim(), allowUnauthorized: editTls.checked } : { apkPath: field });
    await refreshPackages(saved);
    status.textContent = `Saved ${saved}`;
  } catch (error) {
    status.textContent = String((error as Error).message ?? error);
  } finally {
    setEnabled(true);
  }
});

editRemove.addEventListener('click', async () => {
  const name = editName.value.trim();
  if (!name || !(name in packages)) {
    status.textContent = 'Select a package to remove';
    return;
  }
  if (!confirm(`Remove ${name} from the registry?`)) {
    return;
  }
  try {
    await window.updater.removePackage(name);
    await refreshPackages();
    status.textContent = `Removed ${name}`;
  } catch (error) {
    status.textContent = String((error as Error).message ?? error);
  }
});

refreshPackages();
refreshDevice();
refreshUsers();
setInterval(() => {
  refreshDevice();
  refreshUsers();
}, 5000);
