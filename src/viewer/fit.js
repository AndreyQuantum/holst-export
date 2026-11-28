/* Уменьшает шрифт в фигурах, текст которых не помещается в рамку (до 60%); общий код для viewer и PDF. */
function holstFitShapes(root) {
  var shapes = (root || document).querySelectorAll('.shape');
  var bad = [];
  for (var i = 0; i < shapes.length; i++) {
    var s = shapes[i], t = s.querySelector('.txt');
    if (!t || !t.firstChild) continue;
    var pad = parseFloat(s.style.padding) || 0;
    var avail = s.clientHeight - 2 * pad;
    if (avail > 0 && t.offsetHeight > avail + 1) bad.push({ s: s, t: t, avail: avail, fs: parseFloat(s.style.fontSize) || parseFloat(getComputedStyle(s).fontSize) });
  }
  bad.forEach(function (b) {
    var f = 1;
    while (f > 0.6 && b.t.offsetHeight > b.avail + 1) { f -= 0.05; b.s.style.fontSize = (b.fs * f).toFixed(2) + 'px'; }
    if (b.t.offsetHeight > b.avail + 1) b.s.style.overflow = 'visible';
  });
  return bad.length;
}
