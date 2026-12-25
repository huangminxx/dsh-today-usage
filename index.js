import { UsageRecorder } from './recorder.js'

export const name = 'dsh-today-usage'
export const inject = ['webServer']

const ROUTE_PATH = '/api/dsh-today-usage/today.json'

function isLoopback(req) {
  const addr = req.socket?.remoteAddress ?? ''
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
}

function writeJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

export function apply(ctx) {
  const recorder = new UsageRecorder()

  ctx.effect(() => recorder.start(ctx), 'dsh-today-usage: usage recorder')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_PATH,
    auth: 'anonymous',
    handler: async (req, res) => {
      if (!isLoopback(req)) {
        writeJson(res, 403, { ok: false, error: 'forbidden: loopback-only' })
        return
      }
      await recorder.ready()
      writeJson(res, 200, recorder.today())
    },
  }), 'dsh-today-usage: today route')
}
