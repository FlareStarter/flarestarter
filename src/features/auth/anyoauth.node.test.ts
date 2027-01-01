import { test, expect, vi } from 'vitest'
import {
  ANYOAUTH_PROVIDER_ID,
  buildAnyOAuthConfig,
  enabledSocialProviders,
  getAnyOAuthSubject,
  getAnyOAuthUserInfo,
  mapAnyOAuthProfile,
  normalizeAnyOAuthProvider,
} from './anyoauth'

test('normalizeAnyOAuthProvider accepts github and email, defaults everything else to google', () => {
  expect(normalizeAnyOAuthProvider('github')).toBe('github')
  expect(normalizeAnyOAuthProvider(' EMAIL ')).toBe('email')
  expect(normalizeAnyOAuthProvider('google')).toBe('google')
  expect(normalizeAnyOAuthProvider('gitlab')).toBe('google')
  expect(normalizeAnyOAuthProvider('')).toBe('google')
  expect(normalizeAnyOAuthProvider(undefined)).toBe('google')
})

test('buildAnyOAuthConfig returns null unless both client id and secret are set', () => {
  expect(buildAnyOAuthConfig({})).toBeNull()
  expect(buildAnyOAuthConfig({ ANYOAUTH_CLIENT_ID: 'id' })).toBeNull()
  expect(buildAnyOAuthConfig({ ANYOAUTH_CLIENT_SECRET: 'secret' })).toBeNull()
})

test('buildAnyOAuthConfig wires AnyOAuth endpoints, PKCE and the upstream provider', () => {
  const config = buildAnyOAuthConfig({
    ANYOAUTH_CLIENT_ID: 'cli_123',
    ANYOAUTH_CLIENT_SECRET: 'sec_456',
    ANYOAUTH_PROVIDER: 'github',
  })
  expect(config).toMatchObject({
    providerId: ANYOAUTH_PROVIDER_ID,
    clientId: 'cli_123',
    clientSecret: 'sec_456',
    authorizationUrl: 'https://api.anyoauth.com/authorize',
    authorizationUrlParams: { provider: 'github' },
    tokenUrl: 'https://api.anyoauth.com/v1/token',
    userInfoUrl: 'https://api.anyoauth.com/v1/profile',
    scopes: ['profile'],
    pkce: true,
  })
})

test('buildAnyOAuthConfig defaults the upstream provider to google', () => {
  const config = buildAnyOAuthConfig({ ANYOAUTH_CLIENT_ID: 'id', ANYOAUTH_CLIENT_SECRET: 'secret' })
  expect(config?.authorizationUrlParams).toEqual({ provider: 'google' })
})

test('getAnyOAuthSubject requires a non-empty subject', () => {
  expect(getAnyOAuthSubject({ subject: ' sub_1 ' })).toBe('sub_1')
  expect(() => getAnyOAuthSubject({})).toThrow('missing subject')
  expect(() => getAnyOAuthSubject({ subject: '   ' })).toThrow('missing subject')
})

test('mapAnyOAuthProfile maps the AnyOAuth profile to a Better Auth user', () => {
  expect(
    mapAnyOAuthProfile({
      subject: 'sub_1',
      email: 'ada@example.com',
      emailVerified: true,
      name: 'Ada Lovelace',
      avatarUrl: 'https://example.com/ada.png',
    }),
  ).toEqual({
    id: 'sub_1',
    email: 'ada@example.com',
    emailVerified: true,
    image: 'https://example.com/ada.png',
    name: 'Ada Lovelace',
  })
})

test('mapAnyOAuthProfile falls back to username then email and defaults emailVerified to false', () => {
  expect(mapAnyOAuthProfile({ subject: 'sub_2', email: 'bob@example.com', username: 'bob' })).toEqual({
    id: 'sub_2',
    email: 'bob@example.com',
    emailVerified: false,
    image: undefined,
    name: 'bob',
  })
  expect(mapAnyOAuthProfile({ subject: 'sub_3', email: 'carol@example.com' })).toEqual({
    id: 'sub_3',
    email: 'carol@example.com',
    emailVerified: false,
    image: undefined,
    name: 'carol@example.com',
  })
})

test('mapAnyOAuthProfile rejects an email-less profile', () => {
  expect(() => mapAnyOAuthProfile({ subject: 'sub_1' })).toThrow('missing email')
})

test('getAnyOAuthUserInfo fetches /v1/profile with the bearer token and maps the profile', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe('https://api.anyoauth.com/v1/profile')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer aop_token')
    return new Response(
      JSON.stringify({
        subject: 'sub_1',
        email: 'ada@example.com',
        emailVerified: true,
        username: 'ada',
        avatarUrl: 'https://example.com/ada.png',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  })
  const profile = await getAnyOAuthUserInfo({ accessToken: 'aop_token' }, fetchMock)
  expect(profile).toEqual({
    id: 'sub_1',
    email: 'ada@example.com',
    emailVerified: true,
    image: 'https://example.com/ada.png',
    name: 'ada',
  })
})

test('getAnyOAuthUserInfo rejects a missing token and surfaces profile failures', async () => {
  await expect(getAnyOAuthUserInfo({})).rejects.toThrow('missing an access token')
  const failing = vi.fn(async () => new Response('nope', { status: 401 }))
  await expect(getAnyOAuthUserInfo({ accessToken: 'aop_token' }, failing)).rejects.toThrow('401')
  const nonObject = vi.fn(
    async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }),
  )
  await expect(getAnyOAuthUserInfo({ accessToken: 'aop_token' }, nonObject)).resolves.toBeNull()
})

test('enabledSocialProviders lists configured providers and hides blank ones', () => {
  expect(enabledSocialProviders({})).toEqual([])
  expect(enabledSocialProviders({ GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'gs' })).toEqual(['google'])
  expect(enabledSocialProviders({ GITHUB_CLIENT_ID: 'gh' })).toEqual([])
  expect(
    enabledSocialProviders({
      GOOGLE_CLIENT_ID: 'g',
      GOOGLE_CLIENT_SECRET: 'gs',
      GITHUB_CLIENT_ID: 'gh',
      GITHUB_CLIENT_SECRET: 'ghs',
      ANYOAUTH_CLIENT_ID: 'a',
      ANYOAUTH_CLIENT_SECRET: 'as',
    }),
  ).toEqual(['google', 'github', 'anyoauth'])
})
