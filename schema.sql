-- ============================================================
-- Qalb Health — Supabase Schema v2
-- Run once in Supabase's SQL Editor.
-- ============================================================

-- ---------- Organisations ----------
create table orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  org_type text not null default 'employer' check (org_type in ('employer','insurer')),
  join_code text not null unique,
  created_at timestamptz default now()
);

-- ---------- Profiles ----------
-- No approval gating (point 3, final decision): a valid join_code IS the
-- gate. Treat the code with the same care as a shared password.
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null check (role in ('founder','individual','corporate','lab')),
  org_id uuid references orgs(id),
  subscription_tier text not null default 'free',  -- point: future paywall, cheap to add now
  patient_code text unique,   -- shown to the individual; they give this to a lab, never their name/email
  created_at timestamptz default now()
);

-- ---------- Health baseline (onboarding) ----------
create table health_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  age int,
  sex int check (sex in (0,1)),            -- 0 = male, 1 = female (matches PREVENT convention)
  smoker boolean default false,
  diabetes boolean default false,
  family_history boolean default false,     -- parent/sibling only, per clinical convention
  bp_treatment boolean default false,
  statin_use boolean default false,
  height_cm numeric,
  weight_kg numeric,
  bmi numeric,                              -- computed from height/weight; may be overwritten by a lab (point: BMI from lab)
  systolic_bp numeric,
  contact_number text,       -- include country code, e.g. +974...
  whatsapp_number text,      -- may differ from contact_number; the future WhatsApp reminder channel
  country_of_origin text,
  country_of_residence text,
  reminder_activity_time time default '17:00',  -- personalised, editable by the user
  reminder_sleep_time time default '22:00',     -- personalised, editable by the user
  updated_at timestamptz default now()
);

-- ---------- Web Push subscriptions (one browser/device per row) ----------
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz default now()
);

-- ---------- Lab results (structured fields, point: TC/HDL/Creatinine/HbA1c) ----------
create table lab_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  submitted_by uuid references profiles(id),  -- which lab account entered this
  total_cholesterol numeric,   -- mg/dL
  hdl numeric,                 -- mg/dL
  creatinine numeric,          -- mg/dL (eGFR is calculated from this, not stored redundantly)
  hba1c numeric,                -- optional, %
  bmi_measured numeric,         -- optional, overwrites onboarding self-report when present
  attachment_url text,          -- optional PDF, reference only — never parsed by the system
  created_at timestamptz default now()
);

-- ---------- Individual document uploads (point: client uploads their own docs) ----------
create table documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  file_url text not null,
  label text,                   -- e.g. "Lab report - March 2026", user-entered
  needs_entry boolean default false,   -- flagged by the individual: "please key this in for me"
  entered boolean default false,       -- toggled once processed, for easy sorting
  assigned_lab_id uuid references profiles(id),  -- founder delegates entry to a specific lab-role staff account
  created_at timestamptz default now()
);

-- ---------- Check-ins ----------
create table checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  sleep_hours numeric,
  activity_minutes int,
  stress_level int check (stress_level between 1 and 5),
  data_source text default 'self',
  created_at timestamptz default now()
);

-- ---------- Goals (point: predictive layer + goal setting) ----------
create table goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  metric text not null check (metric in ('sleep_hours','activity_minutes','stress_level')),
  target_value numeric not null,
  set_by text not null default 'self' check (set_by in ('self','qalb_suggested')),
  created_at timestamptz default now()
);

-- ---------- Cardiology follow-up checklist (point: no clinician dashboard, patient self-report only) ----------
create table cardio_checklist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references profiles(id) on delete cascade,
  met_doctor boolean default false,
  medication_started boolean default false,
  followup_scheduled boolean default false,
  tests_completed text,          -- free text, user names which tests
  updated_at timestamptz default now()
);

-- ---------- Nudges ----------
create table nudges (
  id uuid primary key default gen_random_uuid(),
  target_org uuid references orgs(id),
  target_user uuid references profiles(id),
  message text not null,
  source text not null default 'human' check (source in ('human','rule_based','llm')), -- point 6: room for future LLM
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);

-- ---------- Partner referrals (gyms, cardiologists) ----------
create table partners (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  partner_type text not null check (partner_type in ('gym','cardiologist','other')),
  description text,
  contact_info text,
  is_featured boolean default false,   -- point 13: room for sponsored placement later, unused for now
  created_at timestamptz default now()
);

