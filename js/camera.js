// カメラワーク：オート（中継風）・先頭追従・追走・サイド中継・俯瞰・運転席
import * as THREE from '../vendor/three.module.js?v=20261203-follow';
import { TRAIN_LEN } from './sim.js?v=20261203-follow';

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
    this.lockNum = null;   // 順位表タップで選んだ対象（角度ボタンでは解除しない）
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
  _applyStands(P, L, aim) {
    const seat = this._standSeat();
    P.set(seat.x, seat.y, seat.z);
    const tgt = this._lookTarget();
    if (this._standYaw0 == null) {
      this._standYaw0 = Math.atan2(tgt.x - seat.x, tgt.z - seat.z);
      const dist = Math.hypot(tgt.x - seat.x, tgt.z - seat.z);
      this._standPitch0 = Math.atan2(tgt.y - seat.y, dist);
    }
    // 選択中はドラッグしていないとき、その電車へ自動で向く（限界角でスタンド内に留める）
    if (aim && this._ptrs.size === 0) {
      const yawAbs = Math.atan2(aim.x - seat.x, aim.z - seat.z);
      const dist = Math.hypot(aim.x - seat.x, aim.z - seat.z) || 1;
      const pitchAbs = Math.atan2(aim.y - seat.y, dist);
      this.standYaw = Math.max(-STAND_YAW_LIM, Math.min(STAND_YAW_LIM, yawAbs - this._standYaw0));
      this.standPitch = Math.max(STAND_PITCH_MIN, Math.min(STAND_PITCH_MAX, pitchAbs - this._standPitch0));
    }
    const yaw = this._standYaw0 + this.standYaw;
    const pitch = this._standPitch0 + this.standPitch;
    const cy = Math.cos(pitch), sy = Math.sin(pitch);
    L.set(P.x + Math.sin(yaw) * cy * 80, P.y + sy * 80, P.z + Math.cos(yaw) * cy * 80);
  }
  looking() { return this.mode === 'stands'; }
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
    const lockTr = this.lockNum != null ? sim.trains.find((t) => t.num === this.lockNum) : null;
    const focus = lockTr || sim.trains.find((t) => t.num === this.focusNum) || leader;
    const subject = lockTr || leader;
    let mode = this.mode;
    const tk = this.track;
    const subTun = !!tk.inTunnel(subject.s - 20) || !!tk.inTunnel(subject.s + 30);
    const toFinish = sim.D - leader.s;
    if (mode === 'auto') {
      this.autoT -= dt;
      const seq = ['tv', 'leader', 'aerial', 'chase', 'tv', 'cab', 'leader'];
      if (this.autoT <= 0) { this.autoIdx = (this.autoIdx + 1) % seq.length; this.autoT = 6 + Math.random() * 3; this.cut = true; }
      mode = seq[this.autoIdx];
      if (subTun && (mode === 'tv' || mode === 'aerial')) mode = 'leader';
      // 選択中はゴール固定カメラへ切り替えず、選んだ電車を撮り続ける
      if (!lockTr) {
        if (toFinish < 320 && toFinish > -60 && !sim.done) mode = 'finish';
        else if (sim.firstFinishT !== null) mode = 'finishAfter';
      }
      if (mode !== this.current) this.cut = true;
    }
    this.current = mode;
    const P = new THREE.Vector3(), L = new THREE.Vector3();
    let smooth = 3.5;
    const offOf = (tr, s) => sim.offsetAt(tr, s);
    if (mode === 'leader' || mode === 'chase' || mode === 'cab') {
      const tr = lockTr || (mode === 'leader' ? leader : focus);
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
      } else {
        const back = tun ? 15 : 22, h = tun ? 4.4 : 6.5;
        this._p(tr.s - back, offOf(tr, tr.s - back), h, P);
        this._p(tr.s + 40, offOf(tr, tr.s + 40), 2.8, L);
        smooth = tun ? 10 : 5;
      }
    } else if (mode === 'tv') {
      const tr = lockTr || leader;
      if (lockTr) {
        const k = tk.curvature(tr.s);
        const side = k > 0 ? -1 : 1;
        this._p(tr.s - 8, offOf(tr, tr.s) + side * 36, 13, P);
        this._p(tr.s + 18, offOf(tr, tr.s + 18), 2.5, L);
        smooth = 2.8;
      } else {
        const third = order[Math.min(3, order.length - 1)];
        let sMid = (leader.s + Math.max(third.s, leader.s - 260)) / 2;
        const k = tk.curvature(sMid);
        const side = k > 0 ? -1 : 1;
        this._p(sMid - 10, side * 36, 13, P);
        this._p(sMid + 15, 0, 2.5, L);
        smooth = 2.2;
      }
    } else if (mode === 'aerial') {
      const tr = lockTr || leader;
      if (lockTr) {
        this._p(tr.s - 50, offOf(tr, tr.s - 50) + 28, 110, P);
        this._p(tr.s, offOf(tr, tr.s), 0, L);
        smooth = 2.0;
      } else {
        const sMid = leader.s - 60;
        this._p(sMid - 80, 30, 120, P);
        this._p(sMid + 20, 0, 0, L);
        smooth = 1.6;
      }
    } else if (mode === 'stands') {
      let aim = null;
      if (lockTr && this._ptrs.size === 0) {
        const p = tk.pos(lockTr.s, offOf(lockTr, lockTr.s), this.tmp2);
        aim = { x: p.x, y: 2.4, z: p.z };
      }
      this._applyStands(P, L, aim);
      smooth = this.cut ? 80 : (aim ? 7 : 14);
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
    const follow = (mode === 'cab' || mode === 'chase') ? (lockTr || focus) : mode === 'leader' ? (lockTr || leader) : null;
    const camS = follow ? follow.s : null;
    const inside = camS !== null && !!tk.inTunnel(camS - 10) && this.pos.y < 6;
    this.inTunnel += ((inside ? 1 : 0) - this.inTunnel) * Math.min(1, dt * 4);
    const modeName = CAM_MODES.find((m) => m.id === this.mode)?.name || (mode.startsWith('finish') ? 'ゴール前' : '');
    if (this.lockNum != null) {
      this.label = this.mode === 'stands'
        ? `${this.lockNum}番を観客席から見る（ドラッグで見回す／もう一度タップで解除）`
        : `${this.lockNum}番 ${modeName}（もう一度タップで解除）`;
    } else {
      this.label = this.mode === 'stands' ? '観客席（ドラッグで見回す／ホイールでズーム）' : modeName;
    }
    return this.look;
  }
}
