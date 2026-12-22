import { CUSTOM_ID, STANDARDS } from '../calc/standards';

interface Props {
  value: string;
  onChange: (id: string) => void;
  /** Offers "do not check". */
  optional?: boolean;
  /** A room: the list starts with the room norms, the pitch norms stay below. */
  room?: boolean;
  label?: string;
}

export function StandardSelect({ value, onChange, optional, room, label = 'Норма освещения' }: Props) {
  const list = room ? [...STANDARDS].sort((a, b) => Number(!!b.indoor) - Number(!!a.indoor)) : STANDARDS;
  const groups = [...new Set(list.map((s) => s.group))];
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {optional && <option value="">не проверять</option>}
      {groups.map((group) => (
        <optgroup key={group} label={group}>
          {list.filter((s) => s.group === group).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.about}
            </option>
          ))}
        </optgroup>
      ))}
      <option value={CUSTOM_ID}>Свои значения — задать люксы самому</option>
    </select>
  );
}
