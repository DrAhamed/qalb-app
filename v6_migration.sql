-- ============================================================
-- Qalb Health — v6 migration
-- Run AFTER batch3_migration.sql / batch3b / batch3c (v5 is live).
-- Safe to re-run. Paste the whole file into Supabase SQL Editor and Run.
-- ============================================================

-- ---------- 1. Health profile: new onboarding fields ----------
alter table health_profiles add column if not exists birth_year int;
alter table health_profiles add column if not exists smoking_status text;       -- never | former_5plus | former_1_5 | former_lt1 | current | vaping
alter table health_profiles add column if not exists activity_days int;         -- days a week breathing harder
alter table health_profiles add column if not exists activity_minutes_each int; -- minutes each time
alter table health_profiles add column if not exists sleep_usual numeric;       -- usual hours
alter table health_profiles add column if not exists conditions text[] default '{}';
alter table health_profiles add column if not exists conditions_other text;
alter table health_profiles add column if not exists prior_event boolean default false;  -- earlier heart attack / stroke / stent
alter table health_profiles add column if not exists family_conditions text[] default '{}';
alter table health_profiles add column if not exists family_who text[] default '{}';
alter table health_profiles add column if not exists family_other text;
alter table health_profiles add column if not exists medicines text;
alter table health_profiles add column if not exists wake_time time default '06:30';
alter table health_profiles add column if not exists bed_time time default '22:30';
alter table health_profiles add column if not exists reminders_on boolean not null default true;
alter table health_profiles add column if not exists checkin_time time default '20:30';  -- anchored to the user's own routine
alter table health_profiles add column if not exists onboarded_at timestamptz;
alter table health_profiles add column if not exists tour_done boolean not null default false;
alter table health_profiles add column if not exists welcome_back_sent_on date;

-- ---------- 2. Daily log: one row per user per day, backdating allowed ----------
alter table checkins add column if not exists log_date date;
alter table checkins add column if not exists sleep_quality int check (sleep_quality between 1 and 5);
alter table checkins add column if not exists lights_out_ok boolean;
alter table checkins add column if not exists activity_log jsonb default '[]'::jsonb;  -- [{effort:'easy|hard|very_hard', minutes, type}]
alter table checkins add column if not exists easy_minutes int default 0;
alter table checkins alter column stress_level drop not null;
update checkins set log_date = (created_at at time zone 'Asia/Qatar')::date where log_date is null;
create index if not exists checkins_user_date_idx on checkins(user_id, log_date desc);

-- ---------- 3. Weekly plan (replaces the 3/6/9-month picker in the UI) ----------
create table if not exists weekly_plans (
  user_id uuid primary key references profiles(id) on delete cascade,
  source text not null default 'qalb' check (source in ('qalb','self')),
  days_per_week int not null default 4 check (days_per_week between 1 and 7),
  minutes_each int not null default 30 check (minutes_each between 5 and 120),
  best_time text not null default 'evening' check (best_time in ('morning','afternoon','evening')),
  sleep_target numeric not null default 7.5,
  bed_time time,
  wake_time time,
  focus text,                       -- one habit focus at a time (4 weeks)
  focus_started date,
  lighter_week_start date,          -- while within 7 days of this date targets are halved
  started_on date not null default current_date,
  updated_at timestamptz default now()
);
alter table weekly_plans enable row level security;
drop policy if exists weekly_plans_own on weekly_plans;
create policy weekly_plans_own on weekly_plans for all
  using (user_id = auth.uid() or is_founder()) with check (user_id = auth.uid() or is_founder());

-- ---------- 4. Reports: type and report ID on uploads ----------
alter table documents add column if not exists needs_entry boolean default false;
alter table documents add column if not exists entered boolean default false;
alter table documents add column if not exists assigned_lab_id uuid references profiles(id);
alter table documents add column if not exists report_type text;   -- lipid | hba1c | creatinine | other
alter table documents add column if not exists report_id text;     -- the ID printed on the report
alter table documents add column if not exists report_date date;
alter table lab_results add column if not exists ldl numeric;
alter table lab_results add column if not exists triglycerides numeric;
alter table lab_results add column if not exists report_date date;

-- ---------- 5. Score history (one snapshot per day) ----------
create table if not exists score_snapshots (
  user_id uuid not null references profiles(id) on delete cascade,
  snap_date date not null,
  hhs int,                 -- Heart Health Score 0-100
  habits int,
  numbers int,
  parts jsonb,             -- {diet:..,activity:..,nicotine:..,sleep:..,bmi:..,lipids:..,glucose:..,bp:..}
  parts_count int,
  risk_pct numeric,
  risk_band text,
  method_version text not null default 'hhs-1.0',
  primary key (user_id, snap_date)
);
alter table score_snapshots enable row level security;
drop policy if exists snapshots_own on score_snapshots;
create policy snapshots_own on score_snapshots for all
  using (user_id = auth.uid() or is_founder()) with check (user_id = auth.uid());

