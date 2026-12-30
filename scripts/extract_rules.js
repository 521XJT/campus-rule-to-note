#!/usr/bin/env node
/**
 * 制度规则抽取器（campus-rule-to-note 规则解析核心）
 *
 * 来源说明：本文件的核心条款切分与规则抽取逻辑，演化/抽取自作者另一份
 * 内部制度建模原型；该原型与旧构建脚本均不在本仓库。这里提供的是按
 * MIT 许可发布、可在本仓库独立审阅和维护的抽取核心。
 *
 * 主流程只依赖 splitClauses / extract / classify / guessTitle。
 * 文件后半的 buildConfig 是原型配置结构的实验性导出，用于观察规则结构，
 * 不是完整智能体运行时，也不代表其中的概念工具已实现。
 */
const fs = require("fs");

const esc = (s) => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const uniq = (a) => [...new Set(a)];

/* ① 条款切分：识别「第X条」「附件N」「（一）」「一、」等起首标记 */
const CLAUSE_START = /^(第\s*[〇一二三四五六七八九十百零\d]+\s*条|附件\s*\d*|\(\s*[一二三四五六七八九十]+\s*\)|（\s*[一二三四五六七八九十]+\s*）|[一二三四五六七八九十]+、)/;
function splitClauses(text){
  const t = String(text).replace(/\r/g, "").replace(/[ \t]+/g, " ");
  const out = [];
  let cur = null;
  t.split(/\n+/).map(s => s.trim()).filter(Boolean).forEach(line => {
    const m = line.match(CLAUSE_START);
    if (m) {
      if (cur) out.push(cur);
      cur = { no: m[1].replace(/\s+/g, ""), text: line };
    } else if (cur) {
      cur.text += " " + line;
    } else {
      cur = { no: "前言", text: line };
    }
  });
  if (cur) out.push(cur);
  return out.filter(c => c.text.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, "").length > 4);
}

