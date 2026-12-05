/* The unit page's views (PLAN.md §2j Part B; library/templates/library/unit.html, library/unit_views.py).
   Loaded in the page's head, before the first paint, for one thing only: board mode. "?board=1" in the address (the teacher's
   bookmark, SCREEN_RULE §3) puts data-board on <html>, and the stylesheet (library/static/library/css/unit.css) draws the board
   from it. The page itself never changes with the address's query: only this script reads it.
   Once the page is read: one view at a time. The address "#dersler" … names the open view; a view link, a "next" strip or the
   browser's back button changes it, and the page then shows its top. An address that names no view of the page opens the first
   view that has content (on the board: the first the board shows); an address of another kind ("#main", the skip link) is left
   to the browser. The board link and the "back to the page" link carry the open view along; on the board a lesson opens in its
   own board mode. Without scripting this file never runs and every view stands one under the other.
   No storage, no network, no HTML written: it sets attributes and classes only. */
(function () {
  'use strict';
  var root = document.documentElement;
  var board = /(?:^|[?&])board=1(?:&|$)/.test(window.location.search.slice(1));
  if (board) { root.setAttribute('data-board', '1'); }

  function list(nodes) { return Array.prototype.slice.call(nodes); }

  function start() {
    var body = document.querySelector('[data-views]');
    if (!body) { return; }
    var views = list(body.querySelectorAll('[data-view]'));
    if (!views.length) { return; }
    var links = list(document.querySelectorAll('[data-view-link]'));
    var boardLinks = list(document.querySelectorAll('[data-board-link]'));
    var pageLinks = list(document.querySelectorAll('[data-page-link]'));
    var path = window.location.pathname;

    function usable(view) {
      return !(board && view.classList.contains('view--page-only'));
    }
    function named(name) {
      for (var i = 0; i < views.length; i += 1) {
        if (views[i].id === name && usable(views[i])) { return views[i]; }
      }
      return null;
    }
    function first() {
      for (var i = 0; i < views.length; i += 1) {
        if (usable(views[i])) { return views[i]; }
      }
      return views[0];
    }
    function show(view) {
      views.forEach(function (v) { v.classList.toggle('is-open', v === view); });
      links.forEach(function (a) {
        if (a.getAttribute('data-view-link') === view.id) { a.setAttribute('aria-current', 'true'); } else { a.removeAttribute('aria-current'); }
      });
      boardLinks.forEach(function (a) { a.setAttribute('href', path + '?board=1#' + view.id); });
      pageLinks.forEach(function (a) { a.setAttribute('href', path + '#' + view.id); });
    }

    if (board) {
      list(body.querySelectorAll('[data-lesson-item] a[href]')).forEach(function (a) {
        var href = a.getAttribute('href');
        if (/^\/[^?#]*$/.test(href)) { a.setAttribute('href', href + '?board=1'); }
      });
    }
    show(named(window.location.hash.slice(1)) || first());
    window.addEventListener('hashchange', function () {
      var name = window.location.hash.slice(1);
      var view = named(name);
      if (!view) {
        var any = views.some(function (v) { return v.id === name; });
        if (!any) { return; }  // not a view's address: the browser's own jump stands
        view = first();
      }
      show(view);
      window.scrollTo(0, 0);
    });
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', start); } else { start(); }
})();
