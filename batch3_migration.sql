-- ============================================================
-- Qalb Health — Batch 3 migration (v5)
-- Run AFTER Batch 1 (already applied). Safe to re-run: uses
-- IF NOT EXISTS / drop-then-create throughout.
-- Paste the whole file into Supabase SQL Editor and Run.
-- ============================================================

-- ---------- 1. Small column additions ----------
alter table checkins add column if not exists systolic_bp int;
alter table checkins add column if not exists diastolic_bp int;
alter table checkins add column if not exists symptom_note text;

alter table health_profiles add column if not exists notification_detail text not null default 'details';
alter table health_profiles drop constraint if exists health_profiles_notification_detail_check;
alter table health_profiles add constraint health_profiles_notification_detail_check
  check (notification_detail in ('details','generic'));

-- partner tables (from Batch 1): make sure the columns the app uses exist
alter table partner_orgs add column if not exists description text;
alter table partner_orgs add column if not exists active boolean not null default true;
alter table partner_offerings add column if not exists active boolean not null default true;
alter table service_requests add column if not exists updated_at timestamptz default now();

-- messages: allow the "waiting for human approval" state
alter table messages drop constraint if exists messages_status_check;
alter table messages add constraint messages_status_check
  check (status in ('open','answered','pending_review'));

-- ---------- 2. Alerts (safety loop) ----------
create table if not exists alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('symptom_report','high_bp','red_flag_message','no_checkin_14d','review_needed')),
  severity text not null default 'normal' check (severity in ('emergency','high','normal')),
  summary text not null,
  status text not null default 'open' check (status in ('open','acknowledged')),
  notify_count int not null default 0,
  last_notified_at timestamptz,
  acknowledged_by uuid references profiles(id),
  acknowledged_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists alerts_open_idx on alerts(status, severity, created_at);
alter table alerts enable row level security;

drop policy if exists alerts_founder_all on alerts;
create policy alerts_founder_all on alerts for all using (is_founder()) with check (is_founder());

-- a signed-in user may raise their own emergency symptom report (and nothing else)
drop policy if exists alerts_user_symptom on alerts;
create policy alerts_user_symptom on alerts for insert
  with check (user_id = auth.uid() and kind = 'symptom_report' and severity = 'emergency');

-- ---------- 3. Server-side BP rule: >=180 systolic or >=120 diastolic raises an alert ----------
create or replace function check_bp_alert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.systolic_bp is not null and new.systolic_bp >= 180)
     or (new.diastolic_bp is not null and new.diastolic_bp >= 120) then
    insert into alerts (user_id, kind, severity, summary)
    values (new.user_id, 'high_bp', 'emergency',
      'Reported BP ' || coalesce(new.systolic_bp::text,'?') || '/' || coalesce(new.diastolic_bp::text,'?'));
  end if;
  return new;
end $$;
drop trigger if exists trg_check_bp_alert on checkins;
create trigger trg_check_bp_alert after insert on checkins
  for each row execute function check_bp_alert();

-- ---------- 4. Consents (versioned, append-only) ----------
create table if not exists consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  consent_key text not null,   -- terms_privacy | health_data | ai_processing | notification_details | research_deidentified
  granted boolean not null,
  version text not null,
  created_at timestamptz default now()
);
create index if not exists consents_user_idx on consents(user_id, consent_key, created_at desc);
alter table consents enable row level security;
drop policy if exists consents_select on consents;
create policy consents_select on consents for select using (user_id = auth.uid() or is_founder());
drop policy if exists consents_insert on consents;
create policy consents_insert on consents for insert with check (user_id = auth.uid());

-- ---------- 5. AI usage + cost cap (service-role only; no policies = no client access) ----------
create table if not exists ai_usage (
  user_id uuid not null references profiles(id) on delete cascade,
  day date not null,
  calls int not null default 0,
  primary key (user_id, day)
);
alter table ai_usage enable row level security;

insert into app_settings (key, value) values
  ('ai_daily_cap_per_user', '15'),
  ('ai_monthly_cap_total', '3000')
on conflict (key) do nothing;

