// 投票（電券）・パリミュチュエル方式のオッズ計算・AI購入者
import { RNG } from './rng.js?v=20261203-hidetrack';

export const BET_TYPES = [
  { id: 'tan', name: '単勝', k: 1, ordered: true, multi: false, unit: 'num', takeout: 0.2, desc: '1着になる電車を当てる' },
  { id: 'fuku', name: '複勝', k: 1, ordered: false, multi: true, unit: 'num', takeout: 0.2, desc: '3着以内に入る電車を当てる' },
  { id: 'waku', name: '枠連', k: 2, ordered: false, multi: false, unit: 'waku', takeout: 0.225, desc: '1着・2着の枠番の組合せ（順不同）' },
  { id: 'ren', name: '電連', k: 2, ordered: false, multi: false, unit: 'num', takeout: 0.225, desc: '1着・2着の車番の組合せ（順不同）' },
  { id: 'wide', name: 'ワイド', k: 2, ordered: false, multi: true, unit: 'num', takeout: 0.225, desc: '3着以内に入る2台の組合せ' },
  { id: 'tanren', name: '電単', k: 2, ordered: true, multi: false, unit: 'num', takeout: 0.225, desc: '1着・2着を着順どおりに当てる' },
  { id: 'trio', name: '3連複', k: 3, ordered: false, multi: false, unit: 'num', takeout: 0.25, desc: '1〜3着の組合せ（順不同）' },
  { id: 'trifecta', name: '3連単', k: 3, ordered: true, multi: false, unit: 'num', takeout: 0.275, desc: '1〜3着を着順どおりに当てる' },
];
export const BET = Object.fromEntries(BET_TYPES.map((b) => [b.id, b]));

const POPULARITY = { tan: 0.09, fuku: 0.07, waku: 0.04, ren: 0.12, wide: 0.1, tanren: 0.09, trio: 0.2, trifecta: 0.29 };
const SCALE = 40; // AI購入者1人＝40人分として集計

export function keyOf(type, arr) {
  const b = BET[type];
  const a = b.ordered ? arr : arr.slice().sort((x, y) => x - y);
  return a.join('-');
}
export function keyLabel(type, key) {
  return BET[type].ordered ? key.split('-').join('→') : key.split('-').join('-');
}

// 全組合せ
export function allCombos(type, nums, wakuOf) {
  const b = BET[type];
  const out = [];
  if (b.unit === 'waku') {
    const cnt = {};
    for (const n of nums) cnt[wakuOf(n)] = (cnt[wakuOf(n)] || 0) + 1;
    const ws = Object.keys(cnt).map(Number).sort((a, b) => a - b);
    for (let i = 0; i < ws.length; i++) for (let j = i; j < ws.length; j++) {
      if (i === j && cnt[ws[i]] < 2) continue;
      out.push(`${ws[i]}-${ws[j]}`);
    }
    return out;
  }
  const rec = (pre) => {
    if (pre.length === b.k) { out.push(pre.join('-')); return; }
    for (const n of nums) {
      if (pre.includes(n)) continue;
      if (!b.ordered && pre.length && n < pre[pre.length - 1]) continue;
      rec([...pre, n]);
    }
  };
  rec([]);
  return out;
}

// 的中組合せ
export function winningKeys(type, order, wakuOf) {
  const [a, b, c] = order;
  switch (type) {
    case 'tan': return [`${a}`];
    case 'fuku': return [a, b, c].map(String);
    case 'waku': return [keyOf('waku', [wakuOf(a), wakuOf(b)])];
    case 'ren': return [keyOf('ren', [a, b])];
    case 'wide': return [keyOf('wide', [a, b]), keyOf('wide', [a, c]), keyOf('wide', [b, c])];
    case 'tanren': return [`${a}-${b}`];
    case 'trio': return [keyOf('trio', [a, b, c])];
    case 'trifecta': return [`${a}-${b}-${c}`];
  }
  return [];
}

