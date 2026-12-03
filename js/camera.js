// カメラワーク：オート（中継風）・先頭追従・追走・サイド中継・俯瞰・運転席
import * as THREE from '../vendor/three.module.js?v=20261203-stand';
import { TRAIN_LEN } from './sim.js?v=20261203-stand';

export const CAM_MODES = [
  { id: 'auto', name: 'オート' },
  { id: 'leader', name: '先頭追従' },
  { id: 'chase', name: '追走' },
  { id: 'tv', name: '中継' },
  { id: 'aerial', name: '俯瞰' },
  { id: 'cab', name: '運転席' },
  { id: 'stands', name: '観客席' },
];
const DEFAULT_FOV = 55;
const DEFAULT_NEAR = 0.5;
const STAND_NEAR = 1.0;
const STAND_YAW_LIM = 1.25;
const STAND_PITCH_MIN = -0.5;
const STAND_PITCH_MAX = 0.55;
const STAND_FOV_MIN = 28;
const STAND_FOV_MAX = 72;

export class Director {
  constructor(camera, track, canvas, world) {
    this.cam = camera; this.track = track; this.canvas = canvas || null; this.world = world || null;
    this.mode = 'auto';
    this.focusNum = null;
    this.lockNum = null;   // 順位表タップで選んだ追従対象（nullで通常カメラ）
    this.pos = new THREE.Vector3(0, 50, 0);
    this.look = new THREE.Vector3();
    this.autoIdx = 0; this.autoT = 0; this.cut = true;
    this.current = 'tv';
    this.tmp = {}; this.tmp2 = {};
    this.inTunnel = 0;
    this._ptrs = new Map();
    this._pinch = 0;
    this._resetStandLook();
  }
  setMode(m) {
    const prev = this.mode;
    this.mode = m; this.cut = true; this.autoT = 0;
    if (m === 'stands' && prev !== 'stands') this._enterStands();
    else if (m !== 'stands' && prev === 'stands') this._leaveStands();
  }
  setFocus(n) { this.focusNum = n; this.cut = true; }
  // 同じ番号をもう一度指定すると解除。戻り値：現在のロック対象
  toggleLock(n) { this.lockNum = this.lockNum === n ? null : n; this.cut = true; return this.lockNum; }
  setLock(n) { if (this.lockNum !== n) { this.lockNum = n; this.cut = true; } }

  _p(s, off, y, out) { const p = this.track.pos(s, off, this.tmp); out.set(p.x, y, p.z); return out; }


