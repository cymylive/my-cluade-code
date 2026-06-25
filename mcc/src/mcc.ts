/**
 * mcc — Mini Claude Code v0.3.0
 * 工具对齐 CC：Bash / Read / Write / Edit / Glob / Grep / WebFetch / Todo
 * 功能对齐：流式输出 / 多轮会话 / Token 统计 / 会话持久化 / 模型切换
 */

import Anthropic from "@anthropic-ai/sdk";
import { execSync } from "child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { statSync } from "fs";
import { join, dirname } from "path";
import * as readline from "readline";

// ── 配置 ──
const BASE_URL = process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com";
const API_KEY = process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY || "";
let MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514";
const VERSION = "0.3.0";
const SESSION_DIR = join(process.cwd(), ".mcc-sessions");
const SKILLS_DIR = join(process.cwd(), ".mcc-skills");

const anthropic = () => new Anthropic({ baseURL: BASE_URL, apiKey: API_KEY });

// ── 系统信息 ──
function getSystemInfo() {
  return `工作目录: ${process.cwd()}\n时间: ${new Date().toLocaleString("zh-CN")}\n系统: ${process.platform} ${process.arch}`;
}

// ── Token 估算 ──
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4); // 粗略估算：~4 字符/token
}

// ── 工具定义 ──
const tools = [
  {
    name: "Bash",
    description: `执行 Shell 命令，返回 stdout/stderr 和退出码。`,
    input_schema: {
      type: "object" as const,
      properties: {
        command: { type: "string", description: "Shell 命令" },
        timeout: { type: "number", description: "超时秒数，默认 60" },
      },
      required: ["command"],
    },
  },
  {
    name: "Read",
    description: `读取文件内容。支持 limit 限制行数，支持 offset 指定起始行。`,
    input_schema: {
      type: "object" as const,
      properties: {
        file_path: { type: "string" },
        offset: { type: "number", description: "起始行号（从 1 开始）" },
        limit: { type: "number", description: "最大行数" },
      },
      required: ["file_path"],
    },
  },
  {
    name: "Write",
    description: `写入或覆盖文件。不会自动创建父目录。`,
    input_schema: {
      type: "object" as const,
      properties: {
        file_path: { type: "string" },
        content: { type: "string" },
      },
      required: ["file_path", "content"],
    },
  },
  {
    name: "Edit",
    description: `在文件中执行精确的字符串替换。old_str 必须完全匹配文件中内容（含缩进）。`,
    input_schema: {
      type: "object" as const,
      properties: {
        file_path: { type: "string" },
        old_string: { type: "string", description: "要替换的文本" },
        new_string: { type: "string", description: "替换后的文本" },
      },
      required: ["file_path", "old_string", "new_string"],
    },
  },
  {
    name: "Grep",
    description: `搜索文件内容，支持正则表达式。自动对目录递归搜索。`,
    input_schema: {
      type: "object" as const,
      properties: {
        pattern: { type: "string", description: "正则表达式" },
        path: { type: "string", description: "搜索路径" },
        include: { type: "string", description: "文件过滤，如 '*.ts'" },
      },
      required: ["pattern", "path"],
    },
  },
  {
    name: "Glob",
    description: `按通配符模式查找文件。返回匹配的文件路径列表。`,
    input_schema: {
      type: "object" as const,
      properties: {
        pattern: { type: "string", description: "通配符，如 '**/*.ts' 或 'src/**' " },
        path: { type: "string", description: "搜索根目录，默认当前目录" },
      },
      required: ["pattern"],
    },
  },
  {
    name: "WebFetch",
    description: `获取网页内容。返回文本内容（HTML 会提取纯文本）。`,
    input_schema: {
      type: "object" as const,
      properties: {
        url: { type: "string", description: "网页 URL" },
        timeout: { type: "number", description: "超时秒数，默认 10" },
      },
      required: ["url"],
    },
  },
  {
    name: "TodoWrite",
    description: `创建和管理任务列表。用于跟踪多步骤工作进度。`,
    input_schema: {
      type: "object" as const,
      properties: {
        todos: {
          type: "array",
          description: "任务列表",
          items: {
            type: "object",
            properties: {
              content: { type: "string", description: "任务描述" },
              status: { type: "string", enum: ["pending", "in_progress", "completed"], description: "状态" },
            },
            required: ["content", "status"],
          },
        },
      },
      required: ["todos"],
    },
  },
];

