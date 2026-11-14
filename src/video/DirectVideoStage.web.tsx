import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Hls from 'hls.js';
import type { VideoStageHandle, VideoStageProps } from './types';

const DirectVideoStage = forwardRef<VideoStageHandle, VideoStageProps>(({ url, isHost, onHostEvent }, ref) => {
  const element = useRef<HTMLVideoElement>(null);
  const callback = useRef(onHostEvent); callback.current = onHostEvent;
  const latest = useRef<{ time: number; playing: boolean; receivedAt: number } | null>(null);
  const lastBroadcast = useRef(0);
  const [needsClick, setNeedsClick] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const play = () => { element.current?.play().then(() => setNeedsClick(false)).catch(() => setNeedsClick(true)); };
  const apply = () => {
    const video = element.current, state = latest.current;
    if (!video || !state || video.readyState < 1) return;
    const target = state.time + (state.playing ? Math.max(0, Date.now() - state.receivedAt) / 1000 : 0);
    if (Number.isFinite(target) && Math.abs(video.currentTime - target) > 1.2) {
      try { video.currentTime = Number.isFinite(video.duration) ? Math.min(target, video.duration) : target; } catch { /* A live stream may not have a seekable range yet. */ }
    }
    if (state.playing) play(); else { video.pause(); setNeedsClick(false); }
  };
  useImperativeHandle(ref, () => ({ applySync(_action, time, playing) { if (!Number.isFinite(time) || time < 0) return; latest.current = { time, playing, receivedAt: Date.now() }; apply(); } }));

  useEffect(() => {
    const video = element.current!;
    setError(''); setNeedsClick(false);
    let hls: Hls | undefined;
    const isHls = /\.m3u8$/i.test(new URL(url).pathname);
    if (isHls && !video.canPlayType('application/vnd.apple.mpegurl') && Hls.isSupported()) {
      hls = new Hls(); hls.loadSource(url); hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_event, details) => { if (details.fatal) setError('Не удалось загрузить поток. Проверьте ссылку или доступ к видео.'); });
    } else video.src = url;
    return () => { hls?.destroy(); video.pause(); video.removeAttribute('src'); video.load(); };
  }, [url, attempt]);

  function broadcast(action: 'play' | 'pause' | 'seek' | 'timeupdate') {
    const video = element.current;
    if (!isHost || !video || !Number.isFinite(video.currentTime)) return;
    if (action === 'timeupdate' && Date.now() - lastBroadcast.current < 2000) return;
    lastBroadcast.current = Date.now();
    callback.current?.(action, video.currentTime, !video.paused && !video.ended);
  }
  return <div className="player-container">
    <video ref={element} controls playsInline preload="metadata" aria-label="Видеоплеер"
      onLoadedMetadata={() => { if (isHost) play(); else apply(); }} onCanPlay={() => { if (!isHost) apply(); }}
      onPlay={() => { setNeedsClick(false); broadcast('play'); }} onPause={() => broadcast('pause')} onSeeked={() => broadcast('seek')}
      onTimeUpdate={() => broadcast('timeupdate')} onEnded={() => broadcast('pause')}
      onError={() => setError('Видео недоступно или его формат не поддерживается браузером. Попробуйте прямую ссылку MP4 или HLS.')} />
    {needsClick && !error && <div className="player-message"><p>Браузеру нужно ваше разрешение на воспроизведение.</p><button className="player-action" onClick={() => { play(); if (!isHost) apply(); }}>Начать просмотр</button></div>}
    {error && <div className="player-message" role="alert"><p>{error}</p><button className="player-action" onClick={() => setAttempt(v => v + 1)}>Повторить</button><a href={url} target="_blank" rel="noopener noreferrer">Открыть видео отдельно ↗</a></div>}
  </div>;
});
export default DirectVideoStage;
