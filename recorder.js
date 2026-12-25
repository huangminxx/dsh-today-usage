import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {
  createLedgerDocument, deserializeLedger, foldUsage, localDateKey, normalizeTotals, pruneLedger, summarizeToday,
} from './ledger.js'

const FLUSH_DEBOUNCE_MS = 3000
const RETAIN_DAYS = 180

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

// Atomic whole-file replace: temp file, fsync, close, rename over the target.
async function writeJsonAtomic(file, value) {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    const handle = await open(temp, 'w')
    try {
      await handle.writeFile(JSON.stringify(value, null, 1), 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temp, file)
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
}

function totalsFrom(usage) {
  const t = normalizeTotals(usage)
  return { ...t, calls: 1, cost: 0 }
}

function routeOf(provider, model) {
  return { provider, model: typeof model === 'string' ? model : '' }
}

// Fallback for sessions whose request/header or request/context event happened
// before this recorder started (its in-memory route map is empty then).
function routeFromSession(session) {
  try {
    const context = session?.requestContext?.()
    if (context && typeof context.provider === 'string' && context.provider) {
      return routeOf(context.provider, context.model)
    }
  } catch {}
  try {
    const config = session?.requestHeader?.()?.config
    if (config && typeof config.provider === 'string' && config.provider) {
      return routeOf(config.provider, config.model)
    }
  } catch {}
  return undefined
}

// Fold a loaded document into the live in-memory ledger. Additive, so events
// received while the file was being read are preserved.
function mergeLedger(target, source) {
  for (const [dayKey, providers] of Object.entries(source.days)) {
    const atMs = new Date(dayKey + 'T12:00:00').getTime()
    for (const [provider, models] of Object.entries(providers)) {
      for (const [model, totals] of Object.entries(models)) {
        foldUsage(target, atMs, provider, model, totals)
      }
    }
  }
}

export class UsageRecorder {
  constructor(options = {}) {
    const home = options.home ?? dshHome()
    this.ledgerPath = options.ledgerPath ?? path.join(home, 'dsh-today-usage', 'usage-ledger.json')
    this.legacyPath = options.legacyPath ?? path.join(home, 'dsh-usage', 'usage-ledger.json')
    this.retainDays = options.retainDays ?? RETAIN_DAYS
    this.flushDelayMs = options.flushDelayMs ?? FLUSH_DEBOUNCE_MS
    this.now = options.now ?? (() => Date.now())

    this.ledger = createLedgerDocument()
    this.sessionRoutes = new WeakMap()
    this.loaded = false
    this.stopped = false
    this.loadError = undefined
    this.lastPrune = undefined
    this.flushTimer = undefined
    this.flushChain = Promise.resolve()
    this.loadPromise = undefined
    this.sessionListenerDisposer = undefined
    this.stopPromise = undefined
  }

  start(ctx) {
    this.sessionListenerDisposer = ctx.on('session/event', (session, event) => this.onSessionEvent(session, event))
    this.loadPromise = this.load()
    return () => this.stop()
  }

  async ready() {
    await this.loadPromise
    return this
  }

  today() {
    const date = localDateKey(this.now())
    if (this.loadError) return { ok: false, error: this.loadError }
    return { ok: true, date, ...summarizeToday(this.ledger, date), updatedAt: this.now() }
  }

  async load() {
    let imported = false
    try {
      let raw
      let source = 'own'
      try {
        raw = await readFile(this.ledgerPath, 'utf8')
      } catch (error) {
        if (error?.code === 'ENOENT') {
          // First run: one-time import of the dsh-usage ledger so existing
          // today's totals carry over. After this we only read our own file.
          try {
            raw = await readFile(this.legacyPath, 'utf8')
            source = 'legacy'
          } catch {
            raw = undefined
          }
        } else {
          this.loadError = 'ledger-parse'
        }
      }
      if (raw !== undefined) {
        try {
          const doc = deserializeLedger(JSON.parse(raw))
          mergeLedger(this.ledger, doc)
          if (source === 'legacy' && Object.keys(doc.days).length > 0) imported = true
        } catch {
          if (source === 'own') this.loadError = 'ledger-parse'
        }
      }
    } catch {
      // A malformed ledger must never break plugin activation.
    } finally {
      this.loaded = true
      this.pruneIfNeeded()
    }
    if (imported) {
      try {
        await this.flushLedger()
      } catch {}
    }
  }

  onSessionEvent(session, event) {
    if (this.stopped) return
    try {
      if (!event || typeof event !== 'object') return
      if (event.type === 'request/header') {
        const config = event.data?.header?.config
        if (config && typeof config.provider === 'string' && config.provider) {
          this.sessionRoutes.set(session, routeOf(config.provider, config.model))
        }
      } else if (event.type === 'request/context') {
        const data = event.data
        if (data && typeof data.provider === 'string' && data.provider) {
          this.sessionRoutes.set(session, routeOf(data.provider, data.model))
        }
      } else if (event.type === 'assistant/message') {
        const usage = event.data?.usage
        if (usage === undefined || usage === null || typeof usage !== 'object') return
        const route = this.sessionRoutes.get(session) ?? routeFromSession(session)
        if (route === undefined || route.provider === '') return
        foldUsage(this.ledger, this.now(), route.provider, route.model || 'unknown', totalsFrom(usage))
        this.loadError = undefined
        this.pruneIfNeeded()
        this.scheduleFlush()
      }
    } catch {
      // A malformed event must not break the session loop.
    }
  }

  scheduleFlush() {
    if (this.flushTimer !== undefined || this.stopped) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined
      void this.flushLedger()
    }, this.flushDelayMs)
  }

  // Serialize writes so two flushes never target the same file concurrently.
  flushLedger() {
    const next = this.flushChain.then(() => this.writeLedgerOnce())
    this.flushChain = next.catch(() => {})
    return next
  }

  async writeLedgerOnce() {
    if (!this.loaded || this.loadError) return
    try {
      await mkdir(path.dirname(this.ledgerPath), { recursive: true })
      await writeJsonAtomic(this.ledgerPath, this.ledger)
    } catch {
      // Writes are best-effort; the in-memory ledger stays authoritative.
    }
  }

  pruneIfNeeded() {
    if (!this.loaded) return
    const todayKey = localDateKey(this.now())
    if (this.lastPrune?.dayKey === todayKey && this.lastPrune.retainDays === this.retainDays) return
    const pruned = pruneLedger(this.ledger, todayKey, this.retainDays)
    this.lastPrune = { dayKey: todayKey, retainDays: this.retainDays }
    if (pruned > 0) this.scheduleFlush()
  }

  stop() {
    if (this.stopPromise) return this.stopPromise
    this.stopped = true
    if (this.flushTimer !== undefined) {
      clearTimeout(this.flushTimer)
      this.flushTimer = undefined
    }
    try {
      this.sessionListenerDisposer?.()
    } catch {}
    this.sessionListenerDisposer = undefined
    this.stopPromise = (async () => {
      await this.loadPromise
      await this.flushLedger()
    })()
    return this.stopPromise
  }
}
