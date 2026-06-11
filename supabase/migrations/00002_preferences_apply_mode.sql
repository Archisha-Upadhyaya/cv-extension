-- Add apply mode and WhatsApp contact to user_preferences
-- apply_mode: 'auto' = apply immediately, 'ask' = send to WhatsApp for approval first
alter table public.user_preferences
  add column if not exists apply_mode text default 'ask' check (apply_mode in ('auto', 'ask')),
  add column if not exists whatsapp_phone text; -- E.164 format, e.g. +14155238886