// マークカードの選択 → 組合せ（ボックス／フォーメーション）
export function expandSelection(type, cols, wakuCounts) {
  const b = BET[type];
  const keys = new Set();
  if (b.k === 1) { for (const n of cols[0]) keys.add(String(n)); return [...keys]; }
  if (b.unit === 'waku') {
    const s = [...cols[0]].sort((x, y) => x - y);
    for (let i = 0; i < s.length; i++) for (let j = i; j < s.length; j++) {
      if (i === j && (wakuCounts[s[i]] || 0) < 2) continue;
      keys.add(`${s[i]}-${s[j]}`);
    }
    return [...keys];
  }
  if (!b.ordered) {
    const s = [...cols[0]].sort((x, y) => x - y);
    const rec = (start, pre) => {
      if (pre.length === b.k) { keys.add(pre.join('-')); return; }
      for (let i = start; i < s.length; i++) rec(i + 1, [...pre, s[i]]);
    };
    rec(0, []);
    return [...keys];
  }
  // フォーメーション
  const rec = (d, pre) => {
    if (d === b.k) { keys.add(pre.join('-')); return; }
    for (const n of cols[d]) if (!pre.includes(n)) rec(d + 1, [...pre, n]);
  };
  rec(0, []);
  return [...keys];
}

// Plackett-Luce による組合せ確率
function plProbs(type, p, nums, wakuOf) {
  const b = BET[type];
  const idx = Object.fromEntries(nums.map((n, i) => [n, i]));
  const tri = (a, bb, c) => {
    const pa = p[idx[a]], pb = p[idx[bb]], pc = p[idx[c]];
    return pa * (pb / (1 - pa)) * (pc / (1 - pa - pb + 1e-12));
  };
  const ex = (a, bb) => { const pa = p[idx[a]], pb = p[idx[bb]]; return pa * pb / (1 - pa); };
  const res = {};
  const combos = allCombos(type, nums, wakuOf);
  for (const key of combos) {
    const k = key.split('-').map(Number);
    let v = 0;
    switch (type) {
      case 'tan': v = p[idx[k[0]]]; break;
      case 'fuku': {
        const i = k[0];
        for (const x of nums) for (const y of nums) {
          if (x === y) continue;
          if (x === i) { if (y !== i) for (const z of nums) if (z !== x && z !== y) v += tri(x, y, z); }
        }
        // 2着・3着
        for (const x of nums) if (x !== i) {
          v += ex(x, i);
          for (const y of nums) if (y !== i && y !== x) v += tri(x, y, i);
        }
        break;
      }
      case 'ren': v = ex(k[0], k[1]) + ex(k[1], k[0]); break;
      case 'tanren': v = ex(k[0], k[1]); break;
      case 'wide': {
        const [a, bb] = k;
        for (const c of nums) if (c !== a && c !== bb) {
          v += tri(a, bb, c) + tri(bb, a, c) + tri(a, c, bb) + tri(bb, c, a) + tri(c, a, bb) + tri(c, bb, a);
        }
        break;
      }
      case 'trio': { const [a, bb, c] = k; v = tri(a, bb, c) + tri(a, c, bb) + tri(bb, a, c) + tri(bb, c, a) + tri(c, a, bb) + tri(c, bb, a); break; }
      case 'trifecta': v = tri(k[0], k[1], k[2]); break;
      case 'waku': {
        const [w1, w2] = k;
        for (const x of nums) for (const y of nums) {
          if (x === y) continue;
          const a = wakuOf(x), c = wakuOf(y);
          if ((a === w1 && c === w2) || (a === w2 && c === w1)) v += ex(x, y);
        }
        break;
      }
    }
    res[key] = v;
  }
  const sum = Object.values(res).reduce((a, x) => a + x, 0) || 1;
  for (const key in res) res[key] /= sum;
  return res;
}

