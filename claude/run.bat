@echo off
set ANTHROPIC_BASE_URL=https://opencode.ai/zen/v1
set ANTHROPIC_AUTH_TOKEN=sk-OJVJqRsLO5blbRThZ5NmHk562r6LmHYOkLXoUsZY0PwoTyM7iN1O85wYqmBVDguN
set ANTHROPIC_MODEL=deepseek-v4-flash-free
set ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-flash-free
set ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-flash-free
set ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash-free
set CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash-free
set CLAUDE_CODE_EFFORT_LEVEL=max

.\dist\claude.exe %*
