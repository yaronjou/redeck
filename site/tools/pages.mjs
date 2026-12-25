// Writes the HTML pages in both languages from src/pages/text.js.
import fs from 'node:fs';
import cfg from '../site.config.js';
import { text } from '../src/pages/text.js';
const data = JSON.parse(fs.readFileSync(new URL('../src/data/phones.json', import.meta.url)));
const root = new URL('../', import.meta.url);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const FRAMES = ['sage', 'orange', 'butter', 'cobalt', 'plum', 'graphite'], BODY = ['bone', 'white', 'grey', 'black'];

function shell(lang, page, t, body) {
  const up = lang === 'he' ? '../' : './', dir = lang === 'he' ? 'rtl' : 'ltr';
  const f = page === 'index' ? './' : `./${page}.html`, other = lang === 'he' ? `../${page === 'index' ? '' : page + '.html'}` : `./he/${page === 'index' ? '' : page + '.html'}`;
  const link = (p, l) => `<a href="${p === 'index' ? './' : `./${p}.html`}"${p === page ? ' aria-current="page"' : ''}>${l}</a>`;
  void f;
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t[page].title)}</title>
<meta name="description" content="${esc(t[page].desc)}">
<meta property="og:title" content="${esc(t[page].title)}">
<meta property="og:description" content="${esc(t[page].desc)}">
${cfg.domain ? `<meta property="og:image" content="${cfg.domain}/img/share.jpg">\n<link rel="canonical" href="${cfg.domain}/${lang === 'he' ? 'he/' : ''}${page === 'index' ? '' : page}">\n${['en', 'he'].map((l) => `<link rel="alternate" hreflang="${l}" href="${cfg.domain}/${l === 'he' ? 'he/' : ''}${page === 'index' ? '' : page}">\n`).join('')}` : ''}<link rel="icon" href="${up}img/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/src/styles.css">
</head>
<body class="p-${page}">
<a class="skip" href="#main">${t.skip}</a>
<header class="top">
<a class="brand" href="./"><svg viewBox="0 0 40 24" aria-hidden="true"><path d="M7 1h22c4 0 6.500 2.500 7.300 6l2.500 10c.9 3.500-1 6-4.800 6H6c-3.500 0-5.500-2.500-4.800-6L3 6c.7-3 2-5 4-5z" fill="var(--frame)"/><path d="M9.500 5h18c2.500 0 4 1.200 4.600 3.500l1.500 6.500c.6 2.500-.6 4-3 4H8c-2.200 0-3.400-1.500-3-4l1.200-7C6.600 6 7.600 5 9.500 5z" fill="#14191a"/></svg>${esc(cfg.name)}</a>
<nav aria-label="${t.navLabel}">${link('stand', t.nav.stand)}${link('setup', t.nav.setup)}${cfg.repo ? `<a href="${cfg.repo}">${t.nav.code}</a>` : `<span class="soon" title="${t.codeSoon}">${t.nav.code}</span>`}<a class="lang" href="${other}" hreflang="${lang === 'he' ? 'en' : 'he'}" lang="${lang === 'he' ? 'en' : 'he'}">${lang === 'he' ? 'English' : 'עברית'}</a></nav>
</header>
<main id="main">
${body}
</main>
<footer class="foot">
<p>${t.foot.credit(cfg)}</p>
<p>${t.foot.marks}</p>
<p>${t.foot.privacy}</p>
</footer>
<script type="module" src="/src/ui/${page}.js"></script>
</body>
</html>
`;
}
const swatch = (id, names, label) => `<div class="swatches" id="${id}" role="radiogroup" aria-label="${label}" data-names="${esc(JSON.stringify(names))}"></div>`;

function home(t, up) {
  const h = t.index;
  return `
