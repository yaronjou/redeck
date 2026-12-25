import { COLORS, setAccent, accent, swatches } from './common.js';
const host = document.getElementById('hero'), up = document.documentElement.lang === 'he' ? '../' : './';
let view = null;
swatches(document.getElementById('frame'), COLORS, accent(), (k) => { const c = setAccent(k); view?.color('frame', c); });

// The 3D stand replaces the picture when the browser is ready for it
const start = async () => {
  const S = await import('./scene.js');
  if (!S.canDraw()) return;
  const [head, bin] = await Promise.all([fetch(up + 'models/hero.json').then((r) => r.json()), fetch(up + 'models/hero.bin').then((r) => r.arrayBuffer())]);
  const scene = Object.fromEntries(Object.entries(head.parts).map(([n, [a, c, b, t]]) => [n, { pos: new Float32Array(bin.slice(a, a + c * 4)), tri: new Uint32Array(bin.slice(b, b + t * 4)) }]));
  view = S.createScene(host, { screen: up + 'img/screen-main.webp', still: true });
  if (!view) return;
  view.color('frame', COLORS[accent()]); view.show({ scene, place: head.place, size: head.size });
  host.classList.add('live');
};
(window.requestIdleCallback || setTimeout)(() => start().catch(() => {}));

// Scenes in the live deck
const deck = document.getElementById('deck'), said = document.getElementById('scenetext'), texts = JSON.parse(said.dataset.texts);
const glass = deck.parentElement, fit = () => { deck.style.transform = `scale(${glass.clientWidth / 844})`; };
new ResizeObserver(fit).observe(glass); fit();
document.querySelector('.scenes').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('.scenes button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  said.textContent = texts[b.dataset.scene];
  deck.contentWindow.postMessage({ scene: b.dataset.scene }, location.origin);
});
