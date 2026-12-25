import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export const canDraw = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2')); } catch { return false; } };

// Smooth shading on curves, crisp edges elsewhere
function geometry({ pos, tri }, crease = 0.9) {
  const n = tri.length, p = new Float32Array(n * 3), nor = new Float32Array(n * 3), fn = new Float32Array(n), key = new Map(), at = new Int32Array(pos.length / 3);
  for (let i = 0; i < at.length; i++) { const k = `${Math.round(pos[i * 3] * 500)},${Math.round(pos[i * 3 + 1] * 500)},${Math.round(pos[i * 3 + 2] * 500)}`; if (!key.has(k)) key.set(k, key.size); at[i] = key.get(k); }
  const faces = Array.from({ length: key.size }, () => []);
  for (let f = 0; f < n; f += 3) {
    const [a, b, c] = [tri[f] * 3, tri[f + 1] * 3, tri[f + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    fn[f] = uy * vz - uz * vy; fn[f + 1] = uz * vx - ux * vz; fn[f + 2] = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) { faces[at[tri[f + k]]].push(f); p.set(pos.subarray(tri[f + k] * 3, tri[f + k] * 3 + 3), (f + k) * 3); }
  }
  for (let f = 0; f < n; f += 3) {
    const l = Math.hypot(fn[f], fn[f + 1], fn[f + 2]) || 1;
    for (let k = 0; k < 3; k++) {
      let x = 0, y = 0, z = 0;
      for (const g of faces[at[tri[f + k]]]) { const m = Math.hypot(fn[g], fn[g + 1], fn[g + 2]) || 1; if ((fn[f] * fn[g] + fn[f + 1] * fn[g + 1] + fn[f + 2] * fn[g + 2]) / (l * m) > crease) { x += fn[g]; y += fn[g + 1]; z += fn[g + 2]; } }
      const m = Math.hypot(x, y, z) || 1; nor.set([x / m, y / m, z / m], (f + k) * 3);
    }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.BufferAttribute(p, 3)); o.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return o;
}

export function createScene(host, { screen, plate = false, still = false, onFail } = {}) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { onFail?.(e); return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.02;
  host.append(renderer.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 10, 4000), pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.05).texture; scene.environmentIntensity = 0.55;
  cam.up.set(0, 0, 1);
  const sun = new THREE.DirectionalLight('#fff6ea', 2.3); sun.position.set(-160, -120, 330); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 260, bottom: -260, near: 50, far: 900 }); sun.shadow.radius = 7; sun.shadow.normalBias = 0.6; sun.shadow.bias = -0.0004;
  const fill = new THREE.DirectionalLight('#dfeaff', 0.5); fill.position.set(220, -160, 120);
  scene.add(sun, fill, sun.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.ShadowMaterial({ opacity: 0.2 })); floor.receiveShadow = true; floor.position.z = -2.2; scene.add(floor);

  const mats = {
    body: new THREE.MeshStandardMaterial({ color: '#e7e3d8', roughness: 0.78 }),
    frame: new THREE.MeshStandardMaterial({ color: '#6d8a6c', roughness: 0.62 }),
    phone: new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.32, metalness: 0.35 }),
    screen: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    test: new THREE.MeshStandardMaterial({ color: '#c3c6c0', roughness: 0.8 }),
  };
  if (screen) new THREE.TextureLoader().load(screen, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; mats.screen.map = t; mats.screen.needsUpdate = true; draw(); });
  else mats.screen.color.set('#0c0f12');

  const desk = new THREE.Group(), print = new THREE.Group(); scene.add(desk, print); print.visible = false;
  const target = new THREE.Vector3(0, 46, 27);
  const ctl = new OrbitControls(cam, renderer.domElement);
  ctl.enablePan = false; ctl.enableDamping = true; ctl.dampingFactor = 0.09; ctl.minPolarAngle = 0.12; ctl.maxPolarAngle = Math.PI / 2 - 0.04; ctl.enableZoom = !still;
  renderer.domElement.style.touchAction = 'pan-y';
  let mode = 'desk', radius = 100, w = 1, h = 1, raf = 0, idle = 0, fly = null, size = null;
  const VIEWS = { front: [-0.42, -1, 0.62], back: [0.55, 1, 0.62], side: [-1, -0.12, 0.32], print: [-0.25, -1, 1.35] };

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  function place(dir) { const d = new THREE.Vector3(...dir).normalize(); const f = radius / Math.sin((cam.fov * Math.PI) / 360) / Math.min(1, w / h * 0.98) * 0.86; return target.clone().addScaledVector(d, f); }
  function look(name, now) {
    for (const l of labels) { l.line.visible = name === 'front' && mode === 'desk'; l.el.hidden = !l.line.visible; }
    const to = place(VIEWS[name] || VIEWS.front);
    if (now || reduce.matches) { cam.position.copy(to); ctl.target.copy(target); ctl.update(); draw(); return; }
    fly = { from: cam.position.clone(), to, t0: ctl.target.clone(), t: 0 }; draw();
  }
  const labels = [];
  function dims(p) {
    for (const l of labels.splice(0)) { l.el.remove(); desk.remove(l.line); }
    if (!p || still === 'nodims') return;
    const mk = (a, b, text, at = 0.5) => {
      const v = new THREE.Vector3().subVectors(b, a).normalize(), up = Math.abs(v.z) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1).cross(v), t = up.multiplyScalar(3);
      const pts = [a, b, a.clone().add(t), a.clone().sub(t), b.clone().add(t), b.clone().sub(t)];
      const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#2b3a33', transparent: true, opacity: 0.55 })); desk.add(line);
      const el = document.createElement('span'); el.className = 'dim'; el.textContent = text; el.dir = 'ltr'; host.append(el); labels.push({ el, line, mid: a.clone().lerp(b, at) });
    };
    const x = p.width / 2, V = (a, b, c) => new THREE.Vector3(a, b, c);
    mk(V(-x, -20, -2), V(x, -20, -2), `${p.width.toFixed(0)} mm`);
    mk(V(x + 15, 0, -2), V(x + 15, p.depth, -2), `${p.depth.toFixed(0)} mm`, 0.12);
    mk(V(-x - 14, p.depth - 40, -2), V(-x - 14, p.depth - 40, p.height), `${p.height.toFixed(0)} mm`);
  }
  function clear(g) { g.traverse((o) => { if (o.geometry && !o.userData.keep) o.geometry.dispose(); }); g.clear(); }
  const mesh = (m, mat) => { const o = new THREE.Mesh(geometry(m), mat); o.castShadow = o.receiveShadow = true; return o; };

  function show(r) {
    clear(desk); clear(print);
    const { scene: s, place: q } = r;
    const parts = { body: mesh(s.body, mats.body), frame: mesh(s.frame, mats.frame), key: mesh(s.key, mats.frame), phone: mesh(s.phone, mats.phone) };
    Object.values(parts).forEach((o) => desk.add(o));
    // Lit screen
    const L = q.activeL / 2, W = q.activeW / 2, rad = Math.max(0.6, q.R - (q.W - q.activeW) / 2), sh = new THREE.Shape();
    sh.moveTo(-L + rad, -W); sh.lineTo(L - rad, -W); sh.absarc(L - rad, -W + rad, rad, -Math.PI / 2, 0); sh.lineTo(L, W - rad); sh.absarc(L - rad, W - rad, rad, 0, Math.PI / 2); sh.lineTo(-L + rad, W); sh.absarc(-L + rad, W - rad, rad, Math.PI / 2, Math.PI); sh.lineTo(-L, -W + rad); sh.absarc(-L + rad, -W + rad, rad, Math.PI, Math.PI * 1.5);
    const g = new THREE.ShapeGeometry(sh, 16), P = g.attributes.position, uv = g.attributes.uv, A = 844 / 390, a = L / W, ku = Math.min(1, a / A), kv = Math.min(1, A / a);
    for (let i = 0; i < P.count; i++) uv.setXY(i, 0.5 + (P.getX(i) / (2 * L)) * ku, 0.5 + (P.getY(i) / (2 * W)) * kv);
    const scr = new THREE.Mesh(g, mats.screen), M = new THREE.Matrix4().fromArray(q.face);
    scr.applyMatrix4(new THREE.Matrix4().makeTranslation(q.cx, q.cy, q.glass + 0.04)); scr.applyMatrix4(M); desk.add(scr);
    for (const x of [-1, 1]) for (const y of [12, q.depth - 12]) { const f = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 2.4, 24), mats.phone); f.rotation.x = Math.PI / 2; f.position.set(x * (q.w / 2 - 20), y, -1); desk.add(f); }
    size = r.size; dims(plate ? r.size : null);
    if (r.files && plate) {
      // The parts as they lie on the printer
      const bed = new THREE.Mesh(new THREE.BoxGeometry(256, 256, 3), new THREE.MeshStandardMaterial({ color: '#2a302d', roughness: 0.95 })); bed.position.z = -1.6; bed.receiveShadow = true; print.add(bed);
      const grid = new THREE.GridHelper(250, 25, '#55605a', '#414a45'); grid.rotation.x = Math.PI / 2; grid.position.z = 0.02; print.add(grid);
      const put = (n, mat, x, y) => { const o = mesh(r.files[n], mat); o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox; o.position.set(x - (b.min.x + b.max.x) / 2, y - (b.min.y + b.max.y) / 2, 0); print.add(o); };
      put('fit_test', mats.test, 0, -76); put('color_frame', mats.frame, 0, 20); put('side_button', mats.frame, 0, 82);
    }
    setMode(mode, true);
  }
  function setMode(m, now) {
    mode = m; desk.visible = m === 'desk'; print.visible = m === 'print'; floor.visible = m === 'desk';
    if (m === 'print') { target.set(0, 0, 0); radius = 168; } else if (size) { target.set(0, size.depth * 0.42, size.height * (plate ? 0.3 : 0.42)); radius = Math.hypot(size.width, size.depth, size.height) / 2 * (plate ? 1.12 : 1); }
    sun.target.position.copy(target); look(m === 'print' ? 'print' : 'front', now);
  }
  function resize() { const b = host.getBoundingClientRect(); if (!b.width || !b.height) return; const first = w === 1 || Math.abs(b.width / w - 1) > 0.08; w = b.width; h = b.height; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); if (first || still) look(mode === 'print' ? 'print' : 'front', true); draw(); }
  new ResizeObserver(resize).observe(host);
  const v = new THREE.Vector3();
  function frame() {
    raf = 0; let more = idle-- > 0;
    if (fly) { fly.t = Math.min(1, fly.t + 0.035); const e = 1 - (1 - fly.t) ** 3; cam.position.lerpVectors(fly.from, fly.to, e); ctl.target.lerpVectors(fly.t0, target, e); if (fly.t >= 1) fly = null; more = true; }
    ctl.update(); renderer.render(scene, cam);
    for (const l of labels) { v.copy(l.mid).project(cam); l.el.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) / 2) * w}px,${((1 - v.y) / 2) * h}px)`; }
    if (more) raf = requestAnimationFrame(frame);
  }
  function draw() { idle = Math.max(idle, 2); if (!raf) raf = requestAnimationFrame(frame); }
  ctl.addEventListener('change', () => { idle = 20; if (!raf) raf = requestAnimationFrame(frame); }); ctl.addEventListener('start', () => { fly = null; idle = 40; draw(); });
  resize();
  return { show, setMode, look, draw, color(part, c) { mats[part].color.set(c); draw(); }, picture() { renderer.render(scene, cam); return renderer.domElement.toDataURL('image/webp', 0.92); }, setScreen(url) { new THREE.TextureLoader().load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; mats.screen.map = t; mats.screen.needsUpdate = true; draw(); }); } };
}
