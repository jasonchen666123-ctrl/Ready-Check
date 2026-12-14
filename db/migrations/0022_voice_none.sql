-- 语音语言加「无语音」（none），和「语言不限」（any）分开
alter table events drop constraint if exists events_voice_lang_check;
alter table events add constraint events_voice_lang_check
  check (voice_lang is null or voice_lang in ('zh','en','ko','de','fr','es','ru','pt','any','none'));
