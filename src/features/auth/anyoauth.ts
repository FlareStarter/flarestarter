import type { OAuth2UserInfo } from 'better-auth/oauth2'
import type { GenericOAuthConfig } from 'better-auth/plugins'

export const ANYOAUTH_PROVIDER_ID = 'anyoauth'

export type AnyOAuthProvider = 'google' | 'github' | 'email'
export type SocialProvider = 'google' | 'github' | typeof ANYOAUTH_PROVIDER_ID

export interface AnyOAuthEnv {
  ANYOAUTH_CLIENT_ID?: string
  ANYOAUTH_CLIENT_SECRET?: string
  ANYOAUTH_PROVIDER?: string
}

/** Unknown or blank upstream values fall back to Google, the default provider. */
export function normalizeAnyOAuthProvider(provider?: string): AnyOAuthProvider {
  if (typeof provider !== 'string') return 'google'
  const value = provider.trim().toLowerCase()
  return value === 'github' || value === 'email' ? value : 'google'
}

export function isAnyOAuthConfigured(env: AnyOAuthEnv): boolean {
  return Boolean(env.ANYOAUTH_CLIENT_ID && env.ANYOAUTH_CLIENT_SECRET)
}

export function enabledSocialProviders(
  env: AnyOAuthEnv & {
    GOOGLE_CLIENT_ID?: string
    GOOGLE_CLIENT_SECRET?: string
    GITHUB_CLIENT_ID?: string
    GITHUB_CLIENT_SECRET?: string
  },
): SocialProvider[] {
  const providers: SocialProvider[] = []
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) providers.push('google')
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) providers.push('github')
  if (isAnyOAuthConfigured(env)) providers.push(ANYOAUTH_PROVIDER_ID)
  return providers
}

export function getAnyOAuthSubject(profile: Record<string, unknown>): string {
  const candidate = typeof profile.subject === 'string' ? profile.subject : profile.id
  const subject = typeof candidate === 'string' ? candidate.trim() : ''
  if (!subject) throw new Error('AnyOAuth profile is missing subject')
  return subject
}

export interface AnyOAuthProfile {
  id: string
  email: string
  emailVerified: boolean
  image?: string
  name: string
}

export function mapAnyOAuthProfile(profile: Record<string, unknown>): AnyOAuthProfile {
  const subject = getAnyOAuthSubject(profile)
  const email = typeof profile.email === 'string' ? profile.email.trim() : ''
  if (!email) throw new Error('AnyOAuth profile is missing email')

  const name =
    typeof profile.name === 'string' && profile.name.trim()
      ? profile.name
      : typeof profile.username === 'string' && profile.username.trim()
        ? profile.username
        : email
  const avatarUrl = profile.avatarUrl ?? profile.image
  const image = typeof avatarUrl === 'string' && avatarUrl ? avatarUrl : undefined

  return {
    id: subject,
    email,
    emailVerified: profile.emailVerified === true,
    image,
    name,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function getAnyOAuthUserInfo(
  tokens: { accessToken?: string | null },
  fetchImpl: typeof fetch = fetch,
): Promise<OAuth2UserInfo | null> {
  if (!tokens.accessToken) throw new Error('AnyOAuth token response is missing an access token')
  const response = await fetchImpl('https://api.anyoauth.com/v1/profile', {
    headers: { Authorization: `Bearer ${tokens.accessToken}` },
  })
  if (!response.ok) throw new Error(`AnyOAuth profile request failed (${response.status})`)
  const profile: unknown = await response.json()
  if (!isRecord(profile)) return null
  return mapAnyOAuthProfile(profile)
}

export function buildAnyOAuthConfig(env: AnyOAuthEnv): GenericOAuthConfig | null {
  if (!env.ANYOAUTH_CLIENT_ID || !env.ANYOAUTH_CLIENT_SECRET) return null

  return {
    providerId: ANYOAUTH_PROVIDER_ID,
    clientId: env.ANYOAUTH_CLIENT_ID,
    clientSecret: env.ANYOAUTH_CLIENT_SECRET,
    authorizationUrl: 'https://api.anyoauth.com/authorize',
    authorizationUrlParams: { provider: normalizeAnyOAuthProvider(env.ANYOAUTH_PROVIDER) },
    tokenUrl: 'https://api.anyoauth.com/v1/token',
    userInfoUrl: 'https://api.anyoauth.com/v1/profile',
    scopes: ['profile'],
    pkce: true,
    getUserInfo: (tokens) => getAnyOAuthUserInfo(tokens),
    mapProfileToUser: (profile) => mapAnyOAuthProfile(profile),
  }
}
