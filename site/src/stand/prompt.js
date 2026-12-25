// The text behind "Copy prompt": complete by itself, for a visitor whose phone is not in the list.
import { FIXED as F, PLUG_DEFAULT as P } from './derive.js';

export function makePrompt({ phone = null, plug = P, caseT = 0, repo = '' } = {}) {
  const known = phone ? `\nMy phone: ${phone.name}.${phone.len ? ` The maker's page gives ${phone.len} x ${phone.wid} x ${phone.thk} mm (${phone.source}).` : ''}` : '\nMy phone: [write the exact model here]';
  return `Make me a 3D-printable desk stand for my phone, as STL files (and STEP files if you can). Work in millimetres. Write code that builds the parts as closed solids (for example Python with build123d or CadQuery, or Manifold) and run it. Do not scale an existing mesh: walls, gaps and snap parts must keep the sizes below.
${known}
Case on the phone: ${caseT ? `yes, ${caseT} mm thick` : 'none'}. Cable: a U-shaped plug, whose cable runs back behind the phone.

STEP 1. FIND THE PHONE'S SIZES. DO NOT GUESS.
Look for a drawing or a spec page from the phone's maker (Apple publishes one PDF for each iPhone at https://developer.apple.com/accessories/dimensional-drawings/ . Samsung publishes drawings of its newer Galaxy phones at https://developer.samsung.com/mobile/accessories.html : they carry almost no numbers, but the PDF is a vector drawing at 1:1, so you can measure the lines; accept it only if length, width and thickness agree with the published size within 0.15 mm). Give the source of every number. For anything the maker does not publish, ask me to measure it with a ruler, and wait for my answer. "Top" is the earpiece end. You need:
 L, W, T        length, width, thickness without the camera
 RC             corner radius of the outline. If the maker gives points of the curve, use the largest circle that stays outside them. If nothing is known, ask me for the longest corner-to-corner diagonal D, solve D = hypot(L-2r, W-2r) + 2r, and use RC = r - 0.7
 AL, AW         length and width of the lit screen area (or the black border at the long side and at the short ends)
 HB, HD         only with a home button: its centre from the bottom end, and its diameter
 BC, BH, BP     side (power) button: centre from the top, half its length, how far it stands out
 VOL            every other button: from-to distance from the top, and which long edge it is on
 PZ             centre of the charging port, measured from the back
 CT0,CT1        camera bump, at its base with the slopes: from-to, measured from the top end
 CS0,CS1        camera bump: from-to, measured from the long edge that has the side button
 CH             camera bump height above the back, lenses included
 SP             the bottom openings (speaker, microphones): from-to between the middles of the outermost holes, measured from the long edge without the side button
And the cable plug, measured by me: head width ${plug.headW} (along the plug's wide side), head depth ${plug.headH} (front to back), REACH ${plug.reach} (how far the head stands out past the phone's end), FRONT ${plug.front} (from the plug's middle to the front of the head). These are estimates until I measure them, so ask me.

STEP 2. THE DESIGN
Three printed parts plus a test piece. The phone lies on its side at ${F.tiltDeg} degrees: its top end to the LEFT, the charging port to the RIGHT, the side button UP.
Coordinates: x along the phone, y back over the desk, z up. The "face" is the sloped front plane: its origin is (0, 0, ${F.noseH}), v runs up the slope along (0, cos45, sin45), n points at the viewer along (0, -sin45, cos45).
Given: CL = ${F.clear} (gap round the phone), LG = ${F.lipGap} (glass to frame), border B = ${F.bezelSide}, CASE = case thickness (0 without one).
 PL = L + 2CL + 2CASE,  PW = W + 2CL + 2CASE,  PD = T + CASE + LG  (the pocket)
 SO = REACH + 0.5,  SH = head width + 3  (the opening for the plug head)
 w = PL + B + SO + 1.8   (total width)       fh = PW + 2B   (height of the face along v)
 x0 = -w/2 + B   (left end of the pocket),   y0 = B   (its lower edge)
 The phone rests on the pocket's lower edge: port line PV = y0 + CASE + W/2.
 PLATE = max(12.39, PD + ${F.backPlate}, PD + CH + 3.1)   (depth of the solid plate behind the face)
 crown = ${F.crown} + PLATE - 12.39

A. Body (4 walls, 20% infill, printed base down, no supports)
 1. Side outline in (y, z): (0, 0), up to (0, ${F.noseH}), along the face to (fh cos45, ${F.noseH} + fh sin45), then "crown" mm square to the face, backwards and down, to (by, bz), then a hollow sweep (a circular arc whose centre is level with bz, behind the body) down to (by + ${F.tailRun.toFixed(0)}, ${F.tailH}), then straight down to z = 0. Round the corners behind the face by ${F.profileRound} (where the crown meets the sweep, and at the tail). Keep the two edges of the face sharp. Extrude over w.
 2. Round the four upright corners with radius ${F.cornerBase}, and the two upper corners of the face, seen square to the face, with radius 17 (less if the wall at the pocket's corner would fall under 2.8). Round by ${F.soft} the edge where the hollow sweep meets the side walls.
 3. Hollow it: ${F.wall} mm walls front and back, ${F.sideWall} mm at the sides, ${F.floorT} mm base with a large opening (w - 44 by depth - 42). Keep the plate of PLATE mm behind the face solid. Every large ceiling must lean 45 degrees or more, so nothing needs support. Bridges up to 13 mm are fine. Keep the tail solid where the sweep is flatter than 45 degrees.
 4. Pocket: PL x PW, depth PD, corner radius RC - 0.8 + CASE. Behind it a window through the plate, smaller by ${F.ledge} mm on each side, so the phone lies on a ${F.ledge} mm ledge. Window corner radius 8.
 5. Camera hollow: the bump's area plus 0.8 mm toward the top end and the near edge, 2.8 mm and 4.5 mm on the far sides, CH + 0.9 deeper than the pocket. Corner radius 7. If it ends less than 2.9 mm from the pocket's end wall, join it to that wall, or a thin fin stays beside the snap slot.
 6. Every other button gets a hollow in the pocket wall: 1.5 mm into the wall, as deep as the pocket, 2.6 mm longer than the button at each end.
 7. Plug opening at the right end: SO wide past the pocket, SH high, centred on PV, cut from the face to T - PZ + LG + head depth - FRONT + 0.8 deep, joined to the window so the cable passes when the phone is lifted out. Between the right side wall and 6 mm inside the pocket, leave the hollow behind the opening's upper edge solid, so that edge is not a bridge.
 8. A shallow channel along the pocket's right end wall, 1.5 mm to each side of that wall, as deep as the pocket, from SP minus 2 to SP plus 2. It must not reach the catches of the snap slots.
 9. Four snap slots for the frame, at v = PV +/- max(14, SH/2 + 5.5), left and right of the pocket: 6.8 wide, 11.2 deep, open to the pocket, reaching 2.35 past the pocket's edge. Each has a catch from 2.35 to 3.2 past the edge at a depth of 7.8 to 9.4, Its roof slants from 7.8 deep at the slot to 8.5 at the far side, its floor from 10.8 back to 9.4, so it prints without support.
 10. Side-button slot in the upper edge, centred on BC: 2BH + 6.2 + 0.5 wide, 7.85 deep, open to the outside. Inside it a guide groove 5 mm wider than the button part, 2.6 mm across, its middle 2.32 mm under the outer surface.
 11. Back: a row of upright air slots with round ends, 5 mm wide, from z = 18.5 to 33, every 10.4 mm, over w - 59 mm. A cable exit ${F.exitW} mm wide with a round top, from the base's upper side to z = 14.5, its middle 42 mm from the right side. Beside the cable, 16 mm from the back edge, two 2.4 x 5 mm slots through the base, 10 mm apart, for a zip tie. In the underside, 20 mm from the sides and 12 mm from the front and back edges, four round recesses ${(F.footD + 0.6).toFixed(1)} x ${F.footRecess} for rubber feet. A nick in the right edge of the face at v = the upper snap slot, 10 x 3.5 mm and 1.2 deep, to lift the frame.
B. Front frame (100% infill, outside face down): the same outer outline as the body, ${F.frameT} thick, lying on the face, outer edge broken by 0.7.
 Opening: the lit area plus m on each side, with m = border - 1.2, kept between 0.5 and 1.1. Corner radius: RC - border + m. With a home button: open the whole front except the outer edge, so button and camera stay free. The opening slopes: 0.6 mm thick at the inner lip, 2.2 mm wide slope up to full thickness. It prints outside down, so this slope is a short overhang of 1.6 mm. That is fine.
 A hollow under the frame for the plug head: SO x SH, 0.9 mm deep into the frame (deeper if the head stands more than 0.4 mm above the face), leaving at least 0.9 mm above it.
 Four spring tongues into the snap slots: ${F.tongueT} thick, 6 wide, 10.6 long, starting 0.8 mm outside the pocket, each with a ${F.bump} mm bump outward at 8.6 to 9 mm depth. From the bump to the tongue's tip runs a long slope, and from the bump back up a 45 degree one.
C. Side button (100% infill): a bar 2BH + 6.2 wide and 7.45 deep that slides into the slot from the front. It reaches from the body's outside to 0.1 mm before the phone's button: length B + 2CL - BP - 0.1. Two wings, 2.2 mm longer at each side and 1.2 mm thick, run in the guide groove. The wings' middle is 2.12 mm under the outside. A shallow dish on the outside (radius 60, 0.6 deep), a 1.2 mm chamfer on the inside front edge. It prints on its front.
D. Fit test: a 12 mm slice of the finished body behind the face, only a ring round the pocket with the plug opening, the snap slots and the button slot.

STEP 3. CHECK, AND SHOW ME THE RESULTS
 - Every part is one closed solid: each edge belongs to exactly two triangles.
 - Model the phone (real corners, buttons and camera bump) and the plug at rest. The overlap with body, frame and button must be 0. Lift phone and plug together 60 mm along n: still 0 with the body.
 - The frame covers no lit pixel and holds at least 0.7 mm of the phone's edge on every side.
 - No wall under 1.2 mm in the body, except the two lips of the button's guide (0.88 and 1.02). The frame's inner lip is 0.6.
 - Largest side under my printer's bed size. Ask me for it.
 - Show me a picture from the front, one from the back, and a cut through the plug.
 - Reference: an iPhone 12 (146.71 x 71.52 x 7.39, RC 11.3, PZ 3.69, lit area 139.77 x 64.58, side button 46.31 +/- 8.9 standing out 0.45, camera 3.43-36.30 by 3.43-34.13 and 1.51 high, SP 19.2-56.7, other buttons 23.1-59) must come out at 163.2 x 104 x 65.5 mm for the body, with a volume near 138.1 cm3.

STEP 4. GIVE ME
 stand_body, color_frame, side_button and fit_test as separate files, each turned the way it prints. Tell me to print fit_test and color_frame first, and which size to change if the fit is wrong. Say clearly that the design has not been tested in print for this phone.${repo ? `\n\nThe original generator, open source: ${repo}` : ''}`;
}
