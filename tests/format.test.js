import { test } from 'node:test'
import assert from 'node:assert/strict'

// Shim the DSH client module loader, then load client.js as data.
const loaded = {}
globalThis.window = { __ModuleLoader__: { load: (m) => { loaded.module = m } } }
await import('../client.js')
assert.ok(loaded.module, 'client.js must call window.__ModuleLoader__.load')

// Stub require: formatTokensCn touches no React APIs at factory time.
const stubRequire = () => ({
  createElement: () => null,
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useEffect: () => {},
  useCallback: (f) => f,
  useRef: (v) => ({ current: v }),
})
const exported = loaded.module.factory(stubRequire)
const format = exported.formatTokensCn
assert.equal(typeof format, 'function', 'client.js must export formatTokensCn')
const formatPair = exported.formatTokensPair
assert.equal(typeof formatPair, 'function', 'client.js must export formatTokensPair')

test('formatTokensCn: zero and small integers', () => {
  assert.equal(format(0), '0')
  assert.equal(format(-5), '0')
  assert.equal(format(560), '560')
  assert.equal(format(999), '999')
  assert.equal(format(2345), '2345')
  assert.equal(format(9999), '9999')
})

test('formatTokensCn: wan tier keeps two decimals', () => {
  assert.equal(format(10000), '1万')
  assert.equal(format(82345), '8.23万')
  assert.equal(format(8234567), '823.46万')
  assert.equal(format(12000), '1.2万')   // 尾零省略
})

test('formatTokensCn: yi tier keeps two decimals', () => {
  assert.equal(format(100000000), '1亿')
  assert.equal(format(115234567), '1.15亿')
  assert.equal(format(1234567890), '12.35亿')
})

test('formatTokensCn: promotion at tier edges', () => {
  assert.equal(format(99999999), '1亿')   // 万档舍入到 10000 → 进位亿
})

test('formatTokensPair: joins total and cache with a slash', () => {
  assert.equal(formatPair(115234567, 29442600), '1.15亿/2944.26万')
  assert.equal(formatPair(82345700, 21003000), '8234.57万/2100.3万')
  assert.equal(formatPair(560, 20), '560/20')
})

test('formatTokensPair: hides zero or invalid cache', () => {
  assert.equal(formatPair(8234600, 0), '823.46万')
  assert.equal(formatPair(8234600, undefined), '823.46万')
  assert.equal(formatPair(8234600, -1), '823.46万')
})
