# LuXc_TomatoClock

番茄钟 v0.2.2（Windows 桌面版）—— 基于 **Electron + Vue 3 + Vite** 构建。专注 25 / 30 分钟、休息 15 分钟，专注结束自动记录本轮完成的事项与备注，并支持每日与长期计划、数据面板、AI 复盘、复习与错题本，数据全部保存在本地。

> 仓库根目录原有的 `index.html` 是早期单文件 Web 版，保留作为参考；桌面版源码位于 `src/` 与 `electron/`。

## 功能

- **专注 / 休息双模式**：专注可选 25 或 30 分钟，休息固定 15 分钟
- **纯色沉浸界面**：专注为珊瑚红、休息为薄荷绿，自定义无边框标题栏
- **底部计时条 + 左侧导航**：计时器收进底部常驻窄条（时间、开始 / 暂停、重置、25 / 30 与专注 / 休息切换）；左侧图标导航在「专注 / 计划 / 日志 / 数据 / 复习 / 设置」六个页面之间切换
- **番茄记录**：专注结束后弹窗填写「简介（commit message 风格）」「Feat 列表」与「Markdown 详细记录」，支持后续编辑、删除
- **番茄日历**：参考 GitHub 贡献图的月 / 年视图，有记录的日期按番茄数量分 4 级着色，无记录为灰色；点击日期查看当天全部番茄卡片
- **宽屏日志**：日志占据整块主区域，左侧放大日历、右侧卡片网格自适应列数，卡片与详情都有更宽裕的阅读空间
- **卡片时间线**：每次完成的番茄一张卡，展示日期时间、25 / 30 分钟时长档位、简介与该次完成的 feat 列表；点击卡片从右侧打开详情抽屉
- **Markdown 详情**：右侧抽屉中全宽渲染 Markdown（标题、列表、代码块、表格等），支持「编写 / 预览」切换并保存回本地；额外支持公式、图片与只读图表
- **多模态内容**：`$...$` / `$$...$$` 公式（KaTeX）、粘贴 / 拖拽 / 选择本地图片（单张 ≤ 10MB）、`mermaid` 流程图与 `markmap` 思维导图
- **每日计划**：按天添加 / 编辑 / 删除时间段，支持上下调整顺序；预计番茄数按当前 25 / 30 分钟档位自动估算，也可手动修改；每个时间段可关联一项进行中的长期计划及其里程碑，当天完成的番茄会自动回算到对应里程碑；今天只做「已过 / 进行中 / 待开始」的轻量提示
- **长期计划**：与每日计划双层切换；记录标题、开始 / 结束日期、目标描述、阶段里程碑与状态（进行中 / 已完成 / 已放弃），里程碑可勾选完成；卡片展示已投入番茄数，目标描述按句子分段；AI 未配置时也能纯手动创建和编辑
- **数据面板**：按天 / 按周对比计划时长、预计番茄、实际专注、完成番茄与完成率，并逐段展示计划几个 / 实际几个；最近 7 / 30 天趋势用手写 SVG 柱状图呈现，可切换完成率与专注时长；同时展示长期计划里程碑完成数 / 总数与实际投入番茄数
- **AI 计划解析**：在计划页用一段自然语言描述，AI 自动判断是当天安排还是跨天长期目标，先给出可编辑预览，允许手动改判类型，确认后才写入对应存储；解析失败不会写入脏数据
- **AI 番茄复盘**：打开番茄详情时自动生成知识点归纳、与当天计划的相符度（符合 / 部分符合 / 偏离）与简短点评，结果单独持久化
- **今日学习评估**：数据面板顶部汇总「今日学习是否有效」及依据，记录新增或修改后自动失效并重新生成
- **复习页 + 错题本**：知识点来自番茄 feat 与未掌握错题，随机生成填空 / 判断；AI 不可用时用规则模板兜底；答错可一键加入错题本，错题支持手动录入、编辑、删除与标记已掌握
- **AI 设置页**：可在应用内填写 API Key、Base URL 与模型名，Key 使用密码框且保存后只显示尾号；保存前可测试连接
- **全量历史**：日历与索引读取全部历史记录，不做「最近 7 天」截断
- **到点提醒**：系统通知 + 轻提示音；窗口最小化时计时不降频
- **本地持久化**：按天分文件保存记录，并用索引文件加速统计查询；兼容旧版记录字段
- **PC 优先**：Flexbox 布局，窗口最小 940 × 640

## Markdown 语法

详细记录仍然是普通 Markdown，以下扩展只影响渲染，不改变记录字段：

