// 電車の3Dモデル（車体断面の押し出し＋先頭形状・台車・パンタグラフ等）
import * as THREE from '../vendor/three.module.js?v=20261212-card';
import { mergeGeometries, boxAt } from './geom.js?v=20261212-card';
import { numberTex, headmarkTex, FONT, toTex } from './textures.js?v=20261212-card';
import { CAR_LEN, CAR_GAP, N_CARS } from './sim.js?v=20261212-card';

const FLOOR = 1.15;
export const RAIL_TOP = 0.62;
// 右半分の断面（下→屋根中央）
const HALF = [[1.3, 1.15], [1.42, 1.32], [1.47, 1.7], [1.48, 2.4], [1.47, 3.2], [1.42, 3.55], [1.3, 3.78], [1.05, 3.95], [0.6, 4.05], [0, 4.08]];
const RING = [...HALF.map(([x, y]) => [-x, y]), ...HALF.slice(0, -1).reverse()];
// 周長パラメータ v
const RING_V = (() => {
  const acc = [0];
  for (let i = 1; i < RING.length; i++) acc.push(acc[i - 1] + Math.hypot(RING[i][0] - RING[i - 1][0], RING[i][1] - RING[i - 1][1]));
  const L = acc[acc.length - 1];
  return acc.map((a) => a / L);
})();
// 左側面の高さ y → v
function vOfY(y) {
  for (let i = 1; i < HALF.length; i++) {
    const y0 = HALF[i - 1][1], y1 = HALF[i][1];
    if (y <= y1) { const t = (y - y0) / (y1 - y0 || 1); return RING_V[i - 1] + (RING_V[i] - RING_V[i - 1]) * Math.max(0, t); }
  }
  return 0.5;
}

const NOSE = {
  shinkansen: { len: 7.5, sx: (t) => 1 - 0.78 * Math.pow(t, 2.2), sy: (t) => 1 - 0.8 * Math.pow(t, 1.5) },
  limited: { len: 3.4, sx: (t) => 1 - 0.22 * t * t, sy: (t) => 1 - 0.42 * Math.pow(t, 1.4) },
  retro: { len: 1.6, sx: (t) => 1 - 0.25 * t * t, sy: (t) => 1 - 0.18 * t * t },
  commuter: { len: 0.4, sx: (t) => 1 - 0.03 * t, sy: (t) => 1 - 0.015 * t },
  metro: { len: 0.4, sx: (t) => 1 - 0.03 * t, sy: (t) => 1 - 0.015 * t },
};

function bodyGeometry(len, noseType) {
  const nose = noseType ? NOSE[noseType] : null;
  const zs = [];
  const z0 = -len / 2, z1 = len / 2;
  if (!nose) { zs.push([z0, 1, 1], [z1, 1, 1]); }
  else {
    const zn = z1 - nose.len;
    zs.push([z0, 1, 1], [zn, 1, 1]);
    const N = noseType === 'shinkansen' ? 18 : 8;
    for (let i = 1; i <= N; i++) { const t = i / N; zs.push([zn + nose.len * t, nose.sx(t), nose.sy(t)]); }
  }
  const m = RING.length;
  const pos = [], uv = [], idx = [];
  for (const [z, sx, sy] of zs) {
    RING.forEach(([x, y], j) => {
      pos.push(x * sx, FLOOR + (y - FLOOR) * sy, z);
      uv.push((z - z0) / len, RING_V[j]);
    });
  }
  for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < m - 1; j++) {
    const a = i * m + j, b = (i + 1) * m + j, c = (i + 1) * m + j + 1, d = i * m + j + 1;
    idx.push(a, b, d, b, c, d);
  }
  // 底面
  for (let i = 0; i < zs.length - 1; i++) { const a = i * m, b = (i + 1) * m, c = (i + 1) * m + m - 1, d = i * m + m - 1; idx.push(a, d, b, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const last = zs[zs.length - 1];
  return { g, tip: last };
}

function capGeometry(z, sx, sy, facing) {
  const shape = new THREE.Shape(RING.map(([x, y]) => new THREE.Vector2(x * sx, FLOOR + (y - FLOOR) * sy)));
  const g = new THREE.ShapeGeometry(shape);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) / sx + 1.5) / 3, (p.getY(i) - FLOOR) / (3.0 * sy));
  if (facing < 0) g.rotateY(Math.PI);
  g.translate(0, 0, z);
  return g;
}

