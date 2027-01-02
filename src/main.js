/*
 * 批注标记 v2.1.1
 * ---------------------------------------------------------------
 * 一套把「读书批注」落到 Markdown 上的工具：11 个行内符号 + 块级批注 + 批语。
 *
 * 设计要点
 * 1. 符号表是唯一真相（DEFS / LEGEND）：命令、图例、统计全部从它派生，
 *    加一个符号只需在 DEFS 里加一行。
 * 2. 样式不在 CSS 片段里，随插件 styles.css 加载；大小、粗细、颜色
 *    通过 CSS 变量 + 设置面板调，不写死。
 * 3. 命令 id 与 1.0 版完全一致（anno-marks:mark-x 等），
 *    所以已有的 hotkeys.json 键位不用重绑。
 * 4. 跨段选区按空行切段、逐段包裹，空行不受污染。
 */

const {
  Plugin,
  Menu,
  Notice,
  Modal,
  Setting,
  PluginSettingTab,
} = require("obsidian");

/* ── 1. 符号表 ──────────────────────────────────────────── */

const DEFS = [
  { id: "u", glyph: "——", name: "单横线·重要", meaning: "这句话重要", prefix: "<u>", suffix: "</u>" },
  { id: "d", glyph: "══", name: "双横线·全书核心", meaning: "全书核心", prefix: '<span class="mk-d">', suffix: "</span>" },
  { id: "w", glyph: "～～", name: "波浪线·待定", meaning: "有点意思但不确定", prefix: '<span class="mk-w">', suffix: "</span>" },
  { id: "b", glyph: "□", name: "方框·词条", meaning: "书名、术语", prefix: '<span class="mk-b">', suffix: "</span>" },
  { id: "c", glyph: "○", name: "圆圈·概念", meaning: "关键概念、人名、数字", prefix: '<span class="mk-c">', suffix: "</span>" },
  { id: "t", glyph: "△", name: "三角·重中之重", meaning: "重中之重", prefix: '<span class="mk-t">', suffix: "</span>" },
  { id: "q", glyph: "?", name: "问号·存疑", meaning: "不同意、没看懂", prefix: '<span class="mk-q">', suffix: "</span>" },
  { id: "e", glyph: "!", name: "感叹·惊喜", meaning: "第一次见的说法", prefix: '<span class="mk-e">', suffix: "</span>" },
  { id: "x", glyph: "×", name: "叉·否定", meaning: "明确否定", prefix: '<span class="mk-x">', suffix: "</span>" },
  { id: "v", glyph: "✓", name: "勾·肯定", meaning: "明确肯定", prefix: '<span class="mk-v">', suffix: "</span>" },
];

/* 图例：插入到笔记里的一行行纯文本（不用表格）。不写键位——
   默认热键只在少数几条命令上，其余由用户自己绑，写死会变成假话。 */
const LEGEND = [
  ["——", "这句话重要"],
  ["══", "全书核心"],
  ["～～", "有点意思但不确定"],
  ["□", "书名、术语"],
  ["○", "关键概念、人名、数字"],
  ["△", "重中之重"],
  ["?", "不同意、没看懂"],
  ["!", "第一次见的说法"],
  ["▤", "大段故事、案例"],
  ["×", "明确否定"],
  ["✓", "明确肯定"],
  ["●", "红色字｜重点"],
];

/* 默认键位：只给两条不撞 Obsidian 原生功能的命令。
 * 官方插件指南建议不要给命令设默认热键（会与用户已有键位、其他插件冲突），
 * 所以十个符号一律不设，由用户在 设置 → 快捷键 里自己绑。 */
const HOTKEYS = {
  "block-case": ["Mod", "9"],
  "fleur-comment": ["Mod", "0"],
};

function hotkeyOf(id) {
  const h = HOTKEYS[id];
  return h ? [{ modifiers: [h[0]], key: h[1] }] : undefined;
}

/* 线型互斥组：单横线 / 双横线 / 波浪线 同时只保留一种 */
const LINE_IDS = new Set(["u", "d", "w"]);

/* 单行的 Markdown 结构前缀：列表、任务框、引用、标题。
   包裹行内标记时必须留在前缀之后，否则整行会失去列表/引用结构。 */
