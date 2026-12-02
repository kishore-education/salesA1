import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const windows = process.platform === 'win32'
const python = path.join(root, 'backend', '.venv-runtime', windows ? 'Scripts/python.exe' : 'bin/python')
const args = [
  '-m', 'PyInstaller', '--noconfirm', '--clean', '--onedir', '--name', 'flame-api',
  '--paths', path.join(root, 'backend'), '--collect-submodules', 'app', '--collect-all', 'tzdata',
  '--distpath', path.join(root, 'desktop-build', 'backend'),
  '--workpath', path.join(root, 'desktop-build', 'pyinstaller'),
  '--specpath', path.join(root, 'desktop-build'),
  path.join(root, 'backend', 'desktop_server.py'),
]

const result = spawnSync(python, args, { cwd: root, stdio: 'inherit', windowsHide: true })
if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)
