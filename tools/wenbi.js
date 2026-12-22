// tools/wenbi.js —— AI 文笔体检器
//
// 把「文笔不好」这种模糊感受，变成带行号、带计数、带改法的可执行清单。
// 思路：语言模型的顽疾是统计默认值（三连排比、不是X而是Y、万能比喻、情绪标签…），
// 不是词汇量问题。把这些默认值做成规则表，机械扫，人只看命中的那几行。
//
// 纯 Node.js / CommonJS / 零外部依赖。规则表是纯数据，扫描循环与它分离（测试 seam）。
// 输出是给人看的中文纯文本，不依赖 cwd。
//
// 用法:
//   node tools/wenbi.js report <文本文件>   完整体检：总分(0-100，越高越干净) + 各病种计数 + 逐条命中(行号|病种|原句|建议) + 最该先改三项
//   node tools/wenbi.js quick  <文本文件>   只输出总分和各类计数（给脚本/批量用）
//   node tools/wenbi.js rules               列出所有病种规则、阈值和建议
//   node tools/wenbi.js help                用法
//
// 路径：相对路径按 __dirname/.. 解析，也接受绝对路径；不依赖当前工作目录。
// 容错：文件不存在/为空/参数缺失给中文提示，不抛栈。

const fs = require('fs');
const path = require('path');

const ROOT = __dirname + path.sep + '..';

// ---------- 规则表（纯数据；改规则不动扫描循环） ----------

// 万能比喻陈词
const CLICHE_METAPHOR = [
  '如遭雷击', '心如刀绞', '如坠冰窟', '仿佛过了一个世纪', '如鲠在喉',
  '五味杂陈', '如释重负', '如梦初醒', '如坐针毡', '如芒在背',
  '泪如雨下', '面如死灰', '心头一紧', '时光仿佛静止', '空气仿佛凝固',
  '像被抽走了力气', '一股暖流涌上心头', '血液仿佛凝固'
];

// 程度副词堆叠
const DEGREE_ADV = [
  '深深地', '缓缓地', '轻轻地', '微微', '不由得', '下意识',
  '狠狠地', '死死地', '慢慢地', '渐渐地', '猛地', '骤然',
  '情不自禁', '不由自主', '一丝丝', '一点点', '缓缓', '轻轻'
];

// AI 高频虚词
const AI_FUNCTION = [
  '仿佛', '似乎', '一丝', '一抹', '刹那间', '倏地', '眼底', '唇角',
  '眸中', '不易察觉', '若无其事', '蓦地', '陡然', '恍惚', '呢喃',
  '弥漫', '空气里', '嘴角勾起', '眼底闪过'
];

// 情绪标签：直接陈述情绪，而非可观察动作
const EMOTION_TAG = [
  '他很愤怒', '她很愤怒', '心中一紧', '眼眶微红', '感到害怕',
  '感到恐惧', '十分生气', '非常愤怒', '心里一惊', '心中一喜',
  '感到悲伤', '满怀喜悦', '怒火中烧', '悲痛欲绝', '心生恐惧',
  '一脸惊恐', '觉得害怕', '很伤心', '感到绝望', '心中一沉',
  '心头一紧', '眼中闪过一丝恐惧'
];

// 正确废话 / 总结句
const EMPTY_SUMMARY = [
  '从那一刻起，一切都不一样了', '他知道，这一切都改变了',
  '这一刻，他终于明白', '一切都不一样了', '他终于明白',
  '这就是所谓的', '命运从此改变', '再也回不去了',
  '原来这一切', '一切都变了'
];

function esc(s) {
  let o = '';
  for (const ch of s) {
    if ('.[](){}*+?|^$\\'.indexOf(ch) >= 0) o += '\\';
    o += ch;
  }
  return o;
}

function literalRegex(words) {
  return words.map(function (w) { return new RegExp(esc(w), 'g'); });
}

// ---------- 自定义检测函数 ----------

