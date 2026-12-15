import assert from 'node:assert/strict'
import test from 'node:test'
import {
  Config,
  createScheduler,
  handleRequest,
  isMissingUnit,
  readAction,
  waiterArgs,
} from '../schedule.js'

const command = ['/usr/bin/systemctl', '--user', 'restart', 'dsh-web.service']

test('defaults to a 5 second dsh-web restart and ignores the page command', () => {
  const parsed = Config['~standard'].validate(undefined)
  assert.equal(parsed.issues, undefined)
  assert.equal(parsed.value.delaySeconds, 5)
  assert.deepEqual(parsed.value.command, command)
  assert.equal(readAction({ action: 'schedule', command: ['/bin/reboot'] }), 'schedule')
  assert.equal(readAction({ action: 'reboot' }), null)
  assert.equal(readAction(null), null)
})

test('rejects a delay or command that cannot be run safely', () => {
  assert.ok(Config['~standard'].validate({ delaySeconds: 0 }).issues)
  assert.ok(Config['~standard'].validate({ delaySeconds: 1.5 }).issues)
  assert.ok(Config['~standard'].validate({ delaySeconds: 301 }).issues)
  assert.ok(Config['~standard'].validate({ command: [] }).issues)
  assert.ok(Config['~standard'].validate({ command: ['ok', ''] }).issues)
  const custom = Config['~standard'].validate({ delaySeconds: 9, command: ['/bin/echo', 'hi'] })
  assert.equal(custom.value.delaySeconds, 9)
  assert.deepEqual(custom.value.command, ['/bin/echo', 'hi'])
})

test('passes the command as arguments, not as shell text', () => {
  const nasty = '/bin/echo hello; rm -rf /'
  const [bin, args] = waiterArgs({ delaySeconds: 5, command: ['/bin/echo', nasty] })
  assert.equal(bin, '/usr/bin/systemd-run')
  const script = args[args.indexOf('-c') + 1]
  assert.equal(script.includes('rm'), false)
  assert.equal(script.includes('systemctl'), false)
  assert.equal(script.includes(nasty), false)
  assert.equal(args.at(-2), '/bin/echo')
  assert.equal(args.at(-1), nasty)
  assert.equal(args.at(-3), '5')
  assert.ok(args.includes('--collect'))
  assert.ok(args.includes('dsh-web-restart'))
  assert.equal(script.includes('dsh-web-restart-exec'), true)
  assert.equal(isMissingUnit(new Error('Unit dsh-web-restart.service not loaded.')), true)
  assert.equal(isMissingUnit(new Error('permission denied')), false)
})

test('schedules once, ignores a forged command, and cancels the waiter only', async () => {
  const calls = []
  let clock = 1_000
  const run = async (bin, args) => {
    calls.push([bin, args])
    if (args[0] === '--user' && args[1] === 'stop') {
      throw new Error('Unit dsh-web-restart.service not loaded.')
    }
  }
  const scheduler = createScheduler({
    run,
    config: { delaySeconds: 5, command },
    now: () => clock,
  })
  const first = await scheduler.schedule()
  assert.equal(first.phase, 'scheduled')
  assert.equal(first.restartAt, 6_000)
  const again = await scheduler.schedule()
  assert.equal(again.restartAt, 6_000)
  assert.equal(calls.filter(call => call[0] === '/usr/bin/systemd-run').length, 1)

  const forged = await handleRequest(scheduler, {
    method: 'POST',
    json: async () => ({ action: 'schedule', command: ['/sbin/reboot'] }),
  })
  assert.equal((await forged.json()).restartAt, 6_000)
  assert.equal(calls.filter(call => call[0] === '/usr/bin/systemd-run').length, 1)

  const cancelled = await handleRequest(scheduler, {
    method: 'POST',
    json: async () => ({ action: 'cancel' }),
  })
  const body = await cancelled.json()
  assert.equal(body.phase, 'idle')
  assert.equal(scheduler.status().phase, 'idle')
  const stops = calls.filter(call => call[1][1] === 'stop' || call[1][1] === 'reset-failed')
  assert.ok(stops.length > 0)
  assert.ok(stops.every(call => call[1][2] === 'dsh-web-restart.service'))
})

test('a failed start does not leave a countdown, and a bad action is refused', async () => {
  const scheduler = createScheduler({
    run: async (bin) => {
      if (bin === '/usr/bin/systemd-run') throw new Error('boom')
    },
    config: { delaySeconds: 5, command },
  })
  const response = await handleRequest(scheduler, {
    method: 'POST',
    json: async () => ({ action: 'schedule' }),
  })
  const body = await response.json()
  assert.equal(body.ok, false)
  assert.match(body.error, /boom/)
  assert.equal(scheduler.status().phase, 'idle')

  const refused = await handleRequest(scheduler, {
    method: 'POST',
    json: async () => ({ action: 'reboot', command: ['/sbin/reboot'] }),
  })
  assert.equal(refused.status, 400)
})