-- ---------- Audit log (point 19) ----------
create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references profiles(id),
  action text not null,           -- e.g. 'lab_result_uploaded', 'nudge_sent', 'signup'
  target_user uuid references profiles(id),
  detail jsonb,
  created_at timestamptz default now()
);

-- ---------- Support messages (individual -> founder, AI-response ready for later) ----------
create table messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  message text not null,
  ai_response text,               -- populated later by an Edge Function; null for now
  human_response text,
  status text not null default 'open' check (status in ('open','answered')),
  responded_by uuid references profiles(id),
  created_at timestamptz default now(),
  responded_at timestamptz
);

-- ---------- WHO-5 wellbeing check-ins (separate from cardiac scoring, never blended in) ----------
create table wellbeing_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  q1_cheerful int check (q1_cheerful between 0 and 5),
  q2_calm int check (q2_calm between 0 and 5),
  q3_active int check (q3_active between 0 and 5),
  q4_rested int check (q4_rested between 0 and 5),
  q5_interested int check (q5_interested between 0 and 5),
  score_pct numeric,
  created_at timestamptz default now()
);

-- ---------- Simple key/value settings (currently just the auto-assign default) ----------
create table app_settings (
  key text primary key,
  value text
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id),
  amount numeric,
  currency text,          -- no longer defaulted to QAR — set explicitly per transaction as geographies expand
  status text default 'pending',
  provider_ref text,
  created_at timestamptz default now()
);

-- ============================================================
-- Row Level Security
-- ============================================================
alter table orgs enable row level security;
alter table profiles enable row level security;
alter table health_profiles enable row level security;
alter table lab_results enable row level security;
alter table documents enable row level security;
alter table checkins enable row level security;
alter table goals enable row level security;
alter table cardio_checklist enable row level security;
alter table nudges enable row level security;
alter table partners enable row level security;
alter table audit_log enable row level security;
alter table payments enable row level security;
alter table messages enable row level security;
alter table wellbeing_checkins enable row level security;
alter table push_subscriptions enable row level security;
alter table app_settings enable row level security;

create or replace function is_founder() returns boolean as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'founder');
$$ language sql security definer;

create or replace function my_org() returns uuid as $$
  select org_id from profiles where id = auth.uid();
$$ language sql security definer;

create or replace function is_lab() returns boolean as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'lab');
$$ language sql security definer;

-- profiles
create policy "profiles_select" on profiles for select using (id = auth.uid() or is_founder());
create policy "profiles_update_self" on profiles for update using (id = auth.uid());
create policy "profiles_insert_self" on profiles for insert with check (id = auth.uid());

-- Auto-generate a patient_code for individuals (labs use this to attach
-- results — never a name or email, for privacy and to avoid ambiguity).
create or replace function generate_patient_code() returns text as $$
declare
  chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  result text := '';
  i int;
begin
  for i in 1..8 loop
    result := result || substr(chars, floor(random()*length(chars)+1)::int, 1);
  end loop;
  return result;
end;
$$ language plpgsql;

create or replace function assign_patient_code() returns trigger as $$
begin
  if new.role = 'individual' and new.patient_code is null then
    new.patient_code := generate_patient_code();
  end if;
  return new;
end;
$$ language plpgsql;

create trigger trg_assign_patient_code before insert on profiles
  for each row execute function assign_patient_code();

-- A lab account can look up a patient by their code ONLY — never browse
-- names/emails. This function is the only way a lab resolves a code to
-- a user_id, and it returns nothing else.
create or replace function lookup_patient_by_code(code text) returns uuid as $$
  select id from profiles where patient_code = upper(code) and role = 'individual';
$$ language sql security definer;

grant execute on function lookup_patient_by_code(text) to authenticated;

-- orgs: anyone can look up an org by join_code to sign up; founder manages
create policy "orgs_select" on orgs for select using (true);
create policy "orgs_insert_founder" on orgs for insert with check (is_founder());

create or replace function assign_join_code() returns trigger as $$
begin
  if new.join_code is null then
    new.join_code := generate_join_code();
  end if;
  return new;
end;
$$ language plpgsql;

create trigger trg_assign_join_code before insert on orgs
  for each row execute function assign_join_code();

