# 项目重构计划

> 上次完成：2026-06-25 08:12

## 已完成

- [x] 目录重构：完整版收入 `claude/`
- [x] 清理根级 stub 目录
- [x] 简化构建脚本（一行命令）
- [x] `bun build --compile` 原生二进制
- [x] Dockerfile 注册 `claude` 命令
- [x] Makefile `shell` / `all` 目标

---

## 二、统一规范：claude 和 mcc 双版一致

### 目录结构（镜像一致）

```
claude/                     mcc/
├── src/                    ├── src/
│   └── entrypoints/        │   └── mcc.ts          ← 单文件入口
│       └── cli.tsx                             
├── dist/                   ├── dist/
│   └── claude              │   └── mcc
├── package.json            ├── package.json
├── tsconfig.json           ├── tsconfig.json
└── bunfig.toml             └── bunfig.toml (可选)
```

### Makefile 目标（命名一致）

```
build            → claude/
  └── bun run build (在 claude/ 中执行)
mcc-build        → mcc/
  └── bun run build (在 mcc/ 中执行)

test             → claude/ 冒烟测试
mcc-test         → mcc/ 冒烟测试

run ARGS="..."   → claude 运行
mcc-run ARGS="..." → mcc 运行

shell            → 进入容器 (bash)
```

### Dockerfile 统一注册

```dockerfile
RUN printf '#!/bin/bash\n/app/claude/dist/claude "$@"' > /usr/local/bin/claude && chmod +x ...
RUN printf '#!/bin/bash\n/app/mcc/dist/mcc "$@"' > /usr/local/bin/mcc && chmod +x ...
```

### Makefile DOCKER_RUN 抽象

```makefile
# 不同版本的 Docker 工作目录
DOCKER_CLAUDE = docker run ... -w /app/claude
DOCKER_MCC    = docker run ... -w /app/mcc
```

### 待实现步骤

- [ ] 创建 `mcc/` 目录结构
- [ ] 实现 `mcc/src/mcc.ts`（~250 行核心循环）
- [ ] 创建 `mcc/package.json`（独立依赖）
- [ ] 创建 `mcc/tsconfig.json`
- [ ] Makefile 添加 `DOCKER_MCC` 和 `mcc-*` 目标
- [ ] Dockerfile 注册 `mcc` 命令
- [ ] `make mcc-build && make mcc-test` 验证
