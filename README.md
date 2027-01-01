# UNAGI

[Flutter для Android и iOS](mobile/README.md) · [Передача работы](docs/HANDOFF.md) · [Уведомления](docs/PUSH.md)

Ресторанный сервис UNAGI объединяет мобильные клиенты Android и iOS на Flutter, сайт, кабинет бизнеса и сервер с интеграцией iiko.

## Актуальное состояние

- Кабинет: https://newapp.unagirolls.com/business. Сайт: https://newsite.unagirolls.com/shop/.
- Опубликованное меню iiko, модификаторы, фото/видео, оформление, адресные подсказки и расчёт доставки.
- Телефонная авторизация через звонок и мессенджеры, синхронизация имени покупателя с iiko.
- Приём заказов разрешает сервер для первой точки. В приложении способы оплаты зависят от сопоставлений iiko, терминала Т-Банка и настройки СБП. Витрина использует сценарий с наличными. Импорт подключён отдельно.
- История, статусы и отмена до подтверждения. Импорт доставок/самовывозов трёх точек каждые 5 минут, с предзаказами на 30 дней вперёд.
- Аналитика с детализацией; переносы между точками отделены от отмен.
- Отдельной приёмки требуют фискализация и реальные возвраты, полный цикл бонусов, курьерский клиент и выпуск в магазинах.

## Структура и проверки

Новая мобильная версия разрабатывается в `mobile/` на Flutter. Для обеих ОС используется единая реализация на Dart. Старая сборка сохранена под тегом `android-203-before-flutter`. Рабочий сайт и Android Preview продолжают использовать исходники ниже.

`mobile/lib/` содержит общий код Flutter. Нативные проекты расположены в `mobile/android/` и `mobile/ios/`. Сайт и старая оболочка `app/` используют `shared/www/`. Сервер и кабинет расположены в `backend/`. Для iOS нужны macOS и Xcode.

Перед первым запуском и после изменений админки из корня выполните `npm ci --prefix admin` и `npm run build --prefix admin`. Для браузерных тестов выполните `node admin/node_modules/playwright-core/cli.js install chromium --only-shell` и `npm test --prefix admin`. Node.js 24+, JDK 17+, Android SDK 36. Общие тесты: `npm test`; backend: `cd backend`, `npm ci`, `npm run setup`, `npm test`, `npm start`. Setup запускается только локально. Android: `scripts/build.ps1`, установка `scripts/build.ps1 -Install`, проверка `gradlew.bat lintDebug`.

Пакет Android 203 `ru.unagi.mobile.preview`, подпись и имя артефакта `artifacts/unagi-demo.apk` сохранены для совместимости. Для Flutter используйте [инструкции мобильного клиента](mobile/README.md). Публикация сервиса и проверка PostgreSQL описаны в [SERVER](docs/SERVER.md).

Репозиторий: https://github.com/Bazai9807/unagi_app. Git не синхронизирует базы, секреты и сессии. Перед работой проверять status и fetch, не затирать чужие правки.

Актуальная передача: [HANDOFF](docs/HANDOFF.md), [backend](backend/README.md), [сервер](docs/SERVER.md). Требования в PLATFORM-REQUIREMENTS.md описывают цель продукта, а не готовность каждой функции. Исторический README сохранён в docs/archive/.
