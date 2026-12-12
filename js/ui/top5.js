// TOP5 購入画面・進行表示
import { yen } from '../storage.js?v=20261212-card';
import { wakuBadge } from './paddock.js?v=20261212-card';
import {
  TOP5_TAKEOUT, TOP5_UNIT, isSalesRace, legOf, favoriteNum, expandLegs, fillPartial,
  randomKeys, addPool, deserializeEntrants, payoutPer100, payoutRange, ticketAlive, keyLegHits, formatKey, userPayout,
} from '../top5.js?v=20261212-card';
import { wakuOf, ROSTER, COURSES } from '../data.js?v=20261212-card';
import { Track } from '../track.js?v=20261212-card';
import { RNG } from '../rng.js?v=20261212-card';

const $ = (id) => document.getElementById(id);

const MODE_DESC = {
  full: '完全セレクト：5レースすべてで、1着に来ると思う電車を1頭以上マークします。点数は各レースの頭数の積（例：2×1×3×1×1＝6点）。1点あたりの金額×点数が購入金額です。',
  partial: '一部セレクト：自分で予想するレースだけマークします。マークしなかったレースは、下で選んだ方法で自動的に1頭入ります（1番人気、または人気に応じたランダム）。自動設定のレースが1つ以上、自分で選んだレースが1つ以上必要です。点数は積になります。',
  random: 'ランダム：指定した点数だけ、人気に応じて5レース分の1着を自動で組み合わせます。出た組合せを確認してから購入できます（再抽選も可）。',
};

