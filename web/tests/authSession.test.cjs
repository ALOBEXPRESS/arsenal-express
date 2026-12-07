const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { stripTypeScriptTypes } = require('node:module')
const source = fs.readFileSync(path.join(__dirname, '../lib/supabase/middleware.ts'), 'utf8')
const body = stripTypeScriptTypes(source).replace(/^import .*$/gm, '').replace('export async function', 'async function')
const makeResponse = (location, status = 200) => {
  const values = new Map()
  return { location, status, headers: new Headers(), cookies: { getAll: () => [...values.values()], set: (...args) => { const cookie = typeof args[0] === 'string' ? { name: args[0], value: args[1], ...args[2] } : args[0]; values.set(cookie.name, cookie) } } }
}
async function run(url, user, access = { allowed: true }, accessError = null) {
  let checks = 0
  const request = { url: `https://arsenalexpress.app${url}`, nextUrl: { pathname: url }, cookies: makeResponse().cookies }
  const create = (_url, _key, options) => ({ auth: { getUser: async () => {
    options.cookies.setAll([{ name: 'session.0', value: 'renewed', options: { httpOnly: true, path: '/' } }])
    return { data: { user } }
  } }, rpc: async () => { checks++; return { data: access, error: accessError } } })
  const response = { next: () => makeResponse(), redirect: url => makeResponse(String(url), 307), json: (_, options) => makeResponse(null, options.status) }
  const update = new Function('createServerClient', 'NextResponse', `${body}; return updateSession`)(create, response)
  return { response: await update(request), request, checks }
}
test('valid session skips the login form and keeps renewed cookies', async () => {
  const { response, request } = await run('/login', { id: 'user' })
  assert.equal(response.location, 'https://arsenalexpress.app/dashboard')
  assert.equal(response.cookies.getAll()[0].value, 'renewed')
  assert.equal(request.cookies.getAll()[0].value, 'renewed')
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
})
test('anonymous login stays available and cannot be cached', async () => {
  const { response } = await run('/login', null)
  assert.equal(response.status, 200)
  assert.equal(response.location, undefined)
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
})
test('dashboard still enforces authorization for authenticated users', async () => {
  const { response, checks } = await run('/dashboard', { id: 'user' }, { allowed: false })
  assert.equal(checks, 1)
  assert.equal(response.location, 'https://arsenalexpress.app/access-pending')
  assert.equal(response.cookies.getAll()[0].value, 'renewed')
})
test('authorization failure is not bypassed for APIs', async () => {
  const { response } = await run('/api/media/uploads', { id: 'user' }, null, { message: 'unavailable' })
  assert.equal(response.status, 503)
})
test('public home stays visible while responses with session cookies are private', async () => {
  const { response, checks } = await run('/', { id: 'user' })
  assert.equal(response.status, 200)
  assert.equal(checks, 0)
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
})
