// レースシミュレーション（描画非依存）
import { LANES, TAPER, XOVER, BASE_LAT } from './track.js?v=20261203-hidetrack';
import { RNG, clamp, smoothstep } from './rng.js?v=20261203-hidetrack';

export const CAR_LEN = 20;
export const CAR_GAP = 0.9;
export const N_CARS = 3;
export const TRAIN_LEN = N_CARS * CAR_LEN + (N_CARS - 1) * CAR_GAP;
const MIN_GAP = 10;
export const SIMCFG = { formSd: 0.025 };
const SAFE_BRAKE = 3.2;
const MAX_BRAKE = 5.5;

// 発車位置（馬番→位置）。若い番号ほど前列・本線
// 停車時の客扱い時間（秒）
const DWELL = { commuter: 3.6, metro: 3.4, limited: 4.6, shinkansen: 5.4, retro: 4.9 };
export const ACCEL_SCALE = 2.1;

export const GRID = [null, [1, 0], [2, 0], [0, 10], [3, 10], [1, -72], [2, -72], [0, -62], [3, -62], [1, -144], [2, -144]];

export class RaceSim {
  constructor(track, entrants, opts = {}) {
    this.track = track;
    this.laps = opts.laps || 1;
    this.D = this.laps * track.L;
    this.rng = new RNG(opts.seed ?? undefined);
    this.grip = opts.grip ?? 1;
    this.events = [];
    this.recordEvents = opts.recordEvents !== false;
    this.t = 0;
    this.started = false;
    this.finishedCount = 0;
    this.firstFinishT = null;
    this.done = false;
    this.finalAnnounced = false;
    this.lastLapAnnounced = 0;
    const startZone = track.zones.find((z) => z.start);
    this.trains = entrants.map((e) => {
      const [lane, s] = GRID[e.num];
      const r = this.rng;
      const tr = {
        e, num: e.num, s, v: 0, lane, oldLane: null, transEnd: -1e9,
        off0: LANES[lane], trans: [], pending: null,
        sidingZone: lane === 0 || lane === 3 ? startZone : null,
        used: new Set(), finished: false, finishT: null, rank: 0,
        ph: [r.range(0, 6.28), r.range(0, 6.28), r.range(0, 6.28)],
        form: r.normal() * SIMCFG.formSd,
        aggr: r.range(0.55, 0.95),
        delay: r.chance(0.08) ? r.range(1.5, 3.0) : r.range(0, 0.7),
        trouble: r.chance(0.12) ? { at: r.range(0.15, 0.9), dur: r.range(3.5, 7), t0: null } : null,
        waiting: false, vDes: 0, signalStop: null, laneLog: [],
        pressure: 0, yielding: false,
        burstUntil: 0, burstAmp: 0, nextBurst: r.range(6, 30),
        stopAt: null, dwell: 0, stopLapDone: -1, stopPlanLap: -1, stopsMade: 0,
        dwellBase: DWELL[e.def.type] ?? 4.5,
      };
      return tr;
    });
    this.order = this.trains.slice().sort((a, b) => b.s - a.s || a.num - b.num);
    this.order.forEach((t, i) => (t.rank = i + 1));
  }

  emit(ev) { if (this.recordEvents) { ev.t = this.t; this.events.push(ev); } }

  offsetAt(tr, s) {
    for (let i = tr.trans.length - 1; i >= 0; i--) {
      const tz = tr.trans[i];
      if (s >= tz.s0) {
        if (s >= tz.s1) return tz.o1;
        return tz.o0 + (tz.o1 - tz.o0) * smoothstep((s - tz.s0) / (tz.s1 - tz.s0));
      }
    }
    return tr.off0;
  }

  frontLanes(tr) { return tr.oldLane !== null && tr.s < tr.transEnd ? [tr.lane, tr.oldLane] : [tr.lane]; }
  bodyHas(tr, lane) { return tr.lane === lane || (tr.oldLane === lane && tr.s - TRAIN_LEN < tr.transEnd); }

  // 前方の障害（同じ線路上の列車・信号）
  obstacle(A) {
    const lanes = this.frontLanes(A);
    let best = { gap: Infinity, v: 99, B: null };
    for (const B of this.trains) {
      if (B === A) continue;
      if (!lanes.some((l) => this.bodyHas(B, l))) continue;
      const d = this.track.rel(B.s - A.s);
      if (d <= 0) continue;
      const gap = d - TRAIN_LEN;
      if (gap < best.gap) best = { gap, v: B.v, B };
    }
    for (const sp of [A.signalStop, A.stopAt]) {
      if (sp === null) continue;
      const g = sp - A.s;
      if (g >= -3 && g + MIN_GAP < best.gap) best = { gap: g + MIN_GAP, v: 0, B: null, signal: true };
    }
    return best;
  }

