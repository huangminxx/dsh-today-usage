// Pure helpers over the usage-ledger document format shared with dsh-usage:
//   { version: 1, days: { 'YYYY-MM-DD': { [provider]: { [model]: totals } } } }
// The Host recorder writes this document; summarizeToday reads it.
// totalTokens intentionally excludes reasoningTokens (same metric as the
// dsh-usage sidebar badge).

const SAFE_KEY = (key) => key !== '__proto__' && key !== 'constructor' && key !== 'prototype'

function finiteCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

export function createLedgerDocument() {
  return { version: 1, days: {} }
}

export function localDateKey(atMs = Date.now()) {
  const d = new Date(atMs)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function isLedgerDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false
  const atMs = new Date(key + 'T12:00:00').getTime()
  return Number.isFinite(atMs) && localDateKey(atMs) === key
}

export function emptyTotals() {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, calls: 0, cost: 0 }
}

export function addTotals(left, right) {
  left.inputTokens += right.inputTokens
  left.outputTokens += right.outputTokens
  left.cacheReadTokens += right.cacheReadTokens
  left.cacheWriteTokens += right.cacheWriteTokens
  left.reasoningTokens += right.reasoningTokens
  left.calls += right.calls
  left.cost += right.cost
  return left
}

export function normalizeTotals(value) {
  const t = value ?? {}
  return {
    inputTokens: finiteCount(t.inputTokens),
    outputTokens: finiteCount(t.outputTokens),
    cacheReadTokens: finiteCount(t.cacheReadTokens),
    cacheWriteTokens: finiteCount(t.cacheWriteTokens),
    reasoningTokens: finiteCount(t.reasoningTokens),
    calls: finiteCount(t.calls),
    cost: finiteCount(t.cost),
  }
}

export function foldUsage(doc, atMs, provider, model, usage) {
  if (!doc || typeof doc !== 'object' || !doc.days || typeof doc.days !== 'object') return
  if (typeof provider !== 'string' || typeof model !== 'string') return
  if (!SAFE_KEY(provider) || !SAFE_KEY(model)) return
  const bucket = normalizeTotals(usage)
  if (bucket.calls <= 0 && bucket.inputTokens + bucket.outputTokens + bucket.cacheReadTokens + bucket.cacheWriteTokens <= 0) return
  const dayKey = localDateKey(atMs)
  const day = doc.days[dayKey] ?? {}
  const models = day[provider] ?? {}
  const totals = models[model] ?? emptyTotals()
  addTotals(totals, bucket)
  models[model] = totals
  day[provider] = models
  doc.days[dayKey] = day
}

export function pruneLedger(doc, todayKey, retainDays) {
  const cutoff = new Date(todayKey + 'T00:00:00')
  cutoff.setDate(cutoff.getDate() - retainDays)
  const cutoffKey = localDateKey(cutoff.getTime())
  let pruned = 0
  for (const key of Object.keys(doc.days)) {
    if (key < cutoffKey) {
      delete doc.days[key]
      pruned += 1
    }
  }
  return pruned
}

function reviveTotals(value) {
  if (typeof value !== 'object' || value === null) return undefined
  const source = value
  const num = (key) => typeof source[key] === 'number' && Number.isFinite(source[key]) ? source[key] : 0
  return {
    inputTokens: num('inputTokens'),
    outputTokens: num('outputTokens'),
    cacheReadTokens: num('cacheReadTokens'),
    cacheWriteTokens: num('cacheWriteTokens'),
    reasoningTokens: num('reasoningTokens'),
    calls: num('calls'),
    cost: num('cost'),
  }
}

export function deserializeLedger(value) {
  const doc = createLedgerDocument()
  if (typeof value !== 'object' || value === null) return doc
  const days = value.days
  if (typeof days !== 'object' || days === null) return doc
  for (const [dateKey, providers] of Object.entries(days)) {
    if (!isLedgerDateKey(dateKey) || typeof providers !== 'object' || providers === null) continue
    const atMs = new Date(dateKey + 'T12:00:00').getTime()
    for (const [provider, models] of Object.entries(providers)) {
      if (typeof models !== 'object' || models === null) continue
      for (const [model, totals] of Object.entries(models)) {
        const revived = reviveTotals(totals)
        if (revived !== undefined) foldUsage(doc, atMs, provider, model, revived)
      }
    }
  }
  return doc
}

export function totalTokens(totals) {
  const t = normalizeTotals(totals)
  return t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens + t.outputTokens
}

export function cacheTokens(totals) {
  const t = normalizeTotals(totals)
  return t.cacheReadTokens + t.cacheWriteTokens
}

export function summarizeToday(doc, dateKey) {
  const empty = { total: 0, totalCache: 0, byModel: [], restCount: 0, restTokens: 0, restCacheTokens: 0 }
  const day = doc && doc.days && SAFE_KEY(dateKey) ? doc.days[dateKey] : undefined
  if (day === undefined || typeof day !== 'object' || day === null) return empty

  const rows = []
  let total = 0
  let totalCache = 0
  for (const provider of Object.keys(day)) {
    if (!SAFE_KEY(provider)) continue
    const models = day[provider]
    if (models === undefined || typeof models !== 'object' || models === null) continue
    for (const model of Object.keys(models)) {
      if (!SAFE_KEY(model)) continue
      const bucket = models[model]
      if (bucket === undefined || typeof bucket !== 'object' || bucket === null) continue
      const tokens = totalTokens(bucket)
      const cache = cacheTokens(bucket)
      const calls = Number(bucket.calls ?? 0)
      if (tokens <= 0 && calls <= 0) continue
      rows.push({ provider, model, tokens, cacheTokens: cache, calls })
      total += tokens
      totalCache += cache
    }
  }
  rows.sort((a, b) => b.tokens - a.tokens)

  const CAP = 8
  const byModel = rows.slice(0, CAP)
  const rest = rows.slice(CAP)
  const restTokens = rest.reduce((sum, row) => sum + row.tokens, 0)
  const restCacheTokens = rest.reduce((sum, row) => sum + row.cacheTokens, 0)
  return { total, totalCache, byModel, restCount: rest.length, restTokens, restCacheTokens }
}
