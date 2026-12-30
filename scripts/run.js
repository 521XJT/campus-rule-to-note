/* run.js —— 一条命令跑完：条款 → 笔记 → 配图 → 自检 → 交付 / 拒绝
 *
 * 用法：
 *   node scripts/run.js samples/学生请假制度.txt
 *   node scripts/run.js samples/学生请假制度.txt --persona=rant --out=out/请假
 *
 * 退出码：0 通过 / 2 自检不达标（不交付）/ 3 抽不出可引用事实 / 4 文件读不到
 */
"use strict";

var fs = require("fs");
var path = require("path");
var tr = require("./translate.js");
var nt = require("./note.js");
var cd = require("./card.js");
var sc = require("./score.js");

function arg(name, def) {
  for (var i = 0; i < process.argv.length; i++) {
    var a = process.argv[i];
    if (a.indexOf("--" + name + "=") === 0) return a.slice(name.length + 3);
  }
  return def;
}

function ensureDir(d) { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); }

function table(rows, head) {
  var out = [];
  out.push("| " + head.join(" | ") + " |");
  out.push("|" + head.map(function () { return "---"; }).join("|") + "|");
  rows.forEach(function (r) { out.push("| " + r.join(" | ") + " |"); });
  return out.join("\n");
}

function main() {
  var file = process.argv[2];
  if (!file || file.charAt(0) === "-") { console.error("用法：node scripts/run.js <制度文件.txt> [--persona=student|teacher|rant] [--out=目录]"); process.exit(4); }
  if (!fs.existsSync(file)) { console.error("读不到文件：" + file); process.exit(4); }

  var text = fs.readFileSync(file, "utf8");
  var model = tr.analyze(text);
  model.rawText = text;

  var note = nt.makeNote(model, { persona: arg("persona", "student") });
  if (!note.ok) { console.error(note.reason); console.error("已抽到 " + model.facts.length + " 张事实，但都无法回溯条款号。"); process.exit(3); }

  var card = cd.buildCard(model, note, {});
  var report = sc.scoreNote(note, model);

  var outDir = path.resolve(arg("out", path.join("out", path.basename(file).replace(/\.txt$/i, ""))));
  ensureDir(outDir);

  var md = [];
  md.push("# " + note.title);
  md.push("");
  md.push("> 人设：" + note.personaLabel + "　｜　来源：《" + note.sourceTitle + "》　｜　自检：" + report.total + "/100");
  md.push("");
  md.push(note.body);
  md.push("");
  md.push("标签：" + note.tags.map(function (t) { return "#" + t; }).join(" "));
  fs.writeFileSync(path.join(outDir, "note.md"), md.join("\n"), "utf8");

  fs.writeFileSync(path.join(outDir, "card.svg"), card.svg, "utf8");

  var used = {};
  note.sections.forEach(function (s) { s.items.forEach(function (f) { used[f.clause + "|" + f.human] = 1; }); });
  var rows = model.facts.map(function (f) {
    var k = f.clause + "|" + f.human;
    return [used[k] ? "采用" : "略过", f.clause || "（无）", f.kind, f.human, f.quote];
  });
  var audit = [];
  audit.push("# 条款对照表 —《" + note.sourceTitle + "》");
  audit.push("");
  audit.push("生成时间：" + new Date().toISOString());
  audit.push("");
  audit.push("说明：本表是笔记的出处凭证。笔记里每一条要点都能在这张表里找到对应原文，反过来也成立——表里有但笔记没写的，是主动省略的程序性条款。");
  audit.push("");
  audit.push(table(rows, ["状态", "条款", "类型", "笔记里怎么写", "原文片段"]));
  audit.push("");
  audit.push("## 已知边界");
  audit.push("");
  if (!model.warnings.length) audit.push("- 无。");
  model.warnings.forEach(function (w) { audit.push("- " + w); });
  audit.push("");
  audit.push("## 自检明细");
  audit.push("");
  audit.push("```");
  audit.push(sc.renderReport(report));
  audit.push("```");
  fs.writeFileSync(path.join(outDir, "audit.md"), audit.join("\n"), "utf8");

  fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify({
    source: path.basename(file),
    sourceTitle: note.sourceTitle,
    generatedAt: new Date().toISOString(),
    type: model.type,
    persona: note.personaLabel,
    title: note.title,
    charCount: note.charCount,
    tags: note.tags,
    score: report,
    computed: note.computed,
    warnings: model.warnings,
    facts: model.facts.length,
    cited: model.ranked.length
  }, null, 2), "utf8");

  console.log(sc.renderReport(report));
  console.log("");
  console.log("标题：" + note.title);
  console.log("输出：" + outDir);
  console.log("  note.md   " + note.charCount + " 字正文");
  console.log("  card.svg  1080×1440" + (card.overflow ? "（内容溢出，请减少条数）" : ""));
  console.log("  audit.md  " + model.facts.length + " 条事实对照");
  console.log("  report.json");
  if (model.warnings.length) model.warnings.forEach(function (w) { console.log("  ! " + w); });
  process.exit(report.pass ? 0 : 2);
}

main();
