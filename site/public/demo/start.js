// Pictures come from the demo itself, not from a Mac.
(function () {
  var url = PD.api.url;
  PD.api.url = function (path, extra) {
    if (path === '/icon') return DEMO.icon(decodeURIComponent(/path=([^&]*)/.exec(extra || '')[1]));
    if (path === '/artwork') return DEMO.art;
    return url(path, extra);
  };
  PD.windowsPC = null;   // no PC to connect from the website
  PD.boot(document.body);
  DEMO.ready();
})();
