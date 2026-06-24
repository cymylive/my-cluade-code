# Claude Code 工作原理

## 总体流程

```
用户输入 "优化这段代码"
        │
        ▼
┌─────────────────────────────────────────────────────────┐
│                    CLI 入口 (cli.tsx)                    │
│  ┌───────────────────────────────────────────────────┐  │
│  │ 快速路径检查 (--version / --help / --upgrade...)  │  │
│  │ 命中 → 直接返回，零开销                           │  │
│  └───────────────────────────────────────────────────┘  │
│                        │ 未命中                         │
│                        ▼                                │
│           动态 import main.tsx (4684 行)                │
└─────────────────────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────────────────────┐
│                   初始化序列 (init.ts)                   │
│  配置加载 → CA证书 → 代理设置 → 策略限制 →              │
│  遥测/GrowthBook → LSP → OAuth → 仓库检测               │
└─────────────────────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────────────────────┐
│              Commander.js 命令树构建                     │
│  注册 -p/--print、--continue、--model 等参数            │
│  注册 106 个子命令 (mcp、config、model、skills...)      │
└─────────────────────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────────────────────┐
│                  对话循环 (核心)                         │
│                                                         │
│   ┌──────────┐    ┌──────────┐    ┌───────────────┐   │
│   │ 构建上下文│ →  │ API 调用 │ →  │ 解析响应      │   │
│   │          │    │          │    │               │   │
│   │ 系统提示 │    │ Anthropic│    │ 文本 → 渲染   │   │
│   │ 对话历史 │    │ DeepSeek │    │ 工具调用 → 执行│   │
│   │ 工具定义 │    │ Bedrock  │    │               │   │
│   │ 文件上下文│   │ Vertex   │    │               │   │
│   │ 内存快照 │    └──────────┘    └───────────────┘   │
│   └──────────┘                          │              │
│                                         ▼              │
│                              工具结果 → 下一轮循环      │
└─────────────────────────────────────────────────────────┘
```

## 一、启动流程

### 1.1 入口层 (`entrypoints/cli.tsx`)

采用"快速路径优先"模式，所有模块通过动态 `await import()` 懒加载：

```
用户执行 claude -p "你好"
        │
        ├─ --version / -v？ → console.log(版本) → 退出 (零导入)
        ├─ --dump-system-prompt？→ 输出提示词 → 退出
        ├─ --daemon-worker？ → 启动 worker → 退出
        ├─ bridge/remote-control？ → 桥接模式 → 退出
        ├─ daemon [cmd]？ → 守护进程 → 退出
        ├─ ps/logs/attach/kill？ → 会话管理 → 退出
        ├─ --worktree --tmux？ → tmux 集成 → 退出
        │
        └─ 默认 → import('../main.js') → cliMain()
```

**设计意图**：绝大多数调用都是 `-p "一句提问"`，不能让 --version 这种零秒操作等待 29MB 的主应用加载。

### 1.2 初始化 (`entrypoints/init.ts`)

`init()` 函数被 `memoize` 包装，全局只执行一次。初始化步骤：

```
enableConfigs()                     → 启用配置系统
applySafeConfigEnvironmentVariables() → 安全阶段环境变量
applyExtraCACertsFromConfig()       → HTTPS 额外证书
setupGracefulShutdown()             → 注册信号处理器
setupShell()                        → Shell 环境
setupMTLS() / setupProxy()          → 网络层
detectRepository()                  → Git 仓库检测
loadPolicyLimits()                  → 企业策略限制
loadRemoteManagedSettings()         → MDM 远程配置
prefetchApiConnection()             → API 预连接
LSPManager.initialize()             → 语言服务器
detectJetBrains()                   → IDE 检测
fetchAccountInfo()                  → OAuth 账户
```

**延迟策略**：OpenTelemetry（~400KB）在信任对话框确认后才 import，避免未授权就上传遥测数据。

### 1.3 主应用 (`main.tsx`)

4684 行的文件执行以下操作：
1. 并行启动 MDM 子进程和 macOS 钥匙串预取
2. 导入 ~90 个模块（~135ms）
3. Feature Flag 条件加载（COORDINATOR_MODE、KAIROS 等死代码路径）
4. 序列调用：init() → 遥测 → GrowthBook → MCP 配置 → 插件 → 技能
5. 用 Commander.js 构建完整 CLI 命令树

