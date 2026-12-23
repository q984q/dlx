/**
 * Окно создания объекта: сначала выбор, потом проект. Раньше на стартовой карточке стоял сжатый
 * селект вида площадки и кнопка рядом — на узком экране от селекта оставалась полоска, а подсказка
 * ломалась в столбик. Теперь обе кнопки — «Новая площадка» и «Новое помещение» — открывают это окно:
 * площадка выбирается плитками с размерами, помещение — готовыми размерами или своими.
 */
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Room } from '../model';
import { SPORTS } from '../calc/sports';

export type ObjectKind = 'pitch' | 'room';

interface Props {
  /** Какую вкладку открыть: площадку или помещение. */
  mode: ObjectKind;
  onClose: () => void;
  onCreatePitch: (sportId: string) => void;
  onCreateRoom: (room: Room) => void;
}

/** Готовые помещения: имя, размеры и назначение — то, с чего начинают. */
const ROOMS: { id: string; name: string; what: string; room: Room }[] = [
  { id: 'office', name: 'Офис', what: 'столы, бумаги, экран', room: { length: 12, width: 8, height: 3.2, ceiling: 0.7, walls: 0.5, floor: 0.2, plane: 0.8 } },
  { id: 'class', name: 'Класс', what: 'доска, парты', room: { length: 9, width: 6, height: 3, ceiling: 0.7, walls: 0.5, floor: 0.2, plane: 0.8 } },
  { id: 'hall', name: 'Спортзал', what: 'игровая площадка, высокий потолок', room: { length: 28, width: 15, height: 9, ceiling: 0.6, walls: 0.4, floor: 0.2, plane: 0.8 } },
  { id: 'warehouse', name: 'Склад', what: 'стеллажи, погрузка', room: { length: 24, width: 12, height: 6, ceiling: 0.5, walls: 0.4, floor: 0.15, plane: 0.8 } },
  { id: 'pool', name: 'Бассейн', what: 'ванна, дорожки', room: { length: 25, width: 12, height: 4, ceiling: 0.6, walls: 0.4, floor: 0.2, plane: 0 } },
];

const size = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

export function NewObjectDialog({ mode, onClose, onCreatePitch, onCreateRoom }: Props) {
  const [tab, setTab] = useState<ObjectKind>(mode);
  const [sport, setSport] = useState(SPORTS[0].id);
  const [preset, setPreset] = useState<string>('office');
  const [own, setOwn] = useState<Room>({ length: 12, width: 8, height: 3.2, ceiling: 0.7, walls: 0.5, floor: 0.2, plane: 0.8 });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const chosen = preset === 'own' ? own : (ROOMS.find((r) => r.id === preset) ?? ROOMS[0]).room;

  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="Новый объект" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <header>
          <h3>Новый объект</h3>
          <button className="icon ghost" onClick={onClose} aria-label="Закрыть">
            <X size={16} />
          </button>
        </header>

        <div className="dialog-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'pitch'} className={tab === 'pitch' ? 'active' : ''} onClick={() => setTab('pitch')}>
            Площадка
          </button>
          <button role="tab" aria-selected={tab === 'room'} className={tab === 'room' ? 'active' : ''} onClick={() => setTab('room')}>
            Помещение
          </button>
        </div>

        {tab === 'pitch' ? (
          <>
            <p className="muted small">
              Разметка и инвентарь появятся по виду спорта: ворота у футбола и гандбола, сетка у волейбола, тенниса и
              бадминтона, щиты у баскетбола, H-стойки у регби.
            </p>
            <div className="choice-grid">
              {SPORTS.map((s) => (
                <button
                  key={s.id}
                  className={sport === s.id ? 'choice active' : 'choice'}
                  onClick={() => setSport(s.id)}
                  aria-pressed={sport === s.id}
                >
                  <b>{s.name.split(',')[0]}</b>
                  <small>
                    {size(s.length)} × {size(s.width)} м
                  </small>
                  <small className="dim">
                    {s.lx[0]} / {s.lx[1]} / {s.lx[2]} лк — классы III/II/I
                  </small>
                </button>
              ))}
            </div>
            <footer>
              <span className="muted small">Пустое поле: мачты ставите сами</span>
              <div className="actions">
                <button onClick={onClose}>Отмена</button>
                <button className="primary" onClick={() => onCreatePitch(sport)}>
                  Создать площадку
                </button>
              </div>
            </footer>
          </>
        ) : (
          <>
            <p className="muted small">Комната, зал, склад: стены, потолок и ряды светильников на потолке.</p>
            <div className="choice-grid">
              {ROOMS.map((r) => (
                <button
                  key={r.id}
                  className={preset === r.id ? 'choice active' : 'choice'}
                  onClick={() => setPreset(r.id)}
                  aria-pressed={preset === r.id}
                >
                  <b>{r.name}</b>
                  <small>
                    {size(r.room.length)} × {size(r.room.width)} × {size(r.room.height)} м
                  </small>
                  <small className="dim">{r.what}</small>
                </button>
              ))}
              <button className={preset === 'own' ? 'choice active' : 'choice'} onClick={() => setPreset('own')} aria-pressed={preset === 'own'}>
                <b>Свой размер</b>
                <small>длина, ширина, высота</small>
                <small className="dim">от 2 до 200 м</small>
              </button>
            </div>
            {preset === 'own' && (
              <div className="dialog-fields">
                {(
                  [
                    ['length', 'Длина, м'],
                    ['width', 'Ширина, м'],
                    ['height', 'Высота, м'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="field">
                    <span>{label}</span>
                    <input
                      type="number"
                      min={2}
                      max={200}
                      step={0.1}
                      value={own[key]}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 2 && v <= 200) setOwn({ ...own, [key]: v });
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
            <footer>
              <span className="muted small">
                {size(chosen.length)} × {size(chosen.width)} × {size(chosen.height)} м
              </span>
              <div className="actions">
                <button onClick={onClose}>Отмена</button>
                <button className="primary" onClick={() => onCreateRoom(chosen)}>
                  Создать помещение
                </button>
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
