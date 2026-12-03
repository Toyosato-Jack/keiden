// TOP5（WIN5風）：これから行われる5レースの1着を当てる独自プール
import { COURSES, WEATHERS, ROSTER } from './data.js?v=20261203-follow';
import { Track } from './track.js?v=20261203-follow';
import { createRace } from './setup.js?v=20261203-follow';
import { RNG } from './rng.js?v=20261203-follow';

export const TOP5_LEGS = 5;
export const TOP5_TAKEOUT = 0.3;
export const TOP5_UNIT = 100;
const GRADES = ['G1', 'G2', 'G3', 'OP', 'OP', 'G3'];

export function periodStartOf(raceNo) {
  return Math.floor((raceNo - 1) / TOP5_LEGS) * TOP5_LEGS + 1;
}
export function isSalesRace(raceNo) {
  return raceNo > 0 && (raceNo - 1) % TOP5_LEGS === 0;
}
export function legOf(raceNo, periodStart) {
  return raceNo - periodStart; // 0..4
}
export function isCurrentPeriod(state, raceNo) {
  return !!(state && !state.settled && raceNo >= state.periodStart && raceNo <= state.periodStart + TOP5_LEGS - 1);
}

export function serializeEntrant(e) {
  return {
    num: e.num, waku: e.waku, defId: e.def.id, cond: e.cond, aff: e.aff,
    condFactor: e.condFactor, affFactor: e.affFactor, stops: e.stops.slice(),
    tt: e.tt, history: (e.history || []).slice(),
  };
}
export function deserializeEntrants(list) {
  if (!Array.isArray(list) || list.length < 2) throw new Error('bad field');
  return list.map((e) => {
    if (!e || e.defId == null || e.num == null) throw new Error('bad entrant');
    const def = ROSTER.find((d) => d.id === e.defId);
    if (!def) throw new Error('unknown train ' + e.defId);
    return { num: e.num, waku: e.waku, def, cond: e.cond, aff: e.aff, condFactor: e.condFactor, affFactor: e.affFactor, stops: Array.isArray(e.stops) ? e.stops.slice() : [], tt: e.tt, history: (e.history || []).slice() };
  });
}

/** 保存されたTOP5番組が現行データで復元できるか。壊れていたら呼び出し側で破棄する。 */
export function periodIsUsable(state) {
  if (!state || typeof state !== 'object') return false;
  if (typeof state.periodStart !== 'number' || !Number.isFinite(state.periodStart)) return false;
  if (!Array.isArray(state.races) || state.races.length !== 5) return false;
  try {
    for (const r of state.races) {
      if (!r || !r.courseId || !Array.isArray(r.entrants)) return false;
      deserializeEntrants(r.entrants);
    }
    if (state.tickets != null && !Array.isArray(state.tickets)) return false;
    return true;
  } catch (e) {
    return false;
  }
}

// 基準タイムから簡易の勝率（発売時点の目安。本レースの単勝オッズとは別）
export function winProbsFromTt(entrants) {
  const scores = entrants.map((e) => Math.pow(1 / Math.max(e.tt, 1), 6) * (e.condFactor || 1) * (e.affFactor || 1));
  const s = scores.reduce((a, b) => a + b, 0) || 1;
  return scores.map((x) => x / s);
}

export function pickWeather(rng) {
  const wsum = WEATHERS.reduce((a, w) => a + w.w, 0);
  let x = rng.next() * wsum;
  for (const w of WEATHERS) { x -= w.w; if (x <= 0) return w; }
  return WEATHERS[0];
}

export async function generatePeriodRaces({ startRace, lastCourse, formHistory, tracks, rng, onRace }) {
  const races = [];
  let prev = lastCourse;
  for (let i = 0; i < TOP5_LEGS; i++) {
    const raceNo = startRace + i;
    const choices = COURSES.filter((c) => c.id !== prev);
    const course = rng.pick(choices.length ? choices : COURSES);
    prev = course.id;
    const laps = rng.chance(0.3) ? 2 : 1;
    const weather = pickWeather(rng);
    const track = tracks[course.id] || (tracks[course.id] = new Track(course));
    const grade = rng.pick(GRADES);
    const raceName = `${rng.pick(course.raceNames)}（${grade}）`;
    const seed = (rng.next() * 2 ** 31) >>> 0;
    const raceRng = new RNG(seed);
    const entrants = createRace({ raceNo, track, course, rng: raceRng, laps, weather, formHistory });
    const distance = Math.round(track.L * laps / 10) * 10;
    const winProb = winProbsFromTt(entrants);
    races.push({
      raceNo, courseId: course.id, courseName: course.name, laps, distance,
      weatherId: weather.id, weatherName: weather.name, weatherCond: weather.cond, grip: weather.grip,
      grade, raceName, seed,
      entrants: entrants.map(serializeEntrant),
      winProb,
    });
    if (onRace) await onRace(i, races[i]);
  }
  return races;
}

function sampleNum(race, tau, rng) {
  const w = race.entrants.map((e, i) => Math.pow(Math.max(1e-6, race.winProb[i]), tau));
  const s = w.reduce((a, b) => a + b, 0);
  let x = rng.next() * s;
  for (let i = 0; i < w.length; i++) { x -= w[i]; if (x <= 0) return race.entrants[i].num; }
  return race.entrants[race.entrants.length - 1].num;
}

export function favoriteNum(race) {
  let best = 0, bp = -1;
  race.entrants.forEach((e, i) => { if (race.winProb[i] > bp) { bp = race.winProb[i]; best = e.num; } });
  return best;
}

export function simulateTop5Crowd(races, rng) {
  const pool = {};
  let total = 0;
  const nB = rng.int(1600, 3200);
  const SCALE = 40;
  for (let i = 0; i < nB; i++) {
    const tau = rng.range(0.5, 1.35);
    const nT = 1 + Math.floor(Math.pow(rng.next(), 2) * 8);
    const unit = 100 * Math.max(1, Math.round(Math.exp(rng.normal() * 0.7 + 0.35)));
    for (let j = 0; j < nT; j++) {
      const key = races.map((r) => sampleNum(r, tau, rng)).join('-');
      pool[key] = (pool[key] || 0) + unit * SCALE;
      total += unit * SCALE;
    }
  }
  return { pool, total, bettors: nB * SCALE };
}

export function newPeriod({ periodStart, races, crowd, carryIn }) {
  return {
    periodStart,
    races,
    pool: crowd.pool,
    total: crowd.total,
    bettors: crowd.bettors,
    carryIn: carryIn || 0,
    salesClosed: false,
    winners: [], // 確定した1着（レース順）
    tickets: [],
    settled: false,
    result: null,
  };
}

export function addPool(state, key, amount) {
  state.pool[key] = (state.pool[key] || 0) + amount;
  state.total += amount;
}

export function netFund(state, extra = 0) {
  return (state.total + extra) * (1 - TOP5_TAKEOUT) + (state.carryIn || 0);
}

// 100円あたりの推定（または確定）払戻。投票0のときは extra を足した仮定。
export function payoutPer100(state, key, extra = 0) {
  const st = (state.pool[key] || 0) + extra;
  if (st <= 0) return 0;
  return Math.max(100, Math.floor((netFund(state, extra) / st) * 100 / 10) * 10);
}

export function payoutRange(state, keys, extraEach = 0) {
  if (!keys.length) return [0, 0];
  let mn = Infinity, mx = 0;
  for (const k of keys) {
    const v = payoutPer100(state, k, extraEach);
    mn = Math.min(mn, v); mx = Math.max(mx, v);
  }
  return [mn, mx];
}

export function expandLegs(legs) {
  const keys = [];
  const rec = (i, pre) => {
    if (i === legs.length) { keys.push(pre.join('-')); return; }
    for (const n of legs[i]) rec(i + 1, [...pre, n]);
  };
  rec(0, []);
  return keys;
}

export function fillPartial(legs, races, mode, rng) {
  return legs.map((sel, i) => {
    if (sel && sel.length) return [...sel];
    if (mode === 'fav') return [favoriteNum(races[i])];
    return [sampleNum(races[i], 0.85, rng)];
  });
}

export function randomKeys(races, count, rng) {
  const keys = [], seen = new Set();
  let guard = 0;
  while (keys.length < count && guard++ < count * 30) {
    const k = races.map((r) => sampleNum(r, 0.9, rng)).join('-');
    if (seen.has(k)) continue;
    seen.add(k);
    keys.push(k);
  }
  while (keys.length < count) keys.push(races.map((r) => r.entrants[rng.int(0, r.entrants.length - 1)].num).join('-'));
  return keys;
}

export function recordWinner(state, raceNo, num) {
  const i = legOf(raceNo, state.periodStart);
  if (i < 0 || i >= TOP5_LEGS) return;
  state.winners[i] = num;
  state.winners.length = Math.max(state.winners.length, i + 1);
}

export function settlePeriod(state) {
  if (state.winners.length < TOP5_LEGS) throw new Error('TOP5 not complete');
  const winningKey = state.winners.join('-');
  const stake = state.pool[winningKey] || 0;
  const net = netFund(state, 0);
  const hitTickets = Math.round(stake / 100); // 100円=1票（投票単位）
  if (stake > 0) {
    const per = Math.max(100, Math.floor((net / stake) * 100 / 10) * 10);
    state.result = { winningKey, payoutPer100: per, carryOut: 0, hit: true, hitTickets, net, stake };
  } else {
    state.result = { winningKey, payoutPer100: 0, carryOut: Math.floor(net), hit: false, hitTickets: 0, net, stake: 0 };
  }
  state.settled = true;
  return state.result;
}

export function userPayout(tickets, result) {
  if (!result || !result.hit) return 0;
  let p = 0;
  for (const t of tickets) {
    const keys = t.keys || [t.key];
    for (const k of keys) if (k === result.winningKey) p += Math.floor((result.payoutPer100 * t.amount) / 100);
  }
  return p;
}

export function ticketAlive(ticket, winners) {
  const keys = ticket.keys || [ticket.key];
  return keys.some((k) => {
    const parts = k.split('-').map(Number);
    return winners.every((w, i) => w == null || parts[i] === w);
  });
}

export function keyLegHits(key, winners) {
  return key.split('-').map(Number).map((n, i) => (winners[i] == null ? null : n === winners[i]));
}

export function formatKey(key, sep = '-') {
  return key.split('-').join(sep);
}
