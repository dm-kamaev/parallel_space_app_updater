const select = document.getElementById("package");
const customRow = document.getElementById("custom");
const nameInput = document.getElementById("package-name");
const apkInput = document.getElementById("apk");
const browse = document.getElementById("browse");
const preflight = document.getElementById("preflight");
const updateButton = document.getElementById("update");
const status = document.getElementById("status");
const logView = document.getElementById("log");

let running = false;

function customMode() {
  return select.value === "";
}

function setEnabled(enabled) {
  for (const element of [preflight, updateButton, select, browse]) element.disabled = !enabled;
}

function syncUi() {
  customRow.hidden = !customMode();
}

async function run(apply) {
  if (running) return;
  const packageName = customMode() ? nameInput.value.trim() : select.value;
  const apk = customMode() ? apkInput.value.trim() : "";
  if (!packageName) {
    status.textContent = "App ID required";
    return;
  }
  if (customMode() && !apk) {
    status.textContent = "APK file required";
    return;
  }
  if (apply && !confirm(`Install ${packageName}?`)) return;
  running = true;
  setEnabled(false);
  status.textContent = "Running…";
  logView.textContent = "";
  logView.scrollTop = 0;
  try {
    await window.updater.run({ packageName, apk: apk || undefined, apply });
  } catch (error) {
    logView.textContent += String(error.message ?? error) + "\n";
    running = false;
    setEnabled(true);
    status.textContent = "Failed";
  }
}

window.updater.onLog(line => {
  logView.textContent += line + "\n";
  logView.scrollTop = logView.scrollHeight;
});

window.updater.onExit(code => {
  running = false;
  setEnabled(true);
  status.textContent = code === 0 ? "Done" : `Failed (exit ${code})`;
});

preflight.addEventListener("click", () => run(false));
updateButton.addEventListener("click", () => run(true));
browse.addEventListener("click", async () => {
  const path = await window.updater.pickApk();
  if (path) apkInput.value = path;
});
select.addEventListener("change", syncUi);

window.updater.listPackages().then(packages => {
  for (const packageName of packages) {
    const option = document.createElement("option");
    option.value = packageName;
    option.textContent = packageName;
    select.append(option);
  }
  const custom = document.createElement("option");
  custom.value = "";
  custom.textContent = "Custom APK…";
  select.append(custom);
  select.value = packages[0] ?? "";
  syncUi();
});