const STRUCT_PREFIX_RE =
  /^(\s*(?:#{1,6}[ \t]+|>{1,}[ \t]?|(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?))?([\s\S]*?)( {2,}|\\)?$/;

const EXTRA_WRAPPERS = [
  { id: "strong", prefix: "<strong>", suffix: "</strong>" },
  { id: "hl-red", prefix: '<span class="mk-hl-red">', suffix: "</span>" },
];

const ALL_WRAPPERS = DEFS.concat(EXTRA_WRAPPERS);
const WRAPPER_BY_ID = Object.fromEntries(ALL_WRAPPERS.map((w) => [w.id, w]));

/* ── 2. 行内包裹层算法 ──────────────────────────────────── */

/*
 * 实时预览不会在 HTML 标签内部解析 **加粗**、==🔴红==，
 * 会把星号、等号原样显示。所以「先加粗/红，再套线型」时把这两种
 * Markdown 标记转成等价 HTML，使整段嵌套都是 HTML。
 * 故意不转普通 ==黄高亮==：那可能是 Fleur 批注的锚点（==…==%%批语%%），
 * 转成 span 会断开批注关联。
 */
function flattenStack(text) {
  return text
    .replace(/==🔴([\s\S]*?)==/g, '<span class="mk-hl-red">$1</span>')
    .replace(/\*\*([^\n*]+?)\*\*/g, "<strong>$1</strong>");
}

function matchWrapper(body) {
  return (
    ALL_WRAPPERS.find(
      (w) =>
        body.length > w.prefix.length + w.suffix.length &&
        body.startsWith(w.prefix) &&
        body.endsWith(w.suffix)
    ) || null
  );
}

/* 从外到内剥掉本插件生成的整段包裹层，返回 id 顺序与最内层正文 */
function peelWrappers(body) {
  const ids = [];
  let cur = body;
  for (let i = 0; i < 20; i++) {
    const w = matchWrapper(cur);
    if (!w) break;
    ids.push(w.id);
    cur = cur.slice(w.prefix.length, cur.length - w.suffix.length);
  }
  return { ids, inner: cur };
}

function wrapById(id, text) {
  const w = WRAPPER_BY_ID[id];
  return w.prefix + text + w.suffix;
}

/* 识别整段外层的 Markdown 加粗 / 红高亮，便于和 HTML 层一起剥除 */
function matchMarkdownLayer(body) {
  let m = body.match(/^\*\*([^*\n]+?)\*\*$/);
  if (m) return { id: "strong", inner: m[1] };
  m = body.match(/^==🔴([\s\S]*?)==$/);
  if (m) return { id: "hl-red", inner: m[1] };
  return null;
}

function peelLayers(body) {
  const ids = [];
  let cur = body;
  for (let i = 0; i < 20; i++) {
    const html = matchWrapper(cur);
    if (html) {
      ids.push(html.id);
      cur = cur.slice(html.prefix.length, cur.length - html.suffix.length);
      continue;
    }
    const md = matchMarkdownLayer(cur);
    if (md) {
      ids.push(md.id);
      cur = md.inner;
      continue;
    }
    break;
  }
  return { ids, inner: cur };
}

/* 加粗 / 红底开关：无论先后顺序，统一成 HTML 嵌套 */
function toggleInlineLayer(text, id) {
  const parts = text.split(/\n{2,}/);
  const out = parts.map((raw) => {
    const body = raw.replace(/^[ \t]+|[ \t]+$/g, "");
    if (!body) return raw;
    const { ids, inner } = peelLayers(body);
    const kept = ids.includes(id) ? ids.filter((x) => x !== id) : ids.concat(id);
    let content = flattenStack(inner);
    for (let i = kept.length - 1; i >= 0; i--) content = wrapById(kept[i], content);
    return content;
  });
  return out.join("\n\n");
}

/* 解析光标前的标签栈，判断光标是否落在批注层内 */
function activeWrapperIds(prefix) {
  const tokenRe = /<u>|<\/u>|<strong>|<\/strong>|<span class="mk-[a-z-]+">|<\/span>/g;
  const stack = [];
  let m;
  const popLast = (id) => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i] === id) {
        stack.splice(i, 1);
        return;
      }
    }
  };
  while ((m = tokenRe.exec(prefix))) {
    const tok = m[0];
    if (tok === "<u>") stack.push("u");
    else if (tok === "</u>") popLast("u");
    else if (tok === "<strong>") stack.push("strong");
    else if (tok === "</strong>") popLast("strong");
    else if (tok.startsWith('<span class="mk-hl-red"')) stack.push("hl-red");
    else if (tok.startsWith('<span class="mk-')) {
      const cls = tok.match(/mk-([a-z-]+)/);
      stack.push(cls ? cls[1] : "span");
    } else if (tok === "</span>") {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i] !== "strong") {
          stack.splice(i, 1);
          break;
        }
      }
    }
  }
  return stack;
}

