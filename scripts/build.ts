#!/usr/bin/env bun
/**
 * Claude Code 构建脚本（简化版）
 * src/ 已是可直接编译的源码，无需 9 步转换。
 */

import { execSync } from 'child_process'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { resolve } from 'path'

const ROOT = resolve(import.meta.dir, '..')
const distFile = resolve(ROOT, 'dist/cli.js')

// ── 步骤 1：Bun 打包 ──
console.log('Building...')
try {
  execSync(
    'bun build ./src/entrypoints/cli.tsx --outdir ./dist --target node 2>&1',
    { cwd: ROOT, stdio: 'inherit' }
  )
  console.log('Build succeeded!')
} catch (e: any) {
  console.error('Build failed!')
  process.exit(1)
}

// ── 步骤 2：修补 useEffectEvent ──
// 自定义 Ink 调和器不支持 React 19 的 useEffectEvent hook，
// 替换为 useRef 通用 polyfill。
console.log('Patching useEffectEvent...')
if (existsSync(distFile)) {
  let content = readFileSync(distFile, 'utf-8')

  content = content.replace(
    /exports\.useEffectEvent\s*=\s*function\s*\(\s*callback\s*\)\s*\{\s*\n?\s*return\s+resolveDispatcher\s*\(\s*\)\.useEffectEvent\s*\(\s*callback\s*\)\s*;?\s*\n?\s*\}/,
    `exports.useEffectEvent = function(callback) {
      var ref = { current: callback };
      return function() {
        var args = Array.prototype.slice.call(arguments);
        return ref.current.apply(null, args);
      };
    }`
  )

  content = content.replace(
    /resolveDispatcher\s*\(\s*\)\s*\.\s*useEffectEvent\s*\(\s*callback\s*\)/g,
    `(function(cb) { var r = {current: cb}; return function() { var a = Array.prototype.slice.call(arguments); return r.current.apply(null, a); }; })(callback)`
  )

  writeFileSync(distFile, content)
  console.log('  Patched useEffectEvent')
}

// ── 步骤 3：添加 shebang + 可执行权限 ──
if (existsSync(distFile)) {
  let content = readFileSync(distFile, 'utf-8')
  if (!content.startsWith('#!')) {
    content = '#!/usr/bin/env node\n' + content
    writeFileSync(distFile, content)
  }
  try { execSync('chmod +x ' + distFile) } catch {}
}

console.log(`Done! Output: ${distFile}`)
