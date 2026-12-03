// SNS共有：結果画像の生成・共有テキスト
import { WAKU } from './data.js?v=20261203-follow';
import { FONT } from './textures.js?v=20261203-follow';
import { BET, keyLabel } from './betting.js?v=20261203-follow';
import { yen } from './storage.js?v=20261203-follow';

export function shareText(r) {
  const top = r.order.slice(0, 3).join('-');
  let t = `【競電】第${r.raceNo}R ${r.raceName}（${r.courseName}）\n着順 ${top}\n`;
  if (r.upset) t += `🌀波乱！${r.upset.worst.ninki}番人気が${r.upset.worst.pos}着！\n`;
  const regular = r.regularReturn != null ? r.regularReturn : r.totalReturn - (r.top5Payout || 0);
  if (regular > 0 && r.bestHit) {
    const b = r.bestHit;
    t += `🎯 ${BET[b.type].name} ${keyLabel(b.type, b.key)} 的中！ 払戻 ${yen(regular)}\n`;
  } else if (r.totalBet > 0) t += `ハズレ… 投資 ${yen(r.totalBet)}\n`;
  else t += '今回はケン（見送り）\n';
  if (r.top5Result) {
    const rs = r.top5Result;
    const nHit = rs.hitTickets != null ? rs.hitTickets : Math.round((rs.stake || 0) / 100);
    if ((r.top5Payout || 0) > 0) t += `🎯 TOP5 的中！ 払戻 ${yen(r.top5Payout)}（${rs.winningKey}） 的中票数 ${nHit.toLocaleString('ja-JP')}票 100円あたり ${yen(rs.payoutPer100)}\n`;
    else if (rs.hit && nHit > 0) t += `TOP5 不的中（的中票数 ${nHit.toLocaleString('ja-JP')}票 / 払戻 ${yen(nHit * (rs.payoutPer100 || 0))} / 100円あたり ${yen(rs.payoutPer100)}）\n`;
    else t += `TOP5 的中なし → キャリーオーバー ${yen(rs.carryOut)}\n`;
  } else if (r.top5 && !r.top5.settled) {
    const w = (r.top5.winners || []).filter((x) => x != null).length;
    t += `TOP5 進行 ${w}/5 走\n`;
  }
  t += `所持金 ${yen(r.balance)}（${r.profit >= 0 ? '+' : ''}${r.profit.toLocaleString('ja-JP')}円）\n#競電 #電車ギャンブル`;
  return t;
}

