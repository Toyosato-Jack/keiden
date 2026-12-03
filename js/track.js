// 線路（閉ループ）のジオメトリ計算：位置・接線・曲率・駅（追い抜き駅）・トンネル
import * as THREE from '../vendor/three.module.js?v=20261203-hidetrack';
import { smoothstep } from './rng.js?v=20261203-hidetrack';

export const LANES = [-6.6, -2.2, 2.2, 6.6]; // 0:待避線(左) 1:本線(左) 2:本線(右) 3:待避線(右)
export const TAPER = 50;      // 分岐器の長さ
export const XOVER = 40;      // 渡り線の長さ
export const BASE_LAT = 11.0;  // 基準横加速度
export const BRAKE = 4.5;     // 曲線手前の減速度

export class Track {
  constructor(course) {
    this.course = course;
    const pts = course.points.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
    const N = 30000;
    const raw = curve.getPoints(N);
    const cum = [0];
    for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + raw[i].distanceTo(raw[i - 1]));
    const total = cum[cum.length - 1];
    const n = Math.round(total); // 約1m間隔
    this.n = n; this.L = total; this.ds = total / n;
    let X = new Float64Array(n), Z = new Float64Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * this.ds;
      while (cum[j + 1] < s) j++;
      const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
      X[i] = raw[j].x + (raw[j + 1].x - raw[j].x) * t;
      Z[i] = raw[j].z + (raw[j + 1].z - raw[j].z) * t;
    }
    // スタート地点の回転
    let best = 0, bd = Infinity;
    const [sx, sz] = course.startAt;
    for (let i = 0; i < n; i++) { const d = (X[i] - sx) ** 2 + (Z[i] - sz) ** 2; if (d < bd) { bd = d; best = i; } }
    const X2 = new Float64Array(n), Z2 = new Float64Array(n);
    for (let i = 0; i < n; i++) { X2[i] = X[(i + best) % n]; Z2[i] = Z[(i + best) % n]; }
    X = X2; Z = Z2;
    this.X = X; this.Z = Z;
    // 接線
    this.TX = new Float64Array(n); this.TZ = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 2 + n) % n, b = (i + 2) % n;
      let dx = X[b] - X[a], dz = Z[b] - Z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.TX[i] = dx / l; this.TZ[i] = dz / l;
    }
    // 曲率（符号付き：正=右カーブ）
    this.K = new Float64Array(n);
    const w = 10;
    for (let i = 0; i < n; i++) {
      const a = (i - w + n) % n, b = (i + w) % n;
      const a1 = Math.atan2(this.TZ[a], this.TX[a]), a2 = Math.atan2(this.TZ[b], this.TX[b]);
      let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      this.K[i] = d / (2 * w * this.ds);
    }
    // 曲線制限速度の包絡線
    this.vEnv = new Float64Array(n);
    const vc = new Float64Array(n);
    for (let i = 0; i < n; i++) vc[i] = Math.min(90, Math.sqrt(BASE_LAT / Math.max(Math.abs(this.K[i]), 1e-5)));
    for (let i = 0; i < n; i++) this.vEnv[i] = vc[i];
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const nx = this.vEnv[(i + 1) % n];
        const lim = Math.sqrt(nx * nx + 2 * BRAKE * this.ds);
        if (lim < this.vEnv[i]) this.vEnv[i] = lim;
      }
    }
    // 駅（追い抜き駅ゾーン）
    const L = this.L;
    this.zones = course.stations.map((st, idx) => {
      let a, b, c;
      if (st.start) { c = 0; a = -230; b = 270; } else { c = st.frac * L; a = c - 215; b = c + 215; }
      return { idx, name: st.name, en: st.en, start: !!st.start, c, a, b, len: b - a,
        x1: a + 60, x2: b - 110 - XOVER, merge: b - TAPER };
    });
    this.tunnels = (course.tunnels || []).map((t) => ({ s0: t.f0 * L, s1: t.f1 * L, kind: t.kind || 'mountain' }));
    this.finishS = 0;
    // 本線どうしの渡り線（シーサスクロッシング）を駅間に配置
    this.xpoints = [];
    for (const z of this.zones) this.xpoints.push({ s: this.mod(z.x1), zone: z }, { s: this.mod(z.x2), zone: z });
    const step = 300;
    for (let s = 0; s < L; s += 10) {
      const near = this.xpoints.some((x) => Math.abs(this.rel(x.s - s)) < step);
      if (near) continue;
      const zi = this.zoneAt(s) || this.zoneAt(s + XOVER + 70) || this.zoneAt(s - 70);
      if (zi) continue;
      if (this.inTunnel(s - 30) || this.inTunnel(s + XOVER + 30)) continue;
      this.xpoints.push({ s, zone: null });
    }
    this.xpoints.sort((a, b) => a.s - b.s);
  }

  mod(s) { const L = this.L; return ((s % L) + L) % L; }
  rel(d) { const L = this.L; return d - L * Math.round(d / L); }

  _idx(s) {
    const sm = this.mod(s) / this.ds;
    const i = Math.floor(sm), t = sm - i;
    return [i % this.n, (i + 1) % this.n, t];
  }
  // 中心線上の点と接線
  sample(s, out = {}) {
    const [i, k, t] = this._idx(s);
    out.x = this.X[i] + (this.X[k] - this.X[i]) * t;
    out.z = this.Z[i] + (this.Z[k] - this.Z[i]) * t;
    let tx = this.TX[i] + (this.TX[k] - this.TX[i]) * t, tz = this.TZ[i] + (this.TZ[k] - this.TZ[i]) * t;
    const l = Math.hypot(tx, tz) || 1; out.tx = tx / l; out.tz = tz / l;
    // 右方向の法線
    out.nx = -out.tz; out.nz = out.tx;
    return out;
  }
  pos(s, off, out = {}) {
    this.sample(s, out);
    out.x += out.nx * off; out.z += out.nz * off;
    return out;
  }
  curvature(s) { const [i] = this._idx(s); return this.K[i]; }
  curveLimit(s) { const [i, k, t] = this._idx(s); return this.vEnv[i] + (this.vEnv[k] - this.vEnv[i]) * t; }

  // 駅ゾーン判定
  zoneAt(s) {
    const sm = this.mod(s);
    for (const z of this.zones) {
      const u = this.mod(sm - z.a);
      if (u <= z.len) return { zone: z, u };
    }
    return null;
  }
  inTunnel(s) {
    const sm = this.mod(s);
    for (const t of this.tunnels) if (sm >= t.s0 && sm <= t.s1) return t;
    return null;
  }
  // 待避線の横位置（ゾーン内のローカル位置 u）
  sidingOffset(side, u, len) {
    const f = Math.min(smoothstep(u / TAPER), smoothstep((len - u) / TAPER));
    return side < 0 ? LANES[1] + (LANES[0] - LANES[1]) * f : LANES[2] + (LANES[3] - LANES[2]) * f;
  }
  // 路盤の左右端（駅では広がる）
  edges(s) {
    const zi = this.zoneAt(s);
    if (!zi) return [LANES[1] - 2.6, LANES[2] + 2.6];
    return [this.sidingOffset(-1, zi.u, zi.zone.len) - 2.6, this.sidingOffset(1, zi.u, zi.zone.len) + 2.6];
  }
}