function selectionInAnnotation(editor, sel) {
  if (/<u>|<strong>|class="mk-/.test(sel)) return true;
  try {
    const from = editor.getCursor("from");
    if (from && typeof editor.getLine === "function") {
      const line = editor.getLine(from.line) || "";
      const active = activeWrapperIds(line.slice(0, from.ch));
      return active.some((id) => id !== "strong" && id !== "hl-red");
    }
  } catch (e) {
    return /mk-|<u>/.test(sel);
  }
  return false;
}

/* 单个符号：套上 / 再按一次剥掉 / 线型互斥切换 */
function transform(text, def) {
  const parts = text.split(/\n{2,}/);
  const out = parts.map((raw) => {
    const body = raw.replace(/^[ \t]+|[ \t]+$/g, "");
    if (!body) return raw;

    if (LINE_IDS.has(def.id)) {
      const { ids, inner } = peelWrappers(body);
      const outerLine = ids.find((id) => LINE_IDS.has(id));
      const keepIds = ids.filter((id) => !LINE_IDS.has(id));
      const addLine = outerLine !== def.id;
      /* 单回车分行（无空行）也要逐行包裹：一个 HTML 标签跨多行时，
         渲染器会把换行折叠成空格，几个步骤就糊成一段。 */
      const lines = inner.split("\n").map((rawLine) => {
        if (!rawLine.trim()) return rawLine;
        const m = rawLine.match(STRUCT_PREFIX_RE);
        const lead = m && m[1] ? m[1] : "";
        const text0 = m ? m[2] : rawLine;
        const hardBreak = m && m[3] ? m[3] : "";
        let content = flattenStack(text0);
        if (addLine) content = def.prefix + content + def.suffix;
        for (let i = keepIds.length - 1; i >= 0; i--) {
          content = wrapById(keepIds[i], content);
        }
        return lead + content + hardBreak;
      });
      return lines.join("\n");
    }

    if (
      body.length > def.prefix.length + def.suffix.length &&
      body.startsWith(def.prefix) &&
      body.endsWith(def.suffix)
    ) {
      return body.slice(def.prefix.length, body.length - def.suffix.length);
    }
    return def.prefix + flattenStack(body) + def.suffix;
  });
  return out.join("\n\n");
}

/* 去掉选区里所有批注包裹层（含加粗/红底转换层） */
function stripMarks(text) {
  return text
    .replace(/<span class="mk-[a-z-]+">/g, "")
    .replace(/<\/span>/g, "")
    .replace(/<\/?u>/g, "")
    .replace(/<\/?strong>/g, "");
}

function replaceKeepSelection(editor, next) {
  const from = editor.getCursor("from");
  const startOffset = editor.posToOffset(from);
  editor.replaceSelection(next);
  const endPos = editor.offsetToPos(startOffset + next.length);
  editor.setSelection(from, endPos);
}

/* 案例块：包裹 / 还原（跨段故事、案例用这一种，可折叠、跨段无痕） */
function toggleCallout(text) {
  const lines = text.split("\n");
  const first = lines[0] || "";
  if (/^>\s*\[!example\]/.test(first)) {
    const body = lines.slice(1).map((l) => l.replace(/^>\s?/, ""));
    while (body.length && body[0].trim() === "") body.shift();
    while (body.length && body[body.length - 1].trim() === "") body.pop();
    return body.join("\n");
  }
  const head = "> [!example] 案例";
  const body = lines.map((l) => (l.trim() ? "> " + l : ">"));
  return head + "\n>\n" + body.join("\n");
}

/* ── 3. 设置 ────────────────────────────────────────────── */

const DEFAULT_SETTINGS = {
  scale: 1,
  underline: true,
  circleWidth: 3,
  boxWidth: 3,
  xColor: "#c0392b",
  vFollowText: true,
  vColor: "#1f6f43",
  softCase: true,
  softYellow: true,
};

/* ── 4. 批语输入框（Fleur 不可用时的内建回退） ──────────── */

class CommentModal extends Modal {
  constructor(app, onSubmit) {
    super(app);
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "写批语" });
    contentEl.createEl("p", {
      text: "批语会写成 ==原文==%%批语%% ，阅读视图里不显示源码，只留高亮和边注。",
      cls: "setting-item-description",
    });
    this.input = contentEl.createEl("textarea");
    this.input.rows = 4;
    this.input.addClass("am-comment-input");
    const bar = contentEl.createDiv({ cls: "am-comment-bar" });
    const ok = bar.createEl("button", { text: "写入批语", cls: "mod-cta" });
    ok.onclick = () => {
      const v = this.input.value.trim();
      this.close();
      if (v) this.onSubmit(v);
    };
    const cancel = bar.createEl("button", { text: "取消" });
    cancel.onclick = () => this.close();
    window.setTimeout(() => this.input.focus(), 0);
  }
  onClose() {
    this.contentEl.empty();
  }
}

