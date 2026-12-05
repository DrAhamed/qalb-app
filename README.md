# Qalb Health — Prototype v2

A working prototype with real accounts, four roles (Founder / Individual /
Corporate / Lab), the actual licensed AHA PREVENT risk calculation running
natively, org join codes, a patient-code-based lab portal, referrals, a
FAQ, and audit logging.

This is a fresh build — see "Fresh Supabase Project" below since you're
replacing your existing Supabase data.

## 1. Fresh Supabase Project

1. Create a new Supabase project (or wipe your existing one — go to
   **Database → Tables**, delete everything from the old schema first).
2. **SQL Editor → New Query** → paste the entire contents of `schema.sql`
   → Run.
3. **Storage** → create two buckets: `documents` and `lab-attachments`.
   Set both to **private** (not public) — the app generates URLs via the
   Supabase client, which respects your access rules.
4. **Project Settings → API** → copy your Project URL and anon key into
   `config.js`.
5. **Authentication → Providers → Email** → make sure **"Confirm email"**
   is turned ON (point: email verification enforced).

## 2. Bot Protection (Cloudflare Turnstile — free)

1. Go to [dash.cloudflare.com](https://dash.cloudflare.com) → **Turnstile**
   → Add a site.
2. Copy the **Site Key** into `config.js` as `TURNSTILE_SITE_KEY`.
3. That's it — the widget is already wired into the sign-up form. Note:
   Turnstile only *renders* the widget; actually *verifying* the response
   server-side requires a small check using your Turnstile **secret key**
   (never put the secret key in this frontend code). The cleanest way to
   add that check is a Supabase Edge Function that verifies the token
   before allowing sign-up — flagged in the Future Architecture Notes as
   the next hardening step, since it requires a short serverless function
   this static-file prototype doesn't include yet.

## 3. Founder Bootstrap (one-time, manual)

1. Sign up through the app as an **Individual** (any org code required —
   create a dummy org first via SQL if needed: `insert into orgs (name)
   values ('Qalb Internal');`).
2. In Supabase **Table Editor → profiles**, find your row, change `role`
   from `individual` to `founder`, save.
3. Sign out and back in.

## 4. Founder Two-Factor Authentication

Supabase supports MFA natively. To require it for your founder account:

1. In your signed-in session, Supabase's client library exposes
   `sb.auth.mfa.enroll(...)` — this prototype doesn't include an MFA
   enrollment screen yet (noted as a near-term addition), but you can
   enroll directly via Supabase's own Auth UI in the dashboard, or ask
   for the enrollment screen to be added next.
2. Recommendation: require MFA specifically for the `founder` role via a
   database policy check once enrolled, so it's enforced, not optional.

## 5. Adding a Lab Partner

Labs are onboarded by you personally, not via public sign-up (same
reasoning as founders — a small, trusted set, added deliberately):

1. In Supabase **Authentication → Users → Add User**, create a login for
   the lab (their email, a temporary password you share with them).
2. In **Table Editor → profiles**, manually insert a row for that
   user's ID with `role = 'lab'` (no `org_id` needed — labs aren't tied
   to one organisation).
3. Share the login with the lab. Each lab partner gets their **own**
   separate login (per our agreed audit-trail design) — repeat this for
   each new lab.

## 6. Deploy (Cloudflare Pages) & Push to GitHub

Same as before — see the earlier setup steps: push these files to your
own GitHub repo, connect it to Cloudflare Pages, no build command needed
(static site).

## What's New in v2

- **Real PREVENT calculation** (`prevent.js`) — validated against the
  official R package output across 50 test cases (10 targeted + 40
  randomised), including two real sign-transcription bugs caught and
  fixed during validation. Do not hand-edit coefficients without
  re-running `node prevent.test.js` against fresh R-generated reference
  data.
- **No approval gating** — a valid org join code is the only gate,
  for both individuals and corporate/HR/insurer sign-ups.
- **Org join codes** — auto-generated, shown to the founder, given out
  to employees/HR by the founder.
- **Patient codes** — separate from org codes, used only by labs to
  attach results to the right person without ever seeing names or browsing patients.
- **Lab portal** — structured fields only (Total Cholesterol, HDL,
  Creatinine, optional HbA1c, optional measured BMI), with an optional
  PDF attached purely as a reference document, never parsed by the
  system. Each lab gets its own login.
- **Individual document upload** — for lab results or notes a person
  receives elsewhere.
- **Cardiology follow-up checklist** — patient self-reported only (met
  doctor / medication started / follow-up scheduled / tests completed).
  No clinician account or dashboard exists anywhere in this system.
- **Band explanation** — clicking "Why am I in this band?" shows the
  contributing factors.
- **What-if modelling** — re-runs the real equation with one input
  changed (currently: smoking status, since it's a genuine model input
  with a large, honest effect — sleep and activity are deliberately
  excluded here since they are not inputs to the PREVENT equations at
  all, only to the nudge system).
- **Goals** — simple self-set targets per metric.
- **Partner referrals** — gyms and cardiologists, manageable by the
  founder, with an `is_featured` field ready for future sponsored
  placement (not used yet).
- **Audit log** — every lab upload and sign-up is logged with who, what,
  and when.
- **FAQ + Contact** — scoped to product/general questions; nothing here
  should ever attempt to answer a personal health question.
- **subscription_tier and a `payments` table** — present now, unwired,
  ready for a future paywall without a schema redesign.

## What's New in v4 — Reminders, Web Push, and AI-Generated Nudges

