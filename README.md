# Annotation Marks（批注标记）

Reading marks for Obsidian: ten inline symbols, block-level case blocks, and margin notes. The styles ship with the plugin, so there is no CSS snippet to enable.

![Effect](docs/standalone.png)

Above is rendered with only this plugin: a box around a book title, an oval around a date, a double underline under the core sentence, a wavy line for "not sure", a cross for disagreement, a check for agreement, a triangle for emphasis. No theme, no CSS snippet, no other plugin.

## What it does

- Ten inline marks: underline, double underline, wavy line, box, circle, triangle, question mark, exclamation, cross, check
- Block-level case block (collapsible callout) for long stories and examples
- Margin note: `==quote==%%note%%`, uses FleurAnnotation when installed, falls back to a built-in prompt
- Marks stack with bold and red highlight, converted to HTML so Live Preview never shows stray `**` or `==`
- Three line styles are mutually exclusive; multi-paragraph selections are wrapped paragraph by paragraph
- Commands to insert the symbol legend, count marks in a note, and strip all marks at once

## Installation

1. Put the `anno-marks` folder into `.obsidian/plugins/` of your vault
2. Restart Obsidian, then enable **Annotation Marks** in Settings → Community plugins
3. Done. No CSS snippet is needed

How to tell it loaded correctly, without reading code:

- Command palette search for "mark · circle" finds a command, and running it on a selection draws the circle
- Settings → Annotation Marks shows the sliders
- Symbols survive a theme switch and disabling other plugins, because the styles travel with the plugin

## Hotkeys: only two are built in

- `Cmd/Ctrl+9` wrap or unwrap a case block
- `Cmd/Ctrl+0` add a margin note

The ten symbols deliberately ship **without** default hotkeys. The official plugin guidelines advise against setting them: hotkeys are global, so a plugin-provided default collides with core navigation and with other plugins, and cross-platform keys are hard to pick.

To bind them: Settings → Hotkeys → search "mark ·" → click the pencil → press your combination.

## Symbols and meanings

- `—` this sentence matters
- `══` the core of the book
- `～～` interesting but uncertain
- `□` book titles, terms
- `○` key concepts, names, numbers
- `△` top priority
- `?` disagree, or don't understand
- `!` first time I've seen this
- `×` explicit negation
- `✓` explicit affirmation
- `▤` long story or case (block level)
- `●` red text: highlight layer

The command "Insert · symbol legend" writes this list into the current note as two columns, without key bindings, because everyone binds different keys.

## Usage

1. Select text, run the mark's command; run the same command again to remove that layer
2. The three line styles (single, double, wavy) are mutually exclusive
3. A multi-paragraph selection is split on blank lines and wrapped per paragraph
4. Inside a mark layer, bold and red highlight are converted to `<strong>` and `.mk-hl-red`
5. Margin notes are `==quote==%%note%%`
6. With no selection, these commands are greyed out in the command palette instead of silently failing

## Settings

Settings → Annotation Marks: symbol size, optional underline for the marked span, border thickness for circle and box (3px each by default, same colour), cross colour, whether the check follows the text colour, quiet case-block style, softer yellow highlight.

## Compliance and dependencies

- No network requests, no telemetry, no ads, no auto-update
- No default hotkeys for the marks, no top-level heading in the settings tab, check callbacks on every command — all per the official plugin guidelines
- Only Obsidian's own API is used; FleurAnnotation is optional and degrades gracefully
- Styles are driven by CSS variables with fallbacks, so they render even without a theme

## Build

`main.js` is plain CommonJS with no dependencies beyond the `obsidian` module the app supplies, so nothing needs bundling:

```
npm run build   # validates src/main.js, writes main.js only when it differs
npm run check   # node --check main.js
```

The build refuses to run if the source imports Node built-ins (`fs`, `path`, `child_process`, …), which would force `isDesktopOnly`.

## Implementation notes

- The symbol table is the single source of truth (`DEFS` / `LEGEND`); commands, legend and counting are derived from it
- Settings only write CSS variables, so themes never fight the plugin
- Cross and check are inline SVG masks, not font glyphs: one stroke heavier than the other, rounded ends
- Double underline avoids `text-decoration: double` (it degrades to a single line below 3px) and uses two 1px background lines with padding
- Circle is an ellipse: `border-radius: 50%` with `padding: 0.22em 1em`, so the stroke never cuts into the glyphs
- Cleanup is registered with `this.register()`, so it is released on unload

## Version

- 2.1.10: line marks (underline / double / wavy) wrap each physical line separately when a selection uses single line breaks without blank lines; list, quote and heading markers stay outside the mark, and hard-break trailing spaces are preserved
- 2.1.9: bilingual description (批注法 keywords) and author name for directory search; no code change
- 2.1.8: the build step is a no-op when `main.js` already matches the source, so it also runs in a read-only checkout; no behaviour change
- 2.1.7: added `package-lock.json` so the build can be reproduced from a locked dependency set; no behaviour change
- 2.1.6: added `package.json` and a build step so `main.js` can be reproduced from `src/main.js`; no behaviour change

- 2.1.4: manifest description rewritten in English, per the directory language requirement
- 2.1.3: display name changed to `Annotation Marks` (the directory only accepts Basic Latin names); the id stays `anno-marks`
- 2.1.2: dropped the person's name from the display name
- 2.1.1: aligned with the official guidelines — no default hotkeys, check callbacks, no top-level heading, cleanup via `register`, legend without hardcoded keys
- 2.1.0: commands shipped default hotkeys
- 2.0.0: built-in styles, cross and check added, cleanup/legend/count commands, settings tab, built-in note prompt
- 1.0.0: commands only, styles depended on a `批注.css` snippet

---

## 中文说明

读书批注落到 Markdown 上的插件：十个行内符号 + 块级案例块 + 批语，样式随插件加载，不需要再开 CSS 片段。

### 安装

1. 把 `anno-marks` 文件夹放进库的 `.obsidian/plugins/`
2. 重启 Obsidian，设置 → 第三方插件 → 打开「Annotation Marks」
3. 完成

自检：命令面板搜「标记 · 圆圈」能搜到；设置里有滑杆；换主题后样式仍在。

### 键位

只有 `⌘9` 案例块、`⌘0` 批语两条自带。十个符号不预设热键——官方指南不建议，热键是全库共享的，撞上原生或别的插件很难排查。要绑就到 设置 → 快捷键 搜「标记 ·」，一个个按。

### 用法

选中文字执行命令，再执行一次取消该层；三种线型互斥；跨空行的选区按段包裹，只有单回车的多行内容（如逐行步骤）逐行包裹，列表、引用和标题符号留在标记外；符号层里再用加粗、红色高亮会自动转 HTML，实时预览不露符号；批语写成 `==原文==%%批语%%`，装了 FleurAnnotation 就借它的批注框，没装则弹内置输入框。

### 设置

符号大小、符号带覆盖下划线、圆圈与方框边框粗细（默认都 3px，同粗同色）、叉的颜色、勾是否跟随正文色、案例块安静样式、黄高亮压浅。

---

## 作者

海阳（GitHub [@VonHai](https://github.com/VonHai)）

研究方向：AI4S 生物合成。15 年软件研发经验，曾服务过韶音、安克、阿里上汽等企业。沈阳化工大学本科，信息与计算科学；行动教育 EMBA 在读，混沌学园、得到会员。微信：451855390。
