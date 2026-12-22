import { useState } from 'react';
import type { Side } from '../model';
import {
  CLEARANCE,
  SIDES,
  SIDE_NAMES,
  STAND_PRESETS,
  heightOn,
  lengthOn,
  maxRoof,
  maxTop,
  sightLine,
  standDepthOf,
  standHeight,
  standRoof,
  withHeight,
  withRows,
  withSideLength,
  withSideHeight,
  type StandForm,
  type StandsPreset,
} from '../project/stands';
import { plural } from '../render/colormap';
import { NumberField } from './NumberField';

interface Props {
  length: number;
  width: number;
  form: StandForm;
  onChange: (form: StandForm) => void;
}

const SIDE_ORDER: Side[] = ['north', 'south', 'west', 'east'];
const short = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
const same = (a: Side[], b: Side[]) => a.length === b.length && a.every((s) => b.includes(s));

/** Sides, rows, height and canopy of the grandstands, with a section drawing for scale. */
export default function StandEditor({ length, width, form, onChange }: Props) {
  const [perSide, setPerSide] = useState(!!form.heights);
  const [ownLengths, setOwnLengths] = useState(!!form.lengths);
  const preset = (['none', 'one', 'two', 'four'] as StandsPreset[]).find((id) => same(SIDES[id], form.sides));
  const height = perSide ? maxTop(form) : standHeight(form);
  const roof = perSide ? maxRoof(form) : standRoof(form);
  const names = form.sides.map((s) => SIDE_NAMES[s].split(',')[0].toLowerCase());
  // The side with the shallowest sight lines over the heads in front.
  const sight = form.sides.map((side) => ({ side, ...sightLine(form, side) })).sort((a, b) => a.c - b.c)[0];

  // The first stand comes with the rows and the gap that suit the size of the pitch.
  const resize = () => ({ rows: length >= 60 ? 8 : 3, distance: length >= 60 ? 6 : 2 });
  const setSides = (sides: Side[]) => onChange(form.sides.length ? { ...form, sides } : { ...form, ...resize(), sides });
  const toggle = (side: Side) => setSides(form.sides.includes(side) ? form.sides.filter((s) => s !== side) : [...form.sides, side]);

  return (
    <div className="stand-editor">
      <div className="segmented wrap">
        {STAND_PRESETS.map(([id, label]) => (
          <button key={id} className={preset === id ? 'active' : ''} onClick={() => setSides(SIDES[id])}>
            {label}
          </button>
        ))}
      </div>

      <div className="sides">
        {SIDE_ORDER.map((side) => {
          const on = form.sides.includes(side);
          const len = lengthOn(form, side, length, width);
          return (
            <button key={side} className={on ? 'side on' : 'side'} onClick={() => toggle(side)} aria-pressed={on}>
              <b>{SIDE_NAMES[side].split(',')[0]}</b>
              <span>
                {short(len)} м
              </span>
            </button>
          );
        })}
      </div>

      {form.sides.length > 0 ? (
        <>
          <div className="stand-fields">
            <NumberField label="Рядов" value={form.rows} min={1} max={40} step={1} digits={0} onCommit={(v) => onChange(withRows(form, v))} />
            {!perSide && (
              <NumberField
                label="Высота, м"
                value={height}
                min={0.5}
                max={30}
                step={0.1}
                digits={1}
                onCommit={(v) => onChange(withHeight(form, v))}
              />
            )}
            <NumberField label="Отступ, м" value={form.distance} min={0} max={40} step={0.5} digits={1} onCommit={(v) => onChange({ ...form, distance: v })} />
            {!ownLengths && (
              <NumberField label="Длина, %" value={form.cover * 100} min={30} max={100} step={5} digits={0} onCommit={(v) => onChange({ ...form, cover: v / 100 })} />
            )}
          </div>

          <div className="stand-roof">
            <label className="check">
              <input type="checkbox" checked={form.canopy !== null} onChange={(e) => onChange({ ...form, canopy: e.target.checked ? 2.6 : null })} />
              козырёк
            </label>
            {form.canopy !== null && (
              <NumberField
                label="вынос, м"
                value={form.canopy}
                min={0.5}
                max={20}
                step={0.5}
                digits={1}
                onCommit={(v) => onChange({ ...form, canopy: v })}
              />
            )}
          </div>

          <Section form={form} perSide={perSide} />

          {sight && (
            <p
              className={sight.ok ? 'muted small' : 'alert'}
              title={
                sight.ok
                  ? 'С последнего ряда видно бровку поля'
                  : 'Поднимите подъём ряда, уменьшите глубину ряда или отодвиньте трибуну'
              }
            >
              {sight.ok
                ? `Обзорность ${Math.round(sight.c * 100)} см ≥ ${Math.round(CLEARANCE * 100)}`
                : `Обзорность ${Math.round(sight.c * 100)} см < ${Math.round(CLEARANCE * 100)} — подъём до ${short(
                    sight.needRise,
                  )} м`}
            </p>
          )}

          <label className="check">
            <input
              type="checkbox"
              checked={perSide}
              onChange={(e) => {
                setPerSide(e.target.checked);
                onChange(
                  e.target.checked
                    ? { ...form, heights: Object.fromEntries(form.sides.map((s) => [s, Math.round(height * 10) / 10])) }
                    : { ...form, heights: undefined },
                );
              }}
            />
            свои высоты
          </label>
          {perSide && (
            <div className="stand-fields side-heights">
              {form.sides.map((side) => (
                <NumberField
                  key={side}
                  label={SIDE_NAMES[side].split(',')[0]}
                  value={heightOn(form, side)}
                  min={0.5}
                  max={30}
                  step={0.1}
                  digits={1}
                  onCommit={(v) => onChange(withSideHeight(form, side, v))}
                />
              ))}
            </div>
          )}

          <label className="check">
            <input
              type="checkbox"
              checked={ownLengths}
              onChange={(e) => {
                setOwnLengths(e.target.checked);
                onChange(
                  e.target.checked
                    ? { ...form, lengths: Object.fromEntries(form.sides.map((s) => [s, lengthOn(form, s, length, width)])) }
                    : { ...form, lengths: undefined },
                );
              }}
            />
            свои длины
          </label>
          {ownLengths && (
            <div className="stand-fields side-lengths">
              {form.sides.map((side) => (
                <NumberField
                  key={side}
                  label={SIDE_NAMES[side].split(',')[0]}
                  value={lengthOn(form, side, length, width)}
                  min={5}
                  max={Math.max(length, width)}
                  step={1}
                  digits={0}
                  onCommit={(v) => onChange(withSideLength(form, side, v, length, width))}
                />
              ))}
            </div>
          )}

          <details className="stand-more">
            <summary>Подъём и глубина ряда</summary>
            <div className="stand-fields">
              {!perSide && (
                <NumberField label="Подъём ряда, м" value={form.rise} min={0.2} max={1.2} step={0.05} digits={2} onCommit={(v) => onChange({ ...form, rise: v })} />
              )}
              <NumberField label="Глубина ряда, м" value={form.rowDepth} min={0.5} max={1.4} step={0.05} digits={2} onCommit={(v) => onChange({ ...form, rowDepth: v })} />
            </div>
          </details>

          <p
            className="muted small"
            title={[
              form.lengths &&
                `Длина: ${form.sides.map((side) => `${SIDE_NAMES[side].split(',')[0].toLowerCase()} ${short(lengthOn(form, side, length, width))}`).join(', ')} м`,
              form.heights &&
                `Высота по сторонам: ${form.sides.map((side) => `${SIDE_NAMES[side].split(',')[0].toLowerCase()} ${short(heightOn(form, side))}`).join(', ')} м`,
            ]
              .filter(Boolean)
              .join('. ')}
          >
            {names.join(', ')}: {form.rows} {plural(form.rows, 'ряд', 'ряда', 'рядов')} · верх {short(height)} м ·{' '}
            {short(standDepthOf(form))} м глубина · отступ {short(form.distance)} м ·{' '}
            {roof === undefined ? 'без козырька' : `козырёк ${short(roof)} м`}
          </p>
        </>
      ) : (
        <p className="muted small">Без трибун — расчёт по голому полю.</p>
      )}
    </div>
  );
}

