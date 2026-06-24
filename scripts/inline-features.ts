#!/usr/bin/env bun
/**
 * feature flag 内联工具
 * 读取 src/shims/bun-bundle-shim.ts 的 ENABLED_FLAGS 集合，
 * 将所有 feature('FLAG') 调用替换为 true/false 字面量。
 */

import { readFileSync, writeFileSync } from 'fs'
import { globSync } from 'glob'

// 1. 从 shim 读取启用的 flag 列表
const shim = readFileSync('src/shims/bun-bundle-shim.ts', 'utf-8')
const setMatch = shim.match(/ENABLED_FLAGS\s*=\s*new\s+Set\(\[([^\]]*)\]\)/)
if (!setMatch) {
  console.error('无法从 bun-bundle-shim.ts 解析 ENABLED_FLAGS')
  process.exit(1)
}
const enabled = new Set(
  setMatch[1]
    .replace(/\/\/.*/g, '')       // 去除注释
    .split(',')
    .map(s => s.trim().replace(/['"]/g, ''))
    .filter(Boolean)
)
console.log(`已加载 ${enabled.size} 个启用的 flag`)

// 2. 扫描所有源文件，替换 feature() 调用
const files = globSync('src/**/*.{ts,tsx}')
let totalReplaced = 0
let filesModified = 0

for (const file of files) {
  let content = readFileSync(file, 'utf-8')
  const original = content

  // 替换 feature('FLAG') → true/false
  content = content.replace(
    /feature\s*\(\s*['"]([A-Z_]+)['"]\s*\)/g,
    (_, flag: string) => {
      totalReplaced++
      return enabled.has(flag) ? 'true' : 'false'
    }
  )

  // 删除 import { feature } from 'bun:bundle' 或 from shim
  content = content.replace(
    /import\s*\{[^}]*\bfeature\b[^}]*\}\s*from\s*['"][^'"]+bun-bundle[^'"]*['"]\s*;?\n?/g,
    (match) => {
      const remaining = (match.match(/\{([^}]*)\}/)?.[1] || '')
        .split(',')
        .map(s => s.trim())
        .filter(s => s && s !== 'feature')
        .join(', ')
      if (remaining) return `import { ${remaining} } from '../shims/bun-bundle-shim'\n`
      return ''
    }
  )

  if (content !== original) {
    writeFileSync(file, content)
    filesModified++
  }
}

console.log(`替换了 ${totalReplaced} 个 feature() 调用（${filesModified} 个文件）`)
console.log('完成！现在可以 bun run build 了')
