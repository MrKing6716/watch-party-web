import { useState } from 'react';
import { account } from './AccountApi';
import { googleIdTokenByPopup } from './googleSignIn.web';
import { accountErrorText, t, useLang } from '../i18n';
import SiteHeader from '../SiteHeader.web';

export default function AuthScreen({ onNavigate }) {
  useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function google() {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const idToken = await googleIdTokenByPopup();
      if (idToken) await account.signInWithGoogle(idToken);
    } catch (problem) { setError(problem); }
    finally { setBusy(false); }
  }

  return <main className="lobby site-page">
    <SiteHeader page="account" onNavigate={onNavigate} />
    <section className="page-card auth-card" aria-busy={busy}>
      <h1>{t('auth.title')}</h1>
      <p className="muted">{t('auth.text')}</p>
      {error && <p className="entry-error" role="alert">{accountErrorText(error)}</p>}
      <button className="google-button" type="button" disabled={busy} onClick={() => void google()}>
        <span className="google-mark" aria-hidden="true">G</span>{t('auth.google')}
      </button>
      <p className="auth-or">{t('auth.or')}</p>
      <button className="secondary-button" type="button" disabled={busy} onClick={() => onNavigate('account')}>{t('auth.email')}</button>
    </section>
  </main>;
}