-- health_profiles: own data, or founder
create policy "health_select" on health_profiles for select using (user_id = auth.uid() or is_founder());
create policy "health_upsert" on health_profiles for insert with check (user_id = auth.uid());
create policy "health_update" on health_profiles for update using (user_id = auth.uid());

-- lab_results: the patient can see their own; founder sees all; a lab account
-- can INSERT (for anyone, since they only have a patient code, not a lookup
-- of who that maps to) but can never SELECT — enforced here, not just in the UI.
create policy "lab_results_select" on lab_results for select using (user_id = auth.uid() or is_founder());
create policy "lab_results_insert" on lab_results for insert with check (is_lab() or is_founder());

-- documents: own data, or founder, or a lab that's been specifically assigned this document
create policy "documents_select" on documents for select using (
  user_id = auth.uid() or is_founder() or assigned_lab_id = auth.uid()
);
create policy "documents_insert" on documents for insert with check (user_id = auth.uid());
create policy "documents_update_founder" on documents for update using (is_founder());
create policy "documents_update_assigned_lab" on documents for update using (assigned_lab_id = auth.uid());

-- checkins: own data, or founder. Corporate NEVER reads this table directly —
-- they only call get_org_aggregate(), defined below.
create policy "checkins_select" on checkins for select using (user_id = auth.uid() or is_founder());
create policy "checkins_insert" on checkins for insert with check (user_id = auth.uid());

-- goals: own data, or founder
create policy "goals_all" on goals for all using (user_id = auth.uid() or is_founder());

-- cardio_checklist: own data, or founder. No clinician role exists in this table at all.
create policy "cardio_checklist_all" on cardio_checklist for all using (user_id = auth.uid() or is_founder());

-- nudges: see nudges sent to you, your org, or if founder
create policy "nudges_select" on nudges for select using (
  target_user = auth.uid() or target_org = my_org() or is_founder()
);
create policy "nudges_insert" on nudges for insert with check (
  is_founder() or (target_org = my_org() and exists (
    select 1 from profiles where id = auth.uid() and role = 'corporate'
  ))
);

-- partners: readable by everyone signed in; only founder manages
create policy "partners_select" on partners for select using (auth.uid() is not null);
create policy "partners_manage" on partners for all using (is_founder());

-- audit_log: founder only
create policy "audit_select" on audit_log for select using (is_founder());
create policy "audit_insert" on audit_log for insert with check (auth.uid() is not null);

-- payments: own data, or founder (table exists now, not wired to a real gateway yet)
create policy "payments_select" on payments for select using (user_id = auth.uid() or is_founder());

-- messages: user sees/creates own; founder sees and responds to all
create policy "messages_select" on messages for select using (user_id = auth.uid() or is_founder());
create policy "messages_insert" on messages for insert with check (user_id = auth.uid());
create policy "messages_update_founder" on messages for update using (is_founder());

-- wellbeing_checkins: own data, or founder
create policy "wellbeing_select" on wellbeing_checkins for select using (user_id = auth.uid() or is_founder());
create policy "wellbeing_insert" on wellbeing_checkins for insert with check (user_id = auth.uid());

-- push_subscriptions: user manages their own; the Edge Function reads via service role (bypasses RLS)
create policy "push_select" on push_subscriptions for select using (user_id = auth.uid());
create policy "push_insert" on push_subscriptions for insert with check (user_id = auth.uid());
create policy "push_delete" on push_subscriptions for delete using (user_id = auth.uid());

-- app_settings: founder only, both to read and change
create policy "settings_select" on app_settings for select using (is_founder());
create policy "settings_upsert" on app_settings for insert with check (is_founder());
create policy "settings_update" on app_settings for update using (is_founder());

-- Auto-assign: if a default lab is configured, new flagged uploads skip the
-- founder's queue entirely and go straight to that lab's assigned list.
create or replace function auto_assign_document() returns trigger as $$
declare
  default_lab uuid;
begin
  if new.needs_entry = true then
    select value::uuid into default_lab from app_settings where key = 'default_assign_lab_id';
    if default_lab is not null then
      new.assigned_lab_id := default_lab;
    end if;
  end if;
  return new;
end;
$$ language plpgsql;

create trigger trg_auto_assign_document before insert on documents
  for each row execute function auto_assign_document();