/* ── 5. 插件主体 ────────────────────────────────────────── */

module.exports = class AnnoMarks extends Plugin {
  async onload() {
    await this.loadSettings();
    this.applySettings();
    this.registerCleanup();
    this.registerCommands();
    this.addSettingTab(new AnnoMarksSettingTab(this.app, this));
  }

  /* 设置写进 body 的变量与开关类，卸载时由 Obsidian 统一调用清理 */
  registerCleanup() {
    this.register(() => {
      const b = document.body;
      [
        "--am-sym-scale",
        "--am-circle-width",
        "--am-box-width",
        "--am-x-color",
        "--am-v-color",
      ].forEach((k) => b.style.removeProperty(k));
      b.classList.remove("am-no-underline", "am-no-soft-case", "am-no-soft-yellow");
    });
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.applySettings();
  }

  /* 把设置写成 CSS 变量 / body 类，样式表只认变量 */
  applySettings() {
    const s = this.settings;
    const b = document.body;
    b.style.setProperty("--am-sym-scale", String(s.scale));
    b.style.setProperty("--am-circle-width", s.circleWidth + "px");
    b.style.setProperty("--am-box-width", s.boxWidth + "px");
    b.style.setProperty("--am-x-color", s.xColor);
    if (s.vFollowText) b.style.removeProperty("--am-v-color");
    else b.style.setProperty("--am-v-color", s.vColor);
    b.classList.toggle("am-no-underline", !s.underline);
    b.classList.toggle("am-no-soft-case", !s.softCase);
    b.classList.toggle("am-no-soft-yellow", !s.softYellow);
  }

  registerCommands() {
    /* 批语：优先借 FleurAnnotation 的右键菜单逻辑；找不到就用内建输入框 */
    this.addCommand({
      id: "fleur-comment",
      name: "批注 · 加批语",
      hotkeys: hotkeyOf("fleur-comment"),
      editorCheckCallback: (checking, editor) => {
        const sel = editor.getSelection() || "";
        if (!sel.trim()) return false;
        if (checking) return true;
        const fleur = this.app.plugins?.plugins?.["fleur-annotation"];
        const patcher = fleur && fleur.patcher;
        if (patcher && typeof patcher.appendMenuItems === "function") {
          const menu = new Menu();
          try {
            patcher.appendMenuItems(menu, sel);
          } catch (e) {
            this.openCommentModal(editor, sel);
            return;
          }
          const items = menu.items || [];
          const title = (i) =>
            String(i.title || (i.titleEl && i.titleEl.textContent) || "");
          const item = items.find((i) => title(i).includes("批注")) || items[2];
          if (item && typeof item.callback === "function") {
            item.callback();
            return;
          }
        }
        this.openCommentModal(editor, sel);
        return true;
      },
    });

    this.addCommand({
      id: "block-case",
      name: "块级 · 案例块包裹 / 还原",
      hotkeys: hotkeyOf("block-case"),
      editorCheckCallback: (checking, editor) => {
        const sel = editor.getSelection() || "";
        if (!sel.trim()) return false;
        if (checking) return true;
        replaceKeepSelection(editor, toggleCallout(sel));
        return true;
      },
    });

    this.addCommand({
      id: "bold-stack",
      name: "叠加 · 加粗（批注层内走 HTML）",
      editorCheckCallback: (checking, editor) => {
        const sel = editor.getSelection() || "";
        if (!sel.trim()) return false;
        if (checking) return true;
        if (!selectionInAnnotation(editor, sel)) {
          this.app.commands.executeCommandById("editor:toggle-bold");
          return true;
        }
        replaceKeepSelection(editor, toggleInlineLayer(sel, "strong"));
        return true;
      },
    });

    this.addCommand({
      id: "red-stack",
      name: "叠加 · 红色高亮（批注层内走 HTML）",
      editorCheckCallback: (checking, editor) => {
        const sel = editor.getSelection() || "";
        if (!sel.trim()) return false;
        if (checking) return true;
        if (!selectionInAnnotation(editor, sel)) {
          this.app.commands.executeCommandById("editor:toggle-highlight-red");
          return true;
        }
        replaceKeepSelection(editor, toggleInlineLayer(sel, "hl-red"));
        return true;
      },
    });

    for (const d of DEFS) {
      this.addCommand({
        id: "mark-" + d.id,
        name: "标记 · " + d.name,
        editorCheckCallback: (checking, editor) => {
          const sel = editor.getSelection() || "";
          if (!sel.trim()) return false;
          if (checking) return true;
          replaceKeepSelection(editor, transform(sel, d));
          return true;
        },
      });
    }

    this.addCommand({
      id: "strip-marks",
      name: "清理 · 去掉选区里的批注标记",
      editorCheckCallback: (checking, editor) => {
        const sel = editor.getSelection() || "";
        if (!sel.trim()) return false;
        if (checking) return true;
        replaceKeepSelection(editor, stripMarks(sel));
        return true;
      },
    });

    this.addCommand({
      id: "insert-legend",
      name: "插入 · 符号图例",
      editorCallback: (editor) => {
        const text = LEGEND.map((r) => r[0] + "　" + r[1]).join("\n");
        replaceKeepSelection(editor, text + "\n");
      },
    });

    this.addCommand({
      id: "count-marks",
      name: "统计 · 本篇各符号数量",
      editorCallback: (editor) => {
        const text = editor.getValue() || "";
        const rows = [];
        let total = 0;
        for (const d of DEFS) {
          const pat =
            d.id === "u"
              ? /<u>/g
              : new RegExp('class="mk-' + d.id + '"', "g");
          const n = (text.match(pat) || []).length;
          if (n) {
            rows.push(d.glyph + " " + d.name.split("·")[0] + " " + n);
            total += n;
          }
        }
        const blockN = (text.match(/\[!example\]/g) || []).length;
        if (blockN) {
          rows.push("▤ 案例块 " + blockN);
          total += blockN;
        }
        new Notice(rows.length ? "本篇 " + total + " 处\n" + rows.join("　") : "本篇还没有批注标记", 6000);
      },
    });
  }

  openCommentModal(editor, sel) {
    new CommentModal(this.app, (comment) => {
      const clean = comment.replace(/\n+/g, " ").replace(/%%/g, "");
      replaceKeepSelection(editor, "==" + sel + "==%%" + clean + "%%");
    }).open();
  }
};

