(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); };
var W = 640, H = 440, WALL_L = 60, WALL_R = 580, TOP = 30, SURF = 170, FLOOR = 410, K = 13;
var G = 600, DAMP = 4, DT = 1 / 120;
var STORE = 'buoyancy-lab-v1';

var LIQ = {
  water: { name: '水', color: '90,180,255' },
  salt:  { name: '鹽水', color: '70,150,230' },
  oil:   { name: '食用油', color: '240,200,40' },
  sugar: { name: '糖水', color: '225,170,120' }
};
var MAT = [
  { id: 'wood',  name: '木塊',   d: 0.6,  color: '#c68a4b', text: '#000', shape: 'sq' },
  { id: 'eraser',name: '橡皮擦', d: 1.1,  color: '#f48fb1', text: '#000', shape: 'sq' },
  { id: 'iron',  name: '鐵塊',   d: 7.9,  color: '#78828c', text: '#fff', shape: 'sq' },
  { id: 'candle',name: '蠟燭',   d: 0.88, color: '#f5efd8', text: '#000', shape: 'sq' },
  { id: 'clay',  name: '小黏土球', d: 1.7, color: '#8d6e63', text: '#fff', shape: 'round' },
  { id: 'ice',   name: '冰塊',   d: 0.92, color: '#b3e5fc', text: '#000', shape: 'sq' },
  { id: 'foam',  name: '保麗龍', d: 0.05, color: '#ffffff', text: '#000', shape: 'sq' }
];
var CMP_COLORS = ['#ffb74d', '#4db6ac', '#ba68c8'];
var CMP_TEXT = ['#000', '#000', '#000'];
var RESULT = { sink: '沉下去', suspend: '懸浮', float: '浮起來' };

var canvas = $('stage'), ctx = canvas.getContext('2d');
var dpr = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = W * dpr; canvas.height = H * dpr;
ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

var mode = 'free', liquidKey = 'water', salt = 50, matIdx = 0, vol = 40, clayMass = 68;
var cmpM = 120, cmpV = [60, 120, 200];
var objs = [], announced = false, pending = null, guess = null, showArrows = true;
var score = loadScore();

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function r1(v) { return Math.round(v * 10) / 10; }
function r2(v) { return Math.round(v * 100) / 100; }
function liqD() {
  if (liquidKey === 'water') return 1.0;
  if (liquidKey === 'salt') return 1 + 0.2 * salt / 100;
  if (liquidKey === 'oil') return 0.92;
  return 1.15;
}
function classify(o) {
  var dd = liqD() - o.m / o.v;
  if (Math.abs(dd) <= 0.015) return 'suspend';
  return dd > 0 ? 'float' : 'sink';
}
function calc(o) {
  var f = clamp((o.y + o.side / 2 - SURF) / o.side, 0, 1);
  return { f: f, B: liqD() * o.v * f };
}

/* ---------- 儲存 ---------- */
function loadScore() {
  try {
    var s = JSON.parse(localStorage.getItem(STORE));
    if (s && typeof s.right === 'number' && typeof s.total === 'number') return s;
  } catch (e) {}
  return { right: 0, total: 0 };
}
function saveScore() { try { localStorage.setItem(STORE, JSON.stringify(score)); } catch (e) {} }
function showScore() { $('score').textContent = '答對 ' + score.right + ' 次 ／ 猜了 ' + score.total + ' 次'; }

