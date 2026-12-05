// ============================================================
// Qalb Health — Configuration
//
// Supabase: Dashboard → Project Settings → API
//   - "Project URL"        → SUPABASE_URL
//   - "anon / public" key  → SUPABASE_ANON_KEY
//
// Turnstile (free bot protection): dash.cloudflare.com → Turnstile
//   → Add site → copy the "Site Key" → TURNSTILE_SITE_KEY
//   (Cloudflare Turnstile is free and pairs naturally with Cloudflare
//   Pages hosting — see README for setup steps.)
// ============================================================

const SUPABASE_URL = "https://dksbmsoylxbisfrlyuza.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_KrtRETUTltWNt5AAHnNjiA_MFNFNWGc";
const TURNSTILE_SITE_KEY = "YOUR_TURNSTILE_SITE_KEY_HERE";
const VAPID_PUBLIC_KEY = "BArJ9PikwdIATdYTeUQrWhDJXUU3L1f0Aq7fNdW0JYtMgrgRaN396bOmt8_WMwG3RXmQF8b84ln_S0FUpRm4isk"; // see README — generate with `npx web-push generate-vapid-keys`
