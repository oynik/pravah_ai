"use client";

import { useState } from "react";

interface SafePhotoProps {
  src: string;
  alt: string;
  className?: string;
  fallbackText?: string;
}

export default function SafePhoto({
  src,
  alt,
  className = "h-36 w-full rounded-lg object-cover bg-slate-100",
  fallbackText = "Photo unavailable",
}: SafePhotoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = !src || failedSrc === src;

  if (failed) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 text-center text-[11px] font-medium text-slate-400 ${className}`}
      >
        {fallbackText}
      </div>
    );
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={src}
      alt={alt}
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
}