create or replace function ai_use_slot(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  daily_cap int := coalesce((select value::int from app_settings where key = 'ai_daily_cap_per_user'), 15);
  monthly_cap int := coalesce((select value::int from app_settings where key = 'ai_monthly_cap_total'), 3000);
  today date := (now() at time zone 'Asia/Qatar')::date;
  used_today int;
  used_month int;
begin
  select coalesce(calls,0) into used_today from ai_usage where user_id = p_user and day = today;
  select coalesce(sum(calls),0) into used_month from ai_usage where day >= date_trunc('month', today)::date;
  if coalesce(used_today,0) >= daily_cap or used_month >= monthly_cap then
    return false;
  end if;
  insert into ai_usage (user_id, day, calls) values (p_user, today, 1)
  on conflict (user_id, day) do update set calls = ai_usage.calls + 1;
  return true;
end $$;
revoke all on function ai_use_slot(uuid) from public, authenticated, anon;

-- ---------- 6. AI drafts for human approval (hidden from the user) ----------
create table if not exists message_drafts (
  message_id uuid primary key references messages(id) on delete cascade,
  draft text not null,
  reason text,
  created_at timestamptz default now()
);
alter table message_drafts enable row level security;
drop policy if exists message_drafts_founder on message_drafts;
create policy message_drafts_founder on message_drafts for all using (is_founder()) with check (is_founder());

-- ---------- 7. Guided 1:1 sessions ----------
create table if not exists guided_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  band text not null,
  content jsonb not null,           -- {sections:[{key,title,body}]}
  source text not null default 'ai' check (source in ('ai','template')),
  status text not null check (status in ('auto','pending_review','approved','rejected')),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists guided_sessions_user_idx on guided_sessions(user_id, created_at desc);
alter table guided_sessions enable row level security;
drop policy if exists guided_user_select on guided_sessions;
create policy guided_user_select on guided_sessions for select
  using ((user_id = auth.uid() and status in ('auto','approved')) or is_founder());
drop policy if exists guided_founder_write on guided_sessions;
create policy guided_founder_write on guided_sessions for update using (is_founder()) with check (is_founder());

-- ---------- 8. Plans (3 / 6 / 9 months) ----------
create table if not exists plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  months int not null check (months in (3,6,9)),
  start_date date not null default current_date,
  end_date date not null,
  targets jsonb not null default '{}'::jsonb,   -- {sleep_hours, activity_minutes, stress_level}
  status text not null default 'active' check (status in ('active','completed','cancelled')),
  created_at timestamptz default now()
);
create index if not exists plans_user_idx on plans(user_id, created_at desc);
alter table plans enable row level security;
drop policy if exists plans_own on plans;
create policy plans_own on plans for all using (user_id = auth.uid() or is_founder())
  with check (user_id = auth.uid() or is_founder());

create table if not exists plan_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references plans(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('lab_retest','cardiology_visit','review','custom')),
  title text not null,
  due_date date not null,
  status text not null default 'pending' check (status in ('pending','done','skipped')),
  created_at timestamptz default now()
);
create index if not exists plan_items_user_idx on plan_items(user_id, due_date);
alter table plan_items enable row level security;
drop policy if exists plan_items_own on plan_items;
create policy plan_items_own on plan_items for all using (user_id = auth.uid() or is_founder())
  with check (user_id = auth.uid() or is_founder());

-- ---------- 9. Reminder functions: compare in Qatar time, not UTC ----------
create or replace function due_for_morning_checkin()
returns table (user_id uuid, full_name text, email text)
language sql as $$
  select p.id, p.full_name, u.email
  from profiles p
  join auth.users u on u.id = p.id
  where p.role = 'individual'
    and to_char(now() at time zone 'Asia/Qatar', 'HH24:MI') >= '08:00'
    and to_char(now() at time zone 'Asia/Qatar', 'HH24:MI') <  '08:15'
    and not exists (
      select 1 from checkins c
      where c.user_id = p.id
        and (c.created_at at time zone 'Asia/Qatar')::date = (now() at time zone 'Asia/Qatar')::date
    );
$$;

