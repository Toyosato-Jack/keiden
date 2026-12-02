// 実況（Web Speech API・若い男性アナウンサー風）＋字幕
export class Commentator {
  constructor(subtitleEl) {
    this.el = subtitleEl;
    this.muted = false;
    this.voice = null;
    this.queue = [];
    this.speaking = false;
    this.lastSpeakT = 0;
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    if (this.supported) {
      const pick = () => { this.voice = pickVoice(speechSynthesis.getVoices()); };
      pick();
      speechSynthesis.addEventListener?.('voiceschanged', pick);
    }
    this.hideTimer = null;
  }
  setMuted(m) { this.muted = m; this.queue = []; this._cancel(); }
  reset() { this.queue = []; this._cancel(); this.show(''); }

  show(text) {
    if (!this.el) return;
    this.el.textContent = text;
    this.el.classList.toggle('show', !!text);
    clearTimeout(this.hideTimer);
    if (text) this.hideTimer = setTimeout(() => this.el.classList.remove('show'), 4200 + text.length * 60);
  }

  // priority: 0=通常 1=重要 2=最重要（割り込み）
  // 待ち行列は最大1件。古い・低優先のものは捨てて、実況が遅れて溜まらないようにする。
  say(text, priority = 0, excite = 0.5) {
    const now = performance.now();
    if (priority >= 2) { this.queue = []; this._cancel(); }
    else if (this.speaking) {
      this.queue = this.queue.filter((q) => q.priority > priority);   // 同格以下の待機は最新で置き換え
      if (this.queue.length >= 1 || priority < 1 && this.queue.some((q) => q.priority >= 1)) return;
    }
    this.queue.push({ text, priority, excite, t: now });
    this._pump();
  }
  _cancel() {
    this.cur = null; this.speaking = false; clearTimeout(this.gapTimer); clearTimeout(this.safety);
    if (this.supported) speechSynthesis.cancel();
  }

  _pump() {
    if (this.speaking || !this.queue.length) return;
    const item = this.queue.shift();
    const age = performance.now() - item.t;
    if (age > (item.priority < 1 ? 3500 : 8000)) return this._pump();   // 古い実況は読まない
    this.show(item.text);
    const id = (this.seq = (this.seq || 0) + 1);
    this.cur = id; this.speaking = true;
    // 読み終わり（または安全タイマー）→ 少し間を置いて次へ
    const done = () => {
      if (this.cur !== id) return;       // キャンセル済みの発話の遅延イベントは無視（重なり防止）
      this.cur = null; clearTimeout(this.safety);
      this.gapTimer = setTimeout(() => { this.speaking = false; this._pump(); }, 280);
    };
    if (this.muted || !this.supported) { this.safety = setTimeout(done, 1500 + item.text.length * 140); return; }
    const u = new SpeechSynthesisUtterance(item.text.replace(/→/g, 'から'));
    u.lang = 'ja-JP';
    if (this.voice) u.voice = this.voice;
    const male = this.voice && isMale(this.voice);
    u.pitch = male ? 1.12 + item.excite * 0.2 : 0.85;
    u.rate = 1.0 + item.excite * 0.2;     // ゆっくりめ（旧 1.25〜1.6 → 1.0〜1.2）。それでも元気な若手実況
    u.volume = 1;
    u.onend = done; u.onerror = done;
    this.safety = setTimeout(done, 2200 + item.text.length * 330);
    speechSynthesis.speak(u);
  }
}

const MALE_RE = /(otoya|ichiro|keita|daichi|naoki|hattori|takumi|kenji|shota|male|男性|danny|ryo|haruto)/i;
function isMale(v) { return MALE_RE.test(v.name) && !/female|女性/i.test(v.name); }
export function pickVoice(voices) {
  const ja = voices.filter((v) => /^ja/i.test(v.lang));
  if (!ja.length) return null;
  const male = ja.filter(isMale);
  const pref = (arr) => arr.find((v) => /natural|online|neural/i.test(v.name)) || arr[0];
  return male.length ? pref(male) : pref(ja);
}

const pick = (a) => a[Math.floor(Math.random() * a.length)];

// レース事象 → 実況文
export class RaceCaller {
  constructor(comm, entrants, track, laps) {
    this.c = comm; this.track = track; this.laps = laps;
    this.byNum = Object.fromEntries(entrants.map((e) => [e.num, e]));
    this.lastPassCall = -99; this.lastPosCall = 0; this.lastLeadCall = -99;
    this.finalCalled = false; this.tunnelCalled = new Set();
  }
  n(num) { const e = this.byNum[num]; return `${num}番${e.def.name}`; }
  short(num) { return `${num}番`; }

