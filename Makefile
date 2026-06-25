.PHONY: help all image install cc-build cc-typecheck cc-test cc-run shell clean
.PHONY: mcc-build mcc-test mcc-run
.PHONY: build typecheck test run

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
	@echo "  Claude Code 容器化管理"
	@echo "=========================================="
	@echo ""
	@echo "▶ 环境搭建"
	@echo "  make image       构建 Docker 镜像"
	@echo "  make install     安装依赖"
	@echo "  make all         一键就绪 → cc-test"
	@echo ""
	@echo "▶ cc — Claude Code 标准版"
	@echo "  make cc-build    构建 → claude/dist/claude"
	@echo "  make cc-test     冒烟测试"
	@echo "  make cc-run      运行 (ARGS=\"-p '你好'\")"
	@echo ""
	@echo "▶ mcc — Mini Claude Code"
	@echo "  make mcc-build   构建 → mcc/dist/mcc"
	@echo "  make mcc-test    冒烟测试"
	@echo "  make mcc-run     运行 (ARGS=\"-p '你好'\")"
	@echo ""
	@echo "▶ 快捷别名"
	@echo "  make build / test / run  →  cc-build / cc-test / cc-run"
	@echo ""
	@echo "▶ 其他"
	@echo "  make shell       进入容器 Shell"
	@echo "  make clean       清理构建产物"

image:
	docker build --network=host -t $(IMAGE_NAME) .

all: image install cc-build cc-test

install:
	$(DOCKER_CLAUDE) bun install

cc-build:
	$(DOCKER_CLAUDE) bun run build

cc-typecheck:
	$(DOCKER_CLAUDE) bun run typecheck

cc-test: cc-build
	@echo "Running cc smoke test..."
	$(DOCKER_CLAUDE) claude --version
	$(DOCKER_CLAUDE) claude --help > /dev/null && echo "cc smoke test passed!"

cc-run:
ifeq ($(ARGS),)
	$(DOCKER_CLAUDE_TTY) claude
else
	$(DOCKER_CLAUDE) claude $(ARGS) < /dev/null
endif

# ── 快捷别名 ──
build: cc-build
typecheck: cc-typecheck
test: cc-test
run: cc-run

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
