// 競電 KEIDEN — メイン（ゲーム進行）
import * as THREE from '../vendor/three.module.js?v=20261212-card';
import { COURSES, WEATHERS, wakuOf } from './data.js?v=20261212-card';
import { Track } from './track.js?v=20261212-card';
import { RaceSim } from './sim.js?v=20261212-card';
import { createRace } from './setup.js?v=20261212-card';
import { Pools, monteCarlo, ticketPayout, BET } from './betting.js?v=20261212-card';
import { buildWorld } from './world.js?v=20261212-card';
import { TrainView } from './trainModel.js?v=20261212-card';
import { Director } from './camera.js?v=20261212-card';
import { Commentator, RaceCaller } from './commentary.js?v=20261212-card';
import { Sfx } from './audio.js?v=20261212-card';
import { RNG } from './rng.js?v=20261212-card';
import { loadSave, newSave, writeSave, clearSave, yen } from './storage.js?v=20261212-card';
import { Paddock } from './ui/paddock.js?v=20261212-card';
import { Hud } from './ui/hud.js?v=20261212-card';
import { Results } from './ui/result.js?v=20261212-card';
import { Top5Ui } from './ui/top5.js?v=20261212-card';
import { WAKU } from './data.js?v=20261212-card';
import { generatePeriodRaces, simulateTop5Crowd, newPeriod, isSalesRace, isCurrentPeriod, deserializeEntrants, periodIsUsable, recordWinner, settlePeriod, userPayout, netFund, payoutPer100, TOP5_TAKEOUT } from './top5.js?v=20261212-card';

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
    const onResize = () => this.resize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 150));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

    const s = loadSave();
    if (s && s.top5 && !periodIsUsable(s.top5)) s.top5 = null;
    this.isNew = !s;
    this.save = s || newSave();
    writeSave(this.save);
    this.sfx = new Sfx();
    this.comm = new Commentator($('subtitle'));
    this.setMuted(!!this.save.muted);
    this.paddock = new Paddock(this);
    this.hud = new Hud(this);
    this.results = new Results(this);
    this.top5ui = new Top5Ui(this);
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
    this.COURSES = COURSES;
    this.top5Math = { settlePeriod, userPayout, recordWinner, netFund, payoutPer100, TOP5_TAKEOUT };
    window.__keiden = this;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  bind() {
    // 最初のユーザー操作でAudioContextを解錠（iOS等はtouchend/clickが必要）
    const unlock = () => { this.sfx.ensure(); };
    for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, unlock, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.sfx.ctx && this.sfx.ctx.state === 'suspended') this.sfx.ctx.resume(); });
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
      if (this.state !== 'race' && this.state !== 'countdown') return;
      const map = { 1: 'auto', 2: 'leader', 3: 'chase', 4: 'tv', 5: 'aerial', 6: 'cab', 7: 'stands', g: 'stands', G: 'stands' };
      if (map[e.key]) { this.director.setMode(map[e.key]); this.hud.syncCam(); }
    });
    const lookIgnore = (el) => !!(el && el.closest && el.closest('button, input, a, select, textarea, .rank-board, .hud-controls, .speed-btns, .cam-btns, #minimap, #menu, #myTickets'));
    window.addEventListener('pointerdown', (e) => {
      if (lookIgnore(e.target)) return;
      if (this.director?.onLookDown(e)) e.preventDefault();
    });
    window.addEventListener('pointermove', (e) => { this.director?.onLookMove(e); });
    window.addEventListener('pointerup', (e) => { this.director?.onLookUp(e); });
    window.addEventListener('pointercancel', (e) => { this.director?.onLookUp(e); });
    window.addEventListener('wheel', (e) => {
      if (lookIgnore(e.target)) return;
      if (this.director?.onLookWheel(e)) e.preventDefault();
    }, { passive: false });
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
    if (id !== 'scrTop5') $('scrTop5').classList.add('hidden');
  }
  toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), 2200);
  }
  addBalance(d) { this.save.balance += d; writeSave(this.save); this.updateTopbar(); }
  updateTopbar() { $('balance').textContent = yen(this.save.balance); }
  persist() { writeSave(this.save); }
  // 決定論的シードから、開催中TOP5の各レース1着を先読み（購入テスト・検証用）
  predictTop5Winners() {
    const s = this.save.top5;
    if (!s) return [];
    return s.races.map((plan) => {
      const course = COURSES.find((c) => c.id === plan.courseId);
      const track = this.tracks[plan.courseId] || (this.tracks[plan.courseId] = new Track(course));
      const ents = deserializeEntrants(plan.entrants);
      const sim = new RaceSim(track, ents, { laps: plan.laps, seed: plan.seed, grip: plan.grip, recordEvents: false });
      return sim.runToEnd(0.1, 900)[0].num;
    });
  }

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

  async ensureTop5(raceNo) {
    const s = this.save;
    if (s.top5 && !periodIsUsable(s.top5)) { s.top5 = null; this.persist(); }
    if (isCurrentPeriod(s.top5, raceNo)) return s.top5;
    if (!isSalesRace(raceNo)) return null;
    $('loadingText').textContent = '今後5レースの番組を編成中…（TOP5）';
    await nextFrame();
    const rng = new RNG();
    const races = await generatePeriodRaces({
      startRace: raceNo,
      lastCourse: s.lastCourse,
      formHistory: s.form,
      tracks: this.tracks,
      rng,
      onRace: async (i) => {
        $('loadingText').textContent = `今後5レースの番組を編成中…（${i + 1}/5）`;
        $('loadingBar').style.width = `${4 + i * 8}%`;
        await nextFrame();
      },
    });
    $('loadingText').textContent = 'TOP5のAI購入者が投票中…';
    await nextFrame();
    const crowd = simulateTop5Crowd(races, rng);
    s.top5 = newPeriod({ periodStart: raceNo, races, crowd, carryIn: s.top5Carry || 0 });
    this.persist();
    return s.top5;
  }

  async nextRace() {
    try {
    const raceNo = this.save.raceNo + 1;
    const liveTop5 = isCurrentPeriod(this.save.top5, raceNo) && (this.save.top5.tickets || []).length;
    if (this.save.balance < 100 && !liveTop5) return this.gameOver();
    this.state = 'loading';
    this.show('scrLoading');
    $('loadingBar').style.width = '0%';
    $('loadingText').textContent = 'コースを準備中…';
    await nextFrame();
    await this.ensureTop5(raceNo);
    let plan = isCurrentPeriod(this.save.top5, raceNo)
      ? (this.save.top5.races || []).find((r) => r.raceNo === raceNo)
      : null;
    let course, laps, weather;
    if (plan) {
      try {
        course = COURSES.find((c) => c.id === plan.courseId);
        weather = WEATHERS.find((w) => w.id === plan.weatherId);
        if (!course || !weather) throw new Error('bad TOP5 plan');
        this.entrants = deserializeEntrants(plan.entrants);
        this.loadCourse(course);
        this.previewMode = false;
        this.raceNo = raceNo;
        this.laps = laps = plan.laps;
        this.weather = weather;
        this.distance = plan.distance;
        this.raceName = plan.raceName;
        this.byNum = Object.fromEntries(this.entrants.map((e) => [e.num, e]));
        this.seed = plan.seed;
        this.sim = new RaceSim(this.track, this.entrants, { laps, seed: this.seed, grip: weather.grip });
      } catch (e) {
        console.warn('壊れたTOP5番組を破棄して通常レースに切替', e);
        this.save.top5 = null;
        this.persist();
        plan = null;
      }
    }
    if (!plan) {
      const rng = new RNG();
      const choices = COURSES.filter((c) => c.id !== this.save.lastCourse);
      course = rng.pick(choices);
      laps = rng.chance(0.3) ? 2 : 1;
      const wsum = WEATHERS.reduce((a, w) => a + w.w, 0);
      let x = rng.next() * wsum; weather = WEATHERS[0];
      for (const w of WEATHERS) { x -= w.w; if (x <= 0) { weather = w; break; } }
      this.loadCourse(course);
      this.previewMode = false;
      this.raceNo = raceNo; this.laps = laps; this.weather = weather;
      this.distance = Math.round(this.track.L * laps / 10) * 10;
      const grade = rng.pick(GRADES);
      this.raceName = `${rng.pick(course.raceNames)}（${grade}）`;
      this.entrants = createRace({ raceNo, track: this.track, course, rng, laps, weather, formHistory: this.save.form });
      this.byNum = Object.fromEntries(this.entrants.map((e) => [e.num, e]));
      this.seed = (rng.next() * 2 ** 31) >>> 0;
      this.sim = new RaceSim(this.track, this.entrants, { laps, seed: this.seed, grip: weather.grip });
    }
    $('loadingBar').style.width = '40%';
    $('loadingText').textContent = '出走車を配置中…';
    await nextFrame();
    this.views = this.entrants.map((e) => {
      const v = new TrainView(e, WAKU[e.waku]);
      v.setNight(this.world.theme.trainNight);
      v.setupLights(this.scene);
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
    this.pools.simulateCrowd(this.mc, this.entrants, new RNG());
    $('loadingBar').style.width = '100%';
    this.tickets = [];
    $('raceInfo').innerHTML = `第<b>${raceNo}</b>R <b>${this.raceName}</b>　${course.name} ${this.distance.toLocaleString()}m・${weather.name}`;
    this.state = 'paddock';
    this.show('scrPaddock');
    this.paddock.open();
    try { this.top5ui.refresh(); } catch (e) { console.warn('TOP5表示をスキップ', e); }
    } catch (e) {
      console.error(e);
      this.state = 'title';
      this.show('scrTitle');
      this.toast('レース準備に失敗しました。もう一度お試しください');
    }
  }

  startRace() {
    if (this.state !== 'paddock') return;
    const hasTop5 = this.save.top5 && !this.save.top5.settled && (this.save.top5.tickets || []).length;
    if (!this.tickets.length && !hasTop5 && !confirm('電券を購入していません。見送り（ケン）して観戦しますか？')) return;
    this.sfx.ensure(); this.unlockSpeech();
    if (this.save.top5 && !this.save.top5.salesClosed && isSalesRace(this.raceNo)) {
      this.save.top5.salesClosed = true;
      this.persist();
    }
    for (const t of this.tickets) this.pools.add(t.type, t.key, t.amount);
    this.totalBet = this.tickets.reduce((a, t) => a + t.amount, 0);
    this.director = new Director(this.camera, this.track, $('c3d'), this.world);
    const fav = this.tickets.length ? Number(this.tickets[0].key.split('-')[0]) : this.entrants.slice().sort((a, b) => this.mc.win[b.num - 1] - this.mc.win[a.num - 1])[0].num;
    this.director.setFocus(BET[this.tickets[0]?.type]?.unit === 'waku' ? this.entrants.find((e) => e.waku === fav)?.num : fav);
    this.comm.reset();
    this.caller = new RaceCaller(this.comm, this.entrants, this.track, this.laps);
    this.state = 'countdown';
    this.show('scrRace');
    this.hud.open();
    this.simAcc = 0; this.finishing = false; this.thirdT = null; this.cheerT = null; this.lastCheer = 0;
    this.caller.intro(`第${this.raceNo}レース、${this.raceName.replace(/（.*）/, '')}`, this.course);
    this.sfx.melody();
    const cd = $('countdown');
    cd.classList.remove('hidden');
    let n = 3;
    const tick = () => {
      if (this.state !== 'countdown') { cd.classList.add('hidden'); return; }
      if (n > 0) { cd.textContent = n; this.sfx.bell(); n--; setTimeout(tick, 900); }
      else { cd.textContent = '発車！'; this.sfx.fanfare(); setTimeout(() => cd.classList.add('hidden'), 700); this.state = 'race'; this.sfx.startRun(); this.sfx.horn(); }
    };
    setTimeout(tick, 1800);
  }

  // テスト用：指定コースの観客席から決勝線・終盤の通過を見せる
  debugStandsView(courseId, opts = {}) {
    const course = COURSES.find((c) => c.id === courseId);
    if (!course) throw new Error('unknown course ' + courseId);
    if (this.director && this.director.mode === 'stands') this.director._leaveStands();
    const entrants = this.entrants;
    this.loadCourse(course);
    this.previewMode = false;
    this.course = course;
    if (entrants && entrants.length) {
      this.entrants = entrants;
      this.byNum = Object.fromEntries(this.entrants.map((e) => [e.num, e]));
      const grip = this.weather?.grip ?? 1;
      this.sim = new RaceSim(this.track, this.entrants, { laps: this.laps || 1, seed: this.seed || 1, grip });
      const D = this.sim.D;
      this.sim.trains.forEach((t, i) => {
        t.s = D - 4 - i * 13;
        t.v = 32;
        t.finished = false;
      });
      this.sim.order = this.sim.trains.slice().sort((a, b) => b.s - a.s || a.num - b.num);
      this.sim.order.forEach((tr, i) => { tr.rank = i + 1; });
      this.sim.started = true;
      this.timeScale = 0;
      this.finishing = true;
      this.views = this.entrants.map((e) => {
        const v = new TrainView(e, WAKU[e.waku]);
        v.setNight(this.world.theme.trainNight);
        v.setupLights(this.scene);
        this.scene.add(v.group);
        const tr = this.sim.trains.find((x) => x.num === e.num);
        v.update(this.track, this.sim, tr);
        return v;
      });
    }
    this.director = new Director(this.camera, this.track, $('c3d'), this.world);
    this.director.setMode('stands');
    if (this.sim) { this.director.cut = true; this.director.update(0.2, this.sim); }
    const ex = opts.excite != null ? opts.excite : 1;
    this.world.setCrowdExcite?.(ex);
    if (this.world.updateCrowd) { this.world.crowdExcite = ex; this.world.updateCrowd(); }
    const focus = this.track.pos(0, 0);
    this.world.update(focus);
    this.renderer.render(this.scene, this.camera);
    return { course: course.id, seat: this.director._standSeat(), hidden: this.world._crowdHidden };
  }

  // 電車 num がカメラにどれだけ近いか（0〜1）
  nearness(num) {
    const tr = this.sim.trains.find((t) => t.num === num); if (!tr) return 0;
    if (this.director.lockNum === num) return 1;
    const p = this.track.sample(tr.s - 10), c = this.camera.position;
    return Math.max(0, 1 - Math.hypot(p.x - c.x, p.z - c.z, c.y) / 190);
  }
  updateHeadlights() {
    if (!this.views || !this.sim) return;
    const tk = this.track;
    const cam = this.camera.position;
    const ranked = this.views.map((v, i) => {
      const tr = this.sim.trains[i];
      const p = tk.pos(tr.s, this.sim.offsetAt(tr, tr.s));
      const dist = Math.hypot(p.x - cam.x, p.z - cam.z);
      const tun = tk.inTunnel(tr.s) || tk.inTunnel(tr.s - 8) ? 1 : 0;
      return { v, tr, dist, tun, rank: tr.rank || 99 };
    });
    const near = ranked.slice().sort((a, b) => a.dist - b.dist);
    const spots = new Set();
    for (const x of near) {
      if (spots.size >= 3) break;
      if (x.dist < 220 || x.rank <= 3) spots.add(x.v);
    }
    for (const x of ranked) x.v.setHeadlights(x.tun, spots.has(x.v));
  }

  // 先頭がゴール前（残りレース距離の約10%）に入ったら大歓声。ゴール後もしばらく続けて減衰
  updateCheer() {
    const sim = this.sim, lead = sim.order[0];
    const win = Math.max(300, sim.D * 0.1);
    const toFinish = sim.D - lead.s;
    let lv = 0;
    if (sim.firstFinishT === null) lv = toFinish < win ? Math.min(1, 0.35 + 0.65 * (1 - toFinish / win)) : 0;
    else lv = Math.max(0, 1 - (sim.t - sim.firstFinishT) / 9);
    const f = this.track.sample(0), c = this.camera.position;   // 決勝線に近いほど大きく聞こえる
    const near = Math.max(0, 1 - Math.hypot(f.x - c.x, f.z - c.z) / 400);
    this.sfx.setCheer(lv, near);
    this.world.setCrowdExcite?.(lv);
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
    if (this.director && this.director.mode === 'stands') this.director._leaveStands();
    this.sfx.stopRun(); this.sfx.setCheer(0);
    this.world.setCrowdExcite?.(0.35);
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
    // TOP5：1着を記録し、5走目なら決済
    let top5Payout = 0, top5Result = null;
    if (isCurrentPeriod(sv.top5, this.raceNo)) {
      recordWinner(sv.top5, this.raceNo, order[0]);
      if (sv.top5.winners.filter((x) => x != null).length >= 5 && !sv.top5.settled) {
        top5Result = settlePeriod(sv.top5);
        top5Payout = userPayout(sv.top5.tickets, top5Result);
        if (top5Payout > 0) {
          this.addBalance(top5Payout);
          if (totalReturn === 0) sv.stats.hits++;
          totalReturn += top5Payout;
          sv.stats.ret += top5Payout;
          sv.stats.best = Math.max(sv.stats.best, Math.max(totalReturn, top5Payout));
        }
        sv.top5Carry = top5Result.carryOut || 0;
      }
      writeSave(sv);
    }
    if (totalReturn > 0) this.sfx.fanfare();
    const r = {
      raceNo: this.raceNo, raceName: this.raceName, courseName: this.course.name, distance: this.distance, weather: this.weather.name,
      res, order, settle, totalReturn, totalBet: this.totalBet, bestHit, balance: sv.balance, profit: totalReturn - this.totalBet,
      wakuOf, names: Object.fromEntries(this.entrants.map((e) => [e.num, e.def.name])), models: Object.fromEntries(this.entrants.map((e) => [e.num, e.def.model])),
      top5Payout, top5Result, top5: sv.top5, regularReturn: totalReturn - top5Payout,
    };
    // 波乱判定：6番人気以下（単勝人気）が3着以内 → 大悲鳴
    const tanRank = this.pools.popularityRank('tan');
    const upsets = res.slice(0, 3).map((x, i) => ({ num: x.num, pos: i + 1, ninki: tanRank[String(x.num)] })).filter((u) => u.ninki >= 6);
    r.upset = null;
    if (upsets.length) {
      const worst = upsets.reduce((a, b) => (b.ninki > a.ninki ? b : a));
      const intensity = Math.min(1, 0.2 + (worst.ninki - 6) * 0.2 + (upsets.length - 1) * 0.15 + (worst.pos === 1 ? 0.15 : 0));
      r.upset = { list: upsets, worst, intensity };
    }
    this.lastResult = r;
    setTimeout(() => { this.results.show(r); if (r.upset) this.sfx.scream(r.upset.intensity); }, 300);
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
        for (const ev of this.sim.events.splice(0)) {
          this.caller.handle(ev, this.sim);
          if (ev.type === 'stopArrive') this.sfx.brake(this.nearness(ev.num));
          if (ev.type === 'finish' && ev.pos === 1) { this.sfx.cheerBurst(1); this.cheerT = this.t; }
        }
      }
      this.caller.tick(this.sim);
      // 3着確定から少し後に結果へ
      if (this.sim.finishedCount >= 3 && this.thirdT === null) this.thirdT = this.t;
      if (!this.finishing && (this.sim.done || (this.thirdT !== null && this.t - this.thirdT > 4))) {
        this.finishing = true;
        setTimeout(() => this.finishRace(), 1200);
      }
    }
    if (this.views && this.sim) {
      for (let i = 0; i < this.views.length; i++) this.views[i].update(tk, this.sim, this.sim.trains[i]);
      this.updateHeadlights();
    }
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
        this.world.updateTunnelLights?.(this.camera.position, this.director.inTunnel);
      }
      if (this.state === 'race') {
        this.hud.update(this.sim, dt);
        // 走行音（近い3編成・追従中の電車は常に大きく）＋ゴール前の大歓声
        const cd = this.camera.getWorldDirection(this._cd || (this._cd = new THREE.Vector3()));
        const lock = this.director.lockNum;
        this.sfx.updateRun(this.sim.trains, tk, this.camera, { focus: lock, tunnel: this.director.inTunnel, timeScale: this.timeScale, camDir: { x: cd.x, z: cd.z } }, dt);
        this.updateCheer();
      }
    } else {
      const c = tk.pos(-40, 0);
      Director.prototype.orbit.call({ cam: this.camera }, this.t, new THREE.Vector3(c.x, 0, c.z));
      focus = c;
      this.world.setTunnel(0);
      this.world.updateTunnelLights?.(null, 0);
    }
    if (focus) this.world.update(focus);
    this.renderer.render(this.scene, this.camera);
  }
}

new Game();
