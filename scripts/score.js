/* score.js —— 自检打分器：低于 85 分不许交付（exit code 2）
 * 这是本 skill 的"硬性规则代码化"，不是装饰。
 */
"use strict";

var R = require("./rules.js");

function clen(s) { return Array.from(String(s == null ? "" : s)).length; }
function nums(s) { var m = String(s || "").match(/[0-9]+(?:\.[0-9]+)?/g); return m ? m : []; }
function squash(s) { return String(s == null ? "" : s).replace(/\s+/g, ""); }

var AD_WORDS = ["最好", "最强", "绝对", "100%", "顶级", "唯一", "史上"];

function scoreNote(note, model) {
  var items = [];
  var body = note.body || "";
  var title = note.title || "";
  var src = squash((model.rawText || "") + " " + (model.facts || []).map(function (f) { return f.quote + " " + f.value; }).join(" "));
  var computed = (note.computed || []).map(function (c) { return String(c.value); });

  /* 1. 标题 15 */
  var s1 = 0, d1 = [];
  if (clen(title) > 0 && clen(title) <= 20) { s1 += 5; d1.push("≤20 字 ✓"); } else { d1.push("标题 " + clen(title) + " 字，超出 20 字上限"); }
  if (/[0-9]/.test(title)) { s1 += 5; d1.push("含数字 ✓"); } else { d1.push("标题没有数字，缺具体性"); }
  if (note.hook) { s1 += 5; d1.push("含钩子「" + note.hook + "」✓"); } else { d1.push("标题没有钩子词"); }
  items.push({ name: "标题", score: s1, max: 15, detail: d1.join("；") });

  /* 2. 正文长度 15 */
  var n = clen(body.replace(/\s/g, ""));
  var s2 = 0, d2 = "";
  if (n >= 400 && n <= 800) { s2 = 15; d2 = n + " 字，在 400–800 区间 ✓"; }
  else if (n >= 300 && n < 400) { s2 = 8; d2 = n + " 字，略短（目标 400–800）"; }
  else if (n > 800 && n <= 1000) { s2 = 8; d2 = n + " 字，略长（目标 400–800）"; }
  else { s2 = 0; d2 = n + " 字，超出可接受范围"; }
  items.push({ name: "正文长度", score: s2, max: 15, detail: d2 });

  /* 3. 标签 10 */
  var nt = (note.tags || []).length;
  var s3 = nt >= 5 && nt <= 8 ? 10 : (nt >= 3 ? 5 : 0);
  items.push({ name: "标签数量", score: s3, max: 10, detail: nt + " 个（目标 5–8）" });

  /* 4. 互动引导 10 */
  var tail = body.slice(Math.max(0, body.length - 260));
  var hit = R.INTERACT.filter(function (w) { return tail.indexOf(w) >= 0; });
  var s4 = hit.length ? 10 : 0;
  items.push({ name: "互动引导", score: s4, max: 10, detail: hit.length ? "结尾命中：" + hit.join("/") : "结尾没有可回应的钩子" });

  /* 5. 条款引用 20 */
  var lines = body.split("\n").filter(function (x) { return x.indexOf("- ") === 0; });
  var cited = lines.filter(function (x) { return /（(第|附件).*）$/.test(x.trim()); });
  var s5 = lines.length ? Math.round(20 * cited.length / lines.length) : 0;
  items.push({ name: "条款引用", score: s5, max: 20, detail: cited.length + "/" + lines.length + " 条要点带条款号" });

  /* 6. 数字溯源 20 */
  var all = nums(body);
  var bad = [];
  for (var i = 0; i < all.length; i++) {
    var v = all[i];
    if (computed.indexOf(v) >= 0) continue;
    if (src.indexOf(v) >= 0) continue;
    bad.push(v);
  }
  var s6 = Math.max(0, 20 - bad.length * 5);
  items.push({ name: "数字溯源", score: s6, max: 20, detail: bad.length ? "未溯源数字：" + Array.from(new Set(bad)).join(", ") : "全部数字可回溯原文或已声明 ✓" });

  /* 7. 无套话 5 */
  var banned = R.BANNED.filter(function (w) { return body.indexOf(w) >= 0 || title.indexOf(w) >= 0; });
  var s7 = Math.max(0, 5 - banned.length * 2);
  items.push({ name: "无 AI 味", score: s7, max: 5, detail: banned.length ? "命中套话：" + banned.join("/") : "未命中黑名单 ✓" });

  /* 8. 无违禁词 5 */
  var ad = AD_WORDS.filter(function (w) { return body.indexOf(w) >= 0 || title.indexOf(w) >= 0; });
  var s8 = ad.length ? 0 : 5;
  items.push({ name: "无违禁词", score: s8, max: 5, detail: ad.length ? "命中绝对化用语：" + ad.join("/") : "未命中 ✓" });

  var total = items.reduce(function (a, x) { return a + x.score; }, 0);
  return { total: total, pass: total >= 85, items: items };
}

function renderReport(r) {
  var out = [];
  out.push("自检得分：" + r.total + "/100 " + (r.pass ? "通过（≥85）" : "不通过（<85，拒绝交付）"));
  r.items.forEach(function (x) {
    var pad = "        ".slice(0, Math.max(0, 8 - String(x.score).length));
    out.push("  " + pad + x.score + "/" + x.max + "  " + x.name + "  —  " + x.detail);
  });
  return out.join("\n");
}

module.exports = { scoreNote: scoreNote, renderReport: renderReport, AD_WORDS: AD_WORDS };

if (require.main === module) {
  var fs = require("fs");
  var tr = require("./translate.js");
  var nt = require("./note.js");
  var f = process.argv[2];
  var txt = fs.readFileSync(f, "utf8");
  var m = tr.analyze(txt);
  m.rawText = txt;
  var n = nt.makeNote(m, {});
  var r = scoreNote(n, m);
  console.log(renderReport(r));
  process.exit(r.pass ? 0 : 2);
}
