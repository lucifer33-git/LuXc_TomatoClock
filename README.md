# LuXc_TomatoClock

极简番茄钟 v0.1（Windows 桌面版）—— 基于 **Electron + Vue 3 + Vite** 构建。专注 25 / 30 分钟、休息 15 分钟，专注结束自动记录本轮完成的事项与备注，数据保存在本地。

> 仓库根目录原有的 `index.html` 是早期单文件 Web 版，保留作为参考；桌面版源码位于 `src/` 与 `electron/`。

## 功能

- **专注 / 休息双模式**：专注可选 25 或 30 分钟，休息固定 15 分钟
- **纯色沉浸界面**：专注为珊瑚红、休息为薄荷绿，圆环倒计时 + 自定义无边框标题栏
- **番茄记录**：专注结束后弹窗填写「完成事项」与「备注」，支持编辑、删除
- **今日概览**：今日番茄数、专注分钟、连续天数，以及近 7 天柱状回顾
- **到点提醒**：系统通知 + 轻提示音；窗口最小化时计时不降频
- **本地持久化**：按天分文件保存记录，并用索引文件加速统计查询
- **PC 优先**：Flexbox 布局，窗口最小 940 × 640

## 安装与运行

构建产物位于 `release/`：

| 文件 | 说明 |
| --- | --- |
| `TomatoClock-Setup-0.1.0.exe` | 安装版（NSIS），可选择安装目录，自动创建桌面 / 开始菜单快捷方式 |
| `TomatoClock-Portable-0.1.0.exe` | 免安装版，双击直接运行，适合拷贝给他人 |
| `win-unpacked/番茄钟.exe` | 解包后的主程序，便于本地调试 |

当前构建**未配置代码签名**。首次运行时 Windows SmartScreen 可能提示“未知发布者”，点击「更多信息 → 仍要运行」即可。

运行方式：

- **安装版**：双击 `TomatoClock-Setup-0.1.0.exe`，按向导选择安装目录；安装完成后从桌面快捷方式或开始菜单启动「番茄钟」。
- **免安装版**：双击 `TomatoClock-Portable-0.1.0.exe` 直接运行，适合放在 U 盘或直接分享给他人。
- **源码运行**：见下方「本地开发」。

## 本地开发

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
%APPDATA%\番茄钟\data\
├── records\
│   └── 2026-12-06.json   # 当天的番茄明细（按天分文件）
└── index.json            # 每天的番茄数与专注分钟汇总索引
```

- 每次新增 / 修改 / 删除记录都会同步更新索引，今日统计与近 7 天查询无需逐天读取文件
- 写入采用「临时文件 + 重命名」的原子方式，避免异常退出写坏数据
- 当某天记录被全部删除时，对应的日文件会一并移除

## 目录结构

```text
.
├── electron/
│   ├── main.cjs          # 主进程：窗口、IPC、系统通知
│   ├── preload.cjs       # 安全桥：向渲染层暴露白名单 API
│   └── store.cjs         # 本地日志存储：按天文件 + 索引 + 原子写入
├── src/
│   ├── index.html        # 渲染层入口
│   ├── main.js
│   ├── App.vue           # 根组件：状态编排
│   ├── components/       # TitleBar / TimerPanel / LogPanel / RecordDialog
│   ├── composables/      # useTimer / useRecords
│   ├── utils/            # 日期格式化、结束提示音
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
- **计时准确性**：基于「结束时间戳」计算剩余时间，避免 `setInterval` 累加漂移；`backgroundThrottling: false` 保证最小化时仍准时结束
- **统计性能**：明细按天分文件，`index.json` 维护每日数量与专注分钟，近 7 天 / 总览查询只读索引
- **打包**：electron-builder 产出 NSIS 安装版与 Portable 免安装版，图标由 512×512 PNG 自动转换

## 许可证

本项目基于 [MIT License](LICENSE) 开源，Copyright (c) 2026 LuXc。
