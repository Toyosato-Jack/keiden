// キャンバス生成テクスチャ
import * as THREE from '../vendor/three.module.js?v=20261203-hidetrack';
import { RNG } from './rng.js?v=20261203-hidetrack';

const cache = new Map();
export const FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP","Yu Gothic","Meiryo",sans-serif';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function toTex(c, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
function memo(key, fn) { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); }

function noiseFill(ctx, w, h, base, vari, n, size, rng) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = Math.floor(rng.range(-vari, vari));
    ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 255})`;
    const s = rng.range(size * 0.4, size);
    ctx.fillRect(rng.range(0, w), rng.range(0, h), s, s);
  }
}

export function gravelTex() {
  return memo('gravel', () => {
    const c = canvas(256, 256), x = c.getContext('2d'), r = new RNG(11);
    noiseFill(x, 256, 256, '#8a857d', 90, 9000, 4, r);
    for (let i = 0; i < 1500; i++) { x.fillStyle = r.pick(['#6e6a64', '#a49f96', '#7d776f', '#5b5753']); x.beginPath(); x.arc(r.range(0, 256), r.range(0, 256), r.range(1, 2.6), 0, 7); x.fill(); }
    return toTex(c);
  });
}
export function grassTex(base = '#5f8f3e') {
  return memo('grass' + base, () => {
    const c = canvas(256, 256), x = c.getContext('2d'), r = new RNG(5);
    noiseFill(x, 256, 256, base, 40, 12000, 3, r);
    for (let i = 0; i < 2500; i++) { x.strokeStyle = `rgba(30,60,10,${r.range(0.1, 0.3)})`; const px = r.range(0, 256), py = r.range(0, 256); x.beginPath(); x.moveTo(px, py); x.lineTo(px + r.range(-2, 2), py - r.range(2, 6)); x.stroke(); }
    return toTex(c);
  });
}
export function concreteTex(base = '#9a9a96') {
  return memo('conc' + base, () => {
    const c = canvas(256, 256), x = c.getContext('2d'), r = new RNG(3);
    noiseFill(x, 256, 256, base, 30, 5000, 3, r);
    x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.stroke(); }
    return toTex(c);
  });
}
export function tunnelTex() {
  return memo('tunnel', () => {
    const c = canvas(256, 256), x = c.getContext('2d'), r = new RNG(9);
    noiseFill(x, 256, 256, '#55534f', 35, 6000, 4, r);
    x.strokeStyle = 'rgba(0,0,0,0.35)'; x.lineWidth = 3;
    for (let i = 0; i <= 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.stroke(); }
    x.fillStyle = 'rgba(40,30,20,0.25)'; for (let i = 0; i < 40; i++) x.fillRect(r.range(0, 256), 0, r.range(2, 6), 256);
    return toTex(c);
  });
}

// 地面（街区タイル）
export function cityGroundTex() {
  return memo('cityground', () => {
    const c = canvas(512, 512), x = c.getContext('2d'), r = new RNG(21);
    noiseFill(x, 512, 512, '#3c3d40', 18, 6000, 3, r);
    // 歩道と街区（60m=512px）
    const road = 0.2 * 512;
    x.fillStyle = '#8d8b86'; x.fillRect(road / 2, road / 2, 512 - road, 512 - road);
    x.fillStyle = '#6f6e6a'; x.fillRect(road / 2 + 14, road / 2 + 14, 512 - road - 28, 512 - road - 28);
    // 白線
    x.strokeStyle = 'rgba(240,240,230,0.85)'; x.lineWidth = 3; x.setLineDash([24, 20]);
    x.beginPath(); x.moveTo(0, 2); x.lineTo(512, 2); x.moveTo(2, 0); x.lineTo(2, 512); x.stroke();
    x.setLineDash([]);
    // 横断歩道
    x.fillStyle = 'rgba(240,240,235,0.9)';
    for (let i = 0; i < 6; i++) { x.fillRect(road / 2 + 8 + i * 12, 512 - road / 2 + 4, 7, road - 8); }
    return toTex(c);
  });
}
export function townGroundTex() {
  return memo('townground', () => {
    const c = canvas(512, 512), x = c.getContext('2d'), r = new RNG(22);
    noiseFill(x, 512, 512, '#6d8f48', 30, 9000, 3, r);
    const road = 0.14 * 512;
    x.fillStyle = '#4a4b4d'; x.fillRect(0, 0, 512, road / 2); x.fillRect(0, 0, road / 2, 512);
    x.fillRect(0, 512 - road / 2, 512, road / 2); x.fillRect(512 - road / 2, 0, road / 2, 512);
    x.strokeStyle = 'rgba(255,255,255,0.7)'; x.lineWidth = 2;
    x.strokeRect(road / 2 - 3, road / 2 - 3, 512 - road + 6, 512 - road + 6);
    // 庭・駐車場の模様
    for (let i = 0; i < 18; i++) { x.fillStyle = r.pick(['#7a9a52', '#8a8574', '#65883f', '#9b9585']); x.fillRect(r.range(60, 420), r.range(60, 420), r.range(20, 60), r.range(20, 60)); }
    return toTex(c);
  });
}
export function paddyTex() {
  return memo('paddy', () => {
    const c = canvas(512, 512), x = c.getContext('2d'), r = new RNG(31);
    x.fillStyle = '#7a6a45'; x.fillRect(0, 0, 512, 512);
    const cols = ['#c9a73c', '#d4b04a', '#9fae3f', '#b9a441', '#7fa23c', '#d8b955', '#5e8f3a'];
    const cell = 128;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const base = r.pick(cols);
      x.fillStyle = base; x.fillRect(i * cell + 4, j * cell + 4, cell - 8, cell - 8);
      // 稲の列
      x.strokeStyle = 'rgba(60,50,10,0.25)'; x.lineWidth = 1;
      for (let k = 0; k < cell; k += 5) { x.beginPath(); x.moveTo(i * cell + 4, j * cell + k); x.lineTo(i * cell + cell - 4, j * cell + k); x.stroke(); }
      for (let k = 0; k < 300; k++) { x.fillStyle = `rgba(255,240,180,${r.range(0, 0.15)})`; x.fillRect(i * cell + r.range(4, cell - 4), j * cell + r.range(4, cell - 4), 2, 2); }
    }
    return toTex(c);
  });
}
export function mountainTex() {
  return memo('mountain', () => {
    const c = canvas(256, 256), x = c.getContext('2d'), r = new RNG(41);
    noiseFill(x, 256, 256, '#4d6b37', 45, 14000, 4, r);
    return toTex(c);
  });
}

// ビル外壁（窓）。emissive 用の夜間窓も生成
export function facadeTex(kind) {
  return memo('facade' + kind, () => {
    const W = 256, H = 256;
    const c = canvas(W, H), x = c.getContext('2d');
    const e = canvas(W, H), ex = e.getContext('2d');
    const r = new RNG(100 + kind);
    const styles = [
      { wall: '#9fb3c8', win: '#3c5a7a', winLit: '#ffe2a0', cols: 4, rows: 4, gap: 3 },   // ガラス
      { wall: '#c8c3b8', win: '#2b3440', winLit: '#ffd88a', cols: 4, rows: 4, gap: 14 },  // コンクリ
      { wall: '#8c5a45', win: '#2a2f36', winLit: '#ffcf7a', cols: 3, rows: 4, gap: 16 },  // レンガ
      { wall: '#2c333c', win: '#4b6c8c', winLit: '#c9e6ff', cols: 6, rows: 4, gap: 2 },   // ダークガラス
      { wall: '#e6e1d6', win: '#56708a', winLit: '#fff0c4', cols: 4, rows: 4, gap: 10 },  // 白系
    ];
    const st = styles[kind % styles.length];
    x.fillStyle = st.wall; x.fillRect(0, 0, W, H);
    ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
    const cw = W / st.cols, rh = H / st.rows;
    for (let i = 0; i < st.cols; i++) for (let j = 0; j < st.rows; j++) {
      const g = st.gap;
      const x0 = i * cw + g / 2, y0 = j * rh + g / 2 + 4, ww = cw - g, hh = rh - g - 8;
      const grd = x.createLinearGradient(x0, y0, x0 + ww, y0 + hh);
      grd.addColorStop(0, st.win); grd.addColorStop(1, '#1a2430');
      x.fillStyle = grd; x.fillRect(x0, y0, ww, hh);
      x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(x0, y0, ww * 0.35, hh);
      if (r.chance(0.55)) { ex.fillStyle = st.winLit; ex.globalAlpha = r.range(0.5, 1); ex.fillRect(x0, y0, ww, hh); ex.globalAlpha = 1; }
    }
    return { map: toTex(c), emissive: toTex(e) };
  });
}

export function houseWallTex() {
  return memo('housewall', () => {
    const c = canvas(256, 256), x = c.getContext('2d'), r = new RNG(55);
    noiseFill(x, 256, 256, '#f4f1ea', 12, 2000, 3, r);
    // 窓 2x2
    for (const [px, py] of [[40, 70], [150, 70], [40, 170], [150, 170]]) {
      x.fillStyle = '#5b6670'; x.fillRect(px, py, 60, 50);
      x.fillStyle = '#8fa4b5'; x.fillRect(px + 4, py + 4, 25, 42); x.fillRect(px + 31, py + 4, 25, 42);
      x.fillStyle = '#dcd7cc'; x.fillRect(px - 4, py + 50, 68, 5);
    }
    return toTex(c);
  });
}
export function roofTex() {
  return memo('roof', () => {
    const c = canvas(128, 128), x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 128, 128);
    x.strokeStyle = 'rgba(0,0,0,0.35)'; x.lineWidth = 2;
    for (let i = 0; i < 128; i += 10) { x.beginPath(); x.moveTo(0, i); x.lineTo(128, i); x.stroke(); }
    for (let i = 0; i < 128; i += 12) for (let j = 0; j < 128; j += 20) { x.beginPath(); x.moveTo(i + (j % 40 ? 6 : 0), j); x.lineTo(i + (j % 40 ? 6 : 0), j + 10); x.stroke(); }
    return toTex(c);
  });
}
export function apartmentTex() {
  return memo('apart', () => {
    const c = canvas(256, 256), x = c.getContext('2d');
    x.fillStyle = '#e9e4da'; x.fillRect(0, 0, 256, 256);
    for (let j = 0; j < 4; j++) {
      const y = j * 64;
      x.fillStyle = '#7d8a96'; x.fillRect(0, y + 14, 256, 34);
      x.fillStyle = '#d8d2c6'; x.fillRect(0, y + 40, 256, 14);
      for (let i = 0; i < 4; i++) { x.fillStyle = '#c9c2b4'; x.fillRect(i * 64, y + 10, 4, 44); }
      x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect(0, y + 14, 256, 6);
    }
    return toTex(c);
  });
}

export function signTex(name, en, color = '#0a6c3b') {
  const c = canvas(512, 160), x = c.getContext('2d');
  x.fillStyle = '#fafafa'; x.fillRect(0, 0, 512, 160);
  x.fillStyle = color; x.fillRect(0, 108, 512, 14);
  x.fillStyle = '#111'; x.font = `bold 64px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(name, 256, 56, 480);
  x.font = `bold 22px ${FONT}`; x.fillStyle = '#333'; x.fillText(en, 256, 142, 480);
  x.strokeStyle = '#555'; x.lineWidth = 6; x.strokeRect(3, 3, 506, 154);
  return toTex(c, { repeat: [1, 1] });
}

