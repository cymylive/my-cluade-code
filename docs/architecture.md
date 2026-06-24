# Claude Code v2.1.88 完整架构文档

## 一、项目概述

Claude Code 是 Anthropic 推出的 AI 编程助手命令行工具。本项目从 `@anthropic-ai/claude-code@2.1.88` 的 Source Map（57MB）完整还原了 2100+ 个 TypeScript/TSX 源文件，可独立构建运行。

- **版本**: 2.1.88
- **构建工具**: Bun（打包器，`bun scripts/build.ts`）
- **运行时**: Node.js >= 18
- **技术栈**: React 19 + 自定义 Ink 终端渲染器 + Commander.js CLI + MCP 协议 + GrowthBook Feature Flag

---

## 二、整体架构图

```
┌────────────────────────────────────────────────────────────────────┐
│                        CLI 入口层                                  │
│  cli.tsx (快速路由) → main.tsx (主应用) → replLauncher.tsx (REPL) │
├────────────────────────────────────────────────────────────────────┤
│                    Commander.js CLI 框架层                          │
│       commands/ (106 个用户子命令) + cli/ (底层处理器/传输)          │
├────────────────────────────────────────────────────────────────────┤
│                         工具执行层                                  │
│    tools/ (55+ 内置工具: Bash, File, Agent, MCP, Task, Skill...)   │
├────────────────────────────────────────────────────────────────────┤
│                         核心服务层                                  │
│    services/ (api/mcp/lsp/oauth/plugins/analytics/policyLimits)    │
├────────────────────────────────────────────────────────────────────┤
│                         UI 渲染层                                   │
│    components/ (144 React 终端组件) + ink/ (自定义 Ink 渲染器)      │
├────────────────────────────────────────────────────────────────────┤
│                        基础设施层                                   │
│   shims/ stubs/ native-ts/ _vendored/ utils/ constants/            │
└────────────────────────────────────────────────────────────────────┘
```

---

## 三、入口层架构

### 3.1 入口点 (`src/entrypoints/`)

#### 3.1.1 `cli.tsx` — 主 CLI 入口（316 行）

采用**快速路径优先**策略，所有模块通过动态 `await import()` 延迟加载：

```
用户执行 claude 命令
        │
        ▼
┌───────────────────┐
│ MACRO 全局初始化   │  ← 版本号、构建时间等常量
│ COREPACK bugfix   │  ← 禁用 corepack 自动锁定
│ CCR 堆内存调整     │  ← 远程环境设置 max-old-space-size=8192
└───────────────────┘
        │
        ▼
   [解析命令行参数]
        │
   ┌────┼─────────────────────────────────────┐
   ▼    ▼         ▼          ▼          ▼      ▼
 --version  --daemon-  remote-   daemon    bg     templates
 --dump-    worker    control   ps/logs  resume   --new
 system-                        attach   --bg    --list
 prompt                         kill            --reply
   │         │         │          │          │      │
   ▼         ▼         ▼          ▼          ▼      ▼
   fast     fast      fast       fast       fast    fast
  return   return    return     return     return   return
   │
   ▼ (默认)
┌───────────────────┐
│ await import()    │  ← 延迟加载完整 main.tsx（~4684 行）
│  '../main.js'     │
└───────────────────┘
```

快速命令列表：
- `--version`：输出版本号后立即退出
- `--dump-system-prompt`：导出系统提示词
- `--daemon-worker=<kind>`：启动 daemon 工作进程
- `remote-control / bridge`：远程控制模式
- `daemon [subcommand]`：长期运行守护进程
- `ps|logs|attach|kill / --bg`：后台会话管理
- `new|list|reply`：模板作业
- `environment-runner`：BYOC 无头运行器
- `self-hosted-runner`：自托管运行器
- `--worktree --tmux`：工作树/tmux 集成

#### 3.1.2 `init.ts` — 初始化序列（340 行）

`init()` 函数被 `memoize` 包装，确保全局只执行一次。初始化步骤：

