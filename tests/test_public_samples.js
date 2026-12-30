/* tests/test_public_samples.js —— 公开样本脱敏与产物一致性回归。零依赖。
 * 注意：本测试只检查仓库内合成小样、生成文本与卡片元数据，不能代替对真实制度的人工核对，
 * 也不对 PNG 像素做 OCR；PNG 无隐私由对应合成 SVG 重新渲染保证。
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

// 分段拼接，避免测试源码自身包含需要禁止的旧名称。
var FORBIDDEN = [
  "桂" + "航",
  "桂林" + "航天" + "工业学院",
  "桂" + "航学〔",
  "桂" + "航团〔",
  "Work" + "Swarm",
  "四份" + "真实制度",
  "训练" + "语料",
  "不在任何" + "训练集",
  "26" + ".7%",
  "0" + ".867",
  "D:/" + "BaiduNetdiskDownload",
  "C:/Us" + "ers/"
];

function scan(label, text) {
  var hits = FORBIDDEN.filter(function (x) { return text.indexOf(x) >= 0; });
  ok(label + " 不含旧校名/本机路径/未验证指标", hits.length === 0, hits.join(", "));
}

function pipeline(text) {
  var m = tr.analyze(text);
  m.rawText = text;
  var n = nt.makeNote(m, { persona: "student" });
  return { model: m, note: n, score: n.ok ? sc.scoreNote(n, m) : null, card: n.ok ? cd.buildCard(m, n, {}) : null };
}

function readPngInfo(file) {
  var b = fs.readFileSync(file);
  var sig = [137, 80, 78, 71, 13, 10, 26, 10];
  var sigOk = b.length > 24 && sig.every(function (x, i) { return b[i] === x; });
  return { sigOk: sigOk, width: sigOk ? b.readUInt32BE(16) : 0, height: sigOk ? b.readUInt32BE(20) : 0, bytes: b.length };
}

function walk(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (d) {
    if (d.name === ".git" || d.name === "node_modules" || d.name === "out") return;
    var full = path.join(dir, d.name);
    if (d.isDirectory()) walk(full, out);
    else if (/\.(md|txt|js|json|svg)$/i.test(d.name)) out.push(full);
  });
  return out;
}

var CASES = [
  { file: "学生请假制度.txt", type: "approval", owner: "云帆示范大学", marker: "第四条（四）" },
  { file: "第二课堂学分认定.txt", type: "accrual", owner: "云帆示范大学", marker: "9 个类别" },
  { file: "义务服务与劳动实践.txt", type: "assess", owner: "云帆示范大学", marker: "20 小时" },
  { file: "企业差旅报销办法.txt", type: "approval", owner: "星河样例科技有限公司", marker: "出差" }
];

console.log("=".repeat(60));
console.log("公开合成样本与演示产物回归");
console.log("=".repeat(60));

// 1. 仓库文本与文件名脱敏基线
var files = walk(ROOT, []);
var joined = files.map(function (f) { return f + "\n" + fs.readFileSync(f, "utf8"); }).join("\n");
ok("扫描文本文件数 ≥ 20（实际 " + files.length + "）", files.length >= 20);
scan("全仓文本", joined);
ok("不包含运行时 out/ 目录", !fs.existsSync(path.join(ROOT, "out")));
ok("不包含 node_modules/ 目录", !fs.existsSync(path.join(ROOT, "node_modules")));
ok("不包含未实现的私有密钥字面量", joined.indexOf("BEGIN " + "PRIVATE KEY") < 0);

// 2. 四份合成制度及其真实流水线
CASES.forEach(function (c) {
  console.log("\n-- " + c.file + " --");
  var text = fs.readFileSync(path.join(ROOT, "samples", c.file), "utf8");
  ok("明确标注虚构合成", /虚构合成/.test(text));
  ok("包含指定虚构主体", text.indexOf(c.owner) >= 0);
  scan(c.file, text);
  var r = pipeline(text);
  ok("生成成功并自检 ≥85（实际 " + (r.score && r.score.total) + "）", r.note.ok && r.score.pass);
  ok("识别为预期类型 " + c.type, r.note.typeKey === c.type);
  ok("正文达到可交付字数", r.note.charCount >= 400 && r.note.charCount <= 800);
  var all = [r.note.title, r.note.body, r.note.tags.join(" "), r.card.svg].join("\n");
  ok("笔记与 SVG 带预期事实：" + c.marker, all.indexOf(c.marker) >= 0);
  ok("SVG 画布为 1080×1440", r.card.svg.indexOf("width=\"1080\"") >= 0 && r.card.svg.indexOf("height=\"1440\"") >= 0);
  scan("生成笔记与 SVG（" + c.file + "）", all);
  if (c.type === "accrual") ok("规则式歧义警告可见", r.model.warnings.join(" ").indexOf("歧义") >= 0);
  if (c.file === "企业差旅报销办法.txt") ok("换领域后保留职场标签且无大学生标签", r.note.tags.indexOf("职场") >= 0 && r.note.tags.indexOf("大学生") < 0);
});

// 3. demo 产物和说明
console.log("\n-- demo 产物 --");
var demoDir = path.join(ROOT, "demo");
var demoText = fs.readFileSync(path.join(demoDir, "示例输出.md"), "utf8");
ok("示例文档声明四份均为虚构合成", demoText.indexOf("以下四份文本全部是全新编写的虚构小样") >= 0);
ok("示例文档记录实际脚本运行方式", demoText.indexOf("node scripts/run.js samples/") >= 0);
scan("demo/示例输出.md", demoText);
CASES.forEach(function (c) {
  var base = c.file.replace(/\.txt$/, "");
  var png = base + "-card.png";
  ok("示例文档包含 " + c.owner + " 的生成结果", demoText.indexOf("samples/" + c.file) >= 0 && demoText.indexOf("![" ) >= 0);
  var full = path.join(demoDir, png);
  ok("示例卡存在：" + png, fs.existsSync(full));
  if (fs.existsSync(full)) {
    var info = readPngInfo(full);
    ok("PNG 签名、尺寸 1080×1440、非空（" + info.bytes + " bytes）", info.sigOk && info.width === 1080 && info.height === 1440 && info.bytes > 20000);
  }
});
var pngs = fs.readdirSync(demoDir).filter(function (x) { return /\.png$/i.test(x); }).sort();
var expectedPngs = CASES.map(function (c) { return c.file.replace(/\.txt$/, "-card.png"); }).sort();
ok("demo 只含四张对应新卡，无遗留旧图", JSON.stringify(pngs) === JSON.stringify(expectedPngs), pngs.join(", "));

console.log("\n" + "=".repeat(60));
console.log("结果：" + pass + " passed, " + fail + " failed");
console.log("=".repeat(60));
process.exit(fail === 0 ? 0 : 1);