// 側面テクスチャ
function paintSide(ctx, W, H, def, role, lit) {
  const len = role === 'lead' ? CAR_LEN : CAR_LEN;
  const nose = role === 'lead' ? NOSE[def.type].len : 0;
  const Y = (y) => vOfY(y);
  const zToU = (z) => (z + len / 2) / len * W;
  const paintHalf = (flip) => {
    const py = (v) => (flip ? v * H : (1 - v) * H) ; // flip=右側(v:1→0.5)
    const band = (y0, y1, color, u0 = 0, u1 = W) => {
      const a = py(flip ? 1 - Y(y0) : Y(y0)), b = py(flip ? 1 - Y(y1) : Y(y1));
      ctx.fillStyle = color; ctx.fillRect(u0, Math.min(a, b), u1 - u0, Math.abs(b - a));
    };
    const rect = (z0, z1, y0, y1, color) => band(y0, y1, color, zToU(z0), zToU(z1));
    const bodyEnd = len / 2 - nose;
    const t = def.type;
    if (!lit) {
      band(1.0, 4.2, def.body);
      band(3.72, 4.2, def.roof);
      band(1.0, 1.32, '#3a3d40');
    }
    const winColor = lit ? '#ffe9b8' : '#1d2a36';
    const winRow = (y0, y1, pitch, w, start, end, pillar = false) => {
      if (pillar) { rect(start, end, y0, y1, winColor); if (!lit) for (let z = start; z < end; z += pitch) rect(z, z + 0.12, y0, y1, '#555'); return; }
      for (let z = start; z + w <= end; z += pitch) rect(z, z + w, y0, y1, winColor);
    };
    if (t === 'shinkansen') {
      if (!lit) { band(3.25, 3.72, def.roof); band(2.05, 2.3, def.stripe); band(1.9, 2.0, def.stripe2); }
      winRow(2.45, 2.95, 1.05, 0.62, -len / 2 + 1.2, bodyEnd - 1.0);
      if (role === 'lead' && !lit) {
        // 運転台窓
        const zc = len / 2 - nose * 0.55;
        rect(zc - 1.1, zc + 0.9, 3.15, 3.85, '#0e141a');
      }
    } else if (t === 'limited') {
      if (!lit) { band(1.75, 2.08, def.stripe); band(1.62, 1.7, def.stripe2); band(3.3, 3.42, def.stripe); }
      winRow(2.3, 3.12, 1.6, 1.6, -len / 2 + 1.6, bodyEnd - 1.4, true);
      if (!lit) { rect(-len / 2 + 0.3, -len / 2 + 1.3, 1.35, 3.25, '#c9cdd1'); rect(-len / 2 + 0.33, -len / 2 + 1.27, 2.4, 3.1, '#26323d'); }
      if (role === 'lead' && !lit) rect(len / 2 - nose - 0.3, len / 2 - nose * 0.2, 2.6, 3.6, '#0e141a');
    } else if (t === 'retro') {
      if (!lit) { band(1.0, 2.15, def.stripe); band(2.15, 2.25, def.stripe2 === def.stripe ? '#f5ecd2' : def.stripe2); band(3.45, 3.55, def.stripe); }
      winRow(2.4, 3.2, 1.25, 0.9, -len / 2 + 1.3, bodyEnd - 1.0);
      if (!lit) for (const zc of [-len / 2 + 0.9, bodyEnd - 0.7]) rect(zc - 0.45, zc + 0.45, 1.3, 3.3, '#6b5b45');
    } else {
      // 通勤・地下鉄：4扉
      if (!lit) { band(3.3, 3.55, def.stripe); if (t === 'metro') { band(1.55, 1.75, def.stripe2); } else band(1.6, 1.75, def.stripe2); }
      const doors = [-7.2, -2.4, 2.4, 7.2];
      if (!lit) for (const dz of doors) { rect(dz - 0.68, dz + 0.68, 1.2, 3.25, t === 'metro' ? '#b8bdc2' : '#aeb4b8'); rect(dz - 0.6, dz - 0.04, 2.3, 3.05, '#22303c'); rect(dz + 0.04, dz + 0.6, 2.3, 3.05, '#22303c'); }
      else for (const dz of doors) { rect(dz - 0.6, dz - 0.04, 2.3, 3.05, winColor); rect(dz + 0.04, dz + 0.6, 2.3, 3.05, winColor); }
      for (let i = 0; i < doors.length - 1; i++) rect(doors[i] + 1.0, doors[i + 1] - 1.0, 2.25, 3.1, winColor);
      rect(-len / 2 + 0.5, doors[0] - 1.0, 2.25, 3.1, winColor);
      rect(doors[3] + 1.0, len / 2 - (role === 'lead' ? 2.2 : 0.5), 2.25, 3.1, winColor);
      if (role === 'lead' && !lit) rect(len / 2 - 1.6, len / 2 - 0.6, 2.25, 3.1, '#1d2a36');
    }
    if (!lit) {
      // 雨どい・汚れ
      band(3.66, 3.7, 'rgba(0,0,0,0.25)');
      const grd = ctx.createLinearGradient(0, py(flip ? 1 - Y(1.0) : Y(1.0)), 0, py(flip ? 1 - Y(1.6) : Y(1.6)));
      grd.addColorStop(0, 'rgba(40,30,20,0.35)'); grd.addColorStop(1, 'rgba(40,30,20,0)');
      ctx.fillStyle = grd; ctx.fillRect(0, Math.min(py(flip ? 1 - Y(1.0) : Y(1.0)), py(flip ? 1 - Y(1.6) : Y(1.6))), W, Math.abs(py(Y(1.6)) - py(Y(1.0))));
    }
  };
  paintHalf(false); paintHalf(true);
}

