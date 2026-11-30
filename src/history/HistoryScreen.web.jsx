import { useEffect, useState } from 'react';
import { account, localHistory } from '../account/AccountApi';
import { accountErrorText, formatClock, formatDay, t, useLang } from '../i18n';
import SiteHeader from '../SiteHeader.web';

const isWebLink = (url) => /^https?:\/\//i.test(url);

export default function HistoryScreen({ onNavigate }) {
  useLang();
  const [entries, setEntries] = useState([]);
  const [user, setUser] = useState(null);
  const [scope, setScope] = useState('loading');
  const [deviceCount, setDeviceCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  async function refresh() {
    setBusy(true); setError(null); setConfirmClear(false);
    try {
      const found = await account.current();
      setUser(found); setScope(found ? 'account' : 'device');
      const device = await localHistory.list();
      setDeviceCount(found ? device.length : 0);
      setEntries(found ? await account.history.list() : device);
      setLoaded(true);
    } catch (problem) {
      setError(problem);
      if (!await account.current().catch(() => null)) { setUser(null); setScope('device'); }
    } finally { setBusy(false); }
  }
  useEffect(() => { void refresh(); }, []);

  async function clear() {
    setBusy(true); setError(null); setInfo('');
    try {
      if (scope === 'account') await account.history.clear();
      else await localHistory.clear();
      setEntries([]); setConfirmClear(false);
    } catch (problem) { setError(problem); }
    finally { setBusy(false); }
  }

  async function moveDeviceHistory() {
    setBusy(true); setError(null); setInfo('');
    try {
      const device = await localHistory.list();
      for (const item of device) await account.history.add(item);
      await localHistory.clear();
      setDeviceCount(0); setInfo('hist.moved');
      setEntries(await account.history.list());
    } catch (problem) { setError(problem); }
    finally { setBusy(false); }
  }

  return <main className="lobby site-page">
    <SiteHeader page="history" onNavigate={onNavigate} />
    <section className="page-card page-wide" aria-busy={busy}>
      <h1>{t('hist.title')}</h1>
      <p className="muted">{scope === 'account' && user ? t('hist.scopeAccount', { email: user.email }) : scope === 'device' ? t('hist.scopeDevice') : t('hist.loading')}</p>
      {scope === 'device' && <p><a className="text-link" href="/account" onClick={event => { event.preventDefault(); onNavigate('account'); }}>{t('hist.signInLink')}</a></p>}
      <p className="muted">{t('hist.about')}</p>
      {error && <p className="entry-error" role="alert">{accountErrorText(error)}</p>}
      {info && <p className="entry-info" role="status">{t(info)}</p>}
      {scope === 'account' && deviceCount > 0 && <div className="inner-card">
        <p>{t('hist.moveText', { count: deviceCount })}</p>
        <div className="button-row"><button className="small-button" type="button" disabled={busy} onClick={() => void moveDeviceHistory()}>{t('hist.move')}</button></div>
      </div>}
      <div className="button-row">
        <button className="small-button" type="button" disabled={busy} onClick={() => void refresh()}>{t('hist.refresh')}</button>
        {entries.length > 0 && <button className="small-button danger" type="button" disabled={busy} onClick={() => setConfirmClear(true)}>{t('hist.clear')}</button>}
      </div>
      {confirmClear && <div className="inner-card" role="alertdialog" aria-label={t('hist.clear')}>
        <p>{scope === 'account' ? t('hist.confirmAccount') : t('hist.confirmDevice')}</p>
        <div className="button-row">
          <button className="small-button danger" type="button" disabled={busy} onClick={() => void clear()}>{t('hist.delete')}</button>
          <button className="small-button" type="button" disabled={busy} onClick={() => setConfirmClear(false)}>{t('acc.cancel')}</button>
        </div>
      </div>}
      {busy && !loaded && <p className="muted" role="status">{t('hist.loading')}</p>}
      {loaded && !busy && !error && entries.length === 0 && <p className="history-empty">{t('hist.empty')}</p>}
      <ol className="history-list">
        {entries.map(item => {
          const date = new Date(item.watched_at);
          return <li key={item.id} className="history-item">
            <div className="history-main">
              <h2>{item.title || t('hist.untitled')}</h2>
              <p className="history-date">{formatDay(date)}</p>
              <p>{t('hist.startedAt', { time: formatClock(date) })}</p>
              <p className="history-url">{item.url}</p>
            </div>
            {isWebLink(item.url) && <a className="small-button" href={item.url} target="_blank" rel="noopener noreferrer">{t('hist.open')}</a>}
          </li>;
        })}
      </ol>
    </section>
  </main>;
}
