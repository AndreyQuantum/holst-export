(function () {
  'use strict';
  var DATA = JSON.parse(document.getElementById('board-data').textContent);
  var main = document.getElementById('main');
  var world = document.getElementById('world');
  var labels = document.getElementById('labels');
  var zoomLabel = document.getElementById('zoomval');
  var view = { x: 0, y: 0, z: 0.05 };
  var MIN = 0.004, MAX = 4;
  var anim = null;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function apply() {
    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.z + ')';
    labels.style.setProperty('--lbl', 14 / view.z + 'px');
    document.documentElement.style.setProperty('--iz', 1 / view.z);
    zoomLabel.textContent = (view.z * 100 < 10 ? (view.z * 100).toFixed(1) : Math.round(view.z * 100)) + '%';
  }
  function zoomAt(px, py, nz) {
    nz = clamp(nz, MIN, MAX);
    view.x = px - (px - view.x) * (nz / view.z);
    view.y = py - (py - view.y) * (nz / view.z);
    view.z = nz;
    apply();
  }
  function rect(r, pad) {
    var W = main.clientWidth, H = main.clientHeight;
    pad = pad == null ? 40 : pad;
    var z = clamp(Math.min((W - pad * 2) / r.w, (H - pad * 2) / r.h), MIN, MAX);
    return { z: z, x: (W - r.w * z) / 2 - r.x * z, y: (H - r.h * z) / 2 - r.y * z };
  }
  function flyTo(target, ms) {
    if (anim) cancelAnimationFrame(anim);
    var from = { x: view.x, y: view.y, z: view.z };
    var t0 = performance.now();
    ms = ms == null ? 450 : ms;
    // интерполяция зума в логарифмической шкале, чтобы перелёт выглядел ровно
    function step(t) {
      var k = Math.min(1, (t - t0) / ms);
      var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      var z = Math.exp(Math.log(from.z) + (Math.log(target.z) - Math.log(from.z)) * e);
      view.z = z;
      view.x = from.x + (target.x - from.x) * e;
      view.y = from.y + (target.y - from.y) * e;
      apply();
      if (k < 1) anim = requestAnimationFrame(step); else anim = null;
    }
    if (ms <= 0) { view.x = target.x; view.y = target.y; view.z = target.z; apply(); } else anim = requestAnimationFrame(step);
  }
  function fit(r, pad) { flyTo(rect(r, pad)); }
  function frameById(id) { for (var i = 0; i < DATA.frames.length; i++) if (DATA.frames[i].id === id) return DATA.frames[i]; return null; }
  function goFrame(id, noHash) {
    var f = frameById(id);
    if (!f) return;
    fit(f, 40);
    if (!noHash) { try { history.replaceState(null, '', '#' + id); } catch (e) {} }
  }

  // --- pan / zoom
  var pointers = {};
  var moved = 0, lastPinch = 0;
  main.addEventListener('pointerdown', function (e) {
    moved = 0; // новый жест: сбрасываем до любых ранних выходов
    if (e.target.closest('#ctl')) return;
    // мышью по тексту выделяем (для копирования); двигать доску можно за пустое место или с Shift
    if (e.pointerType === 'mouse' && !e.shiftKey && e.target.closest && e.target.closest('.txt')) return;
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (anim) { cancelAnimationFrame(anim); anim = null; }
    main.classList.add('drag');
    lastPinch = 0;
  });
  window.addEventListener('pointermove', function (e) {
    var p = pointers[e.pointerId];
    if (!p) return;
    var ids = Object.keys(pointers);
    if (ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      if (e.pointerId == ids[0]) a = { x: e.clientX, y: e.clientY }; else b = { x: e.clientX, y: e.clientY };
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastPinch) {
        var r = main.getBoundingClientRect();
        zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, view.z * d / lastPinch);
      }
      lastPinch = d;
      moved = 99;
    } else {
      view.x += e.clientX - p.x; view.y += e.clientY - p.y;
      moved += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y);
      apply();
    }
    p.x = e.clientX; p.y = e.clientY;
  });
  function up(e) { delete pointers[e.pointerId]; lastPinch = 0; if (!Object.keys(pointers).length) main.classList.remove('drag'); }
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  // перетаскивание не должно активировать ссылку
  main.addEventListener('click', function (e) { if (moved > 5 && e.target.closest('a')) e.preventDefault(); }, true);
  main.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (anim) { cancelAnimationFrame(anim); anim = null; }
    var r = main.getBoundingClientRect();
    var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(e.clientX - r.left, e.clientY - r.top, view.z * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
  }, { passive: false });
  document.getElementById('zin').onclick = function () { zoomAt(main.clientWidth / 2, main.clientHeight / 2, view.z * 1.4); };
  document.getElementById('zout').onclick = function () { zoomAt(main.clientWidth / 2, main.clientHeight / 2, view.z / 1.4); };
  document.getElementById('zfit').onclick = function () { fit(DATA.bounds, 20); };
  window.addEventListener('keydown', function (e) {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === '+' || e.key === '=') document.getElementById('zin').click();
    if (e.key === '-') document.getElementById('zout').click();
    if (e.key === '0') document.getElementById('zfit').click();
  });
  document.getElementById('toggle').onclick = function () { document.body.classList.toggle('open'); };

  // --- sidebar
  var tabs = document.querySelectorAll('#tabs button');
  function showTab(name) {
    for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('on', tabs[i].dataset.tab === name);
    var panes = document.querySelectorAll('.pane');
    for (var j = 0; j < panes.length; j++) panes[j].classList.toggle('on', panes[j].id === 'pane-' + name);
  }
  for (var i = 0; i < tabs.length; i++) tabs[i].onclick = (function (t) { return function () { showTab(t.dataset.tab); }; })(tabs[i]);

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  var framesPane = document.getElementById('pane-frames');
  DATA.frames.forEach(function (f, i) {
    var b = el('button', 'item', (i + 1) + '. ' + f.title);
    b.dataset.id = f.id;
    b.onclick = function () { goFrame(f.id); document.body.classList.remove('open'); };
    framesPane.appendChild(b);
  });

  var linksPane = document.getElementById('pane-links');
  var total = 0;
  DATA.links.forEach(function (g) {
    if (!g.links.length) return;
    linksPane.appendChild(el('div', 'grp', g.title));
    g.links.forEach(function (l) {
      if (!/^(https?:|mailto:)/i.test(l.url)) return;
      total++;
      var row = el('div', 'lnk');
      var a = el('a', null, l.text || l.url);
      a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.title = l.url;
      var go = el('button', null, 'на доске');
      go.onclick = function () {
        var host = l.objectId && world.querySelector('[data-id="' + l.objectId + '"]');
        if (host) jumpTo(host); else goFrame(g.id);
        document.body.classList.remove('open');
      };
      row.appendChild(a); row.appendChild(go);
      linksPane.appendChild(row);
    });
  });
  if (!total) linksPane.appendChild(el('div', 'empty', 'Ссылок нет'));
  document.querySelector('#tabs [data-tab=links]').textContent = 'Ссылки (' + total + ')';

  // --- поиск
  var q = document.getElementById('q');
  var resPane = document.getElementById('pane-search');
  var marks = [];
  var curMark = -1;
  function clearMarks() {
    marks.forEach(function (m) { var p = m.parentNode; if (!p) return; p.replaceChild(document.createTextNode(m.textContent), m); p.normalize(); });
    marks = []; curMark = -1;
  }
  function textNodes(root) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), out = [], n;
    while ((n = w.nextNode())) out.push(n);
    return out;
  }
  var txtEls = null;
  function runSearch() {
    var term = q.value.trim();
    clearMarks();
    resPane.innerHTML = '';
    if (term.length < 2) { return; }
    showTab('search');
    if (!txtEls) txtEls = Array.prototype.slice.call(world.querySelectorAll('.txt'));
    var low = term.toLowerCase();
    var hits = [];
    txtEls.forEach(function (root) {
      if (root.textContent.toLowerCase().indexOf(low) < 0) return;
      var found = false;
      textNodes(root).forEach(function (tn) {
        var s = tn.nodeValue, ls = s.toLowerCase(), idx = ls.indexOf(low);
        if (idx < 0) return;
        var frag = document.createDocumentFragment(), last = 0;
        while (idx >= 0) {
          frag.appendChild(document.createTextNode(s.slice(last, idx)));
          var m = el('mark', 'hit', s.slice(idx, idx + term.length));
          frag.appendChild(m); marks.push(m);
          last = idx + term.length; idx = ls.indexOf(low, last);
        }
        frag.appendChild(document.createTextNode(s.slice(last)));
        tn.parentNode.replaceChild(frag, tn);
        found = true;
      });
      if (found) hits.push(root);
    });
    var shown = hits.slice(0, 200);
    if (!shown.length) resPane.appendChild(el('div', 'empty', 'Ничего не найдено'));
    shown.forEach(function (root) {
      var host = root.closest('.o') || root;
      var fr = frameById(host.dataset.frame);
      var txt = root.textContent.replace(/\s+/g, ' ');
      var i = txt.toLowerCase().indexOf(low);
      var snip = (i > 30 ? '…' : '') + txt.slice(Math.max(0, i - 30), i + term.length + 60);
      var b = el('button', 'item', snip);
      b.appendChild(el('small', null, fr ? fr.title : ''));
      b.onclick = function () { jumpTo(host); document.body.classList.remove('open'); };
      resPane.appendChild(b);
    });
    if (hits.length > shown.length) resPane.appendChild(el('div', 'empty', 'Показано ' + shown.length + ' из ' + hits.length));
    if (shown.length) jumpTo(shown[0].closest('.o') || shown[0], true);
  }
  function jumpTo(host, quiet) {
    var left = parseFloat(host.style.left) || 0, top = parseFloat(host.style.top) || 0;
    var w = host.offsetWidth || 400, h = host.offsetHeight || 100;
    var r = { x: left, y: top, w: Math.max(w, 600), h: Math.max(h, 300) };
    var tgt = rect(r, 60);
    tgt.z = Math.min(tgt.z, 1.2);
    // центрируем объект при ограниченном зуме
    tgt.x = main.clientWidth / 2 - (left + w / 2) * tgt.z;
    tgt.y = main.clientHeight / 2 - (top + h / 2) * tgt.z;
    flyTo(tgt);
    host.classList.remove('flash'); void host.offsetWidth; host.classList.add('flash');
  }
  var timer;
  q.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(runSearch, 200); });
  q.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && marks.length) {
      curMark = (curMark + 1) % marks.length;
      marks.forEach(function (m) { m.classList.remove('cur'); });
      marks[curMark].classList.add('cur');
      var host = marks[curMark].closest('.o');
      if (host) jumpTo(host, true);
    }
    if (e.key === 'Escape') { q.value = ''; runSearch(); showTab('frames'); }
  });

  // --- старт
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { holstFitShapes(world); });
  var m = /^#(.+)$/.exec(location.hash);
  var startFrame = m && frameById(m[1]);
  main.style.visibility = 'visible';
  var init = rect(startFrame || DATA.bounds, startFrame ? 40 : 20);
  view.x = init.x; view.y = init.y; view.z = init.z;
  apply();
  window.addEventListener('resize', function () { /* оставляем текущий вид */ });
  window.__holst = { view: view, flyTo: flyTo, goFrame: goFrame };
})();
