// パドック画面：出走表・マークシート・購入済み電券・オッズ板
import { WAKU } from '../data.js?v=20261212-card';
import { BET, BET_TYPES, expandSelection, keyLabel } from '../betting.js?v=20261212-card';
import { yen } from '../storage.js?v=20261212-card';

const $ = (id) => document.getElementById(id);
export const wakuBadge = (num, wakuOf, cls = 'num') => { const w = WAKU[wakuOf(num)]; return `<span class="${cls}" style="background:${w.color};color:${w.text}">${num}</span>`; };
const COND = { 2: '↑', 1: '↗', 0: '→', '-1': '↘', '-2': '↓' };
const AFF = { 1: '◎', 0: '○', '-1': '△' };

export class Paddock {
  constructor(game) {
    this.g = game;
    this.type = 'tan';
    this.cols = [new Set(), new Set(), new Set()];
    this.oddsTab = 'ren';
    $('amount').addEventListener('input', () => this.preview());
    document.querySelectorAll('.amount-btns button').forEach((b) => b.addEventListener('click', () => {
      const add = +b.dataset.add; const el = $('amount');
      el.value = add === 0 ? 100 : Math.max(100, (+el.value || 0) + add);
      this.preview();
    }));
    this._bindTap($('btnBuy'), () => this.buy());
    $('betTypes').innerHTML = BET_TYPES.map((b) => `<button type="button" data-t="${b.id}">${b.name}</button>`).join('');
    this._bindTap($('betTypes'), (e) => {
      const t = e.target.closest('button')?.dataset.t;
      if (t) this.setType(t);
    });
    $('oddsTabs').innerHTML = BET_TYPES.filter((b) => b.id !== 'tan' && b.id !== 'fuku').map((b) => `<button type="button" data-t="${b.id}">${b.name}</button>`).join('');
    $('oddsTabs').addEventListener('click', (e) => { const t = e.target.closest('button')?.dataset.t; if (t) { this.oddsTab = t; this.renderOdds(); } });
    this._bindTap($('markSheet'), (e) => this.onMark(e));
    this._bindTap($('raceCard'), (e) => this.onCard(e));
    this._bindTap($('raceCards'), (e) => this.onCard(e));
    $('btnShowCard').addEventListener('click', () => this.openCard());
    $('btnCardBack').addEventListener('click', () => this.closeCard());
    $('btnCardBack2').addEventListener('click', () => this.closeCard());
    this.cardCtx = null;
    $('markSheet').addEventListener('dblclick', (e) => e.preventDefault());
  }

  /* click はマウス・タッチ（tap）・キーボードをカバーする。
     pointerdown と併用すると一部環境で二重トグルして未選択に戻るため使わない。 */
  _bindTap(el, handler) {
    el.addEventListener('click', (e) => {
      if (el.disabled) return;
      handler(e);
    });
  }

  colCount() {
    const b = BET[this.type];
    return b.k === 1 || !b.ordered ? 1 : b.k;
  }

  onMark(e) {
    const b = e.target.closest('.mk'); if (!b) return;
    const c = +b.dataset.c, v = +b.dataset.v;
    if (this.cols[c].has(v)) this.cols[c].delete(v); else this.cols[c].add(v);
    b.classList.toggle('on', this.cols[c].has(v));
    this.syncCardSel();
    this.preview();
  }

  onCard(e) {
    const tr = e.target.closest('[data-num]');
    if (!tr || this.cardCtx) return; // TOP5の出走表は閲覧のみ
    const typ = BET[this.type];
    const v = typ.unit === 'waku' ? +tr.dataset.waku : +tr.dataset.num;
    const n = this.colCount();
    const already = this.cols.slice(0, n).some((c) => c.has(v));
    if (already) {
      for (let c = 0; c < n; c++) this.cols[c].delete(v);
    } else {
      this.cols[0].add(v);
    }
    this.renderSheet();
    this.syncCardSel();
    this.preview();
  }

  syncCardSel() {
    const typ = BET[this.type];
    const n = this.colCount();
    const card = $('raceCard');
    if (!card) return;
    const mark = (root) => {
      if (!root) return;
      root.querySelectorAll('[data-num]').forEach((tr) => {
        const v = typ.unit === 'waku' ? +tr.dataset.waku : +tr.dataset.num;
        tr.classList.toggle('on', this.cols.slice(0, n).some((c) => c.has(v)));
      });
    };
    mark(card);
    mark($('raceCards'));
  }

