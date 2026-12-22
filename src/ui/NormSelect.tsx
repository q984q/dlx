import { CUSTOM_ID, NORMS } from '../core/norms';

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
  return (
    <select id={id} className="select" aria-label={label} value={value} onChange={(e) => onChange(e.currentTarget.value)}>
      {FAMILIES.map((family) => (
        <optgroup key={family} label={family}>
          {NORMS.filter((n) => n.family === family).map((n) => (
            <option key={n.id} value={n.id}>
              {`${family}, ${n.name[0]!.toLowerCase()}${n.name.slice(1)}`}
            </option>
          ))}
        </optgroup>
      ))}
      {withCustom && <option value={CUSTOM_ID}>Свои требования</option>}
    </select>
  );
}