---

## 二、对话循环（核心工作流）

### 2.1 上下文构建

每次 API 调用前，系统构建以下上下文：

```
┌──────────────────────────────────────┐
│              请求体                   │
├──────────────────────────────────────┤
│ system:  系统提示词 (~8000 tokens)    │
│          ├── 角色定义                 │
│          ├── 工具使用规范             │
│          ├── 安全规则                 │
│          └── 环境信息 (OS/Git/目录)   │
│                                      │
│ messages: 对话历史                    │
│          ├── [{role:"user", ...}]     │
│          ├── [{role:"assistant", ...}]│
│          ├── [{role:"user", ...}]     │
│          └── ...                      │
│                                      │
│ tools:    工具定义 (JSON Schema)      │
│          ├── BashTool schema          │
│          ├── FileReadTool schema      │
│          ├── FileWriteTool schema     │
│          └── ... (55+ 工具)           │
└──────────────────────────────────────┘
```

**上下文压缩**：当对话历史超出 token 预算时，`services/compact/` 自动压缩早期消息，保留关键信息。

### 2.2 API 通信

```
               Anthropic Messages API
                     │
    ┌────────────────┼────────────────┐
    ▼                ▼                ▼
 Anthropic      AWS Bedrock     Google Vertex / DeepSeek
 (ApiKey)       (IAM Creds)     (GCloud Auth / ApiKey)
    │                │                │
    └────────────────┼────────────────┘
                     │
              SSE 流式响应
                     │
           ┌─────────┴──────────┐
           ▼                    ▼
       text_delta           tool_use
       文本增量             工具调用
           │                    │
           ▼                    ▼
     实时终端渲染          执行工具 → 结果回传
```

**多 Provider 架构**：通过环境变量切换端点，统一使用 Anthropic Messages API 格式。

### 2.3 响应处理

```
SSE 事件流
    │
    ├── message_start     → 新消息开始
    ├── content_block_start → 内容块开始
    ├── text_delta        → 文本增量
    │     └── React 状态更新 → 终端实时渲染 (Markdown/代码高亮)
    ├── tool_use          → AI 请求调用工具
    │     ├── 权限检查 (ask/allow/deny)
    │     ├── 工具执行
    │     └── 结果回传 (tool_result)
    └── message_stop      → 消息结束
          └── 等待用户输入 → 下一轮循环
```

---

## 三、工具系统

### 3.1 工具注册 (`src/tools.ts`)

55+ 个内置工具，通过 `getTools(ctx)` 统一注册：

```typescript
// 每个工具遵循统一接口
interface Tool {
  name: string;           // "Bash", "Read", "Write" ...
  description: string;    // AI 可读的功能描述
  inputSchema: JSONSchema; // 参数 JSON Schema
  execute(ctx): Promise<ToolResult>;
  renderResult?(result): ReactElement;
  isEnabled?(ctx): boolean;
}
```

### 3.2 工具分类

| 类别 | 工具 | 核心能力 |
|------|------|----------|
| **文件** | Read/Write/Edit/Notebook | 文件 CRUD、差异对比 |
| **命令** | Bash/PowerShell | Shell 执行、安全沙箱 |
| **搜索** | Grep/Glob/ToolSearch | 代码搜索、文件匹配 |
| **Web** | WebFetch/WebSearch/Browser | 网页抓取、搜索 |
| **Agent** | AgentTool (20 文件) | 子 Agent 创建/管理 |
| **MCP** | MCPTool/ListMcpResources | MCP 协议集成 |
| **任务** | TaskCreate/Get/List/Update | CRUD 任务管理 |
| **UI** | AskUserQuestion/TodoWrite | 用户交互 |

### 3.3 工具执行流程

```
AI 返回 tool_use 块
        │
        ▼
toolOrchestration.ts (编排)
        │
        ├─ 1. 权限检查
        │     ├── allow 列表 → 直接执行
        │     ├── deny 列表 → 拒绝
        │     └── ask → 弹出确认对话框 (React 组件)
        │
        ├─ 2. PreToolUse Hook
        │     └── 用户自定义前置钩子
        │
        ├─ 3. 执行工具
        │     ├── 参数校验 (JSON Schema)
        │     ├── StreamingToolExecutor (流式输出)
        │     └── 捕获 stdout/stderr/exitCode
        │
        └─ 4. PostToolUse Hook
              └── 用户自定义后置钩子
        │
        └─ 5. 结果回传 API
              └── tool_result 块 → 对话继续
```