This is the first version with real server-side infrastructure — not just browser-to-database. New pieces:
- **Scheduled reminders**: morning check-in (fixed 8am), activity and sleep reminders at each person's own chosen time
- **AI-generated nudge text**: a cheap model lightly personalises a fixed, safe template using real check-in data — never fully free-form
- **Web Push**: free browser notifications (with one real limitation — see below)
- **Email delivery**: via Resend, since Supabase's built-in email is for login/auth only, not general reminders
- **AI-assisted "Talk to us" replies**: scoped strictly to product/general questions; anything personal-health-shaped is left for a human, by design

### Setup — do this in order

**1. Get an OpenAI API key**
- platform.openai.com → API keys → Create new key. No free tier exists, but cost at this scale is well under $2/month.

**2. Get a Resend API key (free tier covers this scale easily)**
- resend.com → sign up → API Keys → Create. You'll also need to verify a sending domain (or use their test domain while piloting).

**3. Generate VAPID keys (Web Push, free)**
```
npx web-push generate-vapid-keys
```
Copy the **public** key into `config.js` as `VAPID_PUBLIC_KEY`. Keep the **private** key for step 5 (it never goes in the frontend).

**4. Install the Supabase CLI and deploy both Edge Functions**
```
npm install -g supabase
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy send-scheduled-reminders
supabase functions deploy answer-message
```

**5. Set the Edge Function secrets** (these never touch the browser)
```
supabase secrets set OPENAI_API_KEY=sk-...
supabase secrets set RESEND_API_KEY=re_...
supabase secrets set VAPID_PUBLIC_KEY=...
supabase secrets set VAPID_PRIVATE_KEY=...
supabase secrets set VAPID_SUBJECT=mailto:ahamed@qalbhealth.com
```

**6. Schedule the reminder function**: uncomment and run the `pg_cron` block at the bottom of `schema.sql`, filling in your real project ref and anon key.

**7. Re-run the updated `schema.sql`** if you haven't already — it now includes `push_subscriptions`, the two reminder-time columns, and the lookup functions above.

### Honest limitations worth knowing

- **iOS Web Push only works if the person has "Added to Home Screen."** A person just visiting in Safari without that step won't receive push at all — email is the reliable fallback for them.
- **The "Enable notifications" button only appears if `VAPID_PUBLIC_KEY` is actually configured** — until you complete step 3, it stays hidden rather than showing a broken feature.
- **If the OpenAI or Resend keys aren't set yet, both Edge Functions fail gracefully** — nudges fall back to the plain template text (no personalisation), and "Talk to us" messages just wait for a human reply. Nothing breaks, it just runs in its simpler mode until you finish setup.

## What's New in v3

- **Full visual redesign** — colored metric tiles, dark risk-band header card, icon-driven UI throughout, applied consistently across Individual, Corporate, Lab, and Founder views. No external icon font — everything is self-contained inline SVG (`icons.js`).
- **Forgot / reset password** — a real flow using Supabase Auth's built-in email reset. In **Authentication → URL Configuration**, set the **Site URL** to wherever this app is actually hosted (your Cloudflare Pages address once deployed) — the reset link won't return to the right place otherwise.
- **Profile editing** — individuals can now view and edit their saved baseline answers at any time, not just once at signup.
- **Sleep by bedtime/wake time** — duration is calculated automatically, including correctly handling sleep that crosses midnight.
- **Lab unit toggle** — Total Cholesterol, HDL (mg/dL ↔ mmol/L) and Creatinine (mg/dL ↔ µmol/L) can be entered in whichever unit the lab actually reports, converted automatically before scoring. Validated against known-correct real values.
- **WHO-5 wellbeing check-in** — a separate, fortnightly, 5-question wellbeing trend, kept deliberately apart from the cardiac risk band, never blended into it.
- **Data-triggered tips** — sleep and activity tips respond to real logged data; nutrition tips rotate generally, since no nutrition data is collected yet.
- **Sleep/activity trend chart** — clicking a metric tile now shows a real 7-entry bar chart, not a text popup.
- **Weekly snapshot and goal progress bar** — a running average for the week, and a visual progress indicator against whatever goal someone has set.
- **"Talk to us" message box** — individuals can message the founder directly. Today this reaches a human for reply (see the Founder "Messages" panel). The `ai_response` column in `messages` is ready for an AI-generated first response once a secure server-side piece (a Supabase Edge Function) is added — building that in the browser directly isn't safe, since it would expose an API key.
- **Founder: nudge templates + segmented broadcast** — quick-fill nudge templates (sleep, activity, overwork, diet, hydration, smoking, engagement), and broadcasting can now target a real segment (smokers, low sleep this week, high stress this week, diabetics) instead of only "everyone in an org."
- **Welcome banner** on every dashboard.

## Before Real Users — Terms, Privacy, and What's Still Manual

- **See `LEGAL_DRAFT.md`** — starting drafts for Terms of Service and a
  Privacy Policy, clearly marked as drafts pending review by a
  Qatar-qualified lawyer. Do not treat these as final legal protection.
- **Data retention/deletion**: not automated yet — handle deletion
  requests manually via Supabase's Table Editor for now; a self-service
  "delete my data" button is a reasonable next addition.
- **Turnstile server-side verification**: the widget renders, but full
  protection needs the Edge Function check described in Section 2.
- **MFA enrollment UI**: not built yet, dashboard-based enrollment works
  today as an interim step.
