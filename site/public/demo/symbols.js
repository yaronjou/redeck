// A few glyphs drawn for the demo. On a real deck the Mac supplies these from its own symbol library.
(function () {
  var s = function (d) { return '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="' + d + '"/>'; };
  window.PD_SYMBOLS = {
    hand: s('M8 12V5.500a1.500 1.500 0 0 1 3 0V11M11 10.500v-7a1.500 1.500 0 0 1 3 0v7M14 11V5a1.500 1.500 0 0 1 3 0v8.500c0 4-2.300 7-6 7-3 0-4.300-1.500-5.600-4L3.700 13a1.500 1.500 0 0 1 2.600-1.500L8 14'),
    hangup: s('M3 14.500c5-5 13-5 18 0l-2.200 2.300-3.800-1.600v-2.400c-2-.700-4-.700-6 0v2.400l-3.800 1.600z'),
    unshare: s('M3 5h18v11H3zM8 20h8M9.500 8l5 5M14.500 8l-5 5'),
    camoff: s('M3 7h11v10H3zM14 11l6-3.500v9L14 13M3 3l18 18'),
    chevdown: s('M6 9l6 6 6-6')
  };
})();