  laneSafe(A, lane, aheadNeed = 30) {
    for (const B of this.trains) {
      if (B === A || !this.bodyHas(B, lane)) continue;
      const d = this.track.rel(B.s - A.s);
      if (d > 0) { if (d - TRAIN_LEN < aheadNeed) return false; }
      else if (-d < TRAIN_LEN + 25 + 1.4 * B.v) return false;
    }
    return true;
  }
  // 合流：前の列車とは25m、後続とは自分が十分前にいれば合流可（後続が減速）
  mergeSafe(A, lane, ahead = 25) {
    for (const B of this.trains) {
      if (B === A || !this.bodyHas(B, lane)) continue;
      const d = this.track.rel(B.s - A.s);
      if (d > 0) { if (d - TRAIN_LEN < ahead) return false; }
      else if (-d < 15 + 1.1 * Math.max(0, B.v - A.v) + (B.v > A.v + 5 ? TRAIN_LEN * 0.6 : 0)) return false;
    }
    return true;
  }
  laneAheadGap(A, lane) {
    let g = Infinity, v = 99;
    for (const B of this.trains) {
      if (B === A || !this.bodyHas(B, lane)) continue;
      const d = this.track.rel(B.s - A.s);
      if (d > 0 && d - TRAIN_LEN < g) { g = d - TRAIN_LEN; v = B.v; }
    }
    return { g, v };
  }

  schedule(A, lane, s0, s1, o0, o1, kind) {
    A.trans.push({ s0, s1, o0, o1 });
    if (A.trans.length > 8) A.trans.shift();
    A.oldLane = A.lane; A.lane = lane; A.transEnd = s1;
    A.turnout = { s0, s1 };
    A.laneLog.push(kind);
  }

  desired(A) {
    const e = A.e, d = e.def;
    const p = clamp(A.s / this.D, 0, 1);
    let v = (d.top / 3.6) * e.condFactor * e.affFactor * (1 + A.form);
    if (p > 0.5) v *= 1 - (p - 0.5) * (1 - d.stamina) * 0.1;
    if (this.D - A.s < 550 && !A.finished) v *= 1 + d.burst * 0.035;
    const t = this.t;
    v *= 1 + 0.03 * Math.sin(t * 0.09 + A.ph[0]) + 0.015 * Math.sin(t * 0.27 + A.ph[1]) + 0.006 * Math.sin(t * 0.9 + A.ph[2]);
    if (A.trouble && A.trouble.t0 !== null && t - A.trouble.t0 < A.trouble.dur) v *= 0.6;
    // スパート（ノッチ全開）
    if (A.burstUntil > t) v *= 1 + A.burstAmp;
    else if (t > A.nextBurst && !A.finished) {
      A.burstUntil = t + this.rng.range(6, 12);
      A.burstAmp = this.rng.range(0.03, 0.07) * (0.6 + d.burst * 0.8);
      A.nextBurst = A.burstUntil + this.rng.range(10, 28);
    }
    if (A.finished) v *= 0.82;
    return v;
  }