/** Section through a stand: a piece of the pitch, the gap, the rows and the canopy. */
function Section({ form, perSide }: { form: StandForm; perSide: boolean }) {
  const w = 320;
  const h = 128;
  const base = 92;
  const pad = 10;
  const shown = 4;
  const depth = standDepthOf(form);
  const touch = shown;
  const front = touch + form.distance;
  const total = front + depth + 0.5;
  const sx = (w - 2 * pad) / total;
  const X = (d: number) => pad + d * sx;
  const top = Math.max(perSide ? maxTop(form) : standHeight(form), (perSide ? maxRoof(form) : standRoof(form)) ?? 0);
  const sy = (base - pad - 12) / Math.max(1, top);
  const Y = (z: number) => base - z * sy;
  const height = perSide ? maxTop(form) : standHeight(form);
  const roof = perSide ? maxRoof(form) : standRoof(form);

  let steps = `M ${X(front).toFixed(1)} ${Y(form.front).toFixed(1)}`;
  for (let r = 0; r < form.rows; r++) {
    steps += ` L ${X(front + r * form.rowDepth).toFixed(1)} ${Y(form.front + (r + 1) * form.rise).toFixed(1)}`;
    steps += ` L ${X(front + (r + 1) * form.rowDepth).toFixed(1)} ${Y(form.front + (r + 1) * form.rise).toFixed(1)}`;
  }

  return (
    <svg className="stand-section" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Разрез трибуны">
      <line x1={0} y1={base} x2={w} y2={base} className="ground" />
      <rect x={X(0)} y={base - 2} width={(touch * sx).toFixed(1)} height={4} className="pitch" />
      <line x1={X(touch)} y1={base} x2={X(touch)} y2={base - 9} className="edge" />
      <path
        d={`M ${X(front).toFixed(1)} ${base} L ${X(front).toFixed(1)} ${Y(height).toFixed(1)} L ${X(front + depth).toFixed(1)} ${Y(
          height,
        ).toFixed(1)} L ${X(front + depth).toFixed(1)} ${base} Z`}
        className="seat-fill"
      />
      <path d={steps} className="seat" />
      <line x1={X(front)} y1={Y(form.front)} x2={X(front + depth)} y2={Y(height)} className="seat-edge" />
      {roof !== undefined && (
        <>
          <rect x={X(front)} y={Y(roof)} width={(depth * sx).toFixed(1)} height={4} className="canopy" />
          <line x1={X(front + depth)} y1={Y(roof) + 4} x2={X(front + depth)} y2={Y(height)} className="post" />
          <text x={X(front + depth)} y={Y(roof) - 6} className="label end">
            козырёк {short(roof)} м
          </text>
        </>
      )}
      <line x1={X(touch)} y1={base + 10} x2={X(front)} y2={base + 10} className="dim" />
      <line x1={X(touch)} y1={base + 6} x2={X(touch)} y2={base + 14} className="dim" />
      <line x1={X(front)} y1={base + 6} x2={X(front)} y2={base + 14} className="dim" />
      <text x={X(touch + form.distance / 2)} y={base + 24} className="label center">
        отступ {short(form.distance)} м
      </text>
      <line x1={X(front) - 7} y1={base} x2={X(front) - 7} y2={Y(height)} className="dim" />
      <line x1={X(front) - 11} y1={Y(height)} x2={X(front) - 3} y2={Y(height)} className="dim" />
      <text x={X(front) - 11} y={Y(height) + 4} className="label end">
        {short(height)} м
      </text>
      <text x={X(0) + 3} y={base - 7} className="label">
        поле
      </text>
    </svg>
  );
}