| 类型 | 写法 | 说明 |
| --- | --- | --- |
| 行内公式 | `$E = mc^2$` | KaTeX 渲染；写错时原样显示，不影响其它内容 |
| 块级公式 | 用 `$$` 单独包裹一段公式 | 独占一行的公式块，超宽时可横向滚动 |
| 流程图 | 围栏代码块标注 `mermaid` 语言 | 支持 flowchart / 树形图 / 思维导图 / 时序图等 |
| 思维导图 | 围栏代码块标注 `markmap` 语言，内容写 Markdown 大纲 | 按标题层级渲染为可折叠导图 |
| 图片 | 粘贴、拖入或点击「插入图片」 | 自动写入 `![图片](tomato-asset://local/...)` |

编辑器上方提供「插入公式 / 流程图 / 思维导图 / 插入图片」快捷按钮。图片原图保存、不压缩；单张超过 10MB 会提示并取消插入；删除记录时会一并清理该记录引用过的本地图片。

## AI 配置与安全

AI 功能完全可选。不配置只影响计划解析、番茄复盘、今日评估与 AI 出题；计时、日志、手动计划编辑和数据统计不受影响。

配置优先级（从高到低）：

1. **环境变量**：`OPENAI_API_KEY`、`OPENAI_BASE_URL`（可选）、`OPENAI_MODEL`
2. **应用内设置页**：保存到当前用户数据目录的 `ai-config.json`

```powershell
# 环境变量示例（存在时以环境变量为准）
$env:OPENAI_API_KEY = "sk-..."
$env:OPENAI_BASE_URL = "https://api.openai.com/v1"  # 兼容 OpenAI 的服务地址
$env:OPENAI_MODEL = "gpt-4o-mini"
```

- **设置页**：左侧导航「设置」可手动填写 API Key、Base URL 与模型名；Key 使用密码框输入，保存后只显示尾号，支持清除与替换；保存前可以「测试连接」。
- **本地文件**：配置由主进程在运行时写入 `app.getPath('userData')/ai-config.json`，路径随当前 Windows 用户动态变化，源码中没有写死盘符或用户名；该文件位于用户数据目录，不会进入仓库或构建产物。仓库的 `.gitignore` 也加入了 `ai-config.json`，用于防止有人把调试配置复制到项目目录时误提交。设置页只展示「目录名 / ai-config.json」，不展示完整绝对路径。
- **主进程隔离**：Key 只在 Electron 主进程读取，渲染层通过 preload 白名单 IPC 调用，接触不到 Key，也不会把 Key 拼进错误信息。
- **未配置降级**：计划解析、复盘、出题等入口统一显示「未配置，去设置」，不把报错堆到界面上；复习页在未配置或 AI 失败时仍可用规则模板出题。
- **超时与失败**：请求默认 30 秒超时（测试连接 15 秒），失败会给出可读提示并降级，不会卡死界面或抛出未捕获异常。

## 安装与运行

构建产物位于 `release/`：

| 文件 | 说明 |
| --- | --- |
| `TomatoClock-Setup-0.2.2.exe` | 安装版（NSIS），可选择安装目录，自动创建桌面 / 开始菜单快捷方式 |
| `TomatoClock-Portable-0.2.2.exe` | 免安装版，双击直接运行，适合拷贝给他人 |
| `win-unpacked/番茄钟.exe` | 解包后的主程序，便于本地调试 |

当前构建**未配置代码签名**。首次运行时 Windows SmartScreen 可能提示“未知发布者”，点击「更多信息 → 仍要运行」即可。

运行方式：

- **安装版**：双击 `TomatoClock-Setup-0.2.2.exe`，按向导选择安装目录；安装完成后从桌面快捷方式或开始菜单启动「番茄钟」。
- **免安装版**：双击 `TomatoClock-Portable-0.2.2.exe` 直接运行，适合放在 U 盘或直接分享给他人。
- **源码运行**：见下方「本地开发」。

## 本地开发

需要 **Node.js >= 22.12**（electron-builder 工具链中的 tar 8 要求；`package.json` 的 `engines` 已标注）。

```bash
npm install
npm run dev
```

`npm run dev` 会自动启动 Vite 开发服务器并拉起 Electron，修改 `src/` 下的代码可热更新。

其他命令：

```bash
npm run preview     # 构建渲染层后以生产模式启动 Electron
npm run build       # 构建并打包安装版 + 免安装版
npm run build:dir   # 只生成 release/win-unpacked，便于快速验证
```

`dist/`（渲染层构建输出）与 `release/`（安装包 / 免安装包 / win-unpacked）均为构建产物，已在 `.gitignore` 中忽略，不会进入版本库。

## 数据存储

