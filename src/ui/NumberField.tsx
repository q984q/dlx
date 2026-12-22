import { useId, useState } from 'react';
import { clamp } from '../core/vec';
import { endGesture } from '../state/store';
import { short } from './format';

interface Props {
  label?: string;
  value: number | undefined;
  onChange: (v: number) => void;
  /** Поле можно оставить пустым. */
  onClear?: () => void;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  digits?: number;
  placeholder?: string;
  /** Компактный вид без подписи: для таблиц, где подпись — заголовок столбца. */
  compact?: string;
}

const parse = (text: string): number | null => {
  const v = Number(text.trim().replace(/[\s\u00a0\u202f]/g, '').replace(',', '.').replace('−', '-'));
  return text.trim() === '' || !Number.isFinite(v) ? null : v;
};

/** Число с запятой, стрелками вверх-вниз и проверкой границ. Меняет значение сразу, пока его набирают. */
export function NumberField({ label, value, onChange, onClear, unit, step = 1, min = -Infinity, max = Infinity, digits = 2, placeholder, compact }: Props) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = draft === null ? null : parse(draft);
  const empty = draft !== null && draft.trim() === '';
  const wrong = draft !== null && !(empty && onClear) && (parsed === null || parsed < min || parsed > max);
  const range =
    Number.isFinite(min) && Number.isFinite(max) ? `от ${short(min)} до ${short(max)}` : Number.isFinite(min) ? `от ${short(min)}` : 'число';

  const nudge = (d: number) => {
    const base = value ?? (Number.isFinite(min) ? min : 0);
    onChange(clamp(Math.round((base + d) * 1000) / 1000, min, max));
    setDraft(null);
  };

  return (
    <div className={compact === undefined ? 'field' : 'field is-compact'}>
      {compact === undefined ? (
        <label htmlFor={id}>{label}</label>
      ) : (
        <label className="field-offscreen" htmlFor={id}>
          {compact}
        </label>
      )}
      <div className={`field-box${wrong ? ' is-wrong' : ''}`}>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder}
          value={draft ?? (value === undefined ? '' : short(value, digits))}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? `${id}-hint` : undefined}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const text = e.currentTarget.value;
            setDraft(text);
            const v = parse(text);
            if (v !== null && v >= min && v <= max) onChange(v);
            else if (text.trim() === '' && onClear) onClear();
          }}
          onBlur={() => {
            setDraft(null);
            endGesture();
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              nudge((e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
            }
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        {unit && <span className="field-unit">{unit}</span>}
      </div>
      {wrong && (
        <span className="field-hint" id={`${id}-hint`}>
          {range}
        </span>
      )}
    </div>
  );
}
