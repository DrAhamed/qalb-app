// ============================================================
// Qalb Health — PREVENT Risk Engine
// A direct, mechanical translation of the AHA-licensed PREVENT
// R package (base + HbA1c equations), preserving variable names
// and structure from the source for auditability.
//
// VALIDATED against the official R package output — see
// prevent.test.js. Do not modify coefficients without re-running
// the validation suite against the original R source.
// ============================================================

function mmolConversion(cholesterolMgDl) {
  return 0.02586 * cholesterolMgDl;
}

// Runs the BASE equation (no HbA1c). Inputs in US units (mg/dL, mmHg).
// Returns { tenYearCVD, tenYearASCVD, tenYearHF, thirtyYearCVD, thirtyYearASCVD, thirtyYearHF }
// Any value outside its equation's valid input range returns null for that value.
function preventBase({ sex, age, tc, hdl, sbp, dm, smoking, bmi, egfr, bptreat, statin }) {
  let logor_10yr_CVD, logor_10yr_ASCVD, logor_10yr_HF, logor_30yr_CVD, logor_30yr_ASCVD, logor_30yr_HF;

  const tc_hdl = mmolConversion(tc - hdl);
  const tc_m = mmolConversion(tc);
  const hdl_m = mmolConversion(hdl);
  const ageTerm = (age - 55) / 10;
  const sbpLow = (Math.min(sbp, 110) - 110) / 20;
  const sbpHigh = (Math.max(sbp, 110) - 130) / 20;
  const egfrLow = (Math.min(egfr, 60) - 60) / -15;
  const egfrHigh = (Math.max(egfr, 60) - 90) / -15;
  const bmiLow = (Math.min(bmi, 30) - 25) / 5;
  const bmiHigh = (Math.max(bmi, 30) - 30) / 5;

  if (sex === 1) {
    // FEMALE
    logor_10yr_CVD = -3.307728 + 0.7939329 * ageTerm + 0.0305239 * (tc_hdl - 3.5)
      - 0.1606857 * (hdl_m - 1.3) / 0.3 - 0.2394003 * sbpLow + 0.360078 * sbpHigh
      + 0.8667604 * dm + 0.5360739 * smoking + 0.6045917 * egfrLow + 0.0433769 * egfrHigh
      + 0.3151672 * bptreat - 0.1477655 * statin
      - 0.0663612 * bptreat * sbpHigh + 0.1197879 * statin * (tc_hdl - 3.5)
      - 0.0819715 * ageTerm * (tc_hdl - 3.5) + 0.0306769 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.0946348 * ageTerm * sbpHigh - 0.27057 * ageTerm * dm - 0.078715 * ageTerm * smoking
      - 0.1637806 * ageTerm * egfrLow;

    logor_30yr_CVD = -1.318827 + 0.5503079 * ageTerm - 0.0928369 * (ageTerm ** 2)
      + 0.0409794 * (tc_hdl - 3.5) - 0.1663306 * (hdl_m - 1.3) / 0.3
      - 0.1628654 * sbpLow + 0.3299505 * sbpHigh + 0.6793894 * dm + 0.3196112 * smoking
      + 0.1857101 * egfrLow + 0.0553528 * egfrHigh + 0.2894 * bptreat - 0.075688 * statin
      - 0.056367 * bptreat * sbpHigh + 0.1071019 * statin * (tc_hdl - 3.5)
      - 0.0751438 * ageTerm * (tc_hdl - 3.5) + 0.0301786 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.0998776 * ageTerm * sbpHigh - 0.3206166 * ageTerm * dm - 0.1607862 * ageTerm * smoking
      - 0.1450788 * ageTerm * egfrLow;

    logor_10yr_ASCVD = -3.819975 + 0.719883 * ageTerm + 0.1176967 * (tc_m - hdl_m - 3.5)
      - 0.151185 * (hdl_m - 1.3) / 0.3 - 0.0835358 * sbpLow + 0.3592852 * sbpHigh
      + 0.8348585 * dm + 0.4831078 * smoking + 0.4864619 * egfrLow + 0.0397779 * egfrHigh
      + 0.2265309 * bptreat - 0.0592374 * statin
      - 0.0395762 * bptreat * sbpHigh + 0.0844423 * statin * (tc_m - hdl_m - 3.5)
      - 0.0567839 * ageTerm * (tc_m - hdl_m - 3.5) + 0.0325692 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.1035985 * ageTerm * sbpHigh - 0.2417542 * ageTerm * dm - 0.0791142 * ageTerm * smoking
      - 0.1671492 * ageTerm * egfrLow;

    logor_30yr_ASCVD = -1.974074 + 0.4669202 * ageTerm - 0.0893118 * (ageTerm ** 2)
      + 0.1256901 * (tc_m - hdl_m - 3.5) - 0.1542255 * (hdl_m - 1.3) / 0.3
      - 0.0018093 * sbpLow + 0.322949 * sbpHigh + 0.6296707 * dm + 0.268292 * smoking
      + 0.100106 * egfrLow + 0.0499663 * egfrHigh + 0.1875292 * bptreat + 0.0152476 * statin
      - 0.0276123 * bptreat * sbpHigh + 0.0736147 * statin * (tc_m - hdl_m - 3.5)
      - 0.0521962 * ageTerm * (tc_m - hdl_m - 3.5) + 0.0316918 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.1046101 * ageTerm * sbpHigh - 0.2727793 * ageTerm * dm - 0.1530907 * ageTerm * smoking
      - 0.1299149 * ageTerm * egfrLow;

    logor_10yr_HF = -4.310409 + 0.8998235 * ageTerm - 0.4559771 * sbpLow + 0.3576505 * sbpHigh
      + 1.038346 * dm + 0.583916 * smoking - 0.0072294 * bmiLow + 0.2997706 * bmiHigh
      + 0.7451638 * egfrLow + 0.0557087 * egfrHigh + 0.3534442 * bptreat
      - 0.0981511 * bptreat * sbpHigh - 0.0946663 * ageTerm * sbpHigh - 0.3581041 * ageTerm * dm
      - 0.1159453 * ageTerm * smoking - 0.003878 * ageTerm * bmiHigh - 0.1884289 * ageTerm * egfrLow;

    logor_30yr_HF = -2.205379 + 0.6254374 * ageTerm - 0.0983038 * (ageTerm ** 2)
      - 0.3919241 * sbpLow + 0.3142295 * sbpHigh + 0.8330787 * dm + 0.3438651 * smoking
      + 0.0594874 * bmiLow + 0.2525536 * bmiHigh + 0.2981642 * egfrLow + 0.0667159 * egfrHigh
      + 0.333921 * bptreat - 0.0893177 * bptreat * sbpHigh - 0.0974299 * ageTerm * sbpHigh
      - 0.404855 * ageTerm * dm - 0.1982991 * ageTerm * smoking - 0.0035619 * ageTerm * bmiHigh
      - 0.1564215 * ageTerm * egfrLow;
  } else {
    // MALE
    logor_10yr_CVD = -3.031168 + 0.7688528 * ageTerm + 0.0736174 * (tc_hdl - 3.5)
      - 0.0954431 * (hdl_m - 1.3) / 0.3 - 0.4347345 * sbpLow + 0.3362658 * sbpHigh
      + 0.7692857 * dm + 0.4386871 * smoking + 0.5378979 * egfrLow + 0.0164827 * egfrHigh
      + 0.288879 * bptreat - 0.1337349 * statin
      - 0.0475924 * bptreat * sbpHigh + 0.150273 * statin * (tc_hdl - 3.5)
      - 0.0517874 * ageTerm * (tc_hdl - 3.5) + 0.0191169 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.1049477 * ageTerm * sbpHigh - 0.2251948 * ageTerm * dm - 0.0895067 * ageTerm * smoking
      - 0.1543702 * ageTerm * egfrLow;

    logor_30yr_CVD = -1.148204 + 0.4627309 * ageTerm - 0.0984281 * (ageTerm ** 2)
      + 0.0836088 * (tc_hdl - 3.5) - 0.1029824 * (hdl_m - 1.3) / 0.3
      - 0.2140352 * sbpLow + 0.2904325 * sbpHigh + 0.5331276 * dm + 0.2141914 * smoking
      + 0.1155556 * egfrLow + 0.0603775 * egfrHigh + 0.232714 * bptreat - 0.0272112 * statin
      - 0.0384488 * bptreat * sbpHigh + 0.134192 * statin * (tc_hdl - 3.5)
      - 0.0511759 * ageTerm * (tc_hdl - 3.5) + 0.0165865 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.1101437 * ageTerm * sbpHigh - 0.2585943 * ageTerm * dm - 0.1566406 * ageTerm * smoking
      - 0.1166776 * ageTerm * egfrLow;

    logor_10yr_ASCVD = -3.500655 + 0.7099847 * ageTerm + 0.1658663 * (tc_m - hdl_m - 3.5)
      - 0.1144285 * (hdl_m - 1.3) / 0.3 - 0.2837212 * sbpLow + 0.3239977 * sbpHigh
      + 0.7189597 * dm + 0.3956973 * smoking + 0.3690075 * egfrLow + 0.0203619 * egfrHigh
      + 0.2036522 * bptreat - 0.0865581 * statin
      - 0.0322916 * bptreat * sbpHigh + 0.114563 * statin * (tc_m - hdl_m - 3.5)
      - 0.0300005 * ageTerm * (tc_m - hdl_m - 3.5) + 0.0232747 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.0927024 * ageTerm * sbpHigh - 0.2018525 * ageTerm * dm - 0.0970527 * ageTerm * smoking
      - 0.1217081 * ageTerm * egfrLow;

    logor_30yr_ASCVD = -1.736444 + 0.3994099 * ageTerm - 0.0937484 * (ageTerm ** 2)
      + 0.1744643 * (tc_m - hdl_m - 3.5) - 0.120203 * (hdl_m - 1.3) / 0.3
      - 0.0665117 * sbpLow + 0.2753037 * sbpHigh + 0.4790257 * dm + 0.1782635 * smoking
      - 0.0218789 * egfrLow + 0.0602553 * egfrHigh + 0.1421182 * bptreat + 0.0135996 * statin
      - 0.0218265 * bptreat * sbpHigh + 0.1013148 * statin * (tc_m - hdl_m - 3.5)
      - 0.0312619 * ageTerm * (tc_m - hdl_m - 3.5) + 0.020673 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.0920935 * ageTerm * sbpHigh - 0.2159947 * ageTerm * dm - 0.1548811 * ageTerm * smoking
      - 0.0712547 * ageTerm * egfrLow;

    logor_10yr_HF = -3.946391 + 0.8972642 * ageTerm - 0.6811466 * sbpLow + 0.3634461 * sbpHigh
      + 0.923776 * dm + 0.5023736 * smoking - 0.0485841 * bmiLow + 0.3726929 * bmiHigh
      + 0.6926917 * egfrLow + 0.0251827 * egfrHigh + 0.2980922 * bptreat
      - 0.0497731 * bptreat * sbpHigh - 0.1289201 * ageTerm * sbpHigh - 0.3040924 * ageTerm * dm
      - 0.1401688 * ageTerm * smoking + 0.0068126 * ageTerm * bmiHigh - 0.1797778 * ageTerm * egfrLow;

    logor_30yr_HF = -1.95751 + 0.5681541 * ageTerm - 0.1048388 * (ageTerm ** 2)
      - 0.4761564 * sbpLow + 0.30324 * sbpHigh + 0.6840338 * dm + 0.2656273 * smoking
      + 0.0833107 * bmiLow + 0.26999 * bmiHigh + 0.2541805 * egfrLow + 0.0638923 * egfrHigh
      + 0.2583631 * bptreat - 0.0391938 * bptreat * sbpHigh - 0.1269124 * ageTerm * sbpHigh
      - 0.3273572 * ageTerm * dm - 0.2043019 * ageTerm * smoking - 0.0182831 * ageTerm * bmiHigh
      - 0.1342618 * ageTerm * egfrLow;
  }

  const toPct = (logor) => (100 * Math.exp(logor)) / (1 + Math.exp(logor));

  let tenYearCVD = toPct(logor_10yr_CVD);
  let tenYearASCVD = toPct(logor_10yr_ASCVD);
  let tenYearHF = toPct(logor_10yr_HF);
  let thirtyYearCVD = toPct(logor_30yr_CVD);
  let thirtyYearASCVD = toPct(logor_30yr_ASCVD);
  let thirtyYearHF = toPct(logor_30yr_HF);

  // Validity bounds, mirroring the R source exactly
  if (age === null || age === undefined || age > 59) { thirtyYearCVD = thirtyYearASCVD = thirtyYearHF = null; }
  if (age === null || age === undefined || age < 30 || age > 79) {
    thirtyYearCVD = thirtyYearASCVD = thirtyYearHF = tenYearCVD = tenYearASCVD = tenYearHF = null;
  }
  if (tc == null || tc < 130 || tc > 320) { thirtyYearASCVD = thirtyYearCVD = tenYearASCVD = tenYearCVD = null; }
  if (hdl == null || hdl < 20 || hdl > 100) { thirtyYearASCVD = thirtyYearCVD = tenYearASCVD = tenYearCVD = null; }
  if (sbp == null || sbp < 90 || sbp > 200) { thirtyYearASCVD = thirtyYearHF = thirtyYearCVD = tenYearASCVD = tenYearHF = tenYearCVD = null; }
  if (egfr == null || egfr <= 0) { thirtyYearASCVD = thirtyYearHF = thirtyYearCVD = tenYearASCVD = tenYearHF = tenYearCVD = null; }
  if (bmi == null || bmi < 18.5 || bmi >= 40) { thirtyYearHF = tenYearHF = null; }

  return { tenYearCVD, tenYearASCVD, tenYearHF, thirtyYearCVD, thirtyYearASCVD, thirtyYearHF };
}

