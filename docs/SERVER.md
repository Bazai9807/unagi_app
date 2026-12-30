# Сервер UNAGI

Актуальный IP: 31.177.108.30. Кабинет: https://newapp.unagirolls.com/business. Сайт: https://newsite.unagirolls.com/shop/. Старые IP 45.154.185.115 и 81.200.152.37 не использовать.

- Проект /home/unagi_app, backend /home/unagi_app/backend, systemd-служба unagi, nginx и PostgreSQL.
- Конфигурация в .env; приватные доступы в .data/server-access.txt. Не публиковать эти файлы и не включать в Git.
- Перед публикацией сохранить резервную копию файлов; перед изменениями базы — pg_dump. После перезапуска проверить systemctl is-active unagi и /health.
- Не подменять ENCRYPTION_KEY: интеграционные данные зашифрованы этим ключом.
- Android: /var/www/unagi/updates/android/latest.json и неизменяемые unagi-N.apk. scripts/publish-android.py принимает UNAGI_SSH_HOST, манифест публикуется последним. Изменение APK требует нового versionCode.
- Сохранять пакет ru.unagi.mobile.preview и существующую подпись. Установка обновления требует системного подтверждения Android.
- Не запускать seed/setup на production и не отправлять тестовые заказы в рабочую iiko.
- Резервные копии файлов не заменяют проверку восстановления базы. Полная эксплуатационная готовность не подтверждена.

Исторические инструкции — archive/pre-cleanup-docs-SERVER.md. Актуальные изменения и ограничения — HANDOFF.md.
