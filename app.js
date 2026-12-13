(function () {
  'use strict';

  var DATA = JSON.parse(document.getElementById('mapData').textContent);
  var NAMES = DATA.names;
  var BORDERS = DATA.borders;
  var CODES = Object.keys(NAMES);        // the 50 states
  var CONTIG = Object.keys(BORDERS);     // the 48 states that share a border
  var NO_BORDERS = ['AK', 'HI'];         // no land borders, so they sit out the travel game
  var TOTAL = CODES.length;
  var MAX_DISPLAY_LEN = 40;

  // Loose name matching: ignore case, punctuation and extra spaces.
  function normalizeName(text) {
    return String(text == null ? '' : text).toLowerCase().split(/[^a-z]+/).join(' ').trim();
  }

  var CODE_BY_NAME = {};
  CODES.forEach(function (code) {
    var name = normalizeName(NAMES[code]);
    CODE_BY_NAME[name] = code;
    CODE_BY_NAME[name.replace(/ /g, '')] = code;
  });

  // The five Great Lakes, with the centre of each lake polygon in the
  // Commons map's coordinate space. Used to tag the anonymous <polygon>
  // shapes in the embedded SVG.
  var LAKES = [
    { code: 'SUP', name: 'Lake Superior', cx: 446.2, cy: 207.5 },
    { code: 'MIC', name: 'Lake Michigan', cx: 532.8, cy: 460.2 },
    { code: 'HUR', name: 'Lake Huron', cx: 728.5, cy: 408.1 },
    { code: 'ERI', name: 'Lake Erie', cx: 785.6, cy: 558.8 },
    { code: 'ONT', name: 'Lake Ontario', cx: 935.2, cy: 455.2 }
  ];
  var LAKE_CODES = LAKES.map(function (lake) { return lake.code; });
  var LAKE_NAMES = {};
  var LAKE_CODE_BY_NAME = {};
  LAKES.forEach(function (lake) {
    LAKE_NAMES[lake.code] = lake.name;
    var name = normalizeName(lake.name);                                  // "lake superior"
    LAKE_CODE_BY_NAME[name] = lake.code;
    LAKE_CODE_BY_NAME[name.replace(/^lake /, '')] = lake.code;             // "superior"
    LAKE_CODE_BY_NAME[name.replace(/ /g, '')] = lake.code;                 // "lakesuperior"
    LAKE_CODE_BY_NAME[name.replace(/^lake /, '').replace(/ /g, '')] = lake.code; // "superior"
  });

  var layer = document.getElementById('statesLayer');
  var els = {};

  function byId(id) { return document.getElementById(id); }
  var $sub = byId('sub');
  var $tabFind = byId('tab-find'), $tabTravel = byId('tab-travel');
  var $paneFind = byId('pane-find'), $paneTravel = byId('pane-travel');
  var $controlsFind = byId('controls-find'), $controlsTravel = byId('controls-travel');
  var $typeFind = byId('typebar-find'), $typeTravel = byId('typebar-travel');
  var $inputFind = byId('input-find'), $inputTravel = byId('input-travel');
  var $segFind = byId('diff-find'), $segTravel = byId('diff-travel');
  var $msg = byId('msg'), $overlay = byId('overlay');
  var $winTitle = byId('winTitle'), $winMsg = byId('winMsg'), $winStats = byId('winStats');
  var $targetLine = byId('targetLine'), $targetLead = byId('targetLead'), $targetName = byId('targetName');
  var $progress = byId('progress'), $progressFill = byId('progressFill');
  var $timer = byId('timer'), $attempts = byId('attempts'), $misses = byId('misses');
  var $fromName = byId('fromName'), $toName = byId('toName');
  var $crossings = byId('crossings'), $fewest = byId('fewest');
  var $wrongTurns = byId('wrongTurns'), $perfectTrips = byId('perfectTrips');
  var $revealBtn = byId('btnReveal');
  var $tabLakes = byId('tab-lakes');
  var $paneLakes = byId('pane-lakes');
  var $controlsLakes = byId('controls-lakes');
  var $typeLakes = byId('typebar-lakes');
  var $inputLakes = byId('input-lakes');
  var $segLakes = byId('diff-lakes');
  var $map = byId('map'), $lakesWrap = byId('lakesWrap');
  var $creditStates = byId('credit-states'), $creditLakes = byId('credit-lakes');
  var $lakeTargetLine = byId('lakeTargetLine');
  var $lakeTargetLead = byId('lakeTargetLead'), $lakeTargetName = byId('lakeTargetName');
  var $lakeProgress = byId('lakeProgress'), $lakeProgressFill = byId('lakeProgressFill');
  var $lakeTimer = byId('lakeTimer');
  var $lakeAttempts = byId('lakeAttempts'), $lakeMisses = byId('lakeMisses');
  var $revealLakesBtn = byId('btnRevealLakes');

  var active = 'find';
  var msgs = { find: { text: '', kind: '' }, travel: { text: '', kind: '' }, lakes: { text: '', kind: '' } };

  // ------------------------------------------------------------------ map
  // DC is a district, not one of the 50 states, and far too small to click.
  var dc = layer.querySelector('[data-code="DC"]');
  if (dc) layer.removeChild(dc);

  // Draw large states first and small states last, so the small Northeastern
  // states (RI, DE, CT, NJ) end up on top and stay clickable.
  var paths = Array.prototype.slice.call(layer.querySelectorAll('.state'));
  paths.sort(function (a, b) {
    var ra = a.getBBox(), rb = b.getBBox();
    return (rb.width * rb.height) - (ra.width * ra.height);
  });
  paths.forEach(function (el) {
    els[el.getAttribute('data-code')] = el;
    layer.appendChild(el);
  });

  // ---------------------------------------------------- Great Lakes map
  // The Commons SVG is embedded verbatim inside #lakesWrap. Its five lake
  // polygons share one blue fill, so tag each one by matching its
  // bounding-box centre to the closest known lake centre.
  var lakeLayer = $lakesWrap ? $lakesWrap.querySelector('svg') : null;
  var lakeEls = {};

  function polygonBounds(poly) {
    var nums = (poly.getAttribute('points') || '').match(/-?\d+(?:\.\d+)?/g) || [];
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i + 1 < nums.length; i += 2) {
      var x = parseFloat(nums[i]), y = parseFloat(nums[i + 1]);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  var lakeCandidates = [];
  if (lakeLayer) {
    var lakePolys = Array.prototype.slice.call(lakeLayer.querySelectorAll('polygon[fill="#A1C6E9"]'));
    lakePolys.forEach(function (el) {
      var b = polygonBounds(el);
      // Lake St. Clair is the small extra body of water between Huron and
      // Erie; this game only covers the five Great Lakes.
      if (!(b.width >= 60 && b.height >= 60)) return;
      var cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      var best = null, bestDist = Infinity;
      LAKES.forEach(function (lake) {
        var dx = cx - lake.cx, dy = cy - lake.cy, dist = dx * dx + dy * dy;
        if (dist < bestDist) { bestDist = dist; best = lake; }
      });
      if (best) lakeCandidates.push({ el: el, lake: best, area: b.width * b.height });
    });
    lakeCandidates.sort(function (a, b) { return b.area - a.area; });
    lakeCandidates.forEach(function (item) {
      var code = item.lake.code;
      if (lakeEls[code]) return;
      lakeEls[code] = item.el;
      item.el.setAttribute('data-lake', code);
      item.el.setAttribute('class', 'lake');
      item.el.setAttribute('role', 'button');
      item.el.setAttribute('aria-label', item.lake.name);
    });
    var missingLakes = LAKE_CODES.filter(function (code) { return !lakeEls[code]; });
    if (missingLakes.length) {
      console.error('Great Lakes map: could not tag ' + missingLakes.join(', '));
    }
  }

  function randomColor() {
    var hue = Math.floor(Math.random() * 360);
    var sat = 58 + Math.floor(Math.random() * 18);
    var light = 72 + Math.floor(Math.random() * 10);
    return 'hsl(' + hue + ',' + sat + '%,' + light + '%)';
  }

  function paintStates() {
    CODES.forEach(function (code) {
      if (els[code]) els[code].style.fill = randomColor();
    });
  }

  // Renderers rebuild the full state class list from game data; reset/clear/show-best
  // actions therefore need no separate class cleanup after their render call.
  function clearTransient() {
    CODES.forEach(function (code) {
      if (els[code]) els[code].setAttribute('class', 'state');
    });
  }

  function renderMsg() {
    var m = msgs[active];
    $msg.textContent = m.text;
    $msg.className = 'msg ' + m.kind;
  }

  function setMsgFor(game, text, kind) {
    msgs[game] = { text: text, kind: kind || '' };
    if (game === active) renderMsg();
  }

  function setMsg(text, kind) { setMsgFor(active, text, kind); }

  function flashMiss(code) {
    var el = els[code];
    if (!el) return;
    el.classList.add('miss');
    setTimeout(function () { el.classList.remove('miss'); }, 560);
  }

  function shuffled(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var swap = a[i]; a[i] = a[j]; a[j] = swap;
    }
    return a;
  }

  function plural(n) { return n === 1 ? '' : 's'; }

  function typed(text) {
    // Tidies raw input for the message when it is not a state name.
    return String(text == null ? '' : text).trim().slice(0, MAX_DISPLAY_LEN);
  }

  // ------------------------------------------------------------- confetti
  var canvas = byId('confetti');
  var ctx = canvas.getContext('2d');
  var width = 0, height = 0;
  var particles = [];
  var rafId = null;
  var running = false;
  var celebrating = false;
  var celebrateStop = null;
  function resize() { width = canvas.width = window.innerWidth; height = canvas.height = window.innerHeight; }
  window.addEventListener('resize', resize);
  resize();

  var COLORS = ['#fbbf24', '#f472b6', '#a78bfa', '#34d399', '#22d3ee', '#f87171', '#facc15', '#818cf8', '#e879f9', '#4ade80'];

  function burst(x, y, count) {
    for (var i = 0; i < count; i++) {
      var ang = Math.random() * Math.PI * 2;
      var sp = 2 + Math.random() * 9;
      var life = 50 + Math.random() * 70;
      particles.push({
        x: x, y: y,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
        gravity: 0.22, life: life, maxLife: life,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        size: 4 + Math.random() * 7,
        rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.2
      });
    }
    if (!running) { running = true; animate(); }
  }
  function animate() {
    ctx.clearRect(0, 0, width, height);
    var alive = 0;
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += p.gravity; p.vx *= 0.985; p.rot += p.vr; p.life--;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      alive++;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
    if (alive > 0 && running) { rafId = requestAnimationFrame(animate); }
    else { running = false; rafId = null; }
  }
  function stopConfetti() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    particles.length = 0;
    ctx.clearRect(0, 0, width, height);
  }
  function stopCelebrationRain() {
    celebrating = false;
    if (celebrateStop) { clearInterval(celebrateStop); celebrateStop = null; }
  }
  function celebrate() {
    burst(width / 2, height * 0.35, 180);
    celebrating = true;
    var bursts = 0;
    celebrateStop = setInterval(function () {
      if (!celebrating) return;
      burst(Math.random() * width, 0, 20);
      bursts++;
      if (bursts >= 12) stopCelebrationRain();
    }, 300);
  }

  // ------------------------------------------------- game 1: find the state
  // Both minigames share one difficulty selection.
  var difficulty = 'classic';
  var found = {};
  var skipped = {};
  var findAttempts = 0;
  var findMisses = 0;
  var findOrder = [];
  var findIdx = 0;
  var findOver = false;
  var findStarted = false;
  var findElapsed = 0;
  var findClock = 0;
  var findTimerId = null;
  var findHintTimer = null;
  var findHintCode = null;

  function findHard() { return difficulty === 'hard'; }
  function findCurrent() { return findOrder[findIdx] || null; }
  function findCovered() { return Object.keys(found).length + Object.keys(skipped).length; }
  function findRevealed() { return Object.keys(skipped).length; }
  function findFmt(ms) { return Math.floor(ms / 1000) + 's'; }
  function findNow() { return findElapsed + (findClock ? Date.now() - findClock : 0); }
  function findTickClock() { $timer.textContent = findFmt(findNow()); }
  function findRunClock() {
    if (findClock) return;
    findClock = Date.now();
    findTimerId = setInterval(findTickClock, 100);
    findTickClock();
  }
  function findHoldClock() {
    if (!findClock) return;
    findElapsed += Date.now() - findClock;
    findClock = 0;
    clearInterval(findTimerId);
    findTimerId = null;
    findTickClock();
  }
  function findCancelHint() {
    if (findHintTimer) { clearTimeout(findHintTimer); findHintTimer = null; }
    findHintCode = null;
  }
  function findHud() {
    $progress.textContent = findCovered() + ' / ' + TOTAL;
    $progressFill.style.width = (findCovered() / TOTAL * 100) + '%';
    $attempts.textContent = findAttempts;
    $misses.textContent = findMisses;
    var code = findCurrent();
    if (!code) {
      $targetLine.classList.add('done');
      $targetLead.textContent = 'All 50 states found!';
      $targetName.textContent = '';
      return;
    }
    $targetLine.classList.remove('done');
    if (findHard()) {
      // Hard mode shows the shape instead of the name.
      $targetLead.textContent = 'Name the glowing state';
      $targetName.textContent = '';
    } else {
      $targetLead.textContent = 'Find';
      $targetName.textContent = NAMES[code];
    }
  }
  function findRender() {
    CODES.forEach(function (code) {
      var el = els[code];
      if (!el) return;
      el.setAttribute('class', 'state');
      if (found[code]) el.classList.add('found');
      else if (skipped[code]) el.classList.add('skipped');
    });
    if (findHard()) {
      var ask = findCurrent();
      if (ask && els[ask]) els[ask].classList.add('ask');
    }
    findHud();
  }
  function findMarkFound(code) {
    findCancelHint();
    var el = els[code];
    if (el) {
      var r = el.getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + r.height / 2, 34);
    }
    found[code] = true;
    findIdx++;
    setMsg('Correct — ' + NAMES[code] + '!', 'ok');
    findRender();
    if (findCovered() >= TOTAL) findFinish();
  }
  function findMarkSkipped(code) {
    skipped[code] = true;
    findIdx++;
    setMsg(NAMES[code] + ' was revealed in orange.', '');
    findRender();
    if (findCovered() >= TOTAL) findFinish();
  }
  function findStartClockOnce() {
    if (findStarted) return;
    findStarted = true;
    findRunClock();
  }
  function findSubmitGuess(code, wrongMessage) {
    findStartClockOnce();
    findAttempts++;
    if (code === findCurrent()) { findMarkFound(code); return; }
    findMisses++;
    flashMiss(code);
    setMsg(wrongMessage, 'bad');
    findHud();
  }
  function findClick(code) {
    if (findOver || findHard() || !code || !NAMES[code]) return;
    if (findHintCode === code) findCancelHint();
    findSubmitGuess(code, 'That is ' + NAMES[code] + ' — find ' + NAMES[findCurrent()] + '.');
  }
  function findAnswer(raw) {
    if (findOver) return;
    var value = normalizeName(raw);
    if (!value) return;
    var code = CODE_BY_NAME[value];
    if (!code) {
      setMsg('"' + typed(raw) + '" is not a state name. Try the full name, like New Mexico.', 'bad');
      return;
    }
    if (found[code] || skipped[code]) {
      setMsg(NAMES[code] + ' is already done.', '');
      return;
    }
    findSubmitGuess(code, NAMES[code] + ' is not the glowing state.');
  }
  function findShowOne() {
    if (findOver || findHintCode) return;
    var code = findCurrent();
    if (!code) return;
    findStartClockOnce();
    if (findHard()) {
      // The shape is already on screen, so revealing means naming it.
      findMarkSkipped(code);
      setMsg('That state is ' + NAMES[code] + '.', 'ok');
      return;
    }
    if (els[code]) els[code].classList.add('hint');
    findHintCode = code;
    setMsg(NAMES[code] + ' is flashing on the map.', 'ok');
    findHintTimer = setTimeout(function () {
      findHintTimer = null;
      findHintCode = null;
      findMarkSkipped(code);
    }, 2500);
  }
  function findFinish() {
    findOver = true;
    findHoldClock();
    findCancelHint();
    setMsg('All 50 states found! 🎉', 'ok');
    celebrate();
    var revealed = findRevealed();
    var perfect = revealed === 0 && findMisses === 0;
    setTimeout(function () {
      $winTitle.textContent = perfect ? 'Perfect run!' : 'All 50 states found!';
      $winMsg.textContent = revealed === 0
        ? 'You found every state.'
        : 'You found ' + Object.keys(found).length + ' and revealed ' + revealed + '.';
      var line = 'Time: ' + $timer.textContent + '   •   Attempts: ' + findAttempts + '   •   Misses: ' + findMisses;
      if (revealed) line += '   •   Revealed: ' + revealed;
      $winStats.textContent = line;
      $overlay.classList.add('show');
    }, 900);
  }
  function findReset() {
    findCancelHint();
    findHoldClock();
    findElapsed = 0;
    findOver = false;
    findStarted = false;
    found = {};
    skipped = {};
    findAttempts = 0;
    findMisses = 0;
    findIdx = 0;
    findOrder = shuffled(CODES);
    $overlay.classList.remove('show');
    $timer.textContent = '0s';
    findRender();
    setMsgFor('find', findHard()
      ? 'Hard mode: type the name of the glowing state.'
      : 'Find ' + NAMES[findOrder[0]] + '.', '');
  }

  // ------------------------------------------------------ game 2: travel
  var trip = null;
  var route = [];
  var wrongTurns = 0;
  var tripsDone = 0;
  var perfectTrips = 0;
  var tripCounted = false;
  var tripWasPerfect = false;
  var solved = false;
  var showingBest = false;
  var showRoute = false;

  function travelHard() { return difficulty === 'hard'; }

  // Fewest crossings between two states: breadth-first search over the borders.
  function fewestRoute(from, to) {
    var queue = [from];
    var parent = {};
    var seen = {};
    seen[from] = true;
    while (queue.length) {
      var cur = queue.shift();
      if (cur === to) break;
      var neighbours = BORDERS[cur] || [];
      for (var i = 0; i < neighbours.length; i++) {
        var n = neighbours[i];
        if (!seen[n]) { seen[n] = true; parent[n] = cur; queue.push(n); }
      }
    }
    if (!seen[to]) return null;
    var out = [to];
    while (out[0] !== from) out.unshift(parent[out[0]]);
    return out;
  }

  function pickTrip() {
    var i, a, b, best;
    for (i = 0; i < 400; i++) {
      a = CONTIG[Math.floor(Math.random() * CONTIG.length)];
      b = CONTIG[Math.floor(Math.random() * CONTIG.length)];
      if (a === b) continue;
      if (trip && ((a === trip.from && b === trip.to) || (a === trip.to && b === trip.from))) continue;
      best = fewestRoute(a, b);
      if (best && best.length - 1 >= 3) return { from: a, to: b, best: best.length - 1, bestPath: best };
    }
    a = CONTIG[0];
    b = CONTIG[1];
    best = fewestRoute(a, b) || [a, b];
    return { from: a, to: b, best: best.length - 1, bestPath: best };
  }

  function travelHud() {
    $fromName.textContent = trip ? NAMES[trip.from] : '–';
    $toName.textContent = trip ? NAMES[trip.to] : '–';
    $crossings.textContent = route.length ? route.length - 1 : 0;
    $fewest.textContent = (trip && solved) ? trip.best : '?';
    $wrongTurns.textContent = wrongTurns;
    $perfectTrips.textContent = perfectTrips + ' / ' + tripsDone;
  }

  // Hard travel hides every state except the one you start in, the one you are
  // going to, and the states you have already travelled through. Every state
  // you type correctly appears on the map as part of your route.
  function travelRender() {
    if (!trip) return;
    CODES.forEach(function (code) {
      var el = els[code];
      if (el) el.setAttribute('class', 'state');
    });
    if (travelHard() && !showingBest && !showRoute) {
      CODES.forEach(function (code) {
        var el = els[code];
        if (!el) return;
        if (code === trip.from) el.classList.add('start');
        else if (code === trip.to) el.classList.add('dest');
        else if (route.indexOf(code) !== -1) el.classList.add('onpath');
        else el.classList.add('blank');
      });
      var here = route[route.length - 1];
      if (els[here]) els[here].classList.add('cur');
      return;
    }
    NO_BORDERS.forEach(function (code) {
      if (els[code]) els[code].classList.add('off');
    });
    var shown = showingBest ? trip.bestPath : route;
    shown.forEach(function (code) {
      if (els[code]) els[code].classList.add(showingBest ? 'best' : 'onpath');
    });
    if (els[trip.from]) els[trip.from].classList.add('start');
    if (els[trip.to]) els[trip.to].classList.add('dest');
    if (!showingBest) {
      var here = route[route.length - 1];
      if (els[here]) els[here].classList.add('cur');
    }
  }

  function travelNew() {
    trip = pickTrip();
    route = [trip.from];
    wrongTurns = 0;
    solved = false;
    showingBest = false;
    showRoute = false;
    tripCounted = false;
    tripWasPerfect = false;
    travelRender();
    travelHud();
    setMsgFor('travel', travelHard()
      ? 'Hard mode: only ' + NAMES[trip.from] + ' and ' + NAMES[trip.to] + ' are shown to start. ' +
        'You are in ' + NAMES[trip.from] + ' — type a state that touches it and it will appear on the map.'
      : 'You are in ' + NAMES[trip.from] + '. Click a state that touches it to move.', '');
  }

  function travelScore(perfect) {
    if (!tripCounted) {
      tripCounted = true;
      tripWasPerfect = perfect;
      tripsDone++;
      if (perfect) perfectTrips++;
    }
    travelHud();
  }

  function travelArrive() {
    solved = true;
    showRoute = true;      // light the whole route up as a payoff
    travelRender();
    var n = route.length - 1;
    if (n === trip.best) {
      travelScore(true);
      setMsg('Perfect route! ' + n + ' crossing' + plural(n) + ' — the fewest possible.', 'ok');
      var el = els[trip.to];
      if (el) {
        var r = el.getBoundingClientRect();
        burst(r.left + r.width / 2, r.top + r.height / 2, 120);
      }
    } else {
      travelScore(false);
      setMsg('You made it in ' + n + ' crossings. The fewest possible is ' + trip.best + ' — try Clear Route to beat it.', 'bad');
    }
    travelHud();
  }

  // Click and typed inputs validate differently, then share this route transition.
  function travelMove(code) {
    var here = route[route.length - 1];
    if (code === here) {
      setMsg('You are already in ' + NAMES[code] + '.', '');
      return;
    }
    if (route.length > 1 && code === route[route.length - 2]) {
      route.pop();
      travelRender();
      travelHud();
      var back = route.length - 1;
      setMsg('Back in ' + NAMES[code] + '. ' + back + ' crossing' + plural(back) + ' so far.', '');
      return;
    }
    if (BORDERS[here].indexOf(code) === -1) {
      wrongTurns++;
      flashMiss(code);
      travelHud();
      setMsg(NAMES[code] + ' does not touch ' + NAMES[here] + '.', 'bad');
      return;
    }
    route.push(code);
    if (code === trip.to) { travelArrive(); return; }
    travelRender();
    travelHud();
    var n = route.length - 1;
    setMsg('Now in ' + NAMES[code] + ' (' + n + ' crossing' + plural(n) + '). ' +
      (travelHard() ? 'Type a state that touches it — it will appear on the map.' : 'Click a state that touches it.'), '');
  }

  function travelClick(code) {
    if (!trip || solved || travelHard() || !BORDERS[code]) return;
    travelMove(code);
  }

  function travelType(raw) {
    if (!trip) return;
    if (solved) {
      setMsg('This trip is done — press New Trip or Clear Route.', '');
      return;
    }
    var value = normalizeName(raw);
    if (!value) return;
    var code = CODE_BY_NAME[value];
    if (!code) {
      setMsg('"' + typed(raw) + '" is not a state name. Try the full name, like New Mexico.', 'bad');
      return;
    }
    if (!BORDERS[code]) {
      setMsg(NAMES[code] + ' has no land borders, so you cannot drive there.', 'bad');
      return;
    }
    travelMove(code);
  }

  function travelClear() {
    if (!trip) return;
    if (tripCounted) {
      tripsDone--;
      if (tripWasPerfect) perfectTrips--;
      tripCounted = false;
      tripWasPerfect = false;
    }
    route = [trip.from];
    solved = false;
    showingBest = false;
    showRoute = false;
    travelRender();
    travelHud();
    setMsg('Route cleared. You are in ' + NAMES[trip.from] + '.', '');
  }

  function travelShowBest() {
    if (!trip || showingBest) return;
    if (!tripCounted) {
      tripCounted = true;
      tripWasPerfect = false;
      tripsDone++;
    }
    showingBest = true;
    solved = true;
    travelRender();
    travelHud();
    setMsg('Best route: ' + trip.bestPath.map(function (c) { return NAMES[c]; }).join(' → ') +
      ' (' + trip.best + ' crossing' + plural(trip.best) + ').', 'ok');
  }

  // ------------------------------------------------- game 3: great lakes
  var lakeFound = {};
  var lakeSkipped = {};
  var lakeAttempts = 0;
  var lakeMisses = 0;
  var lakeOrder = [];
  var lakeIdx = 0;
  var lakeOver = false;
  var lakeStarted = false;
  var lakeElapsed = 0;
  var lakeClock = 0;
  var lakeTimerId = null;
  var lakeHintTimer = null;
  var lakeHintCode = null;

  function lakeHard() { return difficulty === 'hard'; }
  function lakeCurrent() { return lakeOrder[lakeIdx] || null; }
  function lakeCovered() { return Object.keys(lakeFound).length + Object.keys(lakeSkipped).length; }
  function lakeRevealed() { return Object.keys(lakeSkipped).length; }
  function lakeFmt(ms) { return Math.floor(ms / 1000) + 's'; }
  function lakeNow() { return lakeElapsed + (lakeClock ? Date.now() - lakeClock : 0); }
  function lakeTickClock() { $lakeTimer.textContent = lakeFmt(lakeNow()); }
  function lakeRunClock() {
    if (lakeClock) return;
    lakeClock = Date.now();
    lakeTimerId = setInterval(lakeTickClock, 100);
    lakeTickClock();
  }
  function lakeHoldClock() {
    if (!lakeClock) return;
    lakeElapsed += Date.now() - lakeClock;
    lakeClock = 0;
    clearInterval(lakeTimerId);
    lakeTimerId = null;
    lakeTickClock();
  }
  function lakeCancelHint() {
    if (lakeHintTimer) { clearTimeout(lakeHintTimer); lakeHintTimer = null; }
    lakeHintCode = null;
  }
  function lakeHud() {
    $lakeProgress.textContent = lakeCovered() + ' / ' + LAKE_CODES.length;
    $lakeProgressFill.style.width = (lakeCovered() / LAKE_CODES.length * 100) + '%';
    $lakeAttempts.textContent = lakeAttempts;
    $lakeMisses.textContent = lakeMisses;
    var code = lakeCurrent();
    if (!code) {
      $lakeTargetLine.classList.add('done');
      $lakeTargetLead.textContent = 'All 5 Great Lakes found!';
      $lakeTargetName.textContent = '';
      return;
    }
    $lakeTargetLine.classList.remove('done');
    if (lakeHard()) {
      // Hard mode shows the shape instead of the name.
      $lakeTargetLead.textContent = 'Name the glowing lake';
      $lakeTargetName.textContent = '';
    } else {
      $lakeTargetLead.textContent = 'Find';
      $lakeTargetName.textContent = LAKE_NAMES[code];
    }
  }
  function lakeRender() {
    LAKE_CODES.forEach(function (code) {
      var el = lakeEls[code];
      if (!el) return;
      el.setAttribute('class', 'lake');
      if (lakeFound[code]) el.classList.add('found');
      else if (lakeSkipped[code]) el.classList.add('skipped');
    });
    if (lakeHard()) {
      var ask = lakeCurrent();
      if (ask && lakeEls[ask]) lakeEls[ask].classList.add('ask');
    }
    lakeHud();
  }
  function flashLakeMiss(code) {
    var el = lakeEls[code];
    if (!el) return;
    el.classList.add('miss');
    setTimeout(function () { el.classList.remove('miss'); }, 560);
  }
  function lakeMarkFound(code) {
    lakeCancelHint();
    var el = lakeEls[code];
    if (el) {
      var r = el.getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + r.height / 2, 34);
    }
    lakeFound[code] = true;
    lakeIdx++;
    setMsg('Correct — ' + LAKE_NAMES[code] + '!', 'ok');
    lakeRender();
    if (lakeCovered() >= LAKE_CODES.length) lakeFinish();
  }
  function lakeMarkSkipped(code) {
    lakeSkipped[code] = true;
    lakeIdx++;
    setMsg(LAKE_NAMES[code] + ' was revealed in orange.', '');
    lakeRender();
    if (lakeCovered() >= LAKE_CODES.length) lakeFinish();
  }
  function lakeStartClockOnce() {
    if (lakeStarted) return;
    lakeStarted = true;
    lakeRunClock();
  }
  function lakeSubmitGuess(code, wrongMessage) {
    lakeStartClockOnce();
    lakeAttempts++;
    if (code === lakeCurrent()) { lakeMarkFound(code); return; }
    lakeMisses++;
    flashLakeMiss(code);
    setMsg(wrongMessage, 'bad');
    lakeHud();
  }
  function lakeClick(code) {
    if (lakeOver || lakeHard() || !code || !LAKE_NAMES[code]) return;
    if (lakeFound[code] || lakeSkipped[code]) return;
    if (lakeHintCode === code) lakeCancelHint();
    lakeSubmitGuess(code, 'That is ' + LAKE_NAMES[code] + ' — find ' + LAKE_NAMES[lakeCurrent()] + '.');
  }
  function lakeAnswer(raw) {
    if (lakeOver) return;
    var value = normalizeName(raw);
    if (!value) return;
    var code = LAKE_CODE_BY_NAME[value];
    if (!code) {
      setMsg('"' + typed(raw) + '" is not one of the Great Lakes. Try the full name, like Lake Superior.', 'bad');
      return;
    }
    if (lakeFound[code] || lakeSkipped[code]) {
      setMsg(LAKE_NAMES[code] + ' is already done.', '');
      return;
    }
    lakeSubmitGuess(code, LAKE_NAMES[code] + ' is not the glowing lake.');
  }
  function lakeShowOne() {
    if (lakeOver || lakeHintCode) return;
    var code = lakeCurrent();
    if (!code) return;
    lakeStartClockOnce();
    if (lakeHard()) {
      // The shape is already on screen, so revealing means naming it.
      lakeMarkSkipped(code);
      setMsg('That lake is ' + LAKE_NAMES[code] + '.', 'ok');
      return;
    }
    if (lakeEls[code]) lakeEls[code].classList.add('hint');
    lakeHintCode = code;
    setMsg(LAKE_NAMES[code] + ' is flashing on the map.', 'ok');
    lakeHintTimer = setTimeout(function () {
      lakeHintTimer = null;
      lakeHintCode = null;
      lakeMarkSkipped(code);
    }, 2500);
  }
  function lakeFinish() {
    lakeOver = true;
    lakeHoldClock();
    lakeCancelHint();
    if ($lakesWrap) $lakesWrap.classList.add('show-labels');
    setMsg('All 5 Great Lakes found! 🎉', 'ok');
    celebrate();
    var revealed = lakeRevealed();
    var perfect = revealed === 0 && lakeMisses === 0;
    setTimeout(function () {
      if (!lakeOver || active !== 'lakes') return;
      $winTitle.textContent = perfect ? 'Perfect run!' : 'All 5 Great Lakes found!';
      $winMsg.textContent = revealed === 0
        ? 'You found every Great Lake.'
        : 'You found ' + Object.keys(lakeFound).length + ' and revealed ' + revealed + '.';
      var line = 'Time: ' + $lakeTimer.textContent + '   •   Attempts: ' + lakeAttempts + '   •   Misses: ' + lakeMisses;
      if (revealed) line += '   •   Revealed: ' + revealed;
      $winStats.textContent = line;
      $overlay.classList.add('show');
    }, 900);
  }
  function lakeReset() {
    lakeCancelHint();
    lakeHoldClock();
    lakeElapsed = 0;
    lakeOver = false;
    lakeStarted = false;
    lakeFound = {};
    lakeSkipped = {};
    lakeAttempts = 0;
    lakeMisses = 0;
    lakeIdx = 0;
    lakeOrder = shuffled(LAKE_CODES);
    if ($lakesWrap) $lakesWrap.classList.remove('show-labels');
    $overlay.classList.remove('show');
    $lakeTimer.textContent = '0s';
    lakeRender();
    setMsgFor('lakes', lakeHard()
      ? 'Hard mode: type the name of the glowing lake.'
      : 'Find ' + LAKE_NAMES[lakeOrder[0]] + '.', '');
  }

  // ------------------------------------------------- difficulties + tabs
  function setSeg(group, value) {
    var buttons = group.querySelectorAll('.segbtn');
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].getAttribute('data-diff') === value;
      buttons[i].classList.toggle('active', on);
      buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function subText() {
    if (active === 'find') {
      return findHard()
        ? 'Type the name of the state that is glowing on the map'
        : 'Click the state that matches the name below';
    }
    if (active === 'lakes') {
      return lakeHard()
        ? 'Type the name of the lake that is glowing on the map'
        : 'Click the lake that matches the name below';
    }
    return travelHard()
      ? 'Hard: your start and destination are shown — type each state you pass through and it appears on the map'
      : 'Hop from state to state. Fewest border crossings wins.';
  }

  function syncTyping() {
    var findTyping = active === 'find' && findHard();
    var travelTyping = active === 'travel' && travelHard();
    var lakesTyping = active === 'lakes' && lakeHard();
    $typeFind.classList.toggle('hidden', !findTyping);
    $typeTravel.classList.toggle('hidden', !travelTyping);
    $typeLakes.classList.toggle('hidden', !lakesTyping);
    layer.classList.toggle('no-click', findTyping || travelTyping);
    if ($lakesWrap) $lakesWrap.classList.toggle('no-click', lakesTyping);
    if (findTyping) $inputFind.focus();
    else if (travelTyping) $inputTravel.focus();
    else if (lakesTyping) $inputLakes.focus();
  }

  function setDifficulty(value) {
    if ((value !== 'classic' && value !== 'hard') || difficulty === value) return;
    difficulty = value;
    setSeg($segFind, value);
    setSeg($segTravel, value);
    setSeg($segLakes, value);
    $revealBtn.textContent = findHard() ? 'Tell Me the Name' : 'Show Me This One';
    $revealLakesBtn.textContent = lakeHard() ? 'Tell Me the Name' : 'Show Me This Lake';
    findCancelHint();
    lakeCancelHint();
    clearTransient();
    if (active === 'find') findRender();
    else if (active === 'travel') { travelRender(); travelHud(); }
    else { lakeRender(); lakeHud(); }
    $sub.textContent = subText();
    syncTyping();

    if (findOver) setMsgFor('find', 'All 50 states found!', 'ok');
    else if (findHard()) {
      setMsgFor('find', findCurrent() ? 'Hard mode: type the name of the glowing state.' : '', '');
    } else if (findCurrent()) {
      setMsgFor('find', 'Find ' + NAMES[findCurrent()] + '.', '');
    }

    if (trip && !solved) {
      setMsgFor('travel', travelHard()
        ? 'Hard mode: states you have not travelled through are hidden. ' +
          'You are in ' + NAMES[route[route.length - 1]] + ' — type a state that touches it and it will appear on the map.'
        : 'You are in ' + NAMES[route[route.length - 1]] + '. Click a state that touches it to move.', '');
    }

    if (lakeOver) {
      setMsgFor('lakes', 'All 5 Great Lakes found!', 'ok');
    } else if (lakeCurrent()) {
      setMsgFor('lakes', lakeHard()
        ? 'Hard mode: type the name of the glowing lake.'
        : 'Find ' + LAKE_NAMES[lakeCurrent()] + '.', '');
    }
  }

  function setGame(name) {
    if (name === active) return;
    active = name;
    findHoldClock();
    findCancelHint();
    lakeHoldClock();
    lakeCancelHint();
    clearTransient();

    $tabFind.classList.toggle('active', name === 'find');
    $tabFind.setAttribute('aria-selected', name === 'find' ? 'true' : 'false');
    $tabTravel.classList.toggle('active', name === 'travel');
    $tabTravel.setAttribute('aria-selected', name === 'travel' ? 'true' : 'false');
    $tabLakes.classList.toggle('active', name === 'lakes');
    $tabLakes.setAttribute('aria-selected', name === 'lakes' ? 'true' : 'false');

    $paneFind.classList.toggle('hidden', name !== 'find');
    $paneTravel.classList.toggle('hidden', name !== 'travel');
    $paneLakes.classList.toggle('hidden', name !== 'lakes');

    $controlsFind.classList.toggle('hidden', name !== 'find');
    $controlsTravel.classList.toggle('hidden', name !== 'travel');
    $controlsLakes.classList.toggle('hidden', name !== 'lakes');

    $map.classList.toggle('hidden', name === 'lakes');
    $lakesWrap.classList.toggle('hidden', name !== 'lakes');
    $creditStates.classList.toggle('hidden', name === 'lakes');
    $creditLakes.classList.toggle('hidden', name !== 'lakes');

    $overlay.classList.remove('show');

    if (name === 'find') {
      findRender();
      if (findStarted && !findOver) findRunClock();
    } else if (name === 'travel') {
      if (trip) { travelRender(); travelHud(); } else { travelNew(); }
    } else {
      if (!lakeOrder.length) lakeReset();
      lakeRender();
      if (lakeStarted && !lakeOver) lakeRunClock();
    }

    $sub.textContent = subText();
    syncTyping();
    renderMsg();
  }

  function submitFind() {
    var value = $inputFind.value;
    $inputFind.value = '';
    findAnswer(value);
  }

  function submitTravel() {
    var value = $inputTravel.value;
    $inputTravel.value = '';
    travelType(value);
  }

  function submitLake() {
    var value = $inputLakes.value;
    $inputLakes.value = '';
    lakeAnswer(value);
  }

  function resetActive() {
    if (active === 'find') findReset();
    else if (active === 'lakes') lakeReset();
  }

  // ---------------------------------------------------------------- wiring
  layer.addEventListener('click', function (e) {
    var p = e.target.closest('.state');
    if (!p) return;
    var code = p.getAttribute('data-code');
    if (active === 'find') findClick(code); else travelClick(code);
  });

  if (lakeLayer) {
    lakeLayer.addEventListener('click', function (e) {
      var p = e.target.closest('[data-lake]');
      if (!p) return;
      lakeClick(p.getAttribute('data-lake'));
    });
  }

  $tabFind.addEventListener('click', function () { setGame('find'); });
  $tabTravel.addEventListener('click', function () { setGame('travel'); });
  $tabLakes.addEventListener('click', function () { setGame('lakes'); });
  $segFind.addEventListener('click', function (e) {
    var btn = e.target.closest('.segbtn');
    if (btn) setDifficulty(btn.getAttribute('data-diff'));
  });
  $segTravel.addEventListener('click', function (e) {
    var btn = e.target.closest('.segbtn');
    if (btn) setDifficulty(btn.getAttribute('data-diff'));
  });
  $segLakes.addEventListener('click', function (e) {
    var btn = e.target.closest('.segbtn');
    if (btn) setDifficulty(btn.getAttribute('data-diff'));
  });
  byId('btnSubmitFind').addEventListener('click', submitFind);
  byId('btnSubmitTravel').addEventListener('click', submitTravel);
  byId('btnSubmitLakes').addEventListener('click', submitLake);
  $inputFind.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); submitFind(); }
  });
  $inputTravel.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); submitTravel(); }
  });
  $inputLakes.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); submitLake(); }
  });
  byId('btnReveal').addEventListener('click', findShowOne);
  byId('btnAgain').addEventListener('click', findReset);
  byId('btnRevealLakes').addEventListener('click', lakeShowOne);
  byId('btnAgainLakes').addEventListener('click', lakeReset);
  byId('btnWinAgain').addEventListener('click', resetActive);
  byId('btnClear').addEventListener('click', travelClear);
  byId('btnBest').addEventListener('click', travelShowBest);
  byId('btnNewTrip').addEventListener('click', travelNew);
  $overlay.addEventListener('click', function (e) {
    if (e.target === $overlay && active !== 'travel') resetActive();
  });

  setSeg($segFind, difficulty);
  setSeg($segTravel, difficulty);
  setSeg($segLakes, difficulty);
  $revealLakesBtn.textContent = lakeHard() ? 'Tell Me the Name' : 'Show Me This Lake';
  findOrder = shuffled(CODES);
  paintStates();
  findRender();
  lakeReset();
  msgs.find = { text: 'Find ' + NAMES[findOrder[0]] + '.', kind: '' };
  msgs.travel = { text: 'Press New Trip to plan a route.', kind: '' };
  travelHud();
  renderMsg();
})();
