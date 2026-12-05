/* A record set's player (PLAN.md §2g; practice/templates/practice/sheet.html holds the markup contract).
 *
 * One printed part per screen (his ruling of 2026-11-25). The pupil chooses at the start (his ruling of 2026-11-25):
 *   "each" — an answer locks on the pick and shows right / wrong and its Turkish solution at once;
 *   "part" — the part's answers may be changed until "Check", which shows them all.
 * A `match` / `gap` item is answered by tapping the item, then a box entry; a used entry stays in the box, faded, and can be
 * chosen again (his two rulings of 2026-11-20); an entry tapped with no item chosen asks for the item first. An `order` item: tap
 * a place, then a line. A placed entry shows its words, not its box letter; after each placing the part's next empty answer place
 * is chosen — forward first, then from the top — so a pupil working in order taps only the box (his rulings of 2026-11-28). An `open` item: the pupil writes; its sample answers and solution open on its button in "each" mode, at
 * "Check" in "part" mode (no mark). At the end: right / wrong / blank per part (writing not counted; an order item partly filled
 * is wrong, not blank; one with every line given is not counted).
 * Every value the player reads or compares is a page id (q1, q1o2, e3 …), never a record string (outside review 2026-11-25).
 * Nothing is stored or sent: no request, no storage, no style written, no HTML from text — classes, `hidden`, text and copies of
 * the page's own drawn nodes only.
 */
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

  var mode = null; // "each" | "part"
  var current = 0;
  var active = null; // the item (or order place) waiting for a box entry
  var items = Object.create(null); // page question id → state (no inherited names: outside review 2026-11-25, F6)
  var checkedScreens = Object.create(null);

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

  // --- the items ---------------------------------------------------------------------------------------------------------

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
        kind: li.getAttribute('data-kind'),
        key: li.getAttribute('data-key') || '',
        fixed: li.getAttribute('data-fixed') === 'true', // an order item with every line given: nothing to do, not counted
        section: section,
        screen: screen,
        value: null,
        places: Object.create(null), // order: place number → entry page id
        locked: false,
        verdict: null // "correct" | "wrong" | "blank" | null (open, fixed)
      };
    });
  }

  function itemOf(element) {
    var slot = element.closest('[data-slot]');
    if (slot) return items[slot.getAttribute('data-slot')] || null;
    var li = element.closest('.sheet__item');
    return li ? items[li.getAttribute('data-question')] || null : null;
  }

  // Elements are found by comparing attributes, never by a selector built from a value (outside review 2026-11-25, F4).
  function withValue(scope, selector, name, value) {
    return all(scope, selector).filter(function (element) { return element.getAttribute(name) === value; });
  }

  function slotsOf(item) {
    return withValue(root, '[data-slot]', 'data-slot', item.id);
  }

  // The chosen entry's words are shown in its place as the box draws them — their marks and line breaks kept: copies of the
  // page's own escaped nodes, never HTML from text (F20). The box letter stays in the box: a gap reads "cut", not "c cut" (his
  // ruling of 2026-11-28; it replaces the letter's copy of the second read's R5 in the answer place).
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

  // An answer place (a match / gap slot or an order place) still waiting for an entry, on an item not locked.
  function waiting(place) {
    var item = itemOf(place);
    if (!item || item.locked) return false;
    if (place.hasAttribute('data-place')) return !item.places[place.getAttribute('data-place')];
    return item.value === null;
  }

  // The part's next empty answer place after `place`, in the page's order: forward first, then from the top; null when every
  // place of the part is filled (his ruling of 2026-11-28).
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
    // the entries' page ids, place by place, compared as a list — never a joined string of record keys (F1)
    return all(item.li, '.sheet__place').map(function (place) {
      return place.getAttribute('data-given') || item.places[place.getAttribute('data-place')] || '';
    });
  }

  function judge(item) {
    if (item.kind === 'open' || item.fixed) return null;
    if (item.kind === 'order') {
      if (!answered(item)) return filledPlaces(item).length > 0 ? 'wrong' : 'blank'; // a sequence begun is an answer (F3)
      var right = item.key.split(' ');
      var given = orderValue(item);
      return given.length === right.length && given.every(function (id, n) { return id === right[n]; }) ? 'correct' : 'wrong';
    }
    if (!answered(item)) return 'blank';
    return item.value === item.key ? 'correct' : 'wrong';
  }

  function reveal(item) {
    item.locked = true;
    item.verdict = judge(item);
    var write = item.li.querySelector('textarea.sheet__write');
    if (write) write.readOnly = true; // what was written stands beside the samples (F9)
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
    revealSectionIfDone(item.section);
  }

  // A shared solution opens once every counted item under it is answered: before that it would give the others' answers away.
  // Writing and an order item with every line given are never counted: where writing is all that is left to answer, it opens
  // with the first samples shown (F10, as far as taken; second read, R1); where only given lines stand under it, with them.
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
    showValue(item);
    if (mode === 'each' && answered(item)) reveal(item);
  }

  // --- choosing ----------------------------------------------------------------------------------------------------------

  function onOption(button) {
    var item = itemOf(button);
    if (!item || item.locked) return;
    item.value = button.getAttribute('data-value');
    afterPick(item);
  }

  // A tap chooses the place, never unchooses it: the place chosen for the pupil after a placing stays chosen when the pupil taps
  // it out of habit (his ruling of 2026-11-28); another place's tap moves the choice.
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
    // the item first, then its entry (his rulings of 2026-11-20): an entry tapped alone answers nothing (F7)
    var target = active && active.closest('.sheet__section') === section ? active : null;
    if (!target) {
      say(text('choose-first'));
      return;
    }
    var item = itemOf(target);
    if (!item || item.locked) return;
    var key = entry.getAttribute('data-value');
    if (target.hasAttribute('data-place')) {
      Object.keys(item.places).forEach(function (place) {
        if (item.places[place] === key) delete item.places[place]; // a line stands in one place only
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
    if (mode !== 'each') return; // in "part" mode the samples open at "Check" with everything else (F8)
    var item = itemOf(button);
    if (item && !item.locked) reveal(item);
  }

  // One way a part is checked, by its button or by "See the result": its answers locked and shown, its state noted (F11).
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
  }

  // --- screens -----------------------------------------------------------------------------------------------------------

  function show(index) {
    current = Math.max(0, Math.min(screens.length - 1, index));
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
    var heading = screen.querySelector('.sheet__heading, .sheet__instruction, .sheet__section');
    if (heading && typeof heading.scrollIntoView === 'function' && heading.getBoundingClientRect && heading.getBoundingClientRect().top < 0) {
      heading.scrollIntoView();
    }
  }

  function begin(chosen) {
    mode = chosen;
    root.classList.add('is-running', 'is-mode-' + mode);
    start.hidden = true;
    end.hidden = true;
    work.hidden = false;
    if (nav) nav.hidden = false;
    if (mode === 'part') {
      all(root, '[data-action="samples"]').forEach(function (button) { button.hidden = true; });
    } else {
      // an order item with every line given has nothing to answer: shown at once with its solution, never counted (F2)
      list().forEach(function (item) {
        if (item.fixed) reveal(item);
      });
    }
    show(0);
  }

  function finish() {
    screens.forEach(function (_screen, index) { checkScreen(index); });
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
    root.classList.add('is-finished');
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
    all(root, '[data-part="after"], [data-part="section-after"], [data-part="part-after"], [data-part="right"]').forEach(function (element) {
      element.hidden = true;
    });
    all(root, '[data-part="result"]').forEach(function (element) { element.textContent = ''; });
    all(root, '[data-action="samples"]').forEach(function (element) { element.hidden = false; });
    all(root, 'textarea.sheet__write').forEach(function (element) {
      element.value = '';
      element.readOnly = false;
    });
    end.hidden = true;
    work.hidden = true;
    if (nav) nav.hidden = true;
    start.hidden = false;
    screens.forEach(function (screen) { screen.hidden = false; });
  }

  root.addEventListener('click', function (event) {
    var target = event.target.closest ? event.target.closest('[data-action]') : null;
    if (!target || !root.contains(target)) return;
    var action = target.getAttribute('data-action');
    if (action === 'start') begin(target.getAttribute('data-mode') === 'part' ? 'part' : 'each');
    else if (mode === null && action !== 'restart') return;
    else if (action === 'option') onOption(target);
    else if (action === 'pick') onPick(target);
    else if (action === 'place') onPlace(target);
    else if (action === 'entry') onEntry(target);
    else if (action === 'samples') onSamples(target);
    else if (action === 'check') onCheck();
    else if (action === 'prev') show(current - 1);
    else if (action === 'next') show(current + 1);
    else if (action === 'finish') finish();
    else if (action === 'restart') reset();
  });

  setup();
  work.hidden = true;
  root.classList.add('is-ready');
})();