  openCard(ctx = null) {
    this.cardCtx = ctx;
    this.renderCard();
    this.syncCardSel();
    $('scrCard').classList.remove('hidden');
    $('cardHint').textContent = ctx ? '閲覧のみ（マークはTOP5画面で）' : '行（カード）をタップして選択';
  }
  closeCard() {
    $('scrCard').classList.add('hidden');
    this.cardCtx = null;
    this.syncCardSel();
  }

  open() {
    this.closeCard();
    this.cols = [new Set(), new Set(), new Set()];
    this.renderCard();
    this.setType(this.type);
    this.renderSlip();
    this.renderOdds();
    const P = this.g.pools;
    $('bettorCount').textContent = P.bettors.toLocaleString('ja-JP');
    $('poolTotal').textContent = yen(P.grandTotal());
    this.syncCardSel();
  }

  renderCard() {
    const g = this.g, wakuOf = g.wakuOf;
    const ctx = this.cardCtx;
    const entrants = ctx ? ctx.entrants : g.entrants;
    const stations = ctx ? ctx.stations : g.track.zones;
    let marks = {};
    let tanRank = {};
    let oddsOf = () => null;
    let fukuOf = () => '';
    if (ctx) {
      const order = entrants.slice().sort((a, b) => (ctx.prob[b.num] || 0) - (ctx.prob[a.num] || 0));
      ['◎', '○', '▲', '△', '△'].forEach((m, i) => { if (order[i]) marks[order[i].num] = m; });
      order.forEach((e, i) => { tanRank[e.num] = i + 1; });
    } else {
      const mc = g.mc, P = g.pools;
      const rankByMc = entrants.slice().sort((a, b) => mc.win[b.num - 1] - mc.win[a.num - 1]).map((e) => e.num);
      ['◎', '○', '▲', '△', '△'].forEach((m, i) => (marks[rankByMc[i]] = m));
      tanRank = P.popularityRank('tan');
      oddsOf = (num) => P.odds('tan', String(num));
      fukuOf = (num) => P.oddsText('fuku', String(num));
    }
    const st = (v, lo, hi) => `<span class="stat"><i style="width:${Math.max(6, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%"></i></span>`;
    const oddsHead = ctx ? '' : '<th>単勝</th><th>複勝</th>';
    let h = `<tr><th>枠</th><th>番</th><th>AI</th><th style="text-align:left">電車名 / 形式</th><th>最高速</th><th>加速</th><th>曲線</th><th>持久</th><th>調子</th><th>適性</th><th>停車駅</th><th>前走</th>${oddsHead}<th>人気</th></tr>`;
    let cards = '';
    for (const e of entrants) {
      const d = e.def, w = WAKU[e.waku];
      const odds = oddsOf(e.num);
      const rank = tanRank[e.num];
      const hist = (e.history || []).slice(-3).reverse().join('-') || '初';
      const stops = (e.stops || []).map((z) => stations[z]?.name || '').filter(Boolean).join('<br>');
      const condCol = e.cond > 0 ? '#5dff9b' : e.cond < 0 ? '#ff7b7b' : '#fff';
      const oddsCells = ctx ? '' : `<td class="odds-cell ${rank === 1 ? 'fav' : ''}">${Number(odds).toFixed(1)}</td>
        <td style="font-size:11px">${fukuOf(e.num)}</td>`;
      h += `<tr class="sel-row" data-num="${e.num}" data-waku="${e.waku}">
        <td><span class="waku" style="background:${w.color};color:${w.text}">${e.waku}</span></td>
        <td>${wakuBadge(e.num, wakuOf)}</td>
        <td class="mark">${marks[e.num] || ''}</td>
        <td class="name"><div class="nm">${d.name}</div><div class="md">${d.model}</div></td>
        <td>${st(d.top, 130, 200)}<span class="stat-v">${d.top}km/h</span></td>
        <td>${st(d.accel, 0.9, 1.7)}<span class="stat-v">${d.accel.toFixed(2)}</span></td>
        <td>${st(d.corner, 0.8, 1.3)}<span class="stat-v">${d.corner.toFixed(2)}</span></td>
        <td>${st(d.stamina, 0.4, 1.0)}<span class="stat-v">${Math.round(d.stamina * 100)}</span></td>
        <td style="font-size:17px;color:${condCol}">${COND[e.cond]}</td>
        <td style="font-size:15px">${AFF[e.aff]}</td>
        <td style="font-size:11px">${stops}</td>
        <td>${hist}</td>
        ${oddsCells}
        <td>${rank ?? ''}</td></tr>`;
      const bar = (label, v, lo, hi, text) => `<div class="rcard-stat"><b>${label}</b>${st(v, lo, hi)}<span>${text}</span></div>`;
      cards += `<article class="rcard" data-num="${e.num}" data-waku="${e.waku}">
        <div class="rcard-top"><span class="waku" style="background:${w.color};color:${w.text}">${e.waku}</span>${wakuBadge(e.num, wakuOf)}<span class="nm">${d.name}</span><span class="mark">${marks[e.num] || ''}</span></div>
        <div class="md">${d.model}</div>
        <div class="rcard-stats">
          ${bar('最高速', d.top, 130, 200, d.top + 'km/h')}
          ${bar('加速', d.accel, 0.9, 1.7, d.accel.toFixed(2))}
          ${bar('曲線', d.corner, 0.8, 1.3, d.corner.toFixed(2))}
          ${bar('持久', d.stamina, 0.4, 1.0, Math.round(d.stamina * 100))}
        </div>
        <div class="rcard-meta">
          <span><b>調子</b><span style="color:${condCol};font-size:18px">${COND[e.cond]}</span></span>
          <span><b>適性</b>${AFF[e.aff]}</span>
          <span><b>停車駅</b>${stops.replace(/<br>/g, '・') || '-'}</span>
          <span><b>前走</b>${hist}</span>
          ${ctx ? '' : `<span><b>単勝</b>${Number(odds).toFixed(1)}</span><span><b>複勝</b>${fukuOf(e.num)}</span>`}
          <span><b>人気</b>${rank ?? ''}</span>
        </div>
      </article>`;
    }
    $('raceCard').innerHTML = h;
    $('raceCards').innerHTML = cards;
    const tt = Math.min(...entrants.map((e) => e.tt || 0));
    const meta = ctx
      ? ctx.meta
      : `${g.course.name}コース ${g.distance.toLocaleString()}m（${g.laps}周）・天候 <b>${g.weather.name}</b>・線路状態 <b>${g.weather.cond}</b>・基準タイム ${Math.floor(tt / 60)}:${(tt % 60).toFixed(1).padStart(4, '0')}`;
    $('cardMeta').innerHTML = meta;
  }

