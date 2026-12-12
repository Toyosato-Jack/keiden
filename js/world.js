// 3Dワールド構築：空・地形・線路・架線・駅・トンネル・街並み
import * as THREE from '../vendor/three.module.js?v=20261212-card';
import { extrudeAlong, mergeGeometries, colorize, boxAt, gableRoof, boxWorldUV } from './geom.js?v=20261212-card';
import * as TX from './textures.js?v=20261212-card';
import { buildSpectators } from './spectators.js?v=20261212-card';
import { LANES, TAPER, XOVER } from './track.js?v=20261212-card';
import { RNG, makeNoise2D, smoothstep, clamp } from './rng.js?v=20261212-card';

export const THEMES = {
  office: { sky: ['#1b2a57', '#e9875a', '#ffcf9e'], fog: '#c98f72', fogDensity: 0.00042, sun: { color: '#ffb07a', intensity: 2.4, dir: [-0.8, 0.28, 0.5] }, hemi: ['#a7b6e6', '#3b3330', 0.75], night: 0.95, trainNight: 0.75, exposure: 1.0 },
  residential: { sky: ['#2f74cc', '#9fcdf2', '#e8f4ff'], fog: '#cfe2f2', fogDensity: 0.00034, sun: { color: '#fff3e0', intensity: 3.1, dir: [0.45, 0.8, 0.35] }, hemi: ['#bcd8ff', '#5b6b3a', 0.95], night: 0.06, trainNight: 0.12, exposure: 1.0 },
  tunnel: { sky: ['#52626f', '#9eabb6', '#cfd5da'], fog: '#aab4bd', fogDensity: 0.0006, sun: { color: '#eef0ff', intensity: 1.9, dir: [0.3, 0.85, -0.25] }, hemi: ['#c8d0da', '#465638', 1.15], night: 0.2, trainNight: 0.45, exposure: 1.05 },
  country: { sky: ['#3f86d4', '#ffd39a', '#ffe9c8'], fog: '#efd2a8', fogDensity: 0.00036, sun: { color: '#ffd29a', intensity: 2.9, dir: [-0.65, 0.42, -0.5] }, hemi: ['#ffe4c4', '#6b6a3a', 0.85], night: 0.1, trainNight: 0.2, exposure: 1.0 },
};

class Clearance {
  constructor(track) {
    this.track = track;
    this.cell = 50;
    this.map = new Map();
    for (let s = 0; s < track.L; s += 4) {
      const p = track.sample(s);
      const zi = track.zoneAt(s);
      const c = zi ? 40 : 24;
      const k = this.key(Math.floor(p.x / this.cell), Math.floor(p.z / this.cell));
      if (!this.map.has(k)) this.map.set(k, []);
      this.map.get(k).push([p.x, p.z, c]);
    }
    this.reserved = [];
  }
  key(i, j) { return i * 100000 + j; }
  dist(x, z, R = 150) {
    const ci = Math.floor(x / this.cell), cj = Math.floor(z / this.cell), n = Math.ceil(R / this.cell);
    let best = R, bestC = 24;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const a = this.map.get(this.key(ci + i, cj + j));
      if (!a) continue;
      for (const [px, pz, c] of a) { const d = Math.hypot(px - x, pz - z); if (d - c < best - bestC) { best = d; bestC = c; } }
    }
    return { d: best, c: bestC };
  }
  ok(x, z, r) {
    for (const q of this.reserved) if (Math.hypot(q.x - x, q.z - z) < q.r + r) return false;
    const { d, c } = this.dist(x, z, 120);
    return d - c >= r;
  }
}

export function buildWorld(scene, track, course) {
  const th = THEMES[course.theme];
  const rng = new RNG(course.id.length * 7919 + 17);
  const noise = makeNoise2D(course.id.charCodeAt(0) * 31 + 5);
  const W = { theme: th, objects: [], tunnelLamps: null };
  const clr = new Clearance(track);
  W.clearance = clr;
  const add = (o) => { scene.add(o); W.objects.push(o); return o; };

  // 空
  const skyGeo = new THREE.SphereGeometry(5000, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(th.sky[0]) }, mid: { value: new THREE.Color(th.sky[1]) }, bot: { value: new THREE.Color(th.sky[2]) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : mix(mid, bot, smoothstep(0.0, -0.2, h)); c = mix(c, bot, smoothstep(0.08, 0.0, abs(h)) * 0.6); gl_FragColor = vec4(c, 1.0); }',
  });
  W.sky = add(new THREE.Mesh(skyGeo, skyMat));
  // 太陽
  const sunDir = new THREE.Vector3(...th.sun.dir).normalize();
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(120, 32), new THREE.MeshBasicMaterial({ color: th.sun.color, fog: false, transparent: true, opacity: 0.9 }));
  sunDisc.position.copy(sunDir.clone().multiplyScalar(4600)); sunDisc.lookAt(0, 0, 0);
  W.sunDisc = add(sunDisc);
  scene.fog = new THREE.FogExp2(th.fog, th.fogDensity);
  scene.background = new THREE.Color(th.fog);

  // ライト
  const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]);
  W.hemi = add(hemi); W.hemiBase = th.hemi[2];
  const sun = new THREE.DirectionalLight(th.sun.color, th.sun.intensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -140; sc.right = 140; sc.top = 140; sc.bottom = -140; sc.near = 10; sc.far = 900;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.4;
  add(sun); add(sun.target);
  W.sun = sun; W.sunBase = th.sun.intensity; W.sunDir = sunDir;

  // 地面
  buildGround(W, add, track, course, clr, noise, rng);
  buildTrack(W, add, track);
  buildCatenary(W, add, track);
  buildStations(W, add, track, course, clr, rng);
  buildTunnels(W, add, track, course);
  buildStartFinish(W, add, track, clr);
  buildSpectators(W, add, track);
  if (course.theme === 'office') buildOffice(W, add, track, clr, noise, rng);
  if (course.theme === 'residential') buildResidential(W, add, track, clr, noise, rng);
  if (course.theme === 'tunnel') buildForest(W, add, track, clr, rng, 4200, true);
  if (course.theme === 'country') buildCountry(W, add, track, clr, noise, rng);

  W.update = (focus) => {
    W.updateCrowd && W.updateCrowd();
    sun.position.set(focus.x + sunDir.x * 400, sunDir.y * 400, focus.z + sunDir.z * 400);
    sun.target.position.set(focus.x, 0, focus.z);
    W.sky.position.set(focus.x, 0, focus.z);
    sunDisc.position.set(focus.x + sunDir.x * 4600, sunDir.y * 4600, focus.z + sunDir.z * 4600);
  };
  const tunnelLights = [];
  if (track.tunnels.length) {
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight(0xffd9a0, 0, 55, 1.4);
      pl.visible = false;
      add(pl);
      tunnelLights.push(pl);
    }
  }
  W.tunnelLights = tunnelLights;
  W.setTunnel = (k) => {
    // 真っ暗にしない：照明を少し残し、壁灯のポイントライトで補う
    hemi.intensity = W.hemiBase * (1 - 0.22 * k) + 0.35 * k;
    sun.intensity = W.sunBase * (1 - 0.35 * k);
  };
  W.updateTunnelLights = (focus, tunnelK) => {
    if (!tunnelLights.length) return;
    const on = tunnelK > 0.05;
    for (const pl of tunnelLights) { pl.visible = on; pl.intensity = on ? 46 * tunnelK : 0; }
    if (!on || !focus) return;
    // カメラ付近の線路に沿って前後に配置
    let bestS = 0, bestD = Infinity;
    for (let s = 0; s < track.L; s += 12) {
      const p = track.sample(s);
      const d = (p.x - focus.x) ** 2 + (p.z - focus.z) ** 2;
      if (d < bestD) { bestD = d; bestS = s; }
    }
    const offs = [-36, -12, 14, 40];
    tunnelLights.forEach((pl, i) => {
      const p = track.pos(bestS + offs[i], i % 2 ? 3.2 : -3.2);
      pl.position.set(p.x, 4.4, p.z);
    });
  };
  W.dispose = () => {
    for (const o of W.objects) {
      scene.remove(o);
      o.traverse?.((m) => { if (m.geometry) m.geometry.dispose(); if (m.material) { const ms = Array.isArray(m.material) ? m.material : [m.material]; ms.forEach((x) => x.dispose()); } });
    }
  };
  return W;
}

