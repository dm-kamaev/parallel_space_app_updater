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
const editUrl = document.getElementById('edit-url') as HTMLInputElement;
const editApk = document.getElementById('edit-apk') as HTMLInputElement;
const editUa = document.getElementById('edit-ua') as HTMLInputElement;
const editTls = document.getElementById('edit-tls') as HTMLInputElement;
const editSave = document.getElementById('edit-save') as HTMLButtonElement;
const editRemove = document.getElementById('edit-remove') as HTMLButtonElement;
const editNew = document.getElementById('edit-new') as HTMLButtonElement;

let running = false;
let packages: Record<string, PackageEntry> = {};
let usersLoaded = false;

function customMode(): boolean {
  return select.value === '';
}

function setEnabled(enabled: boolean): void {
  for (const element of [preflight, updateButton, select, spaceSelect, browse, editSave, editRemove, editNew]) {
    element.disabled = !enabled;
  }
}

function syncUi(): void {
  customRow.hidden = !customMode();
  const entry = packages[select.value];
  editName.value = select.value;
  editUrl.value = entry?.url ?? '';
  editApk.value = entry?.apk ?? '';
  editUa.value = entry?.userAgent ?? '';
  editTls.checked = entry?.allowUnauthorized === true;
}

function clearEditor(): void {
  editName.value = '';
  editUrl.value = '';
  editApk.value = '';
  editUa.value = '';
  editTls.checked = false;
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
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = 'Auto';
  spaceSelect.append(auto);
  for (const user of users) {
    if (user.id === 0) {
      continue;
    }
    const option = document.createElement('option');
    option.value = String(user.id);
    option.textContent = `${user.id} · ${user.name}`;
    spaceSelect.append(option);
  }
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
  const packageName = customMode() ? '' : select.value;
  const apk = customMode() ? apkInput.value.trim() : '';
  if (customMode() && !apk) {
    status.textContent = 'APK file required';
    return;
  }
  if (apply && !confirm(`Install ${packageName || apk}?`)) {
    return;
  }
  running = true;
  setEnabled(false);
  status.textContent = 'Running…';
  logView.textContent = '';
  logView.scrollTop = 0;
  const user = spaceSelect.value === '' ? undefined : Number(spaceSelect.value);
  try {
    await window.updater.run({ packageName, apk: apk || undefined, apply, user });
  } catch (error) {
    logView.textContent = (logView.textContent ?? '') + String((error as Error).message ?? error) + '\n';
    running = false;
    setEnabled(true);
    status.textContent = 'Failed';
  }
}

window.updater.onLog((line) => {
  logView.textContent = (logView.textContent ?? '') + line + '\n';
  logView.scrollTop = logView.scrollHeight;
});

window.updater.onExit((code) => {
  running = false;
  setEnabled(true);
  status.textContent = code === 0 ? 'Done' : `Failed (exit ${code})`;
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

editNew.addEventListener('click', () => {
  clearEditor();
  editUrl.focus();
});

editSave.addEventListener('click', async () => {
  const name = editName.value.trim();
  status.textContent = name ? 'Saving…' : 'Downloading to read App ID…';
  if (!name) {
    logView.textContent = '';
    logView.scrollTop = 0;
  }
  setEnabled(false);
  try {
    const saved = await window.updater.savePackage(name, {
      url: editUrl.value.trim(),
      apk: editApk.value.trim(),
      userAgent: editUa.value.trim(),
      allowUnauthorized: editTls.checked,
    });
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
