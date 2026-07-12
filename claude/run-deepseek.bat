@echo off
set ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
set ANTHROPIC_AUTH_TOKEN=sk-0ca35f7de47e44a781fd2269663e5d15
set ANTHROPIC_MODEL=deepseek-v4-flash
set ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
set CLAUDE_CODE_EFFORT_LEVEL=max

.\dist\openclaude-mode.exe --permission-mode bypassPermissions %*
