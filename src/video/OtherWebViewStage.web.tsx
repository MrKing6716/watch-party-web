import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import type { CSSProperties } from 'react';
import type { VideoStageHandle, VideoStageProps } from './types';
import DesktopBrowserStage from './DesktopBrowserStage.web';
import { getDesktopBridge } from './desktopBridge';

// Kinogo's access-check response sends X-Frame-Options: SAMEORIGIN.
// A normal browser tab is needed; an iframe cannot override that restriction.
function requiresSeparateTab(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'kinogo.ec' || host.endsWith('.kinogo.ec');
  } catch {
    return false;
  }
}

const BrowserWebsiteStage = forwardRef<VideoStageHandle, VideoStageProps>(({ url }, ref) => {
  const externalOnly = requiresSeparateTab(url);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading');

  useImperativeHandle(ref, () => ({
    applySync() {
      // Browsers cannot control video inside an unrelated site's iframe.
    },
  }));

  useEffect(() => {
    setStatus('loading');
    if (externalOnly) return;
    // Browsers also fire iframe onLoad for some blocked pages. Do not treat it
    // as proof that a video is playing, and always keep the separate-tab link.
    const timeout = setTimeout(() => setStatus((value) => value === 'loading' ? 'idle' : value), 12000);
    return () => clearTimeout(timeout);
  }, [url, attempt, externalOnly]);

  return (
    <section style={styles.container} aria-label="Просмотр сайта с фильмом">
      <div style={styles.toolbar}>
        <span style={styles.status}>
          {externalOnly ? 'Просмотр в отдельной вкладке' : status === 'loading' ? 'Открываем сайт…' : 'Сайт · каждый управляет сам'}
        </span>
        <a href={url} target="_blank" rel="noopener noreferrer" style={styles.link}>
          Открыть фильм ↗
        </a>
      </div>

      {externalOnly || status === 'error' ? (
        <div style={styles.message}>
          <strong style={styles.title}>
            {externalOnly ? 'Kinogo открывается в отдельной вкладке' : 'Не удалось открыть сайт здесь'}
          </strong>
          <p style={styles.description}>
            {externalOnly
              ? 'Сайт ограничивает встроенный просмотр. Откройте фильм рядом — комната и чат останутся здесь.'
              : 'Откройте фильм в новой вкладке или повторите загрузку.'}
          </p>
          <a href={url} target="_blank" rel="noopener noreferrer" style={styles.button}>
            Открыть фильм
          </a>
          {!externalOnly && (
            <button type="button" style={styles.retry} onClick={() => {
              setStatus('loading');
              setAttempt((value) => value + 1);
            }}>
              Повторить
            </button>
          )}
        </div>
      ) : (
        <>
          <iframe
            key={url + ':' + attempt}
            src={url}
            title="Сайт с фильмом"
            style={styles.frame}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-forms allow-presentation allow-popups"
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => setStatus('idle')}
            onError={() => setStatus('error')}
          />
          <div style={styles.help}>Если видео не появилось, нажмите «Открыть фильм».</div>
        </>
      )}
    </section>
  );
});

const styles: Record<string, CSSProperties> = {
  container: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0, color: '#e8eaed', background: '#080b12', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  toolbar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px 12px', padding: '6px 10px', background: '#232b3b', fontSize: 11 },
  status: { color: '#bdc8dd' },
  link: { color: '#9cbbff', fontWeight: 700, textDecoration: 'none' },
  message: { display: 'flex', flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '12px 18px', textAlign: 'center', overflow: 'auto' },
  title: { fontSize: 14 },
  description: { color: '#a8b2c5', fontSize: 12, lineHeight: 1.45, maxWidth: 460, margin: 0 },
  button: { display: 'inline-block', background: '#5b8cff', color: '#fff', borderRadius: 8, padding: '9px 16px', fontSize: 13, fontWeight: 700, textDecoration: 'none' },
  retry: { background: 'transparent', color: '#9cbbff', border: 0, cursor: 'pointer', fontSize: 12 },
  frame: { flex: 1, width: '100%', minHeight: 0, border: 0, background: '#000' },
  help: { padding: '5px 10px', color: '#9aa2b1', fontSize: 11, background: '#141a25' },
};

const OtherWebViewStage = forwardRef<VideoStageHandle, VideoStageProps>((props, ref) => (
  getDesktopBridge()
    ? <DesktopBrowserStage ref={ref} {...props} />
    : <BrowserWebsiteStage ref={ref} {...props} />
));

export default OtherWebViewStage;