export class Top5Ui {
  constructor(game) {
    this.g = game;
    this.mode = 'full';
    this._partialSig = null; this._partialLegs = null;
    this.cols = Array.from({ length: 5 }, () => new Set());
    this.fill = 'fav';
    this.randN = 5;
    this.randKeys = [];
    this.opened = false;
    $('btnTop5').addEventListener('click', () => this.open());
    $('btnTop5Close').addEventListener('click', () => this.close());
    $('top5Modes').addEventListener('click', (e) => {
      const m = e.target.dataset.mode; if (!m) return;
      this.mode = m; this.randKeys = [];
      this.render();
    });
    $('btnTop5Buy').addEventListener('click', () => this.buy());
    $('top5Amount').addEventListener('input', () => this.preview());
    document.querySelectorAll('#scrTop5 .amount-btns button').forEach((b) => b.addEventListener('click', () => {
      const add = +b.dataset.add; const el = $('top5Amount');
      el.value = add === 0 ? 100 : Math.max(100, (+el.value || 0) + add);
      this.preview();
    }));
    this._tlock = 0;
    const onTop5Mark = (e) => {
      const b = e.target.closest('.mk'); if (!b) return;
      if (e.type === 'pointerdown') this._tlock = Date.now() + 450;
      else if (Date.now() < this._tlock) { e.preventDefault(); return; }
      const c = +b.dataset.c, v = +b.dataset.v;
      if (this.cols[c].has(v)) this.cols[c].delete(v); else this.cols[c].add(v);
      b.classList.toggle('on', this.cols[c].has(v));
      this.preview();
    };
    $('top5Races').addEventListener('pointerdown', onTop5Mark);
    $('top5Races').addEventListener('click', onTop5Mark);
    $('top5Races').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-card]');
      if (!btn) return;
      this.openCard(+btn.dataset.card);
    });
    $('top5Extra').addEventListener('click', (e) => {
      const t = e.target;
      if (t.dataset.fill) { this.fill = t.dataset.fill; this.renderExtra(); this.preview(); }
      if (t.id === 'btnTop5Redraw') { this.rollRandom(); this.preview(); this.renderExtra(); }
    });
    $('top5Extra').addEventListener('input', (e) => {
      if (e.target.id === 'top5RandN') {
        this.randN = Math.max(1, Math.min(100, Math.floor(+e.target.value || 1)));
        this.randKeys = [];
        this.preview();
      }
    });
  }

  openCard(i) {
    const s = this.state();
    const r = s?.races?.[i];
    if (!r) return;
    let entrants;
    try { entrants = deserializeEntrants(r.entrants); } catch (err) { console.warn(err); return; }
    const course = COURSES.find((c) => c.id === r.courseId);
    const track = course ? (this.g.tracks[course.id] || (this.g.tracks[course.id] = new Track(course))) : null;
    const prob = {};
    entrants.forEach((e, j) => { prob[e.num] = r.winProb?.[j] || 0; });
    this.g.paddock.openCard({
      entrants,
      stations: track ? track.zones : [],
      prob,
      meta: `第${r.raceNo}R ${r.raceName}　${r.courseName} ${Number(r.distance).toLocaleString()}m（${r.laps}周）・天候 <b>${r.weatherName}</b>`,
    });
  }

  state() { return this.g.save.top5; }
  salesOpen() {
    const s = this.state();
    return !!(s && !s.salesClosed && !s.settled && isSalesRace(this.g.raceNo));
  }

  refresh() {
    const s = this.state();
    const btn = $('btnTop5');
    if (!s || s.settled) { btn.classList.add('hidden'); this.renderTrack(); return; }
    btn.classList.remove('hidden');
    if (this.salesOpen()) btn.textContent = '🎯 TOP5を買う';
    else btn.textContent = '🎯 TOP5の進行';
    this.renderTrack();
  }

  open() {
    const s = this.state();
    if (!s || s.settled) return;
    this.opened = true;
    this.cols = Array.from({ length: 5 }, () => new Set());
    this.randKeys = []; this._partialSig = null; this._partialLegs = null;
    $('scrTop5').classList.remove('hidden');
    this.render();
  }
  close() { this.opened = false; $('scrTop5').classList.add('hidden'); }

  render() {
    const s = this.state(); if (!s) return;
    const canBuy = this.salesOpen();
    const start = s.periodStart;
    $('top5Lead').innerHTML = canBuy
      ? `第${start}R〜第${start + 4}R の各レース1着を予想します。パリミュチュエル方式（控除率 ${Math.round(TOP5_TAKEOUT * 100)}%）。5レースすべて的中した組合せに払戻。投票がなければ次の開催へ<b>キャリーオーバー</b>されます。発車（第${start}R）までに購入してください。`
      : `第${start}R〜第${start + 4}R のTOP5は発売終了しています。所持している電券の途中経過を確認できます。`;
    const fund = (s.total * (1 - TOP5_TAKEOUT) + (s.carryIn || 0));
    $('top5Poolinfo').innerHTML = `<span>投票総額 <b>${yen(s.total)}</b></span><span>払戻原資（推定） <b>${yen(fund)}</b></span><span>キャリー <b>${yen(s.carryIn || 0)}</b></span><span>AI購入者 約${s.bettors.toLocaleString('ja-JP')}人</span>`;
    document.querySelectorAll('#top5Modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === this.mode));
    $('top5ModeDesc').textContent = MODE_DESC[this.mode];
    $('top5Modes').classList.toggle('hidden', !canBuy);
    $('top5ModeDesc').classList.toggle('hidden', !canBuy);
    this.renderExtra();
    this.renderRaces(canBuy);
    document.querySelector('.top5-amount').classList.toggle('hidden', !canBuy);
    $('btnTop5Buy').classList.toggle('hidden', !canBuy);
    this.renderTrack();
    this.renderSlip();
    this.preview();
  }

  renderExtra() {
    const canBuy = this.salesOpen();
    if (!canBuy || this.mode === 'full') { $('top5Extra').innerHTML = ''; return; }
    if (this.mode === 'partial') {
      $('top5Extra').innerHTML = `<div class="top5-fill">未選択レースの自動セット：
        <button type="button" data-fill="fav" class="${this.fill === 'fav' ? 'on' : ''}">1番人気を1頭</button>
        <button type="button" data-fill="rand" class="${this.fill === 'rand' ? 'on' : ''}">人気に応じてランダム1頭</button>
        <span class="meta">${this.fill === 'fav' ? '各未選択レースに、基準タイムから見た1番人気を入れます。点数が膨らみにくく、無難な埋め方です。' : '各未選択レースに、人気（基準タイム）に応じた確率で1頭をランダムに入れます。穴を拾うこともあります。'}</span>
      </div>`;
    } else {
      $('top5Extra').innerHTML = `<div class="top5-fill">購入点数
        <input id="top5RandN" type="number" min="1" max="100" value="${this.randN}">
        点（1〜100）　<button type="button" id="btnTop5Redraw" class="btn">再抽選</button>
      </div>
      <div id="top5RandList" class="top5-randlist">${this.randKeys.length ? this.randKeys.map((k) => `<code>${formatKey(k, '–')}</code>`).join(' ') : '購入ボタンを押す前に、上の点数を決めて「再抽選」するか、下のプレビューで確認してください。'}</div>`;
    }
  }

  renderRaces(canBuy) {
    const s = this.state();
    const winners = s.winners || [];
    let h = '';
    s.races.forEach((r, i) => {
      const done = winners[i] != null;
      const fav = favoriteNum(r);
      h += `<article class="top5-race ${done ? 'done' : ''}" data-leg="${i}">
        <header><b>第${r.raceNo}R</b> ${r.raceName}<span class="meta">${r.courseName} ${r.distance.toLocaleString()}m・${r.weatherName}（${r.weatherCond}）${r.laps}周</span>
        ${done ? `<span class="hit-pill">確定 1着 ${winners[i]}番</span>` : `<span class="meta">1番人気目安 ${fav}番</span>`}
        <button type="button" class="btn top5-cardbtn" data-card="${i}">📋 出走表</button></header>
        <div class="top5-ents">`;
      const order = r.entrants.map((e, j) => ({ e, p: r.winProb[j] })).sort((a, b) => b.p - a.p);
      const rank = {}; order.forEach((x, n) => { rank[x.e.num] = n + 1; });
      for (const e of r.entrants) {
        const on = this.cols[i].has(e.num) ? ' on' : '';
        const mark = canBuy && !done
          ? `<button class="mk${on}" data-c="${i}" data-v="${e.num}" type="button">${e.num}</button>`
          : `<span class="mk-static${winners[i] === e.num ? ' win' : ''}">${e.num}</span>`;
        h += `<div class="top5-ent${winners[i] === e.num ? ' win' : ''}">${mark}${wakuBadge(e.num, wakuOf)}<span class="nm">${entName(e)}</span><span class="rk">${rank[e.num]}人気</span></div>`;
      }
      h += '</div></article>';
    });
    $('top5Races').innerHTML = h;
  }

  amount() { return Math.max(TOP5_UNIT, Math.floor((+$('top5Amount').value || TOP5_UNIT) / 100) * 100); }

  rollRandom() {
    const s = this.state();
    this.randN = Math.max(1, Math.min(100, this.randN));
    this.randKeys = randomKeys(s.races, this.randN, new RNG());
  }

  currentKeys() {
    const s = this.state();
    if (this.mode === 'random') {
      if (!this.randKeys.length) this.rollRandom();
      return { keys: this.randKeys, legs: null, ok: this.randKeys.length > 0, msg: '' };
    }
    const raw = this.cols.map((c) => [...c].sort((a, b) => a - b));
    const filled = raw.filter((x) => x.length).length;
    if (this.mode === 'full') {
      if (filled < 5) return { keys: [], legs: raw, ok: false, msg: '5レースすべてで1頭以上マークしてください' };
      const keys = expandLegs(raw);
      return { keys, legs: raw, ok: keys.length > 0, msg: '' };
    }
    // partial
    if (filled === 0) return { keys: [], legs: raw, ok: false, msg: '少なくとも1レースは自分でマークしてください' };
    if (filled === 5) return { keys: expandLegs(raw), legs: raw, ok: true, msg: '全レースを自分で選んだので、完全セレクトと同じ組合せになります' };
    const sig = JSON.stringify(raw) + '|' + this.fill;
    if (this._partialSig !== sig || !this._partialLegs) {
      this._partialSig = sig;
      this._partialLegs = fillPartial(raw, s.races, this.fill, new RNG());
    }
    const legs = this._partialLegs;
    return { keys: expandLegs(legs), legs, ok: true, msg: `未選択の${5 - filled}レースは「${this.fill === 'fav' ? '1番人気' : 'ランダム'}」で埋めました` };
  }

  preview() {
    const s = this.state();
    if (!this.salesOpen()) { $('top5Preview').innerHTML = ''; $('btnTop5Buy').disabled = true; return; }
    const amt = this.amount();
    const { keys, ok, msg } = this.currentKeys();
    if (!ok) { $('top5Preview').innerHTML = msg || '選択してください'; $('btnTop5Buy').disabled = true; return; }
    const total = keys.length * amt;
    const extra = amt; // この購入を足した場合の目安
    const [mn, mx] = payoutRange(s, keys, extra);
    let html = `<b>${keys.length}</b>点 × ${yen(amt)} ＝ 合計 <b>${yen(total)}</b>`;
    if (msg) html += `<br>${msg}`;
    html += `<br>推定払戻（1点・購入反映後の目安）：${mn === mx ? yen(mn) : `${yen(mn)} 〜 ${yen(mx)}`}　／ 投票総額 ${yen(s.total)} ＋ キャリー ${yen(s.carryIn || 0)}`;
    if (keys.length <= 8) html += '<br>' + keys.map((k) => `${formatKey(k, '–')}（目安 ${yen(payoutPer100(s, k, extra))}）`).join('　');
    else html += `<br>例）${keys.slice(0, 3).map((k) => formatKey(k, '–')).join('、')} ほか`;
    if (total > this.g.save.balance) html += '<br><span style="color:#ff7b7b">所持金が足りません</span>';
    $('top5Preview').innerHTML = html;
    $('btnTop5Buy').disabled = total > this.g.save.balance || keys.length === 0;
    if (this.mode === 'random') {
      const el = $('top5RandList');
      if (el) el.innerHTML = keys.map((k) => `<code>${formatKey(k, '–')}</code>`).join(' ');
    }
  }

  buy() {
    const s = this.state();
    if (!this.salesOpen()) return;
    const amt = this.amount();
    const { keys, ok } = this.currentKeys();
    if (!ok || !keys.length) return;
    const total = keys.length * amt;
    if (total > this.g.save.balance) return;
    const id = 't5-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    s.tickets.push({ id, method: this.mode, fill: this.mode === 'partial' ? this.fill : undefined, keys, amount: amt, total, boughtAt: this.g.raceNo });
    for (const k of keys) addPool(s, k, amt);
    this.g.addBalance(-total);
    this.g.save.stats.bet += total;
    this.g.sfx.coin();
    this.g.toast(`TOP5 ${keys.length}点 ${yen(total)} を購入しました`);
    this.cols = Array.from({ length: 5 }, () => new Set());
    this.randKeys = []; this._partialSig = null; this._partialLegs = null;
    this.g.persist();
    this.render();
    this.refresh();
  }

  cancel(id) {
    const s = this.state();
    if (!this.salesOpen()) return;
    const i = s.tickets.findIndex((t) => t.id === id);
    if (i < 0) return;
    const t = s.tickets.splice(i, 1)[0];
    for (const k of t.keys) { s.pool[k] = (s.pool[k] || 0) - t.amount; if (s.pool[k] <= 0) delete s.pool[k]; }
    s.total -= t.total;
    this.g.addBalance(t.total);
    this.g.save.stats.bet = Math.max(0, this.g.save.stats.bet - t.total);
    this.g.persist();
    this.render(); this.refresh();
  }

  renderSlip() {
    const s = this.state();
    const T = s.tickets || [];
    const canCancel = this.salesOpen();
    if (!T.length) {
      $('top5Slip').innerHTML = '<div class="meta">まだTOP5を購入していません</div>';
      $('top5SlipTotal').textContent = '';
      return;
    }
    const winners = s.winners || [];
    $('top5Slip').innerHTML = T.map((t) => {
      const alive = ticketAlive(t, winners);
      const n = t.keys.length;
      const sample = n === 1 ? formatKey(t.keys[0], '–') : `${formatKey(t.keys[0], '–')} ほか${n}点`;
      const legs = n === 1 ? keyLegHits(t.keys[0], winners).map((h, i) => h == null ? `${i + 1}走目` : (h ? `◎${i + 1}` : `×${i + 1}`)).join(' ') : (alive ? '生存' : '消滅');
      return `<div class="slip-item ${alive ? '' : 'dead'}"><span class="t">TOP5</span><span class="k">${{ full: '完全', partial: '一部', random: 'ランダム' }[t.method] || ''} ${sample}</span><span class="o">${legs}</span><span>${yen(t.total)}</span>${canCancel ? `<button data-cancel="${t.id}" title="取消">✕</button>` : ''}</div>`;
    }).join('');
    $('top5SlipTotal').textContent = `合計 ${yen(T.reduce((a, t) => a + t.total, 0))}`;
    $('top5Slip').querySelectorAll('button[data-cancel]').forEach((b) => b.addEventListener('click', () => this.cancel(b.dataset.cancel)));
  }

  renderTrack() {
    const el = $('top5Track');
    if (!el) return;
    const s = this.state();
    // パドックの電券パネルには出さず、TOP5ダイアログ内に進行を出す
    if (!s || s.settled) { el.classList.add('hidden'); el.innerHTML = ''; return; }
    el.classList.remove('hidden');
    const raceNo = this.g.raceNo;
    const winners = s.winners || [];
    const ticks = s.races.map((r, i) => {
      if (winners[i] != null) return `<span class="tick done">第${r.raceNo}R 1着${winners[i]}</span>`;
      if (r.raceNo === raceNo) return `<span class="tick now">第${r.raceNo}R 今回</span>`;
      return `<span class="tick">第${r.raceNo}R</span>`;
    }).join('');
    const aliveN = s.tickets.reduce((a, t) => a + t.keys.filter((k) => ticketAlive({ keys: [k] }, winners)).length, 0);
    const allN = s.tickets.reduce((a, t) => a + t.keys.length, 0);
    el.innerHTML = `<div class="top5-track-inner"><b>TOP5</b> 第${s.periodStart}〜${s.periodStart + 4}R　${ticks}
      <span class="meta">${allN ? `あなたの点数 ${aliveN}/${allN} 生存` : '未購入'}　原資 ${yen(s.total * (1 - TOP5_TAKEOUT) + (s.carryIn || 0))}</span></div>`;
  }

  // 結果画面用HTML
  resultHtml(payout, result) {
    const s = this.state(); if (!s) return '';
    const winners = s.winners || [];
    const done = s.settled && result;
    let h = `<h3>TOP5（第${s.periodStart}R〜第${s.periodStart + 4}R）</h3>`;
    h += `<div class="top5-legs">${s.races.map((r, i) => {
      const w = winners[i];
      const name = w == null ? '' : (r.entrants.find((e) => e.num === w) || {}).defId;
      const def = w == null ? null : this._name(r, w);
      return `<span class="tick ${w == null ? (r.raceNo === this.g.raceNo ? 'now' : '') : 'done'}">第${r.raceNo}R ${w == null ? '—' : `1着 ${w}番${def ? def : ''}`}</span>`;
    }).join('')}</div>`;
    if (s.tickets.length) {
      h += s.tickets.map((t) => {
        return `<div class="tk ${done && result.hit && t.keys.includes(result.winningKey) ? 'hit' : ''}">` +
          t.keys.slice(0, 12).map((k) => {
            const hits = keyLegHits(k, winners);
            const marks = k.split('-').map((n, i) => {
              const flag = hits[i];
              const cls = flag == null ? '' : flag ? 'ok' : 'ng';
              return `<span class="leg ${cls}">${n}</span>`;
            }).join('<span class="dash">–</span>');
            return `<span class="combo">${marks}</span>`;
          }).join(' ') + (t.keys.length > 12 ? '…' : '') +
          `<span>${yen(t.total)}</span></div>`;
      }).join('');
    } else h += '<div class="tk">今回の開催は未購入</div>';
    if (done) {
      const nHit = result.hitTickets != null ? result.hitTickets : Math.round((result.stake || 0) / 100);
      const poolHit = !!result.hit && nHit > 0;
      const playerHit = payout > 0;
      const totalPay = nHit * (result.payoutPer100 || 0);
      if (playerHit) {
        h += `<div class="hitbanner">🎯 TOP5 的中！ ${yen(payout)}</div>`;
        h += `<div class="meta">当選 ${formatKey(result.winningKey, '–')}　100円あたり ${yen(result.payoutPer100)}　的中票数 ${nHit.toLocaleString('ja-JP')}票 / 払戻 ${yen(totalPay)}</div>`;
      } else if (poolHit) {
        h += `<div class="tk">TOP5は不的中でした。</div>`;
        h += `<div class="meta">的中票数 ${nHit.toLocaleString('ja-JP')}票 / 払戻 ${yen(totalPay)}（100円あたり ${yen(result.payoutPer100)}）　当選 ${formatKey(result.winningKey, '–')}</div>`;
      } else {
        h += `<div class="tk">TOP5は的中なし → キャリーオーバー ${yen(result.carryOut)}</div>`;
        h += `<div class="meta">当選番号 ${formatKey(result.winningKey, '–')}　的中票は0。払戻原資は次の開催へ持ち越されます。</div>`;
      }
    } else {
      const aliveN = s.tickets.reduce((a, t) => a + t.keys.filter((k) => ticketAlive({ keys: [k] }, winners)).length, 0);
      const allN = s.tickets.reduce((a, t) => a + t.keys.length, 0);
      if (allN) h += `<div class="meta">進行 ${winners.filter((x) => x != null).length}/5 走　生存 ${aliveN}/${allN} 点</div>`;
    }
    return h;
  }
  _name(r, num) {
    const e = r.entrants.find((x) => x.num === num);
    return entName(e);
  }
}

// 名前解決用に deserialize 済みの def が無い場合がある（結果画面では save 上の素データ）。呼び出し側で hydrate してもよい。
export { userPayout };

function entName(e) {
  if (!e) return '';
  if (e.def && e.def.name) return e.def.name;
  const d = ROSTER.find((x) => x.id === e.defId);
  return d ? d.name : (e.defId || '');
}