function mat(opts) { return new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...opts }); }

// ─── 地面・地形 ───────────────────────────
function buildGround(W, add, track, course, clr, noise, rng) {
  const theme = course.theme;
  if (theme === 'office' || theme === 'residential') {
    const tile = theme === 'office' ? 60 : 50;
    const tex = theme === 'office' ? TX.cityGroundTex() : TX.townGroundTex();
    tex.repeat.set(4000 / tile, 4000 / tile);
    const g = new THREE.PlaneGeometry(4000, 4000); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat({ map: tex }));
    m.receiveShadow = true; add(m);
    // 遠景
    if (theme === 'residential') buildFarMountains(add, noise, 1500, 2600, 160, '#7d93a3');
    return;
  }
  // 地形（山・田園）
  const size = 3800, seg = 190;
  const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const cA = new THREE.Color(theme === 'tunnel' ? '#4f6d36' : '#8a9a48'), cB = new THREE.Color(theme === 'tunnel' ? '#2f4a26' : '#5e7a36'), cR = new THREE.Color('#77736a'), cF = new THREE.Color(theme === 'tunnel' ? '#6d8a45' : '#c4a95a');
  const H = (x, z) => {
    const { d } = clr.dist(x, z, 160);
    let h;
    if (theme === 'tunnel') {
      const n = noise.fbm(x / 520, z / 520, 5) * 0.5 + 0.5;
      h = Math.pow(n, 1.4) * 260 + noise(x / 90, z / 90) * 8;
      h *= smoothstep((d - 28) / 110);
    } else {
      const r = Math.hypot(x, z);
      h = smoothstep((r - 1250) / 600) * (noise.fbm(x / 400, z / 400, 4) * 0.5 + 0.6) * 320;
      h += smoothstep((d - 40) / 300) * (noise.fbm(x / 250 + 9, z / 250, 3)) * 6;
      h *= smoothstep((d - 26) / 80);
    }
    return Math.max(h, -0.5);
  };
  W.heightAt = H;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const h = H(x, z);
    p.setY(i, h - 0.05);
    const t = clamp(h / 120, 0, 1);
    const c = h < 3 ? cF.clone() : cA.clone().lerp(cB, t);
    if (h > 140 || (theme === 'tunnel' && noise(x / 40, z / 40) > 0.35 && h > 40)) c.lerp(cR, 0.6);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const tex = theme === 'country' ? TX.paddyTex() : TX.mountainTex();
  tex.repeat.set(size / (theme === 'country' ? 140 : 30), size / (theme === 'country' ? 140 : 30));
  const m = new THREE.Mesh(g, mat({ map: tex, vertexColors: true }));
  m.receiveShadow = true;
  add(m);
}

function buildFarMountains(add, noise, r0, r1, hmax, color) {
  const g = new THREE.RingGeometry(r0, r1, 128, 6); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
    const t = (r - r0) / (r1 - r0);
    p.setY(i, Math.sin(t * Math.PI) * hmax * (0.5 + 0.5 * (noise.fbm(x / 300, z / 300, 3) + 0.5)));
  }
  g.computeVertexNormals();
  add(new THREE.Mesh(g, mat({ color, flatShading: true })));
}

// ─── 線路 ───────────────────────────
function lanePaths(track) {
  // 返り値：[{s0, s1, off(s)}]
  const paths = [];
  for (const o of [LANES[1], LANES[2]]) paths.push({ s0: 0, s1: track.L, off: () => o, main: true });
  for (const z of track.zones) {
    for (const side of [-1, 1]) paths.push({ s0: z.a, s1: z.b, off: (s) => track.sidingOffset(side, track.mod(s - z.a), z.len) });
  }
  for (const xp of track.xpoints) {
    for (const [o0, o1] of [[LANES[1], LANES[2]], [LANES[2], LANES[1]]]) {
      paths.push({ s0: xp.s, s1: xp.s + XOVER, off: (s) => o0 + (o1 - o0) * smoothstep((s - xp.s) / XOVER), xover: true });
    }
  }
  return paths;
}

