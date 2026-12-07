import { useEffect, useState } from 'react';
import { account } from './AccountApi';
import { accountErrorText, t, useLang } from '../i18n';
import SiteHeader from '../SiteHeader.web';

export default function AccountScreen({ onNavigate }) {
  useLang();
  const [mode, setMode] = useState('loading');
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [nickname, setNickname] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    account.current().then(found => {
      if (found) {
        setUser(found); setNickname(found.nickname || ''); setMode('profile');
        account.refreshProfile().then(fresh => { if (fresh) { setUser(fresh); setNickname(fresh.nickname || ''); } }).catch(() => {});
      }
      else if (account.pendingEmail()) { setEmail(account.pendingEmail()); setMode('verify'); }
      else setMode('login');
    }).catch(() => setMode('login'));
  }, []);

  function go(next, message = null) { setMode(next); setNotice(message); setPassword(''); setRepeat(''); setShowPassword(false); }
  async function run(action) {
    if (busy) return;
    setBusy(true); setNotice(null);
    try { await action(); }
    catch (problem) { setNotice({ kind: 'error', error: problem }); }
    finally { setBusy(false); }
  }
  function signedIn(found) { setUser(found); setNickname(found.nickname || ''); go('profile', { kind: 'info', key: 'acc.signedIn' }); }
  const submit = (action) => (event) => { event.preventDefault(); void run(action); };

  const field = (label, value, onChange, kind) => <label className="field">
    <span>{label}</span>
    <input type={kind === 'email' ? 'email' : showPassword ? 'text' : 'password'} value={value} onChange={event => onChange(event.target.value)} disabled={busy}
      autoComplete={kind === 'email' ? 'email' : kind === 'new-password' ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false}
      placeholder={kind === 'email' ? 'name@example.com' : ''} maxLength={kind === 'email' ? 254 : 128} />
  </label>;
  const nicknameField = (label) => <label className="field">
    <span>{label}</span>
    <input type="text" value={nickname} onChange={event => setNickname(event.target.value)} disabled={busy} autoComplete="nickname" maxLength={24} placeholder={t('acc.nicknamePlaceholder')} />
  </label>;
  const togglePassword = <label className="check"><input type="checkbox" checked={showPassword} onChange={event => setShowPassword(event.target.checked)} />{t('acc.showPassword')}</label>;
  const primary = (label, type = 'submit', onClick) => <button className="primary-button" type={type} disabled={busy} onClick={onClick}>{label}</button>;
  const plain = (label, onClick) => <button className="link-button" type="button" disabled={busy} onClick={onClick}>{label}</button>;

  return <main className="lobby site-page">
    <SiteHeader page="account" onNavigate={onNavigate} />
    <section className="page-card" aria-busy={busy}>
      <h1>{t('acc.title.' + mode)}</h1>
      {notice && <p className={notice.kind === 'error' ? 'entry-error' : 'entry-info'} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.error ? accountErrorText(notice.error) : t(notice.key)}</p>}
      {mode === 'loading' && <p className="muted" role="status">{t('acc.loading')}</p>}

      {mode === 'login' && <form onSubmit={submit(async () => {
        const result = await account.login(email, password);
        if (result.status === 'signed-in') signedIn(result.account);
        else { setEmail(result.email); go('verify', { kind: 'info', key: 'acc.unverified' }); }
      })}>
        <p className="muted">{t('acc.loginIntro')}</p>
        {field(t('acc.email'), email, setEmail, 'email')}
        {field(t('acc.password'), password, setPassword, 'password')}
        {togglePassword}
        {primary(t('acc.login'))}
        <div className="link-row">
          {plain(t('acc.toRegister'), () => go('register'))}
          {plain(t('acc.forgot'), () => void run(async () => { await account.resetPassword(email); setNotice({ kind: 'info', key: 'acc.resetSent' }); }))}
        </div>
      </form>}

      {mode === 'register' && <form onSubmit={submit(async () => {
        const result = await account.register(email, password, repeat, nickname);
        setEmail(result.email); go('verify');
      })}>
        <p className="muted">{t('acc.registerIntro')}</p>
        {field(t('acc.email'), email, setEmail, 'email')}
        {field(t('acc.password'), password, setPassword, 'new-password')}
        {field(t('acc.repeat'), repeat, setRepeat, 'new-password')}
        {nicknameField(t('acc.nicknameOptional'))}
        {togglePassword}
        {primary(t('acc.register'))}
        <div className="link-row">{plain(t('acc.toLogin'), () => go('login'))}</div>
      </form>}

      {mode === 'verify' && <>
        <div className="inner-card">
          <p>{t('acc.sentTo')}</p>
          <p className="strong">{email}</p>
          <p className="muted">{t('acc.verifyStep1')}<br />{t('acc.verifyStep2')}<br />{t('acc.verifyStep3')}</p>
        </div>
        {primary(t('acc.confirmed'), 'button', () => void run(async () => signedIn(await account.confirmVerification())))}
        <div className="link-row">
          {plain(t('acc.resend'), () => void run(async () => { await account.resendVerification(); setNotice({ kind: 'info', key: 'acc.resent' }); }))}
          {plain(t('acc.otherEmail'), () => { account.cancelVerification(); go('login'); })}
        </div>
      </>}

      {mode === 'profile' && user && <>
        <div className="inner-card">
          <p className="muted">{t('acc.signedInAs')}</p>
          <p className="strong">{user.email}</p>
          <p className="muted">{t('acc.nickname')}: {user.nickname || t('acc.noNickname')}</p>
          <p className="muted">{t('acc.profileText')}</p>
        </div>
        <form className="inner-card" onSubmit={submit(async () => {
          const saved = await account.setNickname(nickname);
          setNickname(saved); setUser({ ...user, nickname: saved });
          setNotice({ kind: 'info', key: saved ? 'acc.nicknameSaved' : 'acc.nicknameCleared' });
        })}>
          {nicknameField(t('acc.nickname'))}
          <p className="muted">{t('acc.nicknameHint')}</p>
          <button className="small-button" type="submit" disabled={busy}>{t('acc.saveNickname')}</button>
        </form>
        {primary(t('acc.openHistory'), 'button', () => onNavigate('history'))}
        <div className="link-row">
          {plain(t('acc.logout'), () => void run(async () => { await account.logout(); setUser(null); setNickname(''); go('login', { kind: 'info', key: 'acc.loggedOut' }); }))}
          {plain(t('acc.delete'), () => go('delete'))}
        </div>
      </>}

      {mode === 'delete' && user && <form onSubmit={submit(async () => {
        await account.deleteAccount(password);
        setUser(null); setNickname(''); go('login', { kind: 'info', key: 'acc.deleted' });
      })}>
        <p>{t('acc.deleteWarning', { email: user.email })}</p>
        {field(t('acc.confirmPassword'), password, setPassword, 'password')}
        {togglePassword}
        <button className="danger-button" type="submit" disabled={busy}>{t('acc.deleteForever')}</button>
        <div className="link-row">{plain(t('acc.cancel'), () => go('profile'))}</div>
      </form>}
    </section>
  </main>;
}