```
1. enableConfigs()                  → 启用配置系统
2. applySafeConfigEnvironmentVariables()  → 应用安全环境变量
3. applyExtraCACertsFromConfig()    → 加载额外 CA 证书
4. setupGracefulShutdown()          → 注册优雅关闭
5. 遥测/日志初始化                    → GrowthBook + OpenTelemetry（延迟加载，~400KB）
6. setupShell()                     → Shell 环境设置
7. setupMTLS()                      → mTLS 双向认证
8. setupProxy()                     → HTTP 代理配置
9. detectRepository()               → 检测 Git 仓库
10. loadPolicyLimits()              → 加载策略限制
11. loadRemoteManagedSettings()     → 加载远程托管设置
12. prefetchApiConnection()         → API 预连接
13. LSPManager.initialize()         → LSP 管理器初始化
14. ensureScratchDir()              → 临时目录创建
15. detectJetBrains()               → JetBrains IDE 检测
16. fetchAccountInfo()              → OAuth 账户信息
```

**关键设计**：OpenTelemetry（~400KB）通过动态 `import()` 延迟到信任对话框建立后才加载。

#### 3.1.3 `mcp.ts` — MCP 服务器入口（196 行）

将 Claude Code 作为标准 MCP 服务器暴露，注册名为 `claude/tengu`：
- 通过 stdio 传输运行
- 列出所有内置工具作为 MCP 工具端点
- 内置 LRU 文件读取缓存（100 文件，25MB 限制）

---

## 四、主应用层 (`main.tsx`)

### 4.1 启动流程

```
main.tsx (4684 行)
│
├─ [立即执行] 并行副作用
│   ├── startMdmRawRead()          → MDM 子进程（plutil/reg query）
│   └── startKeychainPrefetch()    → macOS 钥匙串预取（OAuth + API Key）
│
├─ [模块导入] ~135ms
│   └── ~90 个模块的静态 import
│
├─ [Feature Flag 条件加载]
│   ├── COORDINATOR_MODE → require('./coordinator/coordinatorMode.js')
│   └── KAIROS           → require('./assistant/index.js')
│
├─ [序列化执行]
│   ├── init()                     → 初始化序列
│   ├── initializeTelemetryAfterTrust()  → 信任后遥测
│   ├── initializeGrowthBook()     → GrowthBook 初始化
│   ├── fetchBootstrapData()       → API 引导数据
│   ├── refreshRemoteManagedSettings()   → 远程设置刷新
│   ├── loadPolicyLimits()         → 策略限制
│   ├── loadMCPConfig()            → MCP 配置加载
│   ├── loadPlugins()              → 插件加载
│   ├── loadSkills()               → 技能加载
│   └── getTools()                 → 工具注册
│
└─ [Commander.js 命令注册]
    └── 构建完整的 CLI 命令树
```

### 4.2 Commander.js 命令树

`main.tsx` 中通过 Commander.js 注册了所有用户的 CLI 子命令：

```
claude [主命令]
├── -p, --print <query>          → 非交互模式，单次问答
├── -c, --continue                → 继续上次对话
├── --model <model>              → 指定模型
├── --output-format <format>     → 输出格式（text/json/stream-json）
├── --allowedTools <tools>       → 允许的工具白名单
├── --disallowedTools <tools>    → 工具黑名单
├── --system-prompt <prompt>     → 自定义系统提示词
├── --append-system-prompt <str> → 追加系统提示词
├── --max-turns <n>              → 最大对话轮次
├── --verbose / --debug          → 调试模式
│
├── `子命令` (来自 commands/)
│   ├── config                   → 配置管理
│   ├── mcp                      → MCP 服务器管理
│   ├── model                    → 模型选择
│   ├── agents                   → Agent 管理
│   ├── skills                   → 技能管理
│   ├── permissions              → 权限管理
│   ├── hooks                    → Hook 管理
│   ├── update / upgrade         → 版本更新
│   ├── doctor                   → 诊断工具
│   ├── login / logout           → 认证
│   └── ...（106 个子命令）
```

---

## 五、Feature Flag 系统

### 5.1 设计理念

核心架构模式，基于构建时代码消除（build-time dead code elimination）：

```
开发环境                          构建时 (bun build)
feature('AUTO_MODE')  ────────►  true / false 字面量
                                       │
                                       ▼
                                Bun 打包器摇树消除死代码
                                       │
                                       ▼
                                dist/cli.js（不含死代码）
```

### 5.2 运行时机制

- **开发环境**：`bunfig.toml` 预加载 `src/shims/bun-bundle.ts`，运行时通过 `ENABLED_FLAGS` Set 判断
- **构建时**：`scripts/build.ts` 第 2 步将 `feature('FLAG')` 替换为布尔字面量

### 5.3 当前启用的 Feature Flag（48+ 个）

