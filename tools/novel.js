// tools/novel.js —— 长篇小说连续性台账 CLI
//
// 一本小说 = 一个项目，目录 notes/长篇/<书名>/
// .novel.json 是唯一可信源；6 个 md 只是可重建投影，变动后幂等覆盖。
//
// 用法：
//   node tools/novel.js init <书名>                  建项目（已存在则拒绝）
//   node tools/novel.js list                        列出所有项目
//   node tools/novel.js status <书名>               卷/章/字数/伏笔/暗线/人物欲望
//   node tools/novel.js fact add <书名> <事实文本>   追加已发生事实
//   node tools/novel.js fact list <书名>
//   node tools/novel.js seed add <书名> <伏笔内容>   新增伏笔（待埋）
//   node tools/novel.js seed plant <书名> <id> <章号>
//   node tools/novel.js seed pay <书名> <id> <章号>
//   node tools/novel.js seed list <书名>
//   node tools/novel.js chapter add <书名> <章号> <标题> <字数>
//   node tools/novel.js chapter list <书名>
//   node tools/novel.js char add <书名> <姓名> <欲望> <信息掌握>
//   node tools/novel.js char list <书名>
//   node tools/novel.js check <书名>                断档/未收伏笔/可否开新卷
//   node tools/novel.js help
//
// 纯 Node.js、CommonJS、零依赖；输出为纯文本中文。

const fs = require('fs');
const path = require('path');

const ROOT = __dirname + path.sep + '..';
const NOVELS_DIR = path.join(ROOT, 'notes', '长篇');
const JSON_FILE = '.novel.json';
const MD_NAMES = [
  '00-总纲.md', '01-卷纲.md', '02-人物表.md',
  '03-伏笔台账.md', '04-事实台账.md', '05-章节索引.md'
];
const HDR = '<!-- 本文件由 .novel.json 自动生成，改动请走 node tools/novel.js -->\n\n';

function now() { return new Date().toISOString(); }
function ok(m) { console.log('OK  ' + m); }
function bad(m) { console.log('错误：' + m); }
function line(m) { console.log(m); }

function dirOf(name) { return path.join(NOVELS_DIR, name); }
function fileOf(name) { return path.join(dirOf(name), JSON_FILE); }

