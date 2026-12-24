export const en = {
  phone: 'Phone',
  looking: 'Looking…',
  package: 'Package',
  space: 'Space',
  selectSpace: 'Select space…',
  check: 'Check',
  update: 'Update',
  idle: 'Idle',
  editPackages: 'Edit packages',
  appId: 'App ID',
  autoFromApk: 'auto from APK on Save',
  source: 'Download URL or APK file',
  browse: 'Browse…',
  userAgent: 'User-Agent',
  userAgentHint: 'HTTP User-Agent for downloading the APK. By default the standard mobile Chrome UA is used.',
  optional: 'optional',
  skipTls: 'Skip TLS verification',
  skipTlsHint: 'Enable if the APK comes from a sanctioned company’s site: its HTTPS certificate cannot be verified. APK signature is still checked.',
  save: 'Save',
  remove: 'Remove',
  newPackage: 'New package',
  noSecondarySpace: 'No secondary space found on device',
  notConnected: 'Not connected',
  savePackageFirst: 'Save the package first',
  selectSpaceFirst: 'Select a space first',
  installConfirm: 'Install ${name}?',
  running: 'Running…',
  failed: 'Failed',
  exitFailed: 'Failed (exit ${code})',
  done: 'Done',
  checksPassed: 'Checks passed — click Update to install',
  noChanges: 'Checks passed; no changes were made — click Update to install',
  urlRequired: 'Download URL required',
  sourceRequired: 'Download URL or APK file required',
  saving: 'Saving…',
  downloadingId: 'Downloading to read App ID…',
  readingId: 'Reading App ID from APK…',
  saved: 'Saved ${name}',
  selectPackageRemove: 'Select a package to remove',
  removeConfirm: 'Remove ${name} from the registry?',
  removed: 'Removed ${name}',
  cannotReadPackageName: 'Cannot read APK package name',
  updateRunning: 'An update is running',
  appIdRequired: 'App ID required',
  apkMissing: 'APK does not exist: ${path}',
  urlMustBeHttps: 'Download URL must use HTTPS',
  unknownPackage: 'Unknown package: ${name}',
  packageNameRequired: 'Package name required',
  spaceRequired: 'Space selection required',
  identifyExited: 'identify exited with ${code}',
  usersExited: 'users exited with ${code}',
  deviceInfoExited: 'device-info exited with ${code}',
  apkNameFromUrl: 'Cannot derive an APK file name from ${url}',
  language: 'Language',
};

export const ru: Record<keyof typeof en, string> = {
  phone: 'Телефон',
  looking: 'Ищем…',
  package: 'Пакет',
  space: 'Пространство',
  selectSpace: 'Выберите пространство…',
  check: 'Проверить',
  update: 'Обновить',
  idle: 'Ожидание',
  editPackages: 'Редактировать пакеты',
  appId: 'App ID',
  autoFromApk: 'авто из APK при сохранении',
  source: 'URL загрузки или файл APK',
  browse: 'Обзор…',
  userAgent: 'User-Agent',
  userAgentHint: 'HTTP User-Agent для скачивания APK. По умолчанию используется стандартный мобильный Chrome UA',
  optional: 'необязательно',
  skipTls: 'Не проверять TLS',
  skipTlsHint: 'Включайте, если APK скачивается с сайта компании под санкциями: её HTTPS-сертификат не верифицируется. Подпись APK всё равно проверяется.',
  save: 'Сохранить',
  remove: 'Удалить',
  newPackage: 'Новый пакет',
  noSecondarySpace: 'На устройстве нет второго пространства',
  notConnected: 'Не подключено',
  savePackageFirst: 'Сначала сохраните пакет',
  selectSpaceFirst: 'Сначала выберите пространство',
  installConfirm: 'Установить ${name}?',
  running: 'Выполняется…',
  failed: 'Ошибка',
  exitFailed: 'Ошибка (код ${code})',
  done: 'Готово',
  checksPassed: 'Проверки пройдены — нажмите «Обновить» для установки',
  noChanges: 'Проверки пройдены; изменений нет — нажмите «Обновить» для установки',
  urlRequired: 'Укажите URL загрузки',
  sourceRequired: 'Укажите URL загрузки или файл APK',
  saving: 'Сохранение…',
  downloadingId: 'Загрузка для чтения App ID…',
  readingId: 'Чтение App ID из APK…',
  saved: 'Сохранено ${name}',
  selectPackageRemove: 'Выберите пакет для удаления',
  removeConfirm: 'Удалить ${name} из реестра?',
  removed: 'Удалено ${name}',
  cannotReadPackageName: 'Не удалось прочитать имя пакета APK',
  updateRunning: 'Обновление уже выполняется',
  appIdRequired: 'Укажите App ID',
  apkMissing: 'APK не существует: ${path}',
  urlMustBeHttps: 'URL загрузки должен быть HTTPS',
  unknownPackage: 'Неизвестный пакет: ${name}',
  packageNameRequired: 'Укажите имя пакета',
  spaceRequired: 'Выберите пространство',
  identifyExited: 'identify завершился с кодом ${code}',
  usersExited: 'users завершился с кодом ${code}',
  deviceInfoExited: 'device-info завершился с кодом ${code}',
  apkNameFromUrl: 'Не удалось вывести имя файла APK из ${url}',
  language: 'Язык',
};

export type MessageKey = keyof typeof en;

let current: Lang = 'en';

export function setLang(lang: Lang): void {
  current = lang;
}

export function getLang(): Lang {
  return current;
}

export function detectLang(locale: string): Lang {
  return locale.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

export function t(key: MessageKey, params?: Record<string, string | number | null>): string {
  const text = (current === 'ru' ? ru : en)[key];
  if (!params) {
    return text;
  }
  return text.replace(/\$\{(\w+)\}/g, (slot, name) => String(params[name as keyof typeof params] ?? slot));
}