-- ---------- 6. Weekly food check ----------
create table if not exists food_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  week_start date not null,
  answers jsonb not null,    -- {veg, fruit, fish, sweet, salt, processed} each 0-4
  score int not null,        -- 0-100
  created_at timestamptz default now(),
  unique (user_id, week_start)
);
alter table food_checks enable row level security;
drop policy if exists food_checks_own on food_checks;
create policy food_checks_own on food_checks for all
  using (user_id = auth.uid() or is_founder()) with check (user_id = auth.uid());

-- ---------- 7. Learn cards (short videos, managed by the founder) ----------
create table if not exists learn_cards (
  id uuid primary key default gen_random_uuid(),
  topic text not null,              -- cholesterol | blood_pressure | activity | sleep | food | smoking | weight | sugar | stress
  title text not null,
  youtube_id text not null,
  source text not null,             -- channel / organisation credit shown under the video
  start_s int not null default 0,
  end_s int,
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz default now()
);
alter table learn_cards enable row level security;
drop policy if exists learn_read on learn_cards;
create policy learn_read on learn_cards for select using (active or is_founder());
drop policy if exists learn_founder on learn_cards;
create policy learn_founder on learn_cards for all using (is_founder()) with check (is_founder());

-- ---------- 8. Reminder log (cap: about one message a day) ----------
create table if not exists reminder_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null,
  sent_on date not null default (now() at time zone 'Asia/Qatar')::date,
  created_at timestamptz default now()
);
create index if not exists reminder_events_idx on reminder_events(user_id, sent_on);
alter table reminder_events enable row level security;   -- service role only

-- ---------- 9. Targeted nudge rules (founder) ----------
create table if not exists nudge_rules (
  key text primary key,
  label text not null,
  message text not null,
  enabled boolean not null default false
);
alter table nudge_rules enable row level security;
drop policy if exists nudge_rules_founder on nudge_rules;
create policy nudge_rules_founder on nudge_rules for all using (is_founder()) with check (is_founder());
insert into nudge_rules (key, label, message, enabled) values
 ('no_log_3d', 'No log for 3 days', 'We have missed you. One minute today is enough. Even a quick "I walked" counts.', true),
 ('activity_low', 'Activity under half of plan', 'A 10-minute walk after dinner closes most of the gap this week.', false),
 ('sleep_short', 'Under 6 hours of sleep, 5 nights', 'Your sleep has been short lately. Try lights out 30 minutes earlier tonight.', false),
 ('score_up', 'Heart Health Score improved', 'Good news: your Heart Health Score went up. Open Qalb to see what helped.', true)
on conflict (key) do nothing;

-- ---------- 10. Chat: user sees today only; database keeps 30 days ----------
-- Delete old chat nightly (run once, after pg_cron is enabled; see DEPLOY_V6.md)
-- select cron.schedule('qalb-chat-cleanup', '15 21 * * *', $$ delete from messages where created_at < now() - interval '30 days'; $$);

-- ---------- 11. Founder metrics ----------
create or replace function founder_metrics() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  res jsonb;
  total int; activated int; elig_act int; eligible7 int; ret7 int; eligible30 int; ret30 int; eligible90 int; ret90 int; wau int; lapsed int; returned int;