| 分类 | Flag | 功能 |
|------|------|------|
| **会话管理** | `BG_SESSIONS`, `DAEMON_BG` | 后台会话、守护进程 |
| **协作** | `TEAMS`, `COORDINATOR_MODE` | 团队协作、协调器模式 |
| **自动化** | `AUTO_MODE`, `PLAN_MODE` | 自动模式、计划模式 |
| **工具扩展** | `MCP_TOOLS`, `CHUNKED_MCP` | MCP 工具、分块 MCP |
| **代码编辑** | `CODE_EDITOR_TOOLS`, `CODE_EDITOR_PERMISSIONS` | 代码编辑器工具与权限 |
| **AI 能力** | `VERIFICATION_AGENT`, `AGENT_MEMORY_SNAPSHOT` | 验证 Agent、内存快照 |
| **插件/技能** | `PLUGINS`, `SKILLS` | 插件系统、技能系统 |
| **工作区** | `WORKTREES`, `SCHEDULED_TASKS` | 工作树、定时任务 |
| **UI/UX** | `AUTO_THEME`, `BRIEF_MODE`, `TOKEN_BUDGET` | 自动主题、简报模式、Token 预算 |
| **平台** | `BYOC_ENVIRONMENT_RUNNER`, `SELF_HOSTED_RUNNER` | BYOC 运行器、自托管 |
| **遥测** | `MEMORY_SHAPE_TELEMETRY` | 内存形状遥测 |
| **远程** | `CCR_MIRROR`, `CCR_REMOTE_SETUP`, `CCR_AUTO_CONNECT` | 远程镜像/设置/自动连接 |
| **其他** | `BASH_CLASSIFIER`, `TRANSCRIPT_CLASSIFIER`, `TREE_SITTER_BASH_SHADOW` | 分类器 |

---

## 六、工具系统（Tool System）

### 6.1 工具注册架构

```
src/tools.ts (工具注册中心)
       │
       ├── getTools(ctx) → Tool[]
       │     ├── BashTool          ← 命令执行
       │     ├── FileReadTool      ← 文件读取
       │     ├── FileWriteTool     ← 文件写入
       │     ├── FileEditTool      ← 文件编辑
       │     ├── GrepTool          ← 内容搜索
       │     ├── GlobTool          ← 文件匹配
       │     ├── WebFetchTool      ← 网页抓取
       │     ├── WebSearchTool     ← 网页搜索
       │     ├── MCPTool           ← MCP 工具代理
       │     ├── AgentTool         ← Agent 执行
       │     ├── TaskCreateTool    ← 任务创建
       │     ├── SkillTool         ← 技能执行
       │     ├── LSPTool           ← LSP 操作
       │     ├── TodoWriteTool     ← TODO 管理
       │     ├── AskUserQuestionTool ← 用户交互
       │     ├── NotebookEditTool  ← Notebook 编辑
       │     └── ... (55+ 工具)
       │
       └── 每个工具实现由 3-5 个文件组成：
             ├── <Tool>.ts/.tsx     ← 工具定义 + execute()
             ├── UI.tsx             ← Ink 终端渲染
             ├── prompt.ts          ← AI 提示词描述
             ├── utils.ts           ← 工具辅助函数
             └── constants.ts       ← 常量配置
```

### 6.2 工具分类

| 类别 | 工具 | 说明 |
|------|------|------|
| **文件操作** | FileReadTool, FileWriteTool, FileEditTool, NotebookEditTool | 文件读/写/编辑，支持图片读取 |
| **命令执行** | BashTool, PowerShellTool | Shell 命令执行，含安全限制 |
| **代码搜索** | GrepTool, GlobTool, ToolSearchTool | 文本搜索、文件匹配、工具搜索 |
| **Web 能力** | WebFetchTool, WebSearchTool, WebBrowserTool | 网页抓取/搜索/浏览器 |
| **Agent 系统** | AgentTool (20 文件) | 子 Agent 创建/恢复/管理 |
| **MCP 集成** | MCPTool, ReadMcpResourceTool, ListMcpResourcesTool | MCP 工具/资源访问 |
| **任务管理** | TaskCreateTool, TaskGetTool, TaskListTool, TaskUpdateTool, TaskStopTool | CRUD 任务操作 |
| **协作** | TeamCreateTool, TeamDeleteTool, SendMessageTool | 团队协作 |
| **LSP** | LSPTool | 语言服务器协议操作 |
| **计划** | EnterPlanModeTool, ExitPlanModeTool, VerifyPlanExecutionTool | 计划模式 |
| **工作树** | EnterWorktreeTool, ExitWorktreeTool | Git 工作树管理 |
| **其他** | SkillTool, ConfigTool, TodoWriteTool, AskUserQuestionTool, BriefTool, SnipTool, SendUserFileTool, Cron 系列, MonitorTool, TerminalCaptureTool | 辅助功能 |