-- ============================================================
-- Reminder lookups for the scheduled Edge Function. These run
-- under the service role (from the Edge Function), which bypasses
-- RLS entirely by design \u2014 that key never reaches the browser.
-- ============================================================
create or replace function due_for_morning_checkin()
returns table (user_id uuid, full_name text, email text)
language sql as $$
  select p.id, p.full_name, u.email
  from profiles p
  join auth.users u on u.id = p.id
  where p.role = 'individual'
    -- only within the 8:00-8:14 window, once per day (cron runs every 15 min)
    and to_char(now(), 'HH24:MI') >= '08:00' and to_char(now(), 'HH24:MI') < '08:15'
    and not exists (
      select 1 from checkins c where c.user_id = p.id and c.created_at::date = current_date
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
    -- bucket both times into the same 15-minute window, rather than requiring an exact-minute match
    and floor((extract(hour from h.reminder_activity_time)*60 + extract(minute from h.reminder_activity_time)) / 15)
      = floor((extract(hour from now())*60 + extract(minute from now())) / 15)
    and not exists (
      select 1 from checkins c where c.user_id = p.id and c.created_at::date = current_date and c.activity_minutes > 0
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
      = floor((extract(hour from now())*60 + extract(minute from now())) / 15);
$$;

-- IMPORTANT: these three functions return data across ALL users and
-- must only ever be callable by the service role (from the Edge
-- Function), never by a regular signed-in user. Revoke default
-- PUBLIC/authenticated access explicitly.
revoke all on function due_for_morning_checkin() from public, authenticated, anon;
revoke all on function due_for_activity_reminder() from public, authenticated, anon;
revoke all on function due_for_sleep_reminder() from public, authenticated, anon;

-- ============================================================
-- Scheduling — run the reminder Edge Function every 15 minutes.
-- Run this section ONLY after `send-scheduled-reminders` has been
-- deployed (see README) and you have its project URL + anon key.
-- Replace the two placeholder values below before running.
-- ============================================================
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
--
-- select cron.schedule(
--   'qalb-reminders-every-15-min',
--   '*/15 * * * *',
--   $$
--   select net.http_post(
--     url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-scheduled-reminders',
--     headers := jsonb_build_object('Authorization', 'Bearer YOUR_ANON_KEY', 'Content-Type', 'application/json')
--   );
--   $$
-- );

-- ============================================================
-- Segmented broadcast support — lets the founder target a nudge
-- by real signal (smokers, low sleep this week, high stress this
-- week, diabetics) rather than only "everyone in an org."
-- ============================================================
create or replace function get_segment_users(segment text)
returns table (user_id uuid)
security definer
set search_path = public
as $$
begin
  if not is_founder() then
    raise exception 'Not authorized';
  end if;

  if segment = 'smokers' then
    return query select h.user_id from health_profiles h where h.smoker = true;
  elsif segment = 'diabetics' then
    return query select h.user_id from health_profiles h where h.diabetes = true;
  elsif segment = 'low_sleep' then
    return query
      select c.user_id
      from checkins c
      where c.created_at > now() - interval '7 days'
      group by c.user_id
      having avg(c.sleep_hours) < 6;
  elsif segment = 'high_stress' then
    return query
      select c.user_id
      from checkins c
      where c.created_at > now() - interval '7 days'
      group by c.user_id
      having avg(c.stress_level) >= 4;
  end if;
end;
$$ language plpgsql;

grant execute on function get_segment_users(text) to authenticated;

-- ============================================================
-- Anonymised aggregate access for Corporate/HR — SECURITY DEFINER
-- function, not a plain view (a plain view would run into the SAME
-- row-level security protecting individual check-ins, and could
-- silently return nothing to a legitimate corporate caller).
-- ============================================================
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
  group by p.org_id;
end;
$$ language plpgsql;

grant execute on function get_org_aggregate(uuid) to authenticated;

-- ============================================================
-- Helper: generate a short, unique, unambiguous join code
-- (excludes look-alike characters 0/O, 1/I/L)
-- ============================================================
create or replace function generate_join_code() returns text as $$
declare
  chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  result text := '';
  i int;
begin
  for i in 1..7 loop
    result := result || substr(chars, floor(random()*length(chars)+1)::int, 1);
  end loop;
  return result;
end;
$$ language plpgsql;