// ── 工具执行 ──
async function executeTool(name: string, input: any): Promise<string> {
  switch (name) {
    case "Bash": {
      const timeout = (input.timeout || 60) * 1000;
      try {
        return execSync(input.command, { cwd: process.cwd(), timeout, maxBuffer: 4_194_304, encoding: "utf-8" }).toString();
      } catch (e: any) {
        return [e.stdout, e.stderr, e.status ? `exit:${e.status}` : ""].filter(Boolean).join("\n") || e.message;
      }
    }
    case "Read": {
      const content = readFileSync(input.file_path, "utf-8");
      const lines = content.split("\n");
      const off = (input.offset || 1) - 1;
      const lim = input.limit || lines.length - off;
      const result = lines.slice(off, off + lim).join("\n");
      const info = off > 0 || lim < lines.length ? `\n[行${off + 1}-${off + lim}/${lines.length}]` : "";
      return result + info;
    }
    case "Write": {
      const dir = dirname(input.file_path);
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      writeFileSync(input.file_path, input.content, "utf-8");
      const lines = input.content.split("\n").length;
      return `已写入 ${input.file_path}（${lines}行, ${input.content.length}字节）`;
    }
    case "Edit": {
      const content = readFileSync(input.file_path, "utf-8");
      if (!content.includes(input.old_string)) {
        return `错误: 文件中未找到 old_string。请确认内容完全匹配（含缩进和空格）。`;
      }
      const newContent = content.replace(input.old_string, input.new_string);
      writeFileSync(input.file_path, newContent, "utf-8");
      return `已修改 ${input.file_path}`;
    }
    case "Grep": {
      const isDir = (() => { try { return statSync(input.path).isDirectory(); } catch { return false; } })();
      const args = ["-n", "--color=never"];
      if (isDir) args.push("-r");
      if (input.include) args.push("--include", input.include);
      const escaped = input.pattern.replace(/'/g, "'\\''");
      try {
        return execSync(`grep ${args.join(" ")} '${escaped}' '${input.path}'`, {
          cwd: process.cwd(), timeout: 10000, maxBuffer: 1_048_576, encoding: "utf-8",
        }).toString();
      } catch (e: any) {
        if (e.status === 1) return "无匹配结果";
        if (e.status === 2) return e.stderr || "grep 参数错误";
        return e.stdout || "";
      }
    }
    case "Glob": {
      const root = input.path || ".";
      const escaped = root.replace(/'/g, "'\\''") + "/" + input.pattern;
      try {
        return execSync(`find '${root}' -path '${root}/${input.pattern}' -not -path '*/node_modules/*' -not -path '*/.git/*' | head -100`, {
          cwd: process.cwd(), timeout: 5000, maxBuffer: 1_048_576, encoding: "utf-8",
        }).toString() || "无匹配文件";
      } catch { return "无匹配文件"; }
    }
    case "WebFetch": {
      const timeout = (input.timeout || 10) * 1000;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        const r = await fetch(input.url, { signal: controller.signal, headers: { "User-Agent": "mcc/0.3" } });
        clearTimeout(timer);
        const html = await r.text();
        // 简单提取纯文本
        const text = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
          .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
          .replace(/<[^>]+>/g, " ")
          .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
          .replace(/\s+/g, " ").trim();
        return text.slice(0, 10000);
      } catch (e: any) {
        return `获取失败: ${e.message}`;
      }
    }
    case "TodoWrite": {
      const todos = input.todos || [];
      if (todos.length === 0) return "任务列表为空";
      const statusIcon = { pending: "⬜", in_progress: "🔄", completed: "✅" } as const;
      return todos.map((t: any, i: number) => `${statusIcon[t.status as keyof typeof statusIcon] || "❓"} ${i + 1}. ${t.content}`).join("\n");
    }
    default:
      return `未知工具: ${name}`;
  }
}

// ── 系统提示词 ──
function systemPrompt() {
  let prompt = `你是 mcc（Mini Claude Code v${VERSION}），运行在终端中的 AI 编程助手。

${getSystemInfo()}

可用工具：Bash（执行命令）| Read/Write（读写文件）| Edit（精确替换文本）| Grep（搜索内容）| Glob（查找文件）| WebFetch（获取网页）| TodoWrite（任务列表）

原则：
- 用 Bash 执行命令前说明意图
- 先 Read 文件再 Edit，old_string 必须与原文完全一致（含缩进）
- 复杂任务用 TodoWrite 拆分步骤
- 用中文简洁回答`;

  // 注入激活的技能
  for (const name of activeSkills) {
    const skillPath = join(SKILLS_DIR, `${name}.md`);
    try {
      const skillContent = readFileSync(skillPath, "utf-8").trim();
      if (skillContent) {
        prompt += `\n\n<skill name="${name}">\n${skillContent}\n</skill>`;
      }
    } catch { /* 技能文件不存在，静默跳过 */ }
  }
  return prompt;
}

// ── 流式对话 ──
async function chat(prompt: string, history: any[] = [], onToken?: (n: number) => void): Promise<any[]> {
  const messages = [...history, { role: "user" as const, content: prompt }];
  let turn = 0;
  const maxTurns = 15;
  let totalTokens = 0;

  while (turn < maxTurns) {
    turn++;
    const stream = anthropic().beta.messages.stream({
      model: MODEL,
      max_tokens: 8192,
      system: systemPrompt(),
      messages,
      tools: tools as any,
    });

    let textOutput = "";
    let hasToolUse = false;
    let inputTokens = 0, outputTokens = 0;

    for await (const event of stream) {
      if (event.type === "message_start") {
        inputTokens = (event.message as any).usage?.input_tokens || 0;
      } else if (event.type === "message_delta") {
        outputTokens = (event as any).usage?.output_tokens || 0;
      } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        textOutput += event.delta.text;
        process.stdout.write(event.delta.text);
      } else if (event.type === "content_block_start" && event.content_block.type === "tool_use") {
        hasToolUse = true;
      }
    }

    const finalMsg = await stream.finalMessage();
    totalTokens += inputTokens + outputTokens;
    if (onToken) onToken(totalTokens);

    if (!hasToolUse) {
      messages.push({ role: "assistant" as const, content: finalMsg.content });
      console.log();
      console.log(`[${totalTokens} tokens, ${turn} 轮]`);
      break;
    }

    // 执行工具
    const toolResults: any[] = [];
    const toolBlocks = finalMsg.content.filter((b: any) => b.type === "tool_use");

    for (const tool of toolBlocks) {
      console.log(`\n🔧 ${tool.name}: ${JSON.stringify(tool.input).slice(0, 120)}`);
      const result = await executeTool(tool.name, tool.input);
      const preview = result.replace(/\n/g, " ").slice(0, 500);
      console.log(`   ${preview}${result.length > 500 ? "..." : ""}`);
      toolResults.push({ type: "tool_result" as const, tool_use_id: tool.id, content: result });
    }

    messages.push({ role: "assistant" as const, content: finalMsg.content });
    messages.push({ role: "user" as const, content: toolResults });
  }
  return messages;
}