/* ② 各类模式抽取（每条结果都记录命中的原文与来源条款） */
function extract(text, clauses){
  const hit = (re, pick) => {
    const res = [];
    const rx = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    let m;
    while ((m = rx.exec(text))) {
      const v = pick(m);
      if (v) res.push(v);
      if (m.index === rx.lastIndex) rx.lastIndex++;
    }
    return res;
  };
  const clauseOf = (snippet) => {
    const c = clauses.find(c => c.text.includes(snippet.slice(0, 12)));
    return c ? c.no : "—";
  };
  const rows = [];
  const add = (kind, name, value, snippet, extra) => {
    const v = String(value).trim();
    const n = String(name).trim();
    if (rows.some(r => r.kind === kind && r.name === n && r.value === v)) return;   // 完全重复的不记
    rows.push({ kind, name:n, value:v, src: clauseOf(snippet), snippet: snippet.slice(0, 46), ...(extra||{}) });
  };

  /* 分值/单价类 */
  hit(/([^\s，。；、]{2,26}?)\s*([\d.]+)\s*分\s*\/\s*(次|项|期|篇|学时|天|人|学年|月)/g,
      m => ({ name: m[1], value: m[2] + " 分/" + m[3], snippet: m[0] }))
    .forEach(x => add("rate", x.name, x.value, x.snippet, { unit: "分" }));

  /* 折算 / 单价（分/学时、元/天 等） */
  hit(/([\d.]+)\s*(?:分|元|学时|天)\s*\/\s*([\d.]+)\s*(学时|天|次|人)/g,
      m => ({ name: "折算单价", value: m[1] + " / " + m[2] + " " + m[3], snippet: m[0] }))
    .forEach(x => add("rate", x.name, x.value, x.snippet));

  /* 门槛阈值 */
  hit(/(不少于|至少|不低于|不超过|最多|上限|最高不超过)[^\d。；]{0,6}([\d.]+)\s*(个)?\s*(小时|天|日|学分|学时|分|元|周)/g,
      m => ({ name: m[1], value: m[2] + " " + m[4], snippet: m[0] }))
    .forEach(x => add("threshold", x.name, x.value, x.snippet));

  /* 条件 → 审批层级（分级审批型的关键结构）：同时支持「由…批准」与「报…审批」 */
  const normOrg = (s) => {
    let v = String(s).replace(/签署审核意见/g, "").replace(/审核意见/g, "");
    const after = v.match(/^.*?报(.+)$/);
    if (after) v = after[1];
    return v.replace(/[，、；]$/, "").trim() || String(s).trim();
  };
  /* 主语从原文里取（"请假 1 天以内"→"请假"，"出差 2 至 3 天"→"出差"），不写死，换制度才不串味 */
  const subjOf = (s) => {
    let v = String(s || "").replace(/[（(][^）)]{0,6}[）)]/g, " ").replace(/第[〇一二三四五六七八九十百零\d]+条/g, " ");
    v = v.replace(/[\s，、。；：:]+/g, "");
    return v.length >= 1 && v.length <= 4 ? v : "";
  };
  hit(/([^\s，。；、\d]{0,6})?\s*([\d]+)\s*(?:[-–—~至]\s*([\d]+)\s*)?天\s*(以内|以上)?[^。；]{0,60}?(?:由|报)\s*([^，。；、]{2,26}?)\s*(批准|审批)/g,
      m => ({ name: (subjOf(m[1]) ? subjOf(m[1]) + " " : "") + m[2] + (m[3] ? "–" + m[3] : "") + " 天" + (m[4] || ""),
              value: normOrg(m[5]) + m[6], snippet: m[0] }))
    .forEach(x => add("matrix", x.name, x.value, x.snippet));

  /* 审批 / 责任主体 */
  hit(/由\s*([^，。；、]{2,22}?)\s*(负责解释|负责|审批|批准|审核|认定|确认|存档|备案)/g,
      m => ({ name: m[2], value: m[1], snippet: m[0] }))
    .forEach(x => add("role", x.name, x.value, x.snippet));
  hit(/报\s*([^，。；、]{2,22}?)\s*(备案|存档|审批|批准)/g,
      m => ({ name: "报" + m[2], value: m[1], snippet: m[0] }))
    .forEach(x => add("role", x.name, x.value, x.snippet));

  /* 材料 */
  hit(/(?:必须|须|需|应)(?:持有|持|提交|提供|附|出具)\s*([^。；]{2,44})/g,
      m => ({ name: "材料", value: m[1].replace(/[，。；]$/, ""), snippet: m[0] }))
    .forEach(x => add("material", x.name, x.value, x.snippet));
  // 《》里既可能是申报材料（表/卡/单/证明/报告），也可能是被引用的制度，这里只收前者
  hit(/《([^》]{3,40})》/g, m => ({ name: "表单/文件", value: m[1], snippet: m[0] }))
    .filter(x => /[表卡单证]|报告|登记|申请/.test(x.value) && !/办法|规定|细则|制度|条例|准则|意见|通知/.test(x.value))
    .forEach(x => add("material", x.name, x.value, x.snippet));

  /* 时限 */
  hit(/([\d一二三四五六七八九十]+)\s*个?\s*(工作日|日内|天之内|天内|周内|月内|之内)(之内|内|以内)?/g,
      m => ({ name: "时限", value: "第 " + m[1] + " " + m[2] + (m[3] || ""), snippet: m[0] }))
    .forEach(x => add("deadline", x.name, x.value, x.snippet));
  hit(/每\s*(学年|学期|周|月|年)[^。；]{0,24}/g,
      m => ({ name: "周期", value: m[0].slice(0, 26), snippet: m[0] }))
    .forEach(x => add("deadline", x.name, x.value, x.snippet));

  /* 罚则 */
  hit(/(否则|一经发现|凡)[^。；]{2,50}?(按旷课论处|按无故旷考论处|取消[^。；]{0,20}|不予[^。；]{0,16}|扣分|纪律处分|记入个人诚信档案)/g,
      m => ({ name: "后果", value: m[2], snippet: m[0] }))
    .forEach(x => add("penalty", x.name, x.value, x.snippet));
  hit(/(取消|撤销|不予认定|不予认定|追回)[^。；]{2,30}/g,
      m => ({ name: "后果", value: m[0], snippet: m[0] }))
    .forEach(x => add("penalty", x.name, x.value, x.snippet));

  /* 类别体系 */
  const catM = text.match(/分为以下\s*([\d一二三四五六七八九十]+)\s*个?类(?:别)?\s*[：:]\s*([^。]{6,260})/);
  let categories = [];
  if (catM) {
    categories = catM[2].split(/[、，]/).map(s => s.replace(/^和/, "").trim()).filter(s => s && s.length < 20);
    // 「语言等专业技能特长和其他」这类末项要拆开
    const last = categories[categories.length - 1];
    if (last && /和(.{2,10})$/.test(last)) {
      const m2 = last.match(/^(.+?)和(.{2,10})$/);
      if (m2) { categories.splice(categories.length - 1, 1, m2[1], m2[2]); }
    }
  }

  /* 档位映射：支持「N 及以上」「N（含）至 M（不含）」「低于 N」三种写法 */
  const tiers = [];
  hit(/([\d.]+)\s*(?:学分|分)[^。；]{0,4}?(?:及以上|以上)[^。；]{0,6}?[“"]([^”"]{2,8})[”"][^。；]{0,10}?(\d+)\s*分/g,
      m => ({ name: m[2], value: m[1] + " 及以上 · " + m[3] + " 分", snippet: m[0] }))
    .forEach(x => tiers.push(x));
  hit(/([\d.]+)\s*(?:学分|分)?\s*(?:（含）|\(含\))?\s*(?:至|—|–|-|~)\s*([\d.]+)\s*(?:学分|分)?\s*(?:（不含）|\(不含\))?[^。；]{0,6}?[“"]([^”"]{2,8})[”"][^。；]{0,10}?(\d+)\s*分/g,
      m => ({ name: m[3], value: m[1] + " 至 " + m[2] + " · " + m[4] + " 分", snippet: m[0] }))
    .forEach(x => tiers.push(x));
  hit(/低于\s*([\d.]+)\s*(?:学分|分)[^。；]{0,8}?[“"]([^”"]{2,8})[”"][^。；]{0,10}?(\d+)\s*分/g,
      m => ({ name: m[2], value: "低于 " + m[1] + " · " + m[3] + " 分", snippet: m[0] }))
    .forEach(x => tiers.push(x));
  tiers.forEach(x => add("tier", x.name, x.value, x.snippet));

  return { rows, categories, tiers };
}

