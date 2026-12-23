-- Desktop notifications: one row per browser or installed app that asked for them.
--
-- A person sees and removes only their own. Rows are added through save_push_subscription(), because one computer can
-- change hands: when somebody else signs in there, the address must move to them and stop reaching the person before.
-- push_targets() gives the sender the addresses for notifications created in the last few minutes. The addresses are of
-- no use without the server's private key.
--
-- Safe to run more than once. The code works without it (nothing is sent to desktops), so either order is fine.

begin;

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users_profile(id) on delete cascade,
  endpoint    text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh      text not null check (length(p256dh) <= 200),
  auth        text not null check (length(auth) <= 100),
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from anon, public, authenticated;
grant select, delete on table public.push_subscriptions to authenticated;
grant all on table public.push_subscriptions to service_role;

drop policy if exists push_subscriptions_own_read on public.push_subscriptions;
create policy push_subscriptions_own_read on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_own_delete on public.push_subscriptions;
create policy push_subscriptions_own_delete on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from users_profile where id = v_uid and is_active and role in ('admin', 'team')) then
    raise exception 'You do not have permission to do this' using errcode = '42501';
  end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (v_uid, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- Keep the ten newest per person, so old browsers do not pile up.
  delete from push_subscriptions where user_id = v_uid and id not in (
    select id from push_subscriptions where user_id = v_uid order by created_at desc, id limit 10
  );
end;
$$;

create or replace function public.push_targets(p_notification_ids uuid[])
returns table (notification_id uuid, subscription_id uuid, endpoint text, p256dh text, auth text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and coalesce((select current_user_role()), '') not in ('admin', 'team') then
    raise exception 'You do not have permission to do this' using errcode = '42501';
  end if;
  return query
    select n.id, s.id, s.endpoint, s.p256dh, s.auth
    from notifications n
    join users_profile u on u.id = n.user_id and u.is_active
    join push_subscriptions s on s.user_id = n.user_id
    where n.id = any (p_notification_ids)
      and n.created_at > (now() - interval '10 minutes')::timestamp;
end;
$$;

revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
revoke all on function public.push_targets(uuid[]) from public, anon;
grant execute on function public.push_targets(uuid[]) to authenticated, service_role;

commit;