### 3.4 BashTool 安全机制

```
BashTool 执行前安全检查：
├── 命令语义分析 (commandSemantics.ts)
├── 危险命令检测 (destructiveCommandWarning.ts)
├── 路径验证 (pathValidation.ts)
├── 只读模式 (readOnlyValidation.ts)
├── 沙箱执行 (shouldUseSandbox.ts)
│   └── bubblewrap / seccomp 隔离
└── 审批模式 (requiresApproval)
```

---

## 四、UI 渲染层

### 4.1 自定义 Ink 渲染器

从零实现的 React 调和器，运行在终端而非 DOM：

```
React 组件树 (144 个组件)
        │
        ▼
reconciler.ts           ← 自定义调和器 (不是 React-DOM)
        │
        ▼
layout/ (Yoga)           ← Flexbox 布局引擎 (C→WASM→JS)
        │ 计算每个元素的位置和尺寸
        ▼
render-node-to-output.ts ← 将节点树转为 ANSI 转义序列
        │
        ▼
render-to-screen.ts      ← 与上一帧对比，只输出差异部分
        │
        ▼
终端 stdout              ← 最终渲染
```

### 4.2 组件系统

```
App.tsx                  ← 根组件，全局状态管理
├── Messages.tsx         ← 消息列表容器
│   └── Message.tsx      ← 单条消息 (文本 + 工具调用)
│       ├── Markdown.tsx      ← Markdown 渲染
│       │   └── HighlightedCode.tsx  ← 代码高亮 (highlight.js)
│       └── StructuredDiff.tsx ← 代码差异对比
├── TextInput.tsx         ← 主输入框
│   ├── BaseTextInput.tsx      ← 基础文本输入
│   └── VimTextInput.tsx       ← Vim 模式
├── StatusLine.tsx        ← 状态栏 (token用量/模型/会话)
├── ThinkingToggle.tsx    ← 思考模式开关
├── ModelPicker.tsx       ← 模型选择器
└── TrustDialog/          ← 信任/权限对话框
```

### 4.3 终端组件库

```
ink/components/
├── Box          ← Flexbox 容器 (类似 div)
├── Text         ← 文本节点 (类似 span)
├── ScrollBox    ← 虚拟滚动 (类似 overflow:scroll)
├── Link         ← 超链接 (OSC 8 终端协议)
├── Button       ← 按钮组件
├── Newline      ← 换行
└── Spacer       ← 弹性空间 (flex-grow)
```

---

## 五、Feature Flag 系统

### 5.1 架构原理

```
开发环境运行时                  master 分支 (已内联)
feature('AUTO_MODE')  ←→  true/false (构建时替换)
       │
       ▼
bun build --compile 进行死代码消除 (Dead Code Elimination)
       │
       ▼
产物 dist/claude 不含未启用功能代码 (~50%代码被裁掉)
```

### 5.2 已启用 Flag (48 个)

| 类别 | Flag | 功能 |
|------|------|------|
| 自动化 | AUTO_MODE, PLAN_MODE, BRIEF_MODE | 自动/计划/简报模式 |
| 工具 | MCP_TOOLS, CHUNKED_MCP, CODE_EDITOR_TOOLS | MCP/编辑器工具 |
| 协作 | TEAMS, COORDINATOR_MODE | 团队/协调器 |
| UI | AUTO_THEME, TOKEN_BUDGET, PROGRESS_SUMMARIES | 自动主题/预算/进度 |
| 后台 | BG_SESSIONS, DAEMON, DAEMON_BG, SCHEDULED_TASKS | 后台会话/定时任务 |
| 插件 | PLUGINS, SKILLS, MCP_SKILLS | 插件/技能系统 |
| 平台 | BYOC_ENVIRONMENT_RUNNER, SELF_HOSTED_RUNNER | BYOC/自托管 |

