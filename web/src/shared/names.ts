/** Названия ролей для интерфейса (коды — internal/identity/permission.go). */
export const roleTitles: Record<string, string> = {
  admin: "Администратор",
  data_steward: "Редактор данных",
  analyst: "Аналитик",
  operator: "Оператор мониторинга",
  viewer: "Наблюдатель",
};

export function roleTitle(code: string): string {
  return roleTitles[code] ?? code;
}

/** Действия журнала аудита. */
const actionTitles: Record<string, string> = {
  "auth.login": "Вход",
  "auth.logout": "Выход",
  "http.failed": "Ошибка сервера",
  "system.revoke_one": "Сеанс браузера завершён",
  "system.revoke": "Все сеансы пользователя завершены",
  "system.options": "Параметры приложения изменены",
  "system.mail": "Подписка на письма о сбоях изменена",
  "system.confirm_failed": "Подтверждение действия отклонено",
  "system.mail_failed": "Не удалось отправить письмо о сбое",
  "system.retry": "Повтор индексации",
  "system.mute": "Уведомления об инциденте приостановлены",
  "system.ack": "Инцидент принят",
  "system.check": "Проверка компонентов",
  "mail.reset_failed": "Не отправлено письмо для смены пароля",
  "delivery.failed": "Не доставлено уведомление",
  "report.download": "Запрос файла отчёта",
  "report.deleted": "Удаление отчёта",
  "notification.archived": "Очистка уведомлений",
  "report.created": "Заказ отчёта",
  "report.running": "Формирование отчёта",
  "report.done": "Отчёт готов",
  "report.failed": "Ошибка формирования отчёта",
  "report_schedule.created": "Создано расписание отчётов",
  "export.download": "Запрос файла выгрузки",
  "export.created": "Заказ выгрузки",
  "export.running": "Начата выгрузка",
  "export.done": "Выгрузка готова",
  "export.failed": "Ошибка выгрузки",
  "scenario.created": "Создание сценария",
  "scenario.cancelled": "Отмена расчёта сценария",
  "scenario.deleted": "Удаление сценария",
  "scenario.queued": "Сценарий в очереди",
  "scenario.running": "Расчёт сценария",
  "scenario.done": "Сценарий рассчитан",
  "scenario.failed": "Ошибка расчёта сценария",
  "data.running": "Загрузка данных",
  "data.failed": "Ошибка загрузки",
  "data.unchanged": "Данные без изменений",
  "data.succeeded": "Загрузка завершена",
  "facility.curated": "Правка карточки объекта",
  "facility.curation_revoked": "Отмена правки объекта",
  "facility.report_resolved": "Обращение обработано",
  "site_selection.saved": "Оценка локации сохранена",
  "site_selection.deleted": "Оценка локации удалена",
  "resilience.queued": "Оценка устойчивости поставлена в очередь",
  "alert_rule.created": "Создано правило алерта",
  "alert_rule.updated": "Изменено правило алерта",
  "alert_rule.deleted": "Удалено правило алерта",
  "index.config_saved": "Изменены настройки индекса",
  "webhook.created": "Создан вебхук",
  "webhook.deleted": "Удалён вебхук",
  "auth.login_failed": "Неудачный вход",
  "auth.password_changed": "Смена пароля",
  "auth.password_reset": "Восстановление пароля",
  "auth.password_reset_requested": "Запрос восстановления пароля",
  "auth.totp_enabled": "Включена 2FA",
  "auth.totp_disabled": "Отключена 2FA",
  "token.create": "Выпуск токена API",
  "token.revoke": "Отзыв токена API",
  "user.create": "Создание пользователя",
  "user.invite": "Приглашение",
  "user.invite_accepted": "Принято приглашение",
  "user.set_roles": "Изменение ролей",
  "user.set_status": "Изменение статуса",
  "user.update_profile": "Изменение профиля",
  "data.run_started": "Запуск загрузки",
  "data.source_updated": "Настройка источника",
};

export function actionTitle(code: string): string {
  return actionTitles[code] ?? code;
}

export const auditActions = Object.keys(actionTitles);
