// カメラワーク：オート（中継風）・先頭追従・追走・サイド中継・俯瞰・運転席
import * as THREE from '../vendor/three.module.js?v=20261203-hidetrack';
import { TRAIN_LEN } from './sim.js?v=20261203-hidetrack';

export const CAM_MODES = [
  { id: 'auto', name: 'オート' },
  { id: 'leader', name: '先頭追従' },
  { id: 'chase', name: '追走' },
  { id: 'tv', name: '中継' },
  { id: 'aerial', name: '俯瞰' },
  { id: 'cab', name: '運転席' },
];

export class Director {
  constructor(camera, track) {
    this.cam = camera; this.track = track;
    this.mode = 'auto';
    this.focusNum = null;
    this.lockNum = null;   // 順位表タップで選んだ追従対象（nullで通常カメラ）
    this.pos = new THREE.Vector3(0, 50, 0);
    this.look = new THREE.Vector3();
    this.autoIdx = 0; this.autoT = 0; this.cut = true;
    this.current = 'tv';
    this.tmp = {}; this.tmp2 = {};
    this.inTunnel = 0;
  }
  setMode(m) { this.mode = m; this.cut = true; this.autoT = 0; }
  setFocus(n) { this.focusNum = n; this.cut = true; }
  // 同じ番号をもう一度指定すると解除。戻り値：現在のロック対象
  toggleLock(n) { this.lockNum = this.lockNum === n ? null : n; this.cut = true; return this.lockNum; }
  setLock(n) { if (this.lockNum !== n) { this.lockNum = n; this.cut = true; } }

  _p(s, off, y, out) { const p = this.track.pos(s, off, this.tmp); out.set(p.x, y, p.z); return out; }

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
    this.label = mode === 'lock' ? `${this.lockNum}番 追従中（もう一度タップで解除）` : CAM_MODES.find((m) => m.id === mode)?.name || (mode.startsWith('finish') ? 'ゴール前' : '');
    return this.look;
  }
}
