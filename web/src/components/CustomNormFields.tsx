/** The figures of a norm the user types in: target lux, uniformity and glare. */
import type { CustomNorm } from '../model';
import { NumberField } from './NumberField';

interface Props {
  value: CustomNorm;
  onChange: (value: CustomNorm) => void;
}

/** Zero means «не проверять» for every figure but the average illuminance. */
export default function CustomNormFields({ value, onChange }: Props) {
  const ratio = (v: number) => (v > 0 ? v : undefined);
  return (
    <div className="stand-fields norm-fields">
      <NumberField label="Eср, лк" value={value.avg} min={1} max={5000} step={50} digits={0} onCommit={(v) => onChange({ ...value, avg: Math.round(v) })} />
      <NumberField
        label="мин/ср от"
        value={value.u2 ?? 0}
        min={0}
        max={1}
        step={0.05}
        digits={2}
        onCommit={(v) => onChange({ ...value, u2: ratio(v) })}
      />
      <NumberField
        label="мин/макс от"
        value={value.u1 ?? 0}
        min={0}
        max={1}
        step={0.05}
        digits={2}
        onCommit={(v) => onChange({ ...value, u1: ratio(v) })}
      />
      <NumberField label="GR до" value={value.gr ?? 0} min={0} max={100} step={1} digits={0} onCommit={(v) => onChange({ ...value, gr: v > 0 ? v : undefined })} />
      <NumberField
        label="E верт., лк"
        value={value.evAvg ?? 0}
        min={0}
        max={5000}
        step={50}
        digits={0}
        onCommit={(v) => onChange({ ...value, evAvg: v > 0 ? Math.round(v) : undefined })}
      />
    </div>
  );
}
