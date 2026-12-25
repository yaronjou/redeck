// Pairs with a code from the computer's screen, or starts the deck with the code this phone already has.
(function () {
  var LINK = '<svg viewBox="0 0 200 200" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><rect x="20" y="62" width="42" height="76" rx="11"/><rect x="92" y="60" width="88" height="60" rx="10"/><path d="M116 138h40"/><path d="M70 100h14" stroke="#9db89c" stroke-dasharray="1 9"/></svg>';
  function show(title, text, bad) {
    var e = document.querySelector('.st'); if (!e) { e = document.createElement('div'); e.className = 'st'; document.body.appendChild(e); }
    e.innerHTML = LINK + '<div><h1></h1><p></p><p class="bad"></p></div>';
    e.querySelector('h1').textContent = title; e.querySelector('p').textContent = text; e.querySelector('.bad').textContent = bad || '';
  }
  function hide() { var e = document.querySelector('.st'); if (e) e.parentNode.removeChild(e); }
  function unpaired(why) { DeckClient.code(''); show('Connect your computer', 'Open Redeck on the computer, choose Add Phone, and point this phone’s camera at the code.', why); }
  DeckClient.onUnpaired = function () { unpaired('This phone is not connected any more.'); };

  function start() {
    var q = new URLSearchParams(location.search);
    if (q.get('page')) try { localStorage.setItem('page-phone', q.get('page')); } catch (e) {}   // for screenshots
    (function ask(n) {
      DeckClient.send('GET', '/hello', null, function (s) {
        if (s === 200) { hide(); PD.boot(document.body); } else { if (n > 0) show('Looking for your computer', 'Turn it on and keep both on the same Wi-Fi.'); setTimeout(function () { ask(n + 1); }, 1500); }
      }, 5000);
    })(0);
  }

  var pair = (/[#&]pair=([\w-]+)/.exec(location.hash) || [])[1];
  if (!pair) { if (DeckClient.code()) start(); else unpaired(); return; }
  show('Connecting…', 'This takes a second.');
  var model = /iPad/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Browser';
  DeckClient.kept = '';
  DeckClient.send('POST', '/pair', { secret: pair, name: model, model: model }, function (s, j) {
    if (s === 200) { DeckClient.code(j.token); start(); } else unpaired(s ? 'This code was already used or ran out. Choose Add Phone again.' : 'The computer did not answer.');
  });
})();
