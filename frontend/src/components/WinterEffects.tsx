import { useEffect, useMemo } from 'react';
import { useWinterStore, applyWinterClass } from '@/store/winterStore';

interface Flake {
  id: number;
  left: number;
  delay: number;
  duration: number;
  size: number;
  drift: number;
  opacity: number;
}

function makeFlakes(count: number): Flake[] {
  // Детерминированный «рандом» — чтобы снег не дёргался при ре-рендере.
  return Array.from({ length: count }, (_, id) => {
    const n = (id + 1) * 2654435761 % 2147483647;
    const r = (k: number) => ((n * (k + 7)) % 997) / 997;
    return {
      id,
      left: r(1) * 100,
      delay: -r(2) * 18,
      duration: 9 + r(3) * 14,
      size: 3 + Math.round(r(4) * 5),
      drift: Math.round((r(5) - 0.5) * 90),
      opacity: 0.35 + r(6) * 0.5,
    };
  });
}

/**
 * Глобальный слой зимнего вайба: падающий снег и тёплые огоньки по краям.
 * Рендерится один раз в main.tsx, поверх всего интерфейса, но не ловит клики.
 */
export default function WinterEffects() {
  const enabled = useWinterStore((s) => s.enabled);
  const flakes = useMemo(() => makeFlakes(48), []);

  useEffect(() => {
    applyWinterClass(enabled);
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div className="winter-layer" aria-hidden="true">
      <div className="winter-glow winter-glow-left" />
      <div className="winter-glow winter-glow-right" />
      <div className="winter-snow">
        {flakes.map((f) => (
          <span
            key={f.id}
            className="snowflake"
            style={{
              left: `${f.left}%`,
              width: `${f.size}px`,
              height: `${f.size}px`,
              opacity: f.opacity,
              animationDelay: `${f.delay}s`,
              animationDuration: `${f.duration}s`,
              ['--drift' as any]: `${f.drift}px`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
