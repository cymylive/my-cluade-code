/**
 * cli.tsx — Claude Code 主入口点
 *
 * ============================================================================
 * 架构概述
 * ============================================================================
 * 本文件是 CLI 的第一层入口，采用"快速路径优先"策略：
 *   1. 开发环境 Polyfill（MACRO 全局常量、环境变量修正）
 *   2. 逐层检查命令行参数，匹配快速路径
 *   3. 快速路径命中 → 动态 import() 对应模块 → 执行 → 退出
 *   4. 无快速路径命中 → 加载完整的 main.tsx（~4684 行，~29MB）
 *
 * 所有模块导入都是动态的 await import()，最小化快速命令的模块加载开销。
 * 例如 --version 命令除了 MACRO 常量外零额外导入。
 *
 * 快速路径列表：
 *   --version / -v / -V           → 输出版本号，零模块加载
 *   --dump-system-prompt           → 导出系统提示词（内部用）
 *   --claude-in-chrome-mcp         → Chrome 扩展 MCP 服务器
 *   --chrome-native-host           → Chrome 原生消息主机
 *   --computer-use-mcp             → 计算机使用 MCP 服务器
 *   --daemon-worker=<kind>         → Daemon 工作进程
 *   remote-control / bridge        → 远程控制 / 桥接模式
 *   daemon [subcommand]            → 长期运行守护进程
 *   ps / logs / attach / kill      → 后台会话管理
 *   --bg / --background            → 后台运行标记
 *   new / list / reply             → 模板作业命令
 *   environment-runner             → BYOC 无头运行器
 *   self-hosted-runner             → 自托管运行器
 *   --worktree --tmux              → 工作树 + tmux 集成
 *   --update / --upgrade           → 重定向到 update 子命令
 *   --bare                         → 设置 SIMPLE 模式标记
 * ============================================================================
 */

// 从 bun:bundle shim 导入 feature flag 函数
// 构建时：feature('FLAG') 被替换为 true/false 字面量
// 开发时：运行时通过 ENABLED_FLAGS Set 判断
import { feature } from '../shims/bun-bundle-shim';

// ---------------------------------------------------------------------------
// 开发环境 Polyfill：MACRO 全局常量
// 构建时这些值通过 Bun 的 define 注入为编译时常量，
// 开发环境中需要手动设置，避免引用未定义变量。
// ---------------------------------------------------------------------------
if (typeof (globalThis as any).MACRO === 'undefined') {
  ;(globalThis as any).MACRO = {
    /** 当前版本号，构建时内联 */
    VERSION: '2.1.88',
    /** 构建时间戳 */
    BUILD_TIME: new Date().toISOString(),
    /** 反馈渠道 URL */
    FEEDBACK_CHANNEL: 'https://github.com/anthropics/claude-code/issues',
    /** 问题报告说明 */
    ISSUES_EXPLAINER: 'report the issue at https://github.com/anthropics/claude-code/issues',
    /** npm 包路径 */
    PACKAGE_URL: '@anthropic-ai/claude-code',
    /** 在线文档 URL */
    README_URL: 'https://code.claude.com/docs/en/overview',
    /** 版本更新日志（空字符串表示无变更） */
    VERSION_CHANGELOG: '',
  }
}

// ---------------------------------------------------------------------------
// Bugfix：禁用 Corepack 自动锁定
// Corepack 的 auto-pin 功能会自动向用户的 package.json 添加 yarnpkg 配置，
// 这会导致不可预期的包管理器切换。强制禁用以避免干扰。
// ---------------------------------------------------------------------------
// eslint-disable-next-line custom-rules/no-top-level-side-effects
process.env.COREPACK_ENABLE_AUTO_PIN = '0';

// ---------------------------------------------------------------------------
// CCR 环境堆内存调整
// 在 Claude Code Remote 容器环境中（容器默认 ~16GB 内存），
// 为子进程设置较大的堆内存上限（8GB），避免 Out-of-Memory 错误。
// ---------------------------------------------------------------------------
// eslint-disable-next-line custom-rules/no-top-level-side-effects, custom-rules/no-process-env-top-level, custom-rules/safe-env-boolean-check
if (process.env.CLAUDE_CODE_REMOTE === 'true') {
  // eslint-disable-next-line custom-rules/no-top-level-side-effects, custom-rules/no-process-env-top-level
  const existing = process.env.NODE_OPTIONS || '';
  // eslint-disable-next-line custom-rules/no-top-level-side-effects, custom-rules/no-process-env-top-level
  process.env.NODE_OPTIONS = existing ? `${existing} --max-old-space-size=8192` : '--max-old-space-size=8192';
}

