import React, { useEffect, useState } from 'react';
import { isPhotoUrl } from '../../utils/avatars';

export default function ChatAvatar({
  src,
  name,
  initials,
  color,
  sizeClass = 'w-8 h-8 text-xs',
}: {
  src?: string | null;
  name: string;
  initials?: string;
  color: string;
  sizeClass?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const cleanSrc = typeof src === 'string' && isPhotoUrl(src) ? src.trim() : '';
  if (cleanSrc && !imgFailed) {
    return (
      <img
        src={cleanSrc}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 ring-1 ring-black/10 dark:ring-white/15`}
      />
    );
  }
  const fallbackText =
    initials ||
    (name || 'U')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase() ||
    'U';

  return (
    <div
      className={`${sizeClass} rounded-full flex items-center justify-center font-semibold text-white shrink-0`}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {fallbackText}
    </div>
  );
}
