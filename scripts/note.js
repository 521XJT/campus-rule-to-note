/* note.js —— 事实卡 → 小红书笔记（标题 / 正文 / 标签 / 互动引导）
 * 约束：正文里出现的每一个数字，要么来自原文，要么登记进 computed[]（附算式）。
 * 这条约束由 score.js 强制执行，不靠自觉。
 */
"use strict";

var R = require("./rules.js");
var T = require("./translate.js");

function clen(s) { return Array.from(String(s == null ? "" : s)).length; }
function clean(s) { return String(s == null ? "" : s).replace(/[ ]+/g, " ").replace(/\s+/g, " ").trim(); }
function clip(s, n) { var a = Array.from(clean(s)); return a.length <= n ? a.join("") : a.slice(0, n - 1).join("") + "…"; }

/* 抽取时被截断的书名号《…，补不回来就整段砍掉，不留半截括号 */
function balanced(s) {
  var v = String(s == null ? "" : s);
  var open = (v.match(/《/g) || []).length, close = (v.match(/》/g) || []).length;
  if (open > close) v = v.slice(0, v.lastIndexOf("《")).replace(/[，、；：,;:\s]+$/, "") + "…";
  return v;
}

/* 截断优先落在标点上，别把句子切成半截字 */
var STOP = "，。；、）】,.;:)]";
function smartCut(s, n) {
  var v = balanced(T.tidy(clean(s)));
  var a = Array.from(v);
  if (a.length <= n) return v;
  var head = a.slice(0, n);
  for (var i = head.length - 1; i >= Math.floor(n * 0.55); i--) {
    if (STOP.indexOf(head[i]) >= 0) {
      var hit = T.tidy(head.slice(0, i).join(""));
      if (hit && hit !== "…") return hit;
    }
  }
  var tail = T.tidy(head.slice(0, n - 1).join("") + "…");
  return (tail && tail !== "…") ? tail : head.slice(0, n - 1).join("") + "…";
}