function need(v, label) {
  if (v === undefined || v === null || String(v).trim() === '') { bad('缺少参数：' + label); return false; }
  return true;
}
function load(name) {
  const f = fileOf(name);
  if (!fs.existsSync(f)) { bad('项目不存在：' + name + '（先运行 init）'); return null; }
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
  catch (e) { bad('项目数据损坏：' + name); return null; }
}
function atomicWrite(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}
function save(name, data) {
  data.updatedAt = now();
  atomicWrite(fileOf(name), JSON.stringify(data, null, 2) + '\n');
  rebuildAll(name, data);
}
function nextId(list, prefix) {
  let max = 0;
  for (const x of list) {
    const m = /(\d+)$/.exec(String(x.id || ''));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return prefix + String(max + 1).padStart(3, '0');
}
function seedState(s) {
  if (s.status === 'paid') return '已回收';
  if (s.status === 'planted') return '已埋';
  return '待埋';
}
function counts(d) {
  const total = d.seeds.length;
  const paid = d.seeds.filter(function (s) { return s.status === 'paid'; }).length;
  const planted = d.seeds.filter(function (s) { return s.status === 'planted'; }).length;
  const pending = total - paid - planted;
  const words = d.chapters.reduce(function (a, c) { return a + (Number(c.words) || 0); }, 0);
  return { total: total, paid: paid, planted: planted, pending: pending, words: words };
}

function syncWrite(name, file, body) {
  atomicWrite(path.join(dirOf(name), file), HDR + body);
}
function rebuildAll(name, d) {
  const c = counts(d);
  let s = '# ' + d.name + ' · 总纲\n\n';
  s += '- 创建：' + d.createdAt + '\n- 更新：' + d.updatedAt + '\n';
  s += '- 卷数：' + d.volumes.length + '　章数：' + d.chapters.length + '　总字数：' + c.words + '\n';
  s += '- 伏笔：未收 ' + (c.total - c.paid) + ' / 已收 ' + c.paid + '\n';
  s += '- 事实：' + d.facts.length + ' 条　人物：' + d.chars.length + ' 位\n\n';
  s += '## 一句话简介\n（待补）\n';
  syncWrite(name, MD_NAMES[0], s);

  s = '# ' + d.name + ' · 卷纲\n\n卷数：' + d.volumes.length + '\n\n';
  if (d.volumes.length) {
    s += '| 卷 | 标题 | 章范围 |\n|---|---|---|\n';
    d.volumes.forEach(function (v, i) { s += '| ' + (i + 1) + ' | ' + (v.title || '') + ' | ' + (v.range || '') + ' |\n'; });
  } else {
    s += '（暂未分卷）\n';
  }
  syncWrite(name, MD_NAMES[1], s);

  s = '# ' + d.name + ' · 人物表\n\n| 姓名 | 欲望 | 信息掌握 | 更新时间 |\n|---|---|---|---|\n';
  d.chars.forEach(function (x) { s += '| ' + x.name + ' | ' + x.desire + ' | ' + x.knowledge + ' | ' + x.updatedAt + ' |\n'; });
  if (!d.chars.length) s += '| （暂无） | | | |\n';
  syncWrite(name, MD_NAMES[2], s);

  s = '# ' + d.name + ' · 伏笔台账\n\n| ID | 内容 | 状态 | 埋于 | 收于 | 记录时间 |\n|---|---|---|---|---|---|\n';
  d.seeds.forEach(function (x) { s += '| ' + x.id + ' | ' + x.content + ' | ' + seedState(x) + ' | ' + (x.plantedAt != null ? x.plantedAt : '-') + ' | ' + (x.paidAt != null ? x.paidAt : '-') + ' | ' + x.at + ' |\n'; });
  if (!d.seeds.length) s += '| （暂无） | | | | | |\n';
  syncWrite(name, MD_NAMES[3], s);

  s = '# ' + d.name + ' · 事实台账\n\n| ID | 事实 | 记录时间 |\n|---|---|---|\n';
  d.facts.forEach(function (x) { s += '| ' + x.id + ' | ' + x.text + ' | ' + x.at + ' |\n'; });
  if (!d.facts.length) s += '| （暂无） | | |\n';
  syncWrite(name, MD_NAMES[4], s);

  s = '# ' + d.name + ' · 章节索引\n\n| 章号 | 标题 | 字数 |\n|---|---|---|\n';
  d.chapters.slice().sort(function (a, b) { return a.no - b.no; }).forEach(function (x) { s += '| ' + x.no + ' | ' + x.title + ' | ' + x.words + ' |\n'; });
  if (!d.chapters.length) s += '| （暂无） | | |\n';
  s += '\n合计：' + d.chapters.length + ' 章 / ' + c.words + ' 字\n';
  syncWrite(name, MD_NAMES[5], s);
}

function cmdInit(name) {
  if (!need(name, '书名')) return;
  const dir = dirOf(name);
  if (fs.existsSync(dir)) { bad('项目已存在，拒绝覆盖：' + name); return; }
  fs.mkdirSync(path.join(dir, '正文'), { recursive: true });
  const data = { name: name, createdAt: now(), updatedAt: now(), volumes: [], facts: [], seeds: [], chapters: [], chars: [] };
  atomicWrite(fileOf(name), JSON.stringify(data, null, 2) + '\n');
  rebuildAll(name, data);
  ok('已建项目 ' + name + '（' + dir + '）');
}

function cmdList() {
  let dirs = [];
  try { dirs = fs.readdirSync(NOVELS_DIR, { withFileTypes: true }).filter(function (e) { return e.isDirectory(); }); }
  catch (e) { line('尚无项目目录：' + NOVELS_DIR); return; }
  const rows = [];
  for (const e of dirs) {
    const f = path.join(NOVELS_DIR, e.name, JSON_FILE);
    if (!fs.existsSync(f)) continue;
    try {
      const d = JSON.parse(fs.readFileSync(f, 'utf8'));
      const c = counts(d);
      rows.push([d.name || e.name, d.chapters.length, c.words, c.total - c.paid]);
    } catch (x) { /* 跳过损坏项目 */ }
  }
  if (!rows.length) { line('尚无项目（先运行 init <书名>）。'); return; }
  line('书名 | 章数 | 总字数 | 未收伏笔');
  rows.forEach(function (r) { line(r[0] + ' | ' + r[1] + ' | ' + r[2] + ' | ' + r[3]); });
  line('共 ' + rows.length + ' 个项目。');
}

function cmdStatus(name) {
  if (!need(name, '书名')) return;
  const d = load(name); if (!d) return;
  const c = counts(d);
  line('== 状态：' + d.name + ' ==');
  line('卷数：' + d.volumes.length + '　章数：' + d.chapters.length + '　总字数：' + c.words);
  line('伏笔：未收 ' + (c.total - c.paid) + ' / 已收 ' + c.paid + '（待埋 ' + c.pending + '、已埋 ' + c.planted + '）');
  line('暗线露光：' + (c.planted + c.paid) + '/' + c.total + '（已埋含已收 / 总数）');
  line('在场人物欲望：');
  if (!d.chars.length) line('  （暂无人物）');
  d.chars.forEach(function (x) { line('  ' + x.name + ' — ' + x.desire + '（掌握：' + x.knowledge + '）'); });
}

function cmdFact(args) {
  const sub = args[1], name = args[2];
  if (!need(name, '书名')) return;
  const d = load(name); if (!d) return;
  if (sub === 'add') {
    const text = args.slice(3).join(' ');
    if (!need(text, '事实文本')) return;
    const id = nextId(d.facts, 'F');
    d.facts.push({ id: id, text: text, at: now() });
    save(name, d);
    ok('已加事实 ' + id + '：' + text);
  } else if (sub === 'list') {
    line('== 事实台账：' + d.name + '（' + d.facts.length + ' 条）==');
    if (!d.facts.length) line('（暂无）');
    d.facts.forEach(function (x) { line(x.id + '  ' + x.text + '  [' + x.at + ']'); });
  } else { bad('用法：fact add <书名> <事实文本> | fact list <书名>'); }
}

function cmdSeed(args) {
  const sub = args[1], name = args[2];
  if (!need(name, '书名')) return;
  const d = load(name); if (!d) return;
  if (sub === 'add') {
    const content = args.slice(3).join(' ');
    if (!need(content, '伏笔内容')) return;
    const id = nextId(d.seeds, 'S');
    d.seeds.push({ id: id, content: content, status: 'pending', plantedAt: null, paidAt: null, at: now() });
    save(name, d);
    ok('已加伏笔 ' + id + '（待埋）：' + content);
  } else if (sub === 'plant' || sub === 'pay') {
    const id = args[3], ch = natural(args[4]);
    if (!need(id, '伏笔 id')) return;
    if (!Number.isInteger(ch) || ch < 1) { bad('章号须为正整数：' + args[4]); return; }
    const s = d.seeds.find(function (x) { return x.id.toLowerCase() === String(id).toLowerCase(); });
    if (!s) { bad('伏笔不存在：' + id + '（用 seed list 查看）'); return; }
    if (sub === 'plant') {
      if (s.paidAt != null) { bad('已回收的伏笔不能重新标为已埋'); return; }
      s.status = 'planted'; s.plantedAt = ch;
      ok('伏笔 ' + s.id + ' 已埋于第 ' + ch + ' 章');
    } else {
      if (s.plantedAt != null && ch < s.plantedAt) { bad('回收章不能早于埋设章'); return; }
      s.status = 'paid'; s.paidAt = ch;
      if (s.plantedAt == null) s.plantedAt = ch;
      ok('伏笔 ' + s.id + ' 已收于第 ' + ch + ' 章');
    }
    save(name, d);
  } else if (sub === 'list') {
    line('== 伏笔台账：' + d.name + ' ==');
    if (!d.seeds.length) line('（暂无）');
    d.seeds.forEach(function (x) { line(x.id + ' [' + seedState(x) + ']  埋:' + (x.plantedAt != null ? x.plantedAt : '-') + ' 收:' + (x.paidAt != null ? x.paidAt : '-') + '  ' + x.content); });
  } else { bad('用法：seed add <书名> <内容> | seed plant <书名> <id> <章号> | seed pay <书名> <id> <章号> | seed list <书名>'); }
}

function natural(value) {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : NaN;
}

function cmdChapter(args) {
  const sub = args[1], name = args[2];
  if (!need(name, '书名')) return;
  const d = load(name); if (!d) return;
  if (sub === 'add') {
    const no = natural(args[3]);
    const words = natural(args[args.length - 1]);
    const title = args.slice(4, -1).join(' ');
    if (!Number.isInteger(no) || no < 1) { bad('章号须为正整数：' + args[3]); return; }
    if (!Number.isInteger(words) || words < 0) { bad('字数须为非负整数：' + args[args.length - 1]); return; }
    if (!need(title, '标题')) return;
    if (d.chapters.some(function (x) { return x.no === no; })) { bad('章号已存在：' + no); return; }
    d.chapters.push({ no: no, title: title, words: words, at: now() });
    save(name, d);
    ok('已登记第 ' + no + ' 章《' + title + '》' + words + ' 字');
  } else if (sub === 'list') {
    const c = counts(d);
    line('== 章节索引：' + d.name + '（' + d.chapters.length + ' 章 / ' + c.words + ' 字）==');
    if (!d.chapters.length) line('（暂无）');
    d.chapters.slice().sort(function (a, b) { return a.no - b.no; }).forEach(function (x) { line('第' + x.no + '章  ' + x.title + '  ' + x.words + ' 字'); });
  } else { bad('用法：chapter add <书名> <章号> <标题> <字数> | chapter list <书名>'); }
}

function cmdChar(args) {
  const sub = args[1], name = args[2];
  if (!need(name, '书名')) return;
  const d = load(name); if (!d) return;
  if (sub === 'add') {
    if (args.length < 6) { bad('用法：char add <书名> <姓名> <欲望> <信息掌握>'); return; }
    const pname = args[3];
    const knowledge = args[args.length - 1];
    const desire = args.slice(4, -1).join(' ');
    if (!need(pname, '姓名')) return;
    if (!need(desire, '欲望')) return;
    if (!need(knowledge, '信息掌握')) return;
    const old = d.chars.find(function (x) { return x.name === pname; });
    if (old) { old.desire = desire; old.knowledge = knowledge; old.updatedAt = now(); ok('已更新人物 ' + pname); }
    else { d.chars.push({ name: pname, desire: desire, knowledge: knowledge, updatedAt: now() }); ok('已添加人物 ' + pname); }
    save(name, d);
  } else if (sub === 'list') {
    line('== 人物表：' + d.name + '（' + d.chars.length + ' 位）==');
    if (!d.chars.length) line('（暂无）');
    d.chars.forEach(function (x) { line(x.name + ' — 欲望：' + x.desire + '；掌握：' + x.knowledge + '  [' + x.updatedAt + ']'); });
  } else { bad('用法：char add <书名> <姓名> <欲望> <信息掌握> | char list <书名>'); }
}

function cmdCheck(name) {
  if (!need(name, '书名')) return;
  const d = load(name); if (!d) return;
  const c = counts(d);
  line('== 自检：' + d.name + ' ==');
  const nos = d.chapters.map(function (x) { return x.no; }).sort(function (a, b) { return a - b; });
  if (!nos.length) {
    line('章号连续性：尚无章节');
  } else {
    const gaps = [];
    let start = 1;
    for (const no of nos) {
      if (no > start) gaps.push(no === start + 1 ? String(start) : start + '–' + (no - 1));
      start = no + 1;
    }
    line('章号连续性：' + (gaps.length ? '断档，缺 ' + gaps.join(',') : '连续（' + nos[0] + '..' + nos[nos.length - 1] + '）'));
  }
  line('事实条数：' + d.facts.length);
  const open = d.seeds.filter(function (x) { return x.status !== 'paid'; });
  line('未收伏笔（' + open.length + '）：');
  if (!open.length) line('  （无）');
  open.forEach(function (x) { line('  ' + x.id + ' [' + seedState(x) + '] ' + x.content); });
  line('开新卷：');
  if (!d.chapters.length) line('  尚无章节，先写正文。');
  else if (open.length) line('  仍有 ' + open.length + ' 条伏笔未收，建议先收束再开新卷。');
  else line('  伏笔已全部回收，可考虑开新卷。');
}

function help() {
  line('长篇连续性台账 CLI（.novel.json 为唯一可信源，md 为可重建投影）');
  line('  init <书名>                             建项目，已存在则拒绝');
  line('  list                                    列出所有项目：书名/章数/字数/未收伏笔');
  line('  status <书名>                           卷/章/字数/伏笔/暗线露光/人物欲望');
  line('  fact add <书名> <事实文本>              追加已发生事实');
  line('  fact list <书名>');
  line('  seed add <书名> <伏笔内容>              新增伏笔（待埋）');
  line('  seed plant <书名> <id> <章号>           标记埋于某章');
  line('  seed pay <书名> <id> <章号>             标记收于某章');
  line('  seed list <书名>');
  line('  chapter add <书名> <章号> <标题> <字数>');
  line('  chapter list <书名>');
  line('  char add <书名> <姓名> <欲望> <信息掌握>');
  line('  char list <书名>');
  line('  check <书名>                            断档/未收伏笔/可否开新卷');
  line('  help');
}

function main() {
  const a = process.argv.slice(2);
  const cmd = a[0];
  try {
    if (!cmd || cmd === 'help' || cmd === '-h') { help(); return; }
    switch (cmd) {
      case 'init': cmdInit(a[1]); break;
      case 'list': cmdList(); break;
      case 'status': cmdStatus(a[1]); break;
      case 'fact': cmdFact(a); break;
      case 'seed': cmdSeed(a); break;
      case 'chapter': cmdChapter(a); break;
      case 'char': cmdChar(a); break;
      case 'check': cmdCheck(a[1]); break;
      default: bad('未知命令：' + cmd + '（用 help 查看用法）');
    }
  } catch (e) {
    bad('操作失败：' + (e && e.message ? e.message : '未知错误'));
  }
}
main();