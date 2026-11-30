import { useEffect, useState } from 'react';
import { t, useLang } from './i18n';
import LanguageSwitcher from './LanguageSwitcher.web';
import { account, onAccountChange } from './account/AccountApi';

export const PATHS = { cinema: '/', history: '/history', account: '/account' };

export default function SiteHeader({ page, onNavigate }) {
  useLang();
  const [email, setEmail] = useState(null);
  useEffect(() => {
    const load = () => { account.current().then(found => setEmail(found?.email || null)).catch(() => setEmail(null)); };
    load();
    return onAccountChange(load);
  }, []);
  const follow = (target) => (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(target);
  };
  const link = (target, label) => <a href={PATHS[target]} onClick={follow(target)} className={page === target ? 'active' : undefined} aria-current={page === target ? 'page' : undefined}>{label}</a>;
  return <header className="brand">
    <a className="brand-home" href="/" onClick={follow('cinema')}><span className="brand-mark" aria-hidden="true">▶</span>{t('brand')}</a>
    <span className="web-badge">{t('lobby.badge')}</span>
    <nav className="site-nav" aria-label={t('nav.label')}>
      {link('cinema', t('nav.cinema'))}
      {link('history', t('nav.history'))}
      {link('account', email ? t('nav.account') : t('nav.signIn'))}
    </nav>
    <LanguageSwitcher />
  </header>;
}
