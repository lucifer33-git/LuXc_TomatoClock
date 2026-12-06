# LuXc_TomatoClock

极简番茄钟 v0.1 —— 单文件、零依赖的专注计时器。专注 30 分钟、休息 15 分钟，计时结束时以全屏红/绿提示提醒你切换状态。

## 功能

- **专注 / 休息双模式**：专注 30 分钟，休息 15 分钟
- **完成计数**：累计已完成的专注次数
- **全屏结束提示**：专注结束显示绿色遮罩，休息结束显示红色遮罩
- **浏览器通知**：结束后发送系统通知（需授权）
- **快捷键**：`Esc` 快速重置
- **预览模式**：一键预览红/绿遮罩，方便调试与演示
- **响应式布局**：桌面与手机浏览器均可使用

## 运行

无需安装依赖，直接用浏览器打开 `index.html` 即可。

如需本地静态服务器（通知等能力在 `localhost` / HTTPS 下更稳定）：

```bash
# 方式一：Python
python -m http.server 8080

# 方式二：Node
npx serve .
```

然后访问 http://localhost:8080 。

## 开发

v0.1 为纯前端单文件实现，所有 HTML / CSS / JavaScript 均内联在 [index.html](index.html) 中，修改后刷新页面即可生效，无构建步骤。

## 打包说明

当前 v0.1 仅提供单文件 Web 版本，暂未提供桌面安装包。

后续如使用 Electron 或 Tauri 封装桌面端，构建产物（`node_modules/`、`dist/`、`build/`、`release/`、`src-tauri/target/` 等）已在 [.gitignore](.gitignore) 中忽略，请勿将依赖目录与安装包提交到仓库。

## 目录结构

```text
.
├── index.html          # 应用源码（HTML + CSS + JS）
├── package.json        # 项目元信息（MIT）
├── LICENSE             # MIT 许可证
├── README.md
├── CONTRIBUTING.md
├── CHANGELOG.md
└── .github/
    └── ISSUE_TEMPLATE/ # Issue 模板
```

## 贡献

欢迎提交 Issue 与 Pull Request，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

本项目基于 [MIT License](LICENSE) 开源，Copyright (c) 2026 LuXc。
