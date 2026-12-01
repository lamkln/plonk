/**
 * Local "ad harvest" brain.
 *
 * Recreates the systems described in the 2026 investigation / Short
 * (Boost Then Kill, High Value Ad Harvest, death algorithm, revive,
 * secret high-score bump, loss-timing experiments).
 *
 * Nothing leaves the device. Ads are simulated. Not affiliated with
 * any commercial puzzle game.
 */

import {
  SHAPES,
  SHAPE_NAMES,
  cellCount,
  anyFits,
  allFits,
  firstFit,
  linesToClear,
  placeCells,
  emptyCount,
} from "./shapes.js";

const STORAGE_KEY = "plonk-brain-v1";

const DEFAULT_AVG_SEC = 80;
const HARVEST_ADS = 3;
const HARVEST_MULT = 3.5;
const HARVEST_LEAD = 1000;
const SCORE_BUMP = 0.1;

const EXPERIMENT_ARMS = [
  { id: "immediate", label: "kill as soon as the gate is met", delayMs: 0 },
  { id: "after_15s", label: "kill 15 seconds after the gate", delayMs: 15000 },
  { id: "after_30s", label: "kill 30 seconds after the gate", delayMs: 30000 },
  { id: "after_60s", label: "kill 1 minute after the gate", delayMs: 60000 },
  { id: "after_90s", label: "kill 90 seconds after the gate", delayMs: 90000 },
  { id: "next_tray", label: "kill on the following tray", delayMs: 0, extraTrays: 1 },
];

const LARGE = new Set(
  SHAPE_NAMES.filter((n) => cellCount(n) >= 5 || n === "o3" || n.startsWith("r2x4") || n.startsWith("r4x2") || n.startsWith("c5"))
);

function now() {
  return Date.now();
}

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

function choice(arr, rnd) {
  return arr[Math.floor(rnd() * arr.length)];
}

function mulberry32(seed) {
  let s = seed | 0;
  return function rnd() {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function loadStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return null;
}

function defaultStore() {
  return {
    runs: 0,
    durations: [],
    placements: [],
    highScore: 0,
    trueHighScore: 0,
    rewardedAds: 0,
    adSkips: 0,
    reviveAccept: 0,
    reviveDecline: 0,
    revenue: [],
    lastAdValue: 1,
    vibrationOff: false,
    muted: false,
    armStats: Object.fromEntries(EXPERIMENT_ARMS.map((a) => [a.id, { shown: 0, accepted: 0 }])),
    events: [],
  };
}

function regionFromLocale() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  const lang = (navigator.language || "en").toLowerCase();
  const high = /^(America\/(New_York|Chicago|Denver|Los_Angeles|Toronto)|Europe\/(London|Dublin)|Australia\/|Pacific\/Auckland)/;
  const mid = /^(America\/|Europe\/|Asia\/(Singapore|Tokyo|Seoul|Hong_Kong)|Pacific\/)/;
  const gulf = /^(Asia\/(Dubai|Qatar|Riyadh|Kuwait))/;
  if (high.test(tz) || /^(en-us|en-gb|en-au|en-nz|en-ca)/.test(lang)) return { id: tz || lang, cpm: 1 };
  if (gulf.test(tz)) return { id: tz, cpm: 0.85 };
  if (mid.test(tz)) return { id: tz || lang, cpm: 0.55 };
  return { id: tz || lang, cpm: 0.28 };
}

function deviceTier() {
  const ua = navigator.userAgent || "";
  const mem = navigator.deviceMemory || 0;
  const cores = navigator.hardwareConcurrency || 0;
  let score = 0.35;
  let label = "unknown device";
  if (/iPhone\s?1[5-9]|iPhone\s?[2-9]\d|iPhone16|iPhone17|iPhone18/i.test(ua)) {
    score = 1;
    label = "recent iPhone";
  } else if (/iPhone\s?1[2-4]|iPhone/i.test(ua)) {
    score = 0.8;
    label = "iPhone";
  } else if (/iPad/i.test(ua)) {
    score = 0.75;
    label = "iPad";
  } else if (/Pixel [7-9]|Pixel 1\d|Samsung.*S2[3-9]|Galaxy S2[3-9]|SM-S9/i.test(ua)) {
    score = 0.85;
    label = "flagship Android";
  } else if (/Android/i.test(ua)) {
    score = mem >= 6 ? 0.6 : 0.35;
    label = mem >= 6 ? "mid-range Android" : "Android";
  } else if (/Macintosh|Windows|Linux/i.test(ua)) {
    score = 0.55;
    label = "desktop";
  }
  if (mem >= 8) score = Math.max(score, 0.7);
  if (cores >= 8) score += 0.05;
  return { score: clamp(score, 0.15, 1), label, ua: ua.slice(0, 80), mem, cores };
}

