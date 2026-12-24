import { useRef, useState } from 'react';

interface Props {
  label?: string;
  value: number;
  onCommit: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  digits?: number;
}

/** Number input that applies on Enter, blur or arrow steps, not on every keystroke. */
export function NumberField({ label, value, onCommit, step = 0.5, min, max, digits = 2 }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  /** Enter commits and leaves the field; the blur that follows must not commit the same number again. */
  const answered = useRef(false);
  const shown = draft ?? String(+value.toFixed(digits)).replace('.', ',');
  const commit = (text: string) => {
    setDraft(null);
    const v = Number(text.replace(',', '.'));
    if (text.trim() === '' || !Number.isFinite(v)) return;
    const clamped = Math.min(max ?? v, Math.max(min ?? v, v));
    if (clamped !== +value.toFixed(digits)) onCommit(clamped);
  };
  const input = (
    <input
      inputMode="decimal"
      value={shown}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (answered.current) {
          answered.current = false;
          setDraft(null);
          return;
        }
        if (draft !== null) commit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          answered.current = true;
          commit(shown);
          // Leave the field, otherwise Ctrl+Z would undo the text instead of the project.
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') setDraft(null);
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          commit(String(+(value + (e.key === 'ArrowUp' ? step : -step)).toFixed(digits)));
        }
      }}
    />
  );
  return label ? (
    <label className="field">
      <span>{label}</span>
      {input}
    </label>
  ) : (
    input
  );
}