### 6.3 Tool 接口

```typescript
interface Tool {
  name: string;                    // 工具唯一名称
  description: string;             // AI 可读描述
  inputSchema: ToolInputJSONSchema; // JSON Schema 参数定义
  execute(context: ToolContext): Promise<ToolResult>;
  renderResult?(result: ToolResult): ReactElement; // 终端 UI 渲染
  isEnabled?(context: ToolContext): boolean;       // 条件启用
  userFacingName?(): string;       // 用户界面显示名称
}
```

---

## 七、UI 渲染层

### 7.1 自定义 Ink 渲染器 (`src/ink/`, 51 个文件)

从零实现的 React 调和器（Reconciler），专为终端 UI 设计：

```
┌─────────────────────────────────────────┐
│            React 19 组件层               │
│  components/ (144 个终端 UI 组件)        │
├─────────────────────────────────────────┤
│         自定义 Ink 调和器                │
│  reconciler.ts → renderer.ts            │
│  ├── DOM 模拟层 (dom.ts)                │
│  ├── Flexbox 布局引擎 (layout/)         │
│  │   └── Yoga Layout (yoga/)           │
│  ├── 终端输出 (output.ts)              │
│  └── 渲染管线                           │
│      ├── render-node-to-output.ts →    │
│      │   将 React 节点转为 ANSI 输出    │
│      └── render-to-screen.ts →         │
│          屏幕更新 + 差异计算            │
├─────────────────────────────────────────┤
│         终端抽象层 (termio/)            │
│  ├── ANSI 转义序列解析器                │
│  │   └── CSI/OSC/DEC/SGR/ESC 完整支持  │
│  ├── 键盘输入解析 (parse-keypress.ts)  │
│  └── 屏幕缓冲区 (screen.ts)            │
├─────────────────────────────────────────┤
│          事件系统 (events/)              │
│  ├── input-event, keyboard-event       │
│  ├── click-event, paste-event          │
│  ├── resize-event, focus-event         │
│  └── terminal-event 分发器             │
├─────────────────────────────────────────┤
│          组件库 (ink/components/)        │
│  ├── Box, Text, Newline, Spacer        │
│  ├── Link, Button                       │
│  ├── ScrollBox (虚拟滚动)              │
│  └── App, AppContext                    │
├─────────────────────────────────────────┤
│          Hooks (ink/hooks/)              │
│  ├── use-input, use-app                │
│  ├── use-terminal-focus                │
│  ├── use-search-highlight              │
│  └── use-animation-frame               │
└─────────────────────────────────────────┘
```

### 7.2 核心终端组件 (`src/components/`, 144 个条目)

| 组件 | 文件 | 功能 |
|------|------|------|
| **主界面** | `App.tsx` | 应用根组件，管理全局状态 |
| **消息系统** | `Message.tsx`, `Messages.tsx` | 单条/多条消息渲染 |
| **输入系统** | `TextInput.tsx`, `BaseTextInput.tsx`, `VimTextInput.tsx` | 文本输入（含 Vim 模式） |
| **状态栏** | `StatusLine.tsx` | 底部状态信息 |
| **Markdown** | `Markdown.tsx`, `HighlightedCode.tsx` | Markdown + 代码高亮渲染 |
| **差异对比** | `StructuredDiff.tsx` | 结构化代码差异 |
| **模型选择** | `ModelPicker.tsx` | 模型切换 UI |
| **主题** | `ThemePicker.tsx` | 主题切换 UI |
| **信任** | `TrustDialog/` | 信任对话框（安全确认） |
| **权限** | `permissions/` | 权限确认对话框 |
| **Agent** | `agents/` | Agent 管理 UI |
| **任务** | `tasks/` | 任务管理 UI |
| **MCP** | `mcp/` | MCP 连接管理 UI |
| **反馈** | `Feedback.tsx`, `FeedbackSurvey/` | 用户反馈系统 |
| **入门** | `Onboarding.tsx` | 新用户引导 |
| **通知** | 多个通知/对话框组件 | 各类提示和警告 |
| **设计系统** | `design-system/` | 设计常量和主题 |
| **通用 UI** | `ui/` | 通用 UI 组件 |

