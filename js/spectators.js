// ゴール付近の3D観客：InstancedMesh（頭・胴体・両腕）＋頂点シェーダでの軽量アニメ
// ・スタンド9段、駅ホーム、線路脇の柵沿い、全コース共通で決勝線(s=0)周辺に配置
// ・通常は小さく体を揺らす／一部は手を振る。大歓声時（excite→1）は全員がジャンプして両手を振り上げる
import * as THREE from '../vendor/three.module.js?v=20261203-follow';
import { mergeGeometries } from './geom.js?v=20261203-follow';

const SHIRTS = ['#e63946', '#f4a261', '#2a9d8f', '#264653', '#e9c46a', '#457b9d', '#ffffff', '#8338ec', '#ff006e', '#06d6a0', '#118ab2', '#ef476f', '#ffd166', '#3a86ff', '#222831', '#9bc53d', '#f77f00', '#7f5539', '#b5179e', '#dddddd'];
const SKINS = ['#f3d2b3', '#e8b98f', '#d9a074', '#c68a5c', '#a86f47', '#8d5a3a'];

// 乱数（決定的）
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

function boxGeo(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z);
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  const col = new THREE.Color(color);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// 共通のアニメ用シェーダ改造
function animMaterial(shared, side /* 0=体/頭, -1=左腕, +1=右腕 */, extra = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, vertexColors: true, ...extra });
  m.customProgramCacheKey = () => `spectator${side}`;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime; sh.uniforms.uExcite = shared.uExcite;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aAnim; // x=位相 y=周波数 z=ポーズ(0..1)
        uniform float uTime; uniform float uExcite;
        const float SIDE = ${side.toFixed(1)};`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = aAnim.x, fq = aAnim.y, pose = aAnim.z;
        float ex = uExcite;
        float calm = 0.012 * sin(uTime * 1.7 + ph);
        float jump = ex * (0.5 + 0.5 * pose) * 0.22 * abs(sin(uTime * (5.0 + fq * 3.0) + ph));
        float lift = calm + jump;
        if (SIDE != 0.0) {
          // 腕：肩を支点にZ軸回転。通常は下げる（ポーズによってはゆっくり手を振る）、興奮時は万歳で大きく振る
          float wave = sin(uTime * (7.0 + fq * 4.0) + ph * 3.0);
          float raise = 0.08 + 0.06 * sin(uTime * 1.3 + ph);
          raise += step(0.72, pose) * (1.5 + 0.35 * sin(uTime * 4.0 + ph)) * 0.6;
          raise = mix(raise, 2.55 + 0.45 * wave, smoothstep(0.0, 0.6, ex) * (0.55 + 0.45 * pose));
          float ang = SIDE * raise;
          float cs = cos(ang), sn = sin(ang);
          vec3 p = transformed; // 肩は原点
          transformed.x = p.x * cs - p.y * sn;
          transformed.y = p.x * sn + p.y * cs;
          transformed.x += SIDE * 0.26; transformed.y += 1.42;
        }
        transformed.y += lift;
        transformed.x += 0.02 * ex * sin(uTime * 3.0 + ph * 2.0);`);
  };
  return m;
}

