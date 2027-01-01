import { Github, KeyRound } from 'lucide-react'
import { useTranslation } from '@/features/i18n/provider'
import { signIn } from '@/features/auth/auth.client'
import { ANYOAUTH_PROVIDER_ID, type SocialProvider } from '@/features/auth/anyoauth'

const LABELS: Record<SocialProvider, string> = { google: 'Google', github: 'GitHub', anyoauth: 'AnyOAuth' }

function GoogleIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88z" />
      <path fill="#EA4335" d="M12 4.75c1.62 0 3.06.56 4.21 1.64l3.15-3.15A11 11 0 0 0 2.18 7.06L5.84 9.9c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  )
}

function signInWithProvider(provider: SocialProvider) {
  if (provider === ANYOAUTH_PROVIDER_ID) {
    return signIn.oauth2({ providerId: ANYOAUTH_PROVIDER_ID, callbackURL: '/app' })
  }
  return signIn.social({ provider, callbackURL: '/app' })
}

export function SocialButtons({ providers }: { providers: SocialProvider[] }) {
  const { t } = useTranslation()
  if (providers.length === 0) return null
  return (
    <>
      <div className="divider my-5">{t('auth.orContinue')}</div>
      <div className="grid gap-2.5">
        {providers.map((p) => (
          <button
            key={p}
            type="button"
            className="social-btn"
            onClick={() => signInWithProvider(p)}
          >
            {p === 'google' ? <GoogleIcon /> : p === 'github' ? <Github size={17} /> : <KeyRound size={17} />}
            {t('auth.continueWith', { provider: LABELS[p] })}
          </button>
        ))}
      </div>
    </>
  )
}
