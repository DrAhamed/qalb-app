# Qalb v6 — update steps (about 45 minutes)

Your own `config.js` is NOT in this package. Keep yours; do not overwrite it.
v6 is a new look for individual users: five tabs (Today, Heart, Plan, Care, Me), a short set-up, two scores, smarter reminders. Founder, lab and corporate views keep working; the founder view gains three panels at the top (retention numbers, smart nudges, learn videos).

## 1. Database (Supabase → SQL Editor)
1. Open `v6_migration.sql`, paste everything, Run. Safe to re-run. It adds tables and columns only; it deletes nothing.
2. If it complains, copy the red message to me.

## 2. Edge Functions (terminal, in this folder, logged in with `supabase login`)
```
supabase functions deploy answer-message
supabase functions deploy send-scheduled-reminders
```
Nothing else changes. Secrets stay as they are.

## 3. Website files
Upload all files in this folder (except config.js) to the `qalb-app` Cloudflare Worker as before (`npx wrangler deploy` from this folder). New files: `v6.css`, `scores.js`, `app3.js`, `app4.js`, `app5.js`. If the old screen still shows, hard-refresh (Ctrl+F5) or reopen the installed app.

## 4. Chat clean-up (SQL Editor, once)
Ask Qalb chats are shown for today only and deleted after 30 days. Run:
```
select cron.schedule('qalb-chat-cleanup', '15 21 * * *', $$ delete from messages where created_at < now() - interval '30 days'; $$);
```

## 5. Test before anyone else sees it (15 minutes)
1. Sign in with a test user: the set-up wizard runs (about 5 minutes). Existing test users go through it once too.
2. Today: log sleep and a 30-minute activity. You should see "Logged. Day 1." (or the first-log message).
3. Heart: Heart Health Score appears with "x of 8 parts so far" and "Finding your starting point" for 14 days.
4. Plan: "Build my plan with Qalb", finish, switch reminders on. On iPhone add the app to the Home Screen first.
5. Care → Ask Qalb: answer the AI-helper question, ask "What is LDL?".
6. Enter a BP of 190/100 under Today → "Add a blood pressure reading": red-flag sheet appears and the alert email still arrives.
7. Founder view: open the top panels. Paste a YouTube link, add a title and a credit, check it plays on the user's Today tab.
8. Lab reports: user uploads a lipid report on Heart → "Add a report"; founder/lab sees it in the usual document queue and enters the values; the user's Heart Risk Score appears (age 30 to 79, after a blood pressure is entered).

## 6. Wording and numbers to verify before launch
- Heart Health Score cut-offs are in `scores.js` (top of file). They are the first version, written from the published eight-part approach. Check them against your corrected review pack before real users see scores. Any later change = new version name (hhs-1.1) with a written reason.
- Consent text is in `app3.js` (`CONSENT_DETAIL`). It says data is stored on cloud servers in Japan (your Supabase region is Northeast Asia, Tokyo). Have the lawyer review the cross-border transfer wording.
- Chat prompt is in `supabase/functions/answer-message/index.ts`.
- Reminder rules and wording are in `supabase/functions/send-scheduled-reminders/index.ts`. The smart-nudge wording can be edited in the founder panel.

## What is not in this version yet
Sleep check (2 minutes), Ramadan and summer modes, wellbeing index, Arabic, partner lab, native app wrapper. These come after you have tested this.