### 7.3 渲染流程

```
React 组件树
    │
    ▼
Ink Reconciler (reconciler.ts)
    │ 创建/更新/删除节点
    ▼
Yoga Layout Engine (layout/)
    │ Flexbox 布局计算（x, y, width, height）
    ▼
DOM Node Tree (dom.ts)
    │ 终端节点树（Box → Text → string）
    ▼
Render Node to Output (render-node-to-output.ts)
    │ 将节点树转为 ANSI 转义序列输出
    ▼
Screen Diff + Render (render-to-screen.ts)
    │ 与上一帧对比，只输出变化部分
    ▼
Terminal Output (stdout)
```

---

## 八、核心服务层 (`src/services/`)

### 8.1 API 服务 (`services/api/`)

| 模块 | 功能 |
|------|------|
| `bootstrap.ts` | API 引导数据（预取连接参数） |
| `claude.ts` | 核心 Claude API 调用 |
| `client.ts` | HTTP 客户端（重试、超时、拦截器） |
| `errors.ts`, `errorUtils.ts` | 错误类型和处理 |
| `filesApi.ts` | 文件上传/下载 API |
| `usage.ts`, `emptyUsage.ts` | Token 用量跟踪 |
| `sessionIngress.ts` | 会话入口 |
| `logging.ts`, `metricsOptOut.ts` | 日志和指标退出 |
| `grove.ts` | Grove 功能 API |
| `overageCreditGrant.ts` | 超额信用授权 |
| `referral.ts`, `ultrareviewQuota.ts` | 推荐和审查配额 |
| `adminRequests.ts` | 管理员请求 |
| `firstTokenDate.ts`, `promptCacheBreakDetection.ts` | 首 Token 检测、缓存检测 |

### 8.2 MCP 服务 (`services/mcp/`, 23 个文件)

```
MCP 服务层
├── MCPConnectionManager.tsx     → 连接生命周期管理（React 组件）
├── client.ts                   → MCP 客户端：工具/命令/资源获取
├── config.ts                   → 配置解析（项目/全局/企业三级）
├── types.ts                    → 类型定义 (McpSdkServerConfig, McpServerConfig)
│
├── 认证层
│   ├── auth.ts                 → OAuth 认证流程
│   ├── xaa.ts                  → XAA 跨账户访问
│   ├── xaaIdpLogin.ts          → XAA IdP 登录
│   ├── oauthPort.ts            → 本地 OAuth 端口处理
│   └── headersHelper.ts        → HTTP 头辅助
│
├── 连接层
│   ├── SdkControlTransport.ts  → SDK 控制传输层
│   ├── InProcessTransport.ts   → 进程内传输
│   └── vscodeSdkMcp.ts         → VSCode SDK MCP 集成
│
├── 权限层
│   ├── channelPermissions.ts   → 频道权限管理
│   ├── channelAllowlist.ts     → 频道白名单
│   ├── channelNotification.ts  → 频道通知
│   └── elicitationHandler.ts   → 用户征询处理
│
├── 工具层
│   ├── officialRegistry.ts     → 官方 MCP 注册表预取
│   ├── claudeai.ts             → Claude.ai MCP 配置获取
│   ├── utils.ts                → 工具函数
│   ├── mcpStringUtils.ts       → 字符串工具
│   └── normalization.ts        → 配置规范化
│
└── useManageMCPConnections.ts  → 管理 MCP 连接的 React Hook
```

### 8.3 分析服务 (`services/analytics/`)

| 模块 | 功能 |
|------|------|
| `growthbook.ts` | GrowthBook Feature Flag（A/B 测试、功能发布） |
| `firstPartyEventLogger.ts` | 一方事件日志 |

### 8.4 其他核心服务

