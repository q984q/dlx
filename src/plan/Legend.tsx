import type { MapField } from './map-field';
import { lux } from './draw';
import { bandColors, css } from './palette';

/** Шкала карты: подпись стоит на границе, с которой начинается полоса. */
export function Legend({ map }: { map: MapField }) {
  const colors = bandColors(map.levels.length, 'night');
  return (
    <div className="legend" aria-label="Шкала освещённости, лк">
      <span className="legend-unit">лк</span>
      {colors.map((c, i) => (
        <span key={i} className="legend-band" style={{ background: css(c) }}>
          {i > 0 && <span className="legend-mark">{lux(map.levels[i - 1]!, Number.isInteger(map.levels[i - 1]) ? 0 : 1)}</span>}
        </span>
      ))}
    </div>
  );
}
