-- Registers: lists the firm makes for itself (notices received, agreements, office assets), worked on as a sheet.
--
-- 1. tracker_columns: a column can belong to one register. Two registers may both have a "Status".
-- 2. registers, and who may open and change each one. register_rows and register_values: what is in them.
-- 3. register_history: every change, written by the database itself. Rows go to a bin; nothing is ever deleted.
--
-- A row about a client or a task is seen only by people who can see that client or task.
-- Only adds. Nothing of Tally is touched. Safe to run again.
begin;

-- 1. The registers ---------------------------------------------------------------------------------
create table if not exists public.registers (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(btrim(name)) between 1 and 60),
  note            text not null default '' check (char_length(note) <= 300),
  icon            text not null default 'list' check (char_length(icon) <= 30),
  row_label       text not null default 'Title' check (char_length(btrim(row_label)) between 1 and 40),
  belongs_to      text not null default 'none' check (belongs_to in ('none', 'client', 'task')),
  access          text not null default 'admins' check (access in ('everyone', 'people', 'admins')),
  everyone_edits  boolean not null default false,
  is_archived     boolean not null default false,
  created_by      uuid references public.users_profile(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists uq_registers_name on public.registers (lower(btrim(name))) where not is_archived;

create table if not exists public.register_people (
  register_id uuid not null references public.registers(id) on delete cascade,
  user_id     uuid not null references public.users_profile(id) on delete cascade,
  can_edit    boolean not null default false,
  primary key (register_id, user_id)
);
create index if not exists idx_register_people_user on public.register_people (user_id);

-- 2. Columns ---------------------------------------------------------------------------------------
alter table public.tracker_columns add column if not exists register_id uuid references public.registers(id) on delete restrict;
alter table public.tracker_columns drop constraint if exists tracker_columns_scope_check;
alter table public.tracker_columns add constraint tracker_columns_scope_check check (scope in ('job', 'client', 'client_year', 'bill', 'register') and (scope = 'register') = (register_id is not null));
alter table public.tracker_columns drop constraint if exists tracker_columns_formula_check;
alter table public.tracker_columns add constraint tracker_columns_formula_check
  check (formula is null or (scope in ('bill', 'register') and kind = 'amount' and char_length(formula) between 1 and 500));
drop index if exists public.uq_tracker_columns_name;
create unique index uq_tracker_columns_name on public.tracker_columns (lower(btrim(name)), (scope = 'bill'), coalesce(register_id, '00000000-0000-0000-0000-000000000000'::uuid)) where not is_archived;
create index if not exists idx_tracker_columns_register on public.tracker_columns (register_id) where register_id is not null;

-- 3. Rows, values and history ----------------------------------------------------------------------
create table if not exists public.register_rows (
  id          uuid primary key default gen_random_uuid(),
  register_id uuid not null references public.registers(id) on delete restrict,
  title       text not null default '' check (char_length(title) <= 300),
  client_id   uuid references public.clients(id) on delete restrict,
  task_id     uuid references public.tasks(id) on delete restrict,
  is_deleted  boolean not null default false,
  deleted_at  timestamptz,
  deleted_by  uuid references public.users_profile(id) on delete set null,
  created_by  uuid references public.users_profile(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists idx_register_rows_register on public.register_rows (register_id, created_at) where not is_deleted;
create index if not exists idx_register_rows_client on public.register_rows (client_id) where client_id is not null;
create index if not exists idx_register_rows_task on public.register_rows (task_id) where task_id is not null;

create table if not exists public.register_values (
  row_id      uuid not null references public.register_rows(id) on delete restrict,
  column_id   uuid not null references public.tracker_columns(id) on delete restrict,
  value       text not null check (char_length(value) between 1 and 500),
  updated_by  uuid references public.users_profile(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (row_id, column_id)
);
create index if not exists idx_register_values_column on public.register_values (column_id);

create table if not exists public.register_history (
  id         uuid primary key default gen_random_uuid(),
  row_id     uuid not null references public.register_rows(id) on delete restrict,
  what       text not null check (what in ('added', 'title', 'value', 'deleted', 'restored')),
  column_id  uuid references public.tracker_columns(id) on delete restrict,
  old_value  text,
  new_value  text,
  changed_by uuid references public.users_profile(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index if not exists idx_register_history_row on public.register_history (row_id, changed_at desc);

-- 4. Who may open and change what ------------------------------------------------------------------
create or replace function public.register_ids(p_edit boolean)
returns setof uuid
language sql stable security definer
set search_path = public
as $$
  select r.id from public.registers r
  where (select public.current_user_role()) = 'admin'
     or ((select public.current_user_role()) = 'team' and not r.is_archived and (
          (r.access = 'everyone' and (r.everyone_edits or not p_edit))
          or (r.access = 'people' and exists (select 1 from public.register_people p where p.register_id = r.id and p.user_id = auth.uid() and (p.can_edit or not p_edit)))))
$$;
revoke all on function public.register_ids(boolean) from public, anon;
grant execute on function public.register_ids(boolean) to authenticated, service_role;

alter table public.registers enable row level security;
alter table public.register_people enable row level security;
alter table public.register_rows enable row level security;
alter table public.register_values enable row level security;
alter table public.register_history enable row level security;
revoke all on table public.registers, public.register_people, public.register_rows, public.register_values, public.register_history from anon, public, authenticated;
grant select, insert, update on table public.registers to authenticated;
grant select, insert, update, delete on table public.register_people to authenticated;
grant select, insert on table public.register_rows to authenticated;
grant update (title, is_deleted) on table public.register_rows to authenticated;
grant select, insert, update, delete on table public.register_values to authenticated;
grant select on table public.register_history to authenticated;
grant all on table public.registers, public.register_people, public.register_rows, public.register_values, public.register_history to service_role;

drop policy if exists registers_read on public.registers;
create policy registers_read on public.registers for select to authenticated using ((select public.current_user_role()) = 'admin' or id in (select public.register_ids(false)));
drop policy if exists registers_add on public.registers;
create policy registers_add on public.registers for insert to authenticated with check ((select public.current_user_role()) = 'admin');
drop policy if exists registers_change on public.registers;
create policy registers_change on public.registers for update to authenticated using ((select public.current_user_role()) = 'admin') with check ((select public.current_user_role()) = 'admin');

drop policy if exists register_people_read on public.register_people;
create policy register_people_read on public.register_people for select to authenticated using ((select public.current_user_role()) = 'admin' or user_id = (select auth.uid()));
drop policy if exists register_people_admin on public.register_people;
create policy register_people_admin on public.register_people for all to authenticated using ((select public.current_user_role()) = 'admin') with check ((select public.current_user_role()) = 'admin');

-- The names of a register's columns are seen only by those who may open it.
drop policy if exists tracker_columns_register on public.tracker_columns;
create policy tracker_columns_register on public.tracker_columns as restrictive for select to authenticated
  using (register_id is null or register_id in (select public.register_ids(false)));

-- The lookups in clients and tasks run under the person's own access to them. Rows in the bin are for those who may change the register.
drop policy if exists register_rows_read on public.register_rows;
create policy register_rows_read on public.register_rows for select to authenticated using (
  register_id in (select public.register_ids(false))
  and (not is_deleted or register_id in (select public.register_ids(true)))
  and (client_id is null or client_id in (select id from public.clients))
  and (task_id is null or task_id in (select id from public.tasks)));
drop policy if exists register_rows_add on public.register_rows;
create policy register_rows_add on public.register_rows for insert to authenticated with check (
  register_id in (select public.register_ids(true))
  and (client_id is null or client_id in (select id from public.clients))
  and (task_id is null or task_id in (select id from public.tasks)));
drop policy if exists register_rows_change on public.register_rows;
create policy register_rows_change on public.register_rows for update to authenticated using (
  register_id in (select public.register_ids(true))
  and (client_id is null or client_id in (select id from public.clients))
  and (task_id is null or task_id in (select id from public.tasks)))
  with check (register_id in (select public.register_ids(true)));

drop policy if exists register_values_read on public.register_values;
create policy register_values_read on public.register_values for select to authenticated using (row_id in (select id from public.register_rows));
do $$
declare
  can constant text := 'row_id in (select r.id from public.register_rows r where not r.is_deleted and r.register_id in (select public.register_ids(true)))';
begin
  drop policy if exists register_values_add on public.register_values;
  execute format('create policy register_values_add on public.register_values for insert to authenticated with check (%s)', can);
  drop policy if exists register_values_change on public.register_values;
  execute format('create policy register_values_change on public.register_values for update to authenticated using (%1$s) with check (%1$s)', can);
  drop policy if exists register_values_clear on public.register_values;
  execute format('create policy register_values_clear on public.register_values for delete to authenticated using (%s)', can);
end $$;
drop policy if exists register_history_read on public.register_history;
create policy register_history_read on public.register_history for select to authenticated using (row_id in (select id from public.register_rows));

-- 5. Who and when come from the database, and every change is written down ---------------------------
create or replace function public.stamp_register_row()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_kind text;
begin
  if tg_op = 'UPDATE' then
    if (new.register_id, new.client_id, new.task_id) is distinct from (old.register_id, old.client_id, old.task_id) then
      raise exception 'A row cannot be moved to another register, client or task' using errcode = '42501';
    end if;
    if new.is_deleted and not old.is_deleted then new.deleted_at := now(); new.deleted_by := auth.uid();
    elsif not new.is_deleted then new.deleted_at := null; new.deleted_by := null; end if;
    return new;
  end if;
  select belongs_to into v_kind from public.registers where id = new.register_id and not is_archived;
  if v_kind is null then raise exception 'This register is not in use' using errcode = '23514'; end if;
  if (v_kind = 'client') <> (new.client_id is not null) or (v_kind = 'task') <> (new.task_id is not null) then
    raise exception 'Choose the client or task this row is about' using errcode = '23514';
  end if;
  new.created_by := coalesce(auth.uid(), new.created_by);
  new.created_at := now();
  new.is_deleted := false;
  new.deleted_at := null;
  new.deleted_by := null;
  return new;
end
$$;
revoke all on function public.stamp_register_row() from public, anon, authenticated;
drop trigger if exists stamp_register_row on public.register_rows;
create trigger stamp_register_row before insert or update on public.register_rows for each row execute function public.stamp_register_row();

create or replace function public.stamp_register_value()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and (new.row_id, new.column_id) is distinct from (old.row_id, old.column_id) then
    raise exception 'A value cannot be moved to another row or column' using errcode = '42501';
  end if;
  if not exists (select 1 from public.tracker_columns c join public.register_rows r on r.register_id = c.register_id
                 where c.id = new.column_id and r.id = new.row_id and c.formula is null and not c.is_archived) then
    raise exception 'This column does not take values' using errcode = '23514';
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end
$$;
revoke all on function public.stamp_register_value() from public, anon, authenticated;
drop trigger if exists stamp_register_value on public.register_values;
create trigger stamp_register_value before insert or update on public.register_values for each row execute function public.stamp_register_value();

create or replace function public.log_register_row()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.register_history (row_id, what, new_value, changed_by) values (new.id, 'added', nullif(new.title, ''), auth.uid());
    return null;
  end if;
  if new.title is distinct from old.title then
    insert into public.register_history (row_id, what, old_value, new_value, changed_by) values (new.id, 'title', nullif(old.title, ''), nullif(new.title, ''), auth.uid());
  end if;
  if new.is_deleted is distinct from old.is_deleted then
    insert into public.register_history (row_id, what, changed_by) values (new.id, case when new.is_deleted then 'deleted' else 'restored' end, auth.uid());
  end if;
  return null;
end
$$;
revoke all on function public.log_register_row() from public, anon, authenticated;
drop trigger if exists log_register_row on public.register_rows;
create trigger log_register_row after insert or update on public.register_rows for each row execute function public.log_register_row();

create or replace function public.log_register_value()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.value is not distinct from old.value then return null; end if;
  insert into public.register_history (row_id, what, column_id, old_value, new_value, changed_by)
  values (coalesce(new.row_id, old.row_id), 'value', coalesce(new.column_id, old.column_id),
          case when tg_op = 'INSERT' then null else old.value end, case when tg_op = 'DELETE' then null else new.value end, auth.uid());
  return null;
end
$$;
revoke all on function public.log_register_value() from public, anon, authenticated;
drop trigger if exists log_register_value on public.register_values;
create trigger log_register_value after insert or update or delete on public.register_values for each row execute function public.log_register_value();

-- 6. Making or changing a register, with its people, all together ------------------------------------
create or replace function public.save_register(p_id uuid, p jsonb, p_people jsonb)
returns uuid
language plpgsql security invoker
set search_path = public
as $$
declare
  v_id uuid := p_id;
  v_was text;
begin
  if public.current_user_role() is distinct from 'admin' then raise exception 'Only an admin can set up a register' using errcode = '42501'; end if;
  if v_id is null then
    insert into public.registers (name, note, icon, row_label, belongs_to, access, everyone_edits, created_by)
    values (btrim(p->>'name'), p->>'note', p->>'icon', btrim(p->>'row_label'), p->>'belongs_to', p->>'access', (p->>'everyone_edits')::boolean, auth.uid()) returning id into v_id;
  else
    select belongs_to into v_was from public.registers where id = v_id for update;
    if v_was is null then raise exception 'Register not found' using errcode = 'TFB01'; end if;
    if v_was <> p->>'belongs_to' then raise exception 'What the rows are about cannot be changed once the register is made' using errcode = 'TFB01'; end if;
    update public.registers set name = btrim(p->>'name'), note = p->>'note', icon = p->>'icon', row_label = btrim(p->>'row_label'), access = p->>'access',
      everyone_edits = (p->>'everyone_edits')::boolean, is_archived = coalesce((p->>'is_archived')::boolean, false), updated_at = now() where id = v_id;
  end if;
  delete from public.register_people where register_id = v_id;
  insert into public.register_people (register_id, user_id, can_edit)
  select v_id, (x->>'user_id')::uuid, coalesce((x->>'can_edit')::boolean, false) from jsonb_array_elements(p_people) x where p->>'access' = 'people';
  return v_id;
end
$$;
revoke all on function public.save_register(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_register(uuid, jsonb, jsonb) to authenticated;

commit;
