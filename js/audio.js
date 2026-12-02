// 効果音（WebAudio合成）：発車メロディ・走行音・ファンファーレ
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; this.run = null; this.crowd = null; this.noiseBuf = null; this.unlocked = false; }
  ensure() {
    // ユーザー操作の前はAudioContextを作らない（ブラウザ警告・自動再生ブロック回避）
    if (!this.ctx && navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.5;
      // 全体のリミッタ（大歓声・悲鳴が重なっても割れにくくする）
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14; this.comp.knee.value = 20; this.comp.ratio.value = 6; this.comp.attack.value = 0.005; this.comp.release.value = 0.25;
      this.master.connect(this.comp); this.comp.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.unlocked = true;
    return this.ctx;
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.5; }
  tone(freq, t0, dur, type = 'sine', vol = 0.2) {
    const c = this.ctx; const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  // 発車メロディ（オリジナル）
  melody() {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + 0.05;
    const notes = [659, 784, 880, 1047, 880, 784, 880, 988, 1047, 1175, 1319];
    notes.forEach((f, i) => { this.tone(f, t + i * 0.16, 0.4, 'triangle', 0.16); this.tone(f / 2, t + i * 0.16, 0.3, 'sine', 0.06); });
  }
  fanfare() {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + 0.05;
    const seq = [[523, 0, 0.18], [659, 0.18, 0.18], [784, 0.36, 0.18], [1047, 0.54, 0.5], [784, 1.1, 0.16], [1047, 1.28, 0.9]];
    for (const [f, dt, d] of seq) { this.tone(f, t + dt, d + 0.2, 'sawtooth', 0.08); this.tone(f * 1.5, t + dt, d + 0.2, 'square', 0.03); }
  }
  bell() {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + 0.02;
    for (let i = 0; i < 10; i++) this.tone(1800, t + i * 0.09, 0.08, 'square', 0.05);
  }
  coin() {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime;
    this.tone(988, t, 0.1, 'square', 0.08); this.tone(1319, t + 0.08, 0.35, 'square', 0.08);
  }
  // ─── ユーティリティ ───
  noise() {
    if (this.noiseBuf) return this.noiseBuf;
    const c = this.ctx, len = c.sampleRate * 3, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return (this.noiseBuf = buf);
  }
  noiseSrc(offset = 0) {
    const src = this.ctx.createBufferSource(); src.buffer = this.noise(); src.loop = true;
    src.loopStart = 0; src.loopEnd = 3; src.start(0, offset % 3);
    return src;
  }
  // 残響（トンネル内・歓声用）：ノイズから作ったインパルス応答
  reverb() {
    if (this.verb) return this.verb;
    const c = this.ctx, len = Math.floor(c.sampleRate * 1.6), buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    const conv = c.createConvolver(); conv.buffer = buf;
    const send = c.createGain(); send.gain.value = 1;
    send.connect(conv); conv.connect(this.master);
    return (this.verb = { input: send });
  }
  // パルス状のノイズ（ジョイント音・拍手）
  tick(t0, freq, q, vol, dur, dest, pan = 0) {
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noise();
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    src.connect(f); f.connect(g);
    let out = g;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    out.connect(dest || this.master);
    src.start(t0, Math.random() * 2); src.stop(t0 + dur + 0.02);
  }

  // ─── 走行音（最大3編成を距離で合成：ジョイント音＋モーター/インバータ音＋転動音） ───
  startRun() {
    if (!this.ensure() || this.run) return;
    const c = this.ctx;
    this.runBus = c.createGain(); this.runBus.gain.value = 1; this.runBus.connect(this.master);
    this.runWet = c.createGain(); this.runWet.gain.value = 0.2; this.runBus.connect(this.runWet); this.runWet.connect(this.reverb().input);
    // 転動音は低域をカットして「ゴォォ」を作る
    const voices = [];
    for (let i = 0; i < 3; i++) {
      const out = c.createGain(); out.gain.value = 0;
      const pan = c.createStereoPanner ? c.createStereoPanner() : null;
      if (pan) { out.connect(pan); pan.connect(this.runBus); } else out.connect(this.runBus);
      const rumble = this.noiseSrc(i * 0.9), rf = c.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 400; rf.Q.value = 0.7;
      const rg = c.createGain(); rg.gain.value = 0; rumble.connect(rf); rf.connect(rg); rg.connect(out);
      const hiss = this.noiseSrc(i * 0.9 + 1.3), hf = c.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 1800; hf.Q.value = 0.8;
      const hg = c.createGain(); hg.gain.value = 0; hiss.connect(hf); hf.connect(hg); hg.connect(out);
      // モーター/インバータ：2本の鋸歯＋矩形をローパス、速度でピッチ上昇（段階的な「ヴィーン」）
      const o1 = c.createOscillator(); o1.type = 'sawtooth'; const o2 = c.createOscillator(); o2.type = 'square';
      const mf = c.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = 1500; mf.Q.value = 2.5;
      const mg = c.createGain(); mg.gain.value = 0;
      o1.connect(mf); o2.connect(mf); mf.connect(mg); mg.connect(out); o1.start(); o2.start();
      voices.push({ out, pan, rf, rg, hf, hg, o1, o2, mf, mg, num: -1, phase: Math.random(), vol: 0, step: 0 });
    }
    this.run = { voices, t: 0 };
  }
  // trains: sim.trains / track / camera / opts: {focus, tunnel, timeScale} / dt（実時間）
  updateRun(trains, track, camera, opts, dt) {
    if (!this.run || !this.ctx) return;
    const c = this.ctx, now = c.currentTime, cam = camera.position;
    const dir = opts.camDir;
    const rx = dir ? -dir.z : 1, rz = dir ? dir.x : 0, rl = Math.hypot(rx, rz) || 1;
    const sc = opts.timeScale || 1;
    const ranked = [];
    const tmp = this._tmp || (this._tmp = {});
    for (const tr of trains) {
      track.sample(tr.s - 10, tmp);
      const dx = tmp.x - cam.x, dz = tmp.z - cam.z, dy = cam.y - 2;
      const d = Math.max(0, Math.hypot(dx, dy, dz) - 12);
      let w = Math.pow(Math.max(0, 1 - d / 190), 1.6);
      if (tr.num === opts.focus) w = Math.max(w, 0.85);          // 追従中の電車は常に大きく
      ranked.push({ tr, w, pan: (dx * rx + dz * rz) / (Math.hypot(dx, dz) || 1) / rl, d });
    }
    ranked.sort((a, b) => b.w - a.w);
    const top = ranked.slice(0, 3);
    // 既に割り当て済みの声を維持して、プチノイズを避ける
    const used = new Set(), assign = [];
    for (const v of this.run.voices) { const k = top.find((r) => r.tr.num === v.num && !used.has(r)); if (k) { used.add(k); assign.push([v, k]); } }
    for (const v of this.run.voices) { if (assign.find((a) => a[0] === v)) continue; const k = top.find((r) => !used.has(r)); if (k) { used.add(k); v.num = k.tr.num; v.lastV = undefined; assign.push([v, k]); } else v.num = -1; }
    const tun = opts.tunnel || 0;
    this.runWet.gain.setTargetAtTime(0.12 + 0.55 * tun, now, 0.2);
    for (const v of this.run.voices) {
      const a = assign.find((x) => x[0] === v);
      if (!a) { v.out.gain.setTargetAtTime(0, now, 0.1); v.mg.gain.setTargetAtTime(0, now, 0.1); continue; }
      const { tr, w, pan } = a[1];
      const spd = Math.max(0, tr.v), k = Math.min(1, spd / 45);
      const moving = tr.dwell > 0 || tr.waiting ? 0.0 : 1;
      const vis = spd * (1 + (sc - 1) * 0.25);           // 倍速時は少し高く・速く
      const vol = w * (0.25 + 0.75 * Math.min(1, spd / 12));
      v.out.gain.setTargetAtTime(Math.min(1, vol), now, 0.08);
      if (v.pan) v.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, pan * 0.9)), now, 0.1);
      v.rg.gain.setTargetAtTime(0.55 * k * (1 + 0.8 * tun), now, 0.1);
      v.rf.frequency.setTargetAtTime(160 + vis * 9, now, 0.1);
      v.hg.gain.setTargetAtTime(0.16 * k * k, now, 0.1);
      v.hf.frequency.setTargetAtTime(1200 + vis * 40, now, 0.1);
      // インバータ音：加速中（速度が上がっている時）に強く、段階的に上昇
      const dv = (tr.v - (v.lastV ?? tr.v)) / Math.max(1e-3, dt * sc); v.lastV = tr.v;
      v.accel = (v.accel ?? 0.5) * 0.9 + Math.max(0, Math.min(1, dv / 1.0)) * 0.1;
      const accel = 0.25 + 0.75 * v.accel;
      const stepF = 380 + Math.floor(vis / 3.2) * 60 + (vis % 3.2) * 18;
      v.o1.frequency.setTargetAtTime(stepF, now, 0.05); v.o2.frequency.setTargetAtTime(stepF * 1.505, now, 0.05);
      v.mf.frequency.setTargetAtTime(700 + vis * 55, now, 0.1);
      v.mg.gain.setTargetAtTime((0.018 + 0.03 * accel) * (spd > 1.5 ? 1 : 0) * moving, now, 0.1);
      // ジョイント音（タタン…タタン）：25mごとに車軸2本ぶんの2連打
      if (spd > 1.5) {
        v.phase += (spd * sc * dt) / 25;
        let guard = 0;
        while (v.phase >= 1 && guard++ < 3) {
          v.phase -= 1;
          if (vol < 0.04) continue;
          const gap = Math.max(0.035, Math.min(0.13, 2.4 / Math.max(6, spd * sc)));
          const lv = Math.min(1, vol) * (0.35 + 0.65 * k);
          const t = now + 0.01, pn = Math.max(-0.9, Math.min(0.9, pan));
          for (let j = 0; j < 2; j++) {
            this.tick(t + j * gap, 900 + Math.random() * 300, 1.4, 0.55 * lv, 0.07, this.runBus, pn);
            this.tick(t + j * gap, 160, 1.2, 0.9 * lv, 0.09, this.runBus, pn);
          }
        }
      } else v.phase = Math.min(v.phase, 0.99);
    }
  }
  stopRun() {
    if (!this.run) return;
    const r = this.run; this.run = null;
    const now = this.ctx.currentTime;
    this.runBus.gain.setTargetAtTime(0, now, 0.25);
    setTimeout(() => {
      for (const v of r.voices) for (const n of [v.o1, v.o2]) { try { n.stop(); } catch (e) { /* noop */ } }
      try { this.runBus.disconnect(); this.runWet.disconnect(); } catch (e) { /* noop */ }
    }, 1200);
  }
  // 発車のホーン（2音のミュージックホーン風）
  horn(vol = 0.5) {
    if (!this.ensure()) return;
    const c = this.ctx, t = c.currentTime + 0.02;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * 0.22, t + 0.06); g.gain.setValueAtTime(vol * 0.22, t + 0.7); g.gain.exponentialRampToValueAtTime(0.001, t + 1.15);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
    f.connect(g); g.connect(this.master);
    for (const fr of [392, 494]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.connect(f); o.start(t); o.stop(t + 1.2); const o2 = c.createOscillator(); o2.type = 'square'; o2.frequency.value = fr * 2.01; const g2 = c.createGain(); g2.gain.value = 0.25; o2.connect(g2); g2.connect(f); o2.start(t); o2.stop(t + 1.2); }
  }
  // ブレーキのきしみ（駅停車時）
  brake(vol = 0.5) {
    if (!this.ensure() || vol < 0.03) return;
    const c = this.ctx, t = c.currentTime + 0.01, d = 1.5;
    const src = this.noiseSrc(Math.random() * 3), f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 9;
    f.frequency.setValueAtTime(3400, t); f.frequency.exponentialRampToValueAtTime(900, t + d);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16 * vol, t + 0.2); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    src.connect(f); f.connect(g); g.connect(this.runBus || this.master);
    src.stop(t + d + 0.05);
    this.tick(t + d - 0.1, 220, 1, 0.5 * vol, 0.18, this.runBus || this.master); // 停止時の「プシュ」
  }

  // ─── 観客：大歓声（ゴール前） ───
  // level: 0〜1（0で静か）。毎フレーム呼ぶ。near: 決勝線に近いほど1
  setCheer(level, near = 0.5) {
    if (!this.ensure()) return;
    if (!this.crowd) this.crowd = this._makeCrowd();
    const cr = this.crowd, now = this.ctx.currentTime;
    const L = Math.max(0, Math.min(1, level)) * (0.6 + 0.4 * near);
    cr.level = L;
    cr.bus.gain.setTargetAtTime(L * 0.9, now, L > cr.prev ? 0.25 : 0.7);
    cr.prev = L;
    // 声の高さをゆらがせて「わあああ」感を出す
    cr.voices.forEach((v, i) => { v.o.frequency.setTargetAtTime(v.f0 * (1 + 0.1 * L + 0.04 * Math.sin(now * (0.8 + i * 0.37))), now, 0.15); });
    cr.f1.frequency.setTargetAtTime(650 + 350 * Math.sin(now * 0.9) * L, now, 0.2);
    // 拍手（レベルに応じて密度アップ）
    if (L > 0.05 && now - cr.lastClap > 0.05) {
      const n = Math.round(2 + L * 7);
      for (let i = 0; i < n; i++) this.tick(now + Math.random() * 0.12, 1700 + Math.random() * 2200, 0.9, 0.16 * L, 0.035 + Math.random() * 0.03, cr.bus, Math.random() * 1.6 - 0.8);
      cr.lastClap = now;
    }
  }
  _makeCrowd() {
    const c = this.ctx, bus = c.createGain(); bus.gain.value = 0;
    const wet = c.createGain(); wet.gain.value = 0.35; bus.connect(wet); wet.connect(this.reverb().input);
    bus.connect(this.master);
    const nz = this.noiseSrc(0.4), f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 700; f1.Q.value = 0.9;
    const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1800; f2.Q.value = 0.7;
    const ng = c.createGain(); ng.gain.value = 0.9;
    nz.connect(f1); nz.connect(f2); f1.connect(ng); f2.connect(ng); ng.connect(bus);
    // ゆっくりしたうねり
    const lfo = c.createOscillator(); lfo.frequency.value = 0.9; const lg = c.createGain(); lg.gain.value = 0.25; lfo.connect(lg); lg.connect(ng.gain); lfo.start();
    // 母音っぽい声（鋸歯＋フォルマント）
    const voices = [];
    const fm = c.createBiquadFilter(); fm.type = 'bandpass'; fm.frequency.value = 900; fm.Q.value = 1.2;
    const vg = c.createGain(); vg.gain.value = 0.07; fm.connect(vg); vg.connect(bus);
    for (const f0 of [190, 235, 290, 360, 430, 520]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f0; o.detune.value = (Math.random() - 0.5) * 60; o.connect(fm); o.start(); voices.push({ o, f0 });
    }
    return { bus, f1, voices, level: 0, prev: 0, lastClap: 0 };
  }
  // ゴールの瞬間の爆発的な歓声
  cheerBurst(vol = 1) {
    if (!this.ensure()) return;
    const c = this.ctx, t = c.currentTime + 0.02, d = 3.2;
    const src = this.noiseSrc(Math.random() * 3), f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1000; f.Q.value = 0.6;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5 * vol, t + 0.25); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    src.connect(f); f.connect(g); g.connect(this.master); src.stop(t + d + 0.1);
    for (let i = 0; i < 40; i++) this.tick(t + Math.random() * 2.2, 1500 + Math.random() * 2500, 0.9, 0.2 * vol, 0.05, this.master, Math.random() * 1.6 - 0.8);
    for (let i = 0; i < 6; i++) { const f0 = 300 + Math.random() * 300; this._voice(t + Math.random() * 0.4, f0, f0 * 1.35, 1.6 + Math.random(), 0.05 * vol, 'sawtooth', [800, 2400]); }
  }
  // 声（母音フォルマント付き）
  _voice(t0, f0, f1, dur, vol, type, formants, dest, pan = 0) {
    const c = this.ctx, o = c.createOscillator(); o.type = type || 'sawtooth';
    o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur * 0.8);
    const vib = c.createOscillator(); vib.frequency.value = 5 + Math.random() * 3; const vg = c.createGain(); vg.gain.value = f0 * 0.03; vib.connect(vg); vg.connect(o.frequency);
    const g = c.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.12, dur * 0.2)); g.gain.setValueAtTime(vol, t0 + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    let out = g;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    out.connect(dest || this.master);
    for (const fr of formants || [800, 1800]) { const bf = c.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = fr; bf.Q.value = 4; o.connect(bf); bf.connect(g); }
    o.start(t0); vib.start(t0); o.stop(t0 + dur + 0.05); vib.stop(t0 + dur + 0.05);
  }
  // ─── 大悲鳴（波乱！ 人気薄の好走）：intensity 0〜1 ───
  scream(intensity = 0.5) {
    if (!this.ensure()) return;
    const c = this.ctx, t = c.currentTime + 0.05, I = Math.max(0.1, Math.min(1, intensity));
    const bus = c.createGain(); bus.gain.value = 0.55 + 0.45 * I; bus.connect(this.master);
    const wet = c.createGain(); wet.gain.value = 0.4; bus.connect(wet); wet.connect(this.reverb().input);
    const n = Math.round(10 + I * 26), span = 1.2 + I * 1.8;
    for (let i = 0; i < n; i++) {
      const at = t + Math.pow(Math.random(), 1.4) * span, pan = Math.random() * 1.8 - 0.9, kind = Math.random();
      if (kind < 0.45) {      // 甲高い悲鳴「キャーッ」
        const f = 900 + Math.random() * 900; this._voice(at, f, f * (1.35 + Math.random() * 0.3), 0.9 + Math.random() * 1.0, 0.05 + 0.04 * I, 'sawtooth', [1100, 2900], bus, pan);
      } else if (kind < 0.8) { // 男の「うわあああ」「ああっ」下降
        const f = 330 + Math.random() * 200; this._voice(at, f * 1.2, f * 0.55, 0.9 + Math.random() * 1.2, 0.06 + 0.04 * I, 'sawtooth', [700, 1200], bus, pan);
      } else {                 // 「えーーっ」と裏返る
        const f = 450 + Math.random() * 250; this._voice(at, f, f * 1.9, 0.6 + Math.random() * 0.8, 0.05 + 0.03 * I, 'square', [900, 2200], bus, pan);
      }
    }
    // どよめき（ノイズの塊）と、紙吹雪のように舞う落胆の拍手
    const src = this.noiseSrc(Math.random() * 3), f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.28 * I + 0.1, t + 0.5); g.gain.exponentialRampToValueAtTime(0.001, t + span + 2.2);
    src.connect(f); f.connect(g); g.connect(bus); src.stop(t + span + 2.4);
    // 最後に脱力の「あ〜あ…」ダウンスライド
    for (let i = 0; i < 4 + Math.round(I * 5); i++) { const f0 = 300 + Math.random() * 120; this._voice(t + span * 0.7 + Math.random() * 1.0, f0, f0 * 0.5, 1.3 + Math.random() * 0.7, 0.035 + 0.03 * I, 'sawtooth', [650, 1000], bus, Math.random() * 1.6 - 0.8); }
  }
}
