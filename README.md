# Claude Code v2.1.88 - Source Restored

> 从 `@anthropic-ai/claude-code@2.1.88` 的 Source Map 完整还原的 TypeScript 源码，可独立构建运行。

## 项目简介

Claude Code 是 Anthropic 推出的 AI 编程助手命令行工具。本项目通过解析 npm 发布包中的 `.js.map` 文件，从 `sources` 和 `sourcesContent` 字段提取并还原了完整的 TypeScript 源码树。

- **原始版本**: `2.1.88`
- **源文件数量**: 2,100+ 个 `.ts/.tsx` 文件
- **构建工具**: Bun (bundler)
- **运行时**: Node.js >= 18
- **UI 框架**: React 19 + 自定义 Ink 终端渲染器

## 分支说明

- `orig` — 原始还原源码（仅作参考，不再改动）
- `master` — 开发分支，`src/` 可直接编译，无需中间转换

## 环境要求

| 工具 | 版本 | 用途 |
|------|------|------|
| [Bun](https://bun.sh/) | >= 1.0 | 构建时依赖（不需要作为运行时） |
| [Node.js](https://nodejs.org/) | >= 18 | 运行时 |
| Git | any | 克隆源码 |

## 快速开始

### 1. 克隆仓库

```bash
git clone https://gitee.com/lynyujiang/my-cluade-code.git
cd claude-code
```

### 2. 配置 `.env`

```ini
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=your-api-key-here
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
CLAUDE_CODE_EFFORT_LEVEL=max
```

> [!WARNING]
> 值不加引号。Docker `--env-file` 会把引号当作字面量，导致 `TypeError: Invalid URL`。

### 3. 一键启动

```bash
make all      # 构建镜像 → 安装依赖 → 编译 → 冒烟测试
make run ARGS="-p '你好'"
```

`make run` 内部使用 `node dist/cli.js`，无需全局安装。

## 使用方式

```bash
# 非交互模式（单次问答）
make run ARGS="-p '你的问题'"

# 交互模式（进入 REPL，需 TTY 终端）
make run

# 查看版本
make run ARGS="--version"

# 查看帮助
make run ARGS="--help"
```

## 🐳 容器化开发（Docker + Makefile）

一键命令：

| 命令 | 说明 |
|------|------|
| `make all` | 一键执行：构建镜像 → 安装依赖 → 编译 → 冒烟测试 |
| `make image` | 构建 Docker 开发镜像 |
| `make install` | 容器内执行 `bun install`，写入宿主机 `node_modules/` |
| `make build` | 执行 `bun run build`，输出 `dist/cli.js`（~29MB）|
| `make typecheck` | TypeScript 静态类型检查 |
| `make test` | 自动编译并运行冒烟测试 |
| `make run` | 交互式运行 CLI，支持 `ARGS` 传参 |
| `make clean` | 清理 `dist/` 和 `node_modules/` |

---

## 🤖 切换 API Provider

在根目录创建 `.env` 文件（已加入 `.gitignore`）即可切换 API 端点：

```ini
# DeepSeek
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=your-key-here
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash
CLAUDE_CODE_EFFORT_LEVEL=max
```

也支持 Anthropic 官方、AWS Bedrock、Google Vertex AI：

```bash
export CLAUDE_CODE_USE_BEDROCK=1   # AWS Bedrock
export CLAUDE_CODE_USE_VERTEX=1    # Google Vertex
```

---

## 项目结构

```
claude-code/
├── src/
│   ├── entrypoints/         # CLI/SDK/MCP 入口
│   ├── tools/               # 55+ 内置工具（Bash/File/Agent/MCP...）
│   ├── services/            # 核心服务（API/Auth/MCP/LSP...）
│   ├── components/          # 144 个 React 终端 UI 组件
│   ├── ink/                 # 自定义 Ink 渲染器（51 个文件）
│   ├── shims/               # Bun/React API 兼容层
│   ├── stubs/               # Anthropic 内部包 stub（13 个）
│   └── native-ts/           # 原生 N-API 模块的 TS 替代
├── scripts/                 # 辅助脚本
├── docs/                    # 架构文档
├── package.json             # 构建：bun build src/cli.tsx → dist/cli.js
├── Dockerfile               # 开发容器
├── Makefile                 # 容器化构建管理
└── dist/                    # 构建输出（gitignored）
```

## 构建系统

`src/` 已是可直接编译的源码（feature 已内联、import 已修正、stub 已生成），构建仅需一行：

```bash
bun build ./src/entrypoints/cli.tsx --outdir ./dist --target node
```

产物：`dist/cli.js`（~29MB，自包含，无外部依赖）。

## 环境变量

| 变量 | 说明 |
|------|------|
| `ANTHROPIC_API_KEY` | API 密钥 |
| `ANTHROPIC_BASE_URL` | 自定义 API 端点 |
| `ANTHROPIC_MODEL` | 覆盖默认模型 |
| `CLAUDE_CODE_USE_BEDROCK` | 使用 AWS Bedrock |
| `CLAUDE_CODE_USE_VERTEX` | 使用 Google Vertex |

## 还原说明

本项目从 `@anthropic-ai/claude-code@2.1.88` 的 57MB Source Map 文件还原：

1. 解析 `.js.map` 中的 `sources` 和 `sourcesContent`
2. 按原始目录结构写入文件系统
3. 通过分析 import 语句逆向还原 `package.json` 依赖列表
4. 创建 Bun API polyfill 和 Anthropic 内部包 stub

## 已知限制

- Anthropic 内部包（`@ant/*`、`@anthropic-ai/sandbox-runtime` 等）仅有 stub，不影响核心功能
- 原生 N-API 模块以 TypeScript 纯实现替代（color-diff、yoga-layout 已完整实现）
- 交互模式（无 `-p`）需要 TTY 终端环境
- TypeScript `strict: false`，类型检查有大量 warning

## License

本项目仅用于学习和研究目的。Claude Code 的原始代码版权归 Anthropic 所有。