export function finishBannerTex() {
  return memo('finish', () => {
    const c = canvas(1024, 128), x = c.getContext('2d');
    for (let i = 0; i < 64; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 16, j * 16, 16, 16); }
    x.fillStyle = 'rgba(200,0,20,0.92)'; x.fillRect(300, 14, 424, 100);
    x.fillStyle = '#fff'; x.font = `900 72px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('決 勝 線', 512, 66);
    return toTex(c, { repeat: [1, 1] });
  });
}
export function checkerTex() {
  return memo('checker', () => {
    const c = canvas(64, 64), x = c.getContext('2d');
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 16, j * 16, 16, 16); }
    const t = toTex(c); t.magFilter = THREE.NearestFilter; return t;
  });
}
export function crowdTex() {
  return memo('crowd', () => {
    const c = canvas(512, 128), x = c.getContext('2d'), r = new RNG(77);
    x.fillStyle = '#5a5f66'; x.fillRect(0, 0, 512, 128);
    for (let i = 0; i < 900; i++) {
      const px = r.range(0, 512), py = r.range(4, 124);
      x.fillStyle = r.pick(['#e33', '#36c', '#fd3', '#fff', '#333', '#6c4', '#f8a', '#f93', '#99a', '#224']);
      x.fillRect(px, py, 5, 7);
      x.fillStyle = r.pick(['#f1c9a5', '#e0b08c', '#c68e6a', '#2b2b2b']); x.fillRect(px + 0.5, py - 4, 4, 4);
    }
    return toTex(c);
  });
}

// 車番プレート（枠色）
export function numberTex(num, waku) {
  return memo(`num${num}-${waku.color}`, () => {
    const c = canvas(256, 256), x = c.getContext('2d');
    x.fillStyle = waku.color; x.beginPath(); x.roundRect(8, 8, 240, 240, 36); x.fill();
    x.lineWidth = 12; x.strokeStyle = waku.text === '#111' ? '#333' : '#fff'; x.stroke();
    x.fillStyle = waku.text; x.font = `900 170px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(String(num), 128, 140);
    return toTex(c, { repeat: [1, 1] });
  });
}
export function headmarkTex(num, waku, name) {
  const c = canvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.beginPath(); x.arc(128, 128, 124, 0, 7); x.fill();
  x.fillStyle = waku.color; x.beginPath(); x.arc(128, 128, 112, 0, 7); x.fill();
  x.fillStyle = waku.text; x.font = `900 120px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(num), 128, 118);
  x.font = `bold 26px ${FONT}`; x.fillText(name.slice(0, 7), 128, 200, 200);
  return toTex(c, { repeat: [1, 1] });
}
