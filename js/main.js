// 競電 KEIDEN — メイン（ゲーム進行）
import * as THREE from '../vendor/three.module.js';
import { COURSES, WEATHERS, wakuOf } from './data.js';
import { Track } from './track.js';
import { RaceSim } from './sim.js';
import { createRace } from './setup.js';
import { Pools, monteCarlo, ticketPayout, BET } from './betting.js';
import { buildWorld } from './world.js';
import { TrainView } from './trainModel.js';
import { Director } from './camera.js';
import { Commentator, RaceCaller } from './commentary.js';
import { Sfx } from './audio.js';
import { RNG } from './rng.js';
import { loadSave, newSave, writeSave, clearSave, yen } from './storage.js';
import { Paddock } from './ui/paddock.js';
import { Hud } from './ui/hud.js';
import { Results } from './ui/result.js';
import { WAKU } from './data.js';

const $ = (id) => document.getElementById(id);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const SCREENS = ['scrTitle', 'scrLoading', 'scrPaddock', 'scrRace', 'scrResult', 'scrShare', 'scrOver', 'scrHow'];
const GRADES = ['G1', 'G2', 'G3', 'OP', 'OP', 'G3'];
const SIM_DT = 0.05;

class Game {
  constructor() {
    this.wakuOf = wakuOf;
    const canvas = $('c3d');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.5, 9000);
    this.resize();
    window.addEventListener('resize', () => this.resize());

    const s = loadSave();
    this.isNew = !s;
    this.save = s || newSave();
    writeSave(this.save);
    this.sfx = new Sfx();
    this.comm = new Commentator($('subtitle'));
    this.setMuted(!!this.save.muted);
    this.paddock = new Paddock(this);
    this.hud = new Hud(this);
    this.results = new Results(this);
    this.tracks = {};
    this.tickets = [];
    this.timeScale = 2;
    this.state = 'title';
    this.clock = new THREE.Clock();
    this.t = 0;
    this.bind();
    this.updateTopbar();
    this.showTitle();
    this.setupPreview();
    this.loop();
    window.__keiden = this;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  bind() {
    $('btnStart').addEventListener('click', () => { this.sfx.ensure(); this.unlockSpeech(); this.nextRace(); });
    $('btnGo').addEventListener('click', () => this.startRace());
    $('btnMute').addEventListener('click', () => this.setMuted(!this.muted));
    $('btnMenu').addEventListener('click', () => $('menu').classList.toggle('hidden'));
    const how = () => { $('menu').classList.add('hidden'); $('scrHow').classList.remove('hidden'); };
    $('btnHow').addEventListener('click', how); $('mnHow').addEventListener('click', how);
    $('btnHowClose').addEventListener('click', () => $('scrHow').classList.add('hidden'));
    const reset = () => {
      $('menu').classList.add('hidden');
      if (this.state === 'race') return this.toast('レース中はリセットできません');
      if (!confirm('セーブデータを消して、新しいランダム資金でやり直しますか？')) return;
      clearSave(); this.save = newSave(); writeSave(this.save); this.isNew = true; this.tickets = [];
      this.updateTopbar(); this.showTitle();
    };
    $('btnReset').addEventListener('click', reset); $('mnReset').addEventListener('click', reset);
    $('mnStats').addEventListener('click', () => {
      $('menu').classList.add('hidden');
      const st = this.save.stats;
      const rr = st.bet ? Math.round((st.ret / st.bet) * 100) : 0;
      alert(`【成績】\nレース数：${st.races}\n的中レース：${st.hits}\n投資合計：${yen(st.bet)}\n払戻合計：${yen(st.ret)}\n回収率：${rr}%\n最高払戻：${yen(st.best)}\n初期資金：${yen(this.save.startFunds)}\n現在の所持金：${yen(this.save.balance)}`);
    });
    document.querySelectorAll('.speed-btns button[data-speed]').forEach((b) => b.addEventListener('click', () => {
      this.timeScale = +b.dataset.speed;
      document.querySelectorAll('.speed-btns button[data-speed]').forEach((x) => x.classList.toggle('on', x === b));
    }));
    $('btnSkip').addEventListener('click', () => { if (this.state === 'race' || this.state === 'countdown') this.skipRace(); });
    $('btnRestart').addEventListener('click', () => { this.save = newSave(); writeSave(this.save); this.isNew = true; this.updateTopbar(); this.showTitle(); });
    window.addEventListener('keydown', (e) => {
      if (this.state !== 'race') return;
      const map = { 1: 'auto', 2: 'leader', 3: 'chase', 4: 'tv', 5: 'aerial', 6: 'cab' };
      if (map[e.key]) { this.director.setMode(map[e.key]); this.hud.syncCam(); }
    });
  }