| 服务 | 功能 |
|------|------|
| `lsp/` | LSP 服务器管理（启动、停止、诊断） |
| `plugins/` | 插件系统（CLI 命令接口） |
| `oauth/` | OAuth 认证集成 |
| `policyLimits/` | 策略限制执行（速率限制、用量配额） |
| `remoteManagedSettings/` | 远程托管设置（MDM/企业配置） |
| `compact/` | 上下文压缩（对话历史压缩） |
| `contextCollapse/` | 上下文折叠策略 |
| `SessionMemory/` | 会话内存管理 |
| `sessionTranscript/` | 会话转录 |
| `teamMemorySync/` | 团队内存同步 |
| `settingsSync/` | 设置同步 |
| `skillSearch/` | 技能搜索 |
| `tools/` | 工具执行器（StreamingToolExecutor, toolExecution, toolOrchestration） |
| `AgentSummary/` | Agent 摘要 |
| `extractMemories/` | 内存提取 |
| `MagicDocs/` | 魔方文档 |
| `PromptSuggestion/` | 提示词建议 |
| `tips/` | 使用技巧 |
| `toolUseSummary/` | 工具使用摘要 |
| `autoDream/` | 自动 Dream 功能 |
| `notifier.ts` | 系统通知 |
| `preventSleep.ts` | 防止系统休眠 |
| `vcr.ts` | VCR 录制回放 |
| `voiceKeyterms.ts` | 语音关键词 |
| `voiceStreamSTT.ts` | 语音流语音转文字 |

---

## 九、数据流架构

### 9.1 单次对话流程图

```
用户输入
    │
    ▼
TextInput (终端输入)
    │
    ▼
Commander.js 解析命令参数
    │
    ▼
┌──────────────────────────────────┐
│     对话循环（Conversation Loop） │
│                                  │
│  1. 构建上下文                    │
│     ├── 系统提示词 (system prompt)│
│     ├── 对话历史 (history)        │
│     ├── 工具定义 (tool schemas)   │
│     ├── 文件上下文 (context)      │
│     └── 内存快照 (memory)         │
│                                  │
│  2. API 调用                      │
│     └── Anthropic API / Bedrock  │
│         / Vertex / 自定义端点     │
│                                  │
│  3. 解析响应                      │
│     ├── 文本内容 → Markdown 渲染  │
│     └── 工具调用 → 执行工具       │
│                                  │
│  4. 渲染输出                      │
│     ├── Message 组件 → 终端       │
│     ├── 流式输出 (streaming)      │
│     └── 工具调用进度              │
│                                  │
│  5. 等待用户回应                  │
│     └── 返回步骤 1               │
└──────────────────────────────────┘
```

### 9.2 工具调用流程

```
AI 返回 tool_use 块
        │
        ▼
toolOrchestration.ts (工具编排)
        │
        ├── 权限检查 (permissions)
        │   └── 需要用户确认？→ 暂停等待
        │
        ├── toolHooks.ts (Hook 系统)
        │   └── PreToolUse / PostToolUse hooks
        │
        ├── toolExecution.ts (工具执行)
        │   ├── StreamingToolExecutor (流式执行)
        │   ├── 参数验证 (JSON Schema)
        │   ├── 执行工具逻辑
        │   └── 捕获输出
        │
        └── 结果返回 AI
            ├── tool_result 块
            └── 继续对话
```

### 9.3 消息系统

```
src/messages/ (消息边界类型)

UserMessage       ← 用户输入
AssistantMessage  ← AI 回复（文本 + 工具调用）
SystemMessage     ← 系统消息
ToolResult        ← 工具执行结果
Error             ← 错误信息
```

---

## 十、多 Provider 架构

### 10.1 API 分发

```
Claude API Client
        │
   ┌────┼─────────────┬──────────────┐
   ▼    ▼             ▼              ▼
Anthropic    AWS Bedrock    Vertex AI    自定义端点
(ApiKey)    (AwsCreds)    (GcpCreds)   (Proxy/DSS)
   │         │             │              │
   └─────────┴─────────────┴──────────────┘
                    │
                    ▼
              HTTP 请求层
         (SSE 流式 / JSON)
```

### 10.2 环境变量切换

| Provider | 变量 | 说明 |
|----------|------|------|
| Anthropic (默认) | `ANTHROPIC_API_KEY` | 直接 API 密钥 |
| AWS Bedrock | `CLAUDE_CODE_USE_BEDROCK=1` | 使用 AWS SDK |
| Google Vertex | `CLAUDE_CODE_USE_VERTEX=1` | 使用 Google Auth |
| 自定义端点 | `ANTHROPIC_BASE_URL` | 兼容 API 代理 |
| DeepSeek | 配置 `.env` 文件 | 使用 Anthropic 兼容接口 |
| OAuth | `ANTHROPIC_AUTH_TOKEN` | Bearer Token 认证 |

---

## 十一、插件与扩展架构

### 11.1 插件系统 (`src/plugins/`)

