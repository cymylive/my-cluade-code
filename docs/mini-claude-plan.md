# Mini Claude Code 规划

> ✅ **已实现** — v0.3.0，详见 `mcc/src/mcc.ts`（~400 行），8 工具 + 流式输出 + REPL + 会话 + 技能

## 目录

```
mini-claude/
├── claude.ts          # 入口（~250 行，单文件实现）
├── package.json       # 仅依赖 @anthropic-ai/sdk
├── tsconfig.json      # 基本 TypeScript 配置
└── README.md          # 使用说明
```

## 架构

```
                    ┌─────────────────┐
    用户输入 ──────►│   主循环         │
   "运行测试"       │   while(true)   │
                    │                 │
                    │ 1.构建上下文    │──→ system prompt
                    │                 │    + 对话历史
                    │                 │    + 工具 JSON Schema
                    │                 │
                    │ 2.API 调用      │──→ Anthropic/DeepSeek
                    │                 │    SSE 流式输出
                    │                 │
                    │ 3.解析响应      │
                    │   ├─ 文本块 ──→│──→ console.log()
                    │   └─ 工具调用 ─→│
                    │                 │
                    │ 4.执行工具      │
                    │   ├─ BashTool   │──→ execSync()
                    │   ├─ ReadTool   │──→ readFileSync()
                    │   └─ WriteTool  │──→ writeFileSync()
                    │                 │
                    │ 5.结果回传      │──→ 返回步骤 2
                    └─────────────────┘
```

## 核心数据类型

```typescript
// 消息
interface Message {
  role: 'user' | 'assistant'
  content: string | ContentBlock[]
}

interface ContentBlock {
  type: 'text' | 'tool_use' | 'tool_result'
  text?: string
  id?: string
  name?: string
  input?: Record<string, any>
  tool_use_id?: string
  content?: string
}

// 工具定义
interface Tool {
  name: string
  description: string
  input_schema: {
    type: 'object'
    properties: Record<string, any>
    required: string[]
  }
  execute(input: any): Promise<string>
}
```

## 内置工具（3 个）

| 工具 | 参数 | 功能 | 实现 |
|------|------|------|------|
| `Bash` | `{command: string, timeout?: number}` | 执行 Shell 命令 | `child_process.execSync` |
| `Read`  | `{file_path: string}` | 读取文件 | `fs.readFileSync` |
| `Write` | `{file_path: string, content: string}` | 写入文件 | `fs.writeFileSync` |

## 主循环伪代码

```typescript
async function main() {
  // 1. 解析参数
  const prompt = process.argv[2] || question('你: ')

  // 2. 初始化消息历史
  const messages: Message[] = [
    { role: 'user', content: prompt }
  ]

  // 3. 对话循环
  while (true) {
    // 构建请求
    const response = await anthropic.messages.create({
      model: process.env.ANTHROPIC_MODEL,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages,
      tools: TOOLS,
    })

    // 收集助手消息
    const assistantBlocks: ContentBlock[] = []

    // 处理每个内容块
    for (const block of response.content) {
      if (block.type === 'text') {
        process.stdout.write(block.text)  // 流式输出
        assistantBlocks.push(block)
      }
      else if (block.type === 'tool_use') {
        console.log(`\n🔧 执行: ${block.name}`)
        assistantBlocks.push(block)

        // 查找工具并执行
        const tool = TOOLS.find(t => t.name === block.name)
        if (tool) {
          const result = await tool.execute(block.input)
          console.log(result)

          // 工具结果回传
          messages.push({
            role: 'user',
            content: [{
              type: 'tool_result',
              tool_use_id: block.id,
              content: result,
            }]
          })
        }
      }
    }

    // 如果没有工具调用，对话结束
    if (!assistantBlocks.some(b => b.type === 'tool_use')) {
      break
    }
  }
}
```

## 系统提示词

```typescript
const SYSTEM_PROMPT = `你是一个 AI 编程助手，运行在 Linux 终端中。
你可以使用工具来读取文件、执行命令、写入文件。

工作目录: ${process.cwd()}

规则:
- 执行命令前先说明意图
- 读取文件后再修改
- 只回答用户问题，不要主动做额外的事`
```

## 与完整版的对比

| | 完整版 (src/) | Mini 版 (mini-claude/) |
|---|---|---|
| 文件数 | 2100+ | 1 |
| 代码行数 | ~150,000+ | ~250 |
| 工具数 | 55+ | 3 |
| UI | React + Ink 终端渲染 | console.log |
| CLI | Commander.js 106 子命令 | 简单参数解析 |
| 会话管理 | 多会话持久化 | 单次内存 |
| MCP | 完整 MCP 客户端+服务端 | 无 |
| 权限系统 | 白名单/黑名单/策略 | 无 |
| Agent 系统 | 子 Agent 创建/管理 | 无 |

## 扩展路径

从 mini 版逐步加功能，每次只加一个模块：

```
mini-claude.ts (250行)
  │
  ├─ 第1步: 加流式输出（SSE streaming）
  ├─ 第2步: 加对话历史持久化（~/.mini-claude/history.json）
  ├─ 第3步: 加 GrepTool（搜索代码）
  ├─ 第4步: 加简单终端 UI（用 ink 或 blessed）
  ├─ 第5步: 加 MCP 客户端
  └─ ...逐步接近完整版
```

## 暂不实现

此文档仅作规划，待后续决定实施。
