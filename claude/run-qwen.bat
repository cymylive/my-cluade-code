@echo off
set ANTHROPIC_BASE_URL=https://opencode.ai/zen/v1
set ANTHROPIC_AUTH_TOKEN=sk-6H41UGti6Seqbb0j91PdfLBcWxxElG9PZq588oKs1obt1XVqlVq6Ada48rPqu8Eb
set ANTHROPIC_MODEL=qwen3.5-plus
set ANTHROPIC_DEFAULT_HAIKU_MODEL=qwen3.5-plus
set CLAUDE_CODE_EFFORT_LEVEL=max

.\dist\openclaude-mode.exe --permission-mode bypassPermissions %*
