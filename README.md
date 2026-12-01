# Yuksalish Workspace Mobile

Мобильное приложение Yuksalish Workspace для iOS и Android. Сейчас доступен стартовый экран на Expo, React Native и TypeScript.

## Запуск

Установите Node.js 24 и pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm start
```

Откройте QR-код в Expo Go совместимой версии. Для симулятора iOS с установленным Xcode используйте `pnpm ios`. Для запущенного эмулятора из Android Studio используйте `pnpm android`. [Настройка окружения Expo](https://docs.expo.dev/get-started/set-up-your-environment/)

## Проверки и документация

- `pnpm typecheck` проверяет типы.
- `pnpm exec expo export --platform all` проверяет сборку JavaScript для iOS и Android.
- [Архитектура и интеграция](docs/architecture.md)
- [Правила для агентов](AGENTS.md) и [контекст для Codex](CODEX.md)