  setType(t) {
    this.type = t;
    this.cols = [new Set(), new Set(), new Set()];
    document.querySelectorAll('#betTypes button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    const b = BET[t];
    const mode = b.k === 1 ? '選んだ電車それぞれを1点ずつ購入' : b.ordered ? 'フォーメーション：各着順の候補をマーク' : 'ボックス：マークした中の全組合せを購入';
    $('betDesc').textContent = `${b.name}：${b.desc}（${mode}）`;
    this.renderSheet();
    this.syncCardSel();
    this.preview();
  }

  renderSheet() {
    const g = this.g, b = BET[this.type];
    let h = '<table>';
    if (b.unit === 'waku') {
      h += '<tr><th>枠</th><th style="text-align:left">電車</th><th>選択</th></tr>';
      for (let w = 1; w <= 8; w++) {
        const ents = g.entrants.filter((e) => e.waku === w);
        if (!ents.length) continue;
        const W = WAKU[w];
        h += `<tr><td class="c"><span class="waku" style="background:${W.color};color:${W.text}">${w}</span></td><td>${ents.map((e) => `${e.num} ${e.def.name}`).join(' / ')}</td><td class="c"><button type="button" class="mk${this.cols[0].has(w) ? ' on' : ''}" data-c="0" data-v="${w}">${w}</button></td></tr>`;
      }
    } else {
      const cols = b.k === 1 || !b.ordered ? 1 : b.k;
      const heads = cols === 1 ? ['選択'] : ['1着', '2着', '3着'].slice(0, cols);
      h += `<tr><th>番</th><th style="text-align:left">電車</th>${heads.map((x) => `<th>${x}</th>`).join('')}</tr>`;
      for (const e of g.entrants) {
        h += `<tr><td class="c">${wakuBadge(e.num, g.wakuOf)}</td><td>${e.def.name}</td>`;
        for (let c = 0; c < cols; c++) h += `<td class="c"><button type="button" class="mk${this.cols[c].has(e.num) ? ' on' : ''}" data-c="${c}" data-v="${e.num}">${e.num}</button></td>`;
        h += '</tr>';
      }
    }
    $('markSheet').innerHTML = h + '</table>';
  }

  keys() {
    const b = BET[this.type];
    const cols = b.k === 1 || !b.ordered ? [this.cols[0]] : this.cols.slice(0, b.k);
    if (cols.some((c) => c.size === 0)) return [];
    return expandSelection(this.type, cols, this.g.pools.wakuCounts);
  }
  amount() { return Math.max(100, Math.floor((+$('amount').value || 100) / 100) * 100); }

  preview() {
    const ks = this.keys(), amt = this.amount();
    const P = this.g.pools;
    if (!ks.length) { $('betPreview').innerHTML = '電車（枠）をマークしてください'; $('btnBuy').disabled = true; return; }
    const total = ks.length * amt;
    let s = `<b>${ks.length}</b>点 × ${yen(amt)} = 合計 <b>${yen(total)}</b>`;
    if (ks.length <= 6) s += '<br>' + ks.map((k) => `${keyLabel(this.type, k)}：${P.oddsText(this.type, k)}倍`).join('　');
    if (total > this.g.save.balance) s += '<br><span style="color:#ff7b7b">所持金が足りません</span>';
    $('betPreview').innerHTML = s;
    $('btnBuy').disabled = total > this.g.save.balance;
  }

  buy() {
    const ks = this.keys(), amt = this.amount();
    if (!ks.length) return;
    const total = ks.length * amt;
    if (total > this.g.save.balance) return;
    for (const k of ks) {
      const ex = this.g.tickets.find((t) => t.type === this.type && t.key === k);
      if (ex) ex.amount += amt; else this.g.tickets.push({ type: this.type, key: k, amount: amt });
    }
    this.g.addBalance(-total);
    this.g.sfx.coin();
    this.g.toast(`${BET[this.type].name} ${ks.length}点 ${yen(total)} を購入しました`);
    this.cols = [new Set(), new Set(), new Set()];
    this.renderSheet(); this.syncCardSel(); this.preview(); this.renderSlip();
  }

  renderSlip() {
    const T = this.g.tickets, P = this.g.pools;
    const order = BET_TYPES.map((b) => b.id);
    T.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
    $('slipList').innerHTML = T.length ? T.map((t, i) => `<div class="slip-item"><span class="t">${BET[t.type].name}</span><span class="k">${keyLabel(t.type, t.key)}</span><span class="o">${P.oddsText(t.type, t.key)}倍</span><span>${yen(t.amount)}</span><button data-i="${i}" title="取消">✕</button></div>`).join('') : '<div class="meta">まだ購入していません（購入せずに発車＝ケンも可能）</div>';
    const sum = T.reduce((a, t) => a + t.amount, 0);
    $('slipTotal').textContent = sum ? `合計 ${yen(sum)}` : '';
    $('slipList').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const t = T.splice(+b.dataset.i, 1)[0];
      this.g.addBalance(t.amount);
      this.renderSlip(); this.preview();
    }));
  }

  renderOdds() {
    const g = this.g, P = g.pools, t = this.oddsTab, b = BET[t];
    document.querySelectorAll('#oddsTabs button').forEach((x) => x.classList.toggle('on', x.dataset.t === t));
    const nums = g.entrants.map((e) => e.num);
    let h = '';
    if (t === 'ren' || t === 'wide' || t === 'tanren' || t === 'waku') {
      const axis = t === 'waku' ? Object.keys(P.wakuCounts).map(Number) : nums;
      const lbl = (v) => (t === 'waku' ? `<span class="waku" style="background:${WAKU[v].color};color:${WAKU[v].text};width:20px;height:20px;font-size:11px">${v}</span>` : wakuBadge(v, g.wakuOf));
      h = `<table><tr><th>${t === 'tanren' ? '1着＼2着' : ''}</th>${axis.map((v) => `<th>${lbl(v)}</th>`).join('')}</tr>`;
      for (const a of axis) {
        h += `<tr><th>${lbl(a)}</th>`;
        for (const c of axis) {
          let key = null;
          if (t === 'tanren') { if (a !== c) key = `${a}-${c}`; }
          else if (t === 'waku') { const lo = Math.min(a, c), hi = Math.max(a, c); if (a !== c || P.wakuCounts[a] >= 2) key = `${lo}-${hi}`; }
          else if (a !== c) key = `${Math.min(a, c)}-${Math.max(a, c)}`;
          if (!key) { h += '<td class="x"></td>'; continue; }
          const o = P.odds(t, key); const v = Array.isArray(o) ? o[0] : o;
          h += `<td class="${v < 10 ? 'hot' : ''}">${P.oddsText(t, key)}</td>`;
        }
        h += '</tr>';
      }
      h += '</table>';
    } else {
      const rk = P.popularityRank(t);
      const keys = Object.keys(rk).sort((x, y) => rk[x] - rk[y]).slice(0, 60);
      h = `<div class="meta" style="margin-bottom:4px">${b.name} 人気順 上位60（全${P.combos[t].length}通り）</div><div class="odds-list">` + keys.map((k) => `<div><span><span class="rk">${rk[k]}</span>${keyLabel(t, k)}</span><b>${P.oddsText(t, k)}</b></div>`).join('') + '</div>';
    }
    $('oddsBoard').innerHTML = h;
  }
}
