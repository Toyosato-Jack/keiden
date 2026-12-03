// レース番組の作成（出走車の選定・調子・停車駅・ハンデ枠順）
import { ROSTER, FIELD_SIZE, wakuOf } from './data.js?v=20261203-hidetrack';
import { RaceSim } from './sim.js?v=20261203-hidetrack';
import { RNG } from './rng.js?v=20261203-hidetrack';


export function timeTrial(track, entrant, laps) {
  const sim = new RaceSim(track, [{ ...entrant, num: 1 }], { laps, seed: 7, recordEvents: false });
  const t = sim.trains[0];
  t.delay = 0; t.trouble = null; t.form = 0; t.nextBurst = 1e9;
  return sim.runToEnd(0.2)[0].time;
}

export function createRace({ raceNo, track, course, rng, laps, weather, formHistory = {} }) {
  const pick = rng.shuffle(ROSTER).slice(0, FIELD_SIZE);
  const mids = track.zones.filter((z) => !z.start).map((z) => z.idx);
  const ents = pick.map((def) => {
    const cond = rng.int(-2, 2);
    const aff = def.aff[course.theme] || 0;
    return {
      def, cond, aff,
      condFactor: 1 + cond * 0.012,
      affFactor: 1 + aff * 0.015,
      stops: Array.from({ length: laps }, () => rng.pick(mids)),
      history: formHistory[def.id] || [],
    };
  });
  // 持ちタイム（単独走行の想定タイム）と枠順抽選
  for (const e of ents) e.tt = timeTrial(track, e, laps);
  const order = rng.shuffle(ents);
  order.forEach((e, i) => { e.num = i + 1; });
  ents.sort((a, b) => a.num - b.num);
  for (const e of ents) e.waku = wakuOf(e.num);
  return ents;
}
