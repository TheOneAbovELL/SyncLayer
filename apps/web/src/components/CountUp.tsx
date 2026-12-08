import { useEffect, useState } from 'react';

/** Animates a number from zero to its value. Shows the final value immediately when reduced motion is requested. */
export function CountUp({ value, ms = 600 }: { value: number; ms?: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!value || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setN(value);
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setN(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{n}</>;
}
