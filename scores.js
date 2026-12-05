// ============================================================
// Qalb Health — scoring module (v6)
// Heart Health Score  = Qalb's own score, method "hhs-1.0".
//   Built on the published eight-part structure (habits + numbers), each part 0-100, average of the parts we have.
//   Thresholds below are the first published version. Any GCC adjustment becomes hhs-1.1 with a written reason.
//   >>> Verify every threshold against the corrected review pack before launch. <<<
// Heart Risk Score    = 10-year estimate from prevent.js (unchanged), shown from age 30 only, with a colour band.
// ============================================================
const HHS_VERSION = "hhs-1.0";
const SETTLING_DAYS = 14;

const HHS_PARTS = [
  { key: "diet",     label: "Food",          half: "habits"  },
  { key: "activity", label: "Activity",      half: "habits"  },
  { key: "nicotine", label: "Smoking",       half: "habits"  },
  { key: "sleep",    label: "Sleep",         half: "habits"  },
  { key: "bmi",      label: "Weight",        half: "numbers" },
  { key: "lipids",   label: "Cholesterol",   half: "numbers" },
  { key: "glucose",  label: "Blood sugar",   half: "numbers" },
  { key: "bp",       label: "Blood pressure",half: "numbers" },
];

// ---- individual part scorers (each returns 0-100 or null when we do not have the data yet) ----
function scoreActivity(minPerWeek) {            // moderate-or-harder minutes in a week
  if (minPerWeek == null) return null;
  if (minPerWeek >= 150) return 100;
  if (minPerWeek >= 120) return 90;
  if (minPerWeek >= 90) return 80;
  if (minPerWeek >= 60) return 60;
  if (minPerWeek >= 30) return 40;
  if (minPerWeek >= 1) return 20;
  return 0;
}
function scoreNicotine(status) {
  switch (status) {
    case "never": return 100;
    case "former_5plus": return 75;
    case "former_1_5": return 50;
    case "former_lt1": return 25;
    case "current": case "vaping": return 0;
    default: return null;
  }
}
function scoreSleep(h) {
  if (h == null) return null;
  if (h >= 10) return 40;
  if (h >= 9) return 90;
  if (h >= 7) return 100;
  if (h >= 6) return 70;
  if (h >= 5) return 40;
  if (h >= 4) return 20;
  return 0;
}
function scoreBMI(bmi) {
  if (bmi == null) return null;
  // Asian-population action points (23 / 27.5 / 32.5 / 37.5), used for every user in hhs-1.0
  if (bmi < 23) return 100;
  if (bmi < 27.5) return 70;
  if (bmi < 32.5) return 30;
  if (bmi < 37.5) return 15;
  return 0;
}
function scoreLipids(tc, hdl, onStatin) {       // non-HDL cholesterol, mg/dL
  if (tc == null || hdl == null) return null;
  const nh = tc - hdl;
  let s = nh < 130 ? 100 : nh < 160 ? 60 : nh < 190 ? 40 : nh < 220 ? 20 : 0;
  if (onStatin) s = Math.max(0, s - 20);
  return s;
}
function scoreGlucose(hba1c, diabetes) {
  if (hba1c == null) return null;
  if (!diabetes) return hba1c < 5.7 ? 100 : hba1c < 6.5 ? 60 : 40;
  if (hba1c < 7) return 40;
  if (hba1c < 8) return 30;
  if (hba1c < 9) return 20;
  if (hba1c < 10) return 10;
  return 0;
}
function scoreBP(sys, dia, treated) {
  if (sys == null) return null;
  const d = dia == null ? 0 : dia;
  let s;
  if (sys >= 160 || d >= 100) s = 0;
  else if (sys >= 140 || d >= 90) s = 25;
  else if (sys >= 130 || d >= 80) s = 50;
  else if (sys >= 120) s = 75;
  else s = 100;
  if (treated) s = Math.max(0, s - 20);
  return s;
}

