/* card.js —— 零依赖 SVG 出图：条款速读卡 1080×1440（小红书竖图）
 * 纯字符串拼 SVG，不引图形库、不调外部服务。
 * 版式：红顶条 / 制度速读 / 大标题 / 编号条目（正文 + 条款徽章）/ 页脚出处。
 */
"use strict";

var W = 1080, H = 1440;
var PAD = 78;
var TEXT_X = PAD + 86;
var FONT = "Noto Sans CJK SC, Source Han Sans SC, Microsoft YaHei, PingFang SC, sans-serif";
var SERIF = "Noto Serif CJK SC, Source Han Serif SC, Songti SC, SimSun, serif";

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function clen(s) { return Array.from(String(s == null ? "" : s)).length; }

function wrap(text, per) {
  var a = Array.from(String(text == null ? "" : text));
  var out = [];
  var line = "";
  for (var i = 0; i < a.length; i++) {
    line += a[i];
    if (clen(line) >= per) { out.push(line); line = ""; }
  }
  if (line) out.push(line);
  return out;
}

function buildCard(model, note, opts) {
  opts = opts || {};
  var C = { bg: "#FBF7F2", ink: "#241F1B", muted: "#8A7E71", accent: "#C8452D", line: "#E3D9C9", badge: "#241F1B" };
  var SIZE = 38, LH = 56, BADGE_H = 44;
  var flat = [];
  (note.sections || []).forEach(function (s) {
    (s.items || []).forEach(function (f) { flat.push(f); });
  });
  var wanted = opts.maxItems || 5;

  var svg = [];
  svg.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">');
  svg.push('<rect width="' + W + '" height="' + H + '" fill="' + C.bg + '"/>');
  svg.push('<rect x="0" y="0" width="' + W + '" height="12" fill="' + C.accent + '"/>');

  /* 页眉 */
  var y = 118;
  svg.push('<text x="' + PAD + '" y="' + y + '" font-family="' + FONT + '" font-size="28" fill="' + C.accent + '" letter-spacing="8">制度速读</text>');
  y += 92;
  var tLines = wrap(note.title, 15);
  for (var a = 0; a < tLines.length; a++) {
    svg.push('<text x="' + PAD + '" y="' + y + '" font-family="' + SERIF + '" font-size="66" font-weight="700" fill="' + C.ink + '">' + esc(tLines[a]) + '</text>');
    y += 84;
  }
  y += 6;

  /* 先按可容纳高度决定放几条：多一条就多一行，宁可少放也不压到页脚 */
  var probeTop = y + 34 + 46;
  var picked = flat.slice(0, wanted);
  function heightOf(list) {
    var s = 0;
    for (var q = 0; q < list.length; q++) s += wrap(list[q].human, 20).length * LH + 14 + BADGE_H;
    return s;
  }
  while (picked.length > 3 && heightOf(picked) + 26 * (picked.length - 1) > (H - 190) - probeTop) {
    picked = picked.slice(0, picked.length - 1);
  }

  svg.push('<text x="' + PAD + '" y="' + y + '" font-family="' + FONT + '" font-size="26" fill="' + C.muted + '">《' + esc(model.title) + '》 · 挑出 ' + picked.length + ' 条会影响到你的</text>');
  y += 34;
  svg.push('<line x1="' + PAD + '" y1="' + y + '" x2="' + (W - PAD) + '" y2="' + y + '" stroke="' + C.line + '" stroke-width="2"/>');

  /* 条目区：先算总高，再在剩余空间里做均分留白 */
  var listTop = y + 46;
  var listBottom = H - 190;
  var rows = [];
  for (var k = 0; k < picked.length; k++) {
    var f = picked[k];
    var lines = wrap(f.human, 20);
    rows.push({ f: f, lines: lines, h: lines.length * LH + 14 + BADGE_H });
  }
  var bodyH = rows.reduce(function (s, r) { return s + r.h; }, 0);
  var avail = listBottom - listTop;
  var gaps = rows.length > 1 ? rows.length - 1 : 0;
  var gap = gaps > 0 ? Math.min(64, Math.max(26, (avail - bodyH) / gaps)) : 0;
  var startY = listTop + (avail - bodyH - gap * gaps) / 2;
  if (startY < listTop) startY = listTop;

  var cur = startY;
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r];
    var idx = (r + 1 < 10 ? "0" : "") + (r + 1);
    svg.push('<text x="' + PAD + '" y="' + (cur + SIZE) + '" font-family="' + FONT + '" font-size="30" font-weight="700" fill="' + C.accent + '">' + idx + '</text>');
    for (var l = 0; l < row.lines.length; l++) {
      svg.push('<text x="' + TEXT_X + '" y="' + (cur + SIZE + l * LH) + '" font-family="' + FONT + '" font-size="' + SIZE + '" fill="' + C.ink + '">' + esc(row.lines[l]) + '</text>');
    }
    var by = cur + row.lines.length * LH + 14;
    var bw = Math.max(130, clen(row.f.clause) * 22 + 44);
    svg.push('<rect x="' + TEXT_X + '" y="' + by + '" rx="9" ry="9" width="' + bw + '" height="' + BADGE_H + '" fill="' + C.badge + '"/>');
    svg.push('<text x="' + (TEXT_X + bw / 2) + '" y="' + (by + 30) + '" text-anchor="middle" font-family="' + FONT + '" font-size="24" fill="' + C.bg + '">' + esc(row.f.clause) + '</text>');
    cur += row.h;
    if (r < rows.length - 1) {
      var sy = cur + gap / 2;
      svg.push('<line x1="' + PAD + '" y1="' + sy + '" x2="' + (W - PAD) + '" y2="' + sy + '" stroke="' + C.line + '" stroke-width="1.5" stroke-dasharray="2 10" stroke-linecap="round"/>');
    }
    cur += gap;
  }

  var fy = H - 108;
  svg.push('<line x1="' + PAD + '" y1="' + (fy - 52) + '" x2="' + (W - PAD) + '" y2="' + (fy - 52) + '" stroke="' + C.line + '" stroke-width="2"/>');
  svg.push('<text x="' + PAD + '" y="' + fy + '" font-family="' + FONT + '" font-size="25" fill="' + C.muted + '">数字全部来自原文，每一条都标了条款号，可回查</text>');
  svg.push('<text x="' + PAD + '" y="' + (fy + 40) + '" font-family="' + FONT + '" font-size="23" fill="' + C.muted + '">campus-rule-to-note · 只转写，不解释</text>');
  svg.push('</svg>');

  return { svg: svg.join("\n"), overflow: (cur - gap) > listBottom, used: picked.length };
}

module.exports = { buildCard: buildCard, wrap: wrap, esc: esc, W: W, H: H };