/* 同一句被不同规则各抽一次的，只留最完整的那条 */
function dedupe(sections) {
  var all = [];
  sections.forEach(function (s) { s.items.forEach(function (f) { all.push(f); }); });
  function key(x) { return clean(x).replace(/[《》（）()，、；：:;…"'\s]/g, ""); }
  sections.forEach(function (s) {
    s.items = s.items.filter(function (f) {
      var h = key(f.human);
      for (var i = 0; i < all.length; i++) {
        if (all[i] === f) continue;
        var o = key(all[i].human);
        if (o.length > h.length && o.indexOf(h) === 0) return false;
      }
      return true;
    });
  });
  return sections.filter(function (s) { return s.items.length > 0; });
}
function nums(s) { var m = String(s || "").match(/[0-9]+(?:\.[0-9]+)?/g); return m ? m : []; }
function maxNum(s) { var a = nums(s).map(Number); return a.length ? Math.max.apply(null, a) : 0; }
function hasDigit(s) { return /[0-9]/.test(String(s || "")); }

var SECTIONS = {
  approval: [["matrix", "这件事，谁签字"], ["material", "要带的东西"], ["deadline", "时间点"], ["penalty", "踩线的后果"]],
  accrual: [["threshold", "必须够的学分"], ["tier", "分数怎么分档"], ["rate", "怎么攒（挑几个快的）"], ["material", "要交的材料"], ["penalty", "别踩这条"]],
  assess: [["threshold", "最低门槛"], ["deadline", "时间点"], ["material", "证明材料"], ["penalty", "踩线的后果"]],
  deduct: [["rate", "扣多少"], ["tier", "分档"], ["penalty", "叠加后果"], ["threshold", "门槛"]]
};

var MAX_PER_SECTION = 5;

/* 轮转取数：每个小节先保底一条，再按轮次加，保证"面面俱到"而不是第一节吃满 */
function pickSections(model, limit) {
  var typeKey = model.typeKey || "approval";
  var defs = SECTIONS[typeKey] || SECTIONS.approval;
  var budget = limit || 8;
  var pools = [];
  var i, s;
  for (s = 0; s < defs.length; s++) {
    var pool = [];
    var seen = {};
    for (i = 0; i < model.ranked.length; i++) {
      var f = model.ranked[i];
      if (f.kind !== defs[s][0] || seen[f.id]) continue;
      seen[f.id] = 1;
      pool.push(f);
    }
    pools.push(pool);
  }
  var taken = [];
  for (s = 0; s < pools.length; s++) taken.push([]);
  var total = 0;
  for (var round = 0; round < MAX_PER_SECTION && total < budget; round++) {
    for (s = 0; s < pools.length && total < budget; s++) {
      if (pools[s][round]) { taken[s].push(pools[s][round]); total++; }
    }
  }
  var out = [];
  for (s = 0; s < defs.length; s++) {
    if (taken[s].length) out.push({ kind: defs[s][0], head: defs[s][1], items: taken[s] });
  }
  return out;
}

function makeTitle(model, sections) {
  var c = [];
  var t = clean(model.title || "这份制度");
  var byKind = {};
  sections.forEach(function (s) { byKind[s.kind] = s.items; });
  var th = byKind.threshold || [];
  var mx = byKind.matrix || [];
  var tier = byKind.tier || [];
  var deadline = byKind.deadline || [];
  var nFacts = sections.reduce(function (x, y) { return x + y.items.length; }, 0);

  if (mx.length) {
    var maxD = 0;
    for (var i = 0; i < mx.length; i++) maxD = Math.max(maxD, maxNum(mx[i].name));
    var top = clean(mx[mx.length - 1].value).replace(/(审批|批准|审核)$/, "");
    /* 主语取自原文（"请假 1 天以内"→"请假"），不写死，换制度也不会串味 */
    var subj = clean(model.subject || "");
    c.push((subj || "审批") + (subj ? "审批 " : " ") + mx.length + " 级，别找错人");
    if (maxD > 0) c.push((subj ? subj + " " : "") + maxD + " 天以上，得找" + top);
    c.push(mx.length + " 级审批，找错人白跑一趟");
  }
  if (th.length) {
    var v = clean(th[0].value);
    var late = model.domain === "work" ? "别等报销被拒才发现" : (model.domain === "campus" ? "别等毕业才发现" : "别等用的时候才发现");
    c.push("门槛 " + v + "，" + late);
    c.push(v + "，少一点都卡住");
    if (tier.length) c.push("要够 " + v + "，" + tier.length + " 档等着你");
  }
  if (deadline.length && !th.length) c.push(clip(clean(deadline[0].human).replace(/^时限：/, ""), 12) + "，别记错");
  c.push(t.slice(0, 8) + " 我拆成 " + nFacts + " 件事");

  var pick = "";
  var best = -1;
  for (var k = 0; k < c.length; k++) {
    var str = clean(c[k]);
    if (clen(str) > 20) continue;
    var sc = 0;
    if (hasDigit(str)) sc += 5;
    for (var hh = 0; hh < R.HOOKS.length; hh++) { if (str.indexOf(R.HOOKS[hh]) >= 0) { sc += 4; break; } }
    if (sc > best) { best = sc; pick = str; }
  }
  if (!pick) {
    var fb = t.slice(0, 10) + "｜" + nFacts + " 条硬规定";
    pick = clen(fb) <= 20 ? fb : Array.from(fb).slice(0, 20).join("");
  }
  var hook = "";
  for (var h = 0; h < R.HOOKS.length; h++) {
    if (pick.indexOf(R.HOOKS[h]) >= 0) { hook = R.HOOKS[h]; break; }
  }
  return { title: pick, hook: hook };
}

function buildChecklist(sections) {
  var byKind = {};
  sections.forEach(function (s) { byKind[s.kind] = s.items; });
  var lines = [];
  var th = byKind.threshold || [];
  var mt = byKind.material || [];
  var dl = byKind.deadline || [];
  if (th.length) lines.push("☐ 数字够不够：" + smartCut(clean(th[0].human).replace(/^门槛 /, ""), 18));
  if (mt.length) lines.push("☐ 材料齐不齐：" + smartCut(clean(mt[0].human).replace(/^要带：/, "").replace(/^《/, "").replace(/》$/, ""), 20));
  if (dl.length) lines.push("☐ 时间记住没：" + smartCut(clean(dl[0].human).replace(/^时限：/, ""), 18));
  return lines;
}

function makeNote(model, opts) {
  opts = opts || {};
  var personaKey = opts.persona || "student";
  var p = R.PERSONA[personaKey] || R.PERSONA.student;
  var domain = model.domain || "campus";
  if (!model.ranked || !model.ranked.length) {
    return { ok: false, reason: "没有可引用的条款事实，无法生成笔记。请确认输入是规范书面制度文本。", title: "", body: "", tags: [], computed: [], warnings: model.warnings || [] };
  }
  var sections = dedupe(pickSections(model, opts.maxFacts || 8));
  var nFacts = sections.reduce(function (x, y) { return x + y.items.length; }, 0);
  var computed = [];
  var cats = model.categories || [];

  var head = makeTitle(model, sections);
  var L = [];
  L.push(p.open(clean(model.title), nFacts, domain));
  L.push("");
  if (cats.length >= 3) {
    var catText = cats.length <= 9 ? cats.join(" / ") : cats.slice(0, 8).join(" / ") + " 等";
    L.push("一共 " + cats.length + " 个类别：" + catText + "。");
    L.push("");
  }
  var lead = sections[0] && sections[0].items[0];
  if (lead && clen(lead.quote) >= 8 && clen(lead.quote) <= 70) {
    L.push("先看原文这一句：" + lead.quote);
    L.push("");
  }
  sections.forEach(function (sec) {
    L.push("【" + sec.head + "】");
    sec.items.forEach(function (f) { L.push("- " + smartCut(f.human, 56) + "（" + f.clause + "）"); });
    L.push("");
  });

  var checks = buildChecklist(sections);
  if (checks.length >= 2) {
    L.push("【交之前对三眼】");
    for (var i = 0; i < checks.length; i++) L.push(checks[i]);
    L.push("");
  }
  if (model.clauses.length > nFacts + 2) {
    L.push("全文切出 " + model.clauses.length + " 个条目，上面挑的是最会影响你的 " + nFacts + " 个。剩下多是报送流程和职责分工，真要用再翻原文。");
    L.push("");
  }
  L.push(p.close(domain));
  var body = L.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  /* 登记"不在原文、但由脚本算出来"的数字 */
  var byKind = {};
  sections.forEach(function (s) { byKind[s.kind] = s.items; });
  if (byKind.matrix && byKind.matrix.length) computed.push({ value: String(byKind.matrix.length), why: "审批级数＝审批矩阵档位数", formula: "count(matrix)" });
  if (byKind.tier && byKind.tier.length) computed.push({ value: String(byKind.tier.length), why: "档位数＝档位条目数", formula: "count(tier)" });
  if (cats.length >= 3) computed.push({ value: String(cats.length), why: "类别数＝分类条目数", formula: "count(categories)" });
  computed.push({ value: String(nFacts), why: "笔记里采用的事实条数", formula: "sum(section.items)" });
  if (model.clauses.length > nFacts + 2) computed.push({ value: String(model.clauses.length), why: "原文切分后的条目数（含前言与（一）类子项）", formula: "count(splitClauses)" });

  /* 标签按领域分三套：给企业制度贴 #学生手册 是硬伤 */
  var TAGS = {
    campus: { base: ["大学生", "学生手册", "干货分享", "校园生活"], type: { approval: "请假流程", accrual: "学分", assess: "志愿服务", deduct: "评优" } },
    work: { base: ["职场", "打工人", "职场干货", "避坑"], type: { approval: "流程", accrual: "福利", assess: "考核", deduct: "扣款" } },
    general: { base: ["干货分享", "制度", "实用", "避坑"], type: { approval: "流程", accrual: "积分", assess: "考核", deduct: "扣分" } }
  };
  var tags = [];
  var ts = TAGS[domain] || TAGS.general;
  var all = ts.base.concat([ts.type[model.typeKey] || ""]);
  for (var t = 0; t < all.length; t++) {
    if (all[t] && tags.indexOf(all[t]) < 0) tags.push(all[t]);
    if (tags.length >= 8) break;
  }

  return {
    ok: true,
    persona: personaKey,
    personaLabel: p.label,
    title: head.title,
    hook: head.hook,
    body: body,
    tags: tags,
    computed: computed,
    sections: sections.map(function (s) {
      return {
        head: s.head,
        kind: s.kind,
        items: s.items.map(function (f) { return { kind: f.kind, clause: f.clause, human: f.human, quote: f.quote }; })
      };
    }),
    warnings: model.warnings || [],
    typeKey: model.typeKey,
    typeName: model.type && model.type.name,
    sourceTitle: clean(model.title),
    charCount: clen(body.replace(/\s/g, ""))
  };
}

module.exports = { makeNote: makeNote, pickSections: pickSections, makeTitle: makeTitle };

if (require.main === module) {
  var fs = require("fs");
  var tr = require("./translate.js");
  var f = process.argv[2];
  var persona = process.argv[3] || "student";
  var txt = f && f !== "-" ? fs.readFileSync(f, "utf8") : fs.readFileSync(0, "utf8");
  var m = tr.analyze(txt);
  var n = makeNote(m, { persona: persona });
  console.log("标题（" + clen(n.title) + " 字 / 钩子 " + (n.hook || "无") + "）：" + n.title);
  console.log("正文 " + n.charCount + " 字 / 标签 " + n.tags.length + " 个 / 人设 " + n.personaLabel);
  console.log("---");
  console.log(n.body);
  console.log("---");
  console.log("标签：" + n.tags.join(" "));
}