/* ---------- 物體 ---------- */
function mk(name, color, text, shape, m, v, x, label) {
  var side = K * Math.cbrt(v);
  return { name: name, label: label, color: color, text: text, shape: shape, m: m, v: v, side: side,
    x: x, y: 44 + side / 2, vy: 0, a: 0, state: 'ready', settled: false, rest: 0, t: 0 };
}
function curMass() {
  var mat = MAT[matIdx];
  return mat.id === 'clay' ? clayMass : r1(mat.d * vol);
}
function makeReady() {
  resolvePending();
  announced = false;
  objs = [];
  if (mode === 'free') {
    var mat = MAT[matIdx];
    objs.push(mk(mat.name, mat.color, mat.text, mat.shape, curMass(), vol, (WALL_L + WALL_R) / 2, mat.name));
    setStatus('選好東西，猜一猜，再放進水槽！');
  } else {
    var xs = [WALL_L + 87, (WALL_L + WALL_R) / 2, WALL_R - 87], L = ['A', 'B', 'C'];
    for (var i = 0; i < 3; i++) objs.push(mk('物體 ' + L[i], CMP_COLORS[i], CMP_TEXT[i], 'sq', cmpM, cmpV[i], xs[i], L[i]));
    setStatus('三個東西一樣重，但大小不同。先猜猜誰會浮起來，再按「三個一起放入」。');
    buildTable();
  }
  updateInfo();
}
function buildTable() {
  var b = $('cmpBody'); b.textContent = '';
  objs.forEach(function (o, i) {
    var tr = document.createElement('tr');
    var cells = [o.label, o.m + ' 克', o.v + ' 立方公分', r2(o.m / o.v) + '（' + denseWord(o.m / o.v) + '）', '還沒放'];
    cells.forEach(function (t, j) {
      var td = document.createElement(j === 0 ? 'th' : 'td');
      if (j === 0) td.scope = 'row';
      td.textContent = t; if (j === 4) td.id = 'res' + i;
      tr.appendChild(td);
    });
    b.appendChild(tr);
  });
}
function denseWord(d) { return d >= 2 ? '很擠' : d >= 1.05 ? '有點擠' : d >= 0.7 ? '普通' : '很鬆'; }
function updateInfo() {
  var ld = r2(liqD());
  $('liqInfo').textContent = LIQ[liquidKey].name + '的擠不擠指數（密度）：' + ld + '（每 1 立方公分重 ' + ld + ' 克）';
  if (mode === 'free') {
    var o = objs[0];
    var d = o.m / o.v;
    $('objInfo').textContent = o.name + '：重 ' + o.m + ' 克、大小 ' + o.v + ' 立方公分，擠不擠指數 ' + r2(d) + '（' + denseWord(d) + '）。';
  }
}
function setStatus(t) { $('status').textContent = t; }

/* ---------- 投放 ---------- */
function doDrop(x) {
  if (mode === 'free') {
    if (objs[0].state !== 'ready') makeReady();
    if ($('guessOn').checked && !guess) {
      setStatus('先猜猜看：選「沉下去」、「懸浮」或「浮起來」，再放入喔！');
      $('guessChips').querySelector('input').focus();
      return;
    }
    pending = $('guessOn').checked ? guess : null;
    clearGuess();
    $('guessMsg').textContent = '';
    startFall(objs[0], x);
    setStatus('放下去了，看看會發生什麼事…');
  } else {
    if (objs[0].state !== 'ready') makeReady();
    objs.forEach(function (o) { startFall(o, o.x); });
    setStatus('三個一起放下去了，仔細看！');
  }
}
function startFall(o, x) {
  o.x = clamp(x, WALL_L + o.side / 2 + 6, WALL_R - o.side / 2 - 6);
  o.state = 'fall'; o.t = 0; o.rest = 0; o.vy = 0; o.settled = false;
  if (reduce) { setFinal(o); settle(o); }
}
function setFinal(o) {
  var c = classify(o), r = o.m / o.v / liqD();
  if (c === 'float') o.y = SURF + r * o.side - o.side / 2;
  else if (c === 'sink') o.y = FLOOR - o.side / 2;
  else o.y = Math.max(o.y, SURF + o.side / 2 + 12);
  o.vy = 0;
}
function clearGuess() {
  guess = null;
  var rs = document.querySelectorAll('input[name=guess]');
  for (var i = 0; i < rs.length; i++) rs[i].checked = false;
}
function resolvePending() {
  if (pending && objs[0] && objs[0].state !== 'ready' && mode === 'free') {
    var truth = classify(objs[0]);
    score.total++;
    var msg;
    if (pending === truth) { score.right++; msg = '🎉 猜對了！結果是「' + RESULT[truth] + '」。'; }
    else msg = '再想想～結果是「' + RESULT[truth] + '」，你猜的是「' + RESULT[pending] + '」。';
    saveScore(); showScore();
    $('guessMsg').textContent = msg;
  }
  pending = null;
}

