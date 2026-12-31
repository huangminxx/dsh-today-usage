import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cacheTokens, createLedgerDocument, deserializeLedger, foldUsage, localDateKey, pruneLedger, totalTokens, summarizeToday,
} from '../ledger.js'

const totals = (input, output, cacheRead, cacheWrite, calls) => ({
  inputTokens: input, outputTokens: output,
  cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite,
  reasoningTokens: 999999, calls, cost: 1.5,
})

test('totalTokens excludes reasoningTokens (matches dsh-usage badge)', () => {
  assert.equal(totalTokens(totals(100, 50, 30, 20, 3)), 200)
})

test('cacheTokens sums cache read and write', () => {
  assert.equal(cacheTokens(totals(100, 50, 30, 20, 3)), 50)
  assert.equal(cacheTokens({ inputTokens: 5 }), 0)
})

test('summarizeToday aggregates providers/models, sorts desc, computes total', () => {
  const doc = {
    version: 1,
    days: {
      '2026-12-24': {
        'deepseek-account': {
          'deepseek-chat': totals(100000000, 10000000, 4000000, 1234567, 37),
          'deepseek-flash': totals(10, 5, 0, 0, 1),
        },
        'workbuddy': {
          'hy4free': totals(20, 10, 0, 0, 2),
        },
      },
      '2026-12-23': {
        'x': { 'y': totals(1, 1, 1, 1, 1) },
      },
    },
  }
  const result = summarizeToday(doc, '2026-12-24')
  assert.equal(result.total, 115234567 + 15 + 30)
  assert.equal(result.byModel[0].model, 'deepseek-chat')
  assert.equal(result.byModel[0].tokens, 115234567)
  assert.equal(result.byModel[0].calls, 37)
  assert.equal(result.byModel[0].cacheTokens, 5234567)
  assert.equal(result.byModel[1].cacheTokens, 0)
  assert.equal(result.byModel.length, 3)
  assert.equal(result.totalCache, 5234567)
  assert.equal(result.restCount, 0)
  assert.equal(result.restCacheTokens, 0)
})

test('summarizeToday: missing day yields empty summary', () => {
  const result = summarizeToday({ version: 1, days: {} }, '2026-12-24')
  assert.equal(result.total, 0)
  assert.equal(result.totalCache, 0)
  assert.deepEqual(result.byModel, [])
  assert.equal(result.restCacheTokens, 0)
})

test('summarizeToday: caps at 8 rows with rest aggregate', () => {
  const day = {}
  for (let i = 0; i < 10; i++) {
    day['p' + i] = { m: totals(i * 1000 + 1, 0, 0, 0, 1) }
  }
  const result = summarizeToday({ version: 1, days: { '2026-12-24': day } }, '2026-12-24')
  assert.equal(result.byModel.length, 8)
  assert.equal(result.byModel[0].tokens, 9001)   // 降序：p9 在前
  assert.equal(result.restCount, 2)
  assert.equal(result.restTokens, 1001 + 1)
  assert.equal(result.restCacheTokens, 0)
})

test('summarizeToday: aggregates cache tokens per row, total and rest', () => {
  const day = {}
  for (let i = 0; i < 10; i++) {
    day['p' + i] = { m: totals(1000 * (i + 1), 0, 10 * i, 2 * i, 1) }
  }
  const result = summarizeToday({ version: 1, days: { '2026-12-24': day } }, '2026-12-24')
  assert.equal(result.byModel.length, 8)
  assert.equal(result.byModel[0].cacheTokens, 10 * 9 + 2 * 9)
  assert.equal(result.restCount, 2)
  assert.equal(result.restTokens, (1000 + 0) + (2000 + 10 + 2))
  assert.equal(result.restCacheTokens, 0 + 10 + 2)
  const sumCache = result.byModel.reduce((sum, row) => sum + row.cacheTokens, 0) + result.restCacheTokens
  assert.equal(result.totalCache, sumCache)
})

test('summarizeToday: ignores prototype-polluting keys and bad shapes', () => {
  const doc = JSON.parse('{"days":{"2026-12-24":{"__proto__":{"x":1},"p":{"m":{"inputTokens":5,"outputTokens":0,"cacheReadTokens":0,"cacheWriteTokens":0,"calls":1}}}}}')
  const result = summarizeToday(doc, '2026-12-24')
  assert.equal(result.total, 5)
  assert.equal(result.byModel.length, 1)
})

test('foldUsage accumulates provider/model buckets by local day', () => {
  const doc = createLedgerDocument()
  const at = new Date(2026, 11, 24, 12).getTime()
  foldUsage(doc, at, 'p', 'm', {
    inputTokens: 100, outputTokens: 20, cacheReadTokens: 5, cacheWriteTokens: 1,
    reasoningTokens: 9, calls: 1, cost: 0,
  })
  foldUsage(doc, at, 'p', 'm', {
    inputTokens: 2, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0,
    reasoningTokens: 3, calls: 1, cost: 1.5,
  })
  const bucket = doc.days[localDateKey(at)].p.m
  assert.deepEqual(bucket, {
    inputTokens: 102, outputTokens: 21, cacheReadTokens: 5, cacheWriteTokens: 1,
    reasoningTokens: 12, calls: 2, cost: 1.5,
  })
})

test('foldUsage skips unsafe keys and empty usage', () => {
  const doc = createLedgerDocument()
  const at = new Date(2026, 11, 24, 12).getTime()
  foldUsage(doc, at, '__proto__', 'm', { inputTokens: 1, calls: 1 })
  foldUsage(doc, at, 'p', 'constructor', { inputTokens: 1, calls: 1 })
  foldUsage(doc, at, 'p', 'm', { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 0 })
  assert.deepEqual(doc.days, {})
})

test('deserializeLedger validates date keys and revives numeric totals', () => {
  const doc = deserializeLedger({
    days: {
      'not-a-date': { p: { m: { inputTokens: 9 } } },
      '2026-12-24': {
        p: { m: { inputTokens: 5, outputTokens: 'x', calls: 2 } },
        empty: { m: { inputTokens: 0, calls: 0 } },
      },
    },
  })
  assert.deepEqual(Object.keys(doc.days), ['2026-12-24'])
  assert.deepEqual(doc.days['2026-12-24'].p.m, {
    inputTokens: 5, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0,
    reasoningTokens: 0, calls: 2, cost: 0,
  })
  assert.equal(doc.days['2026-12-24'].empty, undefined)
})

test('pruneLedger removes days older than retainDays', () => {
  const doc = {
    version: 1,
    days: {
      '2026-12-20': { p: { m: { inputTokens: 1 } } },
      '2026-12-21': { p: { m: { inputTokens: 2 } } },
      '2026-12-24': { p: { m: { inputTokens: 3 } } },
    },
  }
  const pruned = pruneLedger(doc, '2026-12-24', 3)
  assert.equal(pruned, 1)
  assert.deepEqual(Object.keys(doc.days), ['2026-12-21', '2026-12-24'])
})
