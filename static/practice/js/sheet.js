(function () {
  'use strict';

  var root = document.getElementById('sheet');
  if (!root) return;

  var start = root.querySelector('[data-part="start"]');
  var end = root.querySelector('[data-part="end"]');
  var work = root.querySelector('[data-part="work"]');
  var nav = root.querySelector('[data-part="nav"]');
  var position = root.querySelector('[data-part="position"]');
  var announce = root.querySelector('[data-part="announce"]');
  var screens = Array.prototype.slice.call(root.querySelectorAll('.sheet__screen'));
  var prevButton = root.querySelector('[data-action="prev"]');
  var nextButton = root.querySelector('[data-action="next"]');
  var finishButton = root.querySelector('[data-action="finish"]');
  var confirmBox = root.querySelector('[data-part="finish-confirm"]');

  var mode = null;
  var current = 0;
  var active = null;
  var items = Object.create(null);
  var checkedScreens = Object.create(null);
  var PAGE_ID = /^(?:q\d{1,6}(?:o\d{1,3})?|e\d{1,6})$/;
  var progress = window.DYGProgress ? window.DYGProgress.forPage(root, {
    modes: ['each', 'part'],
    unfinished: function (saved, is) {
      return is.only(saved, ['day', 'mode', 'page', 'screen', 'checked', 'a']) && is.count(saved.screen) &&
        Array.isArray(saved.checked) && saved.checked.every(is.count) && is.plain(saved.a) &&
        Object.keys(saved.a).every(function (id) {
          var given = saved.a[id];
          return /^q\d{1,6}$/.test(id) && is.plain(given) && is.only(given, ['v', 'p', 'l']) &&
            (given.v === null || (typeof given.v === 'string' && PAGE_ID.test(given.v))) && typeof given.l === 'boolean' &&
            is.plain(given.p) && Object.keys(given.p).every(function (place) {
              return /^\d{1,4}$/.test(place) && typeof given.p[place] === 'string' && PAGE_ID.test(given.p[place]);
            });
        });
    }
  }) : null;
  var record = null;
  var mine = null;
  var detached = false;
  var claiming = false;
  var openDay = null;
  var restoring = false;
  var done = false;
  function text(name, values) {
    var words = root.getAttribute('data-text-' + name) || '';
    Object.keys(values || {}).forEach(function (key) {
      words = words.split('{' + key + '}').join(String(values[key]));
    });
    return words;
  }

  function say(words) {
    if (announce) announce.textContent = words;
  }

  function all(scope, selector) {
    return Array.prototype.slice.call(scope.querySelectorAll(selector));
  }
  function list() {
    return Object.keys(items).map(function (id) { return items[id]; });
  }

  function setup() {
    items = Object.create(null);
    all(root, '.sheet__item').forEach(function (li) {
      var id = li.getAttribute('data-question');
      var section = li.closest('.sheet__section');
      var screen = li.closest('.sheet__screen');
      items[id] = {
        id: id,
        li: li,
        progress: li.getAttribute('data-progress') || '',
        kind: li.getAttribute('data-kind'),
        key: li.getAttribute('data-key') || '',
        fixed: li.getAttribute('data-fixed') === 'true',
        section: section,
        screen: screen,
        value: null,
        places: Object.create(null),
        locked: false,
        verdict: null
      };
    });
  }

  function itemOf(element) {
    var slot = element.closest('[data-slot]');
    if (slot) return items[slot.getAttribute('data-slot')] || null;
    var li = element.closest('.sheet__item');
    return li ? items[li.getAttribute('data-question')] || null : null;
  }
  function withValue(scope, selector, name, value) {
    return all(scope, selector).filter(function (element) { return element.getAttribute(name) === value; });
  }

  function slotsOf(item) {
    return withValue(root, '[data-slot]', 'data-slot', item.id);
  }
  function fill(target, section, id) {
    while (target.firstChild) target.removeChild(target.firstChild);
    if (id === null || id === undefined) {
      target.textContent = '____';
      return;
    }
    var entry = withValue(section, '.sheet__entry', 'data-value', id)[0];
    if (!entry) {
      target.textContent = '____';
      return;
    }
    var words = entry.querySelector('.sheet__entry-text');
    if (words) {
      Array.prototype.forEach.call(words.childNodes, function (node) { target.appendChild(node.cloneNode(true)); });
    }
  }
  function nameSlot(slot, chosen) {
    if (!slot.hasAttribute('aria-label')) return;
    if (!slot.hasAttribute('data-name')) slot.setAttribute('data-name', slot.getAttribute('aria-label'));
    slot.setAttribute('aria-label', slot.getAttribute('data-name') + (chosen ? ': ' + chosen : ''));
  }

  function showValue(item) {
    if (item.kind === 'mc') {
      all(item.li, '.sheet__option').forEach(function (button) {
        var chosen = button.getAttribute('data-value') === item.value;
        button.setAttribute('aria-pressed', chosen ? 'true' : 'false');
        button.classList.toggle('is-chosen', chosen);
      });
    } else if (item.kind === 'match' || item.kind === 'gap') {
      slotsOf(item).forEach(function (slot) {
        var value = slot.querySelector('[data-part="value"]');
        if (value) fill(value, item.section, item.value);
        nameSlot(slot, value && item.value !== null ? value.textContent : '');
        slot.classList.toggle('is-filled', item.value !== null);
      });
    } else if (item.kind === 'order') {
      all(item.li, 'button.sheet__place').forEach(function (button) {
        var key = item.places[button.getAttribute('data-place')];
        var value = button.querySelector('[data-part="value"]');
        if (value) fill(value, item.section, key || null);
        button.classList.toggle('is-filled', Boolean(key));
      });
    }
    fadeUsed(item.section);
  }

  function fadeUsed(section) {
    if (!section) return;
    var used = Object.create(null);
    list().forEach(function (item) {
      if (item.section !== section) return;
      if (item.value !== null) used[item.value] = true;
      Object.keys(item.places).forEach(function (place) { used[item.places[place]] = true; });
    });
    all(section, '.sheet__entry').forEach(function (entry) {
      var id = entry.getAttribute('data-value');
      entry.classList.toggle('is-used', id !== null && used[id] === true);
    });
  }

  function setActive(target) {
    if (target) hideHint();
    all(root, '.is-active').forEach(function (element) {
      element.classList.remove('is-active');
      if (element.hasAttribute('aria-pressed')) element.setAttribute('aria-pressed', 'false');
    });
    active = target;
    if (target) {
      target.classList.add('is-active');
      target.setAttribute('aria-pressed', 'true');
    }
  }
  var hint = null;

  function hideHint() {
    if (!hint) return;
    if (hint.parentNode) hint.parentNode.removeChild(hint);
    hint = null;
    tell('layout');
  }

  function showHint(box) {
    var words = text('choose-first');
    say(words);
    if (!box || !words || (hint && hint.parentNode === box)) return;
    hideHint();
    hint = document.createElement('p');
    hint.className = 'sheet__hint';
    hint.lang = document.documentElement.lang || 'tr';
    hint.textContent = words;
    box.appendChild(hint);
    tell('layout');
  }
  function waiting(place) {
    var item = itemOf(place);
    if (!item || item.locked) return false;
    if (place.hasAttribute('data-place')) return !item.places[place.getAttribute('data-place')];
    return item.value === null;
  }
  function nextWaiting(place) {
    var section = place.closest('.sheet__section');
    if (!section) return null;
    var places = all(section, 'button[data-action="pick"], button[data-action="place"]').filter(function (element) {
      return element.closest('.sheet__section') === section;
    });
    var here = places.indexOf(place);
    var ahead = places.slice(here + 1).concat(places.slice(0, Math.max(here, 0)));
    for (var n = 0; n < ahead.length; n += 1) {
      if (waiting(ahead[n])) return ahead[n];
    }
    return null;
  }

  function filledPlaces(item) {
    return all(item.li, 'button.sheet__place').filter(function (button) { return Boolean(item.places[button.getAttribute('data-place')]); });
  }

  function answered(item) {
    if (item.kind === 'order') return filledPlaces(item).length === all(item.li, 'button.sheet__place').length;
    return item.value !== null;
  }

  function orderValue(item) {
    return all(item.li, '.sheet__place').map(function (place) {
      return place.getAttribute('data-given') || item.places[place.getAttribute('data-place')] || '';
    });
  }

  function judge(item) {
    if (item.kind === 'open' || item.fixed) return null;
    if (item.kind === 'order') {
      if (!answered(item)) return filledPlaces(item).length > 0 ? 'wrong' : 'blank';
      var right = item.key.split(' ');
      var given = orderValue(item);
      return given.length === right.length && given.every(function (id, n) { return id === right[n]; }) ? 'correct' : 'wrong';
    }
    if (!answered(item)) return 'blank';
    return item.value === item.key ? 'correct' : 'wrong';
  }
  function stillBlank() {
    return list().filter(function (item) { return !item.locked && judge(item) === 'blank'; });
  }

  function reveal(item) {
    item.locked = true;
    item.verdict = judge(item);
    var write = item.li.querySelector('textarea.sheet__write');
    if (write) write.readOnly = true;
    var after = item.li.querySelector('[data-part="after"]');
    var result = item.li.querySelector('[data-part="result"]');
    var right = item.li.querySelector('[data-part="right"]');
    item.li.classList.remove('is-correct', 'is-wrong', 'is-blank');
    if (item.verdict) item.li.classList.add('is-' + item.verdict);
    slotsOf(item).forEach(function (slot) {
      slot.classList.remove('is-correct', 'is-wrong', 'is-blank');
      if (item.verdict) slot.classList.add('is-' + item.verdict);
      slot.setAttribute('aria-disabled', 'true');
    });
    if (result) {
      result.textContent = item.verdict === 'correct' ? text('correct') : item.verdict === 'wrong' ? text('wrong') : item.verdict === 'blank' ? text('blank') : '';
    }
    if (right) right.hidden = item.verdict === 'correct' || item.verdict === null;
    if (item.kind === 'mc') {
      all(item.li, '.sheet__option').forEach(function (button) {
        if (button.getAttribute('data-value') === item.key) button.classList.add('is-right');
        button.setAttribute('aria-disabled', 'true');
      });
    }
    if (after) after.hidden = false;
    if (item.kind === 'open') {
      var samples = item.li.querySelector('[data-action="samples"]');
      if (samples) samples.hidden = true;
    }
    markBefore(item);
    revealSectionIfDone(item.section);
  }
  function has(object, name) {
    return Boolean(object) && Object.prototype.hasOwnProperty.call(object, name);
  }
  function earlier() {
    return record && record.attempts.length ? record.attempts[record.attempts.length - 1] : null;
  }

  function dayWords(day) {
    var date = new Date(String(day) + 'T12:00:00');
    if (isNaN(date.getTime())) return '';
    try {
      return date.toLocaleDateString(document.documentElement.lang || 'tr', { day: 'numeric', month: 'long' });
    } catch (error) {
      return String(day);
    }
  }

  function counted(verdicts) {
    var counts = { c: 0, w: 0, b: 0 };
    Object.keys(verdicts || {}).forEach(function (key) {
      if (has(counts, verdicts[key])) counts[verdicts[key]] += 1;
    });
    return counts;
  }
  function markBefore(item) {
    var before = item.li.querySelector('[data-part="before"]');
    if (!before) return;
    var prior = earlier();
    var words = '';
    if (prior && item.verdict && item.progress) {
      words = has(prior.r, item.progress)
        ? text('before', { before: text('v-' + prior.r[item.progress]), now: text('v-' + item.verdict.charAt(0)) })
        : text('changed');
    }
    before.textContent = words;
    before.hidden = !words;
  }

  function snapshot() {
    var answers = {};
    list().forEach(function (item) {
      var places = {};
      Object.keys(item.places).forEach(function (place) { places[place] = item.places[place]; });
      if (item.value !== null || Object.keys(places).length || item.locked) {
        answers[item.id] = { v: item.value, p: places, l: item.locked };
      }
    });
    return answers;
  }
  function stamp(stored) {
    return stored ? JSON.stringify(stored) : null;
  }
  function save() {
    var fresh = claiming;
    claiming = false;
    if (!progress || !progress.works || mode === null || restoring || done || detached) return;
    var stored = progress.read();
    if (!fresh && stamp(stored) !== mine) {
      detached = true;
      return;
    }
    if (fresh) record = stored;
    var next = stored || { attempts: [], open: null };
    var checked = Object.keys(checkedScreens).map(Number);
    next.open = { day: openDay, mode: mode, page: progress.page, screen: current, checked: checked, a: snapshot() };
    if (progress.write(next)) mine = stamp(next);
  }
  function known(item, value) {
    if (typeof value !== 'string') return false;
    return item.kind === 'mc'
      ? withValue(item.li, '.sheet__option', 'data-value', value).length > 0
      : withValue(item.section, '.sheet__entry', 'data-value', value).length > 0;
  }
  function givenFor(answers, item) {
    var given = has(answers, item.id) ? answers[item.id] : null;
    return given && typeof given === 'object' && !Array.isArray(given) ? given : null;
  }
  function resume() {
    if (!progress || !progress.works || mode !== null) return;
    var stored = progress.read();
    var saved = stored ? stored.open : null;
    if (stamp(stored) !== mine || !saved || saved.page !== progress.page) {
      renderStart();
      return;
    }
    record = stored;
    mine = stamp(stored);
    detached = false;
    restoring = true;
    openDay = saved.day;
    begin(saved.mode === 'part' ? 'part' : 'each', true);
    var answers = saved.a || {};
    list().forEach(function (item) {
      var given = givenFor(answers, item);
      if (!given) return;
      item.value = known(item, given.v) ? given.v : null;
      all(item.li, 'button.sheet__place').forEach(function (button) {
        var place = button.getAttribute('data-place');
        if (has(given.p, place) && known(item, given.p[place])) item.places[place] = given.p[place];
      });
      showValue(item);
    });
    list().forEach(function (item) {
      var given = givenFor(answers, item);
      if (given && given.l === true && !item.locked) reveal(item);
    });
    (Array.isArray(saved.checked) ? saved.checked : []).forEach(function (index) {
      if (typeof index === 'number' && screens[index]) checkScreen(index);
    });
    restoring = false;
    var screen = typeof saved.screen === 'number' ? saved.screen : 0;
    show(Math.max(0, Math.min(screens.length - 1, screen)));
  }

  function part(name) {
    return root.querySelector('[data-part="' + name + '"]');
  }

  function setHidden(element, hidden) {
    if (element) element.hidden = hidden;
  }
  function renderStart() {
    var names = ['last', 'resume', 'history', 'kept', 'not-kept', 'forget', 'forget-confirm'];
    names.forEach(function (name) { setHidden(part(name), true); });
    record = null;
    mine = null;
    detached = false;
    if (!progress) return;
    if (!progress.works) {
      setHidden(part('not-kept'), false);
      return;
    }
    record = progress.read();
    mine = stamp(record);
    setHidden(part('kept'), false);
    if (!record) return;
    setHidden(part('forget'), false);
    var prior = earlier();
    if (prior) {
      var counts = counted(prior.r);
      part('last').textContent = text('last', { correct: counts.c, wrong: counts.w, blank: counts.b, day: dayWords(prior.day) });
      setHidden(part('last'), false);
    }
    var saved = record.open;
    if (saved && saved.page === progress.page) {
      var screen = typeof saved.screen === 'number' ? saved.screen + 1 : 1;
      part('open-line').textContent = text('open', { day: dayWords(saved.day), number: screen });
      setHidden(part('resume'), false);
    }
    var rows = part('history-list');
    if (rows && record.attempts.length) {
      while (rows.firstChild) rows.removeChild(rows.firstChild);
      record.attempts.slice().reverse().forEach(function (attempt) {
        var counts = counted(attempt.r);
        var row = document.createElement('li');
        row.textContent = text('history-row', {
          day: dayWords(attempt.day), mode: text('mode-' + (attempt.mode === 'part' ? 'part' : 'each')),
          correct: counts.c, wrong: counts.w, blank: counts.b
        });
        rows.appendChild(row);
      });
      setHidden(part('history'), false);
    }
  }

  function forget(sure) {
    if (!progress) return;
    if (!sure) {
      setHidden(part('forget-confirm'), false);
      return;
    }
    var gone = progress.forget();
    renderStart();
    var line = part('forgotten');
    if (line) line.textContent = text(gone ? 'forgotten' : 'forget-failed');
    keepFocus(line);
  }
  function compareAtTheEnd(prior) {
    var column = all(end, '[data-part="earlier"], [data-part="earlier-head"]');
    var line = part('compare');
    var note = part('compare-note');
    var before = { c: 0, w: 0, b: 0 };
    var now = { c: 0, w: 0, b: 0 };
    var shared = 0;
    var counted = 0;
    var rights = [];
    screens.forEach(function (screen) {
      var right = 0;
      list().forEach(function (item) {
        if (!prior || item.screen !== screen || !item.verdict) return;
        counted += 1;
        if (!has(prior.r, item.progress) || !has(before, prior.r[item.progress])) return;
        shared += 1;
        now[item.verdict.charAt(0)] += 1;
        before[prior.r[item.progress]] += 1;
        if (prior.r[item.progress] === 'c') right += 1;
      });
      rights.push(right);
    });
    column.forEach(function (cell) { cell.hidden = !shared; });
    setHidden(line, !shared);
    if (note) {
      note.hidden = !shared || shared === counted;
      note.textContent = note.hidden ? '' : text('compare-note', { shared: shared, count: counted });
    }
    if (!shared) return;
    screens.forEach(function (screen, index) {
      var row = end.querySelector('tr[data-screen="' + screen.getAttribute('data-screen') + '"]');
      var cell = row ? row.querySelector('[data-part="earlier"]') : null;
      if (cell) cell.textContent = String(rights[index]);
    });
    var total = end.querySelector('[data-part="total"] [data-part="earlier"]');
    if (total) total.textContent = String(before.c);
    var change = now.c - before.c;
    line.textContent = text('compare', {
      day: dayWords(prior.day), correct: before.c, wrong: before.w, blank: before.b, change: (change > 0 ? '+' : '') + change
    });
  }
  function ripe(list) {
    var counted = list.filter(function (item) { return item.kind !== 'open' && !item.fixed; });
    if (counted.length) return counted.every(function (item) { return item.locked; });
    var writing = list.filter(function (item) { return item.kind === 'open'; });
    if (writing.length) return writing.some(function (item) { return item.locked; });
    return list.some(function (item) { return item.locked; });
  }

  function revealSectionIfDone(section) {
    if (ripe(list().filter(function (item) { return item.section === section; }))) {
      var after = section.querySelector('[data-part="section-after"]');
      if (after) after.hidden = false;
    }
    var screen = section.closest('.sheet__screen');
    if (ripe(list().filter(function (item) { return item.screen === screen; }))) {
      var partAfter = screen.querySelector('[data-part="part-after"]');
      if (partAfter) partAfter.hidden = false;
    }
  }

  function afterPick(item) {
    setHidden(confirmBox, true);
    showValue(item);
    if (mode === 'each' && answered(item)) {
      reveal(item);
      if (item.verdict) say(text(item.verdict));
    }
    save();
    tell('layout');
  }
  function onOption(button) {
    var item = itemOf(button);
    if (!item || item.locked) return;
    item.value = button.getAttribute('data-value');
    afterPick(item);
  }
  function onPick(slot) {
    var item = itemOf(slot);
    if (!item || item.locked) return;
    setActive(slot);
  }

  function onPlace(button) {
    var item = itemOf(button);
    if (!item || item.locked) return;
    setActive(button);
  }

  function onEntry(entry) {
    var section = entry.closest('.sheet__section');
    var target = active && active.closest('.sheet__section') === section ? active : null;
    if (!target) {
      if (all(section, 'button[data-action="pick"], button[data-action="place"]').some(function (place) {
        var owner = itemOf(place);
        return owner && !owner.locked;
      })) showHint(entry.closest('.sheet__box'));
      return;
    }
    var item = itemOf(target);
    if (!item || item.locked) return;
    var key = entry.getAttribute('data-value');
    if (target.hasAttribute('data-place')) {
      Object.keys(item.places).forEach(function (place) {
        if (item.places[place] === key) delete item.places[place];
      });
      item.places[target.getAttribute('data-place')] = key;
    } else {
      item.value = key;
    }
    setActive(null);
    afterPick(item);
    setActive(nextWaiting(target));
  }

  function onSamples(button) {
    if (mode !== 'each') return;
    var item = itemOf(button);
    if (item && !item.locked) {
      reveal(item);
      save();
      tell('layout');
      keepFocus(item.li.querySelector('[data-part="after"]'));
    }
  }
  function checkScreen(index) {
    var screen = screens[index];
    list().forEach(function (item) {
      if (item.screen === screen && !item.locked) reveal(item);
    });
    checkedScreens[index] = true;
    var check = screen.querySelector('[data-action="check"]');
    if (check) check.hidden = true;
  }

  function onCheck() {
    checkScreen(current);
    setActive(null);
    hideHint();
    save();
    tell('layout');
    keepFocus();
  }
  function marginAbove(el) {
    var margin = typeof window.getComputedStyle === 'function' ? parseFloat(window.getComputedStyle(el).scrollMarginTop) : 0;
    return margin > 0 ? margin : 0;
  }
  function firstLine(screen) {
    return screen.querySelector('.sheet__heading, .sheet__instruction, .sheet__section');
  }
  function keepFocus(place) {
    var here = document.activeElement;
    if (here && here !== document.body && !here.disabled && here.getClientRects().length > 0) return;
    var target = place || firstLine(screens[current]);
    if (!target || typeof target.focus !== 'function') return;
    if (target.tabIndex < 0) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }

  function show(index) {
    current = Math.max(0, Math.min(screens.length - 1, index));
    setHidden(confirmBox, true);
    hideHint();
    screens.forEach(function (screen, i) { screen.hidden = i !== current; });
    var screen = screens[current];
    var first = screen.getAttribute('data-first');
    var last = screen.getAttribute('data-last');
    var numbers = first ? (first === last ? text('number', { first: first }) : text('numbers', { first: first, last: last })) : '';
    var words = text('position', { number: current + 1, count: screens.length }) + (numbers ? ' · ' + numbers : '');
    if (position) position.textContent = words;
    say(words);
    if (prevButton) prevButton.disabled = current === 0;
    if (nextButton) nextButton.hidden = current === screens.length - 1;
    if (finishButton) finishButton.hidden = current !== screens.length - 1;
    var check = screen.querySelector('[data-action="check"]');
    if (check) check.hidden = mode !== 'part' || Boolean(checkedScreens[current]);
    setActive(null);
    tell('layout');
    var heading = firstLine(screen);
    if (heading && typeof heading.scrollIntoView === 'function' && heading.getBoundingClientRect && heading.getBoundingClientRect().top < marginAbove(heading)) {
      heading.scrollIntoView();
    }
    keepFocus();
    save();
  }
  function tell(name) {
    if (typeof CustomEvent === 'function' && typeof root.dispatchEvent === 'function') {
      root.dispatchEvent(new CustomEvent('test:' + name));
    }
  }
  function begin(chosen, resumed) {
    mode = chosen;
    done = false;
    if (!resumed) {
      openDay = progress ? progress.today() : null;
      claiming = true;
    }
    root.classList.add('is-running', 'is-mode-' + mode);
    start.hidden = true;
    end.hidden = true;
    work.hidden = false;
    if (nav) nav.hidden = false;
    if (mode === 'part') {
      all(root, '[data-action="samples"]').forEach(function (button) { button.hidden = true; });
    } else {
      list().forEach(function (item) {
        if (item.fixed) reveal(item);
      });
    }
    show(0);
  }
  function askToFinish() {
    var blanks = done ? 0 : stillBlank().length;
    if (!blanks || !confirmBox) {
      finish();
      return;
    }
    part('blank-count').textContent = String(blanks);
    setHidden(confirmBox, false);
    confirmBox.focus();
  }

  function goToBlank() {
    var item = stillBlank()[0];
    setHidden(confirmBox, true);
    if (!item) return;
    show(screens.indexOf(item.screen));
    var place = slotsOf(item)[0] || item.li.querySelector('button.sheet__option, button.sheet__place');
    if (!place) return;
    if (place.getAttribute('data-action') !== 'option') setActive(place);
    if (typeof place.scrollIntoView === 'function') place.scrollIntoView({ block: 'center' });
    place.focus({ preventScroll: true });
  }

  function finish() {
    setHidden(confirmBox, true);
    hideHint();
    if (done) {
      if (typeof end.focus === 'function') end.focus();
      return;
    }
    var prior = earlier();
    screens.forEach(function (_screen, index) { checkScreen(index); });
    done = true;
    setActive(null);
    var totals = { correct: 0, wrong: 0, blank: 0 };
    screens.forEach(function (screen) {
      var counts = { correct: 0, wrong: 0, blank: 0 };
      list().forEach(function (item) {
        if (item.screen === screen && item.verdict) counts[item.verdict] += 1;
      });
      var row = end.querySelector('tr[data-screen="' + screen.getAttribute('data-screen') + '"]');
      ['correct', 'wrong', 'blank'].forEach(function (name) {
        totals[name] += counts[name];
        var cell = row ? row.querySelector('[data-part="' + name + '"]') : null;
        if (cell) cell.textContent = String(counts[name]);
      });
    });
    var total = end.querySelector('[data-part="total"]');
    ['correct', 'wrong', 'blank'].forEach(function (name) {
      var cell = total ? total.querySelector('[data-part="' + name + '"]') : null;
      if (cell) cell.textContent = String(totals[name]);
    });
    compareAtTheEnd(prior);
    if (progress && progress.works) {
      var verdicts = {};
      list().forEach(function (item) {
        if (item.verdict && item.progress) verdicts[item.progress] = item.verdict.charAt(0);
      });
      var stored = progress.read();
      var own = !detached && stamp(stored) === mine;
      var next = stored || { attempts: [], open: null };
      next.attempts.push({ day: progress.today(), mode: mode, r: verdicts });
      if (own) next.open = null;
      if (progress.write(next)) mine = stamp(next);
    }
    root.classList.add('is-finished');
    tell('finish');
    end.hidden = false;
    if (typeof end.focus === 'function') end.focus();
  }

  function reset() {
    setup();
    checkedScreens = Object.create(null);
    active = null;
    mode = null;
    root.classList.remove('is-running', 'is-finished', 'is-mode-each', 'is-mode-part');
    all(root, '.is-chosen, .is-right, .is-used, .is-filled, .is-correct, .is-wrong, .is-blank, .is-active').forEach(function (element) {
      element.classList.remove('is-chosen', 'is-right', 'is-used', 'is-filled', 'is-correct', 'is-wrong', 'is-blank', 'is-active');
    });
    all(root, '[aria-pressed]').forEach(function (element) { element.setAttribute('aria-pressed', 'false'); });
    all(root, '[aria-disabled]').forEach(function (element) { element.removeAttribute('aria-disabled'); });
    all(root, '[data-part="value"]').forEach(function (element) { element.textContent = '____'; });
    all(root, '[data-slot]').forEach(function (slot) { nameSlot(slot, ''); });
    all(root, '[data-part="after"], [data-part="section-after"], [data-part="part-after"], [data-part="right"]').forEach(function (element) {
      element.hidden = true;
    });
    all(root, '[data-part="result"]').forEach(function (element) { element.textContent = ''; });
    all(root, '[data-part="before"], [data-part="earlier"], [data-part="earlier-head"], [data-part="compare"], [data-part="compare-note"]').forEach(function (element) {
      element.hidden = true;
    });
    done = false;
    all(root, '[data-action="samples"]').forEach(function (element) { element.hidden = false; });
    all(root, 'textarea.sheet__write').forEach(function (element) {
      element.value = '';
      element.readOnly = false;
    });
    end.hidden = true;
    work.hidden = true;
    if (nav) nav.hidden = true;
    setHidden(confirmBox, true);
    hideHint();
    start.hidden = false;
    screens.forEach(function (screen) { screen.hidden = false; });
    tell('reset');
    renderStart();
    keepFocus(start.querySelector('[data-action="start"]'));
  }

  root.addEventListener('click', function (event) {
    var target = event.target.closest ? event.target.closest('[data-action]') : null;
    if (!target || !root.contains(target)) return;
    var action = target.getAttribute('data-action');
    if (action === 'start') begin(target.getAttribute('data-mode') === 'part' ? 'part' : 'each');
    else if (action === 'resume') resume();
    else if (action === 'forget') forget(false);
    else if (action === 'forget-yes') forget(true);
    else if (action === 'forget-no') {
      setHidden(part('forget-confirm'), true);
      keepFocus(root.querySelector('[data-action="forget"]'));
    }
    else if (mode === null && action !== 'restart') return;
    else if (action === 'option') onOption(target);
    else if (action === 'pick') onPick(target);
    else if (action === 'place') onPlace(target);
    else if (action === 'entry') onEntry(target);
    else if (action === 'samples') onSamples(target);
    else if (action === 'check') onCheck();
    else if (action === 'prev') show(current - 1);
    else if (action === 'next') show(current + 1);
    else if (action === 'finish') askToFinish();
    else if (action === 'finish-now') finish();
    else if (action === 'finish-blank') goToBlank();
    else if (action === 'restart') reset();
  });

  setup();
  work.hidden = true;
  renderStart();
  root.classList.add('is-ready');
})();
