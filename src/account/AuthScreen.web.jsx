import { t, useLang } from '../i18n';
import SiteHeader from '../SiteHeader.web';

export default function AuthScreen({ onNavigate }) {
  useLang();
  return <main className="lobby site-page">
    <SiteHeader page="account" onNavigate={onNavigate} />
    <section className="page-card auth-card">
      <h1>{t('auth.title')}</h1>
      <p className="muted">{t('auth.text')}</p>
      <button className="primary-button" type="button" onClick={() => onNavigate('account')}>{t('auth.email')}</button>
    </section>
  </main>;
}