```
插件系统
├── builtinPlugins.ts       → 内置插件注册
├── bundled/index.ts        → 捆绑插件初始化
│
├── [插件加载流程]
│   ├── 扫描内置插件目录
│   ├── 扫描用户插件目录 (~/.claude/plugins/)
│   ├── 加载插件配置
│   └── 注册插件命令和工具
│
└── plugins/ 目录 (services/plugins/)
    └── CLI 命令接口、插件管理
```

### 11.2 技能系统 (`src/skills/`)

```
技能系统
├── bundled/ (19 个捆绑技能)
│   └── 预装技能定义
├── [技能加载]
│   ├── 扫描捆绑技能
│   ├── 扫描用户技能目录
│   └── 注册到 SkillTool
└── SkillTool
    └── 执行技能并注入上下文
```

### 11.3 Agent 系统 (`src/tools/AgentTool/`)

```
Agent 系统
├── 内置 Agent
│   ├── generalPurposeAgent (通用)
│   ├── exploreAgent (探索)
│   ├── planAgent (规划)
│   ├── verificationAgent (验证)
│   └── claudeCodeGuideAgent (指南)
│
├── Agent 生命周期
│   ├── AgentTool.tsx       → Agent 工具入口
│   ├── runAgent.ts         → Agent 执行引擎
│   ├── forkSubagent.ts     → 派生子 Agent
│   ├── resumeAgent.ts      → 恢复暂停的 Agent
│   └── loadAgentsDir.ts    → 从磁盘加载自定义 Agent
│
└── Agent 支持模块
    ├── builtInAgents.ts    → 内置 Agent 注册
    ├── agentMemory.ts      → Agent 内存管理
    ├── agentMemorySnapshot.ts → 内存快照
    ├── agentDisplay.ts     → 显示格式化
    └── agentColorManager.ts → 颜色管理
```

---

## 十二、后台与远程架构

### 12.1 后台会话系统

```
daemon (守护进程)
    │
    ├── daemon/main.ts           → 主进程，长期运行
    ├── daemon/workerRegistry.ts → Worker 注册和调度
    │
    ├── bg sessions              → 后台会话
    │   ├── ps / logs / attach / kill
    │   └── 会话持久化和恢复
    │
    └── scheduled tasks          → 定时任务
        └── Cron 系列工具
```

### 12.2 远程控制架构

```
Remote Control (远程控制)
├── bridge/                   → 桥接功能
│   ├── bridge mode          → 桥接模式
│   ├── bridgeClient.ts      → 桥接客户端
│   └── remoteIO.ts          → 远程 I/O
│
├── CCR (Claude Code Remote)
│   ├── CCR_MIRROR           → 远程镜像
│   ├── CCR_REMOTE_SETUP     → 远程设置
│   └── CCR_AUTO_CONNECT     → 自动连接
│
├── self-hosted-runner/      → 自托管运行器
│   └── 无头模式运行
│
└── environment-runner/      → BYOC 运行器
    └── 自带计算环境
```

### 12.3 传输层 (`src/cli/transports/`)

| 传输层 | 文件 | 说明 |
|--------|------|------|
| WebSocket | `WebSocketTransport.ts` | WebSocket 实时连接 |
| SSE | `SSETransport.ts` | 服务器发送事件 |
| CCR | `ccrClient.ts` | 远程客户端 |
| 混合 | `HybridTransport.ts` | 多传输组合 |
| 事件上传 | `SerialBatchEventUploader.ts` | 批量事件上传 |
| Worker | `WorkerStateUploader.ts` | Worker 状态上传 |
| 基类 | `Transport.ts` | 传输抽象基类 |

---

## 十三、安全与权限架构

### 13.1 权限体系

```
权限模型
├── 工具级权限
│   ├── allow (白名单)
│   ├── deny (黑名单)
│   └── ask (询问用户)
│
├── 路径级权限
│   ├── 允许/拒绝特定目录
│   └── 只读路径保护
│
├── 命令权限 (BashTool)
│   ├── bashSecurity.ts     → 命令安全分析
│   ├── pathValidation.ts   → 路径验证
│   ├── readOnlyValidation.ts → 只读验证
│   └── destructiveCommandWarning.ts → 危险命令警告
│
└── 网络权限
    ├── 域名白名单
    └── WebFetch 预批准列表
```

### 13.2 Trust Dialog（信任对话框）

