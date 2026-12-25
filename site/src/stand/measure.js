// Turns what a visitor measured with a ruler into a phone the generator can use.
// Each field: id, group, plausible range in mm. Nothing here has a silent default.
export const FIELDS = [
  { id: 'len', group: 'body', min: 110, max: 185 },
  { id: 'wid', group: 'body', min: 55, max: 90 },
  { id: 'thk', group: 'body', min: 5, max: 13 },
  { id: 'diag', group: 'body', min: 120, max: 200 },
  { id: 'borderSide', group: 'screen', min: 0.8, max: 12 },
  { id: 'borderEnd', group: 'screen', min: 0.8, max: 25 },
  { id: 'btnFrom', group: 'buttons', min: 10, max: 150 },
  { id: 'btnTo', group: 'buttons', min: 14, max: 160 },
  { id: 'btnProud', group: 'buttons', min: 0, max: 1.5 },
  { id: 'volEdge', group: 'buttons', choice: ['same', 'other', 'none'] },
  { id: 'volFrom', group: 'buttons', min: 8, max: 150, when: (v) => v.volEdge && v.volEdge !== 'none' },
  { id: 'volTo', group: 'buttons', min: 12, max: 160, when: (v) => v.volEdge && v.volEdge !== 'none' },
  { id: 'camFrom', group: 'camera', min: 0, max: 60 },
  { id: 'camTo', group: 'camera', min: 5, max: 90 },
  { id: 'camEdgeFrom', group: 'camera', min: 0, max: 60 },
  { id: 'camEdgeTo', group: 'camera', min: 5, max: 90 },
  { id: 'camHigh', group: 'camera', min: 0.2, max: 7 },
  { id: 'portBack', group: 'port', min: 1.8, max: 7 },
];

// The diagonal gives the corner radius: a rounder corner makes the longest diagonal shorter.
export function radiusFromDiagonal(L, W, D) {
  const at = (r) => Math.hypot(L - 2 * r, W - 2 * r) + 2 * r;
  if (D >= at(0) - 0.05) return 1;
  let lo = 0, hi = W / 2;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (at(m) > D) lo = m; else hi = m; }
  return lo;
}

export function phoneFromMeasures(v, base = {}) {
  const errors = {}, num = {};
  for (const f of FIELDS) {
    if (f.when && !f.when(v)) continue;
    if (f.choice) { if (!f.choice.includes(v[f.id])) errors[f.id] = 'missing'; continue; }
    const q = Number(String(v[f.id] ?? '').replace(',', '.'));
    if (v[f.id] === '' || v[f.id] == null || Number.isNaN(q)) errors[f.id] = 'missing';
    else if (q < f.min || q > f.max) errors[f.id] = 'range';
    else num[f.id] = q;
  }
  const order = (a, b) => { if (num[a] != null && num[b] != null && num[b] <= num[a]) errors[b] = 'order'; };
  order('btnFrom', 'btnTo'); order('volFrom', 'volTo'); order('camFrom', 'camTo'); order('camEdgeFrom', 'camEdgeTo');
  if (num.diag && num.len && num.wid) {
    if (num.diag > Math.hypot(num.len, num.wid) + 0.6) errors.diag = 'diagLong';
    else if (radiusFromDiagonal(num.len, num.wid, num.diag) > 20) errors.diag = 'diagShort';
  }
  if (num.camEdgeTo > num.wid) errors.camEdgeTo = 'range';
  if (num.portBack >= num.thk) errors.portBack = 'range';
  if (Object.keys(errors).length) return { errors };
  // A ruler reads to about half a millimetre, so the corner is taken a little squarer than measured.
  const cornerR = Math.max(1.5, radiusFromDiagonal(num.len, num.wid, num.diag) - 0.7);
  const vol = v.volEdge === 'none' ? [] : [{ kind: 'volume', c: (num.volFrom + num.volTo) / 2, half: (num.volTo - num.volFrom) / 2, proud: num.btnProud }];
  return {
    errors: {},
    phone: {
      id: base.id || 'measured', name: base.name || 'My phone', measured: true, connector: base.connector || 'usb-c',
      len: num.len, wid: num.wid, thk: num.thk, cornerR,
      activeLen: num.len - 2 * num.borderEnd, activeWid: num.wid - 2 * num.borderSide,
      sideBtnC: (num.btnFrom + num.btnTo) / 2, sideBtnHalf: (num.btnTo - num.btnFrom) / 2, sideBtnProud: num.btnProud, btnZ: num.thk / 2,
      lowerButtons: v.volEdge === 'other' ? vol : [], upperButtons: v.volEdge === 'same' ? vol : [],
      portZ: num.portBack, camTop0: num.camFrom, camTop1: num.camTo, camSide0: num.camEdgeFrom, camSide1: num.camEdgeTo, camLensH: num.camHigh,
      speaker: null,
    },
  };
}
