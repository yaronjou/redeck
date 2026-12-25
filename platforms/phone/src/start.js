// Pairs with a code from the computer's screen, or starts the deck with the code this phone already has.
(function () {
  var LINK = '<svg viewBox="0 0 200 200" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><rect x="20" y="62" width="42" height="76" rx="11"/><rect x="92" y="60" width="88" height="60" rx="10"/><path d="M116 138h40"/><path d="M70 100h14" stroke="#9db89c" stroke-dasharray="1 9"/></svg>';
  function show(title, text, bad) {
    var e = document.querySelector('.st'); if (!e) { e = document.createElement('div'); e.className = 'st'; document.body.appendChild(e); }
    var b0 = document.activeElement; if (b0 && e.contains(b0)) b0.blur();
    e.innerHTML = LINK + '<div><h1></h1><p></p><p class="bad"></p></div>';
    e.querySelector('h1').textContent = title; e.querySelector('p').textContent = text; e.querySelector('.bad').textContent = bad || '';
    DeckClient.tell({ redeck: 'shown' });
  }
  // Inside the Mac's deck: there is always a way back, and the code is typed instead of scanned.
  function back(box) {
    if (!DeckClient.up) return;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'go back'; b.textContent = 'Back to Mac'; b.onclick = function () { DeckClient.tell({ redeck: 'back' }); }; box.appendChild(b);
  }
  function typed(why) {
    show('Connect this PC', 'In Redeck on the PC, choose Add Phone. Type the code next to the picture.', why);
    var box = document.querySelector('.st > div'), f = document.createElement('form'), bad = box.querySelector('.bad');
    f.innerHTML = '<input class="ty" placeholder="ABCD-2345" maxlength="12" autocapitalize="characters" autocorrect="off" autocomplete="off" spellcheck="false"><button class="go">Connect</button>';
    f.onsubmit = function (e) {
      e.preventDefault(); var c = f.querySelector('input').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length !== 8) { bad.textContent = 'The code has 8 letters and numbers.'; return; }
      f.querySelector('input').blur(); pairWith(c);
    };
    f.querySelector('.go').onclick = f.onsubmit;   // the page's rules allow no form to be sent
    box.insertBefore(f, bad); back(f);
  }
  function hide() { var e = document.querySelector('.st'); if (e) e.parentNode.removeChild(e); }
  function unpaired(why) { DeckClient.code(''); if (DeckClient.up) { typed(why); return; } show('Connect your computer', 'Open Redeck on the computer, choose Add Phone, and point this phone’s camera at the code.', why); }
  DeckClient.onUnpaired = function () { unpaired('This phone is not connected any more.'); };

  function start() {
    var q = new URLSearchParams(location.search);
    if (q.get('page')) try { localStorage.setItem('page-phone', q.get('page')); } catch (e) {}   // for screenshots
    (function ask(n) {
      DeckClient.send('GET', '/hello', null, function (s) {
        if (s === 200) { hide(); PD.boot(document.body); } else { if (n > 0) { show('Looking for your computer', 'Turn it on and keep both on the same Wi-Fi.'); back(document.querySelector('.st > div')); } setTimeout(function () { ask(n + 1); }, 1500); }
      }, 5000);
    })(0);
  }

  var pair = (/[#&]pair=([\w-]+)/.exec(location.hash) || [])[1];
  if (DeckClient.stranger) { show('Open Redeck by itself', 'This page can’t be shown inside another one.'); return; }
  if (!pair) { if (DeckClient.code()) start(); else unpaired(); return; }
  pairWith(pair);
  function pairWith(secret) {
  show('Connecting…', 'This takes a second.');
  var model = /iPad/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Browser';
  DeckClient.kept = '';
  DeckClient.send('POST', '/pair', { secret: secret, name: model, model: model }, function (s, j) {
    if (s === 200) { DeckClient.code(j.token); start(); } else unpaired(s ? 'This code is wrong, was already used or ran out. Look at the PC for the current one.' : 'The computer did not answer.');
  });
  }
})();