// ---------------------------------------------------------------------------
// 消融实验基线（Ablation Baseline）
// 用于 Harness-science L0 消融实验。必须在 init.ts 之前设置，
// 因为 BashTool/AgentTool/PowerShellTool 在模块导入时捕获
// DISABLE_BACKGROUND_TASKS 到模块级常量中 — init() 执行时机太晚。
//
// feature() 门控确保此代码块在外部构建中通过死代码消除完全移除。
// 当 CLAUDE_CODE_ABLATION_BASELINE 环境变量被设时，自动设置以下简化模式：
//   - CLAUDE_CODE_SIMPLE: 简单输出模式
//   - CLAUDE_CODE_DISABLE_THINKING: 禁用思考过程
//   - DISABLE_INTERLEAVED_THINKING: 禁用交错思考
//   - DISABLE_COMPACT: 禁用上下文压缩
//   - DISABLE_AUTO_COMPACT: 禁用自动压缩
//   - CLAUDE_CODE_DISABLE_AUTO_MEMORY: 禁用自动内存
//   - CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: 禁用后台任务
// ---------------------------------------------------------------------------
// eslint-disable-next-line custom-rules/no-top-level-side-effects, custom-rules/no-process-env-top-level
if (feature('ABLATION_BASELINE') && process.env.CLAUDE_CODE_ABLATION_BASELINE) {
  for (const k of [
    'CLAUDE_CODE_SIMPLE',
    'CLAUDE_CODE_DISABLE_THINKING',
    'DISABLE_INTERLEAVED_THINKING',
    'DISABLE_COMPACT',
    'DISABLE_AUTO_COMPACT',
    'CLAUDE_CODE_DISABLE_AUTO_MEMORY',
    'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS',
  ]) {
    // ??= 运算符：仅在环境变量未设置时才赋予默认值 '1'
    // eslint-disable-next-line custom-rules/no-top-level-side-effects, custom-rules/no-process-env-top-level
    process.env[k] ??= '1';
  }
}

