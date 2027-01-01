/**
 * AnyOAuth wiring tests on real Cloudflare D1 via workerd.
 *
 * Exercises the real createAuth() handler:
 *  - sign-in starts a PKCE S256 redirect to AnyOAuth with the upstream provider;
 *  - the callback exchanges the code, reads /v1/profile and creates the user + account;
 *  - without AnyOAuth env the provider stays disabled.
 */
import { test, expect, beforeAll, afterEach, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { createDb } from '@/db/client'
import { createAuth } from './auth.server'
import { account as accountTable, user as userTable } from './auth.schema'
import { applyAuthSchema } from './test-helpers'

const AUTH_ENV = {
  BETTER_AUTH_SECRET: 'test-secret-for-vitest-only-32-chars!!',
  BETTER_AUTH_URL: 'http://localhost:3000',
}

beforeAll(async () => {
  await applyAuthSchema(env.DB)
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS "rateLimit" ("id" TEXT PRIMARY KEY NOT NULL, "key" TEXT, "count" INTEGER, "last_request" INTEGER)',
  ).run()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function cookieHeader(response: Response): string {
  const cookies = response.headers.getSetCookie()
  return cookies.map((cookie) => cookie.split(';')[0]).join('; ')
}

async function startSignIn(auth: ReturnType<typeof createAuth>) {
  const response = await auth.handler(
    new Request('http://localhost:3000/api/auth/sign-in/oauth2', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ providerId: 'anyoauth', callbackURL: '/app' }),
    }),
  )
  return response
}

test('sign-in redirects to AnyOAuth /authorize with PKCE S256 and the chosen provider', async () => {
  const auth = createAuth(
    {
      ...AUTH_ENV,
      ANYOAUTH_CLIENT_ID: 'cli_test',
      ANYOAUTH_CLIENT_SECRET: 'sec_test',
      ANYOAUTH_PROVIDER: 'github',
    },
    createDb(env.DB),
  )
  const response = await startSignIn(auth)
  expect(response.status).toBe(200)
  const body = (await response.json()) as { url: string; redirect: boolean }
  expect(body.redirect).toBe(true)

  const url = new URL(body.url)
  expect(url.origin).toBe('https://api.anyoauth.com')
  expect(url.pathname).toBe('/authorize')
  expect(url.searchParams.get('provider')).toBe('github')
  expect(url.searchParams.get('client_id')).toBe('cli_test')
  expect(url.searchParams.get('redirect_uri')).toBe(
    'http://localhost:3000/api/auth/oauth2/callback/anyoauth',
  )
  expect(url.searchParams.get('response_type')).toBe('code')
  expect(url.searchParams.get('scope')).toBe('profile')
  expect(url.searchParams.get('code_challenge_method')).toBe('S256')
  expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/)
  expect(url.searchParams.get('state')).toBeTruthy()
})

test('AnyOAuth is disabled when its env vars are absent', async () => {
  const auth = createAuth(AUTH_ENV, createDb(env.DB))
  const response = await startSignIn(auth)
  expect(response.status).toBe(404)
})

test('callback exchanges the code, reads the profile and creates the account', async () => {
  const db = createDb(env.DB)
  const auth = createAuth(
    {
      ...AUTH_ENV,
      ANYOAUTH_CLIENT_ID: 'cli_test',
      ANYOAUTH_CLIENT_SECRET: 'sec_test',
      ANYOAUTH_PROVIDER: 'google',
    },
    db,
  )

  const signIn = await startSignIn(auth)
  const { url: authorizeUrl } = (await signIn.json()) as { url: string }
  const state = new URL(authorizeUrl).searchParams.get('state')!
  const cookies = cookieHeader(signIn)

  const calls: Array<{ url: string; init?: RequestInit }> = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    calls.push({ url, init })
    if (url === 'https://api.anyoauth.com/v1/token') {
      return new Response(
        JSON.stringify({
          access_token: 'aop_test_access',
          token_type: 'Bearer',
          expires_in: 900,
          scope: 'profile',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    if (url === 'https://api.anyoauth.com/v1/profile') {
      return new Response(
        JSON.stringify({
          subject: 'sub_broker_1',
          email: 'broker-user@example.com',
          emailVerified: true,
          name: 'Broker User',
          avatarUrl: 'https://example.com/avatar.png',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })

  const callback = await auth.handler(
    new Request(
      `http://localhost:3000/api/auth/oauth2/callback/anyoauth?code=test-code&state=${encodeURIComponent(state)}`,
      { headers: { cookie: cookies } },
    ),
  )
  expect(callback.status).toBe(302)
  expect(callback.headers.get('location')).toBe('/app')

  expect(calls.map((call) => call.url)).toEqual([
    'https://api.anyoauth.com/v1/token',
    'https://api.anyoauth.com/v1/profile',
  ])
  const tokenBody = String(calls[0].init?.body ?? '')
  expect(tokenBody).toContain('code=test-code')
  expect(tokenBody).toContain('client_id=cli_test')
  expect(tokenBody).toContain('code_verifier=')
  const profileHeaders = new Headers(calls[1].init?.headers)
  expect(profileHeaders.get('authorization')).toBe('Bearer aop_test_access')

  const users = await db
    .select()
    .from(userTable)
    .where(eq(userTable.email, 'broker-user@example.com'))
  expect(users).toHaveLength(1)
  expect(users[0].name).toBe('Broker User')
  expect(users[0].emailVerified).toBe(true)
  expect(users[0].image).toBe('https://example.com/avatar.png')

  const accounts = await db
    .select()
    .from(accountTable)
    .where(and(eq(accountTable.providerId, 'anyoauth'), eq(accountTable.userId, users[0].id)))
  expect(accounts).toHaveLength(1)
  expect(accounts[0].accountId).toBe('sub_broker_1')
})