  intro(raceTitle, course) {
    this.c.say(pick([
      `さあ始まります${raceTitle}！舞台は${course.name}コース、${this.laps}周の勝負です！`,
      `お待たせしました！${course.name}コースで行われます${raceTitle}、まもなく発車です！`,
    ]), 1, 0.6);
  }
  handle(ev, sim) {
    const t = sim.t;
    switch (ev.type) {
      case 'start':
        this.c.say(pick(['発車しました！各車一斉にスタート！', 'スタートしました！10編成が一斉に動き出す！', 'さあ発車！横一線のスタートです！']), 2, 0.9);
        break;
      case 'late':
        this.c.say(`おっと${this.short(ev.num)}、出遅れた！`, 1, 0.8);
        break;
      case 'lead':
        if (t - this.lastLeadCall < 5) break;
        this.lastLeadCall = t;
        this.c.say(pick([`${this.n(ev.num)}が先頭に立った！`, `先頭が入れ替わった！${this.n(ev.num)}が前に出る！`, `ハナを奪ったのは${this.n(ev.num)}！`]), 1, 0.85);
        break;
      case 'pass':
        if (t - this.lastPassCall < 6 || ev.rank > 4) break;
        this.lastPassCall = t;
        if (ev.station) this.c.say(`${ev.station}駅で${this.short(ev.num)}が${this.short(ev.over)}を追い抜いた！${ev.rank}番手に浮上！`, 0, 0.8);
        else if (ev.tunnel) this.c.say(`トンネルの中で${this.short(ev.num)}が${this.short(ev.over)}をかわした！`, 0, 0.75);
        else this.c.say(pick([`${this.short(ev.num)}、${this.short(ev.over)}を抜いて${ev.rank}番手！`, `隣の線路から${this.short(ev.num)}が並びかけて抜き去った！`]), 0, 0.75);
        break;
      case 'yield':
        this.c.say(ev.by ? `${ev.station}駅、${this.short(ev.num)}が待避線へ！後ろから${this.short(ev.by)}が迫る！` : `${this.short(ev.num)}、${ev.station}駅で待避します！`, 0, 0.7);
        break;
      case 'xover':
        if (Math.random() < 0.5) this.c.say(`${this.short(ev.num)}、渡り線で隣の線路へ！勝負に出た！`, 0, 0.7);
        break;
      case 'siding':
        this.c.say(`${this.short(ev.num)}、${ev.station}駅の待避線を使って追い抜きを狙う！`, 0, 0.7);
        break;
      case 'stopArrive':
        if (ev.rush) this.c.say(`あーっと${this.short(ev.num)}、${ev.station}駅で駆け込み乗車！ドアが閉まらない！`, 1, 0.85);
        else if (sim.order.findIndex((x) => x.num === ev.num) < 3) this.c.say(`${this.short(ev.num)}、${ev.station}駅に停車！ここで客扱いです！`, 0, 0.6);
        break;
      case 'mainStop':
        this.c.say(`${this.short(ev.num)}は待避線に入れず本線で停車！後続は足止めだ！`, 1, 0.8);
        break;
      case 'wait':
        this.c.say(`${this.short(ev.num)}、${ev.station || ''}駅で信号待ち！これは痛い！`, 0, 0.7);
        break;
      case 'trouble':
        this.c.say(pick([`おっと${this.short(ev.num)}、失速！モーターの不調か！`, `${this.short(ev.num)}にトラブル発生！速度が落ちている！`]), 1, 0.9);
        break;
      case 'lap':
        this.c.say(`先頭は${this.n(sim.order[0].num)}！残り${ev.remain}周！`, 1, 0.8);
        break;
      case 'final': {
        const o = sim.order;
        this.c.say(`さあ最終直線！先頭は${this.short(o[0].num)}、二番手${this.short(o[1].num)}、三番手${this.short(o[2].num)}！`, 2, 1);
        break;
      }
      case 'finish':
        if (ev.pos === 1) this.c.say(pick([`${this.n(ev.num)}、今ゴールイン！`, `ゴール！勝ったのは${this.n(ev.num)}！`]), 2, 1);
        else if (ev.pos === 2) this.c.say(`二着は${this.short(ev.num)}！`, 1, 0.9);
        else if (ev.pos === 3) this.c.say(`三着${this.short(ev.num)}！`, 1, 0.85);
        break;
    }
  }
  tick(sim) {
    // 定期的な隊列紹介
    if (sim.t - this.lastPosCall > 14 && sim.t > 8 && !this.c.speaking && !sim.finalAnnounced) {
      this.lastPosCall = sim.t;
      const o = sim.order;
      const lead = o[0];
      const gap = (o[0].s - o[1].s) / 20;
      const gapTxt = gap < 0.5 ? 'その差わずか' : gap < 3 ? `${Math.round(gap)}両差` : `${Math.round(gap)}両のリード`;
      const tun = this.track.inTunnel(lead.s);
      const base = pick([
        `先頭は${this.n(lead.num)}、${gapTxt}で二番手${this.short(o[1].num)}、続いて${this.short(o[2].num)}、${this.short(o[3].num)}！`,
        `現在トップは${this.short(lead.num)}、時速${Math.round(lead.v * 3.6)}キロ！二番手${this.short(o[1].num)}が追う！`,
        `${this.short(lead.num)}が引っ張る展開！${this.short(o[1].num)}、${this.short(o[2].num)}がその後ろ！`,
      ]);
      this.c.say(tun ? `トンネルの中、${base}` : base, 0, 0.6);
    }
  }
}
