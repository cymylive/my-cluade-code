/**
 * mcc — Mini Claude Code
 * 从完整版 Claude Code 剥离的核心循环，~250 行单文件实现。
 * 保留：AI 对话 + 工具调用（Bash / Read / Write）。
 */

import Anthropic from "@anthropic-ai/sdk";
import { execSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";

// ── 配置 ──
const anthropic = new Anthropic({
  baseURL: process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com",
  apiKey: process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY || "",
});
const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514";

// ── 工具定义 ──
const tools = [
  {
    name: "Bash",
    description: "执行 Shell 命令。返回 stdout 和 stderr。",
    input_schema: {
      type: "object" as const,
      properties: {
        command: { type: "string", description: "要执行的命令" },
        timeout: { type: "number", description: "超时秒数，默认 30" },
      },
      required: ["command"],
    },
  },
  {
    name: "Read",
    description: "读取文件内容。",
    input_schema: {
      type: "object" as const,
      properties: {
        file_path: { type: "string", description: "文件路径" },
        limit: { type: "number", description: "最大读取行数" },
      },
      required: ["file_path"],
    },
  },
  {
    name: "Write",
    description: "写入文件内容。",
    input_schema: {
      type: "object" as const,
      properties: {
        file_path: { type: "string", description: "文件路径" },
        content: { type: "string", description: "写入内容" },
      },
      required: ["file_path", "content"],
    },
  },
];

// ── 工具执行 ──
async function executeTool(name: string, input: any): Promise<string> {
  switch (name) {
    case "Bash": {
      const timeout = (input.timeout || 30) * 1000;
      try {
        const result = execSync(input.command, {
          cwd: process.cwd(),
          timeout,
          maxBuffer: 1024 * 1024,
          encoding: "utf-8",
        });
        return result;
      } catch (e: any) {
        return e.stdout + "\n" + e.stderr + "\nExit: " + e.status;
      }
    }
    case "Read": {
      const content = readFileSync(input.file_path, "utf-8");
      const lines = content.split("\n");
      const limit = input.limit || lines.length;
      return lines.slice(0, limit).join("\n");
    }
    case "Write": {
      writeFileSync(input.file_path, input.content, "utf-8");
      return `写入成功: ${input.file_path} (${input.content.length} 字节)`;
    }
    default:
      throw new Error(`未知工具: ${name}`);
  }
}

// ── 系统提示词 ──
const SYSTEM_PROMPT = `你是 mcc（Mini Claude Code），一个运行在终端中的 AI 编程助手。

工作目录: ${process.cwd()}

你可以使用工具来执行命令、读取和写入文件。
- 执行命令前先说明意图
- 读取文件后再做修改
- 只回答用户问题`;

// ── 主循环 ──
async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--version") || args.includes("-v")) {
    console.log("mcc v0.1.0");
    return;
  }
  if (args.includes("--help") || args.includes("-h")) {
    console.log("用法: mcc -p '你的问题'  或  echo '问题' | mcc");
    return;
  }

  // 读取输入：-p 参数 > 管道 > 交互式
  let prompt = "";
  const pIndex = args.indexOf("-p");
  if (pIndex !== -1 && args[pIndex + 1]) {
    prompt = args[pIndex + 1];
  } else {
    // 尝试从管道读取
    if (!process.stdin.isTTY) {
      prompt = readFileSync("/dev/stdin", "utf-8").trim();
    }
  }
  if (!prompt) {
    console.log("请输入问题: mcc -p '你的问题'");
    return;
  }

  // 初始化消息历史
  const messages: any[] = [{ role: "user", content: prompt }];

  // 对话循环
  let turn = 0;
  while (turn < 10) {
    turn++;
    const response = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages,
      tools,
    });

    const assistantBlocks: any[] = [];
    let hasToolUse = false;

    for (const block of response.content) {
      if (block.type === "text") {
        process.stdout.write(block.text);
        assistantBlocks.push(block);
      } else if (block.type === "tool_use") {
        hasToolUse = true;
        const toolName = block.name;
        const toolInput = block.input;
        console.log(`\n🔧 ${toolName}: ${JSON.stringify(toolInput).slice(0, 100)}`);
        assistantBlocks.push(block);

        // 执行工具
        const result = await executeTool(toolName, toolInput);
        console.log(`   ${result.slice(0, 300)}${result.length > 300 ? "..." : ""}`);

        // 结果回传
        messages.push({ role: "assistant", content: assistantBlocks });
        messages.push({
          role: "user",
          content: [{ type: "tool_result", tool_use_id: block.id, content: result }],
        });
      }
    }

    if (!hasToolUse) {
      messages.push({ role: "assistant", content: assistantBlocks });
      // AI 没有继续调用工具，对话结束
      break;
    }
  }
  console.log();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