function bodyTextures(def, role) {
  const W = 1024, H = 512;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = def.roof; x.fillRect(0, 0, W, H);
  paintSide(x, W, H, def, role, false);
  const e = document.createElement('canvas'); e.width = W; e.height = H;
  const ex = e.getContext('2d'); ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
  paintSide(ex, W, H, def, role, true);
  const map = toTex(c), em = toTex(e);
  map.wrapS = map.wrapT = em.wrapS = em.wrapT = THREE.ClampToEdgeWrapping;
  return { map, em };
}

function frontTexture(def, num, waku) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  const Y = (y) => 256 - ((y - FLOOR) / 3.0) * 256;
  x.fillStyle = def.body; x.fillRect(0, 0, 256, 256);
  x.fillStyle = def.roof; x.fillRect(0, 0, 256, Y(3.75));
  x.fillStyle = def.stripe; x.fillRect(0, Y(1.95), 256, Y(1.7) - Y(1.95));
  if (def.type === 'metro') { x.fillStyle = '#111'; x.fillRect(20, Y(3.6), 216, Y(2.35) - Y(3.6)); x.fillStyle = def.body; x.fillRect(150, Y(3.6), 14, Y(1.3) - Y(3.6)); }
  else { x.fillStyle = '#121820'; x.beginPath(); x.roundRect(18, Y(3.65), 220, Y(2.4) - Y(3.65), 12); x.fill(); }
  // 行先表示
  x.fillStyle = '#000'; x.fillRect(60, Y(3.62), 136, 22);
  x.fillStyle = '#ff9a1f'; x.font = `bold 18px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('競電 ' + num + '番', 128, Y(3.62) + 11);
  x.fillStyle = 'rgba(255,255,255,0.15)'; x.fillRect(22, Y(3.6), 100, 30);
  x.fillStyle = '#ddd'; x.fillRect(0, Y(1.35), 256, 6);
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

const shared = {};
function sharedMats() {
  if (shared.dark) return shared;
  shared.dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.8, metalness: 0.3 });
  shared.metal = new THREE.MeshStandardMaterial({ color: 0x8c9096, roughness: 0.35, metalness: 0.85 });
  shared.head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d0, emissiveIntensity: 2.2 });
  shared.tail = new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff1010, emissiveIntensity: 2.0 });
  // 台車・床下・連結部
  const parts = [];
  for (const zb of [-(CAR_LEN / 2 - 3.2), CAR_LEN / 2 - 3.2]) {
    parts.push(boxAt(2.1, 0.35, 2.6, 0, 0.62, zb));
    parts.push(boxAt(0.2, 0.5, 3.0, 1.0, 0.55, zb), boxAt(0.2, 0.5, 3.0, -1.0, 0.55, zb));
  }
  parts.push(boxAt(2.2, 0.55, 3.2, 0, 0.88, -1.5), boxAt(2.0, 0.45, 2.4, 0, 0.9, 2.6), boxAt(1.6, 0.4, 1.5, 0.2, 0.92, -4.8), boxAt(1.5, 0.35, 1.2, -0.3, 0.92, 4.9));
  parts.push(boxAt(1.2, 2.3, 0.9, 0, 2.45, -CAR_LEN / 2 - 0.35));
  shared.underGeo = mergeGeometries(parts);
  const wheels = [];
  for (const zb of [-(CAR_LEN / 2 - 3.2), CAR_LEN / 2 - 3.2]) for (const dz of [-1.05, 1.05]) for (const x of [-0.76, 0.76]) {
    const w = new THREE.CylinderGeometry(0.43, 0.43, 0.14, 14); w.rotateZ(Math.PI / 2); w.translate(x, 0.43, zb + dz);
    wheels.push(w);
    const ax = new THREE.CylinderGeometry(0.07, 0.07, 1.5, 6); ax.rotateZ(Math.PI / 2); ax.translate(0, 0.43, zb + dz); wheels.push(ax);
  }
  shared.wheelGeo = mergeGeometries(wheels);
  // パンタグラフ（シングルアーム）
  const pan = [];
  pan.push(boxAt(1.6, 0.18, 1.4, 0, 4.15, 0));
  const arm1 = new THREE.BoxGeometry(0.08, 0.08, 2.0); arm1.rotateX(-0.55); arm1.translate(0, 4.65, -0.6); pan.push(arm1);
  const arm2 = new THREE.BoxGeometry(0.06, 0.06, 1.9); arm2.rotateX(0.62); arm2.translate(0, 5.35, -0.55); pan.push(arm2);
  pan.push(boxAt(1.7, 0.07, 0.18, 0, 5.75, 0.05));
  for (const x of [-0.5, 0.5]) pan.push(boxAt(0.14, 0.22, 0.14, x, 4.32, 0.3));
  shared.panGeo = mergeGeometries(pan);
  // 屋根上機器（クーラー）
  shared.acGeo = mergeGeometries([boxAt(1.7, 0.42, 3.0, 0, 4.2, -5), boxAt(1.7, 0.42, 3.0, 0, 4.2, 5)]);
  return shared;
}

export class TrainView {
  constructor(entrant, waku) {
    const def = entrant.def;
    this.e = entrant;
    this.group = new THREE.Group();
    this.cars = [];
    const S = sharedMats();
    const leadTex = bodyTextures(def, 'lead');
    const midTex = bodyTextures(def, 'mid');
    const mk = (tex) => new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.em, emissive: 0xffe6b0, emissiveIntensity: 0.25, roughness: 0.38, metalness: def.type === 'commuter' || def.type === 'metro' ? 0.55 : 0.25 });
    this.bodyMats = [mk(leadTex), mk(midTex)];
    this.nightK = 0.25;
    this.headMat = S.head.clone();
    this.cabMat = new THREE.MeshStandardMaterial({ color: 0xfff1c4, emissive: 0xffe2a0, emissiveIntensity: 0.6, transparent: true, opacity: 0.85, roughness: 0.3 });
    const frontMat = new THREE.MeshStandardMaterial({ map: frontTexture(def, entrant.num, waku), roughness: 0.35, metalness: 0.3 });
    const capMat = new THREE.MeshStandardMaterial({ color: def.body, roughness: 0.5 });
    const numMat = new THREE.MeshBasicMaterial({ map: numberTex(entrant.num, waku), transparent: true });
    const hmMat = new THREE.MeshBasicMaterial({ map: headmarkTex(entrant.num, waku, def.name), transparent: true });
    const leadBody = bodyGeometry(CAR_LEN, def.type);
    const midBody = bodyGeometry(CAR_LEN, null);
    const flatFront = def.type === 'commuter' || def.type === 'metro';
    for (let i = 0; i < N_CARS; i++) {
      const role = i === 0 || i === N_CARS - 1 ? 'lead' : 'mid';
      const car = new THREE.Group();
      const inner = new THREE.Group(); // 最後尾は180度回転
      car.add(inner);
      if (i === N_CARS - 1) inner.rotation.y = Math.PI;
      const body = new THREE.Mesh(role === 'lead' ? leadBody.g : midBody.g, role === 'lead' ? this.bodyMats[0] : this.bodyMats[1]);
      body.castShadow = true; body.receiveShadow = true;
      inner.add(body);
      // 端面
      inner.add(new THREE.Mesh(capGeometry(-CAR_LEN / 2, 1, 1, -1), capMat));
      if (role === 'lead') {
        const [tz, tsx, tsy] = leadBody.tip;
        inner.add(new THREE.Mesh(capGeometry(tz, tsx, tsy, 1), flatFront ? frontMat : capMat));
        // 前照灯
        const isLeadCar = i === 0;
        const lm = isLeadCar ? this.headMat : S.tail;
        const nose = NOSE[def.type];
        let lz, ly, lx;
        if (def.type === 'shinkansen') { const t = 0.72; lz = CAR_LEN / 2 - nose.len * (1 - t); ly = FLOOR + 0.55 * nose.sy(t) + 0.15; lx = 1.2 * nose.sx(t); }
        else if (def.type === 'limited') { lz = CAR_LEN / 2 - 0.35; ly = 1.9; lx = 1.0; }
        else { lz = tz + 0.03; ly = 1.85; lx = 1.0; }
        for (const sx of [-1, 1]) {
          const l = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.25), lm);
          l.position.set(sx * lx, ly, lz);
          inner.add(l);
        }
        // ヘッドマーク
        const hm = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), hmMat);
        if (def.type === 'shinkansen') { hm.position.set(0, FLOOR + 1.0 * nose.sy(0.55) + 0.25, CAR_LEN / 2 - nose.len * 0.42); hm.rotation.x = -0.9; hm.scale.setScalar(0.8); }
        else if (def.type === 'limited') { hm.position.set(0, 2.15, CAR_LEN / 2 - 0.02); hm.rotation.x = -0.15; }
        else hm.position.set(0, 2.0, tz + 0.04);
        if (isLeadCar) inner.add(hm);
        if (isLeadCar) {
          const cab = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.7), this.cabMat);
          if (def.type === 'shinkansen') { cab.position.set(0, 3.15, CAR_LEN / 2 - nose.len * 0.48); cab.rotation.x = -0.55; }
          else if (def.type === 'limited') cab.position.set(0, 3.15, CAR_LEN / 2 - 0.01);
          else cab.position.set(0, 3.05, tz + 0.05);
          inner.add(cab);
          this.leadInner = inner;
          this.lampZ = lz;
          this.lampY = ly;
        }
        // 側面の車番
        for (const sx of [-1, 1]) {
          const p = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), numMat);
          p.position.set(sx * 1.5, 2.7, CAR_LEN / 2 - nose.len - (flatFront ? 2.9 : 1.6));
          p.rotation.y = sx * Math.PI / 2;
          inner.add(p);
        }
        // スカート
        const sk = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.55, 0.3), S.dark);
        sk.position.set(0, 0.85, tz - (def.type === 'shinkansen' ? 0.6 : 0.2));
        inner.add(sk);
      }
      // 屋根の車番（俯瞰用）
      const rn = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), numMat);
      rn.rotation.x = -Math.PI / 2; rn.position.set(0, 4.11, 0);
      inner.add(rn);
      const under = new THREE.Mesh(S.underGeo, S.dark); under.castShadow = true; inner.add(under);
      inner.add(new THREE.Mesh(S.wheelGeo, S.metal));
      if (i === 1) inner.add(new THREE.Mesh(S.panGeo, S.metal));
      else if (def.type === 'commuter' || def.type === 'metro') inner.add(new THREE.Mesh(S.acGeo, capMat));
      this.group.add(car);
      this.cars.push(car);
    }
    this._a = {}; this._b = {};
    this._m = new THREE.Matrix4();
    this._fwd = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0); this._right = new THREE.Vector3();
  }

  setNight(k) {
    this.nightK = k;
    for (const m of this.bodyMats) m.emissiveIntensity = k;
  }

  // 前照灯：常時点灯、トンネルではさらに明るく。cone=光束、spot=実ライト（近い編成のみ）
  setupLights(scene) {
    if (this.spot || !this.leadInner) return;
    this.fill = new THREE.PointLight(0xffe6b8, 0, 28, 1.6);
    this.fill.position.set(0, 3.2, 2);
    this.leadInner.add(this.fill);

    this.spot = new THREE.SpotLight(0xfff3d0, 0, 110, 0.42, 0.45, 1.1);
    this.spotTarget = new THREE.Object3D();
    this.spotTarget.position.set(0, 0.4, (this.lampZ || 9) + 48);
    this.spot.position.set(0, (this.lampY || 1.9) + 0.1, (this.lampZ || 9) + 0.3);
    this.leadInner.add(this.spot);
    this.leadInner.add(this.spotTarget);
    this.spot.target = this.spotTarget;
    this.scene = scene;
  }

  setHeadlights(tunnelK, useSpot) {
    const k = Math.max(0, Math.min(1, tunnelK));
    if (this.headMat) this.headMat.emissiveIntensity = 2.4 + 3.2 * k;
    if (this.cabMat) this.cabMat.emissiveIntensity = 0.55 + 2.4 * k;
    const win = Math.max(this.nightK || 0, 0.35) + 1.15 * k;
    for (const m of this.bodyMats) m.emissiveIntensity = win;
    if (this.fill) {
      this.fill.intensity = useSpot ? (6 + 22 * k) : (1.2 + 4 * k);
      this.fill.visible = true;
    }
    if (this.spot) {
      this.spot.intensity = useSpot ? (40 + 120 * k) : 0;
      this.spot.visible = !!useSpot;
    }
  }

  update(track, sim, tr) {
    const pitch = CAR_LEN + CAR_GAP;
    for (let i = 0; i < this.cars.length; i++) {
      const sF = tr.s - i * pitch - 3.2;
      const sR = sF - (CAR_LEN - 6.4);
      const a = track.pos(sF, sim.offsetAt(tr, sF), this._a);
      const b = track.pos(sR, sim.offsetAt(tr, sR), this._b);
      const car = this.cars[i];
      car.position.set((a.x + b.x) / 2, RAIL_TOP, (a.z + b.z) / 2);
      this._fwd.set(a.x - b.x, 0, a.z - b.z).normalize();
      this._right.crossVectors(this._up, this._fwd);
      this._m.makeBasis(this._right, this._up, this._fwd);
      car.quaternion.setFromRotationMatrix(this._m);
    }
  }
}
