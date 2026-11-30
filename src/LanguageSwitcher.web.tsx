import { LANGS, setLang, t, useLang } from './i18n';

/** Three-way language switch: Кыргызча / Русский / English. */
export default function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const lang = useLang();
  return <div className={'lang-switch' + (compact ? ' lang-switch-compact' : '')} role="group" aria-label={t('lang.choose')}>
    {LANGS.map(item => <button key={item.code} type="button" lang={item.code} aria-pressed={lang === item.code} title={item.label}
      className={lang === item.code ? 'active' : undefined} onClick={() => setLang(item.code)}>
      <span className="lang-full">{item.label}</span><span className="lang-short">{item.short}</span>
    </button>)}
  </div>;
}