  _resetStandLook() {
    // 決勝線手前・2列目（一段高い最前列寄り）。前方が見通せる立ち位置
    this.standS = -16;
    this.standOff = 31.2;
    this.standFov = 56;
    this.standYaw = 0;
    this.standPitch = 0;
    this._standYaw0 = null;
    this._standPitch0 = 0;
  }
  _standSeat() {
    const row = Math.max(0, Math.min(8, Math.round((this.standOff - 28.5) / 3)));
    const y = 1.5 + row * 1.5 + 1.65; // 段の床＋立位の目の高さ
    const p = this.track.pos(this.standS, this.standOff, this.tmp);
    return { x: p.x, y, z: p.z };
  }
  _lookTarget() {
    // 決勝線の少し先、車体の高さ。ホームストレッチとラインが画角に入る
    const p = this.track.pos(6, 0, this.tmp2);
    return { x: p.x, y: 2.35, z: p.z };
  }
  _enterStands() {
    this._resetStandLook();
    this.cam.near = STAND_NEAR;
    this._setFov(this.standFov);
    if (this.canvas) this.canvas.classList.add('look');
    this._hideNearCrowd();
  }
  _leaveStands() {
    this._ptrs.clear(); this._pinch = 0;
    this.world?.restoreCrowdHide?.();
    this.cam.near = DEFAULT_NEAR;
    this.cam.fov = DEFAULT_FOV;
    this.cam.updateProjectionMatrix();
    if (this.canvas) this.canvas.classList.remove('look');
  }
  _hideNearCrowd() {
    const seat = this._standSeat();
    const tgt = this._lookTarget();
    const fx = tgt.x - seat.x, fy = tgt.y - seat.y, fz = tgt.z - seat.z;
    const len = Math.hypot(fx, fy, fz) || 1;
    this.world?.hideCrowdNear?.(seat, {
      radius: 4.2,
      coneDist: 10,
      coneCos: Math.cos(42 * Math.PI / 180),
      forward: { x: fx / len, y: fy / len, z: fz / len },
    });
  }
  _setFov(v) {
    this.standFov = Math.max(STAND_FOV_MIN, Math.min(STAND_FOV_MAX, v));
    if (this.mode === 'stands') {
      this.cam.fov = this.standFov;
      this.cam.near = STAND_NEAR;
      this.cam.updateProjectionMatrix();
    } else {
      this.cam.fov = DEFAULT_FOV;
      this.cam.near = DEFAULT_NEAR;
      this.cam.updateProjectionMatrix();
    }
  }
  _applyStands(P, L) {
    const seat = this._standSeat();
    P.set(seat.x, seat.y, seat.z);
    const tgt = this._lookTarget();
    if (this._standYaw0 == null) {
      this._standYaw0 = Math.atan2(tgt.x - seat.x, tgt.z - seat.z);
      const dist = Math.hypot(tgt.x - seat.x, tgt.z - seat.z);
      this._standPitch0 = Math.atan2(tgt.y - seat.y, dist);
    }
    const yaw = this._standYaw0 + this.standYaw;
    const pitch = this._standPitch0 + this.standPitch;
    const cy = Math.cos(pitch), sy = Math.sin(pitch);
    L.set(P.x + Math.sin(yaw) * cy * 80, P.y + sy * 80, P.z + Math.cos(yaw) * cy * 80);
  }
  looking() { return this.mode === 'stands' && this.lockNum == null; }
  onLookDown(e) {
    if (!this.looking()) return false;
    if (e.button) return false;
    this._ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this._ptrs.size === 2) {
      const [a, b] = [...this._ptrs.values()];
      this._pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
    try { e.target.setPointerCapture?.(e.pointerId); } catch (err) { /* noop */ }
    return true;
  }
  onLookMove(e) {
    if (!this._ptrs.has(e.pointerId)) return;
    if (!this.looking()) { this._ptrs.clear(); return; }
    const prev = this._ptrs.get(e.pointerId);
    const cur = { x: e.clientX, y: e.clientY };
    this._ptrs.set(e.pointerId, cur);
    if (this._ptrs.size >= 2 && this._pinch) {
      const arr = [...this._ptrs.values()];
      const d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
      this._setFov(this.standFov + (this._pinch - d) * 0.12);
      this._pinch = d;
    } else {
      this.standYaw = Math.max(-STAND_YAW_LIM, Math.min(STAND_YAW_LIM, this.standYaw - (cur.x - prev.x) * 0.005));
      this.standPitch = Math.max(STAND_PITCH_MIN, Math.min(STAND_PITCH_MAX, this.standPitch - (cur.y - prev.y) * 0.004));
    }
  }
  onLookUp(e) {
    this._ptrs.delete(e.pointerId);
    if (this._ptrs.size < 2) this._pinch = 0;
  }
  onLookWheel(e) {
    if (!this.looking()) return false;
    this._setFov(this.standFov + Math.sign(e.deltaY) * 3.5);
    return true;
  }

  orbit(t, center) {
    const a = t * 0.12;
    this.cam.position.set(center.x + Math.cos(a) * 95, 32 + Math.sin(t * 0.2) * 6, center.z + Math.sin(a) * 95);
    this.cam.lookAt(center.x, 3, center.z);
  }

