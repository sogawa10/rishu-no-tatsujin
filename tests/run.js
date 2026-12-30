// npm test から Vitest を起動する．
// Windows でドライブ名が小文字（c:）のターミナルだと Vitest が動かないため，大文字にそろえる
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

const root = path
  .resolve(import.meta.dirname, '..')
  .replace(/^[a-z]:/u, (drive) => drive.toUpperCase())
const vitest = path.join(root, 'node_modules', 'vitest', 'vitest.mjs')
const { status } = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
})
process.exit(status ?? 1)
