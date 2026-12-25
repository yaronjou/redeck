// The host may answer on http too. Move to https, which the copy buttons need.
if (location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) location.replace('https:' + location.href.slice(5));
export const COLORS = { sage: '#6d8a6c', orange: '#d9622f', butter: '#dfae3a', cobalt: '#2f5fb3', plum: '#7a4a63', graphite: '#42474a' };
export const BODIES = { bone: '#e7e3d8', white: '#f4f4f2', grey: '#a9aeac', black: '#2c2f30' };
export const he = document.documentElement.lang === 'he';
export const memory = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
export function setAccent(name) { const c = COLORS[name] || COLORS.sage; document.documentElement.style.setProperty('--frame', c); memory.set('frame', name); return c; }
export function accent() { const n = memory.get('frame'); return n in COLORS ? n : 'sage'; }
// Colour buttons: <div data-swatches="frame">
export function swatches(host, list, value, on) {
  const names = JSON.parse(host.dataset.names || '{}');
  host.innerHTML = Object.entries(list).map(([k, c]) => `<button type="button" class="sw" role="radio" aria-checked="${k === value}" aria-label="${names[k] || k}" title="${names[k] || k}" data-k="${k}" style="--c:${c}"></button>`).join('');
  host.addEventListener('click', (e) => { const b = e.target.closest('.sw'); if (!b) return; host.querySelectorAll('.sw').forEach((x) => x.setAttribute('aria-checked', String(x === b))); on(b.dataset.k); });
}
setAccent(accent());
