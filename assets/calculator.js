/* 청구브리프 — 실손의료비 자기부담금 참고 계산기
 * 모든 계산은 브라우저 안에서만 실행되며 입력값을 서버로 전송·저장하지 않습니다.
 * 공개된 실손의료보험 표준약관(2026.8.28 개정)과 금융위원회 보도자료(2021.6.29., 2026.5.6.)의
 * 공개 기준을 바탕으로 한 단순화한 참고 모델입니다. 실제 지급액은 가입 약관에 따라 다릅니다.
 */
(function (global) {
  "use strict";

  var GENERATIONS = {
    "1": {
      label: "1세대 (2009년 9월 이전 가입)",
      variants: [
        { value: "zero", label: "자기부담 0% 계약 (손해보험사 다수)", rG: 0, rN: 0 },
        { value: "twenty", label: "자기부담 20% 계약 (생명보험사 다수)", rG: 0.2, rN: 0.2 }
      ],
      deductible: "none",
      note: "1세대는 회사·상품별 약관이 달라 자기부담률(0~20%)과 통원 공제금액이 다릅니다. 이 계산기는 자기부담률만 반영하며 통원 공제금액은 없는 것으로 가정합니다."
    },
    "2": {
      label: "2세대 (2009년 10월 ~ 2017년 3월 가입)",
      variants: [
        { value: "select1", label: "선택형Ⅰ · 자기부담률 10%", rG: 0.1, rN: 0.1 },
        { value: "standard", label: "표준형 · 자기부담률 20%", rG: 0.2, rN: 0.2 },
        { value: "select2", label: "선택형Ⅱ · 급여 10% / 비급여 20%", rG: 0.1, rN: 0.2 }
      ],
      deductible: "fixed",
      note: "2세대 통원은 회당 공제금액(외래: 병·의원급 1만원, 상급종합·종합병원 2만원 / 처방조제 8천원)을 뺀 금액에 보상비율을 적용하는 방식으로 단순화했습니다."
    },
    "3": {
      label: "3세대 (2017년 4월 ~ 2021년 6월 가입)",
      variants: [
        { value: "select", label: "기본형 선택형 · 급여 10% / 비급여 20%", rG: 0.1, rN: 0.2 },
        { value: "standard", label: "기본형 표준형 · 급여 20% / 비급여 20%", rG: 0.2, rN: 0.2 }
      ],
      deductible: "max",
      note: "3세대 통원은 회당 공제금액 = max(최소 공제금액, 자기부담률 적용액)으로 단순화했습니다. 도수치료·비급여 주사·비급여 MRI 등 3대 비급여 특약은 자기부담률 30%가 별도로 적용됩니다."
    },
    "4": {
      label: "4세대 (2021년 7월 ~ 2026년 5월 5일 가입)",
      variants: [
        { value: "only", label: "급여 20% / 비급여 30%", rG: 0.2, rN: 0.3 }
      ],
      deductible: "split",
      note: "4세대 통원은 급여·비급여를 나누어 각각 max(자기부담률 적용액, 최소 공제금액: 급여 1만원(병·의원급)·2만원(상급·종합병원), 비급여 3만원)을 자기부담금으로 계산합니다."
    },
    "5": {
      label: "5세대 (2026년 5월 6일 이후 가입)",
      variants: [
        { value: "severe", label: "비급여 중증(특약1) · 자기부담 30%", rG: 0.2, rN: 0.3 },
        { value: "nonsevere", label: "비급여 비중증(특약2) · 자기부담 50%", rG: 0.2, rN: 0.5 },
        { value: "none", label: "비급여 특약 미가입 (급여만 보장)", rG: 0.2, rN: 1 }
      ],
      deductible: "split5",
      note: "5세대 급여 통원은 max(건강보험 본인부담률 적용액, 20%, 최소 공제금액 1만원(병·의원급)·2만원(상급·종합병원))을 공제합니다. 비급여 통원은 중증 max(30%, 3만원), 비중증 max(50%, 5만원)이며, 중증 입원은 상급·종합병원 연간 자기부담 상한 500만원이 있습니다(이 계산기에는 미반영)."
    }
  };

  var MIN_DEDUCT = {
    clinic: { outpatient: 10000, prescription: 10000 },
    tertiary: { outpatient: 20000, prescription: 20000 }
  };

  function num(v) {
    var n = Number(v);
    if (!isFinite(n) || n < 0) return 0;
    return n;
  }

  function roundWon(v) {
    return Math.max(0, Math.round(v));
  }

  function variantOf(gen, variantValue) {
    var g = GENERATIONS[String(gen)];
    if (!g) return null;
    for (var i = 0; i < g.variants.length; i++) {
      if (g.variants[i].value === variantValue) return g.variants[i];
    }
    return g.variants[0];
  }

  /**
   * input: {
   *   generation: "1".."5", variant: string,
   *   visitType: "inpatient" | "outpatient" | "prescription",
   *   hospital: "clinic" | "tertiary",
   *   covered: number, noncovered: number, visits: number,
   *   kbRate: number (0~100, 5세대 급여 통원용; 미입력 시 20)
   * }
   */
  function compute(input) {
    input = input || {};
    var gen = String(input.generation || "4");
    var gdef = GENERATIONS[gen] || GENERATIONS["4"];
    var variant = variantOf(gen, input.variant);
    var rG = variant.rG;
    var rN = variant.rN;
    var visitType = input.visitType || "outpatient";
    var hospital = input.hospital === "tertiary" ? "tertiary" : "clinic";
    var covered = num(input.covered);
    var noncovered = num(input.noncovered);
    var visits = Math.max(1, Math.floor(num(input.visits) || 1));
    if (visitType === "inpatient") visits = 1;
    var kbRate = input.kbRate === "" || input.kbRate == null ? 0.2 : Math.min(1, Math.max(0, num(input.kbRate) / 100));

    var total = covered + noncovered;
    var coveredSelf = 0, noncoveredSelf = 0, notes = [];

    if (visitType === "inpatient") {
      coveredSelf = covered * rG;
      noncoveredSelf = noncovered * rN;
      notes.push("입원: 자기부담률 " + pct(rG) + " (급여)" + (rN < 1 ? " / " + pct(rN) + " (비급여)" : " · 비급여 특약 미가입"));
      if (gen === "5" && variant.value === "severe") notes.push("5세대 중증 입원(상급·종합병원)은 연간 자기부담 상한 500만원이 있습니다(미반영).");
      if (gen === "1" || gen === "2" || gen === "3") notes.push("1~3세대는 연간 자기부담금이 200만원을 초과하면 초과분을 보상하는 약관 구조가 있습니다(미반영).");
    } else {
      var g = covered / visits;
      var n = noncovered / visits;
      var minG = MIN_DEDUCT[hospital][visitType] || 10000;
      var perVisitSelfG = 0, perVisitSelfN = 0;

      if (gdef.deductible === "none") {
        perVisitSelfG = g * rG;
        perVisitSelfN = n * rN;
        notes.push("통원: 자기부담률 " + pct(rG) + "만 반영(1세대 통원 공제금액은 상품별 상이).");
      } else if (gdef.deductible === "fixed") {
        // 2세대: 회당 고정 공제금액을 총액에서 차감한 뒤 보상비율 적용
        var fixedD = visitType === "prescription" ? 8000 : (hospital === "tertiary" ? 20000 : 10000);
        var T = g + n;
        var ded = Math.min(T, fixedD);
        var base = T - ded;
        var weightedCoverage = T > 0 ? (g * (1 - rG) + n * (1 - rN)) / T : 0;
        var payoutPer = base * weightedCoverage;
        perVisitSelfG = 0; perVisitSelfN = 0; // 아래에서 비율 배분
        var selfPer = T - payoutPer;
        notes.push("통원: 회당 공제금액 " + won(fixedD) + " 차감 후 보상률(급여 " + pct(1 - rG) + " / 비급여 " + pct(1 - rN) + ") 적용.");
        var self2 = selfPer * visits;
        var split = splitByCost(self2, g * visits, n * visits);
        coveredSelf = split.g; noncoveredSelf = split.n;
        var payout2 = Math.max(0, total - coveredSelf - noncoveredSelf);
        return finish(gen, gdef, variant, rG, rN, total, coveredSelf, noncoveredSelf, payout2, notes);
      } else if (gdef.deductible === "max") {
        // 3세대: 회당 공제금액 = max(최소 공제금액, 자기부담률 적용액)
        var minD3 = visitType === "prescription" ? 8000 : minG;
        var T3 = g + n;
        var d3 = Math.min(T3, Math.max(minD3, g * rG + n * rN));
        perVisitSelfG = 0; perVisitSelfN = 0;
        var self3 = d3 * visits;
        var split3 = splitByCost(self3, covered, noncovered);
        coveredSelf = split3.g; noncoveredSelf = split3.n;
        var payout3 = Math.max(0, total - coveredSelf - noncoveredSelf);
        notes.push("통원: 회당 공제금액 = max(" + won(minD3) + ", 자기부담률 적용액) = " + won(d3) + " (회당), " + visits + "회 기준.");
        return finish(gen, gdef, variant, rG, rN, total, coveredSelf, noncoveredSelf, payout3, notes);
      } else if (gdef.deductible === "split") {
        // 4세대: 급여 max(20%, 최소공제), 비급여 max(30%, 3만원)
        perVisitSelfG = g > 0 ? Math.min(g, Math.max(g * rG, minG)) : 0;
        perVisitSelfN = n > 0 ? Math.min(n, Math.max(n * rN, 30000)) : 0;
        notes.push("통원: 급여 공제 max(" + pct(rG) + ", " + won(minG) + "), 비급여 공제 max(" + pct(rN) + ", " + won(30000) + ") (회당).");
      } else if (gdef.deductible === "split5") {
        // 5세대
        var gDed = g > 0 ? Math.max(g * rG, g * kbRate, minG) : 0;
        perVisitSelfG = g > 0 ? Math.min(g, gDed) : 0;
        if (n > 0) {
          if (rN >= 1) {
            perVisitSelfN = n; // 비급여 특약 미가입 → 전액 본인부담
          } else if (variant.value === "severe") {
            perVisitSelfN = Math.min(n, Math.max(n * rN, 30000));
          } else {
            perVisitSelfN = Math.min(n, Math.max(n * rN, 50000));
          }
        }
        notes.push("통원 급여: max(건강보험 본인부담률 " + pct(kbRate) + ", 20%, " + won(minG) + ") 공제 (회당).");
        if (n > 0 && rN < 1) {
          notes.push("통원 비급여(" + (variant.value === "severe" ? "중증" : "비중증") + "): max(" + pct(rN) + ", " + won(variant.value === "severe" ? 30000 : 50000) + ") 공제 (회당).");
        } else if (n > 0) {
          notes.push("비급여 특약 미가입: 비급여 의료비는 보상 대상이 아닌 것으로 계산했습니다.");
        }
      }

      coveredSelf = perVisitSelfG * visits;
      noncoveredSelf = perVisitSelfN * visits;
    }

    coveredSelf = Math.min(covered, coveredSelf);
    noncoveredSelf = Math.min(noncovered, noncoveredSelf);
    var payout = Math.max(0, total - coveredSelf - noncoveredSelf);
    return finish(gen, gdef, variant, rG, rN, total, coveredSelf, noncoveredSelf, payout, notes);
  }

  function splitByCost(selfTotal, gTotal, nTotal) {
    var T = gTotal + nTotal;
    if (T <= 0) return { g: 0, n: 0 };
    var gPart = selfTotal * (gTotal / T);
    return { g: gPart, n: selfTotal - gPart };
  }

  function finish(gen, gdef, variant, rG, rN, total, coveredSelf, noncoveredSelf, payout, notes) {
    coveredSelf = roundWon(Math.min(coveredSelf, total));
    noncoveredSelf = roundWon(Math.min(noncoveredSelf, Math.max(0, total - coveredSelf)));
    payout = roundWon(Math.max(0, total - coveredSelf - noncoveredSelf));
    // 반올림 오차 보정
    var diff = roundWon(total) - coveredSelf - noncoveredSelf - payout;
    if (diff !== 0) payout = Math.max(0, payout + diff);
    return {
      generation: gen,
      generationLabel: gdef.label,
      variant: variant.value,
      variantLabel: variant.label,
      rG: rG,
      rN: rN,
      total: roundWon(total),
      selfPay: coveredSelf + noncoveredSelf,
      coveredSelfPay: coveredSelf,
      noncoveredSelfPay: noncoveredSelf,
      payout: payout,
      notes: notes
    };
  }

  function pct(x) {
    var v = Math.round(x * 1000) / 10;
    return (v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)) + "%";
  }

  function won(v) {
    return Math.round(v).toLocaleString("ko-KR") + "원";
  }

  /* ── 화면 바인딩 ───────────────────────────── */
  function init() {
    var form = document.getElementById("calc-form");
    if (!form || !global.document) return;

    var elGen = document.getElementById("generation");
    var elVariant = document.getElementById("variant");
    var elVisit = document.getElementById("visitType");
    var elHospital = document.getElementById("hospital");
    var elCovered = document.getElementById("covered");
    var elNoncovered = document.getElementById("noncovered");
    var elVisits = document.getElementById("visits");
    var elKbRate = document.getElementById("kbRate");
    var elKbWrap = document.getElementById("kbRate-wrap");
    var elVisitsWrap = document.getElementById("visits-wrap");
    var elHospitalWrap = document.getElementById("hospital-wrap");

    var outSelf = document.getElementById("out-self");
    var outPayout = document.getElementById("out-payout");
    var outBreak = document.getElementById("out-breakdown");
    var outNotes = document.getElementById("out-notes");
    var outGenNote = document.getElementById("out-gen-note");

    function fillVariants() {
      var g = GENERATIONS[elGen.value] || GENERATIONS["4"];
      var prev = elVariant.value;
      elVariant.innerHTML = "";
      g.variants.forEach(function (v) {
        var opt = document.createElement("option");
        opt.value = v.value;
        opt.textContent = v.label;
        elVariant.appendChild(opt);
      });
      var exists = g.variants.some(function (v) { return v.value === prev; });
      elVariant.value = exists ? prev : g.variants[0].value;
    }

    function toggleFields() {
      var gen = elGen.value;
      var isInpatient = elVisit.value === "inpatient";
      elVisitsWrap.style.display = isInpatient ? "none" : "";
      elKbWrap.style.display = (gen === "5" && !isInpatient) ? "" : "none";
      elHospitalWrap.style.display = isInpatient ? "none" : "";
    }

    function formatNumberInput(el) {
      // 숫자 외 문자 제거 (콤마 허용)
      var raw = el.value.replace(/[^\d]/g, "");
      el.value = raw;
    }

    function render() {
      var result = compute({
        generation: elGen.value,
        variant: elVariant.value,
        visitType: elVisit.value,
        hospital: elHospital.value,
        covered: elCovered.value,
        noncovered: elNoncovered.value,
        visits: elVisits.value,
        kbRate: elKbRate.value
      });

      outSelf.textContent = result.selfPay.toLocaleString("ko-KR") + "원";
      outPayout.textContent = result.payout.toLocaleString("ko-KR") + "원";

      var rows = [
        ["총 의료비(입력 합계)", result.total.toLocaleString("ko-KR") + "원"],
        ["급여 본인부담 중 자기부담", result.coveredSelfPay.toLocaleString("ko-KR") + "원"],
        ["비급여 중 자기부담", result.noncoveredSelfPay.toLocaleString("ko-KR") + "원"],
        ["적용 자기부담률", "급여 " + pct(result.rG) + " · 비급여 " + (result.rN >= 1 ? "보장 제외" : pct(result.rN))],
        ["가입 세대", result.generationLabel],
        ["세부 유형", result.variantLabel]
      ];
      outBreak.innerHTML = rows.map(function (r) {
        return '<li><span>' + r[0] + '</span><strong>' + r[1] + '</strong></li>';
      }).join("");

      outNotes.innerHTML = result.notes.map(function (n) { return "<li>" + n + "</li>"; }).join("");
      var g = GENERATIONS[elGen.value];
      outGenNote.textContent = g ? g.note : "";
    }

    elGen.addEventListener("change", function () { fillVariants(); toggleFields(); render(); });
    elVisit.addEventListener("change", function () { toggleFields(); render(); });
    [elVariant, elHospital, elKbRate].forEach(function (el) {
      el.addEventListener("change", render);
    });
    [elCovered, elNoncovered, elVisits, elKbRate].forEach(function (el) {
      el.addEventListener("input", render);
      el.addEventListener("blur", function () {
        if (el.value !== "") formatNumberInput(el);
        render();
      });
    });

    fillVariants();
    toggleFields();
    render();
  }

  /* ── 내장 자가검증 (브라우저 콘솔·검수용) ─────────── */
  function selfTest() {
    var cases = [
      {
        name: "4세대 외래(병·의원): 급여 10만 / 비급여 50만",
        input: { generation: "4", variant: "only", visitType: "outpatient", hospital: "clinic", covered: 100000, noncovered: 500000, visits: 1 },
        expect: { selfPay: 170000, payout: 430000 }
      },
      {
        name: "4세대 입원: 급여 100만 / 비급여 100만",
        input: { generation: "4", variant: "only", visitType: "inpatient", covered: 1000000, noncovered: 1000000, visits: 1 },
        expect: { selfPay: 500000, payout: 1500000 }
      },
      {
        name: "5세대 비중증 외래: 급여 50만 / 비급여 50만",
        input: { generation: "5", variant: "nonsevere", visitType: "outpatient", hospital: "clinic", covered: 500000, noncovered: 500000, visits: 1, kbRate: 20 },
        expect: { selfPay: 350000, payout: 650000 }
      },
      {
        name: "5세대 중증 입원: 급여 100만 / 비급여 100만",
        input: { generation: "5", variant: "severe", visitType: "inpatient", covered: 1000000, noncovered: 1000000, visits: 1 },
        expect: { selfPay: 500000, payout: 1500000 }
      },
      {
        name: "3세대 외래: 급여 10만 / 비급여 20만 (선택형)",
        input: { generation: "3", variant: "select", visitType: "outpatient", hospital: "clinic", covered: 100000, noncovered: 200000, visits: 1 },
        expect: { selfPay: 50000, payout: 250000 }
      },
      {
        name: "2세대 외래(의원): 급여 10만 / 비급여 0 (선택형Ⅰ 10%)",
        input: { generation: "2", variant: "select1", visitType: "outpatient", hospital: "clinic", covered: 100000, noncovered: 0, visits: 1 },
        expect: { selfPay: 19000, payout: 81000 }
      },
      {
        name: "1세대 입원: 급여 100만 / 비급여 50만 (자기부담 0%)",
        input: { generation: "1", variant: "zero", visitType: "inpatient", covered: 1000000, noncovered: 500000, visits: 1 },
        expect: { selfPay: 0, payout: 1500000 }
      },
      {
        name: "5세대 비급여 특약 미가입: 비급여 100만 전액 본인부담",
        input: { generation: "5", variant: "none", visitType: "outpatient", hospital: "clinic", covered: 100000, noncovered: 1000000, visits: 1, kbRate: 20 },
        expect: { selfPay: 1020000, payout: 80000 }
      }
    ];
    var passed = 0;
    var details = cases.map(function (c) {
      var r = compute(c.input);
      var ok = r.selfPay === c.expect.selfPay && r.payout === c.expect.payout;
      if (ok) passed++;
      return { name: c.name, ok: ok, got: { selfPay: r.selfPay, payout: r.payout }, expect: c.expect };
    });
    return { total: cases.length, passed: passed, details: details };
  }

  global.ChungguCalc = { compute: compute, selfTest: selfTest, GENERATIONS: GENERATIONS };

  if (global.document) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})(typeof window !== "undefined" ? window : this);
