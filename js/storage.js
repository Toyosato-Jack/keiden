// セーブデータ（localStorage）
const KEY = 'keiden.save.v1';

export function randomStartFunds() {
  return Math.round((5000 + Math.random() * 45000) / 100) * 100; // 5,000〜50,000円（100円単位）
}
function defaults(s) {
  if (s.top5Carry == null) s.top5Carry = 0;
  if (s.top5 === undefined) s.top5 = null;
  return s;
}
export function newSave() {
  const f = randomStartFunds();
  return defaults({ version: 1, balance: f, startFunds: f, raceNo: 0, lastCourse: null, history: [], form: {}, stats: { bet: 0, ret: 0, hits: 0, races: 0, best: 0 }, muted: false, createdAt: Date.now(), top5: null, top5Carry: 0 });
}
export function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.version === 1 && typeof s.balance === 'number') return defaults(s);
  } catch (e) { /* noop */ }
  return null;
}
export function writeSave(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* noop */ } }
export function clearSave() { try { localStorage.removeItem(KEY); } catch (e) { /* noop */ } }
export const yen = (n) => `${Math.round(n).toLocaleString('ja-JP')}円`;
