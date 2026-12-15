/**
 * Restart control on the sidebar footer More row.
 *
 * The sidebar footer More/account launcher is a full-width button and has no
 * slot beside it. This mounts a hidden sentinel, shrinks that launcher to its
 * label width when the sidebar is expanded, and portals the restart button to
 * the row's right end. The first click asks the host to restart after the
 * configured delay. The button counts down and a second click cancels. The
 * host, not this page, owns the command.
 */
window.__ModuleLoader__.load({
  id: 'dsh-web-restart',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const NS = 'webRestart'
    const API = '/api/dsh-web-restart'

    const en = {
      idle: 'Restart DSH in {seconds} seconds',
      armed: 'Restarting in {seconds} seconds. Click to cancel.',
      failed: 'Could not schedule the restart',
      busy: 'Scheduling the restart',
    }
    const ko = {
      idle: '{seconds}초 후 DSH를 재시작합니다',
      armed: '{seconds}초 후 재시작합니다. 다시 누르면 취소됩니다.',
      failed: '재시작을 예약하지 못했습니다',
      busy: '재시작을 예약하는 중',
    }
    const zh = {
      idle: '{seconds} 秒后重启 DSH',
      armed: '{seconds} 秒后重启。再点一次取消。',
      failed: '无法安排重启',
      busy: '正在安排重启',
    }

    const css = `
.dwr-sentinel{display:none}
.dwr-host{display:inline-flex;align-items:center;justify-content:center;pointer-events:auto}
.dwr-button{position:relative;flex:none;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:28px;height:28px;margin:0;padding:0;border:none;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1;cursor:pointer}
.dwr-button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.dwr-button:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#5b7cfa));outline-offset:2px}
.dwr-button[data-armed="true"]{color:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary,#e8a317));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#e8a317) 16%,transparent)}
.dwr-button[data-failed="true"]{color:var(--dsw-alias-state-error-label,var(--dsw-alias-state-error-primary,#e5484d))}
.dwr-button:disabled{cursor:default;opacity:.55}
.dwr-button svg{display:block;width:15px;height:15px}
.dwr-live{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
/* The sidebar footer More/account launcher spans the full width. Shrink it when expanded so the restart button sits at the row's right end. */
[class*="settingsArea"] [class*="anchor"]:has(> button[data-collapsed="false"][aria-haspopup="menu"]){width:max-content;max-width:calc(100% - 36px)}
[class*="settingsArea"] button[data-collapsed="false"][aria-haspopup="menu"]{width:auto;max-width:100%}
`

    function fill(template, params) {
      return template.replace(/\{(\w+)\}/g, (match, name) => (
        params && Object.hasOwn(params, name) ? String(params[name]) : match
      ))
    }

    function translate(t) {
      return (key, params) => {
        let value
        try { value = t(key) } catch { /* locale miss falls through */ }
        if (typeof value !== 'string' || value === key) value = en[key] ?? key
        return fill(value, params)
      }
    }

    function Icon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        'aria-hidden': true,
        fill: 'none',
      }, h('path', {
        d: 'M12.2 5.4A4.6 4.6 0 1 0 12.6 9.6',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
      }), h('path', {
        d: 'M12.1 2.8v3h-3',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    function sidebarFooterMore(sentinel) {
      let node = sentinel?.parentElement
      for (let depth = 0; node && depth < 16; depth += 1) {
        const trigger = node.querySelector('[class*="settingsArea"] button[aria-haspopup="menu"]')
        if (trigger) return trigger
        node = node.parentElement
      }
      return document.querySelector('[class*="settingsArea"] button[aria-haspopup="menu"]')
    }

    function RestartButton({ t }) {
      const text = React.useMemo(() => translate(t), [t])
      const sentinelRef = React.useRef(null)
      const [box, setBox] = React.useState(null)
      const [phase, setPhase] = React.useState('idle')
      const [restartAt, setRestartAt] = React.useState(0)
      const [delaySeconds, setDelaySeconds] = React.useState(5)
      const [now, setNow] = React.useState(() => Date.now())
      const [error, setError] = React.useState('')
      const [live, setLive] = React.useState('')
      const phaseRef = React.useRef(phase)
      const restartAtRef = React.useRef(0)
      phaseRef.current = phase
      restartAtRef.current = restartAt

      const applyStatus = React.useCallback((data) => {
        if (!data || data.ok !== true) return
        if (Number.isInteger(data.delaySeconds)) setDelaySeconds(data.delaySeconds)
        if (data.phase === 'scheduled' && Number.isFinite(data.restartAt) && data.restartAt > Date.now()) {
          setRestartAt(data.restartAt)
          setError('')
          setPhase('armed')
          setNow(Date.now())
          return
        }
        if (phaseRef.current !== 'pending') {
          setPhase('idle')
          setError('')
        }
      }, [])

      React.useLayoutEffect(() => {
        const sentinel = sentinelRef.current
        if (!sentinel) return undefined
        let frame = 0
        const measure = () => {
          const trigger = sidebarFooterMore(sentinel)
          const area = trigger?.closest('[class*="settingsArea"]')
          if (!trigger || !area || trigger.dataset.collapsed === 'true' || trigger.closest('[class*="collapsed"]')) {
            setBox(null)
            return
          }
          const row = trigger.getBoundingClientRect()
          const rail = area.getBoundingClientRect()
          const size = 28
          const hidden = rail.width < 120 || row.width < 1 || row.height < 1
          if (hidden) {
            setBox(null)
            return
          }
          const next = {
            top: Math.round(row.top + (row.height - size) / 2),
            left: Math.round(rail.right - size - 6),
            height: size,
          }
          setBox((prev) => (
            prev && prev.top === next.top && prev.left === next.left && prev.height === next.height
              ? prev
              : next
          ))
        }
        const schedule = () => {
          cancelAnimationFrame(frame)
          frame = requestAnimationFrame(measure)
        }
        measure()
        const trigger = sidebarFooterMore(sentinel)
        const area = trigger?.closest('[class*="settingsArea"]')
        const observer = new MutationObserver(schedule)
        const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
        if (area) {
          observer.observe(area, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-collapsed', 'class'] })
          resized?.observe(area)
          if (trigger) resized?.observe(trigger)
        } else {
          observer.observe(document.body, { childList: true, subtree: true })
        }
        window.addEventListener('resize', schedule)
        document.addEventListener('scroll', schedule, true)
        return () => {
          cancelAnimationFrame(frame)
          observer.disconnect()
          resized?.disconnect()
          window.removeEventListener('resize', schedule)
          document.removeEventListener('scroll', schedule, true)
        }
      }, [])

      React.useEffect(() => {
        let alive = true
        const pull = () => {
          if (!alive || document.hidden || phaseRef.current === 'pending') return
          fetch(API, {
            cache: 'no-store',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          }).then(async (response) => {
            if (!response.ok) throw new Error('HTTP ' + response.status)
            return response.json()
          }).then((data) => {
            if (alive) applyStatus(data)
          }).catch(() => { /* the button stays usable; the next click reports the failure */ })
        }
        pull()
        const timer = setInterval(pull, 1000)
        const onVisibility = () => { if (!document.hidden) pull() }
        document.addEventListener('visibilitychange', onVisibility)
        return () => {
          alive = false
          clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisibility)
        }
      }, [applyStatus])

      React.useEffect(() => {
        if (phase !== 'armed') return undefined
        const timer = setInterval(() => setNow(Date.now()), 200)
        return () => clearInterval(timer)
      }, [phase])

      React.useEffect(() => {
        if (phase === 'armed') {
          const seconds = Math.max(0, Math.ceil((restartAtRef.current - Date.now()) / 1000))
          setLive(text('armed', { seconds }))
          return
        }
        if (phase === 'error') {
          setLive(error || text('failed'))
          return
        }
        setLive('')
      }, [phase, error, text])

      const remaining = phase === 'armed' ? Math.max(0, Math.ceil((restartAt - now) / 1000)) : delaySeconds
      const label = phase === 'pending'
        ? text('busy')
        : phase === 'error'
          ? (error || text('failed'))
          : phase === 'armed'
            ? text('armed', { seconds: remaining })
            : text('idle', { seconds: delaySeconds })

      async function onClick() {
        if (phase === 'pending') return
        const action = phase === 'armed' ? 'cancel' : 'schedule'
        setPhase('pending')
        setError('')
        try {
          const response = await fetch(API, {
            method: 'POST',
            cache: 'no-store',
            credentials: 'same-origin',
            headers: {
              accept: 'application/json',
              'content-type': 'application/json',
            },
            body: JSON.stringify({ action }),
          })
          const data = await response.json()
          if (!data || data.ok !== true) {
            setError(data && data.error ? String(data.error) : text('failed'))
            setPhase('error')
            return
          }
          applyStatus(data)
          if (data.phase !== 'scheduled') setPhase('idle')
        } catch {
          setError(text('failed'))
          setPhase('error')
        }
      }

      const button = h('button', {
        type: 'button',
        className: 'dwr-button',
        'data-dsh-web-restart': '',
        'data-armed': phase === 'armed' ? 'true' : 'false',
        'data-failed': phase === 'error' ? 'true' : 'false',
        disabled: phase === 'pending',
        title: label,
        'aria-label': label,
        onClick,
      },
      phase === 'armed'
        ? h('span', { 'aria-hidden': true }, String(remaining))
        : h(Icon),
      h('span', { className: 'dwr-live', 'aria-live': 'polite' }, live))
      const placed = box
        ? ReactDOM.createPortal(h('span', {
          className: 'dwr-host',
          style: {
            position: 'fixed',
            top: `${box.top}px`,
            left: `${box.left}px`,
            height: `${box.height}px`,
            zIndex: 5,
          },
        }, button), document.body)
        : null
      return h(React.Fragment, null,
        h('span', { ref: sentinelRef, className: 'dwr-sentinel' }),
        placed)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh, ko }), 'dsh-web-restart: dictionaries')
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.plugin = 'dsh-web-restart'
          style.textContent = css
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'dsh-web-restart: styles')
        const bound = ctx.locale.bind(NS)
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'web-restart',
          // Hidden mount. The button is positioned at the right of the sidebar More row.
          order: 90,
          locale: NS,
          inject: () => ({ t: bound }),
        }, RestartButton))
      },
    }
  },
})