```
首次使用流程
├── 显示信任对话框
├── 用户选择：
│   ├── 接受 → 允许所有工具（按需询问）
│   ├── 自定义 → 逐个设置权限
│   └── 拒绝 → 只读模式
└── 保存到 ~/.claude/settings.json
```

### 13.3 策略限制 (`services/policyLimits/`)

```
策略限制系统
├── loadPolicyLimits()       → 加载企业策略
├── isPolicyAllowed()        → 策略检查
├── refreshPolicyLimits()    → 刷新策略
└── 支持的策略类型
    ├── 速率限制 (rate limits)
    ├── 用量配额 (usage quotas)
    ├── 工具白名单/黑名单
    ├── 模型限制
    └── 文件路径限制
```

---

## 十四、构建系统架构

### 14.1 构建流程 (`scripts/build.ts`, 9 步)

```
Step 1: 复制 src/ → build-src/
         ↓
Step 2: 替换 feature('FLAG') → true/false
         ↓
Step 3: Polyfill useEffectEvent（169 个文件）
         ↓
Step 4: 查找缺失模块 (require() 扫描)
         ↓
Step 5: 为缺失模块创建 stub (export default {})
         ↓
Step 6: 修复 src/ 绝对导入 → 相对路径
         ↓
Step 7: 修复已知问题 (bootstrap/state.ts 等)
         ↓
Step 8: Bun 构建 → dist/cli.js
         bun build ./build-src/entrypoints/cli.tsx
         --outdir ./dist --target node
         ↓
Step 9: 后处理
         ├── 修补 useEffectEvent
         ├── 添加 #!/usr/bin/env node
         └── chmod +x
```

### 14.2 兼容层 (`src/shims/`)

| 文件 | 功能 |
|------|------|
| `bun-bundle.ts` | 开发时 Feature Flag 运行时（bunfig.toml 预加载） |
| `bun-bundle-shim.ts` | bun:bundle 导入的替代品 |
| `bun-polyfill.ts` | Node.js 的 Bun API polyfill |
| `react-polyfill.ts` | React 19 useEffectEvent polyfill |
| `globals.d.ts` | MACRO 常量和 Bun 命名空间的全局类型声明 |
| `macros.d.ts` | MACRO 类型声明 |
| `macros.ts` | 开发用 MACRO 全局 polyfill |

### 14.3 Stub 系统 (`src/stubs/`, 13 个文件)

| Stub | 替代的原始模块 |
|------|--------------|
| `ant-computer-use-mcp.ts` | `@ant/computer-use-mcp` |
| `ant-computer-use-swift.ts` | `@ant/computer-use-swift` |
| `ant-computer-use-input.ts` | `@ant/computer-use-input` |
| `ant-claude-for-chrome-mcp.ts` | `@ant/claude-for-chrome-mcp` |
| `anthropic-claude-agent-sdk.ts` | `@anthropic-ai/claude-agent-sdk` |
| `anthropic-mcpb.ts` | `@anthropic-ai/mcpb` |
| `anthropic-sandbox-runtime.ts` | `@anthropic-ai/sandbox-runtime` |
| `modifiers-napi.ts` | `modifiers-napi` 原生模块 |
| `audio-capture-napi.ts` | `audio-capture-napi` 原生模块 |
| `image-processor-napi.ts` | `image-processor-napi` 原生模块 |
| `url-handler-napi.ts` | `url-handler-napi` 原生模块 |
| `bun-ffi.ts` | `bun:ffi` Bun 内置模块 |
| `react-compiler-runtime.ts` | `react/compiler-runtime` |

### 14.4 原生替代 (`src/native-ts/`)

| 目录 | 替代的 N-API 模块 |
|------|------------------|
| `color-diff/` | `color-diff-napi` |
| `file-index/` | 文件索引实现 |
| `yoga-layout/` | Yoga 布局引擎绑定 |

---

## 十五、已知限制与注意事项

1. **非原始源码仓库** — 从 Source Map 还原的代码，可能有格式差异
2. **内部包仅有 Stub** — `@ant/*`、`@anthropic-ai/sandbox-runtime` 等不可用
3. **原生模块替代** — N-API 模块以 TypeScript 纯实现替代
4. **Feature Flag 限制** — 部分功能在非构建版本中不可用
5. **TTY 必需** — 交互模式需要真实 TTY 终端环境
6. **TypeScript strict: false** — 大量类型宽松处理
7. **构建仅支持 Bun** — 不可用 Node.js 或 tsc 构建
8. **无单元测试** — 仅有 `make test` 冒烟测试
