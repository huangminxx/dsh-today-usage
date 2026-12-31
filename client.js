window.__ModuleLoader__.load({
  id: 'dsh-today-usage',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const React = require('react')
    const h = React.createElement

    // ---------- strings (inline zh/en; feature copy is Chinese-first) ----------
    const ZH = {
      title: '今日 AI 用量', tokens: 'tokens',
      empty: '今天还没有模型调用记录',
      parse: '用量数据读取失败',
      refreshFail: '刷新失败',
      more: '其余 {n} 个模型',
      legend: '总量 / 缓存',
    }
    const EN = {
      title: 'Today AI usage', tokens: 'tokens',
      empty: 'No model calls today yet',
      parse: 'Failed to read usage data',
      refreshFail: 'Refresh failed',
      more: '{n} more models',
      legend: 'total / cache',
    }
    const DICT = (typeof navigator !== 'undefined' && String(navigator.language || '').toLowerCase().startsWith('zh')) ? ZH : EN
    function t(key, vars) {
      let s = DICT[key] ?? key
      if (vars) for (const k of Object.keys(vars)) s = s.split('{' + k + '}').join(String(vars[k]))
      return s
    }

    // ---------- format (single source: exported for tests) ----------
    function round2(n) {
      return Math.round(n * 100) / 100
    }

    function trim2(n) {
      const r = round2(n)
      return String(r % 1 === 0 ? r : r.toFixed(2).replace(/\.?0+$/, ''))
    }

    function formatTokensCn(value) {
      if (!Number.isFinite(value) || value <= 0) return '0'
      if (value < 10000) return String(Math.round(value))
      if (value < 100000000) {
        const v = round2(value / 10000)
        return v >= 10000 ? trim2(value / 100000000) + '亿' : trim2(v) + '万'
      }
      return trim2(value / 100000000) + '亿'
    }

    function formatTokensPair(total, cache) {
      const a = formatTokensCn(total)
      return Number.isFinite(cache) && cache > 0 ? a + '/' + formatTokensCn(cache) : a
    }

    // ---------- data ----------
    const API = '/api/dsh-today-usage/today.json'
    const REFRESH_MS = 60000

    function fetchToday() {
      return fetch(API, { signal: AbortSignal.timeout(15000) }).then((res) => {
        if (!res.ok) throw new Error('http ' + res.status)
        return res.json()
      })
    }

    // ---------- card ----------
    function TodayUsageCard(props) {
      const wide = !props || props.wide !== false
      const stateHook = React.useState({ status: 'loading' })
      const state = stateHook[0]
      const setState = stateHook[1]
      const openHook = React.useState(false)
      const open = openHook[0]
      const setOpen = openHook[1]
      const seqRef = React.useRef(0)

      const load = React.useCallback(() => {
        const seq = ++seqRef.current
        fetchToday().then((data) => {
          if (seq !== seqRef.current) return
          if (data && data.ok) setState({ status: 'ready', data })
          else setState({ status: (data && data.error) || 'parse' })
        }, () => {
          if (seq !== seqRef.current) return
          setState((prev) => (prev.data ? { status: 'refresh-fail', data: prev.data } : { status: 'refresh-fail' }))
        })
      }, [])

      React.useEffect(() => {
        load()
        const timer = setInterval(load, REFRESH_MS)
        return () => clearInterval(timer)
      }, [load])

      const data = state.data
      const hasData = Boolean(data)
      if (!wide) return null

      let headline
      if (hasData && data.total > 0) {
        headline = h('div', { className: 'tu_value' }, formatTokensPair(data.total, data.totalCache) + ' ' + t('tokens'))
      } else if (hasData) {
        headline = h('div', { className: 'tu_empty' }, t('empty'))
      } else if (state.status === 'loading') {
        headline = h('div', { className: 'tu_value' }, '…')
      } else if (state.status === 'ledger-parse') {
        headline = h('div', { className: 'tu_error' }, t('parse'))
      } else {
        headline = h('div', { className: 'tu_error' }, t('refreshFail'))
      }

      const rows = []
      if (open && hasData) {
        const hasRows = data.byModel.length > 0 || data.restCount > 0
        if (hasRows) rows.push(h('li', { key: '__legend', className: 'tu_legend' }, t('legend')))
        for (const row of data.byModel) {
          rows.push(h('li', { key: row.provider + '/' + row.model, className: 'tu_row' },
            h('span', { className: 'tu_model', title: row.provider }, row.model),
            h('span', { className: 'tu_tokens' }, formatTokensPair(row.tokens, row.cacheTokens))))
        }
        if (data.restCount > 0) {
          rows.push(h('li', { key: '__rest', className: 'tu_row tu_rest' },
            h('span', { className: 'tu_model' }, t('more', { n: data.restCount })),
            h('span', { className: 'tu_tokens' }, formatTokensPair(data.restTokens, data.restCacheTokens))))
        }
      }

      return h('div', { className: 'tu_card' + (open ? ' tu_open' : '') },
        h('button', {
          type: 'button', className: 'tu_main',
          onClick: () => { setOpen(!open); load() },
        },
          h('div', { className: 'tu_titleRow' },
            h('span', { className: 'tu_title' }, t('title')),
            state.status === 'refresh-fail' && hasData
              ? h('span', { className: 'tu_badge' }, t('refreshFail'))
              : null),
          headline),
        rows.length > 0 ? h('ul', { className: 'tu_rows' }, rows) : null)
    }

    const inject = ['slots']

    function apply(ctx) {
      ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: 'dsh-today-usage',
        order: 50,
      }, TodayUsageCard)), 'dsh-today-usage: footer card')
    }

    exports.inject = inject
    exports.apply = apply
    exports.formatTokensCn = formatTokensCn
    exports.formatTokensPair = formatTokensPair
    return module.exports
  },
  meta: () => ({
    stylesheets: {
      'dsh-today-usage/card.css': {
        text: () => '.tu_card{box-sizing:border-box;width:100%;margin:2px 0 4px;padding:8px;border-radius:12px;background:color-mix(in srgb,currentColor 4%,transparent);color:inherit}'
          + '.tu_card:hover{background:var(--dsw-alias-interactive-bg-hover)}'
          + '.tu_main{appearance:none;box-sizing:border-box;width:100%;padding:0;border:none;background:0 0;color:inherit;font:inherit;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:4px}'
          + '.tu_main:focus-visible{outline:2px solid color-mix(in srgb,currentColor 45%,transparent);outline-offset:2px;border-radius:8px}'
          + '.tu_titleRow{display:flex;justify-content:space-between;align-items:baseline;gap:8px}'
          + '.tu_title{opacity:.65;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
          + '.tu_value{font-variant-numeric:tabular-nums;font-size:15px;font-weight:600;white-space:nowrap}'
          + '.tu_empty,.tu_error{opacity:.7;font-size:11px;line-height:1.5}'
          + '.tu_badge{flex:none;font-size:10px;opacity:.75;border:1px solid currentColor;border-radius:999px;padding:1px 7px}'
          + '.tu_rows{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:2px}'
          + '.tu_legend{font-size:10px;opacity:.55;text-align:right;padding:0 0 2px}'
          + '.tu_row{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:11px;padding:2px 0}'
          + '.tu_model{opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}'
          + '.tu_tokens{font-variant-numeric:tabular-nums;opacity:.85;white-space:nowrap}'
          + '.tu_rest .tu_model{opacity:.55}.tu_rest .tu_tokens{opacity:.6}'
          // The footer slot is a horizontal action row; once our block card is
          // mounted, stack the row so the card gets its own line (and is not
          // shrunk to nothing beside full-width siblings such as dsh-fnos).
          + 'div:has(> [data-slot="sidebar.footer.action"] [data-slot-item] .tu_card){flex-direction:column;align-items:stretch}',
      },
    },
  }),
})
