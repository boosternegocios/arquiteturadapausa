import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAdminAccessChecker } from '../src/lib/adminAccess.js'

const deferred = () => {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}
const account = { id: 'admin-account', email: 'admin@example.com' }

test('slow admin lookup remains pending, never denied, until the response arrives', async () => {
  const pending = deferred()
  const states = []
  const checker = createAdminAccessChecker(() => pending.promise, state => states.push(state))
  const result = checker.check(account)
  assert.deepEqual(states.map(s => s.status), ['checking'])
  pending.resolve({ data: { email: account.email }, error: null })
  await result
  assert.deepEqual(states.map(s => s.status), ['checking', 'allowed'])
})

test('network errors allow retry and are distinct from a completed denial', async () => {
  const states = []
  let failed = true
  const checker = createAdminAccessChecker(async () => failed
    ? { error: new Error('offline') } : { data: null, error: null }, state => states.push(state))
  await checker.check(account)
  assert.equal(states.at(-1).status, 'error')
  failed = false
  await checker.check(account)
  assert.equal(states.at(-1).status, 'denied')
})

test('late permissions from another account, sign-out, or an unmounted provider cannot change current access', async () => {
  const old = deferred()
  const states = []
  const checker = createAdminAccessChecker(email => email === account.email
    ? old.promise : Promise.resolve({ data: null }), state => states.push(state))
  const first = checker.check(account)
  await checker.check({ id: 'regular-account', email: 'regular@example.com' })
  old.resolve({ data: { email: account.email } })
  await first
  assert.deepEqual(states.at(-1), { userId: 'regular-account', status: 'denied' })
  await checker.check(null)
  assert.deepEqual(states.at(-1), { userId: null, status: 'denied' })
  const pending = deferred()
  const disposed = createAdminAccessChecker(() => pending.promise, state => states.push(state))
  const last = disposed.check(account)
  disposed.dispose()
  const count = states.length
  pending.resolve({ data: { email: account.email } })
  await last
  assert.equal(states.length, count)
})
