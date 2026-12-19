# v6.2 — founder activity feed and phone alerts

What you get on the founder dashboard:
- **New activity**: sign-ups, first logs, logging streaks (3, 7, 14, 30, 60, 90 days in a row) and lab report uploads, with an unread count.
- **Funnel**: signed up → finished set-up → first log → 3+ logging days → uploaded a lab report, plus reports waiting for you to key in.
- **Phone alerts**: one push every 5 minutes at most, summarising anything new.

## Steps (about 10 minutes)
1. Supabase → SQL editor: paste and run `v6_2_founder_alerts.sql`. Safe to re-run. The triggers can never block a sign-up, log or upload (any error inside them is swallowed).
2. Deploy the new Edge Function: `npx supabase functions deploy notify-founder` (uses the same secrets as `send-scheduled-reminders`: VAPID keys and CRON_SECRET).
3. Schedule it: in the SQL editor run the `cron.schedule('qalb-founder-alerts', ...)` block at the bottom of `v6_2_founder_alerts.sql` after replacing YOUR_PROJECT_REF, YOUR_ANON_KEY and YOUR_CRON_SECRET.
4. Merge this pull request so the app deploys (or `npx wrangler deploy`).
5. Sign in as founder on the device where you want alerts (an installed phone app is best; on iPhone it must be added to the Home Screen first). Open the dashboard and tap **Turn on alerts on this device**, then allow notifications.
6. Test: sign up a throwaway account. Within about 5 minutes you should get "New sign-up". Upload a document and log three days to test the other alerts.

## Notes
- Streaks use calendar days in Qatar time (the same `log_date` the rest of the app uses).
- Your own and test accounts also create events. Delete them from `founder_events` or ignore them.
- Push on a desktop browser works too, but only while that browser profile allows notifications.