// ============================================================================
// 主入口函数
// 按优先级顺序检查命令行参数，匹配到快速路径后立即执行并返回。
// 未匹配任何快速路径时，加载完整的 main.tsx。
// ============================================================================
async function main(): Promise<void> {
  // 获取命令行参数（去掉 node 和脚本路径前两个元素）
  const args = process.argv.slice(2);

  // ========================================================================
  // 快速路径 #1: --version / -v / -V
  // 最高优先级，零模块加载开销。
  // MACRO.VERSION 在构建时被内联为字符串字面量。
  // ========================================================================
  if (args.length === 1 && (args[0] === '--version' || args[0] === '-v' || args[0] === '-V')) {
    // biome-ignore lint/suspicious/noConsole:: 有意的控制台输出
    console.log(`${MACRO.VERSION} (Claude Code)`);
    return;
  }

  // ------ 启动分析器加载 ------
  // 除了 --version 之外的所有路径都需要加载启动分析器做性能检测
  const {
    profileCheckpoint,
  } = await import('../utils/startupProfiler.js');
  profileCheckpoint('cli_entry');

  // ========================================================================
  // 快速路径 #2: --dump-system-prompt
  // 输出渲染后的系统提示词并退出。用于提示词敏感性评估。
  // 仅在内部构建中启用（通过 feature('DUMP_SYSTEM_PROMPT') 门控）。
  // ========================================================================
  if (feature('DUMP_SYSTEM_PROMPT') && args[0] === '--dump-system-prompt') {
    profileCheckpoint('cli_dump_system_prompt_path');

    // 加载配置系统以获取用户配置的模型偏好
    const { enableConfigs } = await import('../utils/config.js');
    enableConfigs();

    // 获取模型：--model 参数优先，否则使用主循环模型
    const { getMainLoopModel } = await import('../utils/model/model.js');
    const modelIdx = args.indexOf('--model');
    const model = (modelIdx !== -1 && args[modelIdx + 1]) || getMainLoopModel();

    // 获取并输出系统提示词
    const { getSystemPrompt } = await import('../constants/prompts.js');
    const prompt = await getSystemPrompt([], model);
    // biome-ignore lint/suspicious/noConsole:: 有意的控制台输出
    console.log(prompt.join('\n'));
    return;
  }

  // ========================================================================
  // 快速路径 #3: --claude-in-chrome-mcp / --chrome-native-host
  // Chrome 扩展集成：Claude Code 作为 Chrome 的 MCP 服务器或原生消息主机运行。
  // ========================================================================
  if (process.argv[2] === '--claude-in-chrome-mcp') {
    // Chrome MCP 服务器模式：通过标准 MCP 协议与 Chrome 扩展通信
    profileCheckpoint('cli_claude_in_chrome_mcp_path');
    const { runClaudeInChromeMcpServer } = await import('../utils/claudeInChrome/mcpServer.js');
    await runClaudeInChromeMcpServer();
    return;
  } else if (process.argv[2] === '--chrome-native-host') {
    // Chrome 原生消息主机模式：通过 Chrome Native Messaging 协议通信
    profileCheckpoint('cli_chrome_native_host_path');
    const { runChromeNativeHost } = await import('../utils/claudeInChrome/chromeNativeHost.js');
    await runChromeNativeHost();
    return;
  } else if (feature('CHICAGO_MCP') && process.argv[2] === '--computer-use-mcp') {
    // 计算机使用 MCP 服务器：允许 AI 控制计算机操作
    profileCheckpoint('cli_computer_use_mcp_path');
    const { runComputerUseMcpServer } = await import('../utils/computerUse/mcpServer.js');
    await runComputerUseMcpServer();
    return;
  }

  // ========================================================================
  // 快速路径 #4: --daemon-worker=<kind>
  // 内部使用的 worker 进程入口。由 supervisor（daemon 主进程）派生。
  //
  // 必须在 daemon 子命令检查之前：这是被 daemon 主进程 spawn 出来的
  // 单个 worker，对性能敏感。
  //
  // 此路径不执行 enableConfigs() 和遥测初始化 — worker 保持轻量。
  // 如果某个 worker 类型需要配置/认证（如 assistant），它在自己的
  // run() 函数内部调用这些。
  // ========================================================================
  if (feature('DAEMON') && args[0] === '--daemon-worker') {
    const { runDaemonWorker } = await import('../daemon/workerRegistry.js');
    await runDaemonWorker(args[1]);
    return;
  }

  // ========================================================================
  // 快速路径 #5: remote-control / bridge
  // 将本地机器作为 bridge 环境提供服务，实现远程控制功能。
  //
  // 也接受旧版命令别名：remote / sync / bridge
  // feature() 门控必须保持内联以确保构建时死代码消除；
  // isBridgeEnabled() 检查运行时的 GrowthBook 门控。
  //
  // 执行流程：
  //   1. 认证检查 → 获取 OAuth Token
  //   2. GrowthBook 门控 → 检查功能是否对该用户启用
  //   3. 版本检查 → 确保满足最低版本要求
  //   4. 策略检查 → 检查企业策略是否允许远程控制
  //   5. 启动 bridgeMain → 运行 bridge 服务器
  // ========================================================================
  if (feature('BRIDGE_MODE') && (args[0] === 'remote-control' || args[0] === 'rc' || args[0] === 'remote' || args[0] === 'sync' || args[0] === 'bridge')) {
    profileCheckpoint('cli_bridge_path');

    // 加载配置系统
    const { enableConfigs } = await import('../utils/config.js');
    enableConfigs();

    // 导入 bridge 相关模块
    const { getBridgeDisabledReason, checkBridgeMinVersion } = await import('../bridge/bridgeEnabled.js');
    const { BRIDGE_LOGIN_ERROR } = await import('../bridge/types.js');
    const { bridgeMain } = await import('../bridge/bridgeMain.js');
    const { exitWithError } = await import('../utils/process.js');

    // 步骤 1：认证检查
    // 必须优先于 GrowthBook 门控检查 —
    // 没有认证时，GrowthBook 缺少用户上下文，会返回过期/默认的 false 值。
    // getBridgeDisabledReason 内部会等待 GB 初始化，因此返回值是实时的
    //（非过期磁盘缓存），但初始化仍需要认证头才能正常工作。
    const { getClaudeAIOAuthTokens } = await import('../utils/auth.js');
    if (!getClaudeAIOAuthTokens()?.accessToken) {
      exitWithError(BRIDGE_LOGIN_ERROR);
    }

    // 步骤 2：GrowthBook 门控 — 检查 bridge 功能是否被禁用
    const disabledReason = await getBridgeDisabledReason();
    if (disabledReason) {
      exitWithError(`Error: ${disabledReason}`);
    }

    // 步骤 3：版本检查 — 确保当前版本满足最低版本要求
    const versionError = checkBridgeMinVersion();
    if (versionError) {
      exitWithError(versionError);
    }

    // 步骤 4：策略限制检查
    // Bridge 是远程控制功能，需要检查企业策略是否允许
    const { waitForPolicyLimitsToLoad, isPolicyAllowed } = await import('../services/policyLimits/index.js');
    await waitForPolicyLimitsToLoad();
    if (!isPolicyAllowed('allow_remote_control')) {
      exitWithError("Error: Remote Control is disabled by your organization's policy.");
    }

    // 步骤 5：启动 bridge 主程序
    await bridgeMain(args.slice(1));
    return;
  }

  // ========================================================================
  // 快速路径 #6: daemon [subcommand]
  // 长期运行的守护进程/监督者。管理 worker 进程的生命周期。
  // ========================================================================
  if (feature('DAEMON') && args[0] === 'daemon') {
    profileCheckpoint('cli_daemon_path');

    // 初始化配置系统
    const { enableConfigs } = await import('../utils/config.js');
    enableConfigs();

    // 初始化遥测/日志汇
    const { initSinks } = await import('../utils/sinks.js');
    initSinks();

    // 启动 daemon 主程序
    const { daemonMain } = await import('../daemon/main.js');
    await daemonMain(args.slice(1));
    return;
  }

  // ========================================================================
  // 快速路径 #7: 后台会话管理
  // 支持的命令：ps（列出）、logs（日志）、attach（附着）、kill（终止）
  // 也匹配 --bg / --background 标记（以后台方式运行新会话）。
  //
  // 会话数据存储在 ~/.claude/sessions/ 注册目录中。
  // feature() 字面量被内联，确保 bg.js 仅在真正分发到此路径时才加载。
  // ========================================================================
  if (feature('BG_SESSIONS') && (args[0] === 'ps' || args[0] === 'logs' || args[0] === 'attach' || args[0] === 'kill' || args.includes('--bg') || args.includes('--background'))) {
    profileCheckpoint('cli_bg_path');

    // 加载配置系统
    const { enableConfigs } = await import('../utils/config.js');
    enableConfigs();

    // 按子命令分发到对应的处理器
    const bg = await import('../cli/bg.js');
    switch (args[0]) {
      case 'ps':
        // 列出所有后台会话
        await bg.psHandler(args.slice(1));
        break;
      case 'logs':
        // 查看指定会话的日志
        await bg.logsHandler(args[1]);
        break;
      case 'attach':
        // 附着到指定会话（交互式接管）
        await bg.attachHandler(args[1]);
        break;
      case 'kill':
        // 终止指定会话
        await bg.killHandler(args[1]);
        break;
      default:
        // --bg / --background 标记：以后台方式启动新会话
        await bg.handleBgFlag(args);
    }
    return;
  }

  // ========================================================================
  // 快速路径 #8: 模板作业命令
  // 支持的命令：new（新建）、list（列表）、reply（回复）
  // 用于模板化的 AI 任务作业系统。
  //
  // 注意：使用 process.exit(0) 而非 return，
  // 因为 mountFleetView 的 Ink TUI 可能留有事件循环句柄阻止自然退出。
  // ========================================================================
  if (feature('TEMPLATES') && (args[0] === 'new' || args[0] === 'list' || args[0] === 'reply')) {
    profileCheckpoint('cli_templates_path');

    const { templatesMain } = await import('../cli/handlers/templateJobs.js');
    await templatesMain(args);

    // process.exit (不是 return) —
    // mountFleetView 的 Ink TUI 可能留下事件循环句柄阻止自然退出
    // eslint-disable-next-line custom-rules/no-process-exit
    process.exit(0);
  }

  // ========================================================================
  // 快速路径 #9: environment-runner
  // 无头 BYOC（自带计算环境）运行器。
  // 在用户提供的容器/环境中以非交互模式自动执行 AI 任务。
  // feature() 门控保持内联以确保构建时死代码消除。
  // ========================================================================
  if (feature('BYOC_ENVIRONMENT_RUNNER') && args[0] === 'environment-runner') {
    profileCheckpoint('cli_environment_runner_path');

    const { environmentRunnerMain } = await import('../environment-runner/main.js');
    await environmentRunnerMain(args.slice(1));
    return;
  }

  // ========================================================================
  // 快速路径 #10: self-hosted-runner
  // 无头自托管运行器，通过 SelfHostedRunnerWorkerService API 轮询任务。
  // 采用注册 + 轮询模式（轮询即心跳）。
  // feature() 门控保持内联以确保构建时死代码消除。
  // ========================================================================
  if (feature('SELF_HOSTED_RUNNER') && args[0] === 'self-hosted-runner') {
    profileCheckpoint('cli_self_hosted_runner_path');

    const { selfHostedRunnerMain } = await import('../self-hosted-runner/main.js');
    await selfHostedRunnerMain(args.slice(1));
    return;
  }

  // ========================================================================
  // 快速路径 #11: --worktree --tmux
  // 在加载完整 CLI 之前先 exec 到 tmux 工作树环境中。
  // 这避免了在不需要的上下文中加载 29MB 的主应用。
  //
  // 支持 --tmux 和 --tmux=classic 两种写法。
  // ========================================================================
  const hasTmuxFlag = args.includes('--tmux') || args.includes('--tmux=classic');
  if (hasTmuxFlag && (args.includes('-w') || args.includes('--worktree') || args.some(a => a.startsWith('--worktree=')))) {
    profileCheckpoint('cli_tmux_worktree_fast_path');

    const { enableConfigs } = await import('../utils/config.js');
    enableConfigs();

    const { isWorktreeModeEnabled } = await import('../utils/worktreeModeEnabled.js');
    if (isWorktreeModeEnabled()) {
      const { execIntoTmuxWorktree } = await import('../utils/worktree.js');
      const result = await execIntoTmuxWorktree(args);

      // 如果被正确处理（已启动 tmux 会话），直接返回
      if (result.handled) {
        return;
      }

      // 如果未处理（例如发生错误），回退到正常 CLI
      if (result.error) {
        const { exitWithError } = await import('../utils/process.js');
        exitWithError(result.error);
      }
    }
  }

  // ========================================================================
  // 参数重定向：--update / --upgrade → update 子命令
  // 将常见的 update 标记错误用法重定向到正确的 update 子命令。
  // ========================================================================
  if (args.length === 1 && (args[0] === '--update' || args[0] === '--upgrade')) {
    process.argv = [process.argv[0]!, process.argv[1]!, 'update'];
  }

  // ========================================================================
  // --bare 标记：在模块求值阶段设置 SIMPLE 模式
  // 必须在 Commander 选项构建之前设置环境变量，
  // 以便门控在模块初始化时（而非 action 处理器内部）就生效。
  // ========================================================================
  if (args.includes('--bare')) {
    process.env.CLAUDE_CODE_SIMPLE = '1';
  }

  // ========================================================================
  // 默认路径：未匹配任何快速路径
  // 加载并运行完整的 CLI 主应用（~29MB 的 main.tsx）
  //
  // 步骤：
  //   1. startCapturingEarlyInput() — 开始捕获早期标准输入
  //      （在 main.tsx 加载期间用户可能已经输入了内容）
  //   2. await import('../main.js') — 动态加载完整主应用
  //   3. cliMain() — 执行 Commander.js 命令路由
  // ========================================================================
  const { startCapturingEarlyInput } = await import('../utils/earlyInput.js');
  startCapturingEarlyInput();

  profileCheckpoint('cli_before_main_import');
  const { main: cliMain } = await import('../main.js');
  profileCheckpoint('cli_after_main_import');

  await cliMain();
  profileCheckpoint('cli_after_main_complete');
}

