/** Light distribution curve in the two principal planes, as on a luminaire data sheet. */
import { peakIntensity } from '../calc/beam';
import { intensity } from '../calc/illuminance';
import type { Photometry } from '../model';

const CX = 160;
const CY = 14;
const R = 158;

const niceCeil = (v: number) => {
  const base = 10 ** Math.floor(Math.log10(v || 1));
  return [1, 2, 2.5, 5, 10].find((m) => m * base >= v)! * base;
};

export function PolarDiagram({ photometry }: { photometry: Photometry }) {
  const max = niceCeil(peakIntensity(photometry));
  const at = (gamma: number, r: number) => {
    const a = (gamma * Math.PI) / 180;
    return `${(CX + r * Math.sin(a)).toFixed(1)},${(CY + r * Math.cos(a)).toFixed(1)}`;
  };
  const curve = (right: number) =>
    Array.from({ length: 361 }, (_, k) => {
      const gamma = k / 2 - 90;
      const value = intensity(photometry, gamma >= 0 ? right : right + 180, Math.abs(gamma));
      return at(gamma, (R * value) / max);
    }).join(' ');
  return (
    <svg viewBox="0 0 320 194" role="img" aria-label="Кривая силы света">
      <g fill="none" stroke="#d5dbe6" strokeWidth="0.7">
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <path key={f} d={`M ${at(-90, R * f)} A ${R * f} ${R * f} 0 0 0 ${at(90, R * f)}`} />
        ))}
        {[-90, -75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75, 90].map((g) => (
          <path key={g} d={`M ${CX},${CY} L ${at(g, R)}`} />
        ))}
      </g>
      <g fill="#7b879c" fontSize="7.5" textAnchor="middle">
        {/* The values sit off the axis, clear of a narrow beam. */}
        {[0.25, 0.5, 0.75, 1].map((f) => {
          const [x, y] = at(37.5, R * f).split(',').map(Number);
          return <text key={f} x={x} y={y - 2}>{Math.round(max * f)}</text>;
        })}
        {[-60, -45, -30, -15, 0, 15, 30, 45, 60].map((g) => {
          const [x, y] = at(g, R * 1.07).split(',').map(Number);
          return <text key={g} x={x} y={y + 2}>{Math.abs(g)}°</text>;
        })}
        <text x={316} y={188} textAnchor="end">кд/клм</text>
      </g>
      <polyline points={curve(0)} fill="rgba(245,184,46,0.18)" stroke="#d99a06" strokeWidth="1.6" />
      <polyline points={curve(90)} fill="none" stroke="#1f4ea8" strokeWidth="1.3" strokeDasharray="4 2.5" />
    </svg>
  );
}
