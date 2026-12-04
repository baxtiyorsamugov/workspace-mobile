# Yuksalish Workspace Mobile

Первая версия Yuksalish Workspace Mobile рассчитана на iPhone. В меню доступны задачи, заявки на оплату, проекты, гранты, обзор команды, сотрудники, лента, мессенджер и ИИ-модули. Календарь, согласования, почта, настройки и другие рабочие разделы собраны в пункте «Ещё разделы». Состав меню зависит от прав учётной записи в Workspace. Колокольчик в верхней панели открывает уведомления. ИИ-модули и дополнительные разделы открываются внутри приложения на обновлённом сервере Workspace. Android запланирован на следующий этап.

## Запуск в iOS Simulator

Установите Node.js 24, pnpm 11.25.0 и Xcode. Для локальной нативной сборки Expo SDK 58 требуется Xcode 26.4 или новее. Поддерживаемая версия macOS зависит от версии Xcode. [Требования Expo](https://docs.expo.dev/versions/latest/#support-for-android-and-ios-versions) · [Совместимость Xcode и macOS](https://developer.apple.com/xcode/system-requirements/)

В Xcode установите среду iOS в Settings → Components и выберите Xcode Command Line Tools в Settings → Locations.

```sh
pnpm install --frozen-lockfile
cp .env.example .env.local
# Укажите HTTPS-адрес тестового шлюза Workspace в .env.local.
pnpm exec expo start --ios
```

Для быстрой проверки интерфейса на физическом iPhone запустите `pnpm start` и откройте QR-код в Expo Go, если доступна версия, совместимая с Expo SDK 58. [Настройка окружения Expo](https://docs.expo.dev/get-started/set-up-your-environment/)

Для проверки push-уведомлений соберите отдельное приложение командой `pnpm ios` с Xcode и CocoaPods. Отдельная сборка нужна для собственного идентификатора `uz.yuksalish.workspace` и разрешения APNs. [Настройка и проверка push](docs/ios-pilot.md#push-уведомления)

## Проверки и документация

Пункт «Сотрудники» открывает справочник с поиском и карточками сотрудников. Для просмотра требуется право `employees.view`.

[GitHub Actions](.github/workflows/ci.yml) запускает проверки на pull request, при push в `main` и вручную. CI устанавливает зависимости по `pnpm-lock.yaml`, проверяет TypeScript и экспортирует JavaScript для iOS. Нативная сборка и TestFlight относятся к этапу пилота.

- `pnpm typecheck` проверяет типы.
- `pnpm exec expo export --platform ios` проверяет сборку JavaScript для iOS.
- [Архитектура и интеграция](docs/architecture.md)
- [Дорожная карта](docs/roadmap.md)
- [Запуск и проверка пилота на iPhone](docs/ios-pilot.md)
- [Правила для агентов](AGENTS.md) и [контекст для Codex](CODEX.md)