export class Pools {
  constructor(nums, wakuOf) {
    this.nums = nums; this.wakuOf = wakuOf;
    this.pool = {};
    this.combos = {};
    for (const b of BET_TYPES) {
      this.combos[b.id] = allCombos(b.id, nums, wakuOf);
      this.pool[b.id] = Object.fromEntries(this.combos[b.id].map((k) => [k, 0]));
    }
    this.bettors = 0;
    this.wakuCounts = {};
    for (const n of nums) this.wakuCounts[wakuOf(n)] = (this.wakuCounts[wakuOf(n)] || 0) + 1;
  }
  add(type, key, amount) { this.pool[type][key] = (this.pool[type][key] || 0) + amount; }
  total(type) { let s = 0; for (const k in this.pool[type]) s += this.pool[type][k]; return s; }
  grandTotal() { return BET_TYPES.reduce((a, b) => a + this.total(b.id), 0); }

  // AI購入者による投票（mc: {win:[], top2:[], top3:[]} 確率, 車番順）
  simulateCrowd(mc, entrants, rng = new RNG()) {
    const nums = this.nums;
    // 大衆の見立て：MC予想 + 人気バイアス + ノイズ
    const pub = entrants.map((e, i) => {
      let w = Math.pow(mc.win[i] + 0.015, 0.85);
      if (e.def.type === 'shinkansen') w *= 1.12;
      const h = e.history || [];
      if (h.length && h[h.length - 1] === 1) w *= 1.25;
      w *= Math.exp(rng.normal() * 0.12);
      return w;
    });
    const s = pub.reduce((a, b) => a + b, 0);
    const p = pub.map((x) => x / s);
    this.publicWin = p;
    const dists = {};
    for (const b of BET_TYPES) {
      const q = plProbs(b.id, p, nums, this.wakuOf);
      // 複勝はMCの3着内率を反映
      if (b.id === 'fuku') {
        let ss = 0;
        nums.forEach((n, i) => { q[String(n)] = 0.5 * q[String(n)] + 0.5 * (mc.top3[i] / 3); ss += q[String(n)]; });
        for (const k in q) q[k] /= ss;
      }
      const keys = this.combos[b.id];
      dists[b.id] = { keys, q: keys.map((k) => q[k] || 0) };
    }
    const types = Object.keys(POPULARITY);
    const tw = types.map((t) => POPULARITY[t]);
    const nB = rng.int(2600, 5200);
    for (let i = 0; i < nB; i++) {
      const t = types[weighted(tw, rng)];
      const d = dists[t];
      const tau = rng.range(0.55, 1.25); // 小さいほど穴党
      const w = d.q.map((x) => Math.pow(x, tau));
      const cum = []; let acc = 0; for (const x of w) { acc += x; cum.push(acc); }
      const nT = 1 + Math.floor(Math.pow(rng.next(), 2) * (t === 'trifecta' || t === 'trio' ? 12 : 5));
      const unit = 100 * Math.max(1, Math.round(Math.exp(rng.normal() * 0.9 + 0.9)));
      for (let j = 0; j < nT; j++) {
        const x = rng.next() * acc;
        let lo = 0, hi = cum.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; }
        this.add(t, d.keys[lo], unit * SCALE);
      }
    }
    // 下支え（どの組合せにも最低限の票）
    for (const b of BET_TYPES) for (const k of this.combos[b.id]) this.add(b.id, k, 100 * SCALE);
    this.bettors = nB * SCALE;
  }

  // 1点あたりの払戻（100円につき）
  payoutSingle(type, key) {
    const tot = this.total(type), st = this.pool[type][key] || 0;
    if (st <= 0) return 0;
    const net = tot * (1 - BET[type].takeout);
    return Math.max(100, Math.floor((net / st) * 100 / 10) * 10);
  }
  payoutMulti(type, keys, key) {
    const tot = this.total(type);
    const net = tot * (1 - BET[type].takeout);
    const win = keys.reduce((a, k) => a + (this.pool[type][k] || 0), 0);
    const profit = net - win;
    const st = this.pool[type][key] || 1;
    if (profit <= 0) return 100;
    return Math.max(100, Math.floor((100 + (profit / keys.length) / st * 100) / 10) * 10);
  }
  // オッズ表示（倍）。複勝・ワイドは [min,max]
  odds(type, key) {
    if (type === 'fuku') {
      const i = Number(key); const others = this.nums.filter((n) => n !== i);
      let mn = Infinity, mx = 0;
      for (let a = 0; a < others.length; a++) for (let b = a + 1; b < others.length; b++) {
        const ks = [String(i), String(others[a]), String(others[b])];
        const v = this.payoutMulti('fuku', ks, String(i)) / 100; mn = Math.min(mn, v); mx = Math.max(mx, v);
      }
      return [mn, mx];
    }
    if (type === 'wide') {
      const [a, b] = key.split('-').map(Number);
      let mn = Infinity, mx = 0;
      for (const c of this.nums) if (c !== a && c !== b) {
        const ks = [key, keyOf('wide', [a, c]), keyOf('wide', [b, c])];
        const v = this.payoutMulti('wide', ks, key) / 100; mn = Math.min(mn, v); mx = Math.max(mx, v);
      }
      return [mn, mx];
    }
    return this.payoutSingle(type, key) / 100;
  }
  oddsText(type, key) {
    const o = this.odds(type, key);
    if (Array.isArray(o)) return `${o[0].toFixed(1)}-${o[1].toFixed(1)}`;
    return o >= 1000 ? o.toFixed(0) : o.toFixed(1);
  }
  popularityRank(type) {
    const arr = Object.entries(this.pool[type]).sort((a, b) => b[1] - a[1]);
    const r = {}; arr.forEach(([k], i) => (r[k] = i + 1));
    return r;
  }

  // 確定払戻
  settle(order) {
    const res = {};
    for (const b of BET_TYPES) {
      const keys = winningKeys(b.id, order, this.wakuOf);
      const rank = this.popularityRank(b.id);
      res[b.id] = keys.map((k) => ({
        key: k,
        payout: b.multi ? this.payoutMulti(b.id, keys, k) : this.payoutSingle(b.id, k),
        ninki: rank[k],
      }));
    }
    return res;
  }
}