create or replace function due_for_activity_reminder()
returns table (user_id uuid, full_name text, email text, target_minutes numeric)
language sql as $$
  select p.id, p.full_name, u.email, g.target_value
  from profiles p
  join auth.users u on u.id = p.id
  join health_profiles h on h.user_id = p.id
  left join lateral (
    select target_value from goals where goals.user_id = p.id and metric = 'activity_minutes'
    order by created_at desc limit 1
  ) g on true
  where p.role = 'individual'
    and floor((extract(hour from h.reminder_activity_time)*60 + extract(minute from h.reminder_activity_time)) / 15)
      = floor((extract(hour from (now() at time zone 'Asia/Qatar'))*60 + extract(minute from (now() at time zone 'Asia/Qatar'))) / 15)
    and not exists (
      select 1 from checkins c
      where c.user_id = p.id
        and (c.created_at at time zone 'Asia/Qatar')::date = (now() at time zone 'Asia/Qatar')::date
        and c.activity_minutes > 0
    );
$$;

create or replace function due_for_sleep_reminder()
returns table (user_id uuid, full_name text, email text)
language sql as $$
  select p.id, p.full_name, u.email
  from profiles p
  join auth.users u on u.id = p.id
  join health_profiles h on h.user_id = p.id
  where p.role = 'individual'
    and floor((extract(hour from h.reminder_sleep_time)*60 + extract(minute from h.reminder_sleep_time)) / 15)
      = floor((extract(hour from (now() at time zone 'Asia/Qatar'))*60 + extract(minute from (now() at time zone 'Asia/Qatar'))) / 15);
$$;

-- 14 days without a check-in (one alert per user per 14 days)
create or replace function due_for_no_checkin_alert()
returns table (user_id uuid, last_checkin timestamptz)
language sql as $$
  select p.id, (select max(c.created_at) from checkins c where c.user_id = p.id)
  from profiles p
  where p.role = 'individual'
    and coalesce((select max(c.created_at) from checkins c where c.user_id = p.id), p.created_at)
        < now() - interval '14 days'
    and not exists (
      select 1 from alerts a
      where a.user_id = p.id and a.kind = 'no_checkin_14d' and a.created_at > now() - interval '14 days'
    );
$$;

revoke all on function due_for_morning_checkin() from public, authenticated, anon;
revoke all on function due_for_activity_reminder() from public, authenticated, anon;
revoke all on function due_for_sleep_reminder() from public, authenticated, anon;
revoke all on function due_for_no_checkin_alert() from public, authenticated, anon;

-- ---------- 10. Corporate aggregate: never show groups smaller than 5 people ----------
create or replace function get_org_aggregate(requested_org uuid)
returns table (
  org_id uuid, active_users bigint, avg_sleep_hours numeric,
  avg_activity_minutes numeric, avg_stress_level numeric, last_checkin_at timestamptz
)
security definer
set search_path = public
as $$
begin
  if not (
    is_founder() or exists (
      select 1 from profiles where id = auth.uid() and role = 'corporate' and org_id = requested_org
    )
  ) then
    raise exception 'Not authorized to view this organisation''s aggregate data';
  end if;

  return query
  select p.org_id, count(distinct c.user_id),
    round(avg(c.sleep_hours)::numeric,1), round(avg(c.activity_minutes)::numeric,0),
    round(avg(c.stress_level)::numeric,1), max(c.created_at)
  from checkins c join profiles p on p.id = c.user_id
  where p.org_id = requested_org and c.created_at > now() - interval '30 days'
  group by p.org_id
  having count(distinct c.user_id) >= 5;
end;
$$ language plpgsql;
grant execute on function get_org_aggregate(uuid) to authenticated;

-- ============================================================
-- Scheduling the alert loop (run AFTER deploying process-alerts).
-- Replace YOUR_PROJECT_REF, YOUR_ANON_KEY and YOUR_CRON_SECRET, uncomment, run once.
-- ============================================================
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
-- select cron.schedule('qalb-process-alerts', '* * * * *', $$
--   select net.http_post(
--     url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/process-alerts',
--     headers := jsonb_build_object('Authorization', 'Bearer YOUR_ANON_KEY', 'x-cron-secret', 'YOUR_CRON_SECRET', 'Content-Type', 'application/json')
--   );
-- $$);