  unlockSpeech() {
    if ('speechSynthesis' in window) { try { const u = new SpeechSynthesisUtterance(''); u.volume = 0; speechSynthesis.speak(u); } catch (e) { /* noop */ } }
  }
  setMuted(m) {
    this.muted = m; this.save.muted = m; writeSave(this.save);
    this.comm.setMuted(m); this.sfx.setMuted(m);
    $('btnMute').textContent = m ? '🔇' : '🔊';
  }
  show(id) {
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id && !(s === 'scrRace' && id === null && this.state === 'race'));
    if (id) $(id).classList.remove('hidden');
  }
  toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), 2200);
  }
  addBalance(d) { this.save.balance += d; writeSave(this.save); this.updateTopbar(); }
  updateTopbar() { $('balance').textContent = yen(this.save.balance); }

  showTitle() {
    this.state = 'title';
    this.show('scrTitle');
    const box = $('fundBox');
    if (this.isNew) {
      box.innerHTML = 'あなたの初期資金（ランダム 5,000〜50,000円）<b id="fundRoll">-</b>';
      const target = this.save.balance, t0 = performance.now();
      const roll = () => {
        const k = (performance.now() - t0) / 1400;
        const el = $('fundRoll'); if (!el) return;
        if (k < 1) { el.textContent = yen(Math.round((5000 + Math.random() * 45000) / 100) * 100); requestAnimationFrame(roll); }
        else { el.textContent = yen(target); this.sfx.ensure() && this.sfx.coin(); }
      };
      roll();
    } else {
      box.innerHTML = `前回の続きから（第${this.save.raceNo}Rまで終了）<b>${yen(this.save.balance)}</b>`;
    }
    $('raceInfo').innerHTML = '';
  }

  // タイトル背景用：最初のコースを表示
  setupPreview() {
    const course = COURSES[Math.floor(Math.random() * COURSES.length)];
    this.loadCourse(course);
    this.previewMode = true;
  }

  loadCourse(course) {
    if (this.world) this.world.dispose();
    if (this.views) for (const v of this.views) this.scene.remove(v.group);
    this.views = null;
    this.track = this.tracks[course.id] || (this.tracks[course.id] = new Track(course));
    this.course = course;
    this.world = buildWorld(this.scene, this.track, course);
    this.renderer.toneMappingExposure = this.world.theme.exposure;
  }

  async nextRace() {
    if (this.save.balance < 100) return this.gameOver();
    this.state = 'loading';
    this.show('scrLoading');
    $('loadingBar').style.width = '0%';
    $('loadingText').textContent = 'コースを準備中…';
    await nextFrame();
    const rng = new RNG();
    const raceNo = this.save.raceNo + 1;
    const choices = COURSES.filter((c) => c.id !== this.save.lastCourse);
    const course = rng.pick(choices);
    const laps = rng.chance(0.3) ? 2 : 1;
    const wsum = WEATHERS.reduce((a, w) => a + w.w, 0);
    let x = rng.next() * wsum, weather = WEATHERS[0];
    for (const w of WEATHERS) { x -= w.w; if (x <= 0) { weather = w; break; } }
    this.loadCourse(course);
    this.previewMode = false;
    $('loadingBar').style.width = '15%';
    $('loadingText').textContent = '出走車を選定中…';
    await nextFrame();
    this.raceNo = raceNo; this.laps = laps; this.weather = weather;
    this.distance = Math.round(this.track.L * laps / 10) * 10;
    const grade = rng.pick(GRADES);
    this.raceName = `${rng.pick(course.raceNames)}（${grade}）`;
    this.entrants = createRace({ raceNo, track: this.track, course, rng, laps, weather, formHistory: this.save.form });
    this.byNum = Object.fromEntries(this.entrants.map((e) => [e.num, e]));
    this.seed = (rng.next() * 2 ** 31) >>> 0;
    this.sim = new RaceSim(this.track, this.entrants, { laps, seed: this.seed, grip: weather.grip });
    this.views = this.entrants.map((e) => {
      const v = new TrainView(e, WAKU[e.waku]);
      v.setNight(this.world.theme.trainNight);
      this.scene.add(v.group);
      v.update(this.track, this.sim, this.sim.trains.find((t) => t.num === e.num));
      return v;
    });
    $('loadingText').textContent = 'AI購入者が予想中…（シミュレーション）';
    const nums = this.entrants.map((e) => e.num);
    this.mc = await monteCarlo((i) => new RaceSim(this.track, this.entrants, { laps, seed: this.seed + 7919 * (i + 1), grip: weather.grip, recordEvents: false }), 90, nums,
      (k) => { $('loadingBar').style.width = `${20 + k * 70}%`; });
    $('loadingText').textContent = '投票を集計中…';
    await nextFrame();
    this.pools = new Pools(nums, wakuOf);
    this.pools.simulateCrowd(this.mc, this.entrants, rng);
    $('loadingBar').style.width = '100%';
    this.tickets = [];
    $('raceInfo').innerHTML = `第<b>${raceNo}</b>R <b>${this.raceName}</b>　${course.name} ${this.distance.toLocaleString()}m・${weather.name}`;
    this.state = 'paddock';
    this.show('scrPaddock');
    this.paddock.open();
  }

  startRace() {
    if (this.state !== 'paddock') return;
    if (!this.tickets.length && !confirm('電券を購入していません。見送り（ケン）して観戦しますか？')) return;
    this.sfx.ensure(); this.unlockSpeech();
    for (const t of this.tickets) this.pools.add(t.type, t.key, t.amount);
    this.totalBet = this.tickets.reduce((a, t) => a + t.amount, 0);
    this.director = new Director(this.camera, this.track);
    const fav = this.tickets.length ? Number(this.tickets[0].key.split('-')[0]) : this.entrants.slice().sort((a, b) => this.mc.win[b.num - 1] - this.mc.win[a.num - 1])[0].num;
    this.director.setFocus(BET[this.tickets[0]?.type]?.unit === 'waku' ? this.entrants.find((e) => e.waku === fav)?.num : fav);
    this.comm.reset();
    this.caller = new RaceCaller(this.comm, this.entrants, this.track, this.laps);
    this.state = 'countdown';
    this.show('scrRace');
    this.hud.open();
    this.simAcc = 0; this.finishing = false; this.thirdT = null;
    this.caller.intro(`第${this.raceNo}レース、${this.raceName.replace(/（.*）/, '')}`, this.course);
    this.sfx.melody();
    const cd = $('countdown');
    cd.classList.remove('hidden');
    let n = 3;
    const tick = () => {
      if (this.state !== 'countdown') { cd.classList.add('hidden'); return; }
      if (n > 0) { cd.textContent = n; this.sfx.bell(); n--; setTimeout(tick, 900); }
      else { cd.textContent = '発車！'; this.sfx.fanfare(); setTimeout(() => cd.classList.add('hidden'), 700); this.state = 'race'; this.sfx.startRun(); }
    };
    setTimeout(tick, 1800);
  }

  skipRace() {
    this.state = 'race';
    $('countdown').classList.add('hidden');
    this.sim.recordEvents = false;
    this.sim.runToEnd(0.1, 900);
    this.finishRace();
  }

  finishRace() {
    if (this.state === 'result') return;
    this.state = 'result';
    this.sfx.stopRun();
    if (!this.sim.done) { this.sim.recordEvents = false; this.sim.runToEnd(0.1, 900); }
    const res = this.sim.result();
    const order = res.map((x) => x.num);
    const settle = this.pools.settle(order);
    let totalReturn = 0, bestHit = null, bestPay = 0;
    for (const t of this.tickets) {
      const p = ticketPayout(t, settle);
      totalReturn += p;
      if (p > bestPay) { bestPay = p; bestHit = t; }
    }
    this.addBalance(totalReturn);
    const sv = this.save;
    sv.raceNo = this.raceNo; sv.lastCourse = this.course.id;
    sv.stats.races++; sv.stats.bet += this.totalBet; sv.stats.ret += totalReturn;
    if (totalReturn > 0) sv.stats.hits++;
    sv.stats.best = Math.max(sv.stats.best, totalReturn);
    sv.history.push({ raceNo: this.raceNo, course: this.course.id, order: order.slice(0, 3), bet: this.totalBet, ret: totalReturn });
    sv.history = sv.history.slice(-50);
    res.forEach((x, i) => { const id = this.byNum[x.num].def.id; sv.form[id] = [...(sv.form[id] || []), i + 1].slice(-5); });
    writeSave(sv);
    if (totalReturn > 0) this.sfx.fanfare();
    const r = {
      raceNo: this.raceNo, raceName: this.raceName, courseName: this.course.name, distance: this.distance, weather: this.weather.name,
      res, order, settle, totalReturn, totalBet: this.totalBet, bestHit, balance: sv.balance, profit: totalReturn - this.totalBet,
      wakuOf, names: Object.fromEntries(this.entrants.map((e) => [e.num, e.def.name])), models: Object.fromEntries(this.entrants.map((e) => [e.num, e.def.model])),
    };
    this.lastResult = r;
    setTimeout(() => this.results.show(r), 300);
  }

  gameOver() {
    this.state = 'over';
    const st = this.save.stats;
    $('overText').innerHTML = `所持金が100円を下回りました。<br>${st.races}レースで投資 ${yen(st.bet)}・払戻 ${yen(st.ret)}<br>初期資金 ${yen(this.save.startFunds)}`;
    this.show('scrOver');
  }

  loop() {
    requestAnimationFrame(() => this.loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.t += dt;
    const tk = this.track;
    if (!tk) return;
    if (this.state === 'race') {
      this.simAcc += dt * this.timeScale;
      let steps = 0;
      while (this.simAcc >= SIM_DT && steps < 60) {
        this.sim.step(SIM_DT); this.simAcc -= SIM_DT; steps++;
        for (const ev of this.sim.events.splice(0)) this.caller.handle(ev, this.sim);
      }
      this.caller.tick(this.sim);
      // 3着確定から少し後に結果へ
      if (this.sim.finishedCount >= 3 && this.thirdT === null) this.thirdT = this.t;
      if (!this.finishing && (this.sim.done || (this.thirdT !== null && this.t - this.thirdT > 4))) {
        this.finishing = true;
        setTimeout(() => this.finishRace(), 1200);
      }
    }
    if (this.views && this.sim) for (let i = 0; i < this.views.length; i++) this.views[i].update(tk, this.sim, this.sim.trains[i]);
    let focus;
    if ((this.state === 'race' || this.state === 'countdown' || this.state === 'result') && this.director && this.sim) {
      if (this.state === 'countdown') {
        // 発車前：先頭列車の横から
        const p = tk.pos(60, -26); this.camera.position.set(p.x, 7, p.z);
        const l = tk.pos(-40, 0); this.camera.lookAt(l.x, 2, l.z);
        focus = l;
      } else {
        focus = this.director.update(dt, this.sim);
        this.world.setTunnel(this.director.inTunnel);
      }
      if (this.state === 'race') {
        this.hud.update(this.sim, dt);
        // 走行音：カメラに近い列車の速度
        let best = 1e9, v = 0;
        for (const tr of this.sim.trains) { const p = tk.sample(tr.s); const d = Math.hypot(p.x - this.camera.position.x, p.z - this.camera.position.z); if (d < best) { best = d; v = tr.v; } }
        this.sfx.updateRun(v, Math.max(0, 1 - best / 160), dt);
      }
    } else {
      const c = tk.pos(-40, 0);
      Director.prototype.orbit.call({ cam: this.camera }, this.t, new THREE.Vector3(c.x, 0, c.z));
      focus = c;
      this.world.setTunnel(0);
    }
    if (focus) this.world.update(focus);
    this.renderer.render(this.scene, this.camera);
  }
}

new Game();
