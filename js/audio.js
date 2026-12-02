// 効果音（WebAudio合成）：発車メロディ・走行音・ファンファーレ
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; this.run = null; }
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.5; this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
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
  startRun() {
    if (!this.ensure() || this.run) return;
    const c = this.ctx;
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = last * 4; }
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300;
    const g = c.createGain(); g.gain.value = 0;
    const hum = c.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 80;
    const hg = c.createGain(); hg.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.master);
    hum.connect(hg); hg.connect(this.master);
    src.start(); hum.start();
    this.run = { src, f, g, hum, hg, clack: 0 };
  }
  updateRun(speed, near, dt) {
    if (!this.run) return;
    const r = this.run, k = Math.min(1, speed / 50) * near;
    r.g.gain.value = 0.25 * k; r.f.frequency.value = 200 + speed * 12;
    r.hum.frequency.value = 60 + speed * 9; r.hg.gain.value = 0.02 * k;
    // ジョイント音
    r.clack += dt * speed / 25;
    if (r.clack > 1 && near > 0.2) { r.clack = 0; const t = this.ctx.currentTime; this.tone(140, t, 0.05, 'square', 0.05 * k); this.tone(120, t + 0.11, 0.05, 'square', 0.05 * k); }
  }
  stopRun() { if (!this.run) return; try { this.run.src.stop(); this.run.hum.stop(); } catch (e) { /* noop */ } this.run = null; }
}
