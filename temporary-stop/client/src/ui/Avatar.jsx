import { useEffect, useRef } from 'react';
import { drawPreview, CHAR_W, CHAR_H } from '../game/art.js';

// 픽셀 아바타 한 장 (정수 배율)
export default function Avatar({ appearance, dir = 'down', frame = 'idle', scale = 4, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && appearance) drawPreview(ref.current, appearance, dir, frame, scale);
  }, [appearance, dir, frame, scale]);
  return <canvas ref={ref} className={'avatar ' + className} width={CHAR_W * scale} height={CHAR_H * scale} aria-hidden="true" />;
}
