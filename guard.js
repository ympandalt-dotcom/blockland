/* Blockland guard. Loaded before the game; the game refuses to start if it fails.
 *
 * What it does: only runs on hosts you list, refuses to run inside someone else's iframe,
 * and blocks casual save/view-source shortcuts and the right-click menu.
 * What it can NOT do: stop anyone from cloning a public repo or reading the files the
 * browser downloads. See README.md. */
(function () {
  'use strict';

  // EDIT THIS: the address(es) where the game is allowed to run.
  var ALLOWED_HOSTS = ['ympandalt-dotcom.github.io', 'localhost', '127.0.0.1'];

  var ok = true;

  function lock() {
    ok = false;
    var show = function () {
      var d = document.createElement('div');
      d.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
        'background:#111;color:#fff;font:16px monospace;text-align:center;padding:24px';
      d.textContent = 'This copy of Blockland is not running on an authorised address (' +
        (location.hostname || 'unknown') + ').';
      document.body.textContent = '';
      document.body.appendChild(d);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }

  // 1. Domain lock
  if (ALLOWED_HOSTS.indexOf(location.hostname) === -1) lock();

  // 2. No embedding in other sites
  try {
    if (window.top !== window.self) lock();
  } catch (e) {
    lock();
  }

  // 3. Casual-copy deterrents (speed bumps only)
  window.addEventListener('keydown', function (e) {
    var k = (e.key || '').toLowerCase();
    var mod = e.ctrlKey || e.metaKey;
    if (e.key === 'F12' || (mod && (k === 'u' || k === 's' || k === 'p')) ||
        (mod && e.shiftKey && (k === 'i' || k === 'j' || k === 'c'))) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('dragstart', function (e) { e.preventDefault(); });

  try { console.log('%cBlockland — all rights reserved.', 'font-weight:bold'); } catch (e) { /* ignore */ }

  Object.defineProperty(window, '__vcGuard', {
    value: Object.freeze({ get ok() { return ok; } }),
    writable: false,
    configurable: false,
  });
})();
