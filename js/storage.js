// セーブデータ（localStorage）
const KEY = 'keiden.save.v1';

export function randomStartFunds() {
  return Math.round((5000 + Math.random() * 45000) / 100) * 100; // 5,000〜50,000円（100円単位）
}

function looksLikePeriod(t) {
  if (!t || typeof t !== 'object') return false;
  if (typeof t.periodStart !== 'number' || !Number.isFinite(t.periodStart) || t.periodStart < 1) return false;
  if (!Array.isArray(t.races) || t.races.length !== 5) return false;
  if (t.tickets != null && !Array.isArray(t.tickets)) return false;
  return t.races.every((r) => r && Array.isArray(r.entrants) && r.entrants.length >= 2
    && r.entrants.every((e) => e && e.defId != null && e.num != null));
}

function defaults(s) {
  if (typeof s.top5Carry !== 'number' || !Number.isFinite(s.top5Carry) || s.top5Carry < 0) s.top5Carry = 0;
  if (s.top5 === undefined) s.top5 = null;
  else if (s.top5 != null && !looksLikePeriod(s.top5)) s.top5 = null;
  if (!s.stats || typeof s.stats !== 'object') s.stats = { bet: 0, ret: 0, hits: 0, races: 0, best: 0 };
  if (!s.form || typeof s.form !== 'object') s.form = {};
  if (!Array.isArray(s.history)) s.history = [];
  if (typeof s.muted !== 'boolean') s.muted = false;
  if (typeof s.raceNo !== 'number' || !Number.isFinite(s.raceNo) || s.raceNo < 0) s.raceNo = 0;
  if (typeof s.balance !== 'number' || !Number.isFinite(s.balance)) s.balance = 10000;
  return s;
}
export function newSave() {
  const f = randomStartFunds();
  return defaults({ version: 1, balance: f, startFunds: f, raceNo: 0, lastCourse: null, history: [], form: {}, stats: { bet: 0, ret: 0, hits: 0, races: 0, best: 0 }, muted: false, createdAt: Date.now(), top5: null, top5Carry: 0 });
}
export function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && (s.version === 1 || s.version === '1') && typeof s.balance === 'number' && Number.isFinite(s.balance)) return defaults(s);
  } catch (e) { /* 壊れたセーブは破棄 */ }
  return null;
}
export function writeSave(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* noop */ } }
export function clearSave() { try { localStorage.removeItem(KEY); } catch (e) { /* noop */ } }
export const yen = (n) => `${Math.round(n).toLocaleString('ja-JP')}円`;
