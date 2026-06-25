.PHONY: help all image install build typecheck test run shell clean
.PHONY: mcc-build mcc-test mcc-run

# Image name
IMAGE_NAME ?= claude-code-dev

# ── 环境变量 ──
ENV_FILE ?= .env
ifeq ($(wildcard $(ENV_FILE)),)
    ENV_FLAGS = -e ANTHROPIC_API_KEY -e ANTHROPIC_BASE_URL -e ANTHROPIC_AUTH_TOKEN -e ANTHROPIC_MODEL -e ANTHROPIC_DEFAULT_OPUS_MODEL -e ANTHROPIC_DEFAULT_SONNET_MODEL -e ANTHROPIC_DEFAULT_HAIKU_MODEL -e CLAUDE_CODE_SUBAGENT_MODEL -e CLAUDE_CODE_EFFORT_LEVEL -e CLAUDE_CODE_SIMPLE
else
    ENV_FLAGS = --env-file $(ENV_FILE) -e CLAUDE_CODE_SIMPLE
endif

# ── 用户映射 ──
ifeq ($(OS),Windows_NT)
    USER_FLAGS =
else
    USER_FLAGS = -u $(shell id -u):$(shell id -g) -e HOME=/tmp
endif

# ── Docker 运行命令模板 ──
DOCKER_BASE = docker run --rm --network=host $(USER_FLAGS) $(ENV_FLAGS) -v $$(pwd):/app

# Claude（完整版）
DOCKER_CLAUDE     = $(DOCKER_BASE) -i  -w /app/claude $(IMAGE_NAME)
DOCKER_CLAUDE_TTY = $(DOCKER_BASE) -it -w /app/claude $(IMAGE_NAME)

# MCC（轻量版）
DOCKER_MCC        = $(DOCKER_BASE) -i  -w /app/mcc $(IMAGE_NAME)
DOCKER_MCC_TTY    = $(DOCKER_BASE) -it -w /app/mcc $(IMAGE_NAME)

help:
	@echo "=========================================="
	@echo "  Claude Code 容器化管理 (Docker + Makefile)"
	@echo "=========================================="
	@echo ""
	@echo "▶ 环境搭建"
	@echo "  make image       构建 Docker 开发与测试镜像"
	@echo "  make install     容器内执行 bun install 安装依赖"
	@echo "                   结果写入宿主机 node_modules/"
	@echo "  make all         一键执行全部流程（image→install→build→test）"
	@echo ""
	@echo "▶ claude 完整版"
	@echo "  make build       构建 → claude/dist/claude"
	@echo "  make typecheck   类型检查"
	@echo "  make test        冒烟测试"
	@echo "  make run         运行 (ARGS=\"-p '你好'\")"
	@echo ""
	@echo "▶ mcc 轻量版"
	@echo "  make mcc-build   构建 → mcc/dist/mcc"
	@echo "  make mcc-test    冒烟测试"
	@echo "  make mcc-run     运行 (ARGS=\"-p '你好'\")"
	@echo ""
	@echo "▶ 其他"
	@echo "  make shell       进入容器交互式 Shell"
	@echo "  make clean       清理构建产物 (claude/ mcc/)"

image:
	docker build --network=host -t $(IMAGE_NAME) .

all: image install build test

install:
	$(DOCKER_CLAUDE) bun install

build:
	$(DOCKER_CLAUDE) bun run build

typecheck:
	$(DOCKER_CLAUDE) bun run typecheck

test: build
	@echo "Running claude smoke test..."
	$(DOCKER_CLAUDE) claude --version
	$(DOCKER_CLAUDE) claude --help > /dev/null && echo "claude smoke test passed!"

run:
ifeq ($(ARGS),)
	$(DOCKER_CLAUDE_TTY) claude
else
	$(DOCKER_CLAUDE) claude $(ARGS) < /dev/null
endif

mcc-build:
	$(DOCKER_MCC) bun run build

mcc-test: mcc-build
	@echo "Running mcc smoke test..."
	$(DOCKER_MCC) mcc --version
	$(DOCKER_MCC) mcc --help > /dev/null && echo "mcc smoke test passed!"

mcc-run:
ifeq ($(ARGS),)
	$(DOCKER_MCC_TTY) mcc
else
	$(DOCKER_MCC) mcc $(ARGS) < /dev/null
endif

shell:
	$(DOCKER_CLAUDE_TTY) bash

clean:
	rm -rf claude/dist claude/node_modules mcc/dist mcc/node_modules
