// レース中のHUD：順位表・ミニマップ・残り距離・自分の電券の状況
import { WAKU } from '../data.js?v=20261203-hidetrack';
import { BET, keyLabel, winningKeys } from '../betting.js?v=20261203-hidetrack';
import { CAM_MODES } from '../camera.js?v=20261203-hidetrack';
import { wakuBadge } from './paddock.js?v=20261203-hidetrack';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(game) {
    this.g = game;
    this.mm = $('minimap');
    this.ctx = this.mm.getContext('2d');
    $('camBtns').innerHTML = CAM_MODES.map((m) => `<button data-m="${m.id}">${m.name}</button>`).join('');
    $('camBtns').addEventListener('click', (e) => {
      const m = e.target.dataset.m; if (!m) return;
      this.g.director.setLock(null);   // カメラ手動選択で追従は解除
      this.g.director.setMode(m);
      this.syncCam();
    });
    this.lastRank = 0;
    // 順位表タップ → その電車にカメラを追従。同じ行をもう一度タップで解除。
    // 表は0.25秒ごとに作り直されるので、click ではなく pointerdown（マウス・タッチ共通）で拾う
    const rb = $('rankBoard');
    rb.addEventListener('pointerdown', (e) => {
      const row = e.target.closest?.('.rank-row'); if (!row || !row.dataset.num) return;
      e.preventDefault();
      this.g.sfx.ensure();
      const on = this.g.director.toggleLock(Number(row.dataset.num));
      this.lastRank = 1;                       // 即座に再描画
      this.refreshRank();
      this.g.toast(on ? `📷 ${on}番にカメラを追従` : '追従を解除しました');
    });
    rb.style.touchAction = 'manipulation';
  }
  refreshRank() { if (this.g.sim && this.g.state === 'race') { this.lastRank = 1; this.update(this.g.sim, 0); } }
  syncCam() { document.querySelectorAll('#camBtns button').forEach((b) => b.classList.toggle('on', b.dataset.m === this.g.director.mode)); }

  open() {
    const g = this.g;
    $('hudTitle').innerHTML = `第${g.raceNo}R ${g.raceName}　<span style="color:#9fb0d8">${g.course.name} ${g.distance.toLocaleString()}m</span>`;
    // ミニマップ用の形状
    const tk = g.track;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < tk.n; i += 10) { minX = Math.min(minX, tk.X[i]); maxX = Math.max(maxX, tk.X[i]); minZ = Math.min(minZ, tk.Z[i]); maxZ = Math.max(maxZ, tk.Z[i]); }
    const W = this.mm.width, pad = 20;
    const sc = (W - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
    this.map = (x, z) => [pad + (x - minX) * sc + ((W - pad * 2) - (maxX - minX) * sc) / 2, pad + (z - minZ) * sc + ((W - pad * 2) - (maxZ - minZ) * sc) / 2];
    this.syncCam();
    this.mine = new Set(g.tickets.flatMap((t) => (BET[t.type].unit === 'waku' ? g.entrants.filter((e) => t.key.split('-').map(Number).includes(e.waku)).map((e) => e.num) : t.key.split('-').map(Number))));
    this.renderTickets([]);
  }

  update(sim, dt) {
    const g = this.g;
    const lead = sim.order[0];
    const rem = Math.max(0, sim.D - lead.s);
    const lap = Math.min(g.laps, Math.floor(Math.max(0, lead.s) / g.track.L) + 1);
    $('hudRemain').textContent = sim.firstFinishT !== null ? 'ゴール！' : `残り ${Math.round(rem).toLocaleString()}m　${g.laps > 1 ? `${lap}/${g.laps}周　` : ''}${Math.round(lead.v * 3.6)}km/h`;
    this.lastRank += dt;
    if (this.lastRank > 0.25) {
      this.lastRank = 0;
      let h = '';
      sim.order.forEach((tr, i) => {
        const e = g.byNum[tr.num];
        let gap = '';
        if (i === 0) gap = tr.finished ? 'ゴール' : `${Math.round(tr.v * 3.6)}km/h`;
        else if (tr.finished && lead.finished) gap = `+${(tr.finishT - lead.finishT).toFixed(1)}秒`;
        else gap = `+${Math.round((lead.finished ? sim.D : lead.s) - tr.s)}m`;
        const st = tr.dwell > 0 ? '<span class="st">停車</span>' : tr.waiting ? '<span class="st">信号</span>' : tr.yielding ? '<span class="st y">待避</span>' : '';
        h += `<div class="rank-row ${this.mine.has(tr.num) ? 'mine' : ''} ${g.director.lockNum === tr.num ? 'sel' : ''}" data-num="${tr.num}" role="button"><span class="p">${i + 1}</span>${wakuBadge(tr.num, g.wakuOf)}<span class="n">${e.def.name}</span>${g.director.lockNum === tr.num ? '<span class="cam">📷</span>' : ''}${st}<span class="g">${gap}</span></div>`;
      });
      $('rankBoard').innerHTML = h;
      this.renderTickets(sim.order.map((t) => t.num));
      $('camLabel').textContent = `📷 ${g.director.label || ''}`;
    }
    this.drawMap(sim);
  }

  renderTickets(order) {
    const g = this.g;
    if (!g.tickets.length) { $('myTickets').innerHTML = ''; return; }
    const live = {};
    if (order.length >= 3) for (const t of g.tickets) live[t.type + t.key] = winningKeys(t.type, order, g.wakuOf).includes(t.key);
    $('myTickets').innerHTML = '<div style="color:#9fb0d8;margin-bottom:3px">あなたの電券（現在の順位で的中＝★）</div>' + g.tickets.slice(0, 30).map((t) => `<div class="tk ${live[t.type + t.key] ? 'live' : ''}"><span>${live[t.type + t.key] ? '★' : ''}${BET[t.type].name} ${keyLabel(t.type, t.key)}</span><span>${t.amount.toLocaleString()}円</span></div>`).join('');
  }

  drawMap(sim) {
    const g = this.g, x = this.ctx, W = this.mm.width, tk = g.track;
    x.clearRect(0, 0, W, W);
    x.lineCap = 'round'; x.lineJoin = 'round';
    const path = (s0, s1, color, width) => {
      x.strokeStyle = color; x.lineWidth = width; x.beginPath();
      for (let s = s0; s <= s1; s += 15) { const p = tk.sample(s); const [px, py] = this.map(p.x, p.z); if (s === s0) x.moveTo(px, py); else x.lineTo(px, py); }
      x.stroke();
    };
    path(0, tk.L, 'rgba(255,255,255,0.75)', 4);
    for (const t of tk.tunnels) path(t.s0, t.s1, '#4a4033', 6);
    for (const z of tk.zones) path(z.a, z.b, z.start ? '#ffd400' : '#43a0ff', 7);
    const f = tk.sample(0); const [fx, fy] = this.map(f.x, f.z);
    x.fillStyle = '#ff3d5a'; x.fillRect(fx - 3, fy - 3, 6, 6);
    for (const tr of sim.order.slice().reverse()) {
      const p = tk.sample(tr.s); const [px, py] = this.map(p.x, p.z);
      const w = WAKU[g.wakuOf(tr.num)];
      x.fillStyle = w.color; x.strokeStyle = this.mine.has(tr.num) ? '#ffd400' : '#000'; x.lineWidth = this.mine.has(tr.num) ? 2.5 : 1.2;
      x.beginPath(); x.arc(px, py, 7, 0, 7); x.fill(); x.stroke();
      x.fillStyle = w.text; x.font = 'bold 9px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(tr.num), px, py + 0.5);
    }
  }
}
