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

test('formatTokensCn: zero and small integers', () => {
  assert.equal(format(0), '0')
  assert.equal(format(-5), '0')
  assert.equal(format(560), '约 560')
  assert.equal(format(999), '约 999')
  assert.equal(format(2345), '约 2345')
  assert.equal(format(9999), '约 9999')
})

test('formatTokensCn: wan tier keeps two decimals', () => {
  assert.equal(format(10000), '约 1 万')
  assert.equal(format(82345), '约 8.23 万')
  assert.equal(format(8234567), '约 823.46 万')
  assert.equal(format(12000), '约 1.2 万')   // 尾零省略
})

test('formatTokensCn: yi tier keeps two decimals', () => {
  assert.equal(format(100000000), '约 1 亿')
  assert.equal(format(115234567), '约 1.15 亿')
  assert.equal(format(1234567890), '约 12.35 亿')
})

test('formatTokensCn: promotion at tier edges', () => {
  assert.equal(format(99999999), '约 1 亿')   // 万档舍入到 10000 → 进位亿
})