begin
  if not is_founder() then raise exception 'not allowed'; end if;
  select count(*) into total from profiles where role = 'individual';

  select count(*) filter (where n >= 3), count(*) into activated, elig_act from (
    select p.id, (select count(distinct c.log_date) from checkins c where c.user_id = p.id and c.log_date <= (p.created_at at time zone 'Asia/Qatar')::date + 7) n
    from profiles p where p.role = 'individual' and p.created_at < now() - interval '7 days') t;

  select count(*) filter (where r), count(*) into ret7, eligible7 from (
    select exists (select 1 from checkins c where c.user_id = p.id and c.log_date between (p.created_at at time zone 'Asia/Qatar')::date + 7 and (p.created_at at time zone 'Asia/Qatar')::date + 13) r
    from profiles p where p.role = 'individual' and p.created_at < now() - interval '14 days') t;
  select count(*) filter (where r), count(*) into ret30, eligible30 from (
    select exists (select 1 from checkins c where c.user_id = p.id and c.log_date between (p.created_at at time zone 'Asia/Qatar')::date + 30 and (p.created_at at time zone 'Asia/Qatar')::date + 36) r
    from profiles p where p.role = 'individual' and p.created_at < now() - interval '37 days') t;
  select count(*) filter (where r), count(*) into ret90, eligible90 from (
    select exists (select 1 from checkins c where c.user_id = p.id and c.log_date between (p.created_at at time zone 'Asia/Qatar')::date + 90 and (p.created_at at time zone 'Asia/Qatar')::date + 96) r
    from profiles p where p.role = 'individual' and p.created_at < now() - interval '97 days') t;

  select count(distinct user_id) into wau from checkins where log_date >= (now() at time zone 'Asia/Qatar')::date - 6;

  -- return after a lapse: logged in last 7 days, with a gap of 7+ days before that
  select count(*) into returned from (
    select user_id from checkins group by user_id
    having max(log_date) >= (now() at time zone 'Asia/Qatar')::date - 6
       and exists (select 1 from checkins c2 where c2.user_id = checkins.user_id)
       and (select count(*) from checkins c3 where c3.user_id = checkins.user_id and c3.log_date < (now() at time zone 'Asia/Qatar')::date - 13) > 0
       and (select count(*) from checkins c4 where c4.user_id = checkins.user_id and c4.log_date between (now() at time zone 'Asia/Qatar')::date - 13 and (now() at time zone 'Asia/Qatar')::date - 7) = 0
  ) t;
  select count(*) into lapsed from (
    select user_id from checkins group by user_id having max(log_date) < (now() at time zone 'Asia/Qatar')::date - 13) t;

  res := jsonb_build_object(
    'individuals', total,
    'activation', jsonb_build_object('activated', activated, 'eligible', elig_act),
    'd7', jsonb_build_object('kept', ret7, 'eligible', (select count(*) from profiles where role='individual' and created_at < now() - interval '14 days')),
    'd30', jsonb_build_object('kept', ret30, 'eligible', eligible30),
    'd90', jsonb_build_object('kept', ret90, 'eligible', eligible90),
    'weekly_active', wau,
    'returned_after_lapse', returned,
    'lapsed_now', lapsed,
    'avg_hhs_change', (select round(avg(l.hhs - f.hhs)::numeric, 1) from
        (select distinct on (user_id) user_id, hhs from score_snapshots where hhs is not null order by user_id, snap_date asc) f
        join (select distinct on (user_id) user_id, hhs from score_snapshots where hhs is not null order by user_id, snap_date desc) l using (user_id))
  );
  return res;
end $$;
grant execute on function founder_metrics() to authenticated;

-- ---------- 12. Targeted nudge segments (adds to get_segment_users) ----------
create or replace function users_by_rule(rule_key text) returns table (user_id uuid)
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Qatar')::date;
begin
  if not is_founder() then raise exception 'not allowed'; end if;
  if rule_key = 'no_log_3d' then
    return query select p.id from profiles p where p.role='individual'
      and coalesce((select max(c.log_date) from checkins c where c.user_id=p.id), (p.created_at at time zone 'Asia/Qatar')::date) <= today - 3;
  elsif rule_key = 'activity_low' then
    return query select w.user_id from weekly_plans w
      where coalesce((select sum(coalesce(c.activity_minutes,0)) from checkins c where c.user_id=w.user_id and c.log_date > today - 7),0)
            < 0.5 * w.days_per_week * w.minutes_each;
  elsif rule_key = 'sleep_short' then
    return query select c.user_id from checkins c where c.log_date > today - 7 and c.sleep_hours < 6
      group by c.user_id having count(*) >= 5;
  elsif rule_key = 'score_up' then
    return query select s.user_id from score_snapshots s
      where s.snap_date = today and s.hhs is not null
        and s.hhs >= 3 + coalesce((select s2.hhs from score_snapshots s2 where s2.user_id=s.user_id and s2.snap_date <= today - 7 order by s2.snap_date desc limit 1), 999);
  end if;
end $$;
grant execute on function users_by_rule(text) to authenticated;

-- ---------- 13. Daily log can be edited by its owner (backdating / corrections) ----------
drop policy if exists checkins_update_own on checkins;
create policy checkins_update_own on checkins for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists documents_delete_own on documents;
create policy documents_delete_own on documents for delete using (user_id = auth.uid() and entered = false);

alter table messages add column if not exists requires_human_review boolean default false;

-- ---------- 14. Reminder engine helper: emails for a list of users (service role only) ----------
create or replace function emails_for_users(ids uuid[]) returns table (id uuid, email text)
language sql security definer set search_path = public, auth as $$
  select u.id, u.email::text from auth.users u where u.id = any(ids);
$$;
revoke all on function emails_for_users(uuid[]) from public, authenticated, anon;
grant execute on function emails_for_users(uuid[]) to service_role;

-- ---------- 15. Reminder cron: every 15 minutes (already scheduled in v5; no change needed) ----------
