import { CUSTOM_ID, NORMS, normNeeds } from '../core/norms';
import { num } from './format';

const FAMILIES = [...new Set(NORMS.map((n) => n.family))];

interface Props {
  value: string;
  onChange: (id: string) => void;
  label?: string;
  id?: string;
  /** Показать ли пункт со своими требованиями. */
  withCustom?: boolean;
}

export function NormSelect({ value, onChange, label, id, withCustom = true }: Props) {
  const norm = NORMS.find((n) => n.id === value);
  return (
    <select
      id={id}
      className="select"
      aria-label={label}
      title={norm ? `${norm.scope}. ${normNeeds(norm)}` : undefined}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
    >
      {FAMILIES.map((family) => (
        <optgroup key={family} label={family}>
          {NORMS.filter((n) => n.family === family).map((n) => (
            <option key={n.id} value={n.id}>
              {`${family}, ${n.name[0]!.toLowerCase()}${n.name.slice(1)} — ${num(n.eh.avg ?? 0)} лк`}
            </option>
          ))}
        </optgroup>
      ))}
      {withCustom && <option value={CUSTOM_ID}>Свои требования</option>}
    </select>
  );
}