// 立即执行 main() 函数
// eslint-disable-next-line custom-rules/no-top-level-side-effects
void main();
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJmZWF0dXJlIiwicHJvY2VzcyIsImVudiIsIkNPUkVQQUNLX0VOQUJMRV9BVVRPX1BJTiIsIkNMQVVERV9DT0RFX1JFTU9URSIsImV4aXN0aW5nIiwiTk9ERV9PUFRJT05TIiwiQ0xBVURFX0NPREVfQUJMQVRJT05fQkFTRUxJTkUiLCJrIiwibWFpbiIsIlByb21pc2UiLCJhcmdzIiwiYXJndiIsInNsaWNlIiwibGVuZ3RoIiwiY29uc29sZSIsImxvZyIsIk1BQ1JPIiwiVkVSU0lPTiIsInByb2ZpbGVDaGVja3BvaW50IiwiZW5hYmxlQ29uZmlncyIsImdldE1haW5Mb29wTW9kZWwiLCJtb2RlbElkeCIsImluZGV4T2YiLCJtb2RlbCIsImdldFN5c3RlbVByb21wdCIsInByb21wdCIsImpvaW4iLCJydW5DbGF1ZGVJbkNocm9tZU1jcFNlcnZlciIsInJ1bkNocm9tZU5hdGl2ZUhvc3QiLCJydW5Db21wdXRlclVzZU1jcFNlcnZlciIsInJ1bkRhZW1vbldvcmtlciIsImdldEJyaWRnZURpc2FibGVkUmVhc29uIiwiY2hlY2tCcmlkZ2VNaW5WZXJzaW9uIiwiQlJJREdFX0xPR0lOX0VSUk9SIiwiYnJpZGdlTWFpbiIsImV4aXRXaXRoRXJyb3IiLCJnZXRDbGF1ZGVBSU9BdXRoVG9rZW5zIiwiYWNjZXNzVG9rZW4iLCJkaXNhYmxlZFJlYXNvbiIsInZlcnNpb25FcnJvciIsIndhaXRGb3JQb2xpY3lMaW1pdHNUb0xvYWQiLCJpc1BvbGljeUFsbG93ZWQiLCJpbml0U2lua3MiLCJkYWVtb25NYWluIiwiaW5jbHVkZXMiLCJiZyIsInBzSGFuZGxlciIsImxvZ3NIYW5kbGVyIiwiYXR0YWNoSGFuZGxlciIsImtpbGxIYW5kbGVyIiwiaGFuZGxlQmdGbGFnIiwidGVtcGxhdGVzTWFpbiIsImV4aXQiLCJlbnZpcm9ubWVudFJ1bm5lck1haW4iLCJzZWxmSG9zdGVkUnVubmVyTWFpbiIsImhhc1RtdXhGbGFnIiwic29tZSIsImEiLCJzdGFydHNXaXRoIiwiaXNXb3JrdHJlZU1vZGVFbmFibGVkIiwiZXhlY0ludG9UbXV4V29ya3RyZWUiLCJyZXN1bHQiLCJoYW5kbGVkIiwiZXJyb3IiLCJDTEFVREVfQ09ERV9TSU1QTEUiLCJzdGFydENhcHR1cmluZ0Vhcmx5SW5wdXQiLCJjbGlNYWluIl0sInNvdXJjZXMiOlsiY2xpLnRzeCJdLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgeyBmZWF0dXJlIH0gZnJvbSAnYnVuOmJ1bmRsZSdcblxuLy8gQnVnZml4IGZvciBjb3JlcGFjayBhdXRvLXBpbm5pbmcsIHdoaWNoIGFkZHMgeWFybnBrZyB0byBwZW9wbGVzJyBwYWNrYWdlLmpzb25zXG4vLyBlc2xpbnQtZGlzYWJsZS1uZXh0LWxpbmUgY3VzdG9tLXJ1bGVzL25vLXRvcC1sZXZlbC1zaWRlLWVmZmVjdHNcbnByb2Nlc3MuZW52LkNPUkVQQUNLX0VOQUJMRV9BVVRPX1BJTiA9ICcwJ1xuXG4vLyBTZXQgbWF4IGhlYXAgc2l6ZSBmb3IgY2hpbGQgcHJvY2Vzc2VzIGluIENDUiBlbnZpcm9ubWVudHMgKGNvbnRhaW5lcnMgaGF2ZSAxNkdCKVxuLy8gZXNsaW50LWRpc2FibGUtbmV4dC1saW5lIGN1c3RvbS1ydWxlcy9uby10b3AtbGV2ZWwtc2lkZS1lZmZlY3Rz... (line truncated to 2000 chars)