如需调整 Flag，从 `orig` 分支提取原始文件修改 `ENABLED_FLAGS` 集合后重新替换。

---

## 六、MCP 协议集成

### 6.1 架构

Claude Code 同时是 MCP 的**客户端**和**服务端**：

```
作为 MCP 客户端 (service/mcp/)       作为 MCP 服务端 (entrypoints/mcp.ts)
┌──────────────────────────┐         ┌─────────────────────────┐
│ 连接外部 MCP 服务器       │         │ 将内置工具暴露为 MCP 服务│
│ ┌──────────────────────┐ │         │ ┌─────────────────────┐ │
│ │ MCPConnectionManager │ │         │ │ startMCPServer()    │ │
│ │ ├── OAuth 认证       │ │         │ │ ├── ListTools       │ │
│ │ ├── SdkControlTransport│        │ │ ├── CallTool       │ │
│ │ ├── InProcessTransport│ │        │ │ └── stdio 传输     │ │
│ │ └── 工具/资源/命令代理│ │         │ └─────────────────────┘ │
│ └──────────────────────┘ │         └─────────────────────────┘
└──────────────────────────┘
```

### 6.2 工作流

```
外部 MCP 服务器 ──连接──→ Claude Code ──调用──→ AI API
 (提供额外工具)            (作为客户端)          (消费工具)
```

---

## 七、会话与状态管理

### 7.1 会话生命周期

```
新会话 (claude)
    │
    ├── 加载 ~/.claude/settings.json
    ├── 加载项目级 .claude/settings.local.json
    ├── 检测 Git 仓库
    ├── 构建系统提示词
    └── 进入对话循环

恢复会话 (claude -c)
    ├── 读取 ~/.claude/projects/<hash>.jsonl
    ├── 恢复对话历史
    └── 进入对话循环

后台会话 (claude --bg)
    ├── fork 子进程
    ├── 写入 ~/.claude/sessions/<id>.json
    └── 通过 ps/logs/attach/kill 管理
```

### 7.2 关键状态

```
bootstrap/state.ts          ← 全局单例状态
├── sessionId               ← 会话 UUID
├── isReplBridgeActive      ← 桥接模式标记
├── model                   ← 当前模型
└── tokenBudget             ← Token 预算

context.ts                  ← 上下文管理器
├── systemContext           ← 系统级上下文
└── userContext             ← 用户级上下文

history.ts                  ← 对话历史
└── messages[]              ← 完整消息数组
```

---

## 八、构建与分发

### 8.1 构建流程

```
bun install                    → 安装 317 个依赖包
bun run build                  → 单行命令完成构建

等价于：
bun build ./src/entrypoints/cli.tsx --compile --outfile dist/claude

原理：
  2100+ 个 .ts/.tsx 文件
  → Bun 解析 import 依赖图
  → Tree-shaking 去除死代码
  → 打包为单个 JS bundle
  → --compile 嵌入 Bun 运行时
  → 输出 dist/claude (116MB, 自包含原生二进制)
```

### 8.2 构建产物对比

| | `--target node` | `--compile` (当前) |
|---|---|---|
| 产物 | `cli.js` (29MB) | `claude` (116MB) |
| 运行 | `node cli.js` | `./claude` |
| 额外依赖 | Node.js >= 18 | 无 |
| 分发方式 | npm 包 | 单文件复制 |
| 和官网一致？ | ❌ | ✅ |

---

## 九、数据流总结

```
用户输入 "运行 npm install"
        │
        ▼
cli.tsx (路由) → main.tsx (主应用)
        │
        ▼
对话循环：
  ① 构建上下文 (系统提示 + 历史 + 工具定义)
  ② API 请求 (Anthropic Messages API via SSE)
  ③ 流式解析响应
     ├── text_delta → React 组件 → Markdown 渲染 → 终端输出
     └── tool_use (AI想执行命令)
          ├── 权限检查 → 允许/拒绝/询问
          ├── 执行 BashTool
          │   ├── 安全分析 (命令语义/路径验证)
          │   ├── execa("npm install")
          │   └── 捕获输出
          └── tool_result → 追加到消息历史 → 返回步骤①
  ④ AI 分析结果 → 继续或结束
        │
        ▼
用户看到 "npm install 已完成，安装了 42 个包"
```
