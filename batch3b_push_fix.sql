-- Qalb v5: allow the same phone to be registered under more than one account (testing / shared devices).
-- Run once in the Supabase SQL Editor.
alter table push_subscriptions drop constraint if exists push_subscriptions_endpoint_key;
alter table push_subscriptions drop constraint if exists push_subscriptions_user_endpoint_key;
alter table push_subscriptions add constraint push_subscriptions_user_endpoint_key unique (user_id, endpoint);

-- Let people save their own automatic (rule-based) nudges. Before this, the app's own
-- "short sleep / no activity" nudges were silently refused by the database.
drop policy if exists nudges_insert_self on nudges;
create policy nudges_insert_self on nudges for insert
  with check (target_user = auth.uid() and created_by = auth.uid() and source = 'rule_based');
