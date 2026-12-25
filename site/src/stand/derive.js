// Turns a phone and the visitor's choices into every number the stand needs.
// Only phone-dependent sizes change. Walls, gaps, snap and cable sizes keep their real values.
// All sizes in millimetres. Axes of the phone: "top" = earpiece end, side button edge is up in the stand.

export const FIXED = {
  tiltDeg: 45,
  clear: 0.4, // gap around the phone, each side
  lipGap: 0.4, // glass to frame
  frameT: 2.2,
  bezelSide: 4.5, // left, lower and upper border
  noseH: 8,
  cornerBase: 15,
  soft: 2,
  crown: 12,
  tailH: 7,
  profileRound: 3,
  tailRun: 38.0128, // from the crown to the back edge
  wall: 3,
  sideWall: 5.5,
  floorT: 4,
  ledge: 6, // rim that carries the phone's back
  backPlate: 4.6, // plate behind the phone
  footD: 12,
  footRecess: 1.2,
  tongueT: 1.3,
  bump: 0.7,
  exitW: 15,
  keyDeep: 7.6,
  keyGap: 0.25,
  touchGap: 0.1,
  minWall: 1.2,
};

export const PLUG_DEFAULT = {
  headW: 14, // along the wide side of the plug. An estimate until it is measured
  headH: 18.4, // front to back
  reach: 8.9, // how far the head stands out past the phone's end
  front: 4.1, // plug middle to the front of the head
  drop: 10.4, // plug middle to the middle of the cable
  cableD: 3.8,
};

// Fit classes move only the gaps that touch another part.
export const FITS = { tight: -0.1, normal: 0, loose: 0.15 };

export const OPTION_DEFAULTS = { caseT: 0, caseLip: 0, caseButton: 0, fit: 'normal', plug: PLUG_DEFAULT };

// Largest rounded-rectangle corner that stays outside the phone's measured corner curve.
// phone.corner holds points of the outline: [distance from the long side, distance from the end].
export function cornerRadius(phone) {
  if (phone.cornerR) return phone.cornerR;
  const pts = phone.corner;
  let lo = 0, hi = 40;
  const outside = (R) => {
    let worst = -Infinity;
    for (const [x, y] of pts) {
      if (x < R && y < R) worst = Math.max(worst, Math.hypot(R - x, R - y) - R);
    }
    return worst;
  };
  for (let i = 0; i < 50; i++) {
    const R = (lo + hi) / 2;
    if (outside(R) <= 0) lo = R; else hi = R;
  }
  return lo;
}

export class StandError extends Error {
  constructor(code, detail) { super(detail); this.code = code; }
}

const need = (phone, keys) => {
  const missing = keys.filter((k) => phone[k] == null);
  if (missing.length) throw new StandError('missing', missing.join(', '));
};

