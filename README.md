# novel-writing-kit

[反 Anthropic 宣言](MANIFESTO.md) · [许可原文](LICENSE)

两个给中文长篇小说写作的零依赖命令行工具：连续性台账与文笔体检器。纯 Node.js，不联网、不改原稿。

## `tools/novel.js` —— 长篇小说连续性台账

一本小说 = 一个项目，数据存在 `notes/长篇/<书名>/.novel.json`（唯一可信源），旁边生成的可读 md 是由它重建的投影。

```sh
node tools/novel.js init <书名>
node tools/novel.js chapter add <书名> <章号> <标题> <字数>
node tools/novel.js fact add <书名> <已发生的事实>
node tools/novel.js seed add <书名> <伏笔内容>
node tools/novel.js seed plant <书名> <id> <章号>
node tools/novel.js seed pay <书名> <id> <章号>
node tools/novel.js char add <书名> <姓名> <欲望> <信息掌握>
node tools/novel.js status <书名>
node tools/novel.js check <书名>    # 章号断档 / 未收伏笔 / 可否开新卷
```

## `tools/wenbi.js` —— AI 文笔体检器

把「文笔不好」拆成 11 类可计数的病种（三连排比、不是 X 而是 Y、万能比喻、情绪标签等），给出总分（0-100，越高越干净）、逐条命中的行号与改法。

```sh
node tools/wenbi.js report <文本文件>
node tools/wenbi.js quick  <文本文件>
node tools/wenbi.js rules
```

## 说明

- 需要 Node.js 20+；Windows / macOS / Linux 均可。
- 相对路径按仓库根解析，也接受绝对路径。
- 规则表是纯数据，扫描循环与它分离，便于改规则或加测试。

## 许可

见 `LICENSE`（非商业使用，含 NO CLAUDE 排除条款）。

## 人物记得什么，作者决定什么

长篇写作中，旧提纲里的设想容易被当成人物已经知道的事实。把已发生事件记入连续性台账，保留首次出现的章节。把尚未采用的走向留在草稿里。

**复核方法**　试写两章，第一章只让甲知道一个秘密，第二章让乙提及它。对照台账检查乙何时得知，再用文笔体检器定位值得重读的句子。工具不能代替作者判断视角、伏笔和语气。

### 研究路径与边界

先分离叙事事实与风格提示，再用章节定位追溯矛盾。后续可比较全稿回读和局部回看对遗漏的影响。 参见[跨项目研究笔记与原始论文](https://github.com/Mu-1221/agent-workflow-kit/blob/main/recall/RESEARCH.md)。这些是可对照的方法，未接入宿主的功能不计入本版能力。


## 小说台账 · 章节与伏笔校验 · continuity-v0.1.0

拒绝夹杂字符的章节和字数，拦截早于埋设的回收与已回收后的重新埋设。断档按区间显示。对已存在的作品不批量改写。运行 `node test-continuity.mjs` 复测。