  step(dt) {
    const tk = this.track;
    if (!this.started) { this.started = true; this.emit({ type: 'start' }); }
    this.t += dt;
    for (const A of this.trains) {
      if (this.t < A.delay) { A.vDes = 0; continue; }
      // 停車中（客扱い）
      if (A.dwell > 0) {
        A.dwell -= dt; A.v = 0;
        if (A.dwell <= 0) {
          A.dwell = 0; A.stopAt = null; A.stopLapDone = A.stopPlanLap; A.stopsMade++;
          this.emit({ type: 'stopDepart', num: A.num, station: A.stopZone?.name });
        }
        continue;
      }
      if (A.stopAt !== null && ((A.v < 0.6 && Math.abs(A.stopAt - A.s) < 4) || A.s > A.stopAt + 3)) {
        let dw = A.dwellBase + this.rng.range(-1.0, 3.0);
        let rush = false;
        if (this.rng.chance(0.08)) { dw += this.rng.range(2.5, 4); rush = true; }
        A.dwell = dw; A.v = 0;
        this.emit({ type: 'stopArrive', num: A.num, station: A.stopZone?.name, rush });
        continue;
      }
      if (A.delay > 1 && !A.lateEmitted) { A.lateEmitted = true; this.emit({ type: 'late', num: A.num }); }
      // トラブル
      if (A.trouble && A.trouble.t0 === null && A.s / this.D > A.trouble.at) { A.trouble.t0 = this.t; this.emit({ type: 'trouble', num: A.num }); }
      const vTop = this.desired(A);
      A.vDes = vTop;
      let vCap = vTop;
      const cf = Math.sqrt(A.e.def.corner * this.grip) * A.e.condFactor * A.e.affFactor * (1 + A.form);
      vCap = Math.min(vCap, tk.curveLimit(A.s) * cf, tk.curveLimit(A.s - TRAIN_LEN * 0.5) * cf, tk.curveLimit(A.s - TRAIN_LEN) * cf);
      // 分岐器制限
      const vTurn = (A.e.def.top / 3.6) * 0.86;
      if (A.turnout) {
        const { s0, s1 } = A.turnout;
        if (A.s - TRAIN_LEN > s1) A.turnout = null;
        else if (A.s >= s0) vCap = Math.min(vCap, vTurn);
        else vCap = Math.min(vCap, Math.sqrt(vTurn * vTurn + 2 * SAFE_BRAKE * (s0 - A.s)));
      }
      if (A.yielding && (A.lane === 0 || A.lane === 3)) vCap = Math.min(vCap, (A.e.def.top / 3.6) * 0.74);
      // 障害物
      this.decide(A);
      const ob = this.obstacle(A);
      if (ob.gap < 400) {
        const g = ob.gap - MIN_GAP;
        const lim = g > 0 ? Math.sqrt(ob.v * ob.v + 2 * SAFE_BRAKE * g) : Math.max(0, ob.v + g * 0.4);
        vCap = Math.min(vCap, lim);
      }
      A.blockGap = ob.gap; A.blockB = ob.B;
      if (ob.B && ob.gap < 140 && A.vDes > ob.B.vDes * 1.003 && !ob.B.finished) ob.B.pressure += dt * 2;
      const acc = A.e.def.accel * ACCEL_SCALE * this.grip * Math.max(0.25, 1 - 0.55 * A.v / (vTop + 1e-3));
      if (A.v < vCap) A.v = Math.min(vCap, A.v + acc * dt);
      else A.v = Math.max(vCap, A.v - (ob.gap < MIN_GAP ? 8 : MAX_BRAKE) * dt);
      if (A.v < 0) A.v = 0;
      const prev = A.s;
      A.s += A.v * dt;
      // 待避信号の状態
      const wasWaiting = A.waiting;
      A.waiting = A.signalStop !== null && A.v < 2 && A.signalStop - A.s < 8;
      if (A.waiting && !wasWaiting) this.emit({ type: 'wait', num: A.num, station: A.sidingZone?.name });
      // ゴール
      if (!A.finished && prev < this.D && A.s >= this.D) {
        A.finished = true;
        A.finishT = this.t - (A.s - this.D) / Math.max(A.v, 1);
        this.finishedCount++;
        if (this.firstFinishT === null) this.firstFinishT = this.t;
        this.emit({ type: 'finish', num: A.num, pos: this.finishedCount });
      }
    }
    for (const A of this.trains) A.pressure = Math.max(0, A.pressure - dt);
    this.updateOrder();
    if (!this.done && (this.finishedCount === this.trains.length || (this.firstFinishT !== null && this.t - this.firstFinishT > 45))) {
      this.done = true;
      this.emit({ type: 'allFinished' });
    }
  }

  isBlocked(A) {
    const lanes = [A.lane];
    let gap = Infinity, B0 = null;
    for (const B of this.trains) {
      if (B === A || !lanes.some((l) => this.bodyHas(B, l))) continue;
      const d = this.track.rel(B.s - A.s);
      if (d > 0 && d - TRAIN_LEN < gap) { gap = d - TRAIN_LEN; B0 = B; }
    }
    if (!B0 || gap > 230) return null;
    if (B0.vDes < A.vDes * 0.995 || B0.v < A.vDes - 1.2 || B0.waiting) return { gap, B: B0 };
    return null;
  }

  decide(A) {
    const tk = this.track;
    if (A.finished) { A.signalStop = null; }
    for (const z of tk.zones) {
      // 待避線からの合流
      if (A.sidingZone === z && (A.lane === 0 || A.lane === 3)) {
        if (A.stopAt !== null || A.dwell > 0) continue;
        let ahead = tk.mod(z.merge - A.s);
        if (ahead > tk.L - 120) ahead = 0; // 合流点を過ぎてしまった場合は即合流
        if (ahead < 260) {
          const target = A.lane === 0 ? 1 : 2;
          const mAbs = A.s + ahead;
          // 同じ待避線で前に列車がいる間は合流できない
          let queued = false;
          for (const B of this.trains) {
            if (B === A || !this.bodyHas(B, A.lane)) continue;
            const d = tk.rel(B.s - A.s);
            if (d > 0 && d < ahead + TRAIN_LEN + 5 && B.sidingZone === z) { queued = true; break; }
          }
          if ((!queued && this.mergeSafe(A, target)) || ahead === 0) {
            const o0 = LANES[A.lane], o1 = LANES[target];
            this.schedule(A, target, mAbs, mAbs + TAPER, o0, o1, 'merge');
            A.sidingZone = null; A.signalStop = null; A.yielding = false;
            if (A.waiting) this.emit({ type: 'depart', num: A.num, station: z.name });
          } else {
            A.signalStop = mAbs - 4;
          }
        }
        continue;
      }
      if (A.lane !== 1 && A.lane !== 2) continue;
      if (A.stopAt !== null) continue;
      // 待避線へ進入（停車 or 追い抜き）
      if (!A.finished) {
        const ahead = tk.mod(z.a - A.s);
        if (ahead > 40 && ahead < 170) {
          const aAbs = A.s + ahead;
          const key = 'S' + Math.round(aAbs);
          if (!A.used.has(key) && A.transEnd < aAbs - 5) {
            const bl = this.isBlocked(A);
            const target = A.lane === 1 ? 0 : 3;
            const lap = this.lapIdx(aAbs);
            const needStop = !z.start && A.stopLapDone < lap && lap < this.laps;
            const plan = A.e.stops ? A.e.stops[lap] : null;
            if (needStop && (plan == null || plan === z.idx || this.lastStationOfLap(z))) {
              const isLast = plan != null ? true : this.lastStationOfLap(z);
              const p = isLast ? 1 : bl ? 0.7 : 0.33;
              A.used.add(key);
              if (this.rng.next() < p && this.laneSafe(A, target, 30)) {
                this.schedule(A, target, aAbs, aAbs + TAPER, LANES[A.lane], LANES[target], 'stop');
                A.sidingZone = z; A.stopZone = z; A.stopPlanLap = lap;
                A.stopAt = aAbs + (z.c - z.a) + TRAIN_LEN / 2;
                this.emit({ type: 'stopPlan', num: A.num, station: z.name });
                return;
              } else if (isLast) {
                // 待避線に入れない場合は本線停車（後続は足止め）
                A.stopZone = z; A.stopPlanLap = lap;
                A.stopAt = aAbs + (z.c - z.a) + TRAIN_LEN / 2;
                this.emit({ type: 'mainStop', num: A.num, station: z.name });
                return;
              }
            }
            // 運行指令：後続の速い列車に道を譲る（待避）
            if (A.pressure > 3 && !z.start && this.laneSafe(A, target, 40)) {
              A.used.add(key);
              this.schedule(A, target, aAbs, aAbs + TAPER, LANES[A.lane], LANES[target], 'yield');
              A.sidingZone = z; A.yielding = true; A.pressure = 0;
              const follower = this.trains.filter((B) => B.blockB === A).sort((a, b) => a.blockGap - b.blockGap)[0];
              this.emit({ type: 'yield', num: A.num, station: z.name, by: follower ? follower.num : null });
              return;
            }
            if (bl && this.laneSafe(A, target, z.len) && this.rng.next() < A.aggr * 0.6) {
              A.used.add(key);
              this.schedule(A, target, aAbs, aAbs + TAPER, LANES[A.lane], LANES[target], 'siding');
              A.sidingZone = z;
              this.emit({ type: 'siding', num: A.num, station: z.name, over: bl.B.num });
              return;
            }
          }
        }
      }
    }
    this.decideXover(A);
  }