/* ③ 判断事务类型 */
function classify(rows, text){
  const has = (k) => rows.some(r => r.kind === k);
  const rates = rows.filter(r => r.kind === "rate").length;
  const matrix = rows.filter(r => r.kind === "matrix").length;
  const penalties = rows.filter(r => r.kind === "penalty").length;
  if (matrix >= 2) return { key:"approval", name:"分级审批型", note:"按条件（天数/金额/等级）映射到不同审批层级" };
  if (rates >= 6 && /学分|分值|积分/.test(text)) return { key:"accrual", name:"累计折算型", note:"按条目分值逐项累计，并受分类别门槛约束" };
  if (rates >= 3 && /扣分|评定|评分/.test(text)) return { key:"deduct", name:"评分扣减型", note:"基础分减去各项扣分，评出等级" };
  if (penalties >= 2 && /考核|服务|时长/.test(text)) return { key:"assess", name:"考核达标型", note:"规定时长/条件达标，逾期或不合格触发后果" };
  return { key:"generic", name:"通用申报认定型", note:"按条款条件申报与认定" };
}

/* ============================================================
   ④ 结构化：把抽取结果整理成结构化配置（实验性原型导出，非主流程依赖）
   ============================================================ */

/* 猜制度名称：优先「标题 + 文号」，其次独立成行的标题，最后取第一行 */
function guessTitle(text){
  const t = String(text).replace(/\r/g, "");
  const T = "制度|办法|规定|细则|条例|准则";
  // ① 标题紧跟文号（最可靠）
  let m = t.match(new RegExp("([\\u4e00-\\u9fa5\u201c\u201d\"（）()\\w]{4,30}?(?:" + T + "))\\s*[\\u4e00-\\u9fa5]{0,6}〔\\d{4}〕\\s*\\d+\\s*号"));
  if (m) return m[1];
  // ② 独占一行的标题
  m = t.match(new RegExp("^([^\\n]{4,30}?(?:" + T + "))\\s*(?:$|[\\u4e00-\\u9fa5]{0,6}〔)", "m"));
  if (m) return m[1];
  // ③ 全文里第一次出现的制度名
  const first = t.split(/\n/).map(s => s.trim()).filter(Boolean)[0] || "";
  m = first.match(new RegExp("([\\u4e00-\\u9fa5\u201c\u201d\"（）()]{3,30}?(?:" + T + "))"));
  return m ? m[1] : "未命名事务";
}

