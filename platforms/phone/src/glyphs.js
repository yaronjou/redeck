// Glyphs the core expects from the Mac's symbol library, drawn here so no system symbols are shipped.
(function () {
  var s = function (d) { return '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="' + d + '"/>'; };
  window.PD_SYMBOLS = {
    hand: s('M7.500 13V6.500a1.500 1.500 0 0 1 3 0V11M10.500 10.500V4.500a1.500 1.500 0 0 1 3 0V11M13.500 11V6a1.500 1.500 0 0 1 3 0v7M16.500 10a1.500 1.500 0 0 1 3 0v5c0 3.500-2.300 6-5.800 6-3 0-4.500-1.300-6-4l-2.600-4.200a1.500 1.500 0 0 1 2.500-1.600z'),
    hangup: s('M3 14.500c5-5 13-5 18 0l-2.200 2.300-3.800-1.600v-2.400c-2-.700-4-.700-6 0v2.400l-3.800 1.600z'),
    unshare: s('M3 5h18v11H3zM8 20h8M9.500 8l5 5M14.500 8l-5 5'),
    camoff: s('M3 7h11v10H3zM14 11l6-3.500v9L14 13M3 3l18 18'),
    chevdown: s('M6 9l6 6 6-6'), chevleft: s('M15 6l-6 6 6 6'),
    back10: s('M11 7L6 12l5 5M18 7l-5 5 5 5'), fwd10: s('M13 7l5 5-5 5M6 7l5 5-5 5')
  };
})();