function buildTrack(W, add, track) {
  // バラスト
  const ballast = extrudeAlong(track, 0, track.L, 3, (s) => { const [l, r] = track.edges(s); return [[l - 1.6, 0.0], [l, 0.32], [r, 0.32], [r + 1.6, 0.0]]; }, { uScale: 5, vScale: 5 });
  const bm = new THREE.Mesh(ballast, mat({ map: TX.gravelTex(), color: '#bdb6ab' }));
  bm.receiveShadow = true; add(bm);
  const paths = lanePaths(track);
  // レール
  const rails = [];
  const G = 0.5335;
  for (const p of paths) {
    for (const side of [-1, 1]) {
      rails.push(extrudeAlong(track, p.s0, p.s1, p.xover ? 1 : 2, (s) => {
        const o = p.off(s) + side * G;
        return [[o - 0.07, 0.45], [o - 0.035, 0.5], [o - 0.035, 0.58], [o - 0.04, 0.62], [o + 0.04, 0.62], [o + 0.035, 0.58], [o + 0.035, 0.5], [o + 0.07, 0.45]];
      }));
    }
  }
  const rm = new THREE.Mesh(mergeGeometries(rails), new THREE.MeshStandardMaterial({ color: 0xa4a7ab, metalness: 0.85, roughness: 0.32 }));
  rm.receiveShadow = true; add(rm);
  // 枕木
  const items = [];
  const tmp = {};
  for (const p of paths) {
    if (p.xover) continue;
    for (let s = p.s0; s < p.s1; s += 0.75) {
      track.pos(s, p.off(s), tmp);
      items.push([tmp.x, tmp.z, Math.atan2(tmp.tx, tmp.tz)]);
    }
  }
  const sg = new THREE.BoxGeometry(2.3, 0.14, 0.24); sg.translate(0, 0.39, 0);
  const im = new THREE.InstancedMesh(sg, mat({ color: '#8f8c86', map: TX.concreteTex('#a29f98') }), items.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  items.forEach(([x, z, r], i) => { e.set(0, r, 0); q.setFromEuler(e); v.set(x, 0, z); m4.compose(v, q, one); im.setMatrixAt(i, m4); });
  im.receiveShadow = true;
  add(im);
  // 信号機（各駅出口）
  const sigParts = [], sigLamps = [];
  for (const z of track.zones) {
    for (const side of [-1, 1]) {
      const s = z.merge - 8;
      const o = track.sidingOffset(side, track.mod(s - z.a), z.len) + side * 2.3;
      track.pos(s, o, tmp);
      const ang = Math.atan2(tmp.tx, tmp.tz);
      const g1 = new THREE.CylinderGeometry(0.1, 0.12, 4.2, 6); g1.translate(0, 2.1, 0);
      const g2 = new THREE.BoxGeometry(0.5, 1.3, 0.3); g2.translate(0, 4.1, 0);
      for (const g of [g1, g2]) { g.rotateY(ang); g.translate(tmp.x, 0, tmp.z); sigParts.push(g); }
      const l = new THREE.SphereGeometry(0.13, 8, 6); l.translate(0, 4.45, -0.17); l.rotateY(ang); l.translate(tmp.x, 0, tmp.z); sigLamps.push(l);
    }
  }
  if (sigParts.length) {
    add(new THREE.Mesh(mergeGeometries(sigParts), mat({ color: '#2b2d30' })));
    add(new THREE.Mesh(mergeGeometries(sigLamps), new THREE.MeshStandardMaterial({ color: 0x20ff60, emissive: 0x20ff60, emissiveIntensity: 2 })));
  }
}

function buildCatenary(W, add, track) {
  const poles = [], beams = [];
  const tmp = {};
  for (let s = 0; s < track.L; s += 50) {
    if (track.inTunnel(s) || track.inTunnel(s + 10) || track.inTunnel(s - 10)) continue;
    const zi = track.zoneAt(s);
    let [l, r] = track.edges(s);
    if (zi) { l = -14.2; r = 14.2; } else { l -= 1.3; r += 1.3; }
    track.sample(s, tmp);
    const ang = Math.atan2(tmp.tx, tmp.tz);
    for (const o of [l, r]) poles.push([tmp.x + tmp.nx * o, tmp.z + tmp.nz * o, ang]);
    beams.push([tmp.x + tmp.nx * (l + r) / 2, tmp.z + tmp.nz * (l + r) / 2, ang, r - l]);
  }
  const pg = new THREE.BoxGeometry(0.32, 8.4, 0.32); pg.translate(0, 4.2, 0);
  const pm = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x8b8f94, metalness: 0.6, roughness: 0.5 }), poles.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  poles.forEach(([x, z, a], i) => { e.set(0, a, 0); q.setFromEuler(e); v.set(x, 0, z); sc.set(1, 1, 1); m4.compose(v, q, sc); pm.setMatrixAt(i, m4); });
  pm.castShadow = true; add(pm);
  const bg = new THREE.BoxGeometry(1, 0.45, 0.3); bg.translate(0, 8.0, 0);
  const bmesh = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ color: 0x7e8388, metalness: 0.6, roughness: 0.5 }), beams.length);
  beams.forEach(([x, z, a, w], i) => { e.set(0, a, 0); q.setFromEuler(e); v.set(x, 0, z); sc.set(w, 1, 1); m4.compose(v, q, sc); bmesh.setMatrixAt(i, m4); });
  bmesh.castShadow = true; add(bmesh);
  // 架線
  const pts = [];
  const paths = lanePaths(track).filter((p) => !p.xover);
  for (const p of paths) {
    let prev = null;
    for (let s = p.s0; s <= p.s1 + 0.01; s += 10) {
      const o = p.off(s);
      track.pos(s, o, tmp);
      const zig = ((Math.floor(s / 50) % 2) ? 0.2 : -0.2);
      const cur = [tmp.x + tmp.nx * zig, tmp.z + tmp.nz * zig];
      if (prev) { pts.push(prev[0], 6.37, prev[1], cur[0], 6.37, cur[1]); pts.push(prev[0], 7.35, prev[1], cur[0], 7.35, cur[1]); }
      prev = cur;
    }
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: 0.75 })));
}

