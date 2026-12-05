-- ============================================================
-- Qalb v5 — security fix for profiles. Run once in the SQL Editor. Safe to re-run.
-- Before this, any signed-in user could (via the API) create or edit their own
-- profile with role = 'founder' or 'lab' and so read other people's data.
-- ============================================================

-- 1. Self sign-up may only create 'individual' or 'corporate' profiles
drop policy if exists profiles_insert_self on profiles;
create policy profiles_insert_self on profiles for insert
  with check (id = auth.uid() and role in ('individual','corporate'));

-- 2. Nobody but the founder can change role, organisation, patient code or plan.
--    (Edits from the Supabase dashboard / SQL editor have no signed-in user and still work.)
create or replace function protect_profile_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_founder() then
    if new.role is distinct from old.role
       or new.org_id is distinct from old.org_id
       or new.patient_code is distinct from old.patient_code
       or new.subscription_tier is distinct from old.subscription_tier then
      raise exception 'You cannot change role, organisation, patient code or plan';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_profile_fields on profiles;
create trigger trg_protect_profile_fields before update on profiles
  for each row execute function protect_profile_fields();