/* 从「0.3 分/次」「0.5 分/10 学时」这类写法里解析出数值与计量单位 */
function parseRate(value){
  let m = value.match(/([\d.]+)\s*分\s*\/\s*([\d.]+)\s*(学时|天|人)/);   // 折算型
  if (m) return { amount: Number(m[1]), per: Number(m[2]), unit: m[3] };
  m = value.match(/([\d.]+)\s*分\s*\/\s*(次|项|期|篇|学时|天|人|学年|月)/);
  if (m) return { amount: Number(m[1]), per: 1, unit: m[2] };
  m = value.match(/([\d.]+)\s*分/);
  if (m) return { amount: Number(m[1]), per: 1, unit: "次" };
  return null;
}

/* 「思想成长1学分、创新创业4学分」→ 类别与最低学分 */
function extractCatNeeds(text){
  const out = [];
  const re = /([\u4e00-\u9fa5、]{2,10}?)(\d+(?:\.\d+)?)\s*学分/g;
  let m;
  while ((m = re.exec(text))) {
    m[1].split(/[、，和]/).map(s => s.replace(/^(包括|其中|含|为|有|应至少|至少获得)/, "").trim())
      .filter(s => s.length >= 2 && !/包括|其中|应至少|至少获得|方可|获得/.test(s))
      .forEach(name => out.push({ name, need: Number(m[2]) }));
  }
  return out;
}

/* 找出某条事实所属的类别（用来源条款里出现过的类别名判断） */
function catOfClause(clauseText, categoryNames){
  for (const n of categoryNames) if (clauseText.includes(n)) return n;
  return "";
}

/* 生成演示数据：按抽取到的规则造出可跑的样本记录 */
function makeDemo(type, rates, matrix, thresholds, names){
  const pick = (a, n) => a.slice(0, n);
  if (type.key === "accrual"){
    const subjects = names.slice(0, 3);
    const records = [];
    let i = 0;
    // 尽量让演示记录铺开在不同类别上，而不是挤在同一类
    const byCat = new Map();
    rates.forEach(r => { const k = r.cat || "未分类"; if (!byCat.has(k)) byCat.set(k, []); byCat.get(k).push(r); });
    const spread = [];
    let more = true, round = 0;
    while (more && round < 6) {
      more = false;
      byCat.forEach(list => { if (list[round]) { spread.push(list[round]); more = true; } });
      round++;
    }
    const base = spread.length ? spread : rates;
    subjects.forEach((s, si) => {
      pick(base, si === 0 ? 6 : 4).forEach((r, k) => {
        i++;
        const status = (si === 0 && k === 1) ? "待认定" : ((si === 0 && k === 4) ? "已驳回" : "已认定");
        records.push({
          sid: s.id, item: r.name, unit: r.parsed ? r.parsed.unit : "次",
          amount: r.parsed ? r.parsed.amount : 0.1,
          per: r.parsed ? r.parsed.per : 1,
          cat: r.cat || (si === 0 ? "类别一" : "类别二"),
          date: "2026-" + String(10 + (k % 3)).padStart(2, "0") + "-" + String(5 + k * 3).padStart(2, "0"),
          title: r.name + (k === 0 ? "（首次）" : "（第 " + (k + 1) + " 次）"),
          status, evidence: status !== "待认定"
        });
      });
    });
    return { subjects, records };
  }
  if (type.key === "approval"){
    const subjects = names.slice(0, 3);
    const tickets = matrix.map((m, i) => {
      const dm = m.name.match(/([\d]+)(?:–([\d]+))?/);
      const days = dm ? Number(dm[2] || dm[1]) : 1;
      return {
        sid: subjects[i % subjects.length].id,
        days, reason: ["病假（已附医院证明）", "事假（家庭特殊情况）", "病假（校门诊部证明）", "公假（学校统一活动）"][i % 4],
        status: i % 3 === 2 ? "待审批" : "已批准",
        materials: i % 2 === 0,
        date: "2026-11-" + String(3 + i * 5).padStart(2, "0")
      };
    });
    return { subjects, tickets };
  }
  if (type.key === "assess"){
    const subjects = names.slice(0, 3);
    const need = thresholds.length ? Number((thresholds[0].value.match(/([\d.]+)/) || [, 20])[1]) : 20;
    const services = subjects.map((s, i) => ({
      sid: s.id,
      hours: [need + 4, need - 6, Math.round(need / 2)][i % 3],
      date: "2026-11-" + String(6 + i * 4).padStart(2, "0"),
      card: i % 3 !== 1,
      status: i % 3 === 2 ? "待认定" : "已认定"
    }));
    return { subjects, services, need };
  }
  return { subjects: names.slice(0, 3), records: [] };
}