// ─── 駅 ───────────────────────────
function buildStations(W, add, track, course, clr, rng) {
  const plat = [], tactile = [], canopy = [], cols = [], misc = [];
  const tmp = {};
  W.signs = [];
  for (const z of track.zones) {
    const p0 = z.a + 62, p1 = z.b - 62;
    for (const side of [-1, 1]) {
      const prof = side > 0 ? [[7.65, 0], [7.65, 1.1], [12.5, 1.1], [12.5, 0]] : [[-12.5, 0], [-12.5, 1.1], [-7.65, 1.1], [-7.65, 0]];
      plat.push(extrudeAlong(track, p0, p1, 4, () => prof, { uScale: 4, vScale: 4 }));
      const t0 = side > 0 ? 7.95 : -8.35, t1 = t0 + 0.4;
      tactile.push(extrudeAlong(track, p0 + 1, p1 - 1, 4, () => [[t0, 1.115], [t1, 1.115]], { uScale: 2, vScale: 1 }));
      // 上屋
      const cp = side > 0 ? [[7.8, 4.55], [7.8, 4.8], [12.9, 5.15], [12.9, 4.85]] : [[-12.9, 4.85], [-12.9, 5.15], [-7.8, 4.8], [-7.8, 4.55]];
      canopy.push(extrudeAlong(track, z.c - 95, z.c + 95, 5, () => cp, { closed: true }));
      for (let s = z.c - 90; s <= z.c + 90; s += 12) {
        track.pos(s, side * 11.8, tmp);
        const g = new THREE.CylinderGeometry(0.14, 0.14, 3.6, 8); g.translate(tmp.x, 1.1 + 1.8, tmp.z); cols.push(g);
      }
      // ベンチ・自販機
      for (let s = z.c - 70; s <= z.c + 70; s += 35) {
        track.pos(s, side * 11.6, tmp);
        const a = Math.atan2(tmp.tx, tmp.tz);
        const g = new THREE.BoxGeometry(0.5, 0.5, 2.0); g.rotateY(a); g.translate(tmp.x, 1.35, tmp.z); misc.push(colorize(g, '#2c6bb3'));
        track.pos(s + 15, side * 12.1, tmp);
        const vm = new THREE.BoxGeometry(0.8, 1.85, 1.0); vm.rotateY(a); vm.translate(tmp.x, 1.1 + 0.93, tmp.z); misc.push(colorize(vm, rng.pick(['#d33', '#e8e8e8', '#2a6'])));
      }
      // 駅名標
      for (const ds of [-55, 0, 55]) {
        const s = z.c + ds;
        track.pos(s, side * 10.6, tmp);
        const tex = TX.signTex(z.name, z.en, course.theme === 'office' ? '#0a5fb0' : '#0a7a3b');
        const sm = new THREE.MeshBasicMaterial({ map: tex });
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.12), sm);
        pl.position.set(tmp.x, 3.0, tmp.z);
        pl.rotation.y = Math.atan2(tmp.tx, tmp.tz) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
        add(pl);
        const back = pl.clone(); back.rotation.y += Math.PI; back.position.x += -tmp.nx * side * 0.02; back.position.z += -tmp.nz * side * 0.02; add(back);
        for (const dd of [-1.6, 1.6]) { const g = new THREE.CylinderGeometry(0.05, 0.05, 2.5, 6); const pp = track.pos(s + dd, side * 10.6); g.translate(pp.x, 1.1 + 1.25, pp.z); misc.push(colorize(g, '#666')); }
      }
    }
    // 跨線橋
    {
      const s = z.c + 30;
      track.sample(s, tmp);
      const a = Math.atan2(tmp.tx, tmp.tz);
      const br = new THREE.BoxGeometry(30, 2.8, 3.2); br.translate(0, 9.6, 0); br.rotateY(a); br.translate(tmp.x, 0, tmp.z); misc.push(colorize(br, '#d9dde0'));
      const win = new THREE.BoxGeometry(29.6, 0.9, 3.3); win.translate(0, 9.9, 0); win.rotateY(a); win.translate(tmp.x, 0, tmp.z); misc.push(colorize(win, '#4f6b85'));
      for (const side of [-1, 1]) {
        const st = new THREE.BoxGeometry(2.2, 0.5, 10); st.rotateX(-Math.atan2(7.2, 10) * 1); st.translate(0, 4.9, -5.5); st.rotateY(a); 
        const pp = track.pos(s, side * 10.2); st.translate(pp.x, 0, pp.z); misc.push(colorize(st, '#c9cdd0'));
        const tw = new THREE.BoxGeometry(3.4, 11, 3.4); tw.translate(0, 5.5, 0); tw.rotateY(a); const p2 = track.pos(s, side * 14.4); tw.translate(p2.x, 0, p2.z); misc.push(colorize(tw, '#d0d4d6'));
      }
    }
    // 駅舎
    if (!z.start) {
      const side = z.idx % 2 ? 1 : -1;
      const pp = track.pos(z.c, side * 24);
      const a = Math.atan2(pp.tx, pp.tz);
      const b = new THREE.BoxGeometry(14, 7, 40); boxWorldUV(b, 14, 7, 40, 8); b.rotateY(a); b.translate(pp.x, 3.5, pp.z);
      const fac = TX.facadeTex(4);
      const bm = new THREE.Mesh(b, mat({ map: fac.map, emissiveMap: fac.emissive, emissive: 0xffffff, emissiveIntensity: W.theme.night }));
      bm.castShadow = true; bm.receiveShadow = true; add(bm);
      const roof = new THREE.BoxGeometry(16, 0.6, 42); roof.rotateY(a); roof.translate(pp.x, 7.3, pp.z); misc.push(colorize(roof, '#6d6f73'));
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), new THREE.MeshBasicMaterial({ map: TX.signTex(z.name + '駅', z.en + ' STA.', '#c0392b') }));
      const sp = track.pos(z.c, side * (24 - 7.05));
      sign.position.set(sp.x, 8.9, sp.z);
      sign.rotation.y = a + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      add(sign);
      clr.reserved.push({ x: pp.x, z: pp.z, r: 26 });
    }
  }
  const pm = new THREE.Mesh(mergeGeometries(plat), mat({ map: TX.concreteTex('#b9b6ae') })); pm.receiveShadow = true; pm.castShadow = true; add(pm);
  add(new THREE.Mesh(mergeGeometries(tactile), mat({ color: '#f2c200', side: THREE.DoubleSide })));
  const cm = new THREE.Mesh(mergeGeometries(canopy), mat({ color: '#d6d9dc', metalness: 0.3, roughness: 0.6, side: THREE.DoubleSide })); cm.castShadow = true; add(cm);
  add(new THREE.Mesh(mergeGeometries(cols), mat({ color: '#9aa0a6', metalness: 0.5 })));
  const mm = new THREE.Mesh(mergeGeometries(misc), mat({ vertexColors: true, roughness: 0.6 })); mm.castShadow = true; add(mm);
}

