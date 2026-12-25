// File writers. Units are millimetres.
import { zipSync, strToU8 } from 'fflate';

export function meshOf(m) {
  const g = m.getMesh(), n = g.vertProperties.length / g.numProp, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = g.vertProperties[i * g.numProp + k];
  return { pos, tri: new Uint32Array(g.triVerts) };
}

export function stl({ pos, tri }, title) {
  const n = tri.length / 3, buf = new ArrayBuffer(84 + n * 50), d = new DataView(buf);
  new Uint8Array(buf).set(strToU8(title.slice(0, 79)));
  d.setUint32(80, n, true);
  for (let i = 0, o = 84; i < n; i++, o += 50) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((c) => pos[tri[i * 3 + k] * 3 + c]));
    const u = [0, 1, 2].map((c) => p[1][c] - p[0][c]), v = [0, 1, 2].map((c) => p[2][c] - p[0][c]);
    const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...x) || 1;
    x.forEach((q, c) => d.setFloat32(o + c * 4, q / l, true));
    p.flat().forEach((q, c) => d.setFloat32(o + 12 + c * 4, q, true));
  }
  return new Uint8Array(buf);
}

const xmlHead = '<?xml version="1.0" encoding="UTF-8"?>\n';
const num = (v) => String(Math.round(v * 1e5) / 1e5);

// parts: [{ name, mesh, at: [x, y] }]
export function threeMF(parts, title) {
  const objects = parts.map(({ name, mesh }, i) => {
    const v = [], t = [];
    for (let k = 0; k < mesh.pos.length; k += 3) v.push(`<vertex x="${num(mesh.pos[k])}" y="${num(mesh.pos[k + 1])}" z="${num(mesh.pos[k + 2])}"/>`);
    for (let k = 0; k < mesh.tri.length; k += 3) t.push(`<triangle v1="${mesh.tri[k]}" v2="${mesh.tri[k + 1]}" v3="${mesh.tri[k + 2]}"/>`);
    return `<object id="${i + 1}" type="model" name="${name}"><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object>`;
  });
  const items = parts.map(({ at }, i) => `<item objectid="${i + 1}" transform="1 0 0 0 1 0 0 0 1 ${num(at?.[0] || 0)} ${num(at?.[1] || 0)} 0"/>`);
  const model = `${xmlHead}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${title.replace(/[<&>]/g, ' ')}</metadata><resources>${objects.join('')}</resources><build>${items.join('')}</build></model>`;
  return zipSync({
    '[Content_Types].xml': strToU8(`${xmlHead}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`),
    '_rels/.rels': strToU8(`${xmlHead}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="r0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`),
    '3D/3dmodel.model': strToU8(model),
  });
}

// Lays parts next to each other on the plate, along y.
export function layOut(list) {
  let y = 0;
  return list.map((q) => {
    const p = q.mesh.pos; let lo = [1e9, 1e9], hi = [-1e9, -1e9];
    for (let i = 0; i < p.length; i += 3) for (const c of [0, 1]) { lo[c] = Math.min(lo[c], p[i + c]); hi[c] = Math.max(hi[c], p[i + c]); }
    const at = [-(lo[0] + hi[0]) / 2, y - lo[1]]; y += hi[1] - lo[1] + 8;
    return { ...q, at };
  });
}

export const zip = (files) => zipSync(files, { level: 6 });