// HbA1c-enhanced equation — more precise when HbA1c is available.
function preventHbA1c({ sex, age, tc, hdl, sbp, dm, smoking, bmi, egfr, bptreat, statin, hba1c }) {
  const tc_hdl = mmolConversion(tc) - mmolConversion(hdl);
  const hdl_m = mmolConversion(hdl);
  const ageTerm = (age - 55) / 10;
  const sbpLow = (Math.min(sbp, 110) - 110) / 20;
  const sbpHigh = (Math.max(sbp, 110) - 130) / 20;
  const egfrLow = (Math.min(egfr, 60) - 60) / -15;
  const egfrHigh = (Math.max(egfr, 60) - 90) / -15;
  const bmiLow = (Math.min(bmi, 30) - 25) / 5;
  const bmiHigh = (Math.max(bmi, 30) - 30) / 5;

  const hba1cTerm = (coefDm, coefNoDm, fallback) =>
    (hba1c != null) ? (coefDm * (hba1c - 5.3) * dm + coefNoDm * (hba1c - 5.3) * (1 - dm)) : fallback;

  let logor_10yr_CVD, logor_10yr_ASCVD, logor_10yr_HF, logor_30yr_CVD, logor_30yr_ASCVD, logor_30yr_HF;

  if (sex === 1) {
    // FEMALE
    logor_10yr_CVD = -3.306162 + 0.7858178 * ageTerm + 0.0194438 * (tc_hdl - 3.5)
      - 0.1521964 * (hdl_m - 1.3) / 0.3 - 0.2296681 * sbpLow + 0.3465777 * sbpHigh
      + 0.5366241 * dm + 0.5411682 * smoking + 0.5931898 * egfrLow + 0.0472458 * egfrHigh
      + 0.3158567 * bptreat - 0.1535174 * statin - 0.0687752 * bptreat * sbpHigh
      + 0.1054746 * statin * (tc_hdl - 3.5) - 0.0761119 * ageTerm * (tc_hdl - 3.5)
      + 0.0307469 * ageTerm * (hdl_m - 1.3) / 0.3 - 0.0905966 * ageTerm * sbpHigh
      - 0.2241857 * ageTerm * dm - 0.080186 * ageTerm * smoking - 0.1667286 * ageTerm * egfrLow
      + hba1cTerm(0.1338348, 0.1622409, -0.0142496);

    logor_10yr_ASCVD = -3.838746 + 0.7111831 * ageTerm + 0.106797 * (tc_hdl - 3.5)
      - 0.1425745 * (hdl_m - 1.3) / 0.3 - 0.0736824 * sbpLow + 0.3480844 * sbpHigh
      + 0.5112951 * dm + 0.4880292 * smoking + 0.4754997 * egfrLow + 0.0438132 * egfrHigh
      + 0.2259093 * bptreat - 0.0648872 * statin - 0.0437645 * bptreat * sbpHigh
      + 0.0697082 * statin * (tc_hdl - 3.5) - 0.0506382 * ageTerm * (tc_hdl - 3.5)
      + 0.0327475 * ageTerm * (hdl_m - 1.3) / 0.3 - 0.0996442 * ageTerm * sbpHigh
      - 0.1924338 * ageTerm * dm - 0.0803539 * ageTerm * smoking - 0.1682586 * ageTerm * egfrLow
      + hba1cTerm(0.1339055, 0.1596461, 0.0015678);

    logor_10yr_HF = -4.288225 + 0.8997391 * ageTerm - 0.4422749 * sbpLow + 0.3378691 * sbpHigh
      + 0.681284 * dm + 0.5886005 * smoking - 0.0148657 * bmiLow + 0.2958374 * bmiHigh
      + 0.73447 * egfrLow + 0.05926 * egfrHigh + 0.3543475 * bptreat
      - 0.1002139 * bptreat * sbpHigh - 0.0878765 * ageTerm * sbpHigh - 0.303684 * ageTerm * dm
      - 0.1178943 * ageTerm * smoking - 0.008345 * ageTerm * bmiHigh - 0.1912183 * ageTerm * egfrLow
      + hba1cTerm(0.1856442, 0.1833083, -0.0143112);

    logor_30yr_CVD = -1.341059 + 0.5343493 * ageTerm - 0.0952314 * (ageTerm ** 2)
      + 0.0298124 * (tc_hdl - 3.5) - 0.1578451 * (hdl_m - 1.3) / 0.3
      - 0.1504488 * sbpLow + 0.3173368 * sbpHigh + 0.4314738 * dm + 0.3209399 * smoking
      + 0.1771435 * egfrLow + 0.0582828 * egfrHigh + 0.2888947 * bptreat - 0.0795886 * statin
      - 0.0600438 * bptreat * sbpHigh + 0.0920598 * statin * (tc_hdl - 3.5)
      - 0.0696108 * ageTerm * (tc_hdl - 3.5) + 0.0308807 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.0954051 * ageTerm * sbpHigh - 0.2763408 * ageTerm * dm - 0.1623944 * ageTerm * smoking
      - 0.1430514 * ageTerm * egfrLow + hba1cTerm(0.0940543, 0.1116486, -0.0024798);

    logor_30yr_ASCVD = -2.011533 + 0.4555574 * ageTerm - 0.0903501 * (ageTerm ** 2)
      + 0.1148321 * (tc_hdl - 3.5) - 0.1458754 * (hdl_m - 1.3) / 0.3
      + 0.0089323 * sbpLow + 0.3139029 * sbpHigh + 0.386281 * dm + 0.2714309 * smoking
      + 0.0930987 * egfrLow + 0.0532216 * egfrHigh + 0.1862181 * bptreat + 0.0106964 * statin
      - 0.0329713 * bptreat * sbpHigh + 0.0583609 * statin * (tc_hdl - 3.5)
      - 0.0463273 * ageTerm * (tc_hdl - 3.5) + 0.0324717 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.1004777 * ageTerm * sbpHigh - 0.2266944 * ageTerm * dm - 0.1541859 * ageTerm * smoking
      - 0.1286005 * ageTerm * egfrLow + hba1cTerm(0.0875827, 0.1126417, 0.0124356);

    logor_30yr_HF = -2.193553 + 0.6210856 * ageTerm - 0.1000972 * (ageTerm ** 2)
      - 0.3773697 * sbpLow + 0.295316 * sbpHigh + 0.5681692 * dm + 0.3449139 * smoking
      + 0.0540094 * bmiLow + 0.249767 * bmiHigh + 0.2875781 * egfrLow + 0.0692013 * egfrHigh
      + 0.3334936 * bptreat - 0.0922339 * bptreat * sbpHigh - 0.0907885 * ageTerm * sbpHigh
      - 0.3554646 * ageTerm * dm - 0.2008846 * ageTerm * smoking - 0.0079611 * ageTerm * bmiHigh
      - 0.156803 * ageTerm * egfrLow + hba1cTerm(0.1448336, 0.1277838, -0.0022589);
  } else {
    // MALE
    logor_10yr_CVD = -3.040901 + 0.7699177 * ageTerm + 0.0605093 * (tc_hdl - 3.5)
      - 0.0888525 * (hdl_m - 1.3) / 0.3 - 0.417713 * sbpLow + 0.3288657 * sbpHigh
      + 0.4759471 * dm + 0.4385663 * smoking + 0.5334616 * egfrLow + 0.0206431 * egfrHigh
      + 0.2917524 * bptreat - 0.1383313 * statin - 0.0482622 * bptreat * sbpHigh
      + 0.1393796 * statin * (tc_hdl - 3.5) - 0.0463501 * ageTerm * (tc_hdl - 3.5)
      + 0.0205926 * ageTerm * (hdl_m - 1.3) / 0.3 - 0.1037717 * ageTerm * sbpHigh
      - 0.1737697 * ageTerm * dm - 0.0915839 * ageTerm * smoking - 0.1637039 * ageTerm * egfrLow
      + hba1cTerm(0.13159, 0.1295185, -0.0128373);

    logor_10yr_ASCVD = -3.51835 + 0.7064146 * ageTerm + 0.1532267 * (tc_hdl - 3.5)
      - 0.1082166 * (hdl_m - 1.3) / 0.3 - 0.2675288 * sbpLow + 0.3173809 * sbpHigh
      + 0.432604 * dm + 0.3958842 * smoking + 0.3665014 * egfrLow + 0.0250243 * egfrHigh
      + 0.2061158 * bptreat - 0.0899988 * statin - 0.0334959 * bptreat * sbpHigh
      + 0.1034168 * statin * (tc_hdl - 3.5) - 0.0255406 * ageTerm * (tc_hdl - 3.5)
      + 0.0247538 * ageTerm * (hdl_m - 1.3) / 0.3 - 0.0917441 * ageTerm * sbpHigh
      - 0.1499195 * ageTerm * dm - 0.098089 * ageTerm * smoking - 0.1305231 * ageTerm * egfrLow
      + hba1cTerm(0.1157161, 0.1288303, -0.0010001);

    logor_10yr_HF = -3.961954 + 0.911787 * ageTerm - 0.6568071 * sbpLow + 0.3524645 * sbpHigh
      + 0.5849752 * dm + 0.5014014 * smoking - 0.0512352 * bmiLow + 0.365294 * bmiHigh
      + 0.6892219 * egfrLow + 0.0292377 * egfrHigh + 0.3038296 * bptreat
      - 0.0515032 * bptreat * sbpHigh - 0.1262343 * ageTerm * sbpHigh - 0.2449514 * ageTerm * dm
      - 0.1392217 * ageTerm * smoking + 0.0009592 * ageTerm * bmiHigh - 0.1917105 * ageTerm * egfrLow
      + hba1cTerm(0.1652857, 0.1505859, -0.0113444);

    logor_30yr_CVD = -1.180767 + 0.4519873 * ageTerm - 0.101624 * (ageTerm ** 2)
      + 0.0700456 * (tc_hdl - 3.5) - 0.0968005 * (hdl_m - 1.3) / 0.3
      - 0.1923527 * sbpLow + 0.2827043 * sbpHigh + 0.3417152 * dm + 0.2105272 * smoking
      + 0.1113291 * egfrLow + 0.0640135 * egfrHigh + 0.2334248 * bptreat - 0.0299421 * statin
      - 0.0393204 * bptreat * sbpHigh + 0.1228854 * statin * (tc_hdl - 3.5)
      - 0.0463737 * ageTerm * (tc_hdl - 3.5) + 0.0184599 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.1085744 * ageTerm * sbpHigh - 0.2208049 * ageTerm * dm - 0.1577978 * ageTerm * smoking
      - 0.1179375 * ageTerm * egfrLow + hba1cTerm(0.0768169, 0.0777295, 0.0092204);

    logor_30yr_ASCVD = -1.777708 + 0.3883267 * ageTerm - 0.0958114 * (ageTerm ** 2)
      + 0.1613374 * (tc_hdl - 3.5) - 0.1144418 * (hdl_m - 1.3) / 0.3
      - 0.0474338 * sbpLow + 0.2691281 * sbpHigh + 0.2859773 * dm + 0.1759553 * smoking
      - 0.0242898 * egfrLow + 0.0644523 * egfrHigh + 0.142874 * bptreat + 0.0115062 * statin
      - 0.02333 * bptreat * sbpHigh + 0.0899664 * statin * (tc_hdl - 3.5)
      - 0.0275478 * ageTerm * (tc_hdl - 3.5) + 0.022573 * ageTerm * (hdl_m - 1.3) / 0.3
      - 0.090802 * ageTerm * sbpHigh - 0.1771894 * ageTerm * dm - 0.1548847 * ageTerm * smoking
      - 0.0732754 * ageTerm * egfrLow + hba1cTerm(0.0591089, 0.0821158, 0.0179755);

    logor_30yr_HF = -1.974999 + 0.5703729 * ageTerm - 0.1084544 * (ageTerm ** 2)
      - 0.4471767 * sbpLow + 0.2910152 * sbpHigh + 0.4507242 * dm + 0.259585 * smoking
      + 0.0850676 * bmiLow + 0.2637222 * bmiHigh + 0.2454706 * egfrLow + 0.0675649 * egfrHigh
      + 0.2611991 * bptreat - 0.0408908 * bptreat * sbpHigh - 0.1241051 * ageTerm * sbpHigh
      - 0.2849461 * ageTerm * dm - 0.2032308 * ageTerm * smoking - 0.0239714 * ageTerm * bmiHigh
      - 0.138301 * ageTerm * egfrLow + hba1cTerm(0.1101184, 0.0949198, 0.0084192);
  }

  const toPct = (logor) => (100 * Math.exp(logor)) / (1 + Math.exp(logor));

  let tenYearCVD = toPct(logor_10yr_CVD);
  let tenYearASCVD = toPct(logor_10yr_ASCVD);
  let tenYearHF = toPct(logor_10yr_HF);
  let thirtyYearCVD = toPct(logor_30yr_CVD);
  let thirtyYearASCVD = toPct(logor_30yr_ASCVD);
  let thirtyYearHF = toPct(logor_30yr_HF);

  if (age == null || age > 59) { thirtyYearCVD = thirtyYearASCVD = thirtyYearHF = null; }
  if (age == null || age < 30 || age > 79) {
    thirtyYearCVD = thirtyYearASCVD = thirtyYearHF = tenYearCVD = tenYearASCVD = tenYearHF = null;
  }
  if (tc == null || tc < 130 || tc > 320) { thirtyYearASCVD = thirtyYearCVD = tenYearASCVD = tenYearCVD = null; }
  if (hdl == null || hdl < 20 || hdl > 100) { thirtyYearASCVD = thirtyYearCVD = tenYearASCVD = tenYearCVD = null; }
  if (sbp == null || sbp < 90 || sbp > 200) { thirtyYearASCVD = thirtyYearHF = thirtyYearCVD = tenYearASCVD = tenYearHF = tenYearCVD = null; }
  if (egfr == null || egfr <= 0) { thirtyYearASCVD = thirtyYearHF = thirtyYearCVD = tenYearASCVD = tenYearHF = tenYearCVD = null; }
  if (bmi == null || bmi < 18.5 || bmi >= 40) { thirtyYearHF = tenYearHF = null; }
  if (hba1c != null && hba1c <= 0) { thirtyYearASCVD = thirtyYearHF = thirtyYearCVD = tenYearASCVD = tenYearHF = tenYearCVD = null; }

  return { tenYearCVD, tenYearASCVD, tenYearHF, thirtyYearCVD, thirtyYearASCVD, thirtyYearHF };
}

// 2021 CKD-EPI creatinine equation (race-free), returns eGFR from creatinine (mg/dL), age, sex.
// sex: 0 = male, 1 = female
function calcEGFR({ creatinineMgDl, age, sex }) {
  const kappa = sex === 1 ? 0.7 : 0.9;
  const alpha = sex === 1 ? -0.241 : -0.302;
  const sexMultiplier = sex === 1 ? 1.012 : 1;
  const ratio = creatinineMgDl / kappa;
  const egfr = 142 * Math.pow(Math.min(ratio, 1), alpha) * Math.pow(Math.max(ratio, 1), -1.2)
    * Math.pow(0.9938, age) * sexMultiplier;
  return egfr;
}

// 10-year ASCVD -> band, per the 2026 ACC/AHA Dyslipidaemia Guideline
function ascvdBand(tenYearASCVD) {
  if (tenYearASCVD == null) return null;
  if (tenYearASCVD < 3) return "low";
  if (tenYearASCVD < 5) return "borderline";
  if (tenYearASCVD < 10) return "intermediate";
  return "high";
}

if (typeof module !== "undefined") {
  module.exports = { preventBase, preventHbA1c, calcEGFR, ascvdBand, mmolConversion };
}
