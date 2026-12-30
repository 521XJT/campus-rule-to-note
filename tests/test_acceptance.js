/* tests/test_acceptance.js —— 场景 × 断言验收。零依赖，直接 node tests/test_acceptance.js
 * 跑的是"用户会怎么用"，不是内部函数：每个用例都从一份制度文本走到可交付的笔记。
 */
"use strict";

var fs = require("fs");
var path = require("path");
var tr = require("../scripts/translate.js");
var nt = require("../scripts/note.js");
var cd = require("../scripts/card.js");
var sc = require("../scripts/score.js");

var ROOT = path.join(__dirname, "..");
var pass = 0, fail = 0;

function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS  " + name); }
  else { fail++; console.log("  FAIL  " + name + (extra ? "  → " + extra : "")); }
}
function read(name) { return fs.readFileSync(path.join(ROOT, "samples", name), "utf8"); }

function pipeline(text, opts) {
  var m = tr.analyze(text);
  m.rawText = text;
  var n = nt.makeNote(m, opts || {});
  return { model: m, note: n, card: n.ok ? cd.buildCard(m, n, {}) : null, score: n.ok ? sc.scoreNote(n, m) : null };
}

console.log("=".repeat(60));
console.log("场景 1｜正常制度文本：能出完整笔记并通过自检");
console.log("=".repeat(60));
var LEAVE = read("学生请假制度.txt");
var r1 = pipeline(LEAVE);
ok("生成成功", r1.note.ok);
ok("自检 ≥85 分（实际 " + (r1.score && r1.score.total) + "）", r1.score && r1.score.pass);
ok("标题不超过 20 字（实际 " + Array.from(r1.note.title).length + "）", Array.from(r1.note.title).length <= 20);
ok("标题含数字", /[0-9]/.test(r1.note.title), r1.note.title);
ok("正文 400–800 字（实际 " + r1.note.charCount + "）", r1.note.charCount >= 400 && r1.note.charCount <= 800);
ok("标签 5–8 个", r1.note.tags.length >= 5 && r1.note.tags.length <= 8);
var bullets = r1.note.body.split("\n").filter(function (x) { return x.indexOf("- ") === 0; });
ok("每一条要点都带条款号（" + bullets.length + " 条）", bullets.length > 0 && bullets.every(function (x) { return /（(第|附件).*）$/.test(x.trim()); }));
ok("条款引用满分", r1.score.items.filter(function (x) { return x.name === "条款引用"; })[0].score === 20);
ok("数字溯源满分", r1.score.items.filter(function (x) { return x.name === "数字溯源"; })[0].score === 20);
ok("审批 4 级全部抽出", r1.note.body.indexOf("第四条（四）") >= 0);

console.log("");
console.log("=".repeat(60));
console.log("场景 2｜空文件：拒绝并且说清原因，不硬凑");
console.log("=".repeat(60));
var r2 = pipeline("");
ok("拒绝生成", r2.note.ok === false);
ok("给了可读的原因", typeof r2.note.reason === "string" && r2.note.reason.length > 10, r2.note.reason);
ok("没有输出半成品正文", !r2.note.body);

console.log("");
console.log("=".repeat(60));
console.log("场景 3｜无条款文本（聊天口吻）：识别不出来就明说");
console.log("=".repeat(60));
var CHAT = "今天天气不错啊，中午一起去吃饭吧。听说食堂新开了一个窗口，味道还可以，就是排队有点久。";
var r3 = pipeline(CHAT);
ok("拒绝生成", r3.note.ok === false);
ok("原因是缺少可引用条款", /可引用/.test(r3.note.reason || ""), r3.note.reason);

console.log("");
console.log("=".repeat(60));
console.log("场景 4｜换成学分认定制度：同一套流程，不同规则类型也能跑");
console.log("=".repeat(60));
var r4 = pipeline(read("第二课堂学分认定.txt"));
ok("识别为累计折算型", r4.model.type.key === "accrual", r4.model.type.key);
ok("自检通过", r4.score && r4.score.pass, r4.score && r4.score.total);
ok("9 个类别出现在正文", r4.note.body.indexOf("9 个类别") >= 0);
ok("未溯源数字为 0", r4.score.items.filter(function (x) { return x.name === "数字溯源"; })[0].score === 20);
ok("如实标注了歧义警告", (r4.model.warnings || []).some(function (w) { return w.indexOf("歧义") >= 0; }));

console.log("");
console.log("=".repeat(60));
console.log("场景 5｜正文混进 AI 套话：自检必须扣分并点名");
console.log("=".repeat(60));
var dirty = JSON.parse(JSON.stringify(r1.note));
dirty.body = "总而言之，在这个信息爆炸的时代，" + dirty.body + "希望对大家有帮助。";
var s5 = sc.scoreNote(dirty, r1.model);
var item5 = s5.items.filter(function (x) { return x.name === "无 AI 味"; })[0];
ok("「无 AI 味」被扣分（" + item5.score + "/5）", item5.score < 5);
ok("点名了具体套话", /总而言之|信息爆炸|希望对大家有帮助/.test(item5.detail), item5.detail);