// ── REPL（带初始历史） ──
function replWithHistory(history: any[], name: string) {
  sessionHistory = history;
  sessionName = name;
  repl();
}
function saveSession(name: string, history: any[]) {
  if (!existsSync(SESSION_DIR)) mkdirSync(SESSION_DIR, { recursive: true });
  writeFileSync(join(SESSION_DIR, `${name}.json`), JSON.stringify(history, null, 2));
  console.log(`会话已保存: ${name}`);
}
function loadSession(name: string): any[] | null {
  const path = join(SESSION_DIR, `${name}.json`);
  if (!existsSync(path)) { console.log(`会话不存在: ${name}`); return null; }
  return JSON.parse(readFileSync(path, "utf-8"));
}
function listSessions(): string[] {
  if (!existsSync(SESSION_DIR)) return [];
  return execSync(`ls '${SESSION_DIR}'`, { encoding: "utf-8" }).trim().split("\n").map(f => f.replace(".json", ""));
}

// ── 会话状态 ──
let sessionHistory: any[] = [];
let sessionName = "";
let activeSkills: string[] = [];

// ── REPL ──
function repl() {

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "mcc> " });

  console.log(`mcc v${VERSION}  模型:${MODEL}  /help 帮助  /exit 退出`);
  rl.prompt();

  rl.on("line", async (line) => {
    const input = line.trim();
    if (!input) { rl.prompt(); return; }

    // 命令路由
    if (input.startsWith("/")) {
      const [cmd, ...args] = input.slice(1).split(/\s+/);
      const arg = args.join(" ");

      switch (cmd) {
        case "exit": case "q":
          if (sessionHistory.length > 0) saveSession("last", sessionHistory);
          console.log("再见！"); rl.close(); return;
        case "clear": sessionHistory = []; sessionName = ""; console.log("会话已清空"); break;
        case "help":
          console.log("/model <name>  切换模型");
          console.log("/skill <name>  激活技能");
          console.log("/skills        列出技能");
          console.log("/save <name>   保存会话");
          console.log("/load <name>   加载会话");
          console.log("/list          列出会话");
          console.log("/system        系统信息");
          console.log("/clear         清空会话");
          console.log("/exit /q       退出");
          break;
        case "skill": {
          if (!arg) { console.log("用法: /skill <名称>，如 /skill linux"); break; }
          const sp = join(SKILLS_DIR, `${arg}.md`);
          if (!existsSync(sp)) { console.log(`技能不存在: ${arg}（${SKILLS_DIR}/ 下无 ${arg}.md）`); break; }
          if (activeSkills.includes(arg)) { activeSkills = activeSkills.filter(s => s !== arg); console.log(`已停用: ${arg}`); }
          else { activeSkills.push(arg); console.log(`已激活: ${arg}（${readFileSync(sp, "utf-8").split("\n").length} 行）`); }
          break;
        }
        case "skills": case "skillls": {
          if (!existsSync(SKILLS_DIR)) { console.log("技能目录不存在: .mcc-skills/"); break; }
          const sf = execSync(`ls '${SKILLS_DIR}'/*.md 2>/dev/null || echo ""`, { encoding: "utf-8" }).trim();
          if (!sf) { console.log("暂无可用技能，在 .mcc-skills/ 下添加 .md 文件即可"); break; }
          sf.split("\n").forEach(f => { const n = f.split("/").pop()?.replace(".md", ""); const a = activeSkills.includes(n!); console.log(`${a ? "🟢" : "⚪"} ${n}`); });
          break;
        }
        case "model":
          MODEL = arg || MODEL;
          console.log(`模型: ${MODEL}`);
          break;
        case "save":
          if (!arg) { console.log("用法: /save <名称>"); break; }
          sessionName = arg;
          saveSession(sessionName, sessionHistory);
          break;
        case "load":
          if (!arg) { console.log("用法: /load <名称>"); break; }
          const h = loadSession(arg);
          if (h) { sessionHistory = h; sessionName = arg; console.log(`已加载: ${arg}（${h.length} 条消息）`); }
          break;
        case "list": {
          const sessions = listSessions();
          console.log(sessions.length ? sessions.join("\n") : "没有已保存的会话");
          break;
        }
        case "system": console.log(getSystemInfo()); break;
        default: console.log(`未知命令: /${cmd}`);
      }
      rl.prompt();
      return;
    }

    // 对话
    try {
      process.stdout.write("\n");
      const tokenCount: number[] = [];
      await chat(input, sessionHistory, (n) => tokenCount[0] = n);

      sessionHistory.push({ role: "user", content: input });
      sessionHistory.push({ role: "assistant", content: "（见输出）" });

      if (sessionName) saveSession(sessionName, sessionHistory);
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

  if (args.includes("--version") || args.includes("-v")) { console.log(`mcc v${VERSION}`); return; }
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`mcc v${VERSION} — Mini Claude Code`);
    console.log("  mcc                    REPL 交互");
    console.log("  mcc -p '问题'         单次问答");
    console.log("  mcc -c                恢复上次会话");
    console.log("  mcc -c <name>         恢复指定会话");
    console.log("  echo '问题' | mcc     管道输入");
    return;
  }

  // -c / --continue 恢复会话
  const cIdx = args.indexOf("-c") !== -1 ? args.indexOf("-c") : args.indexOf("--continue");
  if (cIdx !== -1) {
    const name = args[cIdx + 1] && !args[cIdx + 1].startsWith("-") ? args[cIdx + 1] : "last";
    const history = loadSession(name) || [];
    if (history.length > 0) console.log(`恢复会话: ${name}（${history.length} 条消息）\n`);
    // 有 -p 则追加问题，否则进入 REPL
    const pIdx = args.indexOf("-p");
    if (pIdx !== -1 && args[pIdx + 1]) {
      const h = await chat(args[pIdx + 1], history);
      saveSession(name, h);
      console.log();
      return;
    }
    replWithHistory(history, name);
    return;
  }

  const pIdx = args.indexOf("-p");
  if (pIdx !== -1 && args[pIdx + 1]) { const h = await chat(args[pIdx + 1]); saveSession("last", h); console.log(); return; }
  if (!process.stdin.isTTY) { const i = readFileSync("/dev/stdin", "utf-8").trim(); if (i) { const h = await chat(i); saveSession("last", h); console.log(); return; } }

  repl();
}

main().catch(e => { console.error(e.message); process.exit(1); });
