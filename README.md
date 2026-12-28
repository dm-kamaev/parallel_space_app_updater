# <img src="build/icon.png" alt="" width="32"> Parallel Space App Updater

Parallel Space App Updater позволяет обновлять мобильные приложения в отдельном пространстве Android без магазинов приложений (RuStore, Google Play и т. п.), сохраняя их настройки и данные. Поддерживаются Honor Parallel Space (`user 100`), рабочий профиль (Work Profile), Private Space и другие дополнительные пользователи.

Обновление временно устанавливается в основной профиль (`user 0`), после чего эта копия удаляется. Благодаря этому приложение в выбранном пространстве обновляется без потери настроек, авторизации и других данных. В момент установки включается авиарежим, поэтому приложение не может передавать метрики через интернет во время обновления.

![Главное окно Parallel Space App Updater](docs/images/app-main.png)

## Возможности

- Скачивает APK по ссылке или использует уже скачанный файл (URL или путь к файлу сохраняется в локальном реестре).
- До установки проверяет имя пакета, сертификат подписи, версию и нужные нативные библиотеки.
- Выполняются только проверки APK, обновление не выполняется. Для обновления нажмите `Update` в приложении или используйте флаг `--apply` в CLI.
- Показывает ход скачивания, проверок и обновления, позволяет выбрать пространство и редактировать локальный реестр приложений.

## Требования