function weighted(w, rng) {
  const s = w.reduce((a, b) => a + b, 0); let x = rng.next() * s;
  for (let i = 0; i < w.length; i++) { x -= w[i]; if (x <= 0) return i; }
  return w.length - 1;
}

// 電券の払戻額
export function ticketPayout(ticket, settle) {
  const hit = settle[ticket.type].find((r) => r.key === ticket.key);
  return hit ? Math.floor((hit.payout * ticket.amount) / 100) : 0;
}

// モンテカルロ予想（非同期で分割実行）
export async function monteCarlo(makeSim, n, nums, onProgress) {
  const idx = Object.fromEntries(nums.map((x, i) => [x, i]));
  const win = new Array(nums.length).fill(0), top2 = win.slice(), top3 = win.slice();
  const avgPos = win.slice();
  for (let i = 0; i < n; i++) {
    const sim = makeSim(i);
    const r = sim.runToEnd(0.2);
    r.forEach((x, pos) => {
      const j = idx[x.num];
      if (pos === 0) win[j]++;
      if (pos < 2) top2[j]++;
      if (pos < 3) top3[j]++;
      avgPos[j] += pos + 1;
    });
    if (i % 6 === 5) { onProgress && onProgress((i + 1) / n); await new Promise((r) => setTimeout(r, 0)); }
  }
  return { win: win.map((x) => x / n), top2: top2.map((x) => x / n), top3: top3.map((x) => x / n), avgPos: avgPos.map((x) => x / n) };
}
