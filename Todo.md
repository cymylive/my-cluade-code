# 项目重构计划

> 上次完成：2026-06-24

## 一、目录重构：完整版收入 `claude/`

### 目标结构

```
claude-code/
├── README.md
├── Dockerfile                      # 共享构建容器
├── Makefile                        # 共享构建管理
├── .gitignore  .env  .npmignore
│
├── claude/                         # 完整版
│   ├── src/                        # 2100+ 源码（从根目录移入）
│   ├── dist/claude                 # 构建产物（gitignore）
│   ├── package.json                # 依赖 + build 脚本
│   ├── tsconfig.json               # TypeScript 配置
│   ├── bunfig.toml                 # Bun 预加载
│   └── bun.lock                    # 依赖锁定
│
├── mcc/                            # 轻量版（待实现）
│   ├── mcc.ts                      # 单文件源码
│   ├── package.json
│   └── dist/mcc
│
├── docs/                           # 文档
│   ├── AGENTS.md
│   ├── architecture.md
│   ├── how-it-works.md
│   └── mcc-plan.md
│
└── node_modules/
```

### 具体步骤

#### 第1步：移动源码目录

```bash
mkdir -p claude
git mv src claude/src
git mv package.json claude/package.json
git mv tsconfig.json claude/tsconfig.json
git mv bunfig.toml claude/bunfig.toml
git mv bun.lock claude/bun.lock
git mv .npmignore claude/.npmignore
```

#### 第2步：更新配置文件

**claude/package.json**：
```json
"scripts": {
  "build": "bun build ./src/entrypoints/cli.tsx --compile --outfile dist/claude",
  ...
}
```

**claude/tsconfig.json**：
```json
"include": ["src/**/*.ts", "src/**/*.tsx", "src/**/*.js"],
"baseUrl": ".",
"rootDir": ".",
```

**claude/bunfig.toml**：
```toml
[run]
preload = ["./src/shims/bun-bundle.ts"]
```

#### 第3步：更新 Dockerfile

```dockerfile
WORKDIR /app/claude
CMD ["dist/claude", "--version"]
```

Docker 挂载改为：
```
-v $(pwd):/app        # 挂载整个项目根目录
-w /app/claude        # 工作目录指向完整版
```

`/usr/local/bin/claude` 指向 `/app/claude/dist/claude`

#### 第4步：更新 Makefile

```makefile
# 工作目录改为 claude/
DOCKER_RUN = docker run ... -v $$(pwd):/app -w /app/claude $(IMAGE_NAME)

build:
	$(DOCKER_RUN) bun run build

test: build
	$(DOCKER_RUN) claude --version
	$(DOCKER_RUN) claude --help > /dev/null

clean:
	rm -rf claude/dist claude/node_modules

# MCC 相关（待实现）
mcc-build:
	$(DOCKER_RUN) bash -c "cd /app/mcc && bun build ..."

mcc-run:
```

#### 第5步：验证

```bash
# 全新克隆测试
git clone ...
cd claude-code
make all              # 应成功
make run ARGS="-p '你好'"  # 应成功
make shell
claude --version      # 容器内应输出 2.1.88
```

---

## 二、实现 MCC 轻量版

### 待实现

- [ ] `mcc/mcc.ts` — 单文件核心循环（~250 行）
- [ ] `mcc/package.json` — 依赖 `@anthropic-ai/sdk`
- [ ] `mcc/tsconfig.json`
- [ ] Makefile `mcc-build` / `mcc-run` / `mcc-shell`
- [ ] Dockerfile 注册 `mcc` 命令
- [ ] docs/mcc-plan.md 更新为实际实现

---

## 三、文档完善

- [ ] 更新 README.md 所有路径引用
- [ ] 更新 AGENTS.md 项目结构部分
- [ ] 更新架构文档中的路径
- [ ] changelog.txt 记录重构日志

---

## 四、其他待办

- [ ] 修复 `src/` 中 7 个异常目录名（`ervices/`、`onstants/` 等）
- [ ] 考虑是否要将 `docs/AGENTS.md` 移到根目录
- [ ] 推送 master 分支到 Gitee（需先解决认证问题）
- [ ] 推送 orig 分支

---

## 风险点

- **git mv 保留历史**：必须用 `git mv` 而非文件系统 mv，否则丢失 git blame
- **Docker 挂载路径**：`-v $(pwd):/app -w /app/claude` 确保容器能找到正确的 package.json
- **bun.lock 路径**：移动后首次 `bun install` 需在 `claude/` 目录下执行