// ─── トンネル ───────────────────────────
function tunnelProfile(l, r) {
  const pts = [];
  const hw = (r - l) / 2 + 1.3, cx = (l + r) / 2;
  pts.push([cx - hw, 0.0], [cx - hw, 3.2]);
  for (let i = 1; i < 10; i++) { const a = Math.PI - (i / 10) * Math.PI; pts.push([cx + Math.cos(a) * hw, 3.2 + Math.sin(a) * 5.0]); }
  pts.push([cx + hw, 3.2], [cx + hw, 0.0]);
  return pts;
}
function buildTunnels(W, add, track, course) {
  const tubes = [], ridges = [], portals = [], lamps = [];
  const tmp = {};
  for (const t of track.tunnels) {
    const office = t.kind === 'underpass';
    tubes.push(extrudeAlong(track, t.s0, t.s1, 4, (s) => { const [l, r] = track.edges(s); return tunnelProfile(l, r); }, { flip: true, uScale: 6, vScale: 6 }));
    const base = office
      ? [[-45, -0.5], [-40, 0.5], [-26, 11.5], [26, 11.5], [40, 0.5], [45, -0.5]]
      : [[-80, -2], [-55, 7], [-32, 15], [-13, 20], [0, 21], [13, 20], [32, 15], [55, 7], [80, -2]];
    ridges.push(extrudeAlong(track, t.s0 - 0.5, t.s1 + 0.5, 4, (s) => {
      const e = smoothstep(Math.min(s - t.s0, t.s1 - s) / 35);
      const sx = office ? 0.32 + 0.68 * e : 0.17 + 0.83 * e, sy = office ? 1 : 0.62 + 0.38 * e;
      return base.map(([x, y]) => [x * sx, y * sy]);
    }, { uScale: 12, vScale: 12 }));
    // 坑門
    for (const [s, dir] of [[t.s0, 1], [t.s1, -1]]) {
      track.sample(s, tmp);
      const [l, r] = track.edges(s);
      const shape = new THREE.Shape();
      const w = office ? 15 : 13.8, h = office ? 12 : 13;
      shape.moveTo(-w, -0.5); shape.lineTo(w, -0.5); shape.lineTo(w, h); shape.lineTo(-w, h); shape.lineTo(-w, -0.5);
      const hole = new THREE.Path();
      const prof = tunnelProfile(l, r);
      hole.moveTo(prof[0][0], prof[0][1] - 0.4);
      for (const [x, y] of prof) hole.lineTo(x, y);
      hole.lineTo(prof[prof.length - 1][0], -0.4);
      shape.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: false });
      g.translate(0, 0, -0.8);
      // 坑門の上の帯
      const cap = new THREE.BoxGeometry(w * 2 + 1, 0.8, 2.4); cap.translate(0, h + 0.4, 0);
      const m = mergeGeometries([g, cap]);
      const a = Math.atan2(tmp.tx, tmp.tz);
      m.rotateY(a); m.translate(tmp.x, 0, tmp.z);
      portals.push(m);
    }
    // 照明
    for (let s = t.s0 + 10; s < t.s1 - 5; s += 18) {
      const [l, r] = track.edges(s);
      const hw = (r - l) / 2 + 1.25;
      for (const side of [-1, 1]) { track.pos(s + (side > 0 ? 9 : 0), (l + r) / 2 + side * hw, tmp); lamps.push([tmp.x, tmp.z]); }
    }
  }
  if (!tubes.length) return;
  const tm = new THREE.Mesh(mergeGeometries(tubes), mat({ map: TX.tunnelTex(), color: '#8d8a85', side: THREE.DoubleSide }));
  tm.castShadow = true; tm.receiveShadow = true; add(tm);
  const office = course.theme === 'office';
  const rtex = office ? TX.grassTex('#5b8a3c') : TX.mountainTex();
  const rm = new THREE.Mesh(mergeGeometries(ridges), mat({ map: rtex, color: office ? '#9fbf80' : '#a8c08a' }));
  rm.castShadow = true; rm.receiveShadow = true; add(rm);
  const pm = new THREE.Mesh(mergeGeometries(portals), mat({ map: TX.concreteTex('#a9a59c') })); pm.castShadow = true; add(pm);
  const lg = new THREE.BoxGeometry(0.3, 0.25, 1.4); lg.translate(0, 4.6, 0);
  const li = new THREE.InstancedMesh(lg, new THREE.MeshStandardMaterial({ color: 0xffe0a8, emissive: 0xffc878, emissiveIntensity: 6 }), lamps.length);
  const m4 = new THREE.Matrix4();
  lamps.forEach(([x, z], i) => { m4.makeTranslation(x, 0, z); li.setMatrixAt(i, m4); });
  add(li);
}