- Установлен [Android Studio](https://developer.android.com/studio) вместе с Android SDK.
- Подключено ровно одно авторизованное Android-устройство.
- Приложение уже установлено в выбранном пространстве (`--user N`) и не установлено в основном профиле (`user 0`).

Сначала включите [режим разработчика](https://developer.android.com/studio/debug/dev-options) (Параметры → О телефоне → номер сборки), затем в нём — «Отладку по USB».

![Включение отладки по USB в параметрах разработчика](docs/images/usb-debugging.jpg)

## Графическое приложение

### Установка

Скачайте последнюю версию для своей ОС из [GitHub Releases](https://github.com/dm-kamaev/parallel_space_app_updater/releases/latest):

- **Linux** — [`parallel_space_app_updater.AppImage`](https://github.com/dm-kamaev/parallel_space_app_updater/releases/download/v1.0.0/parallel_space_app_updater.AppImage). Сделайте файл исполняемым (`chmod +x parallel_space_app_updater.AppImage`) и запустите его.
- **macOS** — [`parallel_space_app_updater-arm64.dmg`](https://github.com/dm-kamaev/parallel_space_app_updater/releases/download/v1.0.0/parallel_space_app_updater-arm64.dmg) для Apple Silicon или [`parallel_space_app_updater-x64.dmg`](https://github.com/dm-kamaev/parallel_space_app_updater/releases/download/v1.0.0/parallel_space_app_updater-x64.dmg) для Intel. Откройте образ и перетащите приложение в «Программы».
- **Windows** — [`parallel_space_app_updater.exe`](https://github.com/dm-kamaev/parallel_space_app_updater/releases/download/v1.0.0/parallel_space_app_updater.exe).

Установщики не подписаны. На macOS попробуйте открыть приложение, затем перейдите в **System Settings → Privacy & Security → Security**, нажмите **Open Anyway** и подтвердите запуск кнопкой **Open**. Альтернативный способ — выполнить в терминале `xattr -d com.apple.quarantine "/Applications/Parallel Space App Updater.app"`.

В Windows при предупреждении Microsoft Defender SmartScreen нажмите **Подробнее → Всё равно выполнить**. Включённый Smart App Control в Windows 11 может полностью блокировать неподписанные приложения; обход блокировки для отдельного приложения не предусмотрен.

### Использование

**Видеоинструкция по обновлению приложения**

https://github.com/user-attachments/assets/ce36558c-6905-4236-825e-099a578fa004

1. Подключите телефон по USB и выберите нужное пространство в поле `Space`.
2. Выберите пакет в поле `Package`. Если его нет, нажмите `＋`, укажите App ID и URL для скачивания или путь к APK, затем сохраните запись.
3. Нажмите `Check`, чтобы проверить обновление без изменений на телефоне.
4. Нажмите `Update`, чтобы установить обновление. Результат и журнал операций появятся в нижней части окна.

![Редактирование пакета в Parallel Space App Updater](docs/images/app-package-editor.png)

Особенности:

- При первом запуске приложение копирует `registry.json` в каталог данных Electron, а скачанные APK сохраняет в `<user-data>/apks/`.
- Язык интерфейса переключается кнопкой `RU | EN`; выбор сохраняется в `<userData>/settings.json`.
- Список `Space` содержит дополнительные пространства, полученные через `--users`. Если устройство не отвечает, запрос повторяется каждые 5 секунд. Кнопки Check и Update становятся доступны после выбора пространства.
- Через `Edit packages` и кнопку `＋` можно изменить или добавить запись реестра. App ID — это имя пакета и ключ записи. В качестве источника указывается URL или путь к APK; для URL файл сохраняется как `apks/<name>.apk`.
- Перед запуском приложение добавляет в `PATH` каталоги `platform-tools` и `build-tools` из Android SDK. Это нужно, потому что программа, запущенная двойным щелчком, не наследует `PATH` терминала.

## Использование CLI

Для консольной версии требуется Node.js 24 или новее — TypeScript запускается напрямую, без отдельной сборки. Инструменты `adb`, `aapt` и `apksigner` должны быть доступны в `PATH`.

`make install` создаёт символическую ссылку `parallel_space_app_updater` в `~/.local/bin` (этот каталог должен быть в `PATH`). В примерах ниже используется эта команда; без установки её можно заменить на `./src/cli/main.ts`.

Проверка обновления со скачиванием APK из реестра (телефон не изменяется):

```bash
parallel_space_app_updater --user N PACKAGE
```

Проверка с готовым APK:

```bash
parallel_space_app_updater --user N PACKAGE path/to/app.apk
parallel_space_app_updater --user N path/to/app.apk   # имя пакета читается из APK через aapt
```

Установка обновления:

```bash
parallel_space_app_updater --user N PACKAGE --apply
parallel_space_app_updater --user N PACKAGE path/to/app.apk --apply
```

Дополнительные команды:

```bash
parallel_space_app_updater --device-info              # состояние устройства, серийный номер, модель и версия Android (JSON)
parallel_space_app_updater --users                    # пользователи устройства (JSON)
parallel_space_app_updater --identify URL DEST        # скачать APK и вывести {"packageName": …}
parallel_space_app_updater --identify path/to/app.apk # прочитать имя пакета из скачанного APK
```

Флаги:

- `--user N` — пространство, в котором нужно обновить приложение. Обязателен для проверки и обновления. Например, `100` для Honor Parallel Space; для рабочего профиля или Private Space будет другой идентификатор.
- `--registry PATH` — путь к другому файлу реестра. Графическое приложение использует его, чтобы скачанные файлы попадали в доступный для записи каталог.
- `--user-agent UA` — User-Agent для скачивания.
- `--insecure` — отключает проверку TLS. Это может пригодиться для серверов с сертификатами Минцифры, которых нет в глобальном хранилище доверенных сертификатов. Подпись APK проверяется в любом случае.
- `--lang en|ru` — язык сообщений (по умолчанию английский).

## Реестр загрузок

`registry.json` содержит поле `version` и объект `packages`, где ключами служат имена пакетов. Если версия не указана или не поддерживается, загрузка завершится ошибкой.

```json
{
  "version": 1,
  "packages": {
    "ru.sberbank.investor": {
      "url": "https://…/app.apk",
      "apk": "apks/app.apk",
      "userAgent": "Mozilla/5.0 …",
      "allowUnauthorized": true
    }
  }
}
```

- `apk` — путь для сохранения файла. Если `url` не указан, этот файл используется как есть и не скачивается повторно.
- `userAgent` — User-Agent для CDN. По умолчанию используется User-Agent мобильного Chrome из `DEFAULT_USER_AGENT` в `src/core/download.ts`.
- `allowUnauthorized` — отключает проверку TLS только для этой записи. Нужно для некоторых CDN Сбера и ВТБ с сертификатами Минцифры.

Файл сначала скачивается во временное расположение и только после успешного завершения переименовывается в конечное. Прогресс выводится каждые 10%, а если сервер не передаёт `Content-Length` — каждые 10 МБ.

## Ограничения

- Новая установка не поддерживается. Например, Honor MagicOS запрещает установку в Parallel Space через adb (`isParallelSpace`, `no_debugging_features`). Сначала добавьте приложение штатными средствами — через интерфейс Parallel Space, рабочий профиль или Private Space, — а затем используйте утилиту для обновлений.
- Поддерживаются приложения, установленные как один базовый APK (`base`) или как `base` вместе со сплитом `config.arm64_v8a`. Во втором случае новый APK должен содержать ARM64-библиотеки, поскольку после обновления отдельный сплит удаляется. Если у приложения есть другие сплиты — языковые, для плотности экрана или другой архитектуры, — предварительная проверка отклонит обновление.

## Безопасность

- Без `--apply` программа ничего не меняет на телефоне.
- Перед установкой проверяются имя пакета, сертификат подписи, версия и нужные нативные библиотеки.
- Если приложение уже установлено в `user 0`, программа не откатывает его версию и не удаляет его.
- Если авиарежим был выключен, он включается на время временной установки в `user 0`, а затем снова выключается.
- Удаляется только копия из `user 0`. После этого проверяется, что приложение в выбранном пространстве осталось установленным, а его данные не изменились.

## Разработка

Требуется Node.js 24 или новее.

### Схема работы

```mermaid
flowchart TD
    A[GUI или CLI] --> B[Ядро обновления]
    B --> C{Источник APK}
    C -->|URL| D[Скачивание через локальный реестр]
    C -->|Локальный файл| E[Готовый APK]
    D --> F[Проверка пакета, версии, подписи и нативных библиотек]
    E --> F
    F --> G{Действие}
    G -->|Check или CLI без --apply| H[Завершение без изменений на телефоне]
    G -->|Update или CLI с --apply| I[Включение авиарежима]
    I --> J[Установка обновления в user 0]
    J --> K[Удаление временной копии из user 0]
    K --> L[Проверка версии и сохранности данных в выбранном пространстве]
    L --> M[Восстановление авиарежима]
```

### Установка и проверки

```bash
npm install
make typecheck
make lint
make test
make ci      # typecheck + lint + test
```

### Запуск из исходников

```bash
make app
```

Команда собирает ядро и открывает окно Electron.

### Сборка установщиков

```bash
make dist          # установщик для текущей ОС (AppImage на Linux)
make dist-mac      # dmg, запускать на macOS
make dist-win      # NSIS, запускать на Windows
```

Готовые файлы появятся в `release/`.

## Структура проекта

- `src/cli/main.ts` — точка входа CLI.
- `src/core/` — ядро: `core.ts` (парсинг и валидация), `exec.ts`, `adb.ts`, `apk.ts`, `download.ts`, `update.ts`.
- `src/desktop/` — Electron-приложение (`main.ts`, `preload.cts`, `index.html`, `renderer.ts`, `i18n.ts`).
- `test/` — тесты на `node:test`.
- `Makefile` — команды сборки и проверок.
