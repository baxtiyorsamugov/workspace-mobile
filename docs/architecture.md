# Архитектура мобильного клиента

- [HLD](hld.md) — устройство приложения, границы пилота и связь с платформой.
- [LLD](lld.md) — структура кода, контракты API и спецификация трёх экранов.
- [ADR-001](adr/0001-iphone-first.md) — iPhone первым на Expo и React Native.
- [ADR-002](adr/0002-workspace-api-and-session.md) — существующий API.
- [ADR-006](adr/0006-saved-iphone-session.md) — добровольное сохранение входа в iOS Keychain.
- [ADR-003](adr/0003-workspace-brand-on-iphone.md) — фирменный стиль Workspace на iPhone.

## Интеграция с Yuksalish Workspace

Клиент использует маршруты `POST /api/v1/auth/login`, `POST /api/v1/auth/logout` и `POST /api/v1/auth/refresh`. Контракт сверён с сервером на коммите `05881ed`. Экран после входа показывает профиль и задачи из `GET /api/v1/workspace/bootstrap?includeMessageHistory=false&approvalArchive=windowed`. Bootstrap также возвращает активные заявки и права просмотра обоих модулей. Для истории задачи клиент обращается к `GET /api/v1/tasks/{id}/history`, для архива заявок — к `GET /api/v1/approval-requests/archive`. Клиент хранит в памяти поля, нужные спискам, карточкам и истории. Если сервер требует двухфакторную аутентификацию, форма запрашивает шестизначный код. Если сотрудник включил сохранение входа, iOS Keychain содержит токен обновления и адрес шлюза. Токен доступа и рабочие данные остаются в памяти процесса. Если access token истёк, клиент обновляет его и повторяет запрос задач или завершает сеанс.

Для сквозной проверки нужны HTTPS-адрес тестового шлюза, доступный с iPhone, и тестовая учётная запись. Для последующей сборки понадобятся идентификатор приложения и аккаунт Apple Developer.

Исходный код платформы находится в [NEONARCHY/workspace](https://github.com/NEONARCHY/workspace). Веб-сборка запускается из пакета @yuksalish/desktop командой pnpm build:web в монорепозитории.
