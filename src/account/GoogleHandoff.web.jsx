import { useMemo, useState } from 'react';
import { googleIdTokenByPopup } from './googleSignIn.web';
import { accountErrorText, t, useLang } from '../i18n';
import LanguageSwitcher from '../LanguageSwitcher.web';

const ALLOWED_RETURN = /^watchparty:\/\/auth$|^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/google$/;

export default function GoogleHandoff() {
  useLang();
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const returnTo = params.get('return') || '';
  const state = params.get('state') || '';
  const valid = ALLOWED_RETURN.test(returnTo) && /^[A-Za-z0-9_-]{16,64}$/.test(state);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [link, setLink] = useState('');

  async function start() {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const idToken = await googleIdTokenByPopup();
      if (!idToken) { setBusy(false); return; }
      const target = returnTo + '?state=' + encodeURIComponent(state) + '&id_token=' + encodeURIComponent(idToken);
      setLink(target);
      window.location.href = target;
    } catch (problem) { setError(problem); setBusy(false); }
  }

  return <main className="lobby site-page">
    <header className="brand"><span className="brand-home"><span className="brand-mark" aria-hidden="true">▶</span>{t('brand')}</span><LanguageSwitcher /></header>
    <section className="page-card auth-card">
      <h1>{t('gh.title')}</h1>
      {!valid ? <p className="entry-error" role="alert">{t('gh.bad')}</p> : link ? <>
        <p className="entry-info" role="status">{t('gh.done')}</p>
        <a className="primary-button button-link" href={link}>{t('gh.back')}</a>
      </> : <>
        <p className="muted">{t('gh.text')}</p>
        {error && <p className="entry-error" role="alert">{accountErrorText(error)}</p>}
        <button className="google-button" type="button" disabled={busy} onClick={() => void start()}>
          <span className="google-mark" aria-hidden="true">G</span>{t('auth.google')}
        </button>
      </>}
    </section>
  </main>;
}