  decideXover(A) {
    const tk = this.track;
    if (A.finished || A.stopAt !== null || (A.lane !== 1 && A.lane !== 2)) return;
    {
      for (const xpo of tk.xpoints) {
        const ahead = tk.mod(xpo.s - A.s);
        if (ahead > 30 && ahead < 150) {
          const xAbs = A.s + ahead;
          const key = 'X' + Math.round(xAbs);
          if (A.used.has(key) || A.transEnd > xAbs - 5) continue;
          const bl = this.isBlocked(A);
          if (!bl) continue;
          const other = A.lane === 1 ? 2 : 1;
          const og = this.laneAheadGap(A, other);
          const better = og.g > bl.gap + 25 || (og.g > bl.gap + 5 && og.v > bl.B.v + 1.0);
          if (better && this.mergeSafe(A, other, 30) && this.rng.next() < A.aggr) {
            A.used.add(key);
            this.schedule(A, other, xAbs, xAbs + XOVER, LANES[A.lane], LANES[other], 'xover');
            this.emit({ type: 'xover', num: A.num, station: xpo.zone ? xpo.zone.name : null, over: bl.B.num });
            return;
          }
        }
      }
    }
  }

  lapIdx(s) { return Math.floor((s + 260) / this.track.L); }
  lastStationOfLap(z) {
    const mids = this.track.zones.filter((q) => !q.start);
    return z === mids[mids.length - 1];
  }

  progress(tr) { return tr.finished ? this.D + 1e6 - tr.finishT * 1000 : tr.s; }

  updateOrder() {
    const prev = this.order;
    const order = this.trains.slice().sort((a, b) => this.progress(b) - this.progress(a));
    if (prev[0] !== order[0] && this.t > 3) this.emit({ type: 'lead', num: order[0].num, prev: prev[0].num });
    // 追い抜き検出（上位5番手まで）
    if (this.t > 4) {
      for (let i = 0; i < Math.min(5, order.length); i++) {
        const A = order[i];
        const pi = prev.indexOf(A);
        if (pi > i) {
          const B = prev[i];
          if (B !== A && !A.finished) {
            const zi = this.track.zoneAt(A.s);
            this.emit({ type: 'pass', num: A.num, over: B.num, rank: i + 1, station: zi ? zi.zone.name : null, tunnel: !!this.track.inTunnel(A.s) });
          }
        }
      }
    }
    order.forEach((t, i) => (t.rank = i + 1));
    this.order = order;
    const lead = order[0];
    const lapNow = Math.floor(lead.s / this.track.L);
    if (this.laps > 1 && lapNow > this.lastLapAnnounced && lapNow < this.laps) {
      this.lastLapAnnounced = lapNow;
      this.emit({ type: 'lap', remain: this.laps - lapNow });
    }
    if (!this.finalAnnounced && this.D - lead.s < 650) { this.finalAnnounced = true; this.emit({ type: 'final' }); }
  }

  runToEnd(dt = 0.1, maxT = 600) {
    while (!this.done && this.t < maxT) this.step(dt);
    return this.result();
  }

  result() {
    const fin = this.trains.filter((t) => t.finished).sort((a, b) => a.finishT - b.finishT);
    const rest = this.trains.filter((t) => !t.finished).sort((a, b) => b.s - a.s);
    const all = fin.concat(rest);
    const lead = all[0];
    return all.map((t, i) => {
      let time = t.finished ? t.finishT : null;
      let gapM = 0;
      if (i > 0) {
        const p = all[i - 1];
        if (t.finished && p.finished) gapM = (t.finishT - p.finishT) * Math.max(t.v, 20);
        else gapM = (p.finished ? this.D : p.s) - t.s + (p.finished ? (this.t - p.finishT) * 30 : 0);
      }
      return { num: t.num, time, gapM, lateFinish: !t.finished };
    });
  }
}

// 着差表記（1両=20m）
export function marginText(m) {
  const cars = m / CAR_LEN;
  if (m < 0.4) return 'ハナ';
  if (m < 1.2) return 'アタマ';
  if (m < 2.5) return 'クビ';
  if (cars < 0.62) return '1/2両';
  if (cars < 0.87) return '3/4両';
  if (cars >= 10) return '大差';
  const whole = Math.floor(cars), frac = cars - whole;
  const fr = frac < 0.125 ? '' : frac < 0.375 ? '1/4' : frac < 0.625 ? '1/2' : frac < 0.875 ? '3/4' : '';
  const w = frac >= 0.875 ? whole + 1 : whole;
  return (fr ? (w > 0 ? `${w}と${fr}` : fr) : `${w}`) + '両';
}

export function timeText(t) {
  if (t == null) return '-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