export function buildSpectators(W, add, track, opts = {}) {
  const rnd = lcg(20261202);
  const shared = { uTime: { value: 0 }, uExcite: { value: 0 } };
  const people = []; // {x,y,z,yaw,scale,shirt,skin,phase,freq,pose}

  const face = (x, z, dx, dz) => Math.atan2(dx, dz);
  const place = (s, off, y, jitterS = 0.25, jitterO = 0.25, targetOff = 0) => {
    const p = track.pos(s + (rnd() - 0.5) * 2 * jitterS, off + (rnd() - 0.5) * 2 * jitterO);
    const tgt = track.pos(s + (rnd() - 0.5) * 6, targetOff);   // 線路中心側を向く
    people.push({ x: p.x, y, z: p.z, yaw: face(p.x, p.z, tgt.x - p.x, tgt.z - p.z), scale: 0.9 + rnd() * 0.22, shirt: SHIRTS[(rnd() * SHIRTS.length) | 0], skin: SKINS[(rnd() * SKINS.length) | 0], phase: rnd() * 6.28, freq: rnd(), pose: rnd() });
  };

  // ① スタンド（world.js のスタンド形状に合わせて 9段：踏面 offset 27+3i〜30+3i / 高さ 1.5+1.5i）
  for (let i = 0; i < 9; i++) {
    const off = 28.5 + i * 3, y = 1.5 + i * 1.5;
    for (let s = -146; s <= 116; s += 1.05) {
      if (rnd() < 0.14) continue;
      place(s, off + (rnd() - 0.5) * 0.9, y, 0.2, 0.1, 0);
    }
  }
  // ② 線路脇（スタンドと駅の間の芝生帯／反対側）
  for (const side of [1, -1]) {
    for (let row = 0; row < 3; row++) {
      const off = side * (15.2 + row * 2.4);
      for (let s = -105; s <= 105; s += 1.3) {
        // 決勝線付近ほど密
        const dens = 0.35 + 0.5 * Math.exp(-Math.pow(s / 60, 2));
        if (rnd() > dens) continue;
        place(s, off, 0.0, 0.3, 0.4, 0);
      }
    }
  }
  // ③ 駅ホーム（決勝線は駅区間内）
  for (const side of [1, -1]) {
    for (let s = -110; s <= 110; s += 2.6) {
      if (rnd() > 0.55) continue;
      place(s, side * (9.2 + rnd() * 2.3), 1.1, 0.8, 0.1, 0);
    }
  }

  const N = people.length;
  // 幾何：頭／胴＋脚／腕（肩原点・下方向に伸びる）
  const head = new THREE.SphereGeometry(0.115, 8, 6); head.translate(0, 1.64, 0);
  const headG = (() => { const g = head.toNonIndexed ? head : head; const n = g.attributes.position.count, c = new Float32Array(n * 3).fill(1); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; })();
  const body = mergeGeometries([
    boxGeo(0.44, 0.58, 0.24, 0, 1.2, 0, '#ffffff'),
    boxGeo(0.17, 0.78, 0.2, -0.11, 0.4, 0, '#3a3f4a'),
    boxGeo(0.17, 0.78, 0.2, 0.11, 0.4, 0, '#3a3f4a'),
  ].map((g) => (g.index ? g.toNonIndexed() : g)));
  const mkArm = () => mergeGeometries([boxGeo(0.11, 0.62, 0.11, 0, -0.31, 0, '#ffffff')]);

  const mkMesh = (geo, side) => {
    const m = new THREE.InstancedMesh(geo, animMaterial(shared, side), N);
    const anim = new Float32Array(N * 3);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    people.forEach((p, i) => {
      q.setFromAxisAngle(up, p.yaw); pos.set(p.x, p.y, p.z); sc.setScalar(p.scale);
      mtx.compose(pos, q, sc); m.setMatrixAt(i, mtx);
      col.set(side === 0 && geo === headG ? p.skin : p.shirt); m.setColorAt(i, col);
      anim[i * 3] = p.phase; anim[i * 3 + 1] = p.freq; anim[i * 3 + 2] = p.pose;
    });
    geo.setAttribute('aAnim', new THREE.InstancedBufferAttribute(anim, 3));
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false;
    return m;
  };
  const meshes = [mkMesh(headG, 0), mkMesh(body, 0), mkMesh(mkArm(), -1), mkMesh(mkArm(), 1)];
  const grp = new THREE.Group();
  for (const m of meshes) grp.add(m);
  add(grp);

  // 線路脇の柵（観客が線路に入らないように）
  const fences = [];
  for (const side of [1, -1]) {
    for (let s = -110; s <= 110; s += 4) {
      const a = track.pos(s, side * 13.4), b = track.pos(s + 4, side * 13.4);
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      const g = new THREE.BoxGeometry(0.06, 0.08, len + 0.02); g.translate(0, 1.0, len / 2);
      g.rotateY(Math.atan2(dx, dz)); g.translate(a.x, 0, a.z); fences.push(g);
      const g2 = new THREE.BoxGeometry(0.06, 0.06, len + 0.02); g2.translate(0, 0.55, len / 2);
      g2.rotateY(Math.atan2(dx, dz)); g2.translate(a.x, 0, a.z); fences.push(g2);
      const post = new THREE.BoxGeometry(0.1, 1.1, 0.1); post.translate(a.x, 0.55, a.z); fences.push(post);
    }
  }
  const fence = new THREE.Mesh(mergeGeometries(fences.map((g) => (g.index ? g.toNonIndexed() : g))), new THREE.MeshStandardMaterial({ color: '#d7dbe0', metalness: 0.4, roughness: 0.5 }));
  add(fence);

  W.crowdCount = N;
  W.crowdExcite = 0;
  W.crowdPeople = people;
  W.crowdMeshes = meshes;
  W._crowdHidden = false;
  const hideMtx = new THREE.Matrix4(), hideQ = new THREE.Quaternion(), hideP = new THREE.Vector3(), hideS = new THREE.Vector3(), hideUp = new THREE.Vector3(0, 1, 0);
  const applyCrowdScale = (scaleOf) => {
    people.forEach((p, i) => {
      hideQ.setFromAxisAngle(hideUp, p.yaw);
      hideP.set(p.x, p.y, p.z);
      hideS.setScalar(scaleOf(p, i));
      hideMtx.compose(hideP, hideQ, hideS);
      for (const m of meshes) m.setMatrixAt(i, hideMtx);
    });
    for (const m of meshes) m.instanceMatrix.needsUpdate = true;
  };
  // 観客席カメラ用：足元のバブルと視線近傍の観客をスケール0で隠す（ジャンプしても位置は同じ）
  W.hideCrowdNear = (origin, opts = {}) => {
    const radius = opts.radius ?? 4.2;
    const coneDist = opts.coneDist ?? 10;
    const coneCos = opts.coneCos ?? Math.cos(42 * Math.PI / 180);
    const fwd = opts.forward || null;
    const fx = fwd ? fwd.x : 0, fz = fwd ? fwd.z : 0;
    const flen = Math.hypot(fx, fz) || 1;
    const fnx = fx / flen, fnz = fz / flen;
    applyCrowdScale((p) => {
      const dx = p.x - origin.x, dz = p.z - origin.z;
      const hy = Math.hypot(dx, dz);
      const dy = (p.y + 1.0) - (origin.y || 0); // 胴体あたり
      const d3 = Math.hypot(hy, dy);
      let hide = hy < radius || d3 < 2.6;
      if (!hide && fwd && hy < coneDist && hy > 0.01) {
        if ((dx * fnx + dz * fnz) / hy >= coneCos) hide = true;
      }
      return hide ? 0 : p.scale;
    });
    W._crowdHidden = true;
  };
  W.restoreCrowdHide = () => {
    if (!W._crowdHidden) return;
    applyCrowdScale((p) => p.scale);
    W._crowdHidden = false;
  };
  let target = 0;
  W.setCrowdExcite = (k) => { target = Math.max(0, Math.min(1, k)); };
  let last = performance.now();
  W.updateCrowd = () => {
    const nowMs = performance.now(), dt = Math.min(0.1, (nowMs - last) / 1000); last = nowMs;
    W.crowdExcite += (target - W.crowdExcite) * Math.min(1, dt * 3);
    shared.uExcite.value = W.crowdExcite;
    shared.uTime.value = performance.now() / 1000;
  };
}
