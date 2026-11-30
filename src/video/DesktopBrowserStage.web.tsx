import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { VideoStageHandle, VideoStageProps } from './types';
import { t, useLang } from '../i18n';
import { getDesktopBridge } from './desktopBridge';

const DesktopBrowserStage = forwardRef<VideoStageHandle, VideoStageProps>(({ url, isHost, onHostEvent }, ref) => {
  useLang();
  const bridge = getDesktopBridge()!;
  const [id] = useState(() => 'player-' + Date.now() + '-' + Math.random().toString(36).slice(2));
  const area = useRef<HTMLDivElement>(null);
  const hostEvent = useRef(onHostEvent);
  const pendingSync = useRef<{ time: number; playing: boolean } | null>(null);
  const [status, setStatus] = useState(() => t('site.opening'));
  const [pageMode, setPageMode] = useState(false);
  const [mediaDetected, setMediaDetected] = useState(false);
  hostEvent.current = onHostEvent;

  useImperativeHandle(ref, () => ({
    applySync(_action, time, playing) {
      pendingSync.current = { time, playing };
      bridge.sync(id, { time, playing });
    },
  }), [bridge, id]);

  useEffect(() => {
    let disposed = false;
    let ready = false;
    let animation = 0;
    const measure = () => {
      if (!ready || disposed || !area.current) return;
      const rect = area.current.getBoundingClientRect();
      bridge.bounds(id, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    };
    const schedule = () => { cancelAnimationFrame(animation); animation = requestAnimationFrame(measure); };
    const unsubscribe = bridge.onEvent((event) => {
      if (event.id !== id || disposed) return;
      if (event.type === 'status') {
        setStatus(event.status === 'loading' ? t('site.opening') : event.status === 'error' ? t('desktop.loadFailed') : t('desktop.ready'));
      } else if (event.type === 'media' && typeof event.time === 'number' && typeof event.playing === 'boolean') {
        setMediaDetected(true);
        if (isHost) hostEvent.current?.('timeupdate', event.time, event.playing);
      }
    });
    const observer = new ResizeObserver(schedule);
    if (area.current) observer.observe(area.current);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    void bridge.open({ id, url, isHost }).then(() => {
      if (disposed) { bridge.close(id); return; }
      ready = true;
      measure();
      if (pendingSync.current) bridge.sync(id, pendingSync.current);
    }).catch(() => { if (!disposed) setStatus(t('desktop.openFailed')); });
    return () => {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(animation);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      unsubscribe();
      bridge.close(id);
    };
  }, [bridge, id, url, isHost]);

  function command(value: 'reload' | 'back' | 'page' | 'player') {
    void bridge.command(id, value).catch(() => setStatus(t('desktop.repeat')));
  }

  return (
    <section style={styles.container} aria-label={t('desktop.label')}>
      <div style={styles.toolbar}>
        <span style={styles.status}>{mediaDetected ? t('desktop.found') : status}</span>
        <button style={styles.button} onClick={() => command('back')}>{t('desktop.back')}</button>
        <button style={styles.button} onClick={() => command('reload')}>{t('desktop.reload')}</button>
        <button style={styles.button} onClick={() => {
          setPageMode(!pageMode);
          command(pageMode ? 'player' : 'page');
        }}>{pageMode ? t('desktop.player') : t('desktop.page')}</button>
      </div>
      <div ref={area} style={styles.area} />
    </section>
  );
});

const styles: Record<string, CSSProperties> = {
  container: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0, background: '#080b12', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  toolbar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '6px 10px', background: '#192235', color: '#c5d4ef', fontSize: 12 },
  status: { flex: 1, minWidth: 160 },
  button: { border: '1px solid #33435e', borderRadius: 6, background: '#253149', color: '#e4edff', padding: '4px 10px', cursor: 'pointer' },
  area: { flex: 1, minHeight: 0 },
};

export default DesktopBrowserStage;
