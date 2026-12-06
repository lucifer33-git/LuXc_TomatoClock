# Changelog

本项目的重要变更均记录在此文件中，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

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
