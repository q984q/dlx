import { CUSTOM_ID, normFamilies, normNeeds } from '../core/norms';
import { num } from './format';

interface Props {
  value: string;
  onChange: (id: string) => void;
  label?: string;
  id?: string;
  /** Показать ли пункт со своими требованиями. */
  withCustom?: boolean;
  /** Вид объекта: у каждого вида своя таблица классов. */
  sport?: string;
}

export function NormSelect({ value, onChange, label, id, withCustom = true, sport }: Props) {
  const families = normFamilies(sport);
  const norm = families.flatMap((f) => f.norms).find((n) => n.id === value);
  return (
    <select
      id={id}
      className="select"
      aria-label={label}
      title={norm ? `${norm.scope}. ${normNeeds(norm)}` : undefined}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
    >
      {families.map(({ family, norms }) => (
        <optgroup key={family} label={family}>
          {norms.map((n) => (
            <option key={n.id} value={n.id}>
              {`${family}, ${n.name[0]!.toLowerCase()}${n.name.slice(1)} — ${num(n.eh.avg ?? n.eh.min ?? 0)} лк${n.eh.avg ? '' : ' (наименьшая)'}`}
            </option>
          ))}
        </optgroup>
      ))}
      {withCustom && <option value={CUSTOM_ID}>Свои требования</option>}
    </select>
  );
}