/* ---------- 物理 ---------- */
function stepObj(o, dt) {
  var rho = liqD(), half = o.side / 2;
  var f = clamp((o.y + half - SURF) / o.side, 0, 1);
  var a = G * (1 - rho * o.v * f / o.m);
  if (f > 0) a -= DAMP * o.vy;
  o.vy = clamp(o.vy + a * dt, -520, 520);
  o.y += o.vy * dt;
  var floorHit = false;
  if (o.y + half >= FLOOR) {
    o.y = FLOOR - half; if (o.vy > 0) o.vy = 0;
    if (a >= 0) floorHit = true;
  }
  if (o.y - half < TOP) { o.y = TOP + half; if (o.vy < 0) o.vy = 0; }
  o.a = a; o.t += dt;
  var f2 = clamp((o.y + half - SURF) / o.side, 0, 1), c = classify(o);
  var ok = floorHit ||
    (f2 > 0 && f2 < 1 && Math.abs(o.vy) < 6 && Math.abs(a) < 60) ||
    (c === 'suspend' && f2 >= 1 && Math.abs(o.vy) < 4);
  o.rest = ok ? o.rest + dt : 0;
  if (o.rest > 0.45) return true;
  if (o.t > 9) { setFinal(o); return true; }
  return false;
}
function settle(o) {
  o.settled = true; o.state = 'rest';
  var c = classify(o), k = calc(o), pct = Math.round(k.f * 100);
  var ld = r2(liqD()), od = r2(o.m / o.v), ln = LIQ[liquidKey].name;
  if (mode === 'free') {
    var t;
    if (c === 'float') t = o.name + '浮起來了！只有一部分泡在' + ln + '裡，浸入約 ' + pct + '%。它比' + ln + '「鬆」（' + od + ' 比 ' + ld + '），浮力和重力一樣大，所以停在水面。';
    else if (c === 'sink') t = o.name + '沉到底了！它比' + ln + '更「擠」（' + od + ' 比 ' + ld + '），浮力有，但比重力小。';
    else t = o.name + '懸浮在' + ln + '中間！它和' + ln + '一樣「擠」（' + od + ' 比 ' + ld + '），浮力等於重力。';
    setStatus(t);
    resolvePending();
  } else {
    var i = objs.indexOf(o), cell = $('res' + i);
    if (cell) cell.textContent = RESULT[c] + '（浸入 ' + pct + '%）';
    if (objs.every(function (x) { return x.settled; }) && !announced) {
      announced = true;
      setStatus('三個東西一樣重，但體積越大、裡面越「鬆」，就越容易浮起來；體積小、很「擠」就會沉。試試改變大小或換液體！');
    }
  }
}
function liquidChanged() {
  objs.forEach(function (o) {
    if (o.state === 'rest') { o.state = 'fall'; o.settled = false; o.rest = 0; o.t = 0; o.vy = 0; if (reduce) { setFinal(o); settle(o); } }
  });
  announced = false;
  updateInfo();
  if (mode === 'cmp') buildTable2();
}
function buildTable2() {
  // 液體改變後，已放入的結果要重新等待
  objs.forEach(function (o, i) {
    var c = $('res' + i);
    if (c) c.textContent = o.state === 'ready' ? '還沒放' : '看看…';
  });
}