记录保存在当前 Windows 用户目录下（通常为 `C:\Users\<用户名>\AppData\Roaming\番茄钟\data\`）：

```text
%APPDATA%\番茄钟\
├── ai-config.json        # 设置页保存的 AI 配置（含 key；位于用户数据目录，不进入仓库或产物）
└── data\
    ├── records\
    │   └── 2026-12-06.json   # 当天的番茄明细（按天分文件）
    ├── plans\
    │   ├── 2026-12-06.json   # 当天的计划时间段（与 records 完全分离）
    │   └── long-term.json    # 长期计划：目标、日期范围、里程碑与状态
    ├── ai\
    │   ├── analyses.json     # 每个番茄的 AI 复盘结果
    │   ├── summaries.json    # 每天的 AI 学习有效性汇总
    │   └── mistakes.json     # 错题本（题目、题型、原因、知识点、答案）
    ├── assets\               # Markdown 中引用的本地图片（原图，不压缩）
    └── index.json            # 每天的番茄数与专注分钟汇总索引（全量历史）
```

单条记录字段：

| 字段 | 说明 |
| --- | --- |
| `id` | 记录唯一标识 |
| `date` | 日期键 `YYYY-MM-DD` |
| `startedAt` / `endedAt` | 本次专注的开始 / 结束时间（ISO 字符串） |
| `durationMinutes` | 时长档位（25 / 30 分钟） |
| `summary` | 简介，卡片标题 |
| `feats` | 本次完成的 feat 列表 |
| `detailMarkdown` | 用户编写的 Markdown 详细记录 |

计划文件按天保存 `{ version, date, items }`，每段包含 `id`、`start` / `end`（`HH:mm`）、`title`（可空）与 `plannedPomodoros`（手动预计番茄数；`null` 表示按当前专注档位自动估算）；还包含可选的 `longTermPlanId` / `longTermMilestoneId`，用于关联长期计划与里程碑，旧数据缺少这两个字段时按「未关联」读取。

长期计划单独保存在 `plans/long-term.json`，结构为 `{ version, items }`，每条包含 `id`、`title`、`startDate` / `endDate`、`goal`、`milestones`（`date` + `description` + `done`）与 `status`；与按天计划文件互不影响，写入同样使用串行队列 + 临时文件重命名。

- 每次新增 / 修改 / 删除记录都会同步更新索引，今日统计与日历着色无需逐天读取文件
- 写入采用「临时文件 + 重命名」的原子方式，避免异常退出写坏数据
- 当某天记录被全部删除时，对应的日文件会一并移除
- 图片不是 base64，而是单独存放在 `assets/` 目录，Markdown 中保存 `tomato-asset://local/<文件名>` 引用；复制数据目录时请连同 `assets/` 一起拷贝
- **旧数据兼容**：读取时会自动归一化旧版字段（`task → summary`、`note → detailMarkdown`、`focusMinutes → durationMinutes`、`completedAt → endedAt`），缺失的 `id / startedAt / feats` 会兜底生成，不会报错
- **索引自修复**：启动时扫描 `records/*.json`，自动补录 `index.json` 中缺失的日期，保证全部历史都可查
- **计划独立存储**：`plans/YYYY-MM-DD.json` 与记录互不影响；某天没有安排时不生成文件，删除全部时间段后文件自动清理
- **长期计划独立存储**：`plans/long-term.json` 与每日计划分开，旧版按天计划文件无需迁移；损坏的单条计划会被跳过，不影响其它计划读取
- **长期计划时间线**：日志页顶部按日期绘制进行中与最近 30 天结束的计划条，标出里程碑和今天的位置；「今天」徽标在独立留白区完整显示，不与计划条、里程碑重叠
- **长期计划实际投入**：每日计划时间段关联长期计划 / 里程碑后，当天完成且开始时间落在该时间段的番茄会回算到对应里程碑；统计只读 `records` 与 `plans`，不额外写入归属字段，也不会把同一条番茄重复计入
- **AI 数据独立存储**：复盘、今日汇总与错题本分别写入 `data/ai/` 下的独立文件，不修改、不污染 `records`；记录被修改或删除时，对应的复盘与当天汇总会失效
- **实际番茄归属**：数据面板按番茄开始时间落在哪个计划时间段来统计，跨段番茄不会重复计数；未落在任何时间段的番茄只计入当天总量

## 目录结构

