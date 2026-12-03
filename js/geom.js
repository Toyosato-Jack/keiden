// ジオメトリ補助：線路に沿った押し出し、ジオメトリ結合
import * as THREE from '../vendor/three.module.js?v=20261203-hidetrack';

// profileFn(s) → [[off, y], ...]（左下→上→右下の順で外向き面）
export function extrudeAlong(track, s0, s1, step, profileFn, opts = {}) {
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  const rows = [];
  const tmp = {};
  for (let i = 0; i <= n; i++) {
    const s = s0 + ((s1 - s0) * i) / n;
    const prof = profileFn(s, i / n);
    track.sample(s, tmp);
    rows.push({ s, prof, x: tmp.x, z: tmp.z, nx: tmp.nx, nz: tmp.nz });
  }
  const m = rows[0].prof.length;
  const closed = !!opts.closed;
  const pos = [], uv = [], idx = [];
  const uScale = opts.uScale || 1, vScale = opts.vScale || 1;
  for (const r of rows) {
    let acc = 0;
    for (let j = 0; j < m; j++) {
      const [o, y] = r.prof[j];
      if (j > 0) { const [po, py] = r.prof[j - 1]; acc += Math.hypot(o - po, y - py); }
      pos.push(r.x + r.nx * o, y, r.z + r.nz * o);
      uv.push((r.s - s0) / uScale, acc / vScale);
    }
  }
  const segs = closed ? m : m - 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < segs; j++) {
      const j2 = (j + 1) % m;
      const a = i * m + j, b = (i + 1) * m + j, c = (i + 1) * m + j2, d = i * m + j2;
      if (opts.flip) { idx.push(a, b, d, b, c, d); } else { idx.push(a, d, b, b, d, c); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function mergeGeometries(geos) {
  const parts = geos.filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
  let count = 0;
  const hasColor = parts.some((g) => g.attributes.color);
  for (const g of parts) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  const col = hasColor ? new Float32Array(count * 3) : null;
  let o = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (col) {
      if (g.attributes.color) col.set(g.attributes.color.array, o * 3);
      else col.fill(1, o * 3, (o + c) * 3);
    }
    o += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

export function colorize(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

export function boxAt(w, h, d, x, y, z, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

// 切妻屋根（幅w, 奥行d, 高さh）
export function gableRoof(w, d, h, overhang = 0.4) {
  const W = w / 2 + overhang, D = d / 2 + overhang;
  const v = [
    -W, 0, -D, W, 0, -D, 0, h, -D,
    -W, 0, D, 0, h, D, W, 0, D,
    -W, 0, -D, 0, h, -D, 0, h, D, -W, 0, -D, 0, h, D, -W, 0, D,
    W, 0, -D, W, 0, D, 0, h, D, W, 0, -D, 0, h, D, 0, h, -D,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  const uv = [];
  for (let i = 0; i < v.length / 3; i++) uv.push(v[i * 3 + 2] / 4 + 0.5, v[i * 3 + 1] / 2);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// 箱のUVを実寸スケールに（窓の大きさをそろえる）
export function boxWorldUV(g, w, h, d, unit = 4) {
  const uv = g.attributes.uv; const nrm = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
    const u = uv.getX(i), v = uv.getY(i);
    if (ny > 0.5) uv.setXY(i, u * w / unit, v * d / unit);
    else if (nx > 0.5) uv.setXY(i, u * d / unit, v * h / unit);
    else uv.setXY(i, u * w / unit, v * h / unit);
  }
  return g;
}