// 1. 三连排比：同句里三个结构相近的短语
function tripleParallel(ctx) {
  const markers = ['有的', '一边', '时而', '先是', '既是', '或是', '一层'];
  const hits = [];
  for (const s of ctx.sentences) {
    let found = '';
    for (const mk of markers) {
      let c = 0, pos = 0, at;
      while ((at = s.text.indexOf(mk, pos)) !== -1) { c++; pos = at + mk.length; }
      if (c >= 3) { found = '“' + mk + '”连用 ' + c + ' 次'; break; }
    }
    if (!found) {
      const clauses = s.text.split(/[，,、]/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (clauses.length >= 3) {
        for (let i = 0; i + 2 < clauses.length; i++) {
          const a = clauses[i], b = clauses[i + 1], c = clauses[i + 2];
          if (a.length >= 2 && b.length >= 2 && c.length >= 2 &&
              a.slice(0, 2) === b.slice(0, 2) && b.slice(0, 2) === c.slice(0, 2)) {
            found = '三个分句同开头“' + a.slice(0, 2) + '”';
            break;
          }
          if (a.length >= 3 && b.length >= 3 && c.length >= 3 &&
              a.slice(-1) === b.slice(-1) && b.slice(-1) === c.slice(-1) &&
              Math.max(a.length, b.length, c.length) - Math.min(a.length, b.length, c.length) <= 4) {
            found = '三个分句同结尾“' + a.slice(-1) + '”且长度相近';
            break;
          }
        }
      }
    }
    if (found) hits.push({ line: s.line, snippet: s.text.slice(0, 60), note: found, hit: s.text });
  }
  return { hits: hits, count: hits.length, detail: hits.length + ' 个句子出现三连结构', triggered: hits.length >= 1 };
}

// 8. 句长均匀：变异系数过低 = 节奏平
function uniformLength(ctx) {
  const lens = ctx.sentences.map(function (s) { return s.text.length; }).filter(function (n) { return n >= 4; });
  if (lens.length < 8) {
    return { hits: [], count: 0, detail: '句子仅 ' + lens.length + ' 句，样本不足（需 ≥8）', triggered: false };
  }
  const mean = lens.reduce(function (a, b) { return a + b; }, 0) / lens.length;
  const variance = lens.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / lens.length;
  const std = Math.sqrt(variance);
  const cv = mean ? std / mean : 0;
  const triggered = cv < 0.25;
  const detail = '句长 ' + lens.length + ' 句，均值 ' + mean.toFixed(1) + '，标准差 ' + std.toFixed(1) +
    '，变异系数 ' + cv.toFixed(2) + '（阈值 <0.25 判为过平）';
  const hits = triggered && ctx.sentences.length
    ? [{ line: ctx.sentences[0].line, snippet: '（全文句长）', note: '节奏过平，缺长短交替', hit: '' }]
    : [];
  return { hits: hits, count: triggered ? 1 : 0, detail: detail, triggered: triggered };
}

// 9. 长句扎堆：超过 40 字的句子占比
function longSentences(ctx) {
  const all = ctx.sentences.filter(function (s) { return s.text.length >= 4; });
  const longs = all.filter(function (s) { return s.text.length > 40; });
  const ratio = all.length ? longs.length / all.length : 0;
  const triggered = all.length >= 5 && ratio > 0.2;
  const hits = longs.map(function (s) {
    return { line: s.line, snippet: s.text.slice(0, 50) + '…', note: s.text.length + ' 字', hit: s.text };
  });
  return {
    hits: hits, count: longs.length,
    detail: '超 40 字 ' + longs.length + '/' + all.length + ' 句（' + (ratio * 100).toFixed(0) + '%，阈值 >20%）',
    triggered: triggered
  };
}

// 10. 五感缺失：只有视觉/心理词，缺听觉嗅觉触觉
function fiveSenses(ctx) {
  const hear = ['听', '声音', '声响', '响', '嘈杂', '寂静', '轰鸣', '低语', '脚步', '沉默', '耳', '铃'];
  const smell = ['香', '臭', '味', '嗅', '芬芳', '腥', '焦', '呛', '烟'];
  const touch = ['冷', '热', '冰', '烫', '摸', '触', '粗糙', '光滑', '湿', '干', '疼', '痒', '压', '温度', '凉', '暖', '刺'];
  const heavy = ['看', '望', '视', '眼', '目光', '色', '觉得', '感到', '心中', '心里', '想', '知道', '明白', '仿佛', '似乎'];
  function countWords(words) {
    let n = 0;
    for (const w of words) n += ctx.text.split(w).length - 1;
    return n;
  }
  const h = countWords(hear), sm = countWords(smell), t = countWords(touch), hv = countWords(heavy);
  const sensory = h + sm + t;
  const triggered = ctx.charCount >= 200 && sensory < 2;
  const hits = triggered
    ? [{ line: 1, snippet: '（全文）', note: '听觉' + h + '/嗅觉' + sm + '/触觉' + t + '，合计 ' + sensory + '；视觉心理词 ' + hv, hit: '' }]
    : [];
  return {
    hits: hits, count: triggered ? 1 : 0,
    detail: '听' + h + '/嗅' + sm + '/触' + t + ' 合计 ' + sensory + '（阈值 <2 且字数 ≥200），视觉心理词 ' + hv,
    triggered: triggered
  };
}

// 11. 重复用词：高频 2-gram top 10（去常见虚词组合）
// 功能字：出现在 2-gram 任何一侧都不算实词，挡掉「是玻」「切都」「样的」这类碎片。
// 只收真正的功能字，不收动词名词——收宽了会把「玻璃」这种实词也误杀。
const STOP_CHARS = new Set(
  '的一是了这那有不他她它你我都和与就也被把很着上下中呢吧吗啊呀哦嘛么之或然而但因为所以如果虽然于从到对让给向往以按照依凭通过才只再又还便即乃且会能要被把'.split('')
);
const STOP_BIGRAM = new Set([
  '我们', '你们', '他们', '她们', '它们', '自己', '没有', '就是', '还是', '这个', '那个',
  '这些', '那些', '一个', '一种', '一切', '一样', '可以', '因为', '所以', '但是', '如果',
  '虽然', '然后', '已经', '正在', '将要', '不是', '而是', '只是', '也是', '这样', '那样',
  '什么', '怎么', '时候', '现在', '开始', '结束', '知道', '感到', '觉得', '似乎', '仿佛',
  '不由', '下意', '轻轻', '缓缓', '深深', '微微', '一丝', '一抹', '眼底', '唇角', '终于',
  '一下', '一点', '一样', '一切', '心中', '心头', '是的', '一种'
]);

function repeatWords(ctx) {
  const runs = ctx.text.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  const counts = new Map();
  for (const run of runs) {
    for (let i = 0; i + 1 < run.length; i++) {
      const g = run.slice(i, i + 2);
      if (STOP_BIGRAM.has(g)) continue;
      if (STOP_CHARS.has(g[0]) || STOP_CHARS.has(g[1])) continue;
      counts.set(g, (counts.get(g) || 0) + 1);
    }
  }
  const top = Array.from(counts.entries()).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 10);
  const max = top.length ? top[0][1] : 0;
  const triggered = max >= 8;
  const hits = top.map(function (e) {
    const w = e[0], c = e[1];
    let ln = 1;
    for (const l of ctx.lines) { if (l.text.indexOf(w) >= 0) { ln = l.no; break; } }
    return { line: ln, snippet: w, note: '出现 ' + c + ' 次', hit: w };
  });
  const summary = top.map(function (e) { return e[0] + '(' + e[1] + ')'; }).join(' ');
  return {
    hits: hits, count: max,
    detail: triggered
      ? '最高频“' + top[0][0] + '”' + max + ' 次（阈值 ≥8）；Top10: ' + summary
      : '最高频 ' + max + ' 次（阈值 ≥8）',
    triggered: triggered
  };
}

