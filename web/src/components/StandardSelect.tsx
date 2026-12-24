import { CUSTOM_ID, STANDARDS, standardsForSport } from '../calc/standards';

interface Props {
  value: string;
  onChange: (id: string) => void;
  /** Offers "do not check". */
  optional?: boolean;
  /** A room: the list starts with the room norms, the pitch norms stay below. */
  room?: boolean;
  /** The sport of the object: its own rows of EN 12193 come first (badminton and hockey differ). */
  sport?: string;
  label?: string;
}

export function StandardSelect({ value, onChange, optional, room, sport, label = 'Норма освещения' }: Props) {
  // The rows of the sport's own table stand above the general ones: the same class number asks for
  // different lux and evenness in badminton, hockey and football.
  const own = room ? [] : standardsForSport(sport);
  const rest = room ? [...STANDARDS].sort((a, b) => Number(!!b.indoor) - Number(!!a.indoor)) : STANDARDS;
  const list = [...own, ...rest];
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
