/* Applies the saved System/Light/Dark choice before the page paints, so there is no flash of the wrong theme.
   Only the theme word is stored on the device; no staff data is. */
'use strict';
(function () {
  var choice = 'system';
  try { choice = localStorage.getItem('navi-staff-theme') || 'system'; } catch (e) { /* private mode */ }
  var dark = choice === 'dark' || (choice === 'system' && !(window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches));
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme-choice', choice);
})();