<section class="hero">
<div class="say">
<h1>${h.h1}</h1>
<p class="lead">${h.lead}</p>
<p class="go"><a class="btn" href="./stand.html">${h.cta}</a><a class="btn quiet" href="./setup.html">${h.cta2}</a></p>
</div>
<div class="view" id="hero"><img src="${up}img/hero.webp" alt="${h.alt}" width="1600" height="1100"></div>
<div class="tint"><span>${h.tint}</span>${swatch('frame', t.colors, h.tint)}</div>
</section>
<section class="try" id="try">
<div class="tryhead"><h2>${h.tryH}</h2><p>${h.tryP}</p></div>
<div class="phone" dir="ltr"><div class="glass"><iframe id="deck" title="${h.frameTitle}" src="${up}demo/index.html?inset=30" loading="lazy" scrolling="no"></iframe></div></div>
<div class="scenes" role="group" aria-label="${h.scenesLabel}">${h.scenes.map((s, i) => `<button type="button" data-scene="${s.id}" aria-pressed="${i === 0}">${s.name}</button>`).join('')}</div>
<p class="scenetext" id="scenetext" aria-live="polite" data-texts="${esc(JSON.stringify(Object.fromEntries(h.scenes.map((s) => [s.id, s.text]))))}">${h.scenes[0].text}</p>
</section>
<section class="parts">
<figure><img src="${up}img/parts.webp" alt="${h.partsAlt}" width="1600" height="1100" loading="lazy"></figure>
<div><h2>${h.partsH}</h2><p>${h.partsP}</p><p class="go"><a class="btn" href="./stand.html">${h.cta}</a></p></div>
</section>
<section class="facts">
<h2>${h.needH}</h2>
<dl>${h.need.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>
</section>
<section class="honest">
<h2>${h.honestH}</h2>
<ul>${h.honest.map((x) => `<li>${x}</li>`).join('')}</ul>
</section>`;
}

function stand(t) {
  const h = t.stand, g = (label, list, note) => `<optgroup label="${label}">${list.map((p) => `<option value="${p.id}">${esc(p.name)}${note || ''}</option>`).join('')}</optgroup>`;
  const ready = [...data.complete].reverse(), phones = ready.filter((p) => p.brand === 'Apple'), galaxy = ready.filter((p) => p.brand === 'Samsung'), sam = data.partial.filter((p) => p.brand === 'Samsung').reverse(), goo = data.partial.filter((p) => p.brand === 'Google').reverse();
  const num = (id, label, hint, attrs = '') => `<label class="num"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span><span class="mm"><input id="${id}" type="number" inputmode="decimal" step="0.1" ${attrs}><i>mm</i></span></label>`;
  return `
<section class="maker">
<div class="stage">
<div class="canvas" id="view"><p class="wait" id="wait">${h.building}</p></div>
<div class="views" role="group" aria-label="${h.viewLabel}"><button type="button" data-view="front" aria-pressed="true">${h.views.front}</button><button type="button" data-view="back" aria-pressed="false">${h.views.back}</button><button type="button" data-view="side" aria-pressed="false">${h.views.side}</button><button type="button" data-view="print" aria-pressed="false">${h.views.print}</button></div>
</div>
<form class="controls" id="form" autocomplete="off">
<h1>${h.h1}</h1>
<p class="untested">${h.untested}</p>
<label class="pick"><span>${h.phone}</span><select id="phone">${g(h.groups.apple, phones)}${g(h.groups.galaxy, galaxy)}${g(h.groups.samsung, sam)}${g(h.groups.google, goo)}<optgroup label="${h.groups.other}"><option value="other">${h.other}</option></optgroup></select></label>
<p class="source" id="source"></p>
<div class="measure" id="measure" hidden></div>
<div class="row2"><div><span class="lab">${h.frame}</span>${swatch('frame', t.colors, h.frame)}</div><div><span class="lab">${h.body}</span>${swatch('body', t.colors, h.body)}</div></div>
<fieldset><legend>${h.caseL}</legend><label class="check"><input type="checkbox" id="hasCase"><span>${h.hasCase}</span></label>
<div id="caseBox" hidden>${num('caseT', h.caseT, h.caseTh, 'min="0.4" max="3.5" value="1.5"')}${num('caseLip', h.caseLip, h.caseLiph, 'min="0" max="2.5" value="0.8"')}${num('caseButton', h.caseBtn, h.caseBtnh, 'min="0" max="2" value="0.5"')}</div></fieldset>
<fieldset><legend>${h.plugL}</legend><p class="hint">${h.plugP}</p>
${num('headW', h.plug.headW, h.plug.headWh, 'min="8" max="20" value="14"')}${num('headH', h.plug.headH, h.plug.headHh, 'min="10" max="26" value="18.4"')}${num('reach', h.plug.reach, h.plug.reachh, 'min="5" max="16" value="8.9"')}${num('front', h.plug.front, h.plug.fronth, 'min="2" max="6" value="4.1"')}</fieldset>
<fieldset><legend>${h.fitL}</legend><div class="seg" role="radiogroup" aria-label="${h.fitL}">${['tight', 'normal', 'loose'].map((f) => `<label><input type="radio" name="fit" value="${f}"${f === 'normal' ? ' checked' : ''}><span>${h.fit[f]}</span></label>`).join('')}</div><p class="hint">${h.fitP}</p>
<label class="pick small"><span>${h.bed}</span><select id="bed"><option value="180">180 mm</option><option value="220">220 mm</option><option value="256" selected>256 mm</option><option value="300">300 mm</option></select></label></fieldset>
</form>
</section>
<section class="get" id="get">
<div class="gethead"><h2>${h.getH}</h2><div class="seg" role="radiogroup" aria-label="${h.format}"><label><input type="radio" name="format" value="stl" checked><span>STL</span></label><label><input type="radio" name="format" value="3mf"><span>3MF</span></label></div></div>
<p class="untested wide">${h.notes}</p>
<ol class="steps">
<li><h3>${h.s1}</h3><p>${h.s1p}</p><div class="dl"><button class="btn" type="button" data-part="fit_test">${h.parts.fit_test}</button><button class="btn" type="button" data-part="color_frame">${h.parts.color_frame}</button></div><p class="how">${h.s1how}</p></li>
<li><h3>${h.s2}</h3><p>${h.s2p}</p></li>
<li><h3>${h.s3}</h3><p>${h.s3p}</p><div class="dl"><button class="btn" type="button" data-part="stand_body">${h.parts.stand_body}</button><button class="btn" type="button" data-part="side_button">${h.parts.side_button}</button></div><p class="how">${h.s3how}</p></li>
</ol>
<p class="all"><button class="btn quiet" type="button" id="all">${h.all}</button><button class="btn quiet" type="button" id="share">${h.share}</button><span id="said" role="status"></span></p>
<details class="checks"><summary id="checksum">${h.checks}</summary><ul id="checks"></ul><p class="hint">${h.checksP}</p></details>
</section>
<section class="ask" id="ask">
<div><h2>${h.askH}</h2><p>${h.askP}</p><p class="go"><button class="btn" type="button" id="copy">${h.copy}</button></p></div>
<textarea id="prompt" readonly dir="ltr" lang="en" aria-label="${h.promptLabel}"></textarea>
</section>
<section class="honest"><h2>${h.limitsH}</h2><ul>${h.limits.map((x) => `<li>${x}</li>`).join('')}</ul></section>
<script type="application/json" id="words">${JSON.stringify(h.js).replace(/</g, '\\u003c')}</script>`;
}

function setup(t) {
  const h = t.setup;
  return `
<article class="guide">
<h1>${h.h1}</h1>
<p class="lead">${h.lead}</p>
${h.sections(cfg).map((s) => `<section id="${s.id}"><h2>${s.h}</h2>${s.html}</section>`).join('\n')}
</article>`;
}

for (const lang of ['en', 'he']) {
  const t = text[lang], up = lang === 'he' ? '../' : './', out = new URL(lang === 'he' ? 'he/' : './', root);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(new URL('index.html', out), shell(lang, 'index', t, home(t, up)));
  fs.writeFileSync(new URL('stand.html', out), shell(lang, 'stand', t, stand(t)));
  fs.writeFileSync(new URL('setup.html', out), shell(lang, 'setup', t, setup(t)));
}
console.log('6 pages written');
