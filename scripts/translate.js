/* translate.js —— 把「条款 + 抽取结果」变成可引用的「事实卡」
 * 设计原则（写进 SKILL.md，也是本 skill 的诚实边界）：
 *   1. 只转写原文里写着的，不补常识、不猜。
 *   2. 每张事实卡都必须能指回具体条款号；指不回去的，不进笔记。
 *   3. 数字来自原文 value/snippet，不由模板生成。
 */
"use strict";

var fs = require("fs");
var core = require("./extract_rules.js");

var OK_CLAUSE = /^(第\s*[〇一二三四五六七八九十百零\d]+\s*条|附件\s*\d*)/;

function clean(s) {
  return String(s == null ? "" : s)
    .replace(/^\uFEFF/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/* 「（一）」这类子项，回溯到最近的「第 X 条」，输出「第四条（一）」 */
function clauseLabel(clauses, idx) {
  if (idx < 0) return "";
  var no = clean(clauses[idx].no).replace(/\s+/g, "");
  if (OK_CLAUSE.test(no)) return no;
  for (var i = idx - 1; i >= 0; i--) {
    var p = clean(clauses[i].no).replace(/\s+/g, "");
    if (OK_CLAUSE.test(p)) return p + no;
  }
  return "";
}

function locate(clauses, row) {
  var key = clean(row.snippet || row.value).replace(/\s+/g, "").slice(0, 12);
  if (!key) return -1;
  for (var i = 0; i < clauses.length; i++) {
    if (clean(clauses[i].text).replace(/\s+/g, "").indexOf(key) >= 0) return i;
  }
  return -1;
}

/* 抽取按固定字数截断，这里把半截括号和悬空的连词收干净 */
function tidy(s) {
  var v = String(s == null ? "" : s).trim();
  var PAIRS = [["（", "）"], ["《", "》"]];
  for (var pass = 0; pass < 3; pass++) {
    var before = v;
    v = v.replace(/[，、；：,;:\s]+$/, "").replace(/[并和及或]$/, "");
    for (var i = 0; i < PAIRS.length; i++) {
      var o = v.split(PAIRS[i][0]).length - 1;
      var c = v.split(PAIRS[i][1]).length - 1;
      if (o > c) v = v.slice(0, v.lastIndexOf(PAIRS[i][0])).replace(/[，、；：,;:\s]+$/, "") + "…";
    }
    if (v === before) break;
  }
  return v;
}

/* 人话模板：只换壳，不动数字和单位 */
function humanize(row) { return row.kind === "role" ? "" : tidy(humanizeRaw(row)); }

function humanizeRaw(row) {
  var k = row.kind, v = clean(row.value), n = clean(row.name);
  var p = row.parsed || {};
  if (k === "threshold") return "门槛 " + v;
  if (k === "rate") {
    if (p.amount == null) return n + "｜" + v;
    if (p.per && p.per !== 1) return n + "｜" + p.amount + " 分 / " + p.per + " " + (p.unit || "");
    return n + "｜" + p.amount + " 分 / " + (p.unit || "");
  }
  if (k === "tier") return n + " 档：" + v;
  if (k === "matrix") return n + " → " + v;
  if (k === "material") return "要带：" + v;
  if (k === "deadline") return "时限：" + v;
  if (k === "penalty") return "踩线后果：" + v;
  return n + "：" + v;
}

function buildFacts(text) {
  var clauses = core.splitClauses(text);
  var ex = core.extract(text, clauses);
  var rows = ex.rows || [];
  var facts = [];
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (row.kind === "role") continue;
    var human = humanize(row);
    if (!human) continue;
    var idx = locate(clauses, row);
    facts.push({
      id: "F" + (facts.length + 1),
      kind: row.kind,
      clause: clauseLabel(clauses, idx),
      quote: clean(row.snippet),
      human: human,
      value: clean(row.value),
      name: clean(row.name)
    });
  }
  return {
    clauses: clauses,
    rows: rows,
    categories: ex.categories || [],
    type: core.classify(rows, text),
    title: core.guessTitle(text),
    facts: facts
  };
}

/* 按事务类型排相关性：学生真正会问的那几条排前面 */
var PRIORITY = {
  approval: ["matrix", "material", "deadline", "penalty"],
  accrual: ["threshold", "tier", "rate", "penalty"],
  assess: ["threshold", "deadline", "material", "penalty"],
  deduct: ["rate", "tier", "penalty", "threshold"]
};

function rank(facts, typeKey) {
  var order = PRIORITY[typeKey] || ["threshold", "material", "deadline", "penalty", "rate", "matrix", "tier"];
  var out = [];
  var seen = {};
  function push(f) {
    var k = f.quote.replace(/\s+/g, "") + "|" + f.human;
    if (seen[k]) return;
    seen[k] = 1;
    out.push(f);
  }
  for (var o = 0; o < order.length; o++) {
    for (var i = 0; i < facts.length; i++) {
      if (facts[i].kind === order[o] && facts[i].clause) push(facts[i]);
    }
  }
  for (var j = 0; j < facts.length; j++) {
    if (facts[j].clause) push(facts[j]);
  }
  return out;
}

/* 诚实边界：把已知的抽取脆弱点说出来，而不是藏起来 */
function warnings(model, text) {
  var w = [];
  var chars = clean(text).length;
  if (chars < 400) w.push("原文仅 " + chars + " 字，条款样本偏少，抽取可能漏项。");
  var noClause = 0;
  for (var i = 0; i < model.rows.length; i++) {
    if (model.rows[i].kind !== "role" && !model.facts.some(function (f) { return f.quote === clean(model.rows[i].snippet); })) noClause++;
  }
  if (noClause > 0) w.push("有 " + noClause + " 条抽取结果无法回溯到条款号，已从笔记中剔除（可回溯硬规则）。");
  var weak = [];
  for (var k = 0; k < model.facts.length; k++) {
    var n = model.facts[k].name;
    if (n === "院级" || n === "校级" || n === "国家级" || n === "自治区级") weak.push(n);
  }
  if (weak.length) w.push("有 " + weak.length + " 条分值的名称在原文里依赖上文（如「院级」），单独看会歧义，笔记中保留原文片段以便对照。");
  if (!model.facts.some(function (f) { return f.kind === "threshold"; })) w.push("未抽到显式门槛（至少/不少于/不超过）。");
  return w;
}

/* 领域识别：决定标签、语气、称呼用"学校"还是"单位"。只影响外壳，不动事实。 */
function detectDomain(text) {
  var t = String(text || "");
  var campus = (t.match(/学生|学院|辅导员|学分|校园|班级|学号|毕业|课程|学时|评优/g) || []).length;
  var work = (t.match(/员工|公司|部门|主管|报销|出差|岗位|客户|总经理|财务/g) || []).length;
  if (campus >= 2 && campus >= work) return "campus";
  if (work >= 2) return "work";
  return "general";
}

/* 主语：审批矩阵里数字前面的词，如"请假 1 天以内"→"请假"、"出差 2-3 天"→"出差" */
function subjectOf(facts) {
  for (var i = 0; i < facts.length; i++) {
    if (facts[i].kind !== "matrix") continue;
    var m = clean(facts[i].name).match(/^([^0-9０-９]{1,6})/);
    if (m) {
      var s = m[1].replace(/[\s，,、。：:（）()]/g, "");
      if (s.length >= 1 && s.length <= 4) return s;
    }
  }
  return "";
}

function analyze(text) {
  var t = String(text).replace(/^\uFEFF/, "");
  var model = buildFacts(t);
  model.warnings = warnings(model, t);
  model.typeKey = model.type && model.type.key;
  model.ranked = rank(model.facts, model.typeKey);
  model.domain = detectDomain(t);
  model.subject = subjectOf(model.facts);
  return model;
}

module.exports = { analyze: analyze, rank: rank, clean: clean, humanize: humanize, tidy: tidy, detectDomain: detectDomain };

if (require.main === module) {
  var f = process.argv[2];
  var txt = f && f !== "-" ? fs.readFileSync(f, "utf8") : fs.readFileSync(0, "utf8");
  var m = analyze(txt);
  console.log("类型：" + m.type.name + "（" + m.type.key + "）");
  console.log("条款 " + m.clauses.length + " 条 / 事实 " + m.facts.length + " 张（可引用 " + m.ranked.length + " 张）");
  m.ranked.slice(0, 8).forEach(function (x) {
    console.log("  [" + x.kind + "] " + x.clause + "  " + x.human);
    console.log("        原文: " + x.quote.slice(0, 60));
  });
  m.warnings.forEach(function (w) { console.log("  ! " + w); });
}
