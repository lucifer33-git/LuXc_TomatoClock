# 贡献指南

感谢你对 LuXc_TomatoClock 的关注！欢迎通过 Issue 反馈问题，或提交 Pull Request 改进项目。

## 环境要求

- Node.js 22.12+ 与 npm
- Windows 10 / 11（当前仅提供 Windows 安装包与免安装包）

## 开发流程

1. Fork 本仓库并克隆到本地。
2. 新建分支，分支名建议使用 `feat/xxx`、`fix/xxx` 等前缀。
3. 执行 `npm install`，再运行 `npm run dev` 启动 Vite + Electron 开发环境。
4. 渲染层代码位于 `src/`，主进程代码位于 `electron/`，修改后热更新验证效果。
5. 提交前确认未将 `node_modules/`、`dist/`、`release/` 等构建产物或安装包加入暂存区。
6. 提交 Pull Request，并说明改动内容与验证方式。

## 提交信息

建议使用简洁的 Conventional Commits 风格，例如：

- `feat: 支持自定义专注时长`
- `fix: 修复休息结束后计数错误`
- `docs: 补充打包说明`

## Issue

提交 Issue 时请尽量说明：

- 复现步骤
- 期望结果与实际结果
- 浏览器及版本
- 相关截图或控制台报错（如有）

请保持友善、就事论事，共同维护良好的开源氛围。