// ---------- 规则表 ----------
const RULES = [
  {
    id: 'R1', name: '三连排比', group: '结构',
    desc: '同一句里三个结构相近的短语（同开头/同结尾/同标记词）',
    kind: 'func', fn: tripleParallel, weight: 6, max: 14,
    thresholdText: '一句里出现 ≥1 组三连',
    advice: '删掉其中一个或换成不同结构；真要排比就写出层次递进，别三个平行空转。',
    fix: '砍掉一路，或写成递进'
  },
  {
    id: 'R2', name: '对仗反转', group: '结构',
    desc: '“不是…而是…”“与其说…不如说…”的万能反转句式',
    kind: 'regex',
    regexes: ['不是[^，。！？；]{1,24}[，,]? *而是', '与其说[^，。！？；]{1,24}[，,] *不如说', '与其说是[^，。]{1,24}[，,]不如说是'],
    weight: 5, max: 12, thresholdText: '≥1 处',
    advice: '直接说结论：把“不是A而是B”改成“B”，需要对比时给具体差异，不要套壳。',
    fix: '删掉壳，直接给结论'
  },
  {
    id: 'R3', name: '万能比喻', group: '修辞',
    desc: '如遭雷击/心如刀绞/如坠冰窟/仿佛过了一个世纪等陈词比喻',
    kind: 'literal', words: CLICHE_METAPHOR,
    weight: 5, max: 14, thresholdText: '≥1 处',
    advice: '换成人物独有的、可观察的反应（手抖、后退半步、耳朵发烫），别用现成比喻。',
    fix: '换成具体身体反应'
  },
  {
    id: 'R4', name: '程度副词堆叠', group: '虚词',
    desc: '深深地/缓缓地/轻轻地/微微/不由得/下意识等，按每千字密度判',
    kind: 'literal', words: DEGREE_ADV,
    threshold: { density: 3 }, weight: 7, max: 14, thresholdText: '≥3 处/千字',
    advice: '删掉副词，改用动词本身承载程度；一句最多留一个“微微/缓缓”。',
    fix: '删副词，动词扛程度'
  },
  {
    id: 'R5', name: 'AI高频虚词', group: '虚词',
    desc: '仿佛/似乎/一丝/一抹/刹那间/倏地/眼底/唇角等，按每千字密度判',
    kind: 'literal', words: AI_FUNCTION,
    threshold: { density: 4 }, weight: 7, max: 14, thresholdText: '≥4 处/千字',
    advice: '“仿佛/似乎”改成确定陈述；“一丝/一抹”换成具体量或删掉；眼底唇角改成动作。',
    fix: '改确定陈述，删模糊量词'
  },
  {
    id: 'R6', name: '情绪标签化', group: '情绪',
    desc: '他很愤怒/心中一紧/眼眶微红/感到害怕——直接报情绪名',
    kind: 'regex',
    regexes: EMOTION_TAG.map(esc).concat([
      '(感到|心中|心头|眼底|眼眶|心里)[^，。！？]{0,8}(愤怒|恐惧|害怕|悲伤|绝望|喜悦|惊讶|难过|紧张|欣喜)'
    ]),
    weight: 6, max: 14, thresholdText: '≥1 处',
    advice: '把情绪名换成可观察的身体动作或行为：攥拳、咬唇、把杯子放下、转身走开。',
    fix: '情绪名换成可见动作'
  },
  {
    id: 'R7', name: '正确废话/总结句', group: '收尾',
    desc: '“从那一刻起一切都不一样了”“他终于明白”这类空总结',
    kind: 'literal', words: EMPTY_SUMMARY,
    weight: 7, max: 14, thresholdText: '≥1 处',
    advice: '删掉总结句，让事件自己说话；结尾落在具体画面或动作上，别升华。',
    fix: '删总结，落在具体画面'
  },
  {
    id: 'R8', name: '句长均匀', group: '节奏',
    desc: '句子长度变异系数过低（<0.25）= 节奏平，读着没起伏',
    kind: 'func', fn: uniformLength, weight: 8, max: 10,
    thresholdText: '≥8 句且变异系数 <0.25',
    advice: '在长句之间插短句（三五个字），把一两句拆成断句，制造长短交替。',
    fix: '插短句，打破齐整'
  },
  {
    id: 'R9', name: '长句扎堆', group: '节奏',
    desc: '超过 40 字的句子占比 >20%',
    kind: 'func', fn: longSentences, weight: 7, max: 12,
    thresholdText: '≥5 句且长句占比 >20%',
    advice: '把超长句在逗号处切开，一逗一断；每句只装一个动作或一个意思。',
    fix: '长句切开，一句一意'
  },
  {
    id: 'R10', name: '五感缺失', group: '感官',
    desc: '整篇只有视觉/心理词，缺听觉嗅觉触觉（词表启发式）',
    kind: 'func', fn: fiveSenses, weight: 6, max: 8,
    thresholdText: '字数 ≥200 且非视觉感官词 <2',
    advice: '每段补一处非视觉细节：声音、气味、触感、温度；让读者用身体进场景。',
    fix: '补声音/气味/触感细节'
  },
  {
    id: 'R11', name: '重复用词', group: '用词',
    desc: '高频实词 top 10（2-gram 启发式，已去常见虚词组合）',
    kind: 'func', fn: repeatWords, weight: 5, max: 10,
    thresholdText: '最高频词 ≥8 次',
    advice: '给高频词找近义替换或直白改写；同一词连着出现就删一处或换成指代。',
    fix: '换近义词或删重复'
  }
];