/* 打包成运行时配置（运行原型可直接载入） */
function buildConfig(text, modelName){
  const clauses = splitClauses(text);
  const { rows, categories } = extract(text, clauses);
  const type = classify(rows, text);
  const model = generateModel(type, rows, categories);

  const catNeeds = extractCatNeeds(text);
  const catNames = (categories.length ? categories : catNeeds.map(c => c.name));
  const cats = catNames.map((n, i) => {
    const hit = catNeeds.find(c => c.name === n || n.includes(c.name) || c.name.includes(n));
    return { key: "c" + (i + 1), name: n, kind: hit ? "必修" : "选修", need: hit ? hit.need : 0 };
  });

  const rates = rows.filter(r => r.kind === "rate").map(r => {
    const c = clauses.find(c => c.text.includes(r.snippet.slice(0, 10)));
    return Object.assign({}, r, {
      parsed: parseRate(r.value),
      cat: catOfClause(c ? c.text : "", catNames)
    });
  }).filter(r => r.parsed);

  const names = [
    { id: "s1", name: "林小雨" }, { id: "s2", name: "陈思远" }, { id: "s3", name: "赵明" }
  ];
  const demo = makeDemo(type, rates, rows.filter(r => r.kind === "matrix"), rows.filter(r => r.kind === "threshold"), names);

  return {
    meta: {
      name: modelName || "未命名事务",
      type: type.key, typeName: type.name, typeNote: type.note,
      source: guessTitle(text),
      generatedAt: new Date().toLocaleString("zh-CN"),
      generator: "作者制度建模原型的导出适配层 v0.1（仅实验性结构，不是已实现的智能体运行时）"
    },
    rules: clauses.slice(0, 40).map((c, i) => ({
      id: "R-" + String(i + 1).padStart(2, "0"), title: c.no, source: c.no, text: c.text.slice(0, 200)
    })),
    categories: cats,
    rateTable: rates.slice(0, 40).map(r => ({
      name: r.name, cat: r.cat, amount: r.parsed.amount, per: r.parsed.per, unit: r.parsed.unit,
      src: r.src, snippet: r.snippet
    })),
    thresholds: rows.filter(r => r.kind === "threshold").slice(0, 20),
    matrix: rows.filter(r => r.kind === "matrix").map(r => ({ cond: r.name, approver: r.value, src: r.src })),
    materials: rows.filter(r => r.kind === "material").slice(0, 20),
    deadlines: rows.filter(r => r.kind === "deadline").slice(0, 20),
    penalties: rows.filter(r => r.kind === "penalty").slice(0, 20),
    fields: model.fields,
    tools: model.tools,
    skills: model.skills,
    guard: model.guard,
    demo
  };
}

