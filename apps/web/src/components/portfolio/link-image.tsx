'use client';

import { useState } from 'react';
import styles from './portfolio.module.css';

export function LinkImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    // biome-ignore lint/performance/noImgElement: pre-sized WebP with a temporary storage URL
    <img
      className={styles.linkImage}
      alt=""
      src={src}
      width={960}
      height={504}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
