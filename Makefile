.PHONY: help all image install build typecheck test run shell clean

# Image name
IMAGE_NAME ?= claude-code-dev

# Use .env file if it exists, otherwise fall back to environment forwarding
ENV_FILE ?= .env
ifeq ($(wildcard $(ENV_FILE)),)
    ENV_FLAGS = -e ANTHROPIC_API_KEY -e ANTHROPIC_BASE_URL -e ANTHROPIC_AUTH_TOKEN -e ANTHROPIC_MODEL -e ANTHROPIC_DEFAULT_OPUS_MODEL -e ANTHROPIC_DEFAULT_SONNET_MODEL -e ANTHROPIC_DEFAULT_HAIKU_MODEL -e CLAUDE_CODE_SUBAGENT_MODEL -e CLAUDE_CODE_EFFORT_LEVEL -e CLAUDE_CODE_SIMPLE
else
    ENV_FLAGS = --env-file $(ENV_FILE) -e CLAUDE_CODE_SIMPLE
endif

# Detect user and group IDs on Unix systems to avoid file permission issues on host
ifeq ($(OS),Windows_NT)
    USER_FLAGS =
else
    USER_FLAGS = -u $(shell id -u):$(shell id -g) -e HOME=/tmp
endif

# Docker 运行命令：非交互模式（构建/安装/类型检查用）
DOCKER_RUN = docker run --rm -i --network=host $(USER_FLAGS) $(ENV_FLAGS) -v $$(pwd):/app -w /app/claude $(IMAGE_NAME)

# Docker 运行命令：交互模式（CLI 运行/测试用，需 TTY）
DOCKER_RUN_TTY = docker run --rm -it --network=host $(USER_FLAGS) $(ENV_FLAGS) -v $$(pwd):/app -w /app/claude $(IMAGE_NAME)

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
	@echo "▶ 构建与检查"
	@echo "  make build       执行 bun run build 打包项目"
	@echo "                   产物输出至 claude/dist/claude"
	@echo "  make typecheck   执行 TypeScript 静态类型检查"
	@echo ""
	@echo "▶ 运行与验证"
	@echo "  make test        自动编译并运行冒烟测试"
	@echo "                   (验证版本号与帮助信息)"
	@echo "  make run         交互式运行 CLI"
	@echo "                   用法: make run ARGS=\"-p '你好'\""
	@echo "                   用法: make run ARGS=\"--version\""
	@echo "  make shell       进入容器交互式 Shell"
	@echo "                   可在容器内直接调试和测试"
	@echo ""
	@echo "▶ 清理维护"
	@echo "  make clean       清理构建产物和本地依赖"
	@echo "                   (claude/dist/、claude/node_modules/)"

image:
	docker build --network=host -t $(IMAGE_NAME) .

all: image install build test
	@echo ""
	@echo "✓ 全部流程完成！ 运行: make run ARGS=\"-p '你好'\""

install:
	$(DOCKER_RUN) bun install

build:
	$(DOCKER_RUN) bun run build

typecheck:
	$(DOCKER_RUN) bun run typecheck

test: build
	@echo "Running containerized CLI smoke test..."
	$(DOCKER_RUN) claude --version
	$(DOCKER_RUN) claude --help > /dev/null && echo "Smoke test passed!"

run:
ifeq ($(ARGS),)
	$(DOCKER_RUN_TTY) claude
else
	$(DOCKER_RUN) claude $(ARGS) < /dev/null
endif

shell:
	$(DOCKER_RUN_TTY) bash

clean:
	rm -rf claude/dist claude/node_modules
