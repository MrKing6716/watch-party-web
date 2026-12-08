import { useState } from 'react';
import { account } from './AccountApi';
import { accountErrorText, t, useLang } from '../i18n';
import SiteHeader from '../SiteHeader.web';

export default function NicknameSetup({ onNavigate }) {
  useLang();
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      if (!nickname.trim()) throw Object.assign(new Error('NICKNAME_REQUIRED'), { code: 'NICKNAME_REQUIRED' });
      await account.setNickname(nickname);
    } catch (problem) { setError(problem); setBusy(false); }
  }

  return <main className="lobby site-page">
    <SiteHeader page="account" onNavigate={onNavigate} />
    <section className="page-card" aria-busy={busy}>
      <h1>{t('nick.title')}</h1>
      <p className="muted">{t('nick.text')}</p>
      {error && <p className="entry-error" role="alert">{accountErrorText(error)}</p>}
      <form onSubmit={event => void save(event)}>
        <label className="field">
          <span>{t('acc.nickname')}</span>
          <input type="text" value={nickname} onChange={event => setNickname(event.target.value)} disabled={busy} autoComplete="nickname" maxLength={24} placeholder={t('acc.nicknamePlaceholder')} autoFocus />
        </label>
        <button className="primary-button" type="submit" disabled={busy}>{t('nick.continue')}</button>
        <div className="link-row"><button className="link-button" type="button" disabled={busy} onClick={() => void account.logout()}>{t('acc.logout')}</button></div>
      </form>
    </section>
  </main>;
}
