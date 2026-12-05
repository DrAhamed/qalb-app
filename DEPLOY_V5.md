# Qalb v5 — update steps (about 30 minutes)

Your own `config.js` is NOT in this package. Keep yours; do not overwrite it.

## 1. Database (Supabase → SQL Editor)
1. Open `batch3_migration.sql`, paste everything, Run. It is safe to re-run.
2. Do NOT run the commented cron block at the bottom yet (step 4).

## 2. Edge Functions (terminal, in this folder, logged in with `supabase login`)
```
supabase functions deploy answer-message
supabase functions deploy guided-session
supabase functions deploy send-scheduled-reminders
supabase functions deploy process-alerts
supabase functions deploy test-push
```
Secrets (only the new ones; the others you already set stay):
```
supabase secrets set ALERT_EMAIL=ulasafras@gmail.com
supabase secrets set CRON_SECRET=<any long random string you make up>
```
Existing secrets still used: OPENAI_API_KEY, RESEND_API_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
Resend: `reminders@qalbhealth.com` only sends if qalbhealth.com is verified in Resend. Alerts go to your Gmail from that address.

## 3. Website files
Upload all files in this folder (except config.js) to your Cloudflare Worker/Pages as before. New file: `app2.js`.

## 4. Turn on the alert loop (SQL Editor, once)
Uncomment the block at the end of `batch3_migration.sql`, put in your project ref, anon key and the same CRON_SECRET, and run it.
Also update your existing 15-minute reminder cron job to send the extra header (`'x-cron-secret', '<same secret>'`) — drop and recreate it:
```
select cron.unschedule('qalb-reminders-every-15-min');
select cron.schedule('qalb-reminders-every-15-min','*/15 * * * *', $$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-scheduled-reminders',
    headers := jsonb_build_object('Authorization','Bearer YOUR_ANON_KEY','x-cron-secret','YOUR_CRON_SECRET','Content-Type','application/json'));
$$);
```

## 5. Test before launch (10 minutes)
1. Sign in as a test user: consent screen appears; accept.
2. Settings card → "Send me a test notification" (on iPhone: Add to Home Screen first). This is the push check you have not done yet.
3. Check-in with BP 190/100: red banner appears; within a minute you get an email, and repeats every 5 minutes until you press Acknowledge in the founder view.
4. Send a message "I have chest pain": user gets the 999 message, you get an alert.
5. Make a test user High band (e.g. enter high-risk labs): their message and 1:1 discussion wait in "Waiting for your approval".

## Things only you can finish
- Consent wording: have a lawyer or DataVoice review `LEGAL_DRAFT.md` and the consent text in `app2.js` (top of the file). The storage-location sentence there is deliberately cautious ("may be located outside Qatar"); edit it once you know your Supabase region (Project Settings → General).
- OpenAI account: set a hard monthly spend limit there too (the app's own cap is 15 AI calls per user per day and 3,000 per month; change in the `app_settings` table).
- Supabase: turn on email confirmation, enable daily backups, add Turnstile key.
