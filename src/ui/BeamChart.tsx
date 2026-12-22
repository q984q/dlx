import { useMemo } from 'react';
import { intensityAt, summarize, tableOf, type Photometry } from '../core/photometry';
import { DEG } from '../core/vec';
import { num } from './format';

const W = 280;
const H = 116;
const BOTTOM = 18;

/** Кривая силы света в двух плоскостях: по горизонтали угол от оси, по вертикали доля от максимума. */
export function BeamChart({ type }: { type: Photometry }) {
  const { peak, beam50 } = summarize(type);
  const span = Math.min(90, Math.max(20, Math.ceil((Math.max(...beam50) * 1.4) / 10) * 10));
  const paths = useMemo(() => {
    const table = tableOf(type);
    return [0, 90].map((c) => {
      let d = '';
      for (let k = 0; k <= 160; k++) {
        const a = (k / 80 - 1) * span;
        const plane = a < 0 ? c + 180 : c;
        const v = intensityAt(table, Math.cos(Math.abs(a) * DEG), Math.cos(plane * DEG), Math.sin(plane * DEG)) / peak;
        d += `${k ? 'L' : 'M'}${((k / 160) * W).toFixed(1)} ${((1 - v) * (H - BOTTOM - 4) + 4).toFixed(1)}`;
      }
      return d;
    });
  }, [type, peak, span]);
  const half = (1 - 0.5) * (H - BOTTOM - 4) + 4;

  return (
    <svg className="beam-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Кривая силы света, ширина луча ${num(beam50[0])}° на ${num(beam50[1])}°`}>
      <line x1="0" x2={W} y1={half} y2={half} className="beam-half" />
      <line x1="0" x2={W} y1={H - BOTTOM} y2={H - BOTTOM} className="beam-axis" />
      <line x1={W / 2} x2={W / 2} y1="4" y2={H - BOTTOM} className="beam-axis" />
      <path d={paths[1]} className="beam-c90" />
      <path d={paths[0]} className="beam-c0" />
      <text x="3" y={half - 4}>
        50 %
      </text>
      <text x="0" y={H - 4}>
        −{span}°
      </text>
      <text x={W / 2} y={H - 4} textAnchor="middle">
        0°
      </text>
      <text x={W} y={H - 4} textAnchor="end">
        {span}°
      </text>
    </svg>
  );
}
