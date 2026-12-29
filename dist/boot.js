// Plain script, before the game's modules: if they cannot download or start, the entry screen says so and offers a retry.
// Start stays disabled until game.js has loaded the ship (loadShipAssets), so it can never be a button that does nothing.
(function () {
  var start = document.getElementById('start'), panel = document.getElementById('fallback'), slow = document.getElementById('boot-status');
  var ready = false, lost = null, mine = false;
  function show(title, text) {
    if (!panel.classList.contains('hidden')) return; // a more specific message is already up
    panel.querySelector('h2').textContent = title;
    panel.querySelector('p').textContent = text;
    panel.classList.remove('hidden');
    slow.hidden = true; mine = true;
  }
  window.snBootFailed = function () {
    if (!ready) show('The game did not load', 'A game file could not be downloaded or started. Check your connection and try again.');
  };
  window.addEventListener('error', function (event) {
    if (event.error && /\.js/.test(event.filename || '') && !/\/lobby\.js/.test(event.filename)) window.snBootFailed(); // thrown while starting; an <img> or <link> failure has no error object
  });
  var timer = setTimeout(function () { if (!ready && panel.classList.contains('hidden')) slow.hidden = false; }, 25000);
  new MutationObserver(function (list, observer) {
    if (start.disabled) return;
    ready = true; if (mine) panel.classList.add('hidden'); // it recovered
    slow.hidden = true; clearTimeout(timer); observer.disconnect();
  }).observe(start, { attributes: true, attributeFilter: ['disabled'] });
  // Phones can take the graphics context away and not give it back.
  var sea = document.getElementById('sea');
  sea.addEventListener('webglcontextlost', function () {
    clearTimeout(lost);
    lost = setTimeout(function () { show('The picture was lost', 'Your device stopped drawing the game, usually because memory ran low. Close other tabs and try again.'); }, 4000);
  });
  sea.addEventListener('webglcontextrestored', function () { clearTimeout(lost); });
})();
