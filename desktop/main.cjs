const { app, BrowserWindow, dialog } = require('electron')
const { spawn } = require('node:child_process')
const http = require('node:http')
const net = require('node:net')
const fs = require('node:fs')
const path = require('node:path')

let backendProcess
let webServer
let backendPort
let mainWindow
const debugLogPath = path.join(process.env.TEMP || process.cwd(), 'flame-desktop-main.log')

function startupLog(message) {
  const line = `${new Date().toISOString()} ${message}\n`
  try { fs.appendFileSync(debugLogPath, line) } catch {}
  try {
    const userData = app.getPath('userData')
    fs.mkdirSync(userData, { recursive: true })
    fs.appendFileSync(path.join(userData, 'startup.log'), line)
  } catch (error) {
    console.error('Could not write startup log:', error)
  }
}

process.on('uncaughtException', (error) => startupLog(`Uncaught exception: ${error.stack || error}`))
process.on('unhandledRejection', (error) => startupLog(`Unhandled rejection: ${error?.stack || error}`))
startupLog('Desktop main script loaded')
try { app.setName('Flame Sales') } catch (error) { startupLog(`Could not set app name: ${error.stack || error}`) }

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close((error) => error ? reject(error) : resolve(port))
    })
  })
}

function listen(server, port = 0) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server.address().port))
  })
}

function waitForApi(port, child) {
  const deadline = Date.now() + 45000
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (child.exitCode !== null) return reject(new Error('The local API stopped during startup.'))
      http.get(`http://127.0.0.1:${port}/api/health`, (response) => {
        response.resume()
        if (response.statusCode === 200) return resolve()
        retry()
      }).on('error', retry)
    }
    const retry = () => {
      if (Date.now() > deadline) return reject(new Error('The local API did not start in time.'))
      setTimeout(poll, 300)
    }
    poll()
  })
}

function mimeType(file) {
  return ({
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  })[path.extname(file).toLowerCase()] || 'application/octet-stream'
}

function createWebServer(frontendPath, apiPort) {
  return http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const proxy = http.request({
        hostname: '127.0.0.1', port: apiPort, method: request.method,
        path: `${url.pathname}${url.search}`, headers: { ...request.headers, host: `127.0.0.1:${apiPort}` },
      }, (apiResponse) => {
        response.writeHead(apiResponse.statusCode || 502, apiResponse.headers)
        apiResponse.pipe(response)
      })
      proxy.on('error', () => { response.writeHead(502); response.end('Local API unavailable') })
      request.pipe(proxy)
      return
    }

    let relativePath
    try { relativePath = decodeURIComponent(url.pathname).replace(/^[/\\]+/, '') }
    catch { response.writeHead(400); response.end('Bad request'); return }
    let target = path.resolve(frontendPath, relativePath || 'index.html')
    if (!target.startsWith(`${path.resolve(frontendPath)}${path.sep}`) && target !== path.join(frontendPath, 'index.html')) {
      response.writeHead(403); response.end('Forbidden'); return
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) target = path.join(frontendPath, 'index.html')
    response.writeHead(200, { 'Content-Type': mimeType(target), 'Cache-Control': 'no-cache' })
    fs.createReadStream(target).pipe(response)
  })
}

async function start() {
  const packaged = app.isPackaged
  const resources = process.resourcesPath
  const frontendPath = packaged ? path.join(resources, 'frontend') : path.join(__dirname, '..', 'dist')
  const seedDatabase = packaged ? path.join(resources, 'flame.db') : path.join(__dirname, '..', 'backend', 'flame.db')
  const appDataPath = path.join(app.getPath('userData'), 'flame.db')
  fs.mkdirSync(path.dirname(appDataPath), { recursive: true })
  if (!fs.existsSync(appDataPath) && fs.existsSync(seedDatabase)) fs.copyFileSync(seedDatabase, appDataPath)
  startupLog(`Starting (packaged=${packaged}) resources=${resources} frontend=${frontendPath} database=${appDataPath}`)
  if (!fs.existsSync(path.join(frontendPath, 'index.html'))) throw new Error(`Frontend files are missing: ${frontendPath}`)

  backendPort = await freePort()
  const originPort = await freePort()
  const databaseUrl = `sqlite:///${appDataPath.replace(/\\/g, '/')}`
  const environment = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    FRONTEND_ORIGIN: `http://127.0.0.1:${originPort}`,
    PYTHONUTF8: '1',
  }
  if (packaged) {
    const serverPath = path.join(resources, 'backend', 'flame-api.exe')
    if (!fs.existsSync(serverPath)) throw new Error(`Bundled API executable is missing: ${serverPath}`)
    const logHandle = fs.openSync(path.join(app.getPath('userData'), 'startup.log'), 'a')
    backendProcess = spawn(serverPath, ['--port', String(backendPort)], { env: environment, windowsHide: true, stdio: ['ignore', logHandle, logHandle] })
    fs.closeSync(logHandle)
  } else {
    const root = path.join(__dirname, '..')
    const python = path.join(root, 'backend', '.venv-runtime', 'Scripts', 'python.exe')
    backendProcess = spawn(python, [path.join(root, 'backend', 'desktop_server.py'), '--port', String(backendPort)], {
      cwd: path.join(root, 'backend'), env: environment, windowsHide: true, stdio: 'ignore',
    })
  }
  backendProcess.once('error', (error) => startupLog(`Could not start local API: ${error.stack || error}`))
  backendProcess.once('exit', (code) => { if (code && !app.isQuitting) startupLog(`Local API exited with code ${code}`) })
  startupLog(`Started local API process on port ${backendPort}`)
  await waitForApi(backendPort, backendProcess)
  startupLog('Local API health check passed')

  webServer = createWebServer(frontendPath, backendPort)
  const webPort = await listen(webServer, originPort)
  startupLog(`Desktop web server listening on port ${webPort}`)
  mainWindow = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 640,
    backgroundColor: '#090b0e', show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.on('did-fail-load', (_event, code, description) => startupLog(`Frontend load failed (${code}): ${description}`))
  await mainWindow.loadURL(`http://127.0.0.1:${webPort}`)
  startupLog('Frontend loaded')
}

app.whenReady().then(() => start().catch((error) => {
  startupLog(`Desktop app startup failed: ${error.stack || error}`)
  dialog.showErrorBox('Flame Sales could not start', `${error.message}\n\nStartup details were saved to:\n${path.join(app.getPath('userData'), 'startup.log')}`)
  app.quit()
}))

app.on('before-quit', () => {
  app.isQuitting = true
  if (backendProcess && backendProcess.exitCode === null) backendProcess.kill()
  if (webServer) webServer.close()
})

app.on('window-all-closed', () => app.quit())
