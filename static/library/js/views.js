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
        if (!any) { return; }
        view = first();
      }
      show(view);
      window.scrollTo(0, 0);
    });
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', start); } else { start(); }
})();