// Food check: six questions answered 0-4 (4 = best). Returns 0-100.
const FOOD_QUESTIONS = [
  { key: "veg",       q: "Vegetables or salad this week",           opts: ["Hardly any", "A few days", "Most days", "Almost every day", "Every meal"] },
  { key: "fruit",     q: "Fresh fruit this week",                   opts: ["Hardly any", "A few days", "Most days", "Almost every day", "Every day, 2 or more"] },
  { key: "fish",      q: "Fish or beans and lentils this week",     opts: ["None", "Once", "Twice", "3 times", "4 or more"] },
  { key: "sweet",     q: "Sweet drinks and desserts",               opts: ["Daily, several", "Daily", "Most days", "A few times", "Rarely or never"] },
  { key: "salt",      q: "Salty snacks, pickles, added salt",       opts: ["Daily, a lot", "Daily", "Most days", "A few times", "Rarely or never"] },
  { key: "processed", q: "Fried food, takeaway, processed meat",    opts: ["Daily", "Most days", "A few times", "Once", "Rarely or never"] },
];
function scoreFood(answers) {
  const v = FOOD_QUESTIONS.map(q => answers[q.key]).filter(x => typeof x === "number");
  if (v.length < FOOD_QUESTIONS.length) return null;
  return Math.round(v.reduce((a, b) => a + b, 0) / (FOOD_QUESTIONS.length * 4) * 100);
}

// ---- inputs ----
// data = { health, labs (latest lab_results row or null), logs (checkins rows, newest first), food (latest food_checks row or null), startDate }
function daysSince(dateStr) { return Math.floor((Date.now() - new Date(dateStr).getTime()) / 864e5); }