/* ── 6. 设置页 ──────────────────────────────────────────── */

class AnnoMarksSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();
    new Setting(containerEl)
      .setName("符号大小")
      .setDesc("只影响 ? △ ! × ✓ 这几个前置符号，正文大小不变（0.8 – 1.5 倍）")
      .addSlider((sl) =>
        sl
          .setLimits(0.8, 1.5, 0.05)
          .setValue(s.scale)
          .setDynamicTooltip()
          .onChange(async (v) => {
            s.scale = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("符号带覆盖下划线")
      .setDesc("问号、三角、感叹、叉、勾在正文下面画一条细线，标出这条批注盖到哪儿")
      .addToggle((t) =>
        t.setValue(s.underline).onChange(async (v) => {
          s.underline = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("圆圈边框粗细")
      .setDesc("单位 px")
      .addSlider((sl) =>
        sl
          .setLimits(1, 4, 0.5)
          .setValue(s.circleWidth)
          .setDynamicTooltip()
          .onChange(async (v) => {
            s.circleWidth = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("方框边框粗细")
      .setDesc("单位 px")
      .addSlider((sl) =>
        sl
          .setLimits(1, 4, 0.5)
          .setValue(s.boxWidth)
          .setDynamicTooltip()
          .onChange(async (v) => {
            s.boxWidth = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("叉的颜色")
      .addColorPicker((c) =>
        c.setValue(s.xColor).onChange(async (v) => {
          s.xColor = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("勾跟正文同色")
      .setDesc("关掉可以给勾单独指定颜色")
      .addToggle((t) =>
        t.setValue(s.vFollowText).onChange(async (v) => {
          s.vFollowText = v;
          await this.plugin.saveSettings();
          this.display();
        })
      );

    if (!s.vFollowText) {
      new Setting(containerEl).setName("勾的颜色").addColorPicker((c) =>
        c.setValue(s.vColor).onChange(async (v) => {
          s.vColor = v;
          await this.plugin.saveSettings();
        })
      );
    }

    new Setting(containerEl)
      .setName("案例块安静样式")
      .setDesc("把 example callout 改成灰竖线 + 灰色小标题，去掉色底")
      .addToggle((t) =>
        t.setValue(s.softCase).onChange(async (v) => {
          s.softCase = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("黄高亮压浅")
      .setDesc("==文字== 的黄底压到 15%，不抢批注符号")
      .addToggle((t) =>
        t.setValue(s.softYellow).onChange(async (v) => {
          s.softYellow = v;
          await this.plugin.saveSettings();
        })
      );

    containerEl.createEl("p", {
      text: "键位不在插件里改：设置 → 快捷键 → 搜「标记 ·」即可重绑。",
      cls: "setting-item-description",
    });
  }
}
