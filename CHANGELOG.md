# Changelog

本项目的重要变更均记录在此文件中，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.2.1] - 2026-12-08

### 新增

- 长期计划：计划页增加「每日计划 / 长期计划」双层切换；支持标题、开始 / 结束日期、目标描述、阶段里程碑与进行中 / 已完成 / 已放弃状态，里程碑可勾选完成；AI 未配置时也可纯手动创建和编辑
- 日志页长期计划时间线：横轴日期展示进行中与最近 30 天结束的计划条、里程碑节点和今天位置；没有计划时显示轻量空状态
- 数据面板增加长期计划里程碑完成数 / 总数与进度条
- AI 计划解析支持自动判断单日安排或跨天目标，先预览、可手动改判类型，确认后分别写入每日计划或长期计划

### 变更

- 长期计划单独保存到 `data/plans/long-term.json`，与每日计划分开，沿用串行队列 + 原子写入；旧版按天计划与记录无需迁移
- 标题栏版本号改为构建时从 `package.json` 注入（`__APP_VERSION__`），修复版本号写死的问题
- 版本号升级至 0.2.1，安装包与免安装包更名为 `TomatoClock-Setup-0.2.1.exe` / `TomatoClock-Portable-0.2.1.exe`

## [0.2.0] - 2026-12-08

### 新增

- 多模态 Markdown 详情：KaTeX 公式、粘贴 / 拖拽 / 选择本地图片（单张 ≤ 10MB）、mermaid 流程图与 markmap 思维导图
- 每日计划页：按天添加 / 编辑 / 删除时间段、上下调整顺序、自动或手动填写预计番茄数、今天状态提示
- 数据面板：日 / 周计划 vs 实际、完成率、逐段达成情况、最近 7 / 30 天 SVG 趋势，并提供今日学习有效性 AI 汇总
- AI 计划解析：自然语言先预览、确认后再写入当天计划，失败不写脏数据
- AI 番茄复盘：打开详情自动生成知识点、与计划的相符度与点评，结果独立持久化
- 复习页与错题本：从番茄 feat 与错题知识点随机出题，AI 不可用时规则模板兜底；答错一键入库，错题支持手动录入、编辑、删除、标记已掌握
- 设置页：手动填写 API Key、Base URL、模型名，密码输入、保存后只显示尾号、测试连接、清除本地配置；环境变量优先

### 安全

- 主窗口增加 `will-navigate` 拦截，只允许应用自身页面导航，外部链接交给系统浏览器
- 默认拒绝摄像头、麦克风、通知等浏览器权限请求与同步权限检查
- 生产 CSP 移除 `script-src 'unsafe-inline'`，补充 `object-src 'none'`、`base-uri 'none'`、`frame-src 'none'`，开发地址仅在 dev 模式注入
- mermaid 渲染结果的 DOMPurify 白名单收窄为 SVG-only，不再放行 HTML / `foreignObject`
- 图片读取前使用 `lstat` 拒绝符号链接，并用 `realpath` 校验最终路径仍在 assets 目录内
- 错题本新增 / 修改 / 删除与保存 AI 配置的「读 + 改 + 写」整体放入串行队列，避免并发丢写

### 变更

- 左侧导航扩展为专注 / 计划 / 日志 / 数据 / 复习 / 设置六项
- AI 配置写入 `app.getPath('userData')/ai-config.json`，路径运行时动态获取；设置页只展示目录名，不展示完整绝对路径
- `.gitignore` 增加 `ai-config.json`，避免调试配置误提交；README 更新 AI 配置、安全说明与依赖审计
- 版本号升级至 0.2.0，安装包与免安装包更名为 `TomatoClock-Setup-0.2.0.exe` / `TomatoClock-Portable-0.2.0.exe`

### 依赖审计

- 通过 `overrides` 将 markmap-lib 嵌套的 katex 提升到 `^0.18.11`，3 项 low 已修复
- 通过 `overrides` 将构建工具链中的 tar 提升到 `^8.0.2`，1 项 high 已修复；tar 8 要求构建环境 Node >= 22.12，已在 `engines` 中标注
- 剩余 11 moderate 均来自 electron-builder 的 asar / NSIS / 跨平台合并工具链（glob / minimatch / @electron/asar / @electron/universal 等），不随安装包分发；强制修复需要跨大版本覆盖或降级 electron-builder，存在打包兼容风险，详见 README「依赖审计」

## [0.1.1] - 2026-12-06

### 新增

- 日志日历：月 / 年视图，按番茄数量 4 级着色，点击日期查看当天卡片
- 番茄卡片时间线：展示日期时间、时长档位、简介与 feat 列表
- 详情抽屉：全宽 Markdown 渲染（marked + DOMPurify），支持编写 / 预览与保存
- 新增左侧图标导航与底部常驻计时条，专注页与日志页切换
- 记录字段升级：`summary`、`feats`、`detailMarkdown`、`startedAt`、`endedAt`、`durationMinutes`
- 旧版记录字段自动归一化，索引启动时自修复，读取全量历史

### 变更

- 移除 `TimerPanel.vue`，由 `FocusStage.vue` / `TimerBar.vue` 承接计时界面
- 日志不再常驻占位，改为整块宽屏主区域展示
- 版本号升级至 0.1.1

## [0.1.0] - 2026-12-06

### 新增

- 首个公开版本：番茄钟 v0.1 桌面版（Electron + Vue 3 + Vite）
- 专注 25 / 30 分钟、休息 15 分钟双模式倒计时
- 珊瑚红 / 薄荷绿纯色沉浸界面，圆环倒计时与无边框自定义标题栏
- 专注结束弹窗记录「完成事项」与备注，支持编辑、删除
- 今日番茄数、专注分钟、连续天数与近 7 天柱状回顾
- 系统通知与轻提示音，窗口最小化时计时不降频
- 按天分文件的本地日志存储（`%APPDATA%\番茄钟\data`），索引加速统计查询
- 提供 NSIS 安装版与 Portable 免安装版
- MIT 许可证与开源生态文件
- 保留早期单文件 Web 版 `index.html` 作为参考
