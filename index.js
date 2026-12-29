import { UsageRecorder } from './recorder.js'

export const name = 'dsh-today-usage'
export const inject = ['webServer']

const ROUTE_PATH = '/api/dsh-today-usage/today.json'

function writeJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

export function apply(ctx) {
  const recorder = new UsageRecorder()

  ctx.effect(() => recorder.start(ctx), 'dsh-today-usage: usage recorder')

  // auth: 'required' 走 DSH 的路由准入（webserver/authorize）：只有通过 DSH
  // 会话认证的页面能到达。DSH 的来源检查同时接受监听地址字面量，所以用
  // --host 绑定局域网地址时也能访问（此前手写的 loopback 判断会把它 403 掉）。
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_PATH,
    auth: 'required',
    handler: async (req, res) => {
      await recorder.ready()
      writeJson(res, 200, recorder.today())
    },
  }), 'dsh-today-usage: today route')
}
