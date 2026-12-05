import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';

interface ArtworkImageProps {
  src: string;
  fallbackSrc: string;
  alt: string;
  className?: string;
}

export function ArtworkImage({ src, fallbackSrc, alt, className = '' }: ArtworkImageProps) {
  const [activeSrc, setActiveSrc] = useState(src || fallbackSrc);
  const [failedCompletely, setFailedCompletely] = useState(false);

  useEffect(() => {
    setActiveSrc(src || fallbackSrc);
    setFailedCompletely(false);
  }, [src, fallbackSrc]);

  if (failedCompletely) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 text-slate-400 ${className}`}
        aria-label={alt}
      >
        <Disc3 className="w-6 h-6 opacity-70" />
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (activeSrc !== fallbackSrc && fallbackSrc) {
          setActiveSrc(fallbackSrc);
        } else {
          setFailedCompletely(true);
        }
      }}
      className={className}
    />
  );
}
