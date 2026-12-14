-- 语音语言：找团时最在意的条件之一。空 = 未填
alter table events add column if not exists voice_lang text
  check (voice_lang is null or voice_lang in ('zh','en','ko','de','fr','es','ru','pt','any'));
create index if not exists events_voice_lang on events (voice_lang) where status = 'published';
