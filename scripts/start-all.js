import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const backend = path.join(root, 'backend')
const venv = path.join(backend, '.venv-runtime')
const windows = process.platform === 'win32'
const pythonPath = path.join(venv, windows ? 'Scripts/python.exe' : 'bin/python')
const npmCommand = windows ? 'npm.cmd' : 'npm'
const shell = windows

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
    shell,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status}`)
  }
}

function succeeds(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'ignore',
    windowsHide: true,
    shell,
  })
  return !result.error && result.status === 0
}

function pythonLauncher() {
  const candidates = process.env.PYTHON
    ? [[process.env.PYTHON, []]]
    : windows
      ? [['py', ['-3']], ['python', []]]
      : [['python3', []], ['python', []]]
  const available = candidates.find(([command, prefix]) =>
    succeeds(command, [...prefix, '--version']),
  )
  if (!available) throw new Error('Install Python 3.10+ or set the PYTHON environment variable.')
  return available
}

function prepareBackend() {
  if (!fs.existsSync(pythonPath)) {
    const [command, prefix] = pythonLauncher()
    run(command, [...prefix, '-m', 'venv', venv])
  }
  if (!succeeds(pythonPath, ['-c', 'import fastapi, uvicorn, sqlalchemy, pydantic_settings, pymysql; from zoneinfo import ZoneInfo; ZoneInfo("Asia/Kolkata")'])) {
    run(pythonPath, ['-m', 'pip', 'install', '-r', 'requirements.txt'], backend)
  }
  const envFile = path.join(backend, '.env')
  if (!fs.existsSync(envFile)) {
    fs.writeFileSync(
      envFile,
      'DATABASE_URL=sqlite:///./flame.db\nFRONTEND_ORIGIN=http://localhost:5173\n',
      { flag: 'wx' },
    )
  }
}

function prepareFrontend() {
  if (
    !fs.existsSync(path.join(root, 'node_modules')) ||
    !succeeds(npmCommand, ['ls', '--depth=0'])
  ) {
    run(npmCommand, ['install'])
  }
}

function startServices() {
  const children = []
  let stopping = false

  const stop = (exitCode = 0) => {
    if (stopping) return
    stopping = true
    for (const child of children) {
      if (child.exitCode === null) child.kill('SIGTERM')
    }
    process.exitCode = exitCode
  }

  const services = [
    {
      name: 'API',
      command: pythonPath,
      args: ['-m', 'uvicorn', 'app.main:app', '--reload', '--host', '0.0.0.0', '--port', '8000'],
      cwd: backend,
    },
    {
      name: 'Frontend',
      command: process.execPath,
      args: [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '0.0.0.0', '--port', '5173'],
      cwd: root,
    },
  ]

  for (const service of services) {
    const child = spawn(service.command, service.args, {
      cwd: service.cwd,
      stdio: 'inherit',
      windowsHide: true,
    })
    children.push(child)
    child.on('error', (error) => {
      console.error(`${service.name} failed to start:`, error.message)
      stop(1)
    })
    child.on('exit', (code) => {
      if (!stopping) {
        console.error(`${service.name} stopped${code ? ` with status ${code}` : ''}.`)
        stop(code || 0)
      }
    })
  }

  process.on('SIGINT', () => stop(0))
  process.on('SIGTERM', () => stop(0))
  console.log('Frontend: http://localhost:5173')
  console.log('API:      http://localhost:8000')
  console.log('Press Ctrl+C to stop both services.')
}

try {
  prepareBackend()
  prepareFrontend()
  startServices()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
