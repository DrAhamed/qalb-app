-- ============================================================
-- Qalb Health v6.2: founder activity feed + alerts
-- Run once in the Supabase SQL editor. Safe to re-run.
-- Adds: founder_events table, triggers (sign-up, first log, logging streaks,
-- lab report upload), founder_funnel() for the dashboard.
-- ============================================================

create table if not exists founder_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('signup','first_log','streak','lab_upload')),
  user_id uuid references profiles(id) on delete cascade,
  detail text,
  milestone int,
  pushed boolean not null default false,
  seen boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists founder_events_once
  on founder_events (user_id, kind, coalesce(milestone, 0)) where kind in ('signup','first_log','streak');
create index if not exists founder_events_unpushed on founder_events (pushed, created_at);

alter table founder_events enable row level security;
drop policy if exists "fe_select" on founder_events;
drop policy if exists "fe_update" on founder_events;
create policy "fe_select" on founder_events for select using (is_founder());
create policy "fe_update" on founder_events for update using (is_founder());

-- ---------- Sign-up ----------
create or replace function fe_on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.role = 'individual' then
      insert into founder_events (kind, user_id, detail)
      values ('signup', new.id, new.full_name) on conflict do nothing;
    end if;
  exception when others then null;  -- an alert problem must never block a sign-up
  end;
  return new;
end $$;
drop trigger if exists trg_fe_signup on profiles;
create trigger trg_fe_signup after insert on profiles for each row execute function fe_on_signup();

-- ---------- Lab report / document upload ----------
create or replace function fe_on_document() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  begin
    select full_name into nm from profiles where id = new.user_id;
    insert into founder_events (kind, user_id, detail)
    values ('lab_upload', new.user_id,
            coalesce(nm, 'Someone') || ' uploaded "' || coalesce(nullif(new.label, ''), 'a report') || '"' ||
            case when new.needs_entry then ' (asked you to key it in)' else '' end);
  exception when others then null;  -- never block an upload
  end;
  return new;
end $$;
drop trigger if exists trg_fe_document on documents;
create trigger trg_fe_document after insert on documents for each row execute function fe_on_document();

-- ---------- First log and logging streaks (3, 7, 14, 30, 60, 90 days in a row) ----------
create or replace function fe_on_checkin() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text; n int; d date;
begin
  begin
  d := coalesce(new.log_date, (new.created_at at time zone 'Asia/Qatar')::date);
  select full_name into nm from profiles where id = new.user_id;

  if (select count(*) from checkins where user_id = new.user_id) = 1 then
    insert into founder_events (kind, user_id, detail)
    values ('first_log', new.user_id, coalesce(nm, 'Someone') || ' completed a first log') on conflict do nothing;
  end if;

  with days as (select distinct log_date from checkins where user_id = new.user_id and log_date is not null and log_date <= d),
       g as (select log_date, log_date - (row_number() over (order by log_date))::int as grp from days)
  select count(*) into n from g where grp = (select grp from g where log_date = d);

  if n in (3, 7, 14, 30, 60, 90) then
    insert into founder_events (kind, user_id, detail, milestone)
    values ('streak', new.user_id, coalesce(nm, 'Someone') || ' has logged ' || n || ' days in a row', n) on conflict do nothing;
  end if;
  exception when others then null;  -- never block a log
  end;
  return new;
end $$;
drop trigger if exists trg_fe_checkin on checkins;
create trigger trg_fe_checkin after insert on checkins for each row execute function fe_on_checkin();

-- ---------- Funnel for the dashboard ----------
create or replace function founder_funnel() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not is_founder() then raise exception 'not allowed'; end if;
  select jsonb_build_object(
    'signed_up', (select count(*) from profiles where role = 'individual'),
    'finished_setup', (select count(*) from health_profiles h join profiles p on p.id = h.user_id where p.role = 'individual' and h.onboarded_at is not null),
    'first_log', (select count(distinct c.user_id) from checkins c join profiles p on p.id = c.user_id where p.role = 'individual'),
    'three_log_days', (select count(*) from (select c.user_id from checkins c join profiles p on p.id = c.user_id where p.role = 'individual' and c.log_date is not null group by c.user_id having count(distinct c.log_date) >= 3) t),
    'uploaded_report', (select count(distinct d.user_id) from documents d join profiles p on p.id = d.user_id where p.role = 'individual'),
    'reports_waiting', (select count(*) from documents where needs_entry and not entered),
    'new_7d', (select count(*) from profiles where role = 'individual' and created_at > now() - interval '7 days'),
    'unseen_events', (select count(*) from founder_events where not seen)
  ) into r;
  return r;
end $$;
grant execute on function founder_funnel() to authenticated;

-- ---------- Push the unsent events to the founder's phone (every 5 minutes) ----------
-- Replace the three YOUR_ values, then run:
-- select cron.unschedule('qalb-founder-alerts');
-- select cron.schedule('qalb-founder-alerts', '*/5 * * * *', $$
--   select net.http_post(
--     url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/notify-founder',
--     headers := jsonb_build_object('Authorization','Bearer YOUR_ANON_KEY','x-cron-secret','YOUR_CRON_SECRET','Content-Type','application/json'));
-- $$);
