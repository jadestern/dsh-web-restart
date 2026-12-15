/**
 * Host half of the web-restart bundle.
 *
 * The browser button calls this authenticated route. The route only schedules
 * or cancels the configured command; it never accepts a command from the page.
 */

import { existsSync } from 'node:fs'
import {
  API_PATH,
  Config,
  createScheduler,
  handleRequest,
  runProcess,
} from './schedule.js'

export { Config }
export const name = 'web-restart'
export const inject = ['connection']

const REQUIRED_BINARIES = ['/usr/bin/systemd-run', '/usr/bin/systemctl', '/usr/bin/bash', '/usr/bin/sleep']

export function apply(ctx, config) {
  const missing = REQUIRED_BINARIES.filter(path => !existsSync(path))
  if (missing.length > 0) {
    throw new Error(`dsh-web-restart needs systemd user tools, missing: ${missing.join(', ')}`)
  }

  const scheduler = createScheduler({
    run: (command, args) => runProcess(command, args),
    config,
    logger: ctx.logger,
  })

  ctx.effect(() => {
    const unregister = ctx.connection.fetch.register({
      path: API_PATH,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: (request) => handleRequest(scheduler, request),
    })
    return () => {
      // Plugin unload cancels a wait that has not fired. A restart that has
      // already been handed to the second transient unit keeps going.
      scheduler.cancel().catch((error) => {
        ctx.logger?.warn?.(`dsh-web-restart cleanup: ${error?.message ?? error}`)
      })
      return unregister()
    }
  }, 'dsh-web-restart: route')
}