// ---------- 扫描 ----------
function buildCtx(text) {
  const lines = text.split(/\r?\n/).map(function (t, i) { return { no: i + 1, text: t }; });
  const sentences = [];
  for (const l of lines) {
    const parts = l.text.split(/[。！？；!?;]+/);
    for (const p of parts) {
      const s = p.trim();
      if (s.length >= 2) sentences.push({ line: l.no, text: s });
    }
  }
  const chars = (text.match(/[\u4e00-\u9fa5A-Za-z0-9]/g) || []).length;
  return { text: text, lines: lines, sentences: sentences, charCount: chars };
}

function snippet(text, idx, len) {
  const start = Math.max(0, idx - 8);
  const end = Math.min(text.length, idx + len + 8);
  let s = text.slice(start, end).replace(/\s+/g, ' ');
  if (start > 0) s = '…' + s;
  if (end < text.length) s = s + '…';
  return s;
}

function scanRule(rule, ctx) {
  if (rule.kind === 'func') return rule.fn(ctx);
  const regexes = rule.kind === 'literal' ? literalRegex(rule.words) : rule.regexes.map(function (s) { return new RegExp(s, 'g'); });
  // exec 时直接记录 [idx, end) 区间；去重靠区间，不靠 indexOf 反查——
  // 同一个词在一行出现多次时 indexOf 永远返回第一个位置，会把不同次的命中错并成一个。
  const spans = [];
  for (const line of ctx.lines) {
    for (const re of regexes) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line.text)) !== null) {
        spans.push({ line: line.no, idx: m.index, end: m.index + m[0].length,
          snippet: snippet(line.text, m.index, m[0].length), note: '', hit: m[0] });
        if (m[0].length === 0) re.lastIndex++;
      }
    }
  }
  // 去重叠：同一行内多词命中同一段文字时，只留更长/更靠前的那个。
  // 例：“从那一刻起，一切都不一样了”同时命中整句和“一切都不一样了”，只算 1 处；
  // 而“一丝”在同一行出现两次是两个不同区间，都保留。
  const byLine = new Map();
  for (const sp of spans) {
    if (!byLine.has(sp.line)) byLine.set(sp.line, []);
    byLine.get(sp.line).push(sp);
  }
  const hits = [];
  for (const list of byLine.values()) {
    list.sort(function (a, b) {
      return (b.end - b.idx) - (a.end - a.idx) || a.idx - b.idx;
    });
    const taken = [];
    for (const sp of list) {
      const overlap = taken.some(function (t) { return sp.idx < t.en && sp.end > t.s; });
      if (overlap) continue;
      taken.push({ s: sp.idx, en: sp.end });
      hits.push(sp);
    }
  }
  hits.sort(function (a, b) { return a.line - b.line || a.idx - b.idx; });
  let triggered, detail;
  if (rule.threshold && rule.threshold.density) {
    const density = hits.length / ((ctx.charCount || 1) / 1000);
    triggered = density >= rule.threshold.density;
    detail = hits.length + ' 处，密度 ' + density.toFixed(1) + '/千字（阈值 ' + rule.threshold.density + '/千字）';
  } else {
    const min = rule.threshold && rule.threshold.min ? rule.threshold.min : 1;
    triggered = hits.length >= min;
    detail = hits.length + ' 处（阈值 ' + min + ' 处）';
  }
  return { hits: hits, count: hits.length, detail: detail, triggered: triggered };
}

