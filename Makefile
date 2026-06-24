.PHONY: help image install build typecheck test run clean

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

# Common docker run command with volume mounting
DOCKER_RUN = docker run --rm -it --network=host $(USER_FLAGS) $(ENV_FLAGS) -v $$(pwd):/app -w /app $(IMAGE_NAME)

help:
	@echo "Claude Code Container Management"
	@echo "================================="
	@echo "Available commands:"
	@echo "  make image       - Build the Docker development image"
	@echo "  make install     - Run 'bun install' inside the container"
	@echo "  make build       - Run 'bun run build' inside the container"
	@echo "  make typecheck   - Run TypeScript type checking inside the container"
	@echo "  make test        - Build and run a version/help smoke test inside the container"
	@echo "  make run         - Run the interactive Claude Code CLI"
	@echo "                     Usage: make run [ARGS=\"-p 'your prompt'\"]"
	@echo "  make clean       - Remove built files, build-src, and node_modules"

image:
	docker build --network=host -t $(IMAGE_NAME) .

install:
	$(DOCKER_RUN) bun install

build:
	$(DOCKER_RUN) bun run build

typecheck:
	$(DOCKER_RUN) bun run typecheck

test: build
	@echo "Running containerized CLI smoke test..."
	$(DOCKER_RUN) node dist/cli.js --version
	$(DOCKER_RUN) node dist/cli.js --help > /dev/null && echo "Smoke test passed!"

run:
	$(DOCKER_RUN) node dist/cli.js $(ARGS)

clean:
	rm -rf dist build-src node_modules
