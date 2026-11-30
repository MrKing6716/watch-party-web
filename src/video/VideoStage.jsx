import { forwardRef } from 'react';
import DirectVideoStage from './DirectVideoStage';
import YoutubeVideoStage from './YoutubeVideoStage';
import OtherWebViewStage from './OtherWebViewStage';

const VideoStage = forwardRef(({ kind, ...rest }, ref) => {
  if (kind === 'youtube') return <YoutubeVideoStage ref={ref} {...rest} />;
  if (kind === 'other') return <OtherWebViewStage ref={ref} {...rest} />;
  return <DirectVideoStage ref={ref} {...rest} />;
});

export default VideoStage;
