// 結果・払戻・SNS共有・破産画面
import { BET, BET_TYPES, keyLabel, ticketPayout } from '../betting.js?v=20261203-hidetrack';
import { marginText, timeText } from '../sim.js?v=20261203-hidetrack';
import { shareImage, shareText } from '../share.js?v=20261203-hidetrack';
import { yen } from '../storage.js?v=20261203-hidetrack';
import { wakuBadge } from './paddock.js?v=20261203-hidetrack';

const $ = (id) => document.getElementById(id);

export class Results {
  constructor(game) {
    this.g = game;
    $('btnToShare').addEventListener('click', () => this.openShare());
    $('btnNext').addEventListener('click', () => { this.g.show(null); this.g.nextRace(); });
    $('btnCopy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('shareText').value); this.g.toast('コピーしました'); }
      catch (e) { $('shareText').select(); document.execCommand('copy'); this.g.toast('コピーしました'); }
    });
    $('btnLine').addEventListener('click', () => {
      window.open(`https://line.me/R/msg/text/?${encodeURIComponent($('shareText').value + '\n' + this.url())}`, '_blank', 'noopener');
    });
    $('btnNative').addEventListener('click', async () => {
      const text = $('shareText').value;
      try {
        const blob = await new Promise((r) => this.canvas.toBlob(r, 'image/png'));
        const file = new File([blob], 'keiden-result.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ text, files: [file] });
        else if (navigator.share) await navigator.share({ text, url: this.url() });
        else this.g.toast('この端末では共有メニューが使えません');
      } catch (e) { /* キャンセル */ }
    });
  }
  url() { return location.href.split('#')[0].split('?')[0]; }

  show(r) {
    this.r = r;
    const g = this.g;
    $('resTitle').textContent = `第${r.raceNo}R ${r.raceName} 結果`;
    // 着順
    let h = '<tr><th>着</th><th>車番</th><th>電車</th><th>タイム</th><th>着差</th><th>人気</th></tr>';
    const tanRank = g.pools.popularityRank('tan');
    r.res.forEach((x, i) => {
      const e = g.byNum[x.num];
      h += `<tr><td>${i + 1}</td><td>${wakuBadge(x.num, g.wakuOf)}</td><td>${e.def.name}</td><td>${x.lateFinish ? '-' : timeText(x.time)}</td><td>${i === 0 ? '' : x.lateFinish ? '大差' : marginText(x.gapM)}</td><td>${tanRank[String(x.num)]}</td></tr>`;
    });
    $('resOrder').innerHTML = h;
    const ub = $('upsetBanner');
    if (r.upset) {
      const w = r.upset.worst;
      ub.innerHTML = `🌀 波乱！ 🌀<small>${w.ninki}番人気 ${w.num}番${g.byNum[w.num].def.name} が${w.pos}着！${r.upset.list.length > 1 ? `（人気薄が${r.upset.list.length}頭 3着以内）` : ''}　スタンドは大悲鳴…！</small>`;
      ub.classList.remove('hidden'); ub.style.animation = 'none'; void ub.offsetWidth; ub.style.animation = '';
    } else ub.classList.add('hidden');
    // 払戻
    let p = '';
    for (const b of BET_TYPES) {
      const rows = r.settle[b.id];
      p += rows.map((x, i) => `<tr>${i === 0 ? `<th rowspan="${rows.length}">${b.name}</th>` : ''}<td>${keyLabel(b.id, x.key)}</td><td class="r">${yen(x.payout)}</td><td style="color:#9fb0d8">${x.ninki}番人気</td></tr>`).join('');
    }
    $('resPay').innerHTML = p;
    // 自分の電券
    const regular = r.regularReturn != null ? r.regularReturn : r.totalReturn - (r.top5Payout || 0);
    if (!g.tickets.length) $('resMine').innerHTML = '<div class="tk">今回は見送り（ケン）しました</div>';
    else {
      const hit = regular > 0 ? `<div class="hitbanner">🎯 的中！ ${yen(regular)}</div>` : '<div class="tk">残念、的中なし…</div>';
      $('resMine').innerHTML = hit + g.tickets.map((t) => {
        const pay = ticketPayout(t, r.settle);
        return `<div class="tk ${pay ? 'hit' : ''}"><span>${BET[t.type].name}</span><b>${keyLabel(t.type, t.key)}</b><span>${yen(t.amount)}</span><span class="r">${pay ? '払戻 ' + yen(pay) : 'ハズレ'}</span></div>`;
      }).join('');
    }
    const t5 = $('resTop5');
    if (r.top5 && g.top5ui) {
      t5.innerHTML = g.top5ui.resultHtml(r.top5Payout || 0, r.top5Result);
      t5.classList.toggle('hidden', !t5.innerHTML);
    } else { t5.innerHTML = ''; t5.classList.add('hidden'); }
    $('resReturn').textContent = yen(r.totalReturn);
    this.g.show('scrResult');
    // 所持金カウントアップ
    const from = r.balance - r.totalReturn, to = r.balance;
    const el = $('resBalance'); const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 1600);
      el.textContent = yen(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }

  openShare() {
    const r = this.r;
    try { this.canvas = shareImage(r); } catch (e) { console.error(e); this.g.toast('画像の作成に失敗しました'); this.canvas = document.createElement('canvas'); this.canvas.width = 1200; this.canvas.height = 630; }
    const url = this.canvas.toDataURL('image/png');
    $('shareImg').src = url;
    $('btnDl').href = url;
    const text = shareText(r);
    $('shareText').value = text;
    $('btnX').href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(this.url())}`;
    $('btnNative').style.display = navigator.share ? '' : 'none';
    this.g.show('scrShare');
  }
}
