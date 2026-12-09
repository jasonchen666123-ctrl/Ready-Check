-- 通知语言增加繁體中文、韩、德、法、西
alter table notification_settings drop constraint if exists notification_settings_locale_check;
alter table notification_settings add constraint notification_settings_locale_check
  check (locale in ('zh-CN', 'en', 'zh-TW', 'ko', 'de', 'fr', 'es'));