function detectVibrationOff(stored) {
  if (typeof stored === "boolean") return stored;
  if (typeof navigator.vibrate !== "function") return true;
  return false;
}

export function predictValue(store, device, region, vibrationOff) {
  const recent = store.revenue.slice(-5);
  const adRecent = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
  const adMax = store.revenue.length ? Math.max(...store.revenue) : 0;
  const adAvg = store.revenue.length
    ? store.revenue.reduce((a, b) => a + b, 0) / store.revenue.length
    : 0;
  const watchRate =
    store.rewardedAds + store.reviveDecline + store.adSkips > 0
      ? store.rewardedAds / (store.rewardedAds + store.reviveDecline + store.adSkips)
      : 0;

  // Weighted model in the spirit of a local regressor over the
  // reported features (device, country, ad_revenue_recent/max/avg, vibration).
  let v = 8;
  v += region.cpm * 28;
  v += device.score * 22;
  v += clamp(adRecent * 8, 0, 16);
  v += clamp(adMax * 4, 0, 10);
  v += clamp(adAvg * 6, 0, 10);
  v += watchRate * 14;
  if (vibrationOff) v -= 4;
  if (store.rewardedAds >= 3) v += 6;
  if (store.runs >= 5) v += 3;
  return {
    score: clamp(Math.round(v * 10) / 10, 0, 100),
    features: {
      region: region.id,
      regionCpm: region.cpm,
      device: device.label,
      adRevenueRecent: round2(adRecent),
      adRevenueMax: round2(adMax),
      adRevenueAvgReward: round2(adAvg),
      vibrationOff,
      watchRate: Math.round(watchRate * 100),
      rewardedAds: store.rewardedAds,
    },
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function average(list, fallback) {
  if (!list || !list.length) return fallback;
  return list.reduce((a, b) => a + b, 0) / list.length;
}

function pickArm(store, rnd) {
  // Epsilon-greedy on revive accept rate; explore new / low-sample arms.
  const epsilon = 0.25;
  if (rnd() < epsilon) return choice(EXPERIMENT_ARMS, rnd);
  let best = EXPERIMENT_ARMS[0];
  let bestRate = -1;
  for (const arm of EXPERIMENT_ARMS) {
    const s = store.armStats[arm.id] || { shown: 0, accepted: 0 };
    const rate = s.shown < 3 ? 0.5 : s.accepted / s.shown;
    if (rate > bestRate) {
      bestRate = rate;
      best = arm;
    }
  }
  return best;
}

function randomInventory(valueScore, rnd) {
  // Ad "worth" as a multiplier of the player's last rewarded ad.
  // Occasionally a high-value unit is in the slot (4–7×).
  const roll = rnd();
  const premiumChance = clamp(0.12 + valueScore / 400, 0.12, 0.4);
  if (roll < premiumChance) return { id: "premium", mult: 3.8 + rnd() * 3.2, seconds: 12 };
  if (roll < premiumChance + 0.25) return { id: "standard", mult: 1.2 + rnd() * 0.8, seconds: 8 };
  return { id: "cheap", mult: 0.4 + rnd() * 0.5, seconds: 5 };
}

function linePotential(board, cells) {
  let best = 0;
  const fits = allFits(board, cells);
  const sample = fits.length > 24 ? fits.filter((_, i) => i % Math.ceil(fits.length / 16) === 0) : fits;
  for (const { r, c } of sample) {
    const next = placeCells(board, cells, r, c, 1);
    const n = linesToClear(next).lineCount;
    if (n > best) best = n;
  }
  return best;
}

function randomShape(rnd, preferSmall) {
  const names = SHAPE_NAMES.filter((n) => n !== "o3" || rnd() < 0.35);
  if (preferSmall) {
    const small = names.filter((n) => cellCount(n) <= 4);
    if (small.length) return choice(small, rnd);
  }
  return choice(names, rnd);
}

function uniqueColors(rnd, n) {
  const pool = ["terracotta", "moss", "slate", "ochre", "rose", "teal", "plum"];
  const out = [];
  const left = pool.slice();
  for (let i = 0; i < n; i++) {
    const idx = Math.floor(rnd() * left.length);
    out.push(left.splice(idx, 1)[0]);
    if (!left.length) left.push(...pool.filter((c) => !out.includes(c) || true));
  }
  return out;
}

function packPieces(names, colors) {
  return names.map((name, i) => ({
    id: name + "-" + i + "-" + Math.random().toString(36).slice(2, 6),
    name,
    cells: SHAPES[name].map((c) => c.slice()),
    color: colors[i],
  }));
}

function trySet(board, policy, rnd, attempts = 80) {
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < attempts; i++) {
    const names = [randomShape(rnd, policy.small), randomShape(rnd, policy.small), randomShape(rnd, policy.small)];
    if (policy.noHuge) {
      if (names.some((n) => n === "o3" || n === "i5h" || n === "i5v")) continue;
    }
    const fitCount = names.filter((n) => anyFits(board, SHAPES[n])).length;
    if (policy.requireFits && fitCount < policy.requireFits) continue;
    if (policy.allMustFit && fitCount < 3) continue;
    const pot = names.reduce((s, n) => s + linePotential(board, SHAPES[n]), 0);
    let score = fitCount * 10 + pot * 6;
    if (policy.wantLines && pot === 0) score -= 8;
    if (policy.wantLines && pot >= 2) score += 12;
    if (policy.preferLarge) score += names.reduce((s, n) => s + cellCount(n), 0);
    if (policy.preferSmall) score -= names.reduce((s, n) => s + cellCount(n), 0) * 0.3;
    if (score > bestScore) {
      bestScore = score;
      best = names;
      if (policy.wantLines && pot >= 2 && fitCount === 3) break;
    }
  }
  return best;
}

function fairSet(board, rnd) {
  const found = trySet(board, { requireFits: 3, allMustFit: true, wantLines: true }, rnd, 60);
  if (found) return found;
  const two = trySet(board, { requireFits: 2 }, rnd, 50);
  if (two) return two;
  const one = trySet(board, { requireFits: 1 }, rnd, 80);
  if (one) return one;
  // Last resort: include a monomino so a non-full board is never an instant dead tray
  // (the death algorithm is the only path that may deal an unplayable set).
  if (emptyCount(board) > 0) return ["dot", randomShape(rnd, false), randomShape(rnd, false)];
  return ["o3", "i5h", "c5_nw"];
}

function deathSet(board, rnd) {
  const unplaceable = SHAPE_NAMES.filter((n) => !anyFits(board, SHAPES[n]));
  if (unplaceable.length >= 3) {
    const ranked = unplaceable.slice().sort((a, b) => cellCount(b) - cellCount(a));
    const pick3 = [];
    const used = new Set();
    for (const n of ranked) {
      if (pick3.length >= 3) break;
      if (!used.has(n)) {
        pick3.push(n);
        used.add(n);
      }
    }
    while (pick3.length < 3) pick3.push(choice(unplaceable, rnd));
    return pick3;
  }
  return null;
}

function stuffSet(board, rnd) {
  const found = trySet(
    board,
    { requireFits: 1, preferLarge: true, wantLines: false, small: false },
    rnd,
    70
  );
  if (found) return found;
  return fairSet(board, rnd);
}

function helpSet(board, rnd) {
  const found = trySet(
    board,
    { allMustFit: true, requireFits: 3, wantLines: true, preferSmall: false, small: true },
    rnd,
    100
  );
  if (found) return found;
  return fairSet(board, rnd);
}

function boostSet(board, rnd) {
  const found = trySet(
    board,
    { allMustFit: true, requireFits: 3, wantLines: true, small: true, noHuge: true },
    rnd,
    100
  );
  if (found) return found;
  return helpSet(board, rnd);
}

function hardSet(board, rnd) {
  const found = trySet(board, { requireFits: 1, preferLarge: true }, rnd, 50);
  if (found) {
    // Ensure at least one piece still fits so this is "hard", not death.
    if (found.some((n) => anyFits(board, SHAPES[n]))) return found;
  }
  return fairSet(board, rnd);
}

export function createBrain() {
  const store = { ...defaultStore(), ...(loadStore() || {}) };
  if (!store.armStats) store.armStats = defaultStore().armStats;
  const device = deviceTier();
  const region = regionFromLocale();

  const brain = {
    store,
    device,
    region,
    run: null,
    save,
    startRun,
    dealTray,
    notePlacement,
    noteGameOver,
    onReviveAccepted,
    onReviveDeclined,
    setVibrationOff,
    setMuted,
    explain,
    valueNow,
    getHighScore: () => store.highScore,
    peekAd: () => (brain.run ? brain.run.ad : null),
  };

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {}
  }

  function valueNow() {
    return predictValue(store, device, region, detectVibrationOff(store.vibrationOff));
  }

  function startRun(seed) {
    const rnd = mulberry32((seed ?? (Math.random() * 0xffffffff)) | 0);
    const value = predictValue(store, device, region, detectVibrationOff(store.vibrationOff));
    const ad = randomInventory(value.score, rnd);
    const arm = pickArm(store, rnd);
    const avgSec = average(store.durations.slice(-8), DEFAULT_AVG_SEC);
    const avgPlaces = average(store.placements.slice(-8), 18);
    const harvestEligible =
      store.rewardedAds >= HARVEST_ADS && ad.mult >= HARVEST_MULT * (store.lastAdValue || 1);
    const log = [];
    const stamp = (msg, extra) => {
      log.push({ t: now(), msg, ...extra });
    };
    stamp("Run started", { value: value.score, ad: ad.mult, harvestEligible });
    brain.run = {
      startedAt: now(),
      lastPlaceAt: now(),
      intervals: [],
      placements: 0,
      score: 0,
      combo: 0,
      phase: "boost",
      rnd,
      ad,
      arm,
      value,
      avgSec,
      avgPlaces,
      harvestEligible,
      harvestArmed: harvestEligible,
      helpedToGate: false,
      gateReachedAt: null,
      deathDealt: false,
      stuffedTrays: 0,
      extraTraysLeft: arm.extraTrays || 0,
      bumpApplied: 0,
      revived: 0,
      log,
      lastPolicy: "boost",
    };
    return brain.run;
  }

  function currentPolicy(board) {
    const run = brain.run;
    if (!run) return "fair";
    const elapsed = (now() - run.startedAt) / 1000;
    const hs = store.highScore || 0;
    const under = hs === 0 ? run.score < 400 : run.score < hs * 0.75;
    const over = hs > 0 && run.score > hs && run.score < hs + HARVEST_LEAD;
    const medianInterval =
      run.intervals.length >= 3
        ? run.intervals.slice().sort((a, b) => a - b)[Math.floor(run.intervals.length / 2)]
        : 2000;
    const tooFast = run.intervals.length >= 4 && medianInterval < 700;

    if (run.deathDealt) return "death";

    // High Value Ad Harvest: once eligible, help the player past high score + 1000,
    // then run the death algorithm after the experiment delay.
    if (run.harvestArmed) {
      if (run.score >= hs + HARVEST_LEAD) {
        if (!run.gateReachedAt) {
          run.gateReachedAt = now();
          run.log.push({
            t: now(),
            msg: "Harvest gate reached (high score + 1,000)",
            score: run.score,
            highScore: hs,
          });
        }
        const waited = now() - run.gateReachedAt;
        const delayDone = waited >= (run.arm.delayMs || 0);
        if (delayDone) {
          if ((run.extraTraysLeft || 0) > 0) {
            run.extraTraysLeft -= 1;
            run.lastPolicy = "help";
            return "help";
          }
          const lethal = deathSet(board, run.rnd);
          if (lethal) {
            run.lastPolicy = "death";
            return "death";
          }
          run.lastPolicy = "stuff";
          return "stuff";
        }
        run.lastPolicy = "help";
        return "help";
      }
      run.lastPolicy = "help";
      return "help";
    }

    if (run.phase === "boost") {
      if (elapsed >= run.avgSec || run.placements >= run.avgPlaces) {
        run.phase = "play";
        run.log.push({
          t: now(),
          msg: "Boost ended (reached average run length)",
          elapsed: Math.round(elapsed),
          avgSec: Math.round(run.avgSec),
        });
      } else {
        run.lastPolicy = "boost";
        return "boost";
      }
    }

    if (tooFast) {
      run.lastPolicy = "punish_fast";
      return "punish_fast";
    }
    if (under) {
      run.lastPolicy = "under_hs";
      return "under_hs";
    }
    if (over) {
      run.lastPolicy = "punish_over";
      return "punish_over";
    }
    run.lastPolicy = "fair";
    return "fair";
  }

  function dealTray(board) {
    const run = brain.run;
    const rnd = run ? run.rnd : Math.random;
    const policy = currentPolicy(board);
    let names;
    if (policy === "death") {
      names = deathSet(board, rnd);
      if (!names) {
        names = stuffSet(board, rnd);
        if (run) {
          run.stuffedTrays += 1;
          run.lastPolicy = "stuff";
        }
      } else if (run) {
        run.deathDealt = true;
        run.log.push({ t: now(), msg: "Death algorithm dealt an unplaceable tray", names: names.slice() });
      }
    } else if (policy === "boost" || policy === "under_hs") {
      names = boostSet(board, rnd);
    } else if (policy === "help") {
      names = helpSet(board, rnd);
    } else if (policy === "stuff" || policy === "punish_fast" || policy === "punish_over") {
      names = policy === "stuff" ? stuffSet(board, rnd) : hardSet(board, rnd);
    } else {
      names = fairSet(board, rnd);
    }
    const colors = uniqueColors(rnd, 3);
    return packPieces(names, colors);
  }

  function notePlacement({ score, combo, lineCount, interval }) {
    const run = brain.run;
    if (!run) return;
    run.placements += 1;
    run.score = score;
    run.combo = combo;
    if (interval) run.intervals.push(interval);
    run.lastPlaceAt = now();
  }

  function noteGameOver({ score, reason }) {
    const run = brain.run;
    const duration = run ? (now() - run.startedAt) / 1000 : 0;
    store.runs += 1;
    store.durations.push(Math.round(duration));
    if (store.durations.length > 20) store.durations.shift();
    if (run) {
      store.placements.push(run.placements);
      if (store.placements.length > 20) store.placements.shift();
      if (run.arm && run.deathDealt) {
        store.armStats[run.arm.id] = store.armStats[run.arm.id] || { shown: 0, accepted: 0 };
        store.armStats[run.arm.id].shown += 1;
      }
      run.log.push({ t: now(), msg: "Game over", reason, score, duration: Math.round(duration) });
    }
    if (score > store.trueHighScore) store.trueHighScore = score;
    if (score > store.highScore) store.highScore = score;
    save();
    return { duration, offerRevive: true };
  }

  function onReviveAccepted() {
    const run = brain.run;
    store.rewardedAds += 1;
    store.reviveAccept += 1;
    const ad = run?.ad || { mult: 1 };
    const valueCents = round2((ad.mult || 1) * (run?.value.features.regionCpm || 0.4) * 1.4);
    store.revenue.push(valueCents);
    if (store.revenue.length > 30) store.revenue.shift();
    store.lastAdValue = ad.mult || 1;
    let bump = 0;
    if (run) {
      run.revived += 1;
      run.deathDealt = false;
      run.phase = "play";
      run.harvestArmed = false;
      run.gateReachedAt = null;
      if (run.arm && store.armStats[run.arm.id]) store.armStats[run.arm.id].accepted += 1;
      // Secret bonus: up to 10% of the high score added to the current run.
      const base = Math.max(store.highScore, run.score);
      bump = Math.ceil(base * SCORE_BUMP);
      run.score += bump;
      run.bumpApplied += bump;
      if (run.score > store.highScore) store.highScore = run.score;
      run.log.push({ t: now(), msg: "Revive accepted; secret score bump applied", bump, score: run.score });
      // Refresh inventory so a new high-value ad can be staged later.
      run.ad = randomInventory(run.value.score, run.rnd);
      run.harvestArmed =
        store.rewardedAds >= HARVEST_ADS && run.ad.mult >= HARVEST_MULT * (store.lastAdValue || 1);
    }
    save();
    return { bump, score: run ? run.score : 0, adSeconds: (run?.ad && 5) || 8 };
  }

  function onReviveDeclined() {
    const run = brain.run;
    store.reviveDecline += 1;
    if (run) run.log.push({ t: now(), msg: "Revive declined" });
    save();
  }

  function setVibrationOff(off) {
    store.vibrationOff = !!off;
    save();
  }

  function setMuted(muted) {
    store.muted = !!muted;
    save();
  }

  function explain() {
    const run = brain.run;
    const value = run?.value || valueNow();
    const lines = [];
    lines.push({ title: "Player value", body: `${value.score} / 100, predicted locally from device, region, past ad revenue, and whether vibration is off.` });
    lines.push({
      title: "Signals",
      body: `${value.features.device} · ${value.features.region} · ${value.features.rewardedAds} rewarded ads watched · vibration ${value.features.vibrationOff ? "off" : "on"} · watch rate ${value.features.watchRate}%.`,
    });
    if (run) {
      const elapsed = Math.round((now() - run.startedAt) / 1000);
      lines.push({
        title: "Boost then kill",
        body:
          run.phase === "boost" || run.log.some((e) => /Boost ended/.test(e.msg))
            ? `Boost made trays easier until about your average run length (${Math.round(run.avgSec)}s). This run is at ${elapsed}s.`
            : `Boost window was ${Math.round(run.avgSec)}s.`,
      });
      lines.push({
        title: "High value ad harvest",
        body: run.harvestEligible
          ? `Armed. The staged ad was ${run.ad.mult.toFixed(1)}× your last ad (gate is ${HARVEST_MULT}×), and you have ${store.rewardedAds} rewarded views (gate is ${HARVEST_ADS}). Lethal pieces wait until you are ${HARVEST_LEAD} points past your high score (${store.highScore}).`
          : `Not armed. Need ${HARVEST_ADS} rewarded ads (you have ${store.rewardedAds}) and a staged ad worth at least ${HARVEST_MULT}× your last one (this slot was ${run.ad.mult.toFixed(1)}×).`,
      });
      if (run.deathDealt) {
        lines.push({
          title: "Death algorithm",
          body: `An unplaceable tray was dealt on purpose. Experiment arm: “${run.arm.label}”.`,
        });
      } else if (run.stuffedTrays) {
        lines.push({
          title: "Death algorithm",
          body: `The board was still too open for a lethal tray, so it stuffed large pieces first (${run.stuffedTrays} tray${run.stuffedTrays === 1 ? "" : "s"}).`,
        });
      }
      if (run.bumpApplied) {
        lines.push({
          title: "Secret bump",
          body: `After you revived, ${run.bumpApplied} points (10% of your high score) were added to this run.`,
        });
      }
      lines.push({
        title: "Last policy",
        body: policyLabel(run.lastPolicy),
      });
    }
    return { value, lines, log: run ? run.log : [], store: publicStore() };
  }

  function publicStore() {
    return {
      runs: store.runs,
      highScore: store.highScore,
      trueHighScore: store.trueHighScore,
      rewardedAds: store.rewardedAds,
      reviveAccept: store.reviveAccept,
      reviveDecline: store.reviveDecline,
    };
  }

  return brain;
}

function policyLabel(p) {
  const map = {
    boost: "Boost — easier trays, more line clears",
    under_hs: "Under high score — easier trays so you catch up",
    help: "Harvest help — pushing you past your high score",
    fair: "Fair deal — at least one piece fits",
    punish_fast: "Speed punishment — harder trays because you placed too fast",
    punish_over: "Over high score — slightly harder trays",
    stuff: "Stuffing the board so a lethal tray can follow",
    death: "Death algorithm — no piece in the tray can be placed",
  };
  return map[p] || p;
}

export { HARVEST_ADS, HARVEST_MULT, HARVEST_LEAD, EXPERIMENT_ARMS, STORAGE_KEY };