export function derive(phone, options = {}) {
  const o = { ...OPTION_DEFAULTS, ...options, plug: { ...PLUG_DEFAULT, ...(options.plug || {}) } };
  need(phone, ['len', 'wid', 'thk', 'activeLen', 'activeWid', 'sideBtnC', 'sideBtnHalf', 'sideBtnProud', 'portZ', 'camLensH']);
  const F = FIXED, plug = o.plug;
  const fitAdj = FITS[o.fit] ?? 0;
  const c = Math.cos((F.tiltDeg * Math.PI) / 180), s = Math.sin((F.tiltDeg * Math.PI) / 180);
  const clear = F.clear + fitAdj;
  const keyGap = F.keyGap + fitAdj * 0.6;
  const caseT = o.caseT;
  const cornerR = cornerRadius(phone);
  const gapAll = clear + caseT;
  const pl = phone.len + 2 * gapAll;
  const pw = phone.wid + 2 * gapAll;
  // The case's rim stands above the glass, so the frame moves up with it.
  const lipGap = F.lipGap + (caseT > 0 ? o.caseLip : 0);
  const pd = phone.thk + caseT + lipGap;
  const plugGap = 0.5;
  const slotOut = plug.reach + plugGap;
  const slotH = plug.headW + 3;
  const bezel = F.bezelSide;
  const bezelRight = Math.max(slotOut + 1.8, 5);
  const w = pl + bezel + bezelRight;
  const fh = 2 * bezel + pw;

  // Plate behind the phone: deep enough for the camera bump and for the frame's tongues.
  const camRoom = Math.max(0, phone.camLensH - caseT) + 0.89;
  const plate = Math.max(pd + F.backPlate, 12.39, pd + camRoom + 2.2);
  const extra = plate - 12.39;
  const crown = F.crown + extra;
  const ty = fh * c, tz = F.noseH + fh * s;
  const by = ty + crown * s, bz = tz - crown * c;
  const depth = by + F.tailRun;
  const run = depth - by, rise = bz - F.tailH;
  const sweepR = (run * run + rise * rise) / (2 * run);

  const x0 = -w / 2 + bezel, xr = x0 + pl, xm = x0 + pl / 2;
  const y0 = bezel, y1 = y0 + pw;
  const phoneX = x0 + gapAll;
  const portV = y0 + caseT + phone.wid / 2; // the phone rests on the pocket's lower edge
  const pocketR = Math.max(2, cornerR - 0.8) + caseT; // a little squarer than the phone

  const cornerTop = Math.max(8, Math.min(17, (bezel * Math.SQRT2 + 0.41421 * pocketR - 2.8) / 0.41421));

  // Opening over the screen. Phones with a home button get an opening for the whole front.
  const insetSide = (phone.wid - phone.activeWid) / 2;
  const insetEnd = phone.homeFromBottom != null
    ? phone.homeFromBottom - phone.homeD / 2
    : phone.insetEnd ?? (phone.len - phone.activeLen) / 2; // the narrower border when the two ends differ
  const marginFor = (inset) => Math.max(0.5, Math.min(1.1, inset - 1.2));
  const mSide = marginFor(insetSide), mEnd = marginFor(insetEnd);
  const viewL = phone.len - 2 * insetEnd + 2 * mEnd;
  const viewW = phone.activeWid + 2 * mSide;
  const viewR = phone.homeFromBottom != null ? 4 : Math.max(1, cornerR - insetSide + mSide);

  // Plug head against the frame's roof. Local height 0 is the body's face.
  const plugTop = -lipGap - (phone.thk - phone.portZ) + plug.front;
  const headRoomZ = Math.max(0.9, plugTop + 0.5);
  if (headRoomZ > F.frameT - 0.9) throw new StandError('plugFront', 'The plug head stands too far above the glass for this frame.');
  if (slotH / 2 + 5.5 + 3.4 > pw / 2 - pocketR * 0.35) throw new StandError('plugWidth', 'The plug head is too wide for this phone.');

  const tongueOff = Math.max(14, slotH / 2 + 5.5);
  const tongueV = [portV - tongueOff, portV + tongueOff];
  const tongueOut = F.tongueT + 0.8;
  const hp = pl / 2 + tongueOut;

  // Printed side button
  const sx = phoneX + phone.sideBtnC;
  const keyW = 2 * phone.sideBtnHalf + 6.2;
  const proud = caseT > 0 ? o.caseButton : phone.sideBtnProud;
  const keyReach = bezel + 2 * clear - proud - F.touchGap;

  // Buttons that must touch nothing: a relief along the edge they are on
  const reliefFor = (list) => list.length
    ? [Math.min(...list.map((b) => b.c - b.half)) - 2.6, Math.max(...list.map((b) => b.c + b.half)) + 2.6]
    : null;
  const lowerRelief = reliefFor(phone.lowerButtons || []);
  const upperRelief = reliefFor(phone.upperButtons || []);
  if (upperRelief) {
    // Volume keys beside the side button: keep a real wall between their hollow and the button's guide, or join them
    const guide = phone.sideBtnC - keyW / 2 - 2.5, end = Math.max(...phone.upperButtons.map((b) => b.c + b.half));
    if (upperRelief[0] < guide && upperRelief[1] > guide - 1.4) upperRelief[1] = end + 0.6 < guide - 1.4 ? guide - 1.4 : guide + 3;
  }

  const cam = phone.camTop0 == null ? null : {
    x0: phoneX + phone.camTop0 - 0.83 - caseT,
    x1: phoneX + phone.camTop1 + 2.8,
    v0: y1 - (gapAll + phone.camSide1 + 4.47),
    v1: y1 - (gapAll + phone.camSide0 - 0.83),
    depth: pd + camRoom,
  };
  // A camera hollow that ends just beside a tongue slot would leave a paper-thin fin. Join the two.
  if (cam && cam.x0 - x0 < 2.9 && cam.v0 < portV + tongueOff + 3.4) cam.x0 = x0 + 0.4;
  if (cam) {
    cam.x0 = Math.max(cam.x0, x0); cam.v1 = Math.min(cam.v1, y1); cam.v0 = Math.max(cam.v0, y0);
    const edge = cam.x0 < x0 + 1; // the hollow reaches the pocket's end wall
    const big = Math.max(7, pocketR);
    // bottom-left, bottom-right, top-right, top-left, as seen from the front
    cam.r = edge ? [cam.v0 < y0 + 1 ? big : 0.5, 3, 3, big] : [7, 7, 7, 7];
  }

  const sp = phone.speaker && phone.speaker.length ? phone.speaker : null;
  const sound = sp
    ? [y0 + caseT + Math.min(...sp) - 1.7, y0 + caseT + Math.max(...sp) + 1.85]
    : [portV - 20.5, portV + 20.5];
  // Something that stands out of the bottom end, such as a pen's cap, goes into the same channel
  if (phone.endBump) sound[0] = Math.min(sound[0], y0 + caseT + phone.endBump[0] - 1.2);
  // The channel may not end just beside a snap slot or the plug opening: that would leave a paper-thin fin. Join them.
  for (const [lo, hi] of [[tongueV[0] - 3.4, tongueV[0] + 3.4], [portV - slotH / 2, portV + slotH / 2], [tongueV[1] - 3.4, tongueV[1] + 3.4]]) {
    if (sound[1] > lo - 1.4 && sound[1] < lo) sound[1] = lo + 0.6;
    if (sound[0] < hi + 1.4 && sound[0] > hi) sound[0] = hi - 0.6;
  }

  return {
    phone, plug, options: o, F, c, s, clear, keyGap, caseT, cornerR, pocketR, pl, pw, pd, lipGap, slotOut, slotH, bezel, bezelRight,
    w, fh, plate, crown, ty, tz, by, bz, depth, sweepR, x0, xr, xm, y0, y1, phoneX, portV, cornerTop, viewL, viewW, viewR,
    headRoomZ, plugTop, tongueV, tongueOut, hp, sx, keyW, keyReach, lowerRelief, upperRelief, cam, camRoom, sound,
    exitX: w / 2 - 42, insetSide, insetEnd, mSide, mEnd,
    size: { width: w, depth, height: tz + F.frameT * c },
  };
}
