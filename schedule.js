/**
 * Delayed restart of the DSH web service.
 *
 * The wait does not run inside this process. A transient systemd --user unit
 * sleeps, then hands the configured command to a second transient unit and
 * exits. Stopping the first unit cancels the wait. The second unit is left
 * alone, so tearing this plugin down while the restart is already underway
 * cannot kill the restart itself.
 *
 * The browser may only ask to schedule or cancel. It cannot choose the command.
 */

import { spawn } from 'node:child_process'

export const API_PATH = '/api/dsh-web-restart'
export const WAITER_UNIT = 'dsh-web-restart'
export const EXEC_UNIT = 'dsh-web-restart-exec'

const SYSTEMD_RUN = '/usr/bin/systemd-run'
const SYSTEMCTL = '/usr/bin/systemctl'
const BASH = '/usr/bin/bash'
const SLEEP = '/usr/bin/sleep'

const DEFAULT_COMMAND = Object.freeze([
  SYSTEMCTL,
  '--user',
  'restart',
  'dsh-web.service',
])

/** @param {string} message @param {string[]=} path */
function issue(message, path) {
  return path === undefined ? { message } : { message, path }
}

/**
 * Standard Schema for the plugin row.
 * `delaySeconds` is 1–300 (default 5). `command` is the argv run after the wait.
 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'dsh-web-restart',
    validate(input) {
      const raw = input === undefined || input === null ? {} : input
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        return { issues: [issue('expected an object')] }
      }
      const issues = []
      let delaySeconds = 5
      if (Object.hasOwn(raw, 'delaySeconds')) {
        const value = raw.delaySeconds
        if (!Number.isInteger(value) || value < 1 || value > 300) {
          issues.push(issue('expected an integer from 1 to 300', ['delaySeconds']))
        } else {
          delaySeconds = value
        }
      }
      let command = DEFAULT_COMMAND
      if (Object.hasOwn(raw, 'command')) {
        const value = raw.command
        const ok = Array.isArray(value)
          && value.length >= 1
          && value.length <= 16
          && value.every(part => typeof part === 'string' && part.length >= 1 && part.length <= 200 && !part.includes('\0'))
        if (!ok) issues.push(issue('expected 1 to 16 non-empty strings', ['command']))
        else command = Object.freeze(value.slice())
      }
      if (issues.length > 0) return { issues }
      return { value: { delaySeconds, command } }
    },
  },
}

/** @param {unknown} body */
export function readAction(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
  if (body.action === 'schedule' || body.action === 'cancel') return body.action
  return null
}

/**
 * Argv for the waiter unit. The configured command is appended after `--`
 * and is never interpolated into the shell script.
 *
 * @param {{ delaySeconds: number, command: readonly string[] }} options
 * @returns {[string, string[]]}
 */
export function waiterArgs({ delaySeconds, command }) {
  const script = [
    `${SLEEP} "$1"`,
    'shift',
    `exec ${SYSTEMD_RUN} --user --collect --unit=${EXEC_UNIT} --no-block -- "$@"`,
  ].join('; ')
  return [SYSTEMD_RUN, [
    '--user',
    '--collect',
    '--unit', WAITER_UNIT,
    '--description', 'Restart DSH Web after a delay',
    '--',
    BASH,
    '-c',
    script,
    'bash',
    String(delaySeconds),
    ...command,
  ]]
}

/** @returns {[string, string[]]} */
export function stopWaiterArgs() {
  return [SYSTEMCTL, ['--user', 'stop', `${WAITER_UNIT}.service`]]
}

/** @returns {[string, string[]]} */
export function resetWaiterArgs() {
  return [SYSTEMCTL, ['--user', 'reset-failed', `${WAITER_UNIT}.service`]]
}

/** systemctl stop reports this when the waiter was never started or already exited. */
export function isMissingUnit(error) {
  const text = String(error && error.message ? error.message : error)
  return /not loaded|not found|does not exist|could not be found/i.test(text)
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ spawn?: typeof spawn }} [options]
 */
export function runProcess(command, args, options = {}) {
  const spawnImpl = options.spawn ?? spawn
  return new Promise((resolve, reject) => {
    const child = spawnImpl(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk)
      if (stderr.length > 4000) stderr = stderr.slice(-4000)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error((stderr.trim() || `${command} exited ${code}`).slice(0, 500)))
    })
  })
}

/**
 * @param {{ run: (command: string, args: string[]) => Promise<void>, config: { delaySeconds: number, command: readonly string[] }, now?: () => number, logger?: { info?: (message: string) => void, warn?: (message: string) => void } }} options
 */
export function createScheduler({ run, config, now = () => Date.now(), logger }) {
  /** @type {{ restartAt: number } | null} */
  let pending = null

  async function stopWaiter() {
    try {
      await run(...stopWaiterArgs())
    } catch (error) {
      if (!isMissingUnit(error)) throw error
    }
    try {
      await run(...resetWaiterArgs())
    } catch {
      // A missing unit has nothing to reset. The next start still proceeds.
    }
  }

  function status() {
    if (pending !== null && pending.restartAt > now()) {
      return {
        ok: true,
        phase: 'scheduled',
        delaySeconds: config.delaySeconds,
        restartAt: pending.restartAt,
      }
    }
    pending = null
    return { ok: true, phase: 'idle', delaySeconds: config.delaySeconds }
  }

  return {
    status,
    async schedule() {
      const current = status()
      if (current.phase === 'scheduled') return current
      await stopWaiter()
      const restartAt = now() + config.delaySeconds * 1000
      try {
        await run(...waiterArgs({ delaySeconds: config.delaySeconds, command: config.command }))
      } catch (error) {
        pending = null
        throw error
      }
      pending = { restartAt }
      logger?.info?.(`dsh-web-restart scheduled in ${config.delaySeconds}s`)
      return { ok: true, phase: 'scheduled', delaySeconds: config.delaySeconds, restartAt }
    },
    async cancel() {
      await stopWaiter()
      pending = null
      logger?.info?.('dsh-web-restart cancelled')
      return { ok: true, phase: 'idle', delaySeconds: config.delaySeconds }
    },
  }
}

/** @param {unknown} body @param {number} status */
export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/**
 * Authenticated fetch handler. `command` in the body is ignored.
 * @param {ReturnType<typeof createScheduler>} scheduler
 * @param {{ method?: string, json?: () => Promise<unknown> }} request
 */
export async function handleRequest(scheduler, request) {
  const method = request.method ?? 'GET'
  if (method === 'GET') return jsonResponse(scheduler.status())
  if (method !== 'POST') return jsonResponse({ ok: false, error: 'method' }, 405)
  let body = null
  try {
    body = typeof request.json === 'function' ? await request.json() : null
  } catch {
    body = null
  }
  const action = readAction(body)
  if (action === null) return jsonResponse({ ok: false, error: 'action' }, 400)
  try {
    const result = action === 'schedule' ? await scheduler.schedule() : await scheduler.cancel()
    return jsonResponse(result)
  } catch (error) {
    const message = String(error && error.message ? error.message : error).slice(0, 300)
    return jsonResponse({ ok: false, phase: 'error', error: message || 'failed' })
  }
}