/* ④ 按类型生成智能体配置 */
function generateModel(type, rows, categories){
  const base = {
    guard: [
      "原型设计备注（非本仓库已实现能力）：回答中的数字应由代码直接输出",
      "原型设计备注（非本仓库已实现能力）：对数字与单位做一致性校验",
      "原型设计备注（非本仓库已实现能力）：记录审计线索并限制越权操作",
      "原型设计备注（非本仓库已实现能力）：外部模型不可用时降级为规则输出"
    ]
  };
  const byType = {
    accrual: {
      fields: ["申报类别", "活动/项目名称", "级别（国家级/自治区级/校级/院级）", "次数或数量", "佐证材料"],
      tools: ["calc_credits 按规则表核算", "estimate_credits 单条估分", "list_excluded 列出未计入及依据",
              "suggest_makeup 生成补足路径", "rank_all 排名与档次", "verify_calc 逐步复算",
              "check_pending 待认定体检", "inspect_all 主动巡检"],
      skills: ["学分核算技能", "申报解析技能", "审核体检技能", "巡检预警技能"]
    },
    approval: {
      fields: ["申请人", "事由/类别", "起止时间", "天数", "证明材料", "是否跨考试期"],
      tools: ["check_eligibility 条件校验", "route_approval 按天数路由审批层级", "list_materials 材料清单",
              "track_deadline 时限与销假提醒", "verify_calc 逐步复算", "inspect_all 主动巡检"],
      skills: ["审批路由技能", "材料核验技能", "考勤汇总技能", "时限提醒技能"]
    },
    assess: {
      fields: ["服务/考核对象", "时间范围", "累计时长", "考核卡状态", "组织单位确认"],
      tools: ["calc_progress 达标进度", "list_gaps 未达标项", "check_evidence 材料与签字校验",
              "notify_deadline 截止提醒", "inspect_all 主动巡检"],
      skills: ["达标核算技能", "考核卡核验技能", "预警提醒技能"]
    },
    deduct: {
      fields: ["评比对象", "评分项", "扣分项", "佐证"],
      tools: ["calc_score 按评分表算分", "list_deductions 列出扣分项", "rank_all 等级评定", "inspect_all 主动巡检"],
      skills: ["评分核算技能", "扣分核对技能"]
    }
  };
  return Object.assign(base, byType[type.key] || {
    fields: ["申报事项", "申报人", "依据条款", "佐证材料"],
    tools: ["check_eligibility 条件校验", "calc_result 按规则核算", "verify_calc 逐步复算", "inspect_all 主动巡检"],
    skills: ["申报解析技能", "规则核算技能"]
  });
}

/* ---------------- 命令行入口 ---------------- */
/* 用法:
 *   node build-config.js <制度文本.txt>            输出完整配置 JSON
 *   node build-config.js <制度文本.txt> --summary  只输出概览
 *   cat 制度.txt | node build-config.js -         从标准输入读
 */
function summarize(cfg){
  const d = cfg.demo || {};
  const demoN = (d.records || []).length + (d.tickets || []).length + (d.services || []).length;
  return [
    "事务名称：" + cfg.meta.name,
    "事务类型：" + cfg.meta.typeName + "（" + cfg.meta.type + "）",
    "判定依据：" + cfg.meta.typeNote,
    "来源制度：" + cfg.meta.source,
    "条款 " + cfg.rules.length + " 条　分值/标准 " + cfg.rateTable.length + " 条　类别 " + cfg.categories.length + " 个",
    "门槛 " + cfg.thresholds.length + "　审批矩阵 " + cfg.matrix.length + "　材料 " + cfg.materials.length +
      "　时限 " + cfg.deadlines.length + "　罚则 " + cfg.penalties.length,
    "生成的字段：" + cfg.fields.join(" / "),
    "生成的工具：" + cfg.tools.map(t => t.split(" ")[0]).join(", "),
    "原型预留角色（仅设计名称，不是本仓库实现的运行时）：" + cfg.skills.join(" / "),
    "演示数据：" + demoN + " 条"
  ].join("\n");
}

function main(){
  const args = process.argv.slice(2);
  const src = args.find(a => !a.startsWith("--"));
  const summary = args.includes("--summary");
  let text = "";
  if (!src || src === "-") text = fs.readFileSync(0, "utf8");
  else text = fs.readFileSync(src, "utf8");
  if (!text.trim()) { console.error("没有读到制度文本"); process.exit(1); }
  const cfg = buildConfig(text, guessTitle(text));
  if (summary) { console.log(summarize(cfg)); return; }
  console.log(JSON.stringify(cfg, null, 2));
}

if (require.main === module) main();
module.exports = { buildConfig, splitClauses, extract, classify, guessTitle };