  update(dt, sim) {
    const order = sim.order;
    const leader = order[0];
    const focus = sim.trains.find((t) => t.num === this.focusNum) || leader;
    let mode = this.mode;
    const tk = this.track;
    const lockTr = this.lockNum != null ? sim.trains.find((t) => t.num === this.lockNum) : null;
    const leadTun = !!tk.inTunnel(leader.s - 20) || !!tk.inTunnel(leader.s + 30);
    const toFinish = sim.D - leader.s;
    if (mode === 'auto') {
      this.autoT -= dt;
      const seq = ['tv', 'leader', 'aerial', 'chase', 'tv', 'cab', 'leader'];
      if (this.autoT <= 0) { this.autoIdx = (this.autoIdx + 1) % seq.length; this.autoT = 6 + Math.random() * 3; this.cut = true; }
      mode = seq[this.autoIdx];
      if (leadTun && (mode === 'tv' || mode === 'aerial')) mode = 'leader';
      if (toFinish < 320 && toFinish > -60 && !sim.done) mode = 'finish';
      else if (sim.firstFinishT !== null) mode = 'finishAfter';
      if (mode !== this.current) this.cut = true;
    }
    if (lockTr) mode = 'lock';
    if (mode !== this.current && this.current === 'lock') this.cut = true;
    this.current = mode;
    const P = new THREE.Vector3(), L = new THREE.Vector3();
    let smooth = 3.5;
    const offOf = (tr, s) => sim.offsetAt(tr, s);
    if (mode === 'leader' || mode === 'chase' || mode === 'cab' || mode === 'lock') {
      const tr = mode === 'leader' ? leader : mode === 'lock' ? lockTr : focus;
      const tun = !!tk.inTunnel(tr.s - 30);
      if (mode === 'cab') {
        this._p(tr.s - 1.2, offOf(tr, tr.s - 1.2), 3.25, P);
        this._p(tr.s + 70, offOf(tr, tr.s + 70), 2.6, L);
        smooth = 30;
      } else if (mode === 'leader') {
        const back = tun ? 20 : 40, h = tun ? 4.6 : 12;
        this._p(tr.s - back, offOf(tr, tr.s - back) * 0.6, h, P);
        this._p(tr.s + 30, offOf(tr, tr.s + 30), 2.5, L);
        smooth = tun ? 8 : 3;
      } else if (mode === 'lock') {
        // 選択した電車を斜め後方上から追う（車体がよく見える）
        const back = tun ? 17 : 26, h = tun ? 4.8 : 7.5;
        this._p(tr.s - back, offOf(tr, tr.s - back) + (tun ? 0 : 3.2), h, P);
        this._p(tr.s + 12, offOf(tr, tr.s + 12), 2.4, L);
        smooth = tun ? 10 : 6;
      } else {
        const back = tun ? 15 : 22, h = tun ? 4.4 : 6.5;
        this._p(tr.s - back, offOf(tr, tr.s - back), h, P);
        this._p(tr.s + 40, offOf(tr, tr.s + 40), 2.8, L);
        smooth = tun ? 10 : 5;
      }
    } else if (mode === 'tv') {
      const third = order[Math.min(3, order.length - 1)];
      let sMid = (leader.s + Math.max(third.s, leader.s - 260)) / 2;
      const k = tk.curvature(sMid);
      const side = k > 0 ? -1 : 1;
      this._p(sMid - 10, side * 36, 13, P);
      this._p(sMid + 15, 0, 2.5, L);
      smooth = 2.2;
    } else if (mode === 'aerial') {
      const sMid = leader.s - 60;
      this._p(sMid - 80, 30, 120, P);
      this._p(sMid + 20, 0, 0, L);
      smooth = 1.6;
    } else if (mode === 'stands') {
      this._applyStands(P, L);
      smooth = this.cut ? 80 : 14;
    } else if (mode === 'finish' || mode === 'finishAfter') {
      // 決勝線横の固定カメラ（パン）
      const fs = sim.D;
      this._p(fs + 6, -30, 9, P);
      const tgt = mode === 'finish' ? leader : (order.find((t) => !t.finished) || leader);
      const ls = Math.min(tgt.s, fs + 120);
      this._p(ls - 15, offOf(tgt, ls), 2.5, L);
      smooth = 6;
      if (mode === 'finishAfter' && sim.t - sim.firstFinishT > 6) {
        this._p(leader.s - 60, -18, 14, P); this._p(leader.s - 10, 0, 2, L); smooth = 2;
      }
    }
    if (this.cut) { this.pos.copy(P); this.look.copy(L); this.cut = false; }
    else {
      const a = 1 - Math.exp(-dt * smooth);
      this.pos.lerp(P, a); this.look.lerp(L, Math.min(1, a * 1.6));
    }
    this.cam.position.copy(this.pos);
    this.cam.lookAt(this.look);
    // トンネル内か
    const camS = mode === 'lock' ? lockTr.s : mode === 'cab' || mode === 'chase' ? focus.s : mode === 'leader' ? leader.s : null;
    const inside = camS !== null && (mode === 'cab' || mode === 'chase' || mode === 'leader' || mode === 'lock') && !!tk.inTunnel(camS - 10) && this.pos.y < 6;
    this.inTunnel += ((inside ? 1 : 0) - this.inTunnel) * Math.min(1, dt * 4);
    this.label = mode === 'lock' ? `${this.lockNum}番 追従中（もう一度タップで解除）` : mode === 'stands' ? '観客席（ドラッグで見回す／ホイールでズーム）' : CAM_MODES.find((m) => m.id === mode)?.name || (mode.startsWith('finish') ? 'ゴール前' : '');
    return this.look;
  }
}