function analyze(ctx) {
  const results = RULES.map(function (rule) {
    const r = scanRule(rule, ctx);
    r.rule = rule;
    r.deduction = r.triggered ? Math.min(rule.max, rule.weight + Math.floor(r.count / 2)) : 0;
    return r;
  });
  let total = 100;
  for (const r of results) total -= r.deduction;
  if (total < 0) total = 0;
  if (total > 100) total = 100;
  return { results: results, score: total };
}

// ---------- 输出 ----------
function usage() {
  console.log('AI 文笔体检器 —— 把“文笔不好”变成带行号、带计数、带改法的清单');
  console.log('');
  console.log('用法:');
  console.log('  node tools/wenbi.js report <文本文件>   完整体检报告');
  console.log('  node tools/wenbi.js quick  <文本文件>   只输出总分和各类计数');
  console.log('  node tools/wenbi.js rules               列出所有病种规则');
  console.log('  node tools/wenbi.js help                本帮助');
  console.log('');
  console.log('分数 0-100，越高越干净。相对路径按 tools/.. 解析，也接受绝对路径。');
}

function printRules() {
  console.log('===== AI 文笔病种规则（' + RULES.length + ' 类）=====');
  for (const r of RULES) {
    console.log('');
    console.log(r.id + ' ' + r.name + ' [' + r.group + ']');
    console.log('  判定: ' + r.desc);
    console.log('  阈值: ' + r.thresholdText);
    console.log('  扣分: 基础 ' + r.weight + '，上限 ' + r.max);
    console.log('  建议: ' + r.advice);
  }
}

