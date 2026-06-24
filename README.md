# Claude Code v2.1.88 - Source Restored

> 从 `@anthropic-ai/claude-code@2.1.88` 的 Source Map 完整还原的 TypeScript 源码，可独立构建运行。

## 项目简介

Claude Code 是 Anthropic 推出的 AI 编程助手命令行工具。本项目通过解析 npm 发布包中的 `.js.map` 文件还原了完整的 TypeScript 源码树。

- **版本**: `2.1.88`
- **源文件**: 2,100+ 个 `.ts/.tsx`
- **构建工具**: Bun (bundler + compiler)
- **UI 框架**: React 19 + 自定义 Ink 终端渲染器

## 分支说明

- `orig` — 原始还原源码，仅作参考，不再改动
- `master` — 开发分支，`src/` 可直接编译，无需中间转换

## 安装与运行

提供四种方式，按需选择。

---

### 方式一：Docker 一键部署（推荐）

**原理**：Dockerfile 构建开发镜像，Makefile 管理全生命周期。源码通过挂载透传，构建在容器内完成。环境隔离、无宿主依赖。

**前提**：仅需安装 Docker。

```bash
git clone https://gitee.com/lynyujiang/my-cluade-code.git
cd claude-code

# 创建 .env 配置文件（值不加引号）
cat > .env << 'EOF'
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=你的API密钥
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash
CLAUDE_CODE_EFFORT_LEVEL=max
EOF

# 一键就绪
make all

# 运行
make run ARGS="-p '你好'"

# 进入容器交互 Shell（和官方安装体验一致）
make shell
claude -p "你好"
```

| 命令 | 说明 |
|------|------|
| `make all` | 构建镜像 → 安装依赖 → 编译 → 冒烟测试 |
| `make build` | 重新编译（改源码后执行） |
| `make run ARGS="-p '...'"` | 单次问答 |
| `make run` | 交互模式（需 TTY） |
| `make shell` | 进入容器 Shell |
| `make test` | 冒烟测试 |
| `make clean` | 清理构建产物 |

---

### 方式二：原生二进制（和官方相同打包方式）

**原理**：`bun build --compile` 将 TypeScript 源码 + Bun 运行时打包为**单个自包含二进制文件**，无需安装 Node.js。和官网 `curl .../install.sh | bash` 下载的是同一个东西。

**前提**：仅需安装 Bun。

```bash
git clone https://gitee.com/lynyujiang/my-cluade-code.git
cd claude-code
bun install
bun run build                    # → dist/claude（~116MB）

# 配置 API
export ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
export ANTHROPIC_AUTH_TOKEN=你的API密钥
export ANTHROPIC_MODEL=deepseek-v4-pro[1m]

# 运行
./dist/claude -p "你好"
./dist/claude --version
./dist/claude                   # 交互模式
```

**分发**：产物 `dist/claude` 是单个文件，复制到任意 Linux x64 机器直接运行：

```bash
scp dist/claude user@server:/usr/local/bin/
ssh user@server claude --version
```

---

### 方式三：npm link 全局安装

**原理**：`npm link` 在系统 `PATH` 中创建 `claude` 符号链接，指向 `dist/claude`。和 `npm install -g` 效果相同。

**前提**：安装 Bun。

```bash
git clone https://gitee.com/lynyujiang/my-cluade-code.git
cd claude-code
bun install
bun run build
npm link                         # 注册全局命令

# 现在和官方安装体验完全一致
claude -p "你好"
claude --version
claude                           # 交互模式

# 取消
npm unlink -g @anthropic-ai/claude-code
```

---

### 方式四：Docker Alias（宿主机无 Node.js/Bun）

**原理**：在 Shell 配置中添加 alias，让宿主机的 `claude` 命令自动通过 Docker 运行。

**前提**：仅需安装 Docker。

```bash
git clone https://gitee.com/lynyujiang/my-cluade-code.git ~/.claude-code
cd ~/.claude-code

# 创建 .env
cat > .env << 'EOF'
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=你的API密钥
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash
CLAUDE_CODE_EFFORT_LEVEL=max
EOF

# 构建
make all

# 添加 alias 到 ~/.bashrc
cat >> ~/.bashrc << 'EOF'
alias claude='docker run --rm -i -u $(id -u):$(id -g) --env-file ~/.claude-code/.env -v ~/.claude-code:/app -w /app claude-code-dev claude'
EOF

source ~/.bashrc
claude -p "你好"           # 直接在宿主机使用
```

---

## 四种方式对比

| | Docker 一键 | 原生二进制 | npm link | Docker Alias |
|---|---|---|---|---|
| 宿主依赖 | Docker | Bun | Bun | Docker |
| 构建时间 | 首次 ~3min | ~0.5s | ~0.5s | 首次 ~3min |
| 全局命令 | `make run ARGS="..."` | `./dist/claude` | `claude` | `claude` |
| 启动速度 | Docker 启动开销 | 二进制直接运行 | 二进制直接运行 | Docker 启动开销 |
| 适合场景 | 开发迭代 | 分发部署 | 日常使用 | 临时使用 |

## API 配置

### 切换 Provider

```ini
# DeepSeek（完整配置）
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=你的密钥
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash
CLAUDE_CODE_EFFORT_LEVEL=max
```

```bash
# 环境变量（其他方式）
export ANTHROPIC_BASE_URL=https://api.anthropic.com       # Anthropic 官方
export ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic # DeepSeek
export CLAUDE_CODE_USE_BEDROCK=1                          # AWS Bedrock
export CLAUDE_CODE_USE_VERTEX=1                           # Google Vertex
```

> **注意**：`.env` 文件中值**不能加引号**，Docker `--env-file` 会把引号当作字面量。

## 项目结构

```
claude-code/
├── src/                      # 可直接编译的源码
│   ├── entrypoints/cli.tsx   # CLI 主入口
│   ├── tools/                # 55+ 内置工具（Bash/File/Agent/MCP...）
│   ├── services/             # 核心服务（API/MCP/LSP/OAuth...)
│   ├── components/           # 144 个 React 终端 UI 组件
│   ├── ink/                  # 自定义 Ink 渲染器（51 文件）
│   ├── shims/                # Bun/React API 兼容层
│   ├── stubs/                # Anthropic 内部包 stub（13 个）
│   └── native-ts/            # 原生 N-API 的 TS 替代实现
├── docs/                     # 架构文档
├── package.json              # 构建入口
├── Dockerfile                # 开发容器
├── Makefile                  # 容器化构建管理
└── dist/                     # 构建产物（gitignored）
    └── claude                # 自包含原生二进制（116MB）
```

## 构建说明

`src/` 已是可直接编译的源码，构建仅需一行：

```bash
bun build ./src/entrypoints/cli.tsx --compile --outfile dist/claude
```

- `--compile`：和官网相同打包方式，输出为自包含原生二进制
- 产物 `dist/claude` 包含 Bun 运行时，零外部依赖

## 已知限制

- Anthropic 内部包（`@ant/*`、`@anthropic-ai/sandbox-runtime`）仅有 stub，不影响核心功能
- 原生 N-API 模块以 TypeScript 替代（color-diff、yoga-layout 已完整实现）
- 交互模式（无 `-p`）需要 TTY 终端
- `strict: false`，类型检查有大量 warning

## License

本项目仅用于学习和研究目的。Claude Code 原始代码版权归 Anthropic 所有。