/* ---------- 繪圖 ---------- */
function arrow(x, y1, y2, color, label, side) {
  var dir = y2 > y1 ? 1 : -1;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  function path() {
    ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2);
    ctx.moveTo(x - 9, y2 - dir * 14); ctx.lineTo(x, y2); ctx.lineTo(x + 9, y2 - dir * 14);
  }
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 9; path(); ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = 5; path(); ctx.stroke();
  ctx.font = 'bold 15px sans-serif'; ctx.textAlign = side < 0 ? 'right' : 'left'; ctx.textBaseline = 'middle';
  var tx = x + side * 14, ty = y2 + dir * 2;
  ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.strokeText(label, tx, ty);
  ctx.fillStyle = color; ctx.fillText(label, tx, ty);
}
function drawObj(o) {
  var h = o.side / 2;
  ctx.lineWidth = 3; ctx.strokeStyle = '#222'; ctx.fillStyle = o.color;
  ctx.beginPath();
  if (o.shape === 'round') ctx.arc(o.x, o.y, h, 0, Math.PI * 2);
  else ctx.rect(o.x - h, o.y - h, o.side, o.side);
  ctx.fill(); ctx.stroke();
  var size = clamp(o.side * 0.85 / Math.max(o.label.length, 1), 11, 22);
  ctx.font = 'bold ' + size + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = o.text; ctx.fillText(o.label, o.x, o.y);
}
function draw(ts) {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#f4f9ff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#b08968'; ctx.fillRect(0, FLOOR + 4, W, H - FLOOR - 4);
  ctx.fillStyle = 'rgba(' + LIQ[liquidKey].color + ',0.6)';
  ctx.fillRect(WALL_L, SURF, WALL_R - WALL_L, FLOOR - SURF);
  ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 3; ctx.beginPath();
  for (var x = WALL_L; x <= WALL_R; x += 8) {
    var y = SURF + Math.sin(x / 22 + ts / 500) * (reduce ? 0 : 1.6);
    if (x === WALL_L) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.strokeStyle = '#2f4b6b'; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.beginPath();
  ctx.moveTo(WALL_L, TOP); ctx.lineTo(WALL_L, FLOOR + 2); ctx.lineTo(WALL_R, FLOOR + 2); ctx.lineTo(WALL_R, TOP); ctx.stroke();
  ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#0f2a43'; ctx.fillText(LIQ[liquidKey].name, WALL_L + 8, FLOOR - 8);

  objs.forEach(function (o) {
    drawObj(o);
    if (o.state === 'ready') return;
    var k = calc(o), pct = Math.round(k.f * 100);
    if (mode === 'free') {
      ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      var tx = '浸入 ' + pct + '%', ty = Math.max(o.y - o.side / 2 - 8, 20);
      ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.strokeText(tx, o.x, ty);
      ctx.fillStyle = '#0f2a43'; ctx.fillText(tx, o.x, ty);
    }
    if (showArrows) {
      var lg = 3.6 * Math.sqrt(o.m), lb = 3.6 * Math.sqrt(k.B);
      var off = Math.min(12, o.side / 4);
      arrow(o.x - off, o.y, o.y + lg, '#c62828', '重力 ' + Math.round(o.m), -1);
      if (lb > 2) arrow(o.x + off, o.y, o.y - lb, '#1b5e20', '浮力 ' + Math.round(k.B), 1);
    }
  });
}
function updateImm() {
  var o = objs[0];
  $('immBox').hidden = mode !== 'free';
  if (mode !== 'free' || !o) return;
  var pct = o.state === 'ready' ? null : Math.round(calc(o).f * 100);
  var t = pct === null ? '浸入' + LIQ[liquidKey].name + '的部分：—' : '浸入' + LIQ[liquidKey].name + '的部分：' + pct + '%';
  if ($('immText').textContent !== t) $('immText').textContent = t;
  $('barFill').style.width = (pct || 0) + '%';
}
var last = 0, acc = 0;
function loop(ts) {
  var d = Math.min((ts - last) / 1000 || 0, 0.05); last = ts; acc += d;
  while (acc >= DT) {
    acc -= DT;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.state === 'fall' && !o.settled && stepObj(o, DT)) settle(o);
    }
  }
  draw(ts); updateImm();
  requestAnimationFrame(loop);
}

