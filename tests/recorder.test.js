import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { UsageRecorder } from '../recorder.js'
import { localDateKey } from '../ledger.js'

const NOW = new Date(2026, 11, 24, 12, 0, 0).getTime()
const DAY = localDateKey(NOW)

function fakeCtx() {
  const listeners = new Map()
  return {
    on(name, fn) {
      listeners.set(name, fn)
      return () => { if (listeners.get(name) === fn) listeners.delete(name) }
    },
    emit(name, ...args) {
      const fn = listeners.get(name)
      if (fn !== undefined) fn(...args)
    },
    has(name) { return listeners.has(name) },
  }
}

function usage(inputTokens, outputTokens, rest = {}) {
  return { inputTokens, outputTokens, ...rest }
}

function recorderFor(home, extra = {}) {
  return new UsageRecorder({ home, now: () => NOW, flushDelayMs: 5, ...extra })
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function withTmp(fn) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dtu-rec-'))
  try {
    return await fn(tmp)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

test('records assistant usage from the live event stream into its own ledger file', () => withTmp(async (tmp) => {
  const rec = recorderFor(tmp)
  const ctx = fakeCtx()
  rec.start(ctx)
  await rec.ready()

  const session = {}
  ctx.emit('session/event', session, { type: 'request/header', data: { header: { config: { provider: 'p1', model: 'm1' } } } })
  ctx.emit('session/event', session, {
    type: 'assistant/message',
    data: { usage: usage(100, 50, { cacheReadTokens: 10, cacheWriteTokens: 5, reasoningTokens: 7 }) },
  })
  ctx.emit('session/event', session, { type: 'assistant/message', data: { usage: usage(1, 2) } })
  await rec.stop()

  const doc = JSON.parse(await readFile(path.join(tmp, 'dsh-today-usage', 'usage-ledger.json'), 'utf8'))
  const bucket = doc.days[DAY].p1.m1
  assert.deepEqual(bucket, {
    inputTokens: 101, outputTokens: 52, cacheReadTokens: 10, cacheWriteTokens: 5,
    reasoningTokens: 7, calls: 2, cost: 0,
  })
  assert.equal(rec.today().total, 168)
  assert.equal(rec.today().byModel[0].model, 'm1')
  assert.equal(ctx.has('session/event'), false, 'stop must unsubscribe the session listener')
}))

test('debounce: the file appears after the flush delay, not before', () => withTmp(async (tmp) => {
  const rec = recorderFor(tmp, { flushDelayMs: 40 })
  const ctx = fakeCtx()
  rec.start(ctx)
  await rec.ready()
  const session = {}
  ctx.emit('session/event', session, { type: 'request/context', data: { provider: 'p2', model: 'm2' } })
  ctx.emit('session/event', session, { type: 'assistant/message', data: { usage: usage(10, 5) } })

  const file = path.join(tmp, 'dsh-today-usage', 'usage-ledger.json')
  await assert.rejects(readFile(file, 'utf8'))
  await wait(90)
  const doc = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(doc.days[DAY].p2.m2.inputTokens, 10)
  await rec.stop()
}))

test('falls back to the session request route when its request events predate the recorder', () => withTmp(async (tmp) => {
  const rec = recorderFor(tmp)
  const ctx = fakeCtx()
  rec.start(ctx)
  await rec.ready()

  const contextSession = { requestContext: () => ({ provider: 'p3', model: 'm3' }) }
  ctx.emit('session/event', contextSession, { type: 'assistant/message', data: { usage: usage(20, 10) } })

  const headerSession = { requestHeader: () => ({ config: { provider: 'p4', model: 'm4' } }) }
  ctx.emit('session/event', headerSession, { type: 'assistant/message', data: { usage: usage(5, 5) } })

  const today = rec.today()
  assert.equal(today.total, 40)
  assert.deepEqual(
    today.byModel.map((row) => [row.provider, row.model, row.tokens]),
    [['p3', 'm3', 30], ['p4', 'm4', 10]],
  )
  await rec.stop()
}))

test('skips usage until a route is known, then records later events', () => withTmp(async (tmp) => {
  const rec = recorderFor(tmp)
  const ctx = fakeCtx()
  rec.start(ctx)
  await rec.ready()
  const session = {}
  ctx.emit('session/event', session, { type: 'assistant/message', data: { usage: usage(100, 100) } })
  assert.equal(rec.today().total, 0)

  ctx.emit('session/event', session, { type: 'request/header', data: { header: { config: { provider: 'p5', model: '' } } } })
  ctx.emit('session/event', session, { type: 'assistant/message', data: { usage: usage(3, 4) } })
  const today = rec.today()
  assert.equal(today.total, 7)
  assert.equal(today.byModel[0].model, 'unknown')
  await rec.stop()
}))

test('one-time import from the dsh-usage ledger, then reads only its own file', () => withTmp(async (tmp) => {
  const legacy = path.join(tmp, 'dsh-usage', 'usage-ledger.json')
  await mkdir(path.dirname(legacy), { recursive: true })
  await writeFile(legacy, JSON.stringify({
    version: 1,
    days: { [DAY]: { legacyProvider: { oldModel: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, calls: 3, cost: 0 } } } },
  }))

  const rec = recorderFor(tmp)
  rec.start(fakeCtx())
  await rec.ready()
  assert.equal(rec.today().total, 1500)

  const own = JSON.parse(await readFile(path.join(tmp, 'dsh-today-usage', 'usage-ledger.json'), 'utf8'))
  assert.equal(own.days[DAY].legacyProvider.oldModel.inputTokens, 1000)

  await rm(path.join(tmp, 'dsh-usage'), { recursive: true, force: true })
  const rec2 = recorderFor(tmp)
  rec2.start(fakeCtx())
  await rec2.ready()
  assert.equal(rec2.today().total, 1500, 'own ledger now holds the imported data')
  assert.equal(rec2.today().byModel[0].model, 'oldModel')
}))

test('corrupt own ledger reports ledger-parse and does not get overwritten by an empty flush', () => withTmp(async (tmp) => {
  const ownPath = path.join(tmp, 'dsh-today-usage', 'usage-ledger.json')
  await mkdir(path.dirname(ownPath), { recursive: true })
  await writeFile(ownPath, '{oops')

  const rec = recorderFor(tmp)
  const ctx = fakeCtx()
  rec.start(ctx)
  await rec.ready()
  assert.deepEqual(rec.today(), { ok: false, error: 'ledger-parse' })
  await rec.stop()
  assert.equal(await readFile(ownPath, 'utf8'), '{oops', 'empty flush must not clobber the unreadable ledger')

  const rec2 = recorderFor(tmp)
  const ctx2 = fakeCtx()
  rec2.start(ctx2)
  await rec2.ready()
  const session = { requestContext: () => ({ provider: 'p6', model: 'm6' }) }
  ctx2.emit('session/event', session, { type: 'assistant/message', data: { usage: usage(7, 8) } })
  assert.equal(rec2.today().ok, true)
  assert.equal(rec2.today().total, 15)
  await rec2.stop()
  const doc = JSON.parse(await readFile(ownPath, 'utf8'))
  assert.equal(doc.days[DAY].p6.m6.inputTokens, 7)
}))

test('reads its own persisted ledger on start and adds new events on top', () => withTmp(async (tmp) => {
  const ownPath = path.join(tmp, 'dsh-today-usage', 'usage-ledger.json')
  await mkdir(path.dirname(ownPath), { recursive: true })
  await writeFile(ownPath, JSON.stringify({
    version: 1,
    days: { [DAY]: { p7: { m7: { inputTokens: 100, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, calls: 1, cost: 0 } } } },
  }))

  const rec = recorderFor(tmp)
  const ctx = fakeCtx()
  rec.start(ctx)
  await rec.ready()
  assert.equal(rec.today().total, 100)

  const session = { requestContext: () => ({ provider: 'p7', model: 'm7' }) }
  ctx.emit('session/event', session, { type: 'assistant/message', data: { usage: usage(10, 5) } })
  assert.equal(rec.today().total, 115)
  await rec.stop()
  const doc = JSON.parse(await readFile(ownPath, 'utf8'))
  assert.equal(doc.days[DAY].p7.m7.inputTokens, 110)
  assert.equal(doc.days[DAY].p7.m7.calls, 2)
}))