function computeHHS(data) {
  const h = data.health || {};
  const logs = data.logs || [];
  const today = qatarToday();
  const inSettling = data.startDate ? daysSince(data.startDate) < SETTLING_DAYS : true;

  // activity: moderate-or-harder minutes a week.
  // First 14 days: the usual-week answers (no moving target while we learn the pattern).
  // After that: the last 14 days of logs divided by two, once there are at least 3 logged days.
  const stated = (h.activity_days != null && h.activity_minutes_each) ? h.activity_days * h.activity_minutes_each : null;
  let actWeek = stated;
  if (!inSettling) {
    const w = logs.filter(l => l.log_date > addDaysStr(today, -14));
    if (w.length >= 3) actWeek = Math.round(w.reduce((s, l) => s + (l.activity_minutes || 0), 0) / 2);
  } else if (stated == null && logs.length) {
    actWeek = Math.round(logs.reduce((s, l) => s + (l.activity_minutes || 0), 0) / Math.max(1, logs.length) * 3);
  }

  // sleep: average of logged nights (14 days first month, 28 days after), falling back to the usual-week answer
  const span = data.startDate && daysSince(data.startDate) < 30 ? 14 : 28;
  const sl = logs.filter(l => l.log_date > addDaysStr(today, -span) && typeof l.sleep_hours === "number");
  const sleepAvg = sl.length ? sl.reduce((s, l) => s + l.sleep_hours, 0) / sl.length : (h.sleep_usual ?? null);

  const lab = data.labs || null;
  const lastBP = logs.find(l => l.systolic_bp);
  const sys = lastBP ? lastBP.systolic_bp : (h.systolic_bp ?? null);
  const dia = lastBP ? lastBP.diastolic_bp : null;
  const bmi = lab?.bmi_measured || h.bmi || null;

  const parts = {
    diet: data.food ? data.food.score : null,
    activity: scoreActivity(actWeek),
    nicotine: scoreNicotine(h.smoking_status),
    sleep: scoreSleep(sleepAvg),
    bmi: scoreBMI(bmi),
    lipids: lab ? scoreLipids(lab.total_cholesterol, lab.hdl, !!h.statin_use) : null,
    glucose: lab ? scoreGlucose(lab.hba1c, !!h.diabetes) : null,
    bp: scoreBP(sys, dia, !!h.bp_treatment),
  };
  const avg = (keys) => { const v = keys.map(k => parts[k]).filter(x => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const have = Object.values(parts).filter(x => x != null).length;
  return {
    version: HHS_VERSION, parts, count: have, settling: inSettling,
    hhs: avg(HHS_PARTS.map(p => p.key)),
    habits: avg(["diet", "activity", "nicotine", "sleep"]),
    numbers: avg(["bmi", "lipids", "glucose", "bp"]),
    actWeek, sleepAvg,
  };
}

function hhsBandWord(score) { return score == null ? "" : score >= 80 ? "Strong" : score >= 50 ? "Building" : "Room to grow"; }
function partNote(key, score) {
  const good = score != null && score >= 80;
  const T = {
    diet:     [ "More vegetables, fruit and fish, and less salt and sweet drinks, lift this part.", "Food is a strength. Keep it steady." ],
    activity: [ "Breathing-harder movement for 150 minutes a week lifts this part. Short sessions count.", "Your activity is in a strong place." ],
    nicotine: [ "Stopping smoking and vaping is the single biggest lift. We can help with a plan.", "Smoke-free. This protects your heart every day." ],
    sleep:    [ "Aim for 7 to 9 hours. A steady bedtime helps most.", "Your sleep is in a good range." ],
    bmi:      [ "Small, steady weight change matters more than quick change.", "Your weight is in a healthy range." ],
    lipids:   [ "Food, activity and, if your doctor advises, medicine can change this. It moves when you add a new lipid report.", "Your cholesterol numbers look good." ],
    glucose:  [ "Food and activity help. This moves when you add a new HbA1c report.", "Your blood sugar looks good." ],
    bp:       [ "Less salt, more activity, and regular checks help. Tell us about any high readings.", "Your blood pressure looks good." ],
  };
  return (T[key] || ["", ""])[good ? 1 : 0];
}

// Weakest habits (for the Care note and nudges)
function weakestHabits(parts, n = 2) {
  const habitKeys = ["diet", "activity", "nicotine", "sleep"];
  return habitKeys.filter(k => parts[k] != null).sort((a, b) => parts[a] - parts[b]).slice(0, n)
    .filter(k => parts[k] < 80).map(k => HHS_PARTS.find(p => p.key === k).label.toLowerCase());
}

// ---- Heart Risk Score ----
function computeRisk(data) {
  const h = data.health || {}, lab = data.labs;
  if (!h.birth_year && !h.age) return { state: "none" };
  const age = h.birth_year ? new Date().getFullYear() - h.birth_year : h.age;
  if (age < 30 || age > 79) return { state: "none" };
  if (h.prior_event) return { state: "specialist" };
  if (!lab || lab.total_cholesterol == null || lab.hdl == null || lab.creatinine == null) return { state: "needs_labs" };
  const lastBP = (data.logs || []).find(l => l.systolic_bp);
  const sbp = lastBP ? lastBP.systolic_bp : h.systolic_bp;
  if (!sbp) return { state: "needs_bp" };
  const input = {
    sex: h.sex, age, tc: lab.total_cholesterol, hdl: lab.hdl, sbp,
    dm: h.diabetes ? 1 : 0, smoking: (h.smoking_status === "current" || h.smoking_status === "vaping" || h.smoker) ? 1 : 0,
    bmi: lab.bmi_measured || h.bmi, egfr: calcEGFR({ creatinineMgDl: lab.creatinine, age, sex: h.sex }),
    bptreat: h.bp_treatment ? 1 : 0, statin: h.statin_use ? 1 : 0, hba1c: lab.hba1c || null,
  };
  const r = input.hba1c != null ? preventHbA1c(input) : preventBase(input);
  if (r.tenYearASCVD == null) return { state: "needs_labs" };
  const pct = r.tenYearASCVD;
  return { state: "ok", pct, band: ascvdBand(pct), input, result: r };
}
const RISK_BANDS = [
  { key: "low", label: "Low", color: "#3E9B6B", range: "under 3%" },
  { key: "borderline", label: "Borderline", color: "#E3B23C", range: "3 to 5%" },
  { key: "intermediate", label: "Medium", color: "#E07B39", range: "5 to 10%" },
  { key: "high", label: "High", color: "#C8401F", range: "10% and above" },
];

// ---- dates (Qatar time, UTC+3, no daylight saving) ----
function qatarToday() { return new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); }
function addDaysStr(dateStr, n) { const d = new Date(dateStr + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

// ---- Positive trend wording. Never a drop, never a red arrow. ----
function trendLine(snaps, settling) {
  if (settling) return "Finding your starting point. We are learning your usual week.";
  const valid = (snaps || []).filter(s => s.hhs != null).sort((a, b) => a.snap_date < b.snap_date ? -1 : 1);
  if (valid.length < 2) return "Your starting point is set. Small steps from here.";
  const last = valid[valid.length - 1];
  const ref = [...valid].reverse().find(s => s.snap_date <= addDaysStr(last.snap_date, -28)) || valid[0];
  const diff = last.hhs - ref.hhs;
  if (diff >= 3) return `Up ${diff} this month.`;
  return "Steady. Steady is good.";
}

if (typeof module !== "undefined") module.exports = { computeHHS, computeRisk, scoreActivity, scoreSleep, scoreBMI, scoreLipids, scoreGlucose, scoreBP, scoreNicotine, scoreFood, trendLine };