/* ---------- 介面 ---------- */
function buildPalette() {
  var p = $('palette');
  MAT.forEach(function (m, i) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'pal'; b.setAttribute('aria-pressed', i === matIdx ? 'true' : 'false');
    b.setAttribute('aria-label', m.name + '，按下選取，也可以拖進水槽');
    var sw = document.createElement('i'); sw.style.background = m.color; if (m.shape === 'round') sw.className = 'round';
    var s = document.createElement('span'); s.textContent = m.name;
    b.appendChild(sw); b.appendChild(s);
    attachDrag(b, i);
    p.appendChild(b);
  });
}
function selectMat(i) {
  matIdx = i;
  var bs = document.querySelectorAll('.pal');
  for (var k = 0; k < bs.length; k++) bs[k].setAttribute('aria-pressed', k === i ? 'true' : 'false');
  syncMassUI();
  makeReady();
}
function syncMassUI() {
  var mr = $('massRange'), clay = MAT[matIdx].id === 'clay';
  if (clay) { mr.min = 5; mr.max = 300; mr.step = 5; mr.value = clayMass; mr.disabled = false; }
  else { mr.disabled = true; mr.min = 0; mr.max = 800; mr.step = 0.1; mr.value = curMass(); }
  $('massOut').textContent = curMass();
  $('volOut').textContent = vol;
}
function attachDrag(btn, idx) {
  var sx = 0, sy = 0, down = false, dragging = false, ghost = null, pid = null;
  function inCanvas(cx, cy) {
    var r = canvas.getBoundingClientRect();
    return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom ? r : null;
  }
  btn.addEventListener('pointerdown', function (e) {
    down = true; dragging = false; sx = e.clientX; sy = e.clientY; pid = e.pointerId;
    try { btn.setPointerCapture(pid); } catch (er) {}
  });
  btn.addEventListener('pointermove', function (e) {
    if (!down) return;
    if (!dragging && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) {
      dragging = true;
      if (matIdx !== idx) selectMat(idx);
      ghost = document.createElement('div'); ghost.className = 'ghost'; ghost.textContent = MAT[idx].name;
      document.body.appendChild(ghost);
    }
    if (dragging) {
      ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
      canvas.classList.toggle('over', !!inCanvas(e.clientX, e.clientY));
      e.preventDefault();
    }
  });
  function end(e, cancel) {
    if (!down) return;
    down = false;
    try { btn.releasePointerCapture(pid); } catch (er) {}
    if (dragging) {
      var r = inCanvas(e.clientX, e.clientY);
      if (ghost) { ghost.remove(); ghost = null; }
      canvas.classList.remove('over');
      if (r && !cancel) doDrop((e.clientX - r.left) * W / r.width);
      btn._dragged = true;
      setTimeout(function () { btn._dragged = false; }, 50);
    }
    dragging = false;
  }
  btn.addEventListener('pointerup', function (e) { end(e, false); });
  btn.addEventListener('pointercancel', function (e) { end(e, true); });
  btn.addEventListener('click', function () { if (!btn._dragged && matIdx !== idx) selectMat(idx); });
}
function bindRange(id, outId, fn) {
  $(id).addEventListener('input', function () {
    $(outId).textContent = this.value; fn(+this.value);
  });
}
function setMode(m) {
  mode = m;
  $('modeFree').setAttribute('aria-pressed', m === 'free');
  $('modeCmp').setAttribute('aria-pressed', m === 'cmp');
  $('freePanel').hidden = m !== 'free';
  $('cmpPanel').hidden = m !== 'cmp';
  $('cmpTableBox').hidden = m !== 'cmp';
  makeReady();
}
function init() {
  buildPalette(); syncMassUI(); showScore();
  var liqs = document.querySelectorAll('input[name=liq]');
  for (var i = 0; i < liqs.length; i++) liqs[i].addEventListener('change', function () {
    liquidKey = this.value;
    $('saltRange').disabled = liquidKey !== 'salt';
    liquidChanged();
  });
  $('saltRange').disabled = true;
  bindRange('saltRange', 'saltOut', function (v) { salt = v; $('saltOut').textContent = v + '%'; liquidChanged(); });
  $('saltRange').addEventListener('input', function () { $('saltOut').textContent = this.value + '%'; });
  bindRange('volRange', 'volOut', function (v) { vol = v; syncMassUI(); makeReady(); });
  bindRange('massRange', 'massOut', function (v) { if (MAT[matIdx].id === 'clay') { clayMass = v; makeReady(); } });
  bindRange('cmpMass', 'cmpMassOut', function (v) { cmpM = v; makeReady(); });
  bindRange('cmpVa', 'cmpVaOut', function (v) { cmpV[0] = v; makeReady(); });
  bindRange('cmpVb', 'cmpVbOut', function (v) { cmpV[1] = v; makeReady(); });
  bindRange('cmpVc', 'cmpVcOut', function (v) { cmpV[2] = v; makeReady(); });
  var gs = document.querySelectorAll('input[name=guess]');
  for (var j = 0; j < gs.length; j++) gs[j].addEventListener('change', function () { guess = this.value; });
  $('guessOn').addEventListener('change', function () { $('guessChips').style.opacity = this.checked ? 1 : 0.4; });
  $('arrowOn').addEventListener('change', function () { showArrows = this.checked; });
  $('dropBtn').addEventListener('click', function () { doDrop((WALL_L + WALL_R) / 2); });
  $('dropAllBtn').addEventListener('click', function () { doDrop(0); });
  $('resetBtn').addEventListener('click', function () { makeReady(); $('guessMsg').textContent = ''; });
  $('clearBtn').addEventListener('click', function () {
    if (window.confirm('要清除答題紀錄嗎？')) {
      score = { right: 0, total: 0 };
      try { localStorage.removeItem(STORE); } catch (e) {}
      showScore();
    }
  });
  $('modeFree').addEventListener('click', function () { setMode('free'); });
  $('modeCmp').addEventListener('click', function () { setMode('cmp'); });
  makeReady();
  requestAnimationFrame(loop);
}
init();
})();
