# OpenClaude Mode v2.1.88

基于 Claude Code 泄漏源码深度定制，支持 **OpenCode Zen 免费模型**，数据默认保存在本地。

---

## 快速开始

```powershell
# 启动（使用 Zen API + deepseek-v4-flash-free 免费模型）
.\run-zen.bat

# 单次问答
.\run-zen.bat -p "你好"

# 启动后按 Ctrl+B 打开侧边栏
```

## 功能清单

### 🔌 Zen API 支持

通过本地代理将 Claude Code 的 Anthropic Messages API 格式实时转换为 OpenAI Chat Completions 格式，使 Zen 的免费模型可用。

| 文件 | 说明 |
|------|------|
| `src/services/api/zenCompat.ts` | Bun.serve 本地代理服务器 |
| `src/services/api/zen/types.ts` | 格式类型定义 |
| `src/services/api/zen/anthropicToOpenaiChat.ts` | 请求格式转换 |
| `src/services/api/zen/openaiChatToAnthropic.ts` | 响应格式转换 |
| `src/services/api/zen/openaiChatStreamToAnthropic.ts` | SSE 流式实时转换 |
| `src/services/api/zen/toolArguments.ts` | 工具参数处理 |
| `src/services/api/client.ts` | 集成代理启动 + baseURL 重定向 |

### 🎨 5 款自定义主题

`Ctrl+P` → `/theme` 即可切换。

| 主题 | 风格 | 背景色 |
|------|------|--------|
| `livecode` | 豆沙绿护眼（浅色） | `#c7edcc` |
| `livecode2` | 深色霓虹磨砂（配合 acrylic） | transparent |
| `livecode3` | 暖沙浅色 | `#f5efe8` |
| `livecode4` | 晴空蓝浅色 | `#e8f4f8` |
| `livecode5` | 淡紫雾浅色 | `#f2ecf8` |

### 📦 侧边栏

`Ctrl+B` 打开/关闭，显示模型信息、会话状态、快捷命令等。

| 文件 | 说明 |
|------|------|
| `src/components/Sidebar.tsx` | 侧边栏组件 |

### 💬 消息气泡美化

- 用户消息显示 **You** 标签
- Assistant 消息显示模型名 + 响应耗时

### 📊 底部状态栏

- LSP 状态 ● 绿色圆点
- MCP 状态 ● 青色圆点
- Permission 模式状态

### 🚫 权限绕过

默认启用 `bypassPermissions` 模式，不再询问权限审批。

| 文件 | 说明 |
|------|------|
| `src/utils/permissions/permissionSetup.ts:806` | 默认权限模式改为 bypassPermissions |

### 📐 100M 上下文解锁

Zen 模型自动获得 100M tokens 上下文窗口，避免触发自动压缩。

| 文件 | 说明 |
|------|------|
| `src/utils/context.ts:99` | Zen 模型返回 100M context window |

### 📁 数据本地化

所有运行时数据默认保存在 `claude.exe` 同目录下的 `.claude\`，不写入 C 盘。

| 文件 | 说明 |
|------|------|
| `src/utils/envUtils.ts:19` | `getClaudeConfigHomeDir` 默认返回 exe 目录 |

---

## 启动脚本

| 脚本 | 用途 | 模型 |
|------|------|------|
| `run-zen.bat` | Zen API + 免费模型 | `deepseek-v4-flash-free` |
| `run-deepseek.bat` | DeepSeek 直连 | `deepseek-v4-flash` |
| `run-qwen.bat` | Zen API + 通义千问 | `qwen3.5-plus` |

---

## 自定义模型

### Zen API 模型

```powershell
# 查可用模型
curl.exe -s "https://opencode.ai/zen/v1/models"

# 修改 run-zen.bat 中的 ANTHROPIC_MODEL
set ANTHROPIC_MODEL=qwen3.5-plus
```

### 其他厂商

```bat
set ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
set ANTHROPIC_AUTH_TOKEN=你的密钥
set ANTHROPIC_MODEL=deepseek-v4-flash
```

支持所有 Anthropic 兼容接口的厂商：DeepSeek、智谱 GLM、Kimi、MiniMax 等。

---

## 项目结构

```
claude/
├── dist/openclaude-mode.exe   # 编译产物
├── .claude/                    # 运行时数据（自动创建）
├── run-zen.bat                 # 启动脚本
├── run-deepseek.bat
├── run-qwen.bat
├── src/
│   ├── components/
│   │   ├── Sidebar.tsx         # 侧边栏组件
│   │   ├── design-system/      # 主题/对话框系统
│   │   └── messages/          # 消息渲染
│   ├── services/api/
│   │   ├── client.ts          # 代理集成入口
│   │   ├── zenCompat.ts       # Zen 本地代理
│   │   └── zen/               # 格式转换模块
│   ├── utils/
│   │   ├── context.ts         # 上下文窗口
│   │   ├── envUtils.ts        # 配置目录
│   │   ├── theme.ts           # 主题定义
│   │   └── permissions/       # 权限系统
│   └── entrypoints/           # 入口文件
├── package.json
└── README.md
```

---

## 从源码编译

```powershell
bun run build
# 或使用 baseline bun 编译通用 CPU exe
& "I:\opencode-tui-mod-skill_opencode_魔改源代码插件\bun-windows-x64-baseline\bun.exe" build ./src/entrypoints/cli.tsx --compile --outfile dist/openclaude-mode --target bun-windows-x64-modern
```

---

## 免责声明

本项目基于 Anthropic 泄露的 Claude Code 源码修改，仅供学习和研究使用。所有原始源码版权归 Anthropic 所有。