// 両面とも文字が正しく読める板（裏面は180°回転した別メッシュ）
function twoFaced(geo, material) {
  const g = new THREE.Group();
  const f = new THREE.Mesh(geo, material); g.add(f);
  const b = new THREE.Mesh(geo, material); b.rotation.y = Math.PI; g.add(b);
  return g;
}

// ─── スタンド・決勝線 ───────────────────────────
function buildStartFinish(W, add, track, clr) {
  const tmp = {};
  track.sample(0, tmp);
  const a = Math.atan2(tmp.tx, tmp.tz);
  // 決勝線
  const line = new THREE.PlaneGeometry(26, 1.2); line.rotateX(-Math.PI / 2); line.rotateY(a + Math.PI / 2);
  line.translate(tmp.x, 0.66, tmp.z);
  add(new THREE.Mesh(line, new THREE.MeshBasicMaterial({ map: TX.checkerTex(), transparent: true, opacity: 0.95 })));
  // ゲート
  const parts = [];
  for (const o of [-15.5, 15.5]) { const g = new THREE.BoxGeometry(0.9, 12, 0.9); g.translate(o, 6, 0); parts.push(g); }
  const beam = new THREE.BoxGeometry(32, 1.0, 1.0); beam.translate(0, 12, 0); parts.push(beam);
  const gm = mergeGeometries(parts); gm.rotateY(a); gm.translate(tmp.x, 0, tmp.z);
  const gate = new THREE.Mesh(gm, mat({ color: '#c8102e', metalness: 0.4, roughness: 0.4 })); gate.castShadow = true; add(gate);
  const banner = twoFaced(new THREE.PlaneGeometry(26, 3.25), new THREE.MeshBasicMaterial({ map: TX.finishBannerTex() }));
  banner.position.set(tmp.x, 10.2, tmp.z); banner.rotation.y = a; add(banner);
  // スタンド
  const steps = [[27, 0]];
  for (let i = 0; i < 9; i++) { steps.push([27 + i * 3, 1.5 + i * 1.5], [30 + i * 3, 1.5 + i * 1.5]); }
  steps.push([54, 15], [54, 0]);
  const stand = extrudeAlong(track, -150, 120, 5, () => steps, { uScale: 40, vScale: 6 });
  const sm = new THREE.Mesh(stand, mat({ map: TX.crowdTex(), color: '#ffffff' })); sm.receiveShadow = true; add(sm);
  const roof = extrudeAlong(track, -155, 125, 5, () => [[24, 19], [24, 19.8], [56, 21.5], [56, 20.7]], { closed: true });
  const rm = new THREE.Mesh(roof, mat({ color: '#e8eaec', metalness: 0.3, side: THREE.DoubleSide })); rm.castShadow = true; add(rm);
  const cols = [];
  for (let s = -150; s <= 120; s += 30) { const p = track.pos(s, 55); const g = new THREE.BoxGeometry(0.8, 21, 0.8); g.translate(p.x, 10.5, p.z); cols.push(g); }
  add(new THREE.Mesh(mergeGeometries(cols), mat({ color: '#9aa0a6' })));
  // 看板
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const x = c.getContext('2d');
  const grd = x.createLinearGradient(0, 0, 1024, 0); grd.addColorStop(0, '#0b2a6b'); grd.addColorStop(1, '#1f5fd1');
  x.fillStyle = grd; x.fillRect(0, 0, 1024, 128);
  x.fillStyle = '#ffd400'; x.font = `900 84px ${TX.FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('競電 KEIDEN 公営電車競走場', 512, 66, 1000);
  const sign = twoFaced(new THREE.PlaneGeometry(60, 7.5), new THREE.MeshBasicMaterial({ map: TX.toTex(c, { repeat: [1, 1] }) }));
  const sp = track.pos(-15, 24);
  sign.position.set(sp.x, 23.5, sp.z); sign.rotation.y = Math.atan2(sp.tx, sp.tz) + Math.PI / 2; add(sign);
  for (let s = -150; s <= 120; s += 20) { const p = track.pos(s, 45); clr.reserved.push({ x: p.x, z: p.z, r: 24 }); }
}

// ─── 街並み：オフィス街 ───────────────────────────
function buildOffice(W, add, track, clr, noise, rng) {
  const kinds = [[], [], [], [], []];
  const roofs = [];
  const tile = 60;
  const lim = 1500;
  for (let gx = -lim; gx < lim; gx += tile) for (let gz = -lim; gz < lim; gz += tile) {
    const cx = gx + tile / 2 + (4000 / 2) % tile, cz = gz + tile / 2 + (4000 / 2) % tile;
    if (Math.hypot(cx, cz) > 1450) continue;
    const r0 = Math.hypot(cx, cz);
    const parts = rng.chance(0.4) ? [[0, 0, 40, 40]] : [[-10, -10, 18, 18], [10, -10, 18, 18], [-10, 10, 18, 18], [10, 10, 18, 18]];
    for (const [dx, dz, w0, d0] of parts) {
      const x = cx + dx, z = cz + dz;
      const w = w0 * rng.range(0.75, 1.0), d = d0 * rng.range(0.75, 1.0);
      if (!clr.ok(x, z, Math.hypot(w, d) / 2)) continue;
      if (rng.chance(0.08)) continue;
      const cf = clamp(1 - r0 / 1400, 0.15, 1);
      let h = 12 + Math.pow(rng.next(), 2.2) * 150 * cf + (noise(x / 300, z / 300) + 0.5) * 30;
      if (rng.chance(0.03)) h += 90;
      const k = rng.int(0, 4);
      const g = new THREE.BoxGeometry(w, h, d);
      boxWorldUV(g, w, h, d, 8);
      g.translate(x, h / 2, z);
      kinds[k].push(g);
      roofs.push(boxAt(w + 0.6, 0.8, d + 0.6, x, h + 0.4, z));
      if (rng.chance(0.6)) roofs.push(boxAt(w * 0.35, 3, d * 0.3, x + rng.range(-w / 5, w / 5), h + 2, z + rng.range(-d / 5, d / 5)));
      if (h > 120 && rng.chance(0.5)) { const ant = new THREE.CylinderGeometry(0.4, 0.6, 18, 6); ant.translate(x, h + 9, z); roofs.push(ant); }
    }
  }
  kinds.forEach((list, k) => {
    if (!list.length) return;
    const f = TX.facadeTex(k);
    const m = new THREE.Mesh(mergeGeometries(list), mat({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: W.theme.night, roughness: 0.4, metalness: k === 0 || k === 3 ? 0.5 : 0.1 }));
    m.castShadow = true; m.receiveShadow = true; add(m);
  });
  const rm = new THREE.Mesh(mergeGeometries(roofs), mat({ color: '#7d7f83' })); rm.castShadow = true; add(rm);
  // 遠景の摩天楼
  const far = [];
  for (let i = 0; i < 260; i++) {
    const a = rng.range(0, Math.PI * 2), r = rng.range(1700, 2600);
    const w = rng.range(30, 70), h = rng.range(40, 260);
    far.push(boxAt(w, h, w, Math.cos(a) * r, h / 2, Math.sin(a) * r));
  }
  const f2 = TX.facadeTex(3);
  add(new THREE.Mesh(mergeGeometries(far), mat({ color: '#5a6478', emissiveMap: f2.emissive, emissive: 0xffd9a0, emissiveIntensity: 0.5 })));
  // 街路樹
  const trees = [];
  for (let i = 0; i < 900; i++) {
    const x = rng.range(-1400, 1400), z = rng.range(-1400, 1400);
    const gx = (((x + 2000) % tile) + tile) % tile;
    if (Math.abs(gx - 4) > 3 && Math.abs(gx - 56) > 3) continue;
    if (clr.ok(x, z, 3)) trees.push([x, z, rng.range(5, 8)]);
  }
  addTrees(add, trees, 'round', rng);
}

// ─── 住宅地 ───────────────────────────
function buildResidential(W, add, track, clr, noise, rng) {
  const tile = 50, lim = 1450;
  const bodies = [], roofs = [], aparts = [], trees = [], poles = [];
  const wallCols = ['#f3efe6', '#e8dcc8', '#d9e2e6', '#f0e2d0', '#e4e4dc', '#c9b49a', '#efe9da'];
  const roofCols = ['#3b4a5e', '#6b3a2e', '#4a4a4a', '#2f5d4a', '#7a5a3a', '#8a3a2a', '#556070'];
  for (let gx = -lim; gx < lim; gx += tile) for (let gz = -lim; gz < lim; gz += tile) {
    const cx = gx + tile / 2, cz = gz + tile / 2;
    if (Math.hypot(cx, cz) > 1400) continue;
    if (rng.chance(0.08)) {
      // 公園
      for (let i = 0; i < 8; i++) { const x = cx + rng.range(-18, 18), z = cz + rng.range(-18, 18); if (clr.ok(x, z, 3)) trees.push([x, z, rng.range(5, 9)]); }
      continue;
    }
    if (rng.chance(0.1)) {
      const h = rng.pick([12, 15, 18, 24]);
      if (clr.ok(cx, cz, 22)) { const g = new THREE.BoxGeometry(34, h, 13); boxWorldUV(g, 34, h, 13, 12); if (rng.chance(0.5)) g.rotateY(Math.PI / 2); g.translate(cx, h / 2, cz); aparts.push(g); }
      continue;
    }
    for (const [dx, dz] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) {
      const x = cx + dx + rng.range(-1.5, 1.5), z = cz + dz + rng.range(-1.5, 1.5);
      if (!clr.ok(x, z, 8)) continue;
      const w = rng.range(7.5, 10.5), d = rng.range(7.5, 10), h = rng.pick([5.8, 6.2, 6.6, 3.4]);
      const rot = rng.chance(0.5) ? Math.PI / 2 : 0;
      const b = new THREE.BoxGeometry(w, h, d); boxWorldUV(b, w, h, d, 6); b.rotateY(rot); b.translate(x, h / 2, z);
      bodies.push(colorize(b, rng.pick(wallCols)));
      const rf = gableRoof(w, d, rng.range(2.0, 3.0), 0.6); rf.rotateY(rot); rf.translate(x, h, z);
      roofs.push(colorize(rf, rng.pick(roofCols)));
      if (rng.chance(0.6)) trees.push([x + rng.range(-7, 7), z + rng.range(-7, 7), rng.range(3.5, 6)]);
    }
    if (rng.chance(0.5)) poles.push([gx + 2, cz]);
  }
  const bm = new THREE.Mesh(mergeGeometries(bodies), mat({ map: TX.houseWallTex(), vertexColors: true, roughness: 0.85 }));
  bm.castShadow = true; bm.receiveShadow = true; add(bm);
  const rm = new THREE.Mesh(mergeGeometries(roofs), mat({ map: TX.roofTex(), vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }));
  rm.castShadow = true; add(rm);
  if (aparts.length) { const am = new THREE.Mesh(mergeGeometries(aparts), mat({ map: TX.apartmentTex() })); am.castShadow = true; am.receiveShadow = true; add(am); }
  // 線路沿いの並木（桜）
  for (let s = 0; s < track.L; s += 14) {
    for (const side of [-1, 1]) {
      const p = track.pos(s, side * rng.range(27, 33));
      if (clr.ok(p.x, p.z, 2)) trees.push([p.x, p.z, rng.range(5, 7.5), 'sakura']);
    }
  }
  addTrees(add, trees, 'round', rng);
  addPoles(add, poles.filter(([x, z]) => clr.ok(x, z, 1)));
}

// ─── 田園 ───────────────────────────
function buildCountry(W, add, track, clr, noise, rng) {
  const bodies = [], roofs = [], trees = [];
  for (let i = 0; i < 70; i++) {
    // 集落
    const cx = rng.range(-1200, 1200), cz = rng.range(-1100, 1100);
    const n = rng.int(2, 6);
    for (let k = 0; k < n; k++) {
      const x = cx + rng.range(-40, 40), z = cz + rng.range(-40, 40);
      if (!clr.ok(x, z, 12)) continue;
      const h0 = W.heightAt ? W.heightAt(x, z) : 0;
      if (h0 > 2) continue;
      const w = rng.range(9, 14), d = rng.range(8, 11), h = rng.range(4, 6.5), rot = rng.range(0, Math.PI);
      const b = new THREE.BoxGeometry(w, h, d); boxWorldUV(b, w, h, d, 6); b.rotateY(rot); b.translate(x, h / 2, z);
      bodies.push(colorize(b, rng.pick(['#e9e1cf', '#d8cbb0', '#c7b597', '#efe7d6'])));
      const rf = gableRoof(w, d, rng.range(3, 4.5), 0.9); rf.rotateY(rot); rf.translate(x, h, z);
      roofs.push(colorize(rf, rng.pick(['#3a3f46', '#4a4f57', '#5b4636', '#2f4f6f'])));
      for (let t = 0; t < 3; t++) trees.push([x + rng.range(-15, 15), z + rng.range(-15, 15), rng.range(5, 10)]);
    }
  }
  // 鎮守の森
  for (let i = 0; i < 25; i++) {
    const cx = rng.range(-1200, 1200), cz = rng.range(-1100, 1100);
    for (let k = 0; k < 25; k++) { const x = cx + rng.normal() * 18, z = cz + rng.normal() * 18; if (clr.ok(x, z, 4)) trees.push([x, z, rng.range(10, 18), 'cedar']); }
  }
  const bm = new THREE.Mesh(mergeGeometries(bodies), mat({ map: TX.houseWallTex(), vertexColors: true })); bm.castShadow = true; bm.receiveShadow = true; add(bm);
  const rm = new THREE.Mesh(mergeGeometries(roofs), mat({ map: TX.roofTex(), vertexColors: true, side: THREE.DoubleSide })); rm.castShadow = true; add(rm);
  // 山の木
  buildForest(W, add, track, clr, rng, 2600, false);
  addTrees(add, trees.map(([x, z, h, k]) => [x, z, h, k, W.heightAt ? W.heightAt(x, z) : 0]), 'round', rng);
  // 電柱（あぜ道）
  const poles = [];
  for (let x = -1300; x < 1300; x += 35) for (const z of [-520, 40, 520]) if (clr.ok(x, z, 2) && (!W.heightAt || W.heightAt(x, z) < 1)) poles.push([x, z]);
  addPoles(add, poles);
}

function buildForest(W, add, track, clr, rng, n, dense) {
  const trees = [];
  for (let i = 0; i < n * 3 && trees.length < n; i++) {
    const x = rng.range(-1800, 1800), z = rng.range(-1800, 1800);
    const h0 = W.heightAt ? W.heightAt(x, z) : 0;
    if (h0 < (dense ? 4 : 25) || h0 > 230) continue;
    if (!clr.ok(x, z, 4)) continue;
    trees.push([x, z, rng.range(9, 16), 'cedar', h0 - 0.5]);
  }
  addTrees(add, trees, 'cone', rng);
}

function addTrees(add, list, defKind, rng) {
  if (!list.length) return;
  const trunks = new THREE.CylinderGeometry(0.22, 0.32, 1, 6); trunks.translate(0, 0.5, 0);
  const crownR = new THREE.IcosahedronGeometry(1, 1);
  const crownC = new THREE.ConeGeometry(1, 1, 7); crownC.translate(0, 0.5, 0);
  const tm = new THREE.InstancedMesh(trunks, mat({ color: '#5a4030' }), list.length);
  const round = list.filter((t) => (t[3] || defKind) !== 'cedar' && (t[3] || defKind) !== 'cone');
  const cone = list.filter((t) => (t[3] || defKind) === 'cedar' || (t[3] || defKind) === 'cone');
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  list.forEach(([x, z, h, k, y0 = 0], i) => { v.set(x, y0, z); s.set(1, h * 0.45, 1); m4.compose(v, q, s); tm.setMatrixAt(i, m4); });
  tm.castShadow = true; add(tm);
  if (round.length) {
    const rm = new THREE.InstancedMesh(crownR, mat({ color: '#ffffff', flatShading: true }), round.length);
    round.forEach(([x, z, h, k, y0 = 0], i) => {
      const r = h * 0.38;
      v.set(x, y0 + h * 0.62, z); s.set(r, r * 0.95, r); m4.compose(v, q, s); rm.setMatrixAt(i, m4);
      if (k === 'sakura') c.setHSL(0.95, 0.55, rng.range(0.78, 0.86)); else c.setHSL(rng.range(0.22, 0.32), rng.range(0.35, 0.55), rng.range(0.22, 0.36));
      rm.setColorAt(i, c);
    });
    rm.castShadow = true; add(rm);
  }
  if (cone.length) {
    const cm = new THREE.InstancedMesh(crownC, mat({ color: '#ffffff', flatShading: true }), cone.length);
    cone.forEach(([x, z, h, k, y0 = 0], i) => {
      v.set(x, y0 + h * 0.25, z); s.set(h * 0.24, h * 0.85, h * 0.24); m4.compose(v, q, s); cm.setMatrixAt(i, m4);
      c.setHSL(rng.range(0.26, 0.34), rng.range(0.3, 0.5), rng.range(0.15, 0.25)); cm.setColorAt(i, c);
    });
    cm.castShadow = true; add(cm);
  }
}

function addPoles(add, list) {
  if (!list.length) return;
  const g = mergeGeometries([(() => { const p = new THREE.CylinderGeometry(0.15, 0.2, 10, 6); p.translate(0, 5, 0); return p; })(), boxAt(1.8, 0.12, 0.12, 0, 9.2, 0), boxAt(1.4, 0.12, 0.12, 0, 8.6, 0)]);
  const im = new THREE.InstancedMesh(g, mat({ color: '#8a8780' }), list.length);
  const m4 = new THREE.Matrix4();
  list.forEach(([x, z], i) => { m4.makeTranslation(x, 0, z); im.setMatrixAt(i, m4); });
  im.castShadow = true; add(im);
}