console.log("");
console.log("=".repeat(60));
console.log("场景 6｜正文编了一个原文没有的数字：必须被抓出来");
console.log("=".repeat(60));
var fake = JSON.parse(JSON.stringify(r1.note));
fake.body = fake.body + "另外听说超过 999 天就直接退学。";
var s6 = sc.scoreNote(fake, r1.model);
var item6 = s6.items.filter(function (x) { return x.name === "数字溯源"; })[0];
ok("「数字溯源」被扣分（" + item6.score + "/20）", item6.score < 20);
ok("点名了 999", item6.detail.indexOf("999") >= 0, item6.detail);

console.log("");
console.log("=".repeat(60));
console.log("场景 7｜换人设：语气变，事实一个字都不变");
console.log("=".repeat(60));
var rs = nt.makeNote(tr.analyze(LEAVE), { persona: "student" });
var rr = nt.makeNote(tr.analyze(LEAVE), { persona: "rant" });
function clausesOf(n) { var s = []; n.sections.forEach(function (x) { x.items.forEach(function (f) { s.push(f.clause + "|" + f.human); }); }); return s.sort().join(";;"); }
ok("两版正文不同", rs.body !== rr.body);
ok("两版的条款与事实完全一致", clausesOf(rs) === clausesOf(rr));
ok("两版都过自检", sc.scoreNote(rs, r1.model).pass && sc.scoreNote(rr, r1.model).pass);

console.log("");
console.log("=".repeat(60));
console.log("场景 8｜配图：是能直接打开的合法 SVG，且内容与笔记一致");
console.log("=".repeat(60));
var svg = r1.card.svg;
ok("以 <svg 开头、</svg> 结尾", /^<svg[^>]*>/.test(svg) && /<\/svg>$/.test(svg.trim()));
ok("画布 1080×1440", /width="1080"[^>]*height="1440"/.test(svg));
ok("含标题文字", svg.indexOf(cd.esc(r1.note.title)) >= 0);
ok("每张图最多 5 条", (svg.match(/<rect[^>]*height="44"/g) || []).length <= 5);
ok("特殊字符已转义（无裸 &）", !/&(?!amp;|lt;|gt;|quot;|#39;)/.test(svg));
ok("未溢出画布", r1.card.overflow === false);

console.log("");
console.log("=".repeat(60));
console.log("场景 9｜条款对照表：笔记里用的每一条都能在原文里找到");
console.log("=".repeat(60));
var flatText = LEAVE.replace(/\s+/g, "");
var allCited = true;
r1.note.sections.forEach(function (s) {
  s.items.forEach(function (f) {
    var key = (f.quote || "").replace(/\s+/g, "").slice(0, 10);
    if (!key || flatText.indexOf(key) < 0) allCited = false;
  });
});
ok("每条要点都有原文出处", allCited);
ok("未溯源事实数为 0", r1.model.facts.every(function (f) { return f.clause.length > 0; }));

console.log("");
console.log("=".repeat(60));
console.log("场景 10｜换成企业制度：不许串味（不能把出差写成请假，不能给职场文贴 #大学生）");
console.log("=".repeat(60));
var TRIP = [
  "员工出差与差旅费报销管理办法",
  "第三条 出差审批权限：",
  "出差 1 天以内由直属主管审批。",
  "出差 2 至 3 天由部门负责人审批。",
  "出差 4 至 7 天由分管副总经理审批。",
  "出差 7 天以上由总经理审批。",
  "第四条 出差结束后，须提交出差申请单、差旅费报销单和全部票据原件。",
  "第五条 员工应在出差结束后 10 个工作日内提交报销申请；财务部应在 5 个工作日内完成审核。",
  "第六条 未经审批擅自出差的，相关费用不予报销。"
].join("\n");
var r10 = pipeline(TRIP);
ok("识别为非校园场景", r10.model.domain === "work", r10.model.domain);
ok("标题不含「请假」", r10.note.title.indexOf("请假") < 0, r10.note.title);
ok("标题用了原文的主语「出差」", r10.note.title.indexOf("出差") >= 0, r10.note.title);
ok("正文里一个「请假」都没有", r10.note.body.indexOf("请假") < 0);
ok("标签不含 #大学生", r10.note.tags.indexOf("大学生") < 0, r10.note.tags.join(" "));
ok("标签含职场向", r10.note.tags.indexOf("职场") >= 0, r10.note.tags.join(" "));
ok("自检仍然通过", r10.score && r10.score.pass, r10.score && r10.score.total);
ok("校园制度的标题没被改坏", r1.note.title.indexOf("请假") === 0, r1.note.title);

console.log("");
console.log("=".repeat(60));
console.log("结果：" + pass + " passed, " + fail + " failed");
console.log("=".repeat(60));
process.exit(fail === 0 ? 0 : 1);
