/**
 * mcc — Mini Claude Code v0.2.0
 * 从完整版 Claude Code 剥离的核心循环，~300 行单文件。
 * 功能：AI 对话 + 工具调用 + 流式输出 + 多轮对话 + 会话管理。
 */

import Anthropic from "@anthropic-ai/sdk";
import { execSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import * as readline from "readline";

// ── 配置 ──
const anthropic = new Anthropic({
  baseURL: process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com",
  apiKey: process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY || "",
});
const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514";
const VERSION = "0.2.0";

// ── 系统信息 ──
function getSystemInfo() {
  const cwd = process.cwd();
  const date = new Date().toLocaleString("zh-CN");
  const os = `${process.platform} ${process.arch}`;
  return `工作目录: ${cwd}\n当前时间: ${date}\n操作系统: ${os}\n终端: ${process.env.TERM || "unknown"}`;
}

// ── 工具定义 ──
const tools = [
  {
    name: "Bash",
    description: `执行 Shell 命令。返回 stdout/stderr 和退出码。
- 命令在子进程中执行，工作目录为当前目录
- 避免执行无限循环或长时间运行的命令`,
    input_schema: {
      type: "object" as const,
      properties: {
        command: { type: "string", description: "要执行的 Shell 命令" },
        timeout: { type: "number", description: "超时秒数，默认 30" },
      },
      required: ["command"],
    },
  },
  {
    name: "Read",
    description: `读取文件内容。
- 支持读取文本文件，自动截断过长内容
- 可用 limit 参数限制读取行数`,
    input_schema: {
      type: "object" as const,
      properties: {
        file_path: { type: "string", description: "文件路径（相对或绝对）" },
        limit: { type: "number", description: "最大读取行数，默认全部" },
      },
      required: ["file_path"],
    },
  },
  {
    name: "Write",
    description: `写入文件内容。
- 会覆盖已存在的文件
- 不会自动创建父目录，请先用 Bash mkdir`,
    input_schema: {
      type: "object" as const,
      properties: {
        file_path: { type: "string", description: "文件路径" },
        content: { type: "string", description: "写入的内容" },
      },
      required: ["file_path", "content"],
    },
  },
  {
    name: "Grep",
    description: `在文件中搜索匹配的文本行。
- 支持正则表达式
- 递归搜索目录时使用 -r 参数`,
    input_schema: {
      type: "object" as const,
      properties: {
        pattern: { type: "string", description: "搜索模式（支持正则）" },
        path: { type: "string", description: "搜索路径（文件或目录）" },
        include: { type: "string", description: "文件过滤，如 '*.ts'" },
      },
      required: ["pattern", "path"],
    },
  },
];

// ── 工具执行 ──
async function executeTool(name: string, input: any): Promise<string> {
  switch (name) {
    case "Bash": {
      const timeout = (input.timeout || 30) * 1000;
      try {
        return execSync(input.command, {
          cwd: process.cwd(),
          timeout,
          maxBuffer: 2 * 1024 * 1024,
          encoding: "utf-8",
        }).toString();
      } catch (e: any) {
        const out = [e.stdout, e.stderr, e.status ? `exit:${e.status}` : ""]
          .filter(Boolean).join("\n");
        return out || e.message;
      }
    }
    case "Read": {
      const content = readFileSync(input.file_path, "utf-8");
      const lines = content.split("\n");
      const limit = input.limit || lines.length;
      const result = lines.slice(0, limit).join("\n");
      const truncated = lines.length > limit ? `\n...（共${lines.length}行，已截断）` : "";
      return result + truncated;
    }
    case "Write": {
      writeFileSync(input.file_path, input.content, "utf-8");
      const lines = input.content.split("\n").length;
      return `✓ 已写入 ${input.file_path}（${lines}行，${input.content.length}字节）`;
    }
    case "Grep": {
      const grepPath = input.path;
      const isDir = (() => { try { return require("fs").statSync(grepPath).isDirectory(); } catch { return false; } })();
      const args = ["-n", "--color=never"];
      if (isDir) args.push("-r");
      if (input.include) args.push("--include", input.include);
      try {
        const escaped = input.pattern.replace(/'/g, "'\\''");
        const cmd = `grep ${args.join(" ")} '${escaped}' '${grepPath}'`;
        return execSync(cmd, {
          cwd: process.cwd(),
          timeout: 10000,
          maxBuffer: 1024 * 1024,
          encoding: "utf-8",
        }).toString();
      } catch (e: any) {
        if (e.status === 1) return "（无匹配）";
        if (e.status === 2) return `grep 错误: ${e.stderr || e.message}`;
        return e.stdout || e.stderr || e.message;
      }
    }
    default:
      return `未知工具: ${name}`;
  }
}

// ── 系统提示词 ──
const systemPrompt = () => `你是 mcc（Mini Claude Code v${VERSION}），运行在终端中的 AI 编程助手。

${getSystemInfo()}

你可以使用工具：Bash（执行命令）、Read（读文件）、Write（写文件）、Grep（搜索文本）。
原则：
- 先读后改，了解上下文再操作
- 命令执行前说明意图
- 回答简洁直接，用中文`;

// ── 流式对话 ──
async function chat(prompt: string, history: any[] = []) {
  const messages = [...history, { role: "user" as const, content: prompt }];
  let turn = 0;
  const maxTurns = 15;

  while (turn < maxTurns) {
    turn++;
    const stream = anthropic.beta.messages.stream({
      model: MODEL,
      max_tokens: 4096,
      system: systemPrompt(),
      messages,
      tools,
    });

    const blocks: any[] = [];
    let hasToolUse = false;
    const toolCalls: any[] = [];

    // 流式输出文本 + 收集工具调用
    const toolInputs: Map<string, string> = new Map();
    const toolNames: Map<string, string> = new Map();

    for await (const event of stream) {
      if (event.type === "content_block_delta") {
        if (event.delta.type === "text_delta") {
          process.stdout.write(event.delta.text);
        } else if (event.delta.type === "input_json_delta") {
          const id = (event as any).index; // 用 index 区分不同 tool_use 块
          const current = toolInputs.get(String(id)) || "";
          toolInputs.set(String(id), current + event.delta.partial_json);
        }
      } else if (event.type === "content_block_start" && event.content_block.type === "tool_use") {
        hasToolUse = true;
        toolNames.set(String((event as any).index), event.content_block.name);
      }
    }

    // 获取完整消息
    const finalMsg = await stream.finalMessage();
    blocks.push(...finalMsg.content);

    if (!hasToolUse) {
      messages.push({ role: "assistant" as const, content: finalMsg.content });
      console.log();
      break;
    }

    // 执行工具并回传结果
    const toolResults: any[] = [];
    const toolBlocks = finalMsg.content.filter((b: any) => b.type === "tool_use");

    for (const tool of toolBlocks) {
      const name = tool.name;
      const input = tool.input;
      console.log(`🔧 ${name}: ${JSON.stringify(input).slice(0, 100)}`);
      const result = await executeTool(name, input);
      const preview = result.slice(0, 500);
      console.log(`   ${preview}${result.length > 500 ? "..." : ""}`);
      toolResults.push({
        type: "tool_result" as const,
        tool_use_id: tool.id,
        content: result,
      });
    }

    messages.push({ role: "assistant" as const, content: blocks });
    messages.push({ role: "user" as const, content: toolResults });
  }
}

// ── REPL ──
function repl() {
  let sessionHistory: any[] = [];

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "mcc> ",
  });

  console.log(`mcc v${VERSION}  /help 帮助  /clear 清空  /exit 退出`);
  rl.prompt();

  rl.on("line", async (line) => {
    const input = line.trim();
    if (!input) { rl.prompt(); return; }

    // 命令
    switch (input) {
      case "/exit":
      case "/q":
        console.log("再见！");
        rl.close();
        return;
      case "/clear":
        sessionHistory = [];
        console.log("会话已清空");
        rl.prompt();
        return;
      case "/help":
        console.log("命令: /exit 退出  /clear 清空会话  /help 帮助");
        rl.prompt();
        return;
      case "/system":
        console.log(getSystemInfo());
        rl.prompt();
        return;
    }

    // 对话
    try {
      process.stdout.write("\n"); // 换行
      await chat(input, sessionHistory);
      sessionHistory.push({ role: "user", content: input });
      sessionHistory.push({ role: "assistant", content: "（见上方输出）" });
    } catch (e: any) {
      console.error(`错误: ${e.message}`);
    }
    rl.prompt();
  });

  rl.on("close", () => process.exit(0));
}

// ── 入口 ──
async function main() {
  const args = process.argv.slice(2);

  if (args.includes("--version") || args.includes("-v")) {
    console.log(`mcc v${VERSION}`);
    return;
  }
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`mcc v${VERSION} — Mini Claude Code`);
    console.log("用法:");
    console.log("  mcc                   交互 REPL");
    console.log("  mcc -p '问题'         单次问答");
    console.log("  echo '问题' | mcc     管道输入");
    console.log("");
    console.log("REPL 命令:");
    console.log("  /exit /q              退出");
    console.log("  /clear                清空会话");
    console.log("  /system               显示系统信息");
    return;
  }

  const pIdx = args.indexOf("-p");
  if (pIdx !== -1 && args[pIdx + 1]) {
    await chat(args[pIdx + 1]);
    return;
  }

  if (!process.stdin.isTTY) {
    const input = readFileSync("/dev/stdin", "utf-8").trim();
    if (input) { await chat(input); return; }
  }

  repl();
}

main().catch(e => { console.error(e.message); process.exit(1); });
