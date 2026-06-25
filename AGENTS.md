# AGENTS.md — Claude Code v2.1.88

## 项目性质

从 `@anthropic-ai/claude-code@2.1.88` 的 Source Map 还原的 2100+ TypeScript 文件，非原始源码仓库。可独立构建运行，但内部 Anthropic 包仅有 stub。

**分支说明**：
- `orig` — 原始还原源码（`feature('FLAG')` 未内联、`src/` 绝对路径），仅作参考，不再改动
- `master` — 开发分支，`claude/src/` 已是可直接编译的源码（feature 已内联、import 已修正、stub 已生成）

## 构建

- **必须用 Bun 构建**：`bun run build`（不可用 node/tsc）
- **构建流程**：`bun build src/entrypoints/cli.tsx --compile --outfile dist/claude`（~0.5s）
- 产物：`claude/dist/claude`（~116MB，自包含原生二进制，无需 Node.js）
- 运行：`./dist/claude -p "hello"`（在 `claude/` 目录下）
- 类型检查：`tsc --noEmit`（`npm run typecheck`，仅检查不产出）

## 开发环境

推荐使用 Docker 容器化开发，避免环境差异：

```bash
make all         # 一键：镜像构建 → 安装依赖 → 编译 → 冒烟测试
make image       # 构建 Docker 镜像
make install     # 安装依赖（bun install）
make cc-build    # 构建项目（~0.5s）
make cc-typecheck# 类型检查
make cc-test     # 冒烟测试
make cc-run ARGS="-p '你好'"  # 交互运行
make shell       # 进入容器交互 Shell
make clean       # 清理 claude/dist/ mcc/dist/ node_modules/
```

> `make build / test / run` 是 `cc-build / cc-test / cc-run` 的快捷别名。

容器使用 `--network=host` 和宿主机 UID/GID 映射，`.env` 文件自动注入。

## .env 格式注意事项

**值不加引号**。Docker `--env-file` 会将引号当作字面量，导致 API 请求报 `TypeError: Invalid URL`。

正确：`ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic`
错误：`ANTHROPIC_BASE_URL="https://api.deepseek.com/anthropic"`

`.env` 已在 `.gitignore` 中，**严禁提交**（包含 API 密钥）。

**DeepSeek 完整 .env 模板**（与官方推荐一致）：

```ini
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=你的密钥
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash
CLAUDE_CODE_EFFORT_LEVEL=max
```

## 架构要点

### Feature Flag 系统
核心架构模式。`feature('FLAG')` 已在 `master` 分支内联为布尔字面量。如需修改 flag 启用状态，直接编辑源码中的 `true`/`false` 即可（原始未内联代码在 `orig` 分支）。

### 入口点架构
`src/entrypoints/cli.tsx` — 主入口，使用延迟 `await import()` 实现快速路径：
- `--version` / `--dump-system-prompt` 等常用命令快速返回
- 完整应用通过 `main.tsx` 延迟加载

### 技术栈
- React 19 + **自定义 Ink 实现**（终端 UI，非标准 Ink）
- Commander.js（CLI 框架）
- MCP 协议（客户端 + 服务端）
- GrowthBook（feature flag）+ OpenTelemetry（遥测）

### 关键目录
| 目录 | 作用 |
|------|------|
| `claude/src/entrypoints/` | CLI/SDK/MCP 入口 |
| `claude/src/tools/` | 59 个内置工具模块 |
| `claude/src/services/` | 核心服务（API、MCP、OAuth、插件等）|
| `claude/src/components/` | 144 React 终端 UI 组件 |
| `claude/src/ink/` | 自定义 Ink 渲染器（51 文件）|
| `claude/src/shims/` | Bun/React API 兼容层 |
| `claude/src/stubs/` | Anthropic 内部包 stub（13 个）|
| `claude/src/native-ts/` | 原生 N-API 模块的 TS 替代实现 |
| `claude/src/_vendored/` | 164 个 vendor 第三方 JS 文件 |
| `mcc/src/mcc.ts` | 轻量版源码（单文件 ~400 行）|
| `docs/` | 架构文档和原理说明 |

## 多版本管理

项目含两个独立版本，共享 Docker 和 Makefile：

- **cc**（`claude/`）：`make cc-build/cc-run`，快捷别名 `make build/run`，2100+ 源码
- **mcc**（`mcc/`）：`make mcc-build/mcc-run`，单文件 ~400 行，8 工具，REPL + 技能 + 会话

修改 mcc 不需要重建 cc，容器内 `claude` 和 `mcc` 均为全局命令。

## 文档规范

- **必须使用中文**编写所有文档和注释
- **配置示例必须完整**，不能简化省略（如 `.env` 须包含全部 8 个变量）
- **与官方文档保持一致**，不擅自修改推荐配置
- 关键文档：`README.md`（用户手册）、`docs/architecture.md`（架构）、`docs/how-it-works.md`（原理）

## 修改代码注意

- **TypeScript `strict: false`** — 不要尝试修复所有类型错误，很多是还原源码时的妥协
- 缺失的 `@ant/*` / `@anthropic-ai/sandbox-runtime` 等包被 stub 替代，**不要尝试安装**
- `*-napi` 原生模块有 `src/stubs/` 或 `src/native-ts/` 中的 TS 替代实现
- `bun:bundle` 导入已被移除，由 `src/shims/bun-bundle.ts` 在本地提供

## 测试

- `make test` — 唯一有意义的自动化测试（冒烟测试：构建 + 版本/帮助验证）
- 无单元测试框架配置，不需要尝试 `npm test` 或 `jest`
- 交互模式需 TTY 终端，CI 环境只能跑非交互式命令

## Git

- 远程仓库：`https://gitee.com/lynyujiang/my-cluade-code.git`
- 分支：`master`