```text
.
├── electron/
│   ├── main.cjs          # 主进程：窗口、IPC、系统通知、tomato-asset 协议
│   ├── preload.cjs       # 安全桥：向渲染层暴露白名单 API
│   ├── store.cjs         # 本地日志存储：按天文件 + 索引 + 原子写入
│   ├── plans.cjs         # 每日计划存储：按天独立文件 + 原子写入
│   ├── long-term-plans.cjs # 长期计划存储：单文件、串行队列 + 原子写入
│   ├── assets.cjs        # 图片资源：保存、读取、随记录删除清理
│   └── ai.cjs            # 隐式 AI：配置解析、请求超时、复盘 / 评估 / 出题 / 错题本
├── src/
│   ├── index.html        # 渲染层入口
│   ├── main.js
│   ├── App.vue           # 根组件：状态编排
│   ├── components/       # TitleBar / SideNav / TimerBar / FocusStage
│   │                     # LogPanel / LogCalendar / PomodoroCard
│   │                     # PlanPanel / LongTermPlanPanel / DataPanel
│   │                     # LongTermTimeline / ReviewPanel / SettingsPanel
│   │                     # RecordDialog / RecordDetail / MarkdownView
│   ├── composables/      # useTimer / useRecords / usePlans / useLongTermPlans
│   ├── utils/            # 日期格式化、结束提示音、图片插入、计划计算、AI 解包
│   └── styles/           # 全局样式
├── scripts/
│   ├── dev.mjs           # 开发模式启动脚本
│   └── make-icon.ps1     # 生成应用图标（resources/icon.png）
├── resources/icon.png    # 应用图标
├── vite.config.mjs
├── index.html            # 旧版单文件 Web 版（保留参考）
├── package.json
├── LICENSE
├── README.md
├── CONTRIBUTING.md
└── CHANGELOG.md
```

## 技术说明

- **进程隔离**：渲染进程开启 `contextIsolation` 与 `sandbox`，不直接访问文件系统；所有记录读写通过 preload 暴露的 IPC 完成
- **窗口安全**：`will-navigate` 只放行应用自身页面，外部链接交给系统浏览器；新窗口默认拒绝；摄像头、麦克风、通知等浏览器权限请求与同步检查一律拒绝
- **内容安全策略**：生产构建的 `script-src` 不再包含 `'unsafe-inline'`，并限制 `object-src` / `base-uri` / `frame-src`；开发服务器地址只在 dev 模式注入。`style-src` 保留 `'unsafe-inline'`，因为 Vue 动态 `:style` 与 mermaid SVG 内联样式依赖它
- **计时准确性**：基于「结束时间戳」计算剩余时间，避免 `setInterval` 累加漂移；`backgroundThrottling: false` 保证最小化时仍准时结束
- **统计性能**：明细按天分文件，`index.json` 维护每日数量与专注分钟，日历着色 / 总览查询只读索引；索引保留全量历史，不按天数截断
- **Markdown 渲染**：`marked` 解析 + `DOMPurify` 清洗，避免脚本注入；链接交给系统浏览器打开
- **公式与图表**：KaTeX 在渲染阶段直接输出；`mermaid` / `markmap` 按需动态加载，渲染为只读 SVG，并在切换记录时取消过期结果、销毁旧实例；mermaid 输出只保留 SVG 白名单，不再放行 HTML / `foreignObject`
- **图片安全**：自定义 `tomato-asset` 协议只读取 `data/assets` 内的白名单扩展名文件；读取前用 `lstat` 拒绝符号链接，并用 `realpath` 确认最终路径仍在 assets 目录内；渲染层只能通过 IPC 保存 / 选择图片，单张上限 10MB
- **数据一致性**：记录、计划、AI 结果与错题本均使用「临时文件 + 重命名」原子写入；错题本的新增 / 修改 / 删除与保存配置的「读 + 改 + 写」整体放入串行队列，避免并发丢写
- **按需加载**：切换日期时只读取当天日文件，并用请求序号防止快速切换时的竞态覆盖
- **计划与统计**：计划文件与记录文件分开读取，数据面板按天 / 按周批量拉取；趋势图用原生 SVG 绘制，不引入图表依赖，完成率只在有计划的日子参与计算
- **AI 安全**：Key 仅从环境变量或用户数据目录的 `ai-config.json` 读取；主进程统一做超时、脱敏与 JSON 校验，渲染层只拿到业务结果，不接触 Key；AI 数据与 records 分离存储
- **打包**：electron-builder 产出 NSIS 安装版与 Portable 免安装版，图标由 512×512 PNG 自动转换

## 依赖审计

`npm audit --omit=dev` 为 **0**；全量 `npm audit` 剩余 **11 moderate**，全部位于只在构建期使用的 devDependencies（electron-builder / app-builder-lib 及其 asar / NSIS / 跨平台合并工具链），不会进入安装包的运行时代码：

- **moderate（glob / minimatch / @electron/asar / @electron/universal 等）**：来自 electron-builder 的打包工具链。修复需要跨大版本覆盖或把 electron-builder 降级到 25.1.0，可能破坏 asar / NSIS 打包，未强行修改。
- **high（tar）**：已通过 `overrides` 升级到 `^8.0.2` 清零；tar 8 要求 Node >= 22.12，因此构建环境需要 Node 22.12 及以上。
- **low（katex）**：已通过 `overrides` 将 markmap-lib 的嵌套 katex 提升到 `^0.18.11` 修复，剩余 low 为 0。

打包产物只包含 `electron/`、`dist/renderer/` 与 `resources/icon.png`；上述构建工具不会随安装包分发。

## 许可证

本项目基于 [MIT License](LICENSE) 开源，Copyright (c) 2026 LuXc。