export function shareImage(r) {
  const W = 1200, H = 630;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0b1a3d'); g.addColorStop(0.6, '#13306e'); g.addColorStop(1, '#3a1d5e');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // 線路の装飾
  x.strokeStyle = 'rgba(255,255,255,0.07)'; x.lineWidth = 6;
  for (let i = 0; i < 2; i++) { x.beginPath(); x.moveTo(0, 520 + i * 30); x.bezierCurveTo(400, 470 + i * 30, 800, 600 + i * 30, 1200, 540 + i * 30); x.stroke(); }
  x.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 0; i < 40; i++) x.fillRect(i * 32, 528, 10, 60);
  // ロゴ
  x.fillStyle = '#ffd400'; x.font = `900 78px ${FONT}`; x.textBaseline = 'top';
  x.fillText('競電', 48, 34);
  x.fillStyle = '#fff'; x.font = `bold 22px ${FONT}`; x.fillText('KEIDEN — 公営電車競走シミュレーター', 52, 120);
  x.font = `bold 34px ${FONT}`; x.fillStyle = '#e8eefc';
  x.fillText(`第${r.raceNo}R ${r.raceName}`, 300, 46);
  x.font = `24px ${FONT}`; x.fillStyle = '#a9b8e0';
  x.fillText(`${r.courseName}コース・${r.distance.toLocaleString()}m・${r.weather}`, 302, 92);
  // 着順
  const medal = ['#ffd700', '#c0c0c0', '#cd7f32'];
  r.order.slice(0, 3).forEach((num, i) => {
    const y = 170 + i * 92;
    x.fillStyle = medal[i]; x.font = `900 44px ${FONT}`; x.fillText(`${i + 1}着`, 52, y + 10);
    const w = WAKU[r.wakuOf(num)];
    x.fillStyle = w.color; x.beginPath(); x.roundRect(160, y, 72, 72, 12); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 3; x.stroke();
    x.fillStyle = w.text; x.font = `900 50px ${FONT}`; x.textAlign = 'center'; x.fillText(String(num), 196, y + 8); x.textAlign = 'left';
    x.fillStyle = '#fff'; x.font = `bold 34px ${FONT}`; x.fillText(r.names[num], 250, y + 6);
    x.fillStyle = '#9fb0d8'; x.font = `20px ${FONT}`; x.fillText(r.models[num], 252, y + 46);
  });
  // 払戻
  const bx = 640, by = 160;
  x.fillStyle = 'rgba(255,255,255,0.08)'; x.beginPath(); x.roundRect(bx, by, 510, 300, 20); x.fill();
  const regular = r.regularReturn != null ? r.regularReturn : r.totalReturn - (r.top5Payout || 0);
  if (regular > 0 && r.bestHit) {
    x.fillStyle = '#ff4d6d'; x.font = `900 48px ${FONT}`; x.fillText('的中！', bx + 28, by + 22);
    const b = r.bestHit;
    x.fillStyle = '#fff'; x.font = `bold 30px ${FONT}`; x.fillText(`${BET[b.type].name} ${keyLabel(b.type, b.key)}`, bx + 30, by + 92);
    x.fillStyle = '#ffd400'; x.font = `900 66px ${FONT}`; x.fillText(yen(regular), bx + 28, by + 140);
    x.fillStyle = '#c9d4f2'; x.font = `24px ${FONT}`; x.fillText(`投資 ${yen(r.totalBet)} → 払戻 ${yen(regular)}`, bx + 30, by + 230);
  } else if (r.top5Result && (r.top5Payout || 0) > 0) {
    x.fillStyle = '#ff4d6d'; x.font = `900 44px ${FONT}`; x.fillText('TOP5 的中！', bx + 28, by + 22);
    x.fillStyle = '#fff'; x.font = `bold 26px ${FONT}`; x.fillText(r.top5Result.winningKey.split('-').join('–'), bx + 30, by + 86);
    x.fillStyle = '#ffd400'; x.font = `900 56px ${FONT}`; x.fillText(yen(r.top5Payout || 0), bx + 28, by + 140);
    x.fillStyle = '#c9d4f2'; x.font = `22px ${FONT}`; x.fillText('5レースの1着をすべて的中', bx + 30, by + 230);
  } else {
    x.fillStyle = '#9fb0d8'; x.font = `900 48px ${FONT}`; x.fillText(r.totalBet > 0 ? '残念…ハズレ' : 'ケン（見送り）', bx + 28, by + 40);
    x.fillStyle = '#c9d4f2'; x.font = `26px ${FONT}`; x.fillText(r.totalBet > 0 ? `投資 ${yen(r.totalBet)}` : '次こそ勝負！', bx + 30, by + 130);
  }
  if (r.top5Result) {
    const rs = r.top5Result;
    const nHit = rs.hitTickets != null ? rs.hitTickets : Math.round((rs.stake || 0) / 100);
    const playerHit = (r.top5Payout || 0) > 0;
    x.fillStyle = playerHit ? '#ffd400' : '#9fb0d8';
    x.font = `bold 20px ${FONT}`;
    let line;
    if (playerHit) line = `TOP5 的中 ${yen(r.top5Payout)}　的中票数 ${nHit.toLocaleString('ja-JP')}票`;
    else if (rs.hit && nHit > 0) line = `TOP5 不的中　的中票数 ${nHit.toLocaleString('ja-JP')}票 / 払戻 ${yen(nHit * (rs.payoutPer100 || 0))}`;
    else line = `TOP5 的中なし → キャリー ${yen(rs.carryOut)}`;
    x.fillText(line, 640, 455);
  } else if (r.top5 && !r.top5.settled) {
    x.fillStyle = '#9fb0d8'; x.font = `bold 22px ${FONT}`;
    const w = (r.top5.winners || []).filter((x) => x != null).length;
    x.fillText(`TOP5 ${w}/5 走まで終了`, 640, 455);
  }
  x.fillStyle = '#fff'; x.font = `bold 30px ${FONT}`;
  x.fillText(`所持金 ${yen(r.balance)}`, 640, 490);
  x.fillStyle = r.profit >= 0 ? '#5dff9b' : '#ff7b7b'; x.font = `bold 26px ${FONT}`;
  x.fillText(`収支 ${r.profit >= 0 ? '+' : ''}${r.profit.toLocaleString('ja-JP')}円`, 642, 534);
  x.fillStyle = '#8ea0cc'; x.font = `22px ${FONT}`; x.fillText('#競電  #電車ギャンブル', 52, 580);
  return c;
}
