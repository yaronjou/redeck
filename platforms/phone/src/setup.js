// The first page a new phone opens. It is not encrypted, so it holds nothing: it helps the phone trust the computer's certificate,
// then moves to the encrypted address. What follows # in the address stays on the phone until then.
(function () {
  var secure = 'https://' + location.hostname + ':' + (Number(location.port) - 1), box = document.querySelector('.st'), apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  function check(yes, no) { fetch(secure + '/icon.svg', { mode: 'no-cors', cache: 'no-store' }).then(yes, no); }
  function enter() { location.replace(secure + '/' + location.hash); }
  var steps = apple
    ? ['Tap <b>Get certificate</b>, then <b>Allow</b>.', 'Open <b>Settings</b>, tap <b>Profile Downloaded</b>, then <b>Install</b>.', 'In Settings: <b>General › About › Certificate Trust Settings</b>. Turn on <b>Redeck</b>.']
    : ['Tap <b>Get certificate</b>.', 'Open <b>Settings</b> and search for <b>CA certificate</b>. Choose <b>Install anyway</b>.', 'Pick the file <b>redeck.crt</b>.'];
  function guide() {
    box.innerHTML = '<div><h1>Set up once</h1><p>This lets the phone talk to your computer over an encrypted connection.</p><a class="go" href="' + (apple ? '/redeck.mobileconfig' : '/redeck.crt') + '">Get certificate</a></div><div><ol>' + steps.map(function (s) { return '<li><span>' + s + '</span></li>'; }).join('') + '</ol><p>The deck opens by itself when you come back here.</p></div>';
    setInterval(function () { if (!document.hidden) check(enter, function () {}); }, 2000);
  }
  check(enter, guide);
})();