function printQuick(a, ctx) {
  console.log('总分: ' + a.score + '/100');
  for (const r of a.results) {
    console.log(r.rule.id + ' ' + r.rule.name + ': ' + r.count + (r.triggered ? '  [病]' : '  [-]'));
  }
  console.log('字数: ' + ctx.charCount + '，句子: ' + ctx.sentences.length);
}

function printReport(a, ctx, file) {
  console.log('===== AI 文笔体检报告 =====');
  console.log('文件: ' + file);
  console.log('字数: ' + ctx.charCount + '，句子: ' + ctx.sentences.length);
  console.log('总分: ' + a.score + '/100  （越高越干净）');
  console.log('');
  const sick = a.results.filter(function (r) { return r.triggered; });
  if (sick.length === 0) {
    console.log('未发现明显 AI 文笔特征。');
    console.log('');
  } else {
    console.log('---- 各病种命中 ----');
    for (const r of a.results) {
      console.log('');
      console.log('[' + r.rule.id + '] ' + r.rule.name + ': ' + r.count + ' 处' + (r.triggered ? '（判为病，扣 ' + r.deduction + '）' : '（未达阈值，仅记录）'));
      console.log('  ' + r.detail);
      const shown = r.hits.slice(0, 8);
      for (const h of shown) {
        console.log('  行' + h.line + ' | ' + r.rule.name + ' | ' + h.snippet + ' | 建议: ' + (h.note ? h.note + '；' : '') + r.rule.fix);
      }
      if (r.hits.length > shown.length) console.log('  …另有 ' + (r.hits.length - shown.length) + ' 处省略');
    }
    console.log('');
    console.log('---- 最该先改的三项 ----');
    const top = sick.slice().sort(function (x, y) { return y.deduction - x.deduction; }).slice(0, 3);
    for (let i = 0; i < top.length; i++) {
      console.log((i + 1) + '. ' + top[i].rule.name + '（-' + top[i].deduction + '）: ' + top[i].rule.fix + '。' + top[i].rule.advice);
    }
    console.log('');
  }
  console.log('（规则见: node tools/wenbi.js rules）');
}

// ---------- 入口 ----------
function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === 'help' || cmd === '-h' || cmd === '--help') { usage(); return; }
  if (cmd === 'rules') { printRules(); return; }
  if (cmd !== 'report' && cmd !== 'quick') {
    console.log('未知命令: ' + cmd);
    usage();
    process.exitCode = 1;
    return;
  }
  const raw = args[1];
  if (!raw) {
    console.log('缺少文件路径。用法: node tools/wenbi.js ' + cmd + ' <文本文件>');
    process.exitCode = 1;
    return;
  }
  const full = path.isAbsolute(raw) ? raw : path.resolve(ROOT, raw);
  let text;
  try {
    if (!fs.existsSync(full)) { console.log('文件不存在: ' + full); process.exitCode = 1; return; }
    if (!fs.statSync(full).isFile()) { console.log('不是文件: ' + full); process.exitCode = 1; return; }
    text = fs.readFileSync(full, 'utf8');
  } catch (e) {
    console.log('读取文件失败: ' + e.message);
    process.exitCode = 1;
    return;
  }
  if (!text || !text.trim()) { console.log('文件为空: ' + full); process.exitCode = 1; return; }
  const ctx = buildCtx(text);
  const a = analyze(ctx);
  if (cmd === 'quick') printQuick(a, ctx);
  else printReport(a, ctx, full);
}

try {
  main();
} catch (e) {
  console.log('体检器出错（已拦截，未抛栈）: ' + e.message);
  process.exitCode = 1;
}
