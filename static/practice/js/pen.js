(function () {
  "use strict";
  var section = document.getElementById("test") || document.getElementById("sheet");
  var tools = section ? section.querySelector('[data-part="tools"]') : null;
  if (!section || !tools) {
    return;
  }
  var SHEET = section.id === "sheet";
  var UNIT = SHEET ? ".sheet__screen" : ".question";
  var OPTION = SHEET ? ".sheet__option" : ".question__option";

  var LINE_WIDTH = { pen: 2.5, highlighter: 16 };
  var ERASER_SIZE = 24;
  var LINE_REACH = 10;
  var PAPER_UNITS = 1000;
  var MAX_STROKES = SHEET ? 1500 : 300;
  var SHEET_BLOCKS = ".sheet__box, .sheet__heading, .sheet__instruction, .sheet__label, .sheet__text > p, .sheet__example, " +
    ".sheet__question, .sheet__context--in-text, .sheet__option, .sheet__item > .sheet__slot, .sheet__places > li, " +
    ".sheet__write, .sheet__after, .question__scratch-strip";
  var PIXEL_BUDGET = 5000000;
  var MAX_SIDE = 8192;
  var MAX_POINTS = 4000;
  var RUB_STEP = 6;
  var TOOL_NAMES = ["mark", "pen", "highlighter", "eraser", "line-eraser", "strike"];
  var DRAWING_TOOLS = ["pen", "highlighter", "eraser", "line-eraser"];

  function each(list, fn) {
    Array.prototype.forEach.call(list, fn);
  }

  function listOf(list) {
    return Array.prototype.slice.call(list);
  }

  function tenth(value) {
    return Math.round(value * 10) / 10;
  }

  function drawingTool(name) {
    return DRAWING_TOOLS.indexOf(name) >= 0;
  }
  var toolButtons = Object.create(null);
  each(tools.querySelectorAll("[data-tool]"), function (button) {
    toolButtons[button.getAttribute("data-tool") || ""] = button;
  });
  function makeCanvas(el, scratch) {
    return {
      el: el,
      ink: el.getAttribute("data-ink") === "highlighter" ? "highlighter" : "pen",
      scratch: scratch,
      strokes: [],
      sized: false,
      context: null
    };
  }

  var questions = [];
  each(section.querySelectorAll(UNIT), function (el) {
    var question = {
      el: el,
      body: el.querySelector(".question__body"),
      surfaces: [],
      scratch: null,
      canvases: [],
      options: listOf(el.querySelectorAll(OPTION)),
      history: [],
      strip: SHEET ? el.querySelector(".question__scratch-strip") : null,
      boxes: SHEET ? listOf(el.querySelectorAll(".sheet__box")) : []
    };
    function addSurface(surface) {
      if (surface.canvases.length) {
        question.surfaces.push(surface);
        surface.canvases.forEach(function (canvas) {
          question.canvases.push(canvas);
        });
      }
    }
    each(el.querySelectorAll(".question__piece"), function (figure) {
      var picture = { scratch: false, canvases: [] };
      each(figure.querySelectorAll(".question__canvas"), function (canvasEl) {
        picture.canvases.push(makeCanvas(canvasEl, false));
      });
      addSurface(picture);
    });
    if (question.body) {
      var paper = { scratch: true, canvases: [] };
      each(question.body.querySelectorAll(".question__scratch"), function (canvasEl) {
        paper.canvases.push(makeCanvas(canvasEl, true));
      });
      if (paper.canvases.length) {
        question.scratch = paper;
        addSurface(paper);
      }
    }
    questions.push(question);
  });

  var tool = "mark";
  var drawing = null;
  function running() {
    return section.classList.contains("is-running") && !(SHEET && section.classList.contains("is-finished"));
  }

  function questionHolding(el) {
    for (var i = 0; i < questions.length; i += 1) {
      if (questions[i].el.contains(el)) {
        return questions[i];
      }
    }
    return null;
  }
  function questionOfPaper(el) {
    for (var i = 0; i < questions.length; i += 1) {
      var paper = questions[i].scratch;
      if (paper && paper.canvases.some(function (canvas) { return canvas.el === el && canvas.ink === "pen"; })) {
        return questions[i];
      }
    }
    return null;
  }
  function currentQuestion() {
    for (var i = 0; i < questions.length; i += 1) {
      if (!questions[i].el.hidden) {
        return questions[i];
      }
    }
    return null;
  }
  function rectOf(surface) {
    var rect = surface.canvases[0].el.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0 ? rect : null;
  }

  function reaches(rect, x, y, margin) {
    return x >= rect.left - margin && x <= rect.left + rect.width + margin && y >= rect.top - margin && y <= rect.top + rect.height + margin;
  }
  function bitmapSize(canvas, rect) {
    if (canvas.scratch && SHEET) {
      var capped = sheetDensity(rect);
      return { width: Math.max(1, Math.floor(rect.width * capped)), height: Math.max(1, Math.floor(rect.height * capped)) };
    }
    if (canvas.scratch) {
      var density = Math.min(window.devicePixelRatio || 1, 2);
      return { width: Math.max(1, Math.round(rect.width * density)), height: Math.max(1, Math.round(rect.height * density)) };
    }
    var width = parseInt(canvas.el.getAttribute("data-width"), 10);
    var height = parseInt(canvas.el.getAttribute("data-height"), 10);
    if (width > 0 && height > 0) {
      return { width: width, height: height };
    }
    return { width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) };
  }
  function locate(canvas, clientX, clientY) {
    var rect = canvas.el.getBoundingClientRect();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
      return null;
    }
    var size = bitmapSize(canvas, rect);
    if (SHEET) {
      return { x: tenth(clientX - rect.left), y: tenth(clientY - rect.top), scale: 1, size: size };
    }
    var across = canvas.scratch ? PAPER_UNITS / rect.width : size.width / rect.width;
    var down = canvas.scratch ? across : size.height / rect.height;
    return {
      x: tenth((clientX - rect.left) * across),
      y: tenth((clientY - rect.top) * down),
      scale: Math.min(8, Math.max(0.5, across)),
      size: size
    };
  }
  function unitOf(canvas) {
    return canvas.scratch ? canvas.el.width / PAPER_UNITS : 1;
  }

  function contextOf(canvas) {
    if (!canvas.context && typeof canvas.el.getContext === "function") {
      canvas.context = canvas.el.getContext("2d") || null;
    }
    return canvas.context;
  }

  function makeBitmap(canvas, size) {
    canvas.el.width = size.width;
    canvas.el.height = size.height;
    canvas.sized = true;
  }

  function release(canvas) {
    if (canvas.sized) {
      canvas.el.width = 1;
      canvas.el.height = 1;
      canvas.sized = false;
    }
  }
  function inkColour(canvas) {
    if (typeof window.getComputedStyle === "function") {
      var colour = window.getComputedStyle(canvas.el).color;
      if (colour) {
        return colour;
      }
    }
    return "currentColor";
  }
  function prepare(canvas, context) {
    var unit = unitOf(canvas);
    var colour = inkColour(canvas);
    context.setTransform(unit, 0, 0, unit, 0, 0);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.globalCompositeOperation = "source-over";
    context.strokeStyle = colour;
    context.fillStyle = colour;
  }
  function paint(context, stroke, index) {
    var point = stroke.points[index];
    context.beginPath();
    if (index === 0) {
      context.arc(point[0], point[1], (stroke.size * point[2]) / 2, 0, Math.PI * 2);
      context.fill();
      return;
    }
    var before = stroke.points[index - 1];
    context.lineWidth = (stroke.size * (before[2] + point[2])) / 2;
    context.moveTo(before[0], before[1]);
    context.lineTo(point[0], point[1]);
    context.stroke();
  }
  function paintPart(context, stroke, index) {
    if (stroke.erase) {
      context.globalCompositeOperation = "destination-out";
      paint(context, stroke, index);
      context.globalCompositeOperation = "source-over";
    } else {
      paint(context, stroke, index);
    }
  }

  function paintLive(canvas, stroke, index) {
    var context = contextOf(canvas);
    if (context) {
      paintPart(context, stroke, index);
    }
  }
  function redraw(canvas) {
    if (SHEET) {
      redrawSheet(canvas);
      return;
    }
    if (!canvas.strokes.length) {
      release(canvas);
      return;
    }
    if (!canvas.sized) {
      var rect = canvas.el.getBoundingClientRect();
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
        return;
      }
      makeBitmap(canvas, bitmapSize(canvas, rect));
    }
    var context = contextOf(canvas);
    if (!context) {
      return;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.el.width, canvas.el.height);
    prepare(canvas, context);
    canvas.strokes.forEach(function (stroke) {
      for (var i = 0; i < stroke.points.length; i += 1) {
        paintPart(context, stroke, i);
      }
    });
  }
  function fitScratch(question) {
    if (SHEET) {
      layoutPart(question);
      return;
    }
    if (!question.scratch) {
      return;
    }
    question.scratch.canvases.forEach(function (canvas) {
      if (!canvas.sized) {
        return;
      }
      var rect = canvas.el.getBoundingClientRect();
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
        return;
      }
      var size = bitmapSize(canvas, rect);
      if (size.width !== canvas.el.width || size.height !== canvas.el.height) {
        makeBitmap(canvas, size);
        redraw(canvas);
      }
    });
  }
  function refresh(question) {
    if (SHEET) {
      refreshSheet(question);
      return;
    }
    var ink = false;
    if (question.scratch) {
      ink = question.scratch.canvases.some(function (canvas) {
        return canvas.strokes.some(function (stroke) {
          return !stroke.erase;
        });
      });
    }
    question.el.classList.toggle("has-scratch", ink);
    fitScratch(question);
  }
  function settleBitmaps(question) {
    if (question.el.hidden) {
      question.canvases.forEach(release);
      return;
    }
    question.canvases.forEach(function (canvas) {
      if (canvas.strokes.length && !canvas.sized) {
        redraw(canvas);
      }
    });
    fitScratch(question);
  }
  var ORIGIN = { x: 0, y: 0 };
  var layer = null;
  function visible(rect) {
    return !!rect && rect.width > 0 && rect.height > 0;
  }
  function sheetDensity(rect) {
    var density = Math.min(window.devicePixelRatio || 1, 2);
    var area = rect.width * rect.height;
    if (area * density * density > PIXEL_BUDGET) {
      density = Math.sqrt(PIXEL_BUDGET / area);
    }
    return Math.min(density, MAX_SIDE / rect.width, MAX_SIDE / rect.height);
  }
  function offsetOf(block, base) {
    if (!block) {
      return ORIGIN;
    }
    var rect = block.getBoundingClientRect();
    return visible(rect) ? { x: rect.left - base.left, y: rect.top - base.top } : null;
  }
  function placeInk(canvas, context, off) {
    context.setTransform(canvas.sx, 0, 0, canvas.sy, off.x * canvas.sx, off.y * canvas.sy);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.globalCompositeOperation = "source-over";
    context.strokeStyle = canvas.colour;
    context.fillStyle = canvas.colour;
  }
  function groupsOf(canvas) {
    var groups = [];
    canvas.strokes.forEach(function (stroke) {
      var block = stroke.block || null;
      var group = null;
      for (var i = 0; i < groups.length; i += 1) {
        if (groups[i].block === block) {
          group = groups[i];
          break;
        }
      }
      if (!group) {
        group = { block: block, strokes: [], erases: false };
        groups.push(group);
      }
      group.strokes.push(stroke);
      if (stroke.erase) {
        group.erases = true;
      }
    });
    return groups;
  }

  function layerFor(canvas) {
    if (!layer && typeof document.createElement === "function") {
      layer = document.createElement("canvas");
    }
    if (!layer || typeof layer.getContext !== "function") {
      return null;
    }
    layer.width = canvas.el.width;
    layer.height = canvas.el.height;
    return layer.getContext("2d") || null;
  }
  function redrawSheet(canvas) {
    var rect = canvas.el.getBoundingClientRect();
    var ink = canvas.strokes.some(function (stroke) {
      return !stroke.erase;
    });
    if (!ink || !visible(rect)) {
      release(canvas);
      return;
    }
    var size = bitmapSize(canvas, rect);
    if (!canvas.sized || size.width !== canvas.el.width || size.height !== canvas.el.height) {
      makeBitmap(canvas, size);
    }
    canvas.sx = canvas.el.width / rect.width;
    canvas.sy = canvas.el.height / rect.height;
    canvas.colour = inkColour(canvas);
    var context = contextOf(canvas);
    if (!context) {
      return;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, canvas.el.width, canvas.el.height);
    var layered = false;
    groupsOf(canvas).forEach(function (group) {
      var off = offsetOf(group.block, rect);
      if (!off) {
        return;
      }
      var target = (group.erases && layerFor(canvas)) || context;
      placeInk(canvas, target, off);
      group.strokes.forEach(function (stroke) {
        for (var i = 0; i < stroke.points.length; i += 1) {
          paintPart(target, stroke, i);
        }
      });
      if (target !== context) {
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.globalCompositeOperation = "source-over";
        context.drawImage(layer, 0, 0);
        layered = true;
      }
    });
    if (layered) {
      layer.width = 1;
      layer.height = 1;
    }
  }

  function layoutPart(question) {
    if (drawing && drawing.kind === "rub" && drawing.question === question) {
      drawing.plan = null;
    }
    if (tieLoose(question)) {
      refreshSheet(question);
      return;
    }
    if (question.scratch) {
      question.scratch.canvases.forEach(redrawSheet);
    }
  }
  function tieLoose(question) {
    var tied = false;
    question.canvases.forEach(function (canvas) {
      canvas.strokes.slice().forEach(function (stroke) {
        if (!stroke.block && !stroke.erase && !(drawing && drawing.stroke === stroke) && anchor(question, canvas, stroke, true)) {
          tied = true;
        }
      });
    });
    return tied;
  }
  function layoutAll() {
    unstrikeRight();
    questions.forEach(layoutPart);
    var strike = toolButtons.strike;
    if (strike) {
      var shown = currentQuestion();
      var none = !shown || !shown.options.length;
      strike.hidden = none;
      if (none && tool === "strike") {
        chooseTool("mark");
      }
    }
    fitBar();
    markStuck();
  }
  function unstrikeRight() {
    questions.forEach(function (question) {
      question.options.forEach(function (option) {
        if (option.classList.contains("is-right") && option.classList.contains("is-struck")) {
          option.classList.remove("is-struck");
          dropStrike(question, option);
        }
      });
    });
  }
  function overlapsSideways(a, b) {
    return a.left < b.right - 0.5 && b.left < a.right - 0.5;
  }

  function pieceBeside(box, rect, step) {
    var piece = box[step];
    while (piece && (!piece.getClientRects().length || !overlapsSideways(rect, piece.getBoundingClientRect()))) {
      piece = piece[step];
    }
    return piece;
  }

  function awayFromPlace(box) {
    if (box.classList.contains("is-inked") || !box.getClientRects().length) {
      return false;
    }
    var rect = box.getBoundingClientRect();
    var gap = parseFloat(window.getComputedStyle(box.parentNode).rowGap) || 0;
    var next = pieceBeside(box, rect, "nextElementSibling");
    if (next) {
      return rect.bottom + gap > next.getBoundingClientRect().top + 0.5;
    }
    var before = pieceBeside(box, rect, "previousElementSibling");
    if (before) {
      return rect.top - gap > before.getBoundingClientRect().bottom + 0.5;
    }
    return false;
  }

  var stuckWaiting = false;
  function markStuck() {
    stuckWaiting = false;
    var shown = currentQuestion();
    questions.forEach(function (question) {
      question.boxes.forEach(function (box) {
        box.classList.toggle("is-stuck", question === shown && awayFromPlace(box));
      });
    });
  }

  function watchStuck() {
    if (stuckWaiting) {
      return;
    }
    if (typeof window.requestAnimationFrame === "function") {
      stuckWaiting = true;
      window.requestAnimationFrame(markStuck);
    } else {
      markStuck();
    }
  }
  function fitBar() {
    var rem = parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
    var height = tools.getBoundingClientRect().height;
    section.classList.toggle("bar-fits", height > 0 && height <= 0.8 * rem + 46.5);
  }
  function refreshSheet(question) {
    var paper = false;
    var inked = [];
    question.canvases.forEach(function (canvas) {
      canvas.strokes.forEach(function (stroke) {
        if (stroke.erase) {
          return;
        }
        if (!stroke.block || stroke.block === question.strip) {
          paper = true;
        } else if (inked.indexOf(stroke.block) < 0) {
          inked.push(stroke.block);
        }
      });
    });
    question.el.classList.toggle("has-scratch", paper);
    question.boxes.forEach(function (box) {
      box.classList.toggle("is-inked", inked.indexOf(box) >= 0);
    });
    layoutPart(question);
  }
  function blocksOf(question, base) {
    var blocks = [];
    each(question.body.querySelectorAll(SHEET_BLOCKS), function (el) {
      var rect = el.getBoundingClientRect();
      if (visible(rect)) {
        blocks.push({
          el: el,
          box: el.classList.contains("sheet__box"),
          left: rect.left - base.left,
          top: rect.top - base.top,
          right: rect.right - base.left,
          bottom: rect.bottom - base.top
        });
      }
    });
    return blocks;
  }
  function blockAt(blocks, x, y) {
    var found = -1;
    for (var i = 0; i < blocks.length; i += 1) {
      var block = blocks[i];
      if (x >= block.left && x <= block.right && y >= block.top && y <= block.bottom) {
        if (block.box) {
          return i;
        }
        if (found < 0) {
          found = i;
        }
      }
    }
    return found;
  }
  function anchor(question, canvas, stroke, quiet) {
    if (stroke.block || canvas.strokes.indexOf(stroke) < 0 || !question.body) {
      return false;
    }
    var base = canvas.el.getBoundingClientRect();
    if (!visible(base)) {
      return false;
    }
    var blocks = blocksOf(question, base);
    if (!blocks.length) {
      return false;
    }
    var counts = blocks.map(function () {
      return 0;
    });
    var top = Infinity;
    var bottom = -Infinity;
    var left = Infinity;
    var right = -Infinity;
    stroke.points.forEach(function (point) {
      var at = blockAt(blocks, point[0], point[1]);
      if (at >= 0) {
        counts[at] += 1;
      }
      top = Math.min(top, point[1]);
      bottom = Math.max(bottom, point[1]);
      left = Math.min(left, point[0]);
      right = Math.max(right, point[0]);
    });
    var middle = (top + bottom) / 2;
    function distance(block) {
      return middle < block.top ? block.top - middle : middle > block.bottom ? middle - block.bottom : 0;
    }
    var best = -1;
    var i;
    for (i = 0; i < blocks.length; i += 1) {
      if (counts[i] > 0 && (best < 0 || counts[i] > counts[best] || (counts[i] === counts[best] && distance(blocks[i]) < distance(blocks[best])))) {
        best = i;
      }
    }
    var span = { left: left, right: right };
    var column = [];
    for (i = 0; i < blocks.length; i += 1) {
      if (overlapsSideways(span, blocks[i])) {
        column.push(i);
      }
    }
    for (i = 0; best < 0 && i < column.length; i += 1) {
      if (blocks[column[i]].bottom >= middle) {
        best = column[i];
      }
    }
    for (i = 0; best < 0 && i < blocks.length; i += 1) {
      if (blocks[i].bottom >= middle) {
        best = i;
      }
    }
    if (best < 0) {
      best = blocks.length - 1;
    }
    var chosen = blocks[best];
    stroke.points.forEach(function (point) {
      point[0] = tenth(point[0] - chosen.left);
      point[1] = tenth(point[1] - chosen.top);
    });
    stroke.box = null;
    stroke.block = chosen.el;
    if (!quiet) {
      refresh(question);
    }
    return true;
  }
  function inkBox(strokes) {
    var box = null;
    strokes.forEach(function (stroke) {
      if (stroke.erase) {
        return;
      }
      var b = boxOf(stroke);
      if (!box) {
        box = [b[0], b[1], b[2], b[3], stroke.size / 2];
      } else {
        box[0] = Math.min(box[0], b[0]);
        box[1] = Math.min(box[1], b[1]);
        box[2] = Math.max(box[2], b[2]);
        box[3] = Math.max(box[3], b[3]);
        box[4] = Math.max(box[4], stroke.size / 2);
      }
    });
    return box;
  }
  function rubSheet(gesture, clientX, clientY) {
    if (!gesture.plan) {
      gesture.plan = [];
      gesture.question.scratch.canvases.forEach(function (canvas) {
        var base = canvas.el.getBoundingClientRect();
        if (!canvas.sized || !visible(base)) {
          return;
        }
        groupsOf(canvas).forEach(function (group) {
          var box = inkBox(group.strokes);
          var off = offsetOf(group.block, base);
          if (box && off) {
            gesture.plan.push({ canvas: canvas, block: group.block, off: off, box: box, stroke: null });
          }
        });
      });
    }
    gesture.plan.forEach(function (track) {
      var canvas = track.canvas;
      var base = canvas.el.getBoundingClientRect();
      var x = clientX - base.left - track.off.x;
      var y = clientY - base.top - track.off.y;
      var reach = ERASER_SIZE / 2 + track.box[4] + RUB_STEP;
      if (x < track.box[0] - reach || x > track.box[2] + reach || y < track.box[1] - reach || y > track.box[3] + reach) {
        track.stroke = null;
        return;
      }
      var stroke = track.stroke;
      if (!stroke) {
        if (canvas.strokes.length >= MAX_STROKES) {
          return;
        }
        stroke = { erase: true, size: ERASER_SIZE, points: [[tenth(x), tenth(y), 1]], block: track.block };
        canvas.strokes.push(stroke);
        remember(gesture).erase.push({ canvas: canvas, stroke: stroke });
        track.stroke = stroke;
      } else {
        if (stroke.points.length >= MAX_POINTS) {
          return;
        }
        var last = stroke.points[stroke.points.length - 1];
        var dx = tenth(x) - last[0];
        var dy = tenth(y) - last[1];
        if (dx * dx + dy * dy < 0.25) {
          return;
        }
        stroke.points.push([tenth(x), tenth(y), 1]);
      }
      var context = contextOf(canvas);
      if (context && canvas.sized) {
        placeInk(canvas, context, track.off);
        paintPart(context, stroke, stroke.points.length - 1);
      }
    });
  }
  function touchesInk(canvas, stroke, index, x, y, range) {
    if (!touches(stroke, x, y, range)) {
      return false;
    }
    var block = stroke.block || null;
    var rubs = canvas.strokes.filter(function (other, at) {
      return at > index && other.erase && (other.block || null) === block;
    });
    if (!rubs.length) {
      return true;
    }
    var covered = ERASER_SIZE / 2 - widest(stroke) / 2;
    var limit = range * range;
    var points = stroke.points;
    for (var i = 0; i < points.length; i += 1) {
      var from = points[i > 0 ? i - 1 : 0];
      var to = points[i];
      if (distanceSquared(x, y, from, to) > limit) {
        continue;
      }
      var sx = to[0] - from[0];
      var sy = to[1] - from[1];
      var steps = Math.max(1, Math.ceil(Math.sqrt(sx * sx + sy * sy)));
      for (var k = 0; k <= steps; k += 1) {
        var px = from[0] + (sx * k) / steps;
        var py = from[1] + (sy * k) / steps;
        if ((px - x) * (px - x) + (py - y) * (py - y) <= limit && !rubbedAway(rubs, px, py, covered)) {
          return true;
        }
      }
    }
    return false;
  }

  function rubbedAway(rubs, x, y, covered) {
    for (var i = 0; covered > 0 && i < rubs.length; i += 1) {
      if (touches(rubs[i], x, y, covered)) {
        return true;
      }
    }
    return false;
  }
  function sweepSheet(gesture, clientX, clientY) {
    var changed = false;
    gesture.question.scratch.canvases.forEach(function (canvas) {
      var base = canvas.el.getBoundingClientRect();
      if (!canvas.sized || !visible(base)) {
        return;
      }
      var x = clientX - base.left;
      var y = clientY - base.top;
      var places = [];
      function placeOf(block) {
        for (var i = 0; i < places.length; i += 1) {
          if (places[i].block === block) {
            return places[i].off;
          }
        }
        var off = offsetOf(block, base);
        places.push({ block: block, off: off });
        return off;
      }
      var hits = canvas.strokes.filter(function (stroke, index) {
        if (stroke.erase) {
          return false;
        }
        var off = placeOf(stroke.block || null);
        return !!off && touchesInk(canvas, stroke, index, x - off.x, y - off.y, LINE_REACH + stroke.size / 2);
      });
      if (!hits.length) {
        return;
      }
      var entry = remember(gesture);
      hits.forEach(function (stroke) {
        var index = canvas.strokes.indexOf(stroke);
        canvas.strokes.splice(index, 1);
        entry.removed.push({ canvas: canvas, stroke: stroke, index: index });
      });
      redrawSheet(canvas);
      changed = true;
    });
    if (changed) {
      refresh(gesture.question);
    }
  }
  function pressureOf(event, ink) {
    var pressure = event.pressure;
    if (ink !== "pen" || event.pointerType !== "pen" || !(pressure > 0)) {
      return 1;
    }
    return Math.round((0.7 + 0.6 * Math.min(1, pressure)) * 100) / 100;
  }

  function capture(target, id) {
    if (typeof target.setPointerCapture === "function") {
      try {
        target.setPointerCapture(id);
      } catch (error) {
      }
    }
  }
  function remember(gesture) {
    if (!gesture.remembered) {
      gesture.remembered = true;
      gesture.question.history.push(gesture.entry);
    }
    return gesture.entry;
  }
  function startStroke(event, target, question, canvas) {
    if (canvas.strokes.length >= MAX_STROKES) {
      return;
    }
    var where = locate(canvas, event.clientX, event.clientY);
    if (!where) {
      return;
    }
    if (SHEET) {
      if (!contextOf(canvas)) {
        return;
      }
      var line = { size: LINE_WIDTH[canvas.ink], points: [[where.x, where.y, pressureOf(event, canvas.ink)]], block: null };
      canvas.strokes.push(line);
      question.history.push({ canvas: canvas, stroke: line });
      drawing = { id: event.pointerId, kind: "stroke", question: question, canvas: canvas, stroke: line, scale: 1, element: target };
      capture(target, event.pointerId);
      event.preventDefault();
      refresh(question);
      return;
    }
    if (!canvas.sized) {
      makeBitmap(canvas, where.size);
      if (canvas.strokes.length) {
        redraw(canvas);
      }
    }
    var context = contextOf(canvas);
    if (!context) {
      return;
    }
    var stroke = { size: tenth(LINE_WIDTH[canvas.ink] * where.scale), points: [[where.x, where.y, pressureOf(event, canvas.ink)]] };
    canvas.strokes.push(stroke);
    question.history.push({ canvas: canvas, stroke: stroke });
    prepare(canvas, context);
    paint(context, stroke, 0);
    drawing = { id: event.pointerId, kind: "stroke", question: question, canvas: canvas, stroke: stroke, scale: where.scale, element: target };
    capture(target, event.pointerId);
    event.preventDefault();
    refresh(question);
  }

  function extendStroke(event) {
    var canvas = drawing.canvas;
    var stroke = drawing.stroke;
    var where = locate(canvas, event.clientX, event.clientY);
    if (!where || stroke.points.length >= MAX_POINTS) {
      return;
    }
    var last = stroke.points[stroke.points.length - 1];
    var reach = 0.5 * drawing.scale;
    var dx = where.x - last[0];
    var dy = where.y - last[1];
    if (dx * dx + dy * dy < reach * reach) {
      return;
    }
    stroke.points.push([where.x, where.y, pressureOf(event, canvas.ink)]);
    var context = contextOf(canvas);
    if (context && SHEET) {
      if (canvas.sized) {
        placeInk(canvas, context, ORIGIN);
        paint(context, stroke, stroke.points.length - 1);
      }
    } else if (context) {
      paint(context, stroke, stroke.points.length - 1);
    }
    event.preventDefault();
  }

  function takeOut(question, canvas, stroke) {
    var at = canvas.strokes.indexOf(stroke);
    if (at >= 0) {
      canvas.strokes.splice(at, 1);
    }
    question.history = question.history.filter(function (entry) {
      return entry.stroke !== stroke;
    });
    redraw(canvas);
    refresh(question);
  }
  function trackOf(gesture, canvas) {
    for (var i = 0; i < gesture.tracks.length; i += 1) {
      if (gesture.tracks[i].canvas === canvas) {
        return gesture.tracks[i];
      }
    }
    var track = { canvas: canvas, stroke: null };
    gesture.tracks.push(track);
    return track;
  }

  function rubPoint(gesture, clientX, clientY) {
    if (SHEET) {
      rubSheet(gesture, clientX, clientY);
      return;
    }
    gesture.question.surfaces.forEach(function (surface) {
      var rect = rectOf(surface);
      var over = !!rect && reaches(rect, clientX, clientY, ERASER_SIZE / 2);
      surface.canvases.forEach(function (canvas) {
        if (!canvas.sized) {
          return;
        }
        var track = trackOf(gesture, canvas);
        var where = over ? locate(canvas, clientX, clientY) : null;
        if (!where) {
          track.stroke = null;
          return;
        }
        var stroke = track.stroke;
        if (!stroke) {
          if (canvas.strokes.length >= MAX_STROKES) {
            return;
          }
          stroke = { erase: true, size: tenth(ERASER_SIZE * where.scale), points: [[where.x, where.y, 1]] };
          canvas.strokes.push(stroke);
          remember(gesture).erase.push({ canvas: canvas, stroke: stroke });
          track.stroke = stroke;
          paintLive(canvas, stroke, 0);
          return;
        }
        if (stroke.points.length >= MAX_POINTS) {
          return;
        }
        var last = stroke.points[stroke.points.length - 1];
        var reach = 0.5 * where.scale;
        var dx = where.x - last[0];
        var dy = where.y - last[1];
        if (dx * dx + dy * dy < reach * reach) {
          return;
        }
        stroke.points.push([where.x, where.y, 1]);
        paintLive(canvas, stroke, stroke.points.length - 1);
      });
    });
  }

  function startRub(event, target, question) {
    drawing = { id: event.pointerId, kind: "rub", question: question, element: target, entry: { erase: [] }, remembered: false, moved: false, tracks: [] };
    if (SHEET) {
      var paper = target.getBoundingClientRect();
      drawing.last = { x: event.clientX - paper.left, y: event.clientY - paper.top };
    }
    rubPoint(drawing, event.clientX, event.clientY);
    capture(target, event.pointerId);
    event.preventDefault();
  }

  function continueRub(event) {
    drawing.moved = true;
    if (SHEET) {
      walkRub(drawing, event.clientX, event.clientY);
      return;
    }
    rubPoint(drawing, event.clientX, event.clientY);
  }
  function walkRub(gesture, clientX, clientY) {
    var paper = gesture.element.getBoundingClientRect();
    var from = gesture.last;
    var x = clientX - paper.left;
    var y = clientY - paper.top;
    var dx = x - from.x;
    var dy = y - from.y;
    var steps = Math.min(1000, Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / RUB_STEP)));
    for (var i = 1; i <= steps; i += 1) {
      rubSheet(gesture, paper.left + from.x + (dx * i) / steps, paper.top + from.y + (dy * i) / steps);
    }
    gesture.last = { x: x, y: y };
  }
  function boxOf(stroke) {
    var count = stroke.points.length;
    if (!stroke.box || stroke.box[4] !== count) {
      var box = [Infinity, Infinity, -Infinity, -Infinity, count];
      stroke.points.forEach(function (point) {
        box[0] = Math.min(box[0], point[0]);
        box[1] = Math.min(box[1], point[1]);
        box[2] = Math.max(box[2], point[0]);
        box[3] = Math.max(box[3], point[1]);
      });
      stroke.box = box;
    }
    return stroke.box;
  }
  function distanceSquared(x, y, from, to) {
    var dx = to[0] - from[0];
    var dy = to[1] - from[1];
    var length = dx * dx + dy * dy;
    var along = length > 0 ? Math.max(0, Math.min(1, ((x - from[0]) * dx + (y - from[1]) * dy) / length)) : 0;
    var px = from[0] + along * dx - x;
    var py = from[1] + along * dy - y;
    return px * px + py * py;
  }
  function touches(stroke, x, y, range) {
    var box = boxOf(stroke);
    if (x < box[0] - range || x > box[2] + range || y < box[1] - range || y > box[3] + range) {
      return false;
    }
    var limit = range * range;
    var points = stroke.points;
    for (var i = 0; i < points.length; i += 1) {
      if (distanceSquared(x, y, points[i > 0 ? i - 1 : 0], points[i]) <= limit) {
        return true;
      }
    }
    return false;
  }

  function sweepPoint(gesture, clientX, clientY) {
    if (SHEET) {
      sweepSheet(gesture, clientX, clientY);
      return;
    }
    var changed = false;
    gesture.question.surfaces.forEach(function (surface) {
      var rect = rectOf(surface);
      if (!rect || !reaches(rect, clientX, clientY, LINE_REACH)) {
        return;
      }
      surface.canvases.forEach(function (canvas) {
        if (!canvas.sized) {
          return;
        }
        var where = locate(canvas, clientX, clientY);
        if (!where) {
          return;
        }
        var reach = LINE_REACH * where.scale;
        var hits = canvas.strokes.filter(function (stroke) {
          return !stroke.erase && touches(stroke, where.x, where.y, reach + stroke.size / 2);
        });
        if (!hits.length) {
          return;
        }
        var entry = remember(gesture);
        hits.forEach(function (stroke) {
          var index = canvas.strokes.indexOf(stroke);
          canvas.strokes.splice(index, 1);
          entry.removed.push({ canvas: canvas, stroke: stroke, index: index });
        });
        redraw(canvas);
        changed = true;
      });
    });
    if (changed) {
      refresh(gesture.question);
    }
  }

  function startSweep(event, target, question) {
    drawing = {
      id: event.pointerId, kind: "sweep", question: question, element: target, entry: { removed: [] }, remembered: false, moved: false,
      last: { x: event.clientX, y: event.clientY }
    };
    sweepPoint(drawing, event.clientX, event.clientY);
    capture(target, event.pointerId);
    event.preventDefault();
  }
  function continueSweep(event) {
    var from = drawing.last;
    var dx = event.clientX - from.x;
    var dy = event.clientY - from.y;
    var steps = Math.min(60, Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / 6)));
    drawing.moved = true;
    for (var i = 1; i <= steps; i += 1) {
      sweepPoint(drawing, from.x + (dx * i) / steps, from.y + (dy * i) / steps);
    }
    drawing.last = { x: event.clientX, y: event.clientY };
  }
  function settleRub(gesture) {
    if (!gesture.remembered) {
      return;
    }
    var entry = gesture.entry;
    var touched = [];
    entry.erase = entry.erase.filter(function (item) {
      if (touched.indexOf(item.canvas) < 0) {
        touched.push(item.canvas);
      }
      if (rubsInk(item.canvas, item.stroke)) {
        return true;
      }
      var at = item.canvas.strokes.indexOf(item.stroke);
      if (at >= 0) {
        item.canvas.strokes.splice(at, 1);
      }
      return false;
    });
    if (!entry.erase.length) {
      var step = gesture.question.history.lastIndexOf(entry);
      if (step >= 0) {
        gesture.question.history.splice(step, 1);
      }
      gesture.remembered = false;
    }
    touched.forEach(redrawSheet);
  }
  function rubsInk(canvas, piece) {
    var block = piece.block || null;
    var end = canvas.strokes.indexOf(piece);
    for (var i = 0; i < end; i += 1) {
      var stroke = canvas.strokes[i];
      if (!stroke.erase && (stroke.block || null) === block) {
        var range = ERASER_SIZE / 2 + widest(stroke) / 2 + RUB_STEP / 2;
        for (var k = 0; k < piece.points.length; k += 1) {
          if (touches(stroke, piece.points[k][0], piece.points[k][1], range)) {
            return true;
          }
        }
      }
    }
    return false;
  }
  function widest(stroke) {
    var most = 1;
    stroke.points.forEach(function (point) {
      most = Math.max(most, point[2] || 1);
    });
    return stroke.size * most;
  }
  function revert(question, entry) {
    var touched = [];
    function mark(canvas) {
      if (touched.indexOf(canvas) < 0) {
        touched.push(canvas);
      }
    }
    if (entry.strike) {
      entry.strike.classList.remove("is-struck");
      return;
    }
    if (entry.cleared) {
      entry.cleared.forEach(function (item) {
        item.canvas.strokes = item.strokes.concat(item.canvas.strokes);
      });
      entry.struck.forEach(function (item) {
        if ((item.chosen || !item.option.classList.contains("is-chosen")) && !item.option.classList.contains("is-right")) {
          item.option.classList.add("is-struck");
        }
      });
      refresh(question);
      return;
    }
    if (entry.erase) {
      entry.erase.forEach(function (item) {
        var at = item.canvas.strokes.indexOf(item.stroke);
        if (at >= 0) {
          item.canvas.strokes.splice(at, 1);
        }
        mark(item.canvas);
      });
    } else if (entry.removed) {
      for (var i = entry.removed.length - 1; i >= 0; i -= 1) {
        var item = entry.removed[i];
        item.canvas.strokes.splice(item.index, 0, item.stroke);
        mark(item.canvas);
      }
    } else {
      takeOut(question, entry.canvas, entry.stroke);
      return;
    }
    touched.forEach(function (canvas) {
      redraw(canvas);
    });
    refresh(question);
  }
  function endStroke(event, cancelled) {
    if (!drawing || (event && event.pointerId !== drawing.id)) {
      return;
    }
    var done = drawing;
    drawing = null;
    if (typeof done.element.releasePointerCapture === "function") {
      try {
        done.element.releasePointerCapture(done.id);
      } catch (error) {
      }
    }
    if (SHEET && done.kind === "rub") {
      settleRub(done);
    }
    if (!cancelled) {
      if (SHEET && done.kind === "stroke") {
        anchor(done.question, done.canvas, done.stroke);
      }
      return;
    }
    if (done.kind === "stroke") {
      if (done.stroke.points.length < 2) {
        takeOut(done.question, done.canvas, done.stroke);
      } else if (SHEET) {
        anchor(done.question, done.canvas, done.stroke);
      }
    } else if (!done.moved && done.remembered) {
      var at = done.question.history.lastIndexOf(done.entry);
      if (at >= 0) {
        done.question.history.splice(at, 1);
      }
      revert(done.question, done.entry);
    }
  }
  function dropStrike(question, option) {
    for (var i = question.history.length - 1; i >= 0; i -= 1) {
      if (question.history[i].strike === option) {
        question.history.splice(i, 1);
        return;
      }
    }
  }

  function toggleStrike(option) {
    var question = questionHolding(option);
    var on = !option.classList.contains("is-struck");
    option.classList.toggle("is-struck", on);
    if (!question) {
      return;
    }
    if (on) {
      question.history.push({ strike: option });
    } else if (SHEET) {
      dropStrike(question, option);
    } else {
      question.history = question.history.filter(function (entry) {
        return entry.strike !== option;
      });
    }
  }

  function undo() {
    endStroke(null, false);
    var question = currentQuestion();
    var entry = question ? question.history.pop() : null;
    if (entry) {
      revert(question, entry);
    }
  }

  function wipe(question) {
    question.canvases.forEach(function (canvas) {
      canvas.strokes = [];
      release(canvas);
    });
    question.options.forEach(function (option) {
      option.classList.remove("is-struck");
    });
    question.history = [];
    refresh(question);
  }
  function unstrike(option) {
    var question = questionHolding(option);
    option.classList.remove("is-struck");
    if (question) {
      dropStrike(question, option);
    }
  }
  function clearPart(question) {
    var entry = { cleared: [], struck: [] };
    question.canvases.forEach(function (canvas) {
      if (canvas.strokes.length) {
        entry.cleared.push({ canvas: canvas, strokes: canvas.strokes });
        canvas.strokes = [];
        release(canvas);
      }
    });
    question.options.forEach(function (option) {
      if (option.classList.contains("is-struck")) {
        entry.struck.push({ option: option, chosen: option.classList.contains("is-chosen") });
        option.classList.remove("is-struck");
      }
    });
    if (entry.cleared.length || entry.struck.length) {
      question.history.push(entry);
    }
    refresh(question);
  }

  function clearQuestion() {
    endStroke(null, false);
    var question = currentQuestion();
    if (question && SHEET) {
      clearPart(question);
    } else if (question) {
      wipe(question);
    }
  }
  function showTool() {
    TOOL_NAMES.forEach(function (name) {
      if (toolButtons[name]) {
        toolButtons[name].setAttribute("aria-pressed", name === tool ? "true" : "false");
      }
    });
    questions.forEach(function (question) {
      question.el.classList.toggle("is-pen", tool === "pen");
      question.el.classList.toggle("is-highlighter", tool === "highlighter");
      question.el.classList.toggle("is-eraser", tool === "eraser");
      question.el.classList.toggle("is-line-eraser", tool === "line-eraser");
      question.el.classList.toggle("is-striking", tool === "strike");
      question.el.classList.toggle("is-drawing", drawingTool(tool));
      fitScratch(question);
    });
    if (SHEET) {
      markStuck();
    }
  }

  function chooseTool(name) {
    if (TOOL_NAMES.indexOf(name) < 0) {
      return;
    }
    endStroke(null, false);
    tool = name;
    showTool();
  }
  function startOver() {
    endStroke(null, false);
    questions.forEach(wipe);
    tool = "mark";
    showTool();
  }
  function closeTools() {
    endStroke(null, false);
    unstrikeRight();
    questions.forEach(function (question) {
      question.history = [];
    });
    tool = "mark";
    showTool();
  }
  section.addEventListener("click", function (event) {
    var target = event.target;
    if (!target || !target.closest || !running()) {
      return;
    }
    if (SHEET && drawing) {
      endStroke(null, false);
    }
    var button = target.closest("[data-tool],[data-pen]");
    if (button && tools.contains(button)) {
      var chosen = button.getAttribute("data-tool");
      var action = button.getAttribute("data-pen");
      if (chosen) {
        chooseTool(chosen);
      } else if (action === "undo") {
        undo();
      } else if (action === "clear") {
        clearQuestion();
      }
      return;
    }
    if (tool === "strike") {
      var option = target.closest(OPTION);
      if (option && section.contains(option)) {
        if (!(SHEET && option.getAttribute("aria-disabled") === "true")) {
          toggleStrike(option);
        }
        event.preventDefault();
        event.stopPropagation();
      }
    } else if (SHEET) {
      var picked = target.closest(OPTION);
      if (picked && section.contains(picked) && picked.classList.contains("is-struck") && picked.getAttribute("aria-disabled") !== "true") {
        unstrike(picked);
      }
    }
  }, true);
  function surfaceFor(question, clientX, clientY) {
    for (var i = 0; i < question.surfaces.length; i += 1) {
      var surface = question.surfaces[i];
      if (!surface.scratch) {
        var rect = rectOf(surface);
        if (rect && reaches(rect, clientX, clientY, 0)) {
          return surface;
        }
      }
    }
    return question.scratch;
  }

  section.addEventListener("pointerdown", function (event) {
    var target = event.target;
    if (!running() || drawing || !drawingTool(tool) || !target || !target.closest) {
      return;
    }
    var stylusEraser = event.pointerType === "pen" && (event.button === 5 || (event.buttons & 32) !== 0);
    if (event.button > 0 && !stylusEraser) {
      return;
    }
    var paperEl = target.closest(".question__scratch--ink");
    var question = paperEl ? questionOfPaper(paperEl) : null;
    if (!question) {
      return;
    }
    fitScratch(question);
    if (stylusEraser || tool === "eraser") {
      startRub(event, paperEl, question);
    } else if (tool === "line-eraser") {
      startSweep(event, paperEl, question);
    } else {
      var surface = surfaceFor(question, event.clientX, event.clientY);
      var canvas = null;
      if (surface) {
        surface.canvases.forEach(function (candidate) {
          if (candidate.ink === tool) {
            canvas = candidate;
          }
        });
      }
      if (canvas) {
        startStroke(event, paperEl, question, canvas);
      }
    }
  });

  section.addEventListener("pointermove", function (event) {
    if (!drawing || event.pointerId !== drawing.id) {
      return;
    }
    if (event.pointerType === "mouse" && event.buttons === 0) {
      endStroke(event, false);
      return;
    }
    if (drawing.kind === "stroke") {
      extendStroke(event);
    } else if (drawing.kind === "rub") {
      continueRub(event);
    } else {
      continueSweep(event);
    }
  });

  section.addEventListener("pointerup", function (event) {
    if (SHEET && drawing && event.pointerId === drawing.id) {
      if (drawing.kind === "stroke") {
        extendStroke(event);
      } else if (drawing.kind === "rub") {
        continueRub(event);
      } else {
        continueSweep(event);
      }
    }
    endStroke(event, false);
  });
  section.addEventListener("pointercancel", function (event) {
    endStroke(event, true);
  });
  section.addEventListener("lostpointercapture", function (event) {
    endStroke(event, false);
  });
  section.addEventListener("contextmenu", function (event) {
    var target = event.target;
    if (drawingTool(tool) && target && target.closest && target.closest(".question__scratch--ink")) {
      event.preventDefault();
    }
  });

  section.addEventListener("test:finish", SHEET ? closeTools : startOver);
  section.addEventListener("test:reset", startOver);
  if (SHEET) {
    section.addEventListener("test:layout", layoutAll);
    if (typeof window.ResizeObserver === "function") {
      new window.ResizeObserver(fitBar).observe(tools);
    } else if (typeof window.addEventListener === "function") {
      window.addEventListener("resize", fitBar);
    }
    if (typeof window.addEventListener === "function") {
      window.addEventListener("scroll", watchStuck, { passive: true });
      window.addEventListener("resize", watchStuck);
    }
    if (typeof window.MutationObserver === "function" && document.documentElement) {
      new window.MutationObserver(function () {
        questions.forEach(layoutPart);
      }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    }
  } else {
    section.addEventListener("test:layout", function () {
      questions.forEach(settleBitmaps);
    });
  }
  if (typeof window.ResizeObserver === "function") {
    var watcher = new window.ResizeObserver(function (entries) {
      each(entries, function (entry) {
        questions.forEach(function (question) {
          if (question.body && (question.body === entry.target || (SHEET && question.body.contains(entry.target)))) {
            fitScratch(question);
          }
        });
      });
    });
    questions.forEach(function (question) {
      if (question.body) {
        watcher.observe(question.body);
        if (SHEET) {
          each(question.body.querySelectorAll("textarea"), function (field) {
            watcher.observe(field);
          });
        }
      }
    });
  } else if (typeof window.addEventListener === "function") {
    window.addEventListener("resize", function () {
      questions.forEach(function (question) {
        fitScratch(question);
      });
    });
  }

  tools.hidden = false;
  showTool();
})();
