(function () {
  'use strict';

  var PREFIX = 'dyg-progress/1/';
  var ORDER = PREFIX + '~order';
  var MAX_TESTS = 200;
  var KEPT_LATEST = 4;
  var DAY = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
  var QUESTION_KEY = /^[0-9a-f]{16}$/;

  function boardMode() {
    return /(?:^|[?&])board=1(?:&|$)/.test(window.location.search.slice(1));
  }

  function usable() {
    try {
      var probe = PREFIX + '~probe';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return true;
    } catch (error) {
      return false;
    }
  }

  function today() {
    var now = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  }

  function plain(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }
  function only(object, names) {
    return Object.keys(object).every(function (name) { return names.indexOf(name) >= 0; });
  }
  function count(value) {
    return typeof value === 'number' && Math.floor(value) === value && value >= 0 && value <= 9007199254740991;
  }

  function day(value) {
    return typeof value === 'string' && DAY.test(value);
  }
  function keptTests() {
    var tests = [];
    var old = false;
    for (var i = 0; i < window.localStorage.length; i += 1) {
      var name = window.localStorage.key(i);
      if (!name || name.indexOf(PREFIX) !== 0) continue;
      if (name === ORDER) old = true;
      if (name.charAt(PREFIX.length) === '~') continue;
      var record = null;
      try { record = JSON.parse(window.localStorage.getItem(name)); } catch (error) { record = null; }
      tests.push({ name: name, n: plain(record) && count(record.n) ? record.n : 0 });
    }
    if (old) {
      try { window.localStorage.removeItem(ORDER); } catch (error) { }
    }
    return tests;
  }
  function prune(tests, keep) {
    var others = tests.filter(function (entry) { return entry.name !== keep; });
    if (others.length < MAX_TESTS) return;
    others.sort(function (a, b) { return a.n - b.n; });
    others.slice(0, others.length - MAX_TESTS + 1).forEach(function (entry) { window.localStorage.removeItem(entry.name); });
  }
  function validAttempt(attempt, modes) {
    return plain(attempt) && only(attempt, ['day', 'mode', 'r']) && day(attempt.day) && modes.indexOf(attempt.mode) >= 0 &&
      plain(attempt.r) && Object.keys(attempt.r).every(function (name) {
        var verdict = attempt.r[name];
        return QUESTION_KEY.test(name) && (verdict === 'c' || verdict === 'w' || verdict === 'b');
      });
  }
  function valid(record, shape) {
    if (!plain(record) || !only(record, ['v', 'n', 'attempts', 'open']) || record.v !== 1 || !count(record.n)) return false;
    if (!Array.isArray(record.attempts) || !record.attempts.every(function (attempt) { return validAttempt(attempt, shape.modes); })) {
      return false;
    }
    var open = record.open;
    if (open === null || open === undefined) return true;
    return plain(open) && day(open.day) && shape.modes.indexOf(open.mode) >= 0 && typeof open.page === 'string' &&
      shape.unfinished(open, { count: count, plain: plain, only: only }) === true;
  }
  function forPage(root, shape) {
    if (!root || boardMode() || root.hasAttribute('data-progress-off')) return null;
    var page = root.getAttribute('data-progress-page');
    if (!page) return null;
    var key = PREFIX + window.location.pathname;
    var works = usable();
    shape = shape || { modes: [], unfinished: function () { return false; } };

    return {
      works: works,
      page: page,
      today: today,
      read: function () {
        if (!works) return null;
        try {
          var record = JSON.parse(window.localStorage.getItem(key));
          return valid(record, shape) ? record : null;
        } catch (error) {
          return null;
        }
      },
      write: function (record) {
        if (!works) return false;
        try {
          record.v = 1;
          if (record.attempts.length > KEPT_LATEST + 1) {
            record.attempts = [record.attempts[0]].concat(record.attempts.slice(-KEPT_LATEST));
          }
          var tests = keptTests();
          var top = tests.reduce(function (most, entry) { return Math.max(most, entry.n); }, 0);
          record.n = top + 1;
          prune(tests, key);
          window.localStorage.setItem(key, JSON.stringify(record));
          return record.n;
        } catch (error) {
          return false;
        }
      },
      forget: function () {
        try {
          window.localStorage.removeItem(key);
        } catch (error) {
          return false;
        }
        try { window.localStorage.removeItem(ORDER); } catch (error) { }
        return true;
      }
    };
  }

  window.DYGProgress = { forPage: forPage };
})();
