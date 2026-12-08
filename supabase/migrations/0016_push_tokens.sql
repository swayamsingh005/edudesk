-- ---------------------------------------------------------------------
-- device_push_tokens : one row per (user, device) the mobile app has
-- registered for push notifications. RLS-owned by the user themselves;
-- the notify-push Edge Function reads across users with the
-- service-role key, which bypasses RLS by design for that one job.
-- ---------------------------------------------------------------------
create table if not exists public.device_push_tokens (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles(id) on delete cascade,
  expo_push_token   text not null,
  platform          text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint device_push_tokens_unique unique (user_id, expo_push_token)
);

create index if not exists device_push_tokens_user_idx on public.device_push_tokens (user_id);

drop trigger if exists trg_device_push_tokens_touch on public.device_push_tokens;
create trigger trg_device_push_tokens_touch before update on public.device_push_tokens
  for each row execute function app.touch_updated_at();

alter table public.device_push_tokens enable row level security;

grant select, insert, update, delete on public.device_push_tokens to authenticated;

drop policy if exists device_push_tokens_owner on public.device_push_tokens;
create policy device_push_tokens_owner on public.device_push_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
