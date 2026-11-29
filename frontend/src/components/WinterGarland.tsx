import { useWinterStore } from '@/store/winterStore';

const BULBS = 26;

/**
 * Гирлянда поверх верхней строки панели. Лампочки фиксированного размера
 * (не растягиваются), переливаются цветом и «обхватывают» шапку по дуге.
 */
export default function WinterGarland() {
  const enabled = useWinterStore((s) => s.enabled);
  if (!enabled) return null;

  const bulbs = Array.from({ length: BULBS }, (_, i) => {
    const t = (i + 0.5) / BULBS;
    return {
      left: `${t * 100}%`,
      top: `${3 + 7 * Math.sin(Math.PI * t)}px`,
      // Разные фазы → одновременно горят разные цвета.
      delay: `${-i * 0.37}s`,
    };
  });

  return (
    <div className="winter-garland" aria-hidden="true">
      <svg className="winter-garland-wire" viewBox="0 0 1000 18" preserveAspectRatio="none">
        <path
          d="M0 3 Q500 17 1000 3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {bulbs.map((bulb, i) => (
        <span
          key={i}
          className="garland-bulb"
          style={{ left: bulb.left, top: bulb.top, animationDelay: bulb.delay }}
        />
      ))}
    </div>
  );
}
