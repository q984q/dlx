import { SPORTS, sportsOf } from '../core/sports';

/**
 * Выбор вида объекта: открытые площадки и залы. Кнопки, а не выпадающий список: виды
 * сравниваются на глаз, а в подсказке — размеры площадки и источник требований.
 */
export function SportPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div className="sport-picker">
      {(['outdoor', 'hall'] as const).map((place) => (
        <div className="sport-group" key={place}>
          <span className="sport-group-name">{place === 'hall' ? 'Залы' : 'Открытые площадки'}</span>
          <div className="chips is-presets" role="group" aria-label={place === 'hall' ? 'Залы' : 'Открытые площадки'}>
            {sportsOf(place).map((sport) => (
              <button
                key={sport.id}
                type="button"
                aria-pressed={sport.id === value}
                title={`${sport.pa.l} × ${sport.pa.w} м. ${sport.source}`}
                onClick={() => onChange(sport.id)}
              >
                {sport.name}
              </button>
            ))}
          </div>
        </div>
      ))}
      <span className="sport-total">
        Всего видов: {SPORTS.length}. Требования новых видов — EN 12193:2018 по публичным выдержкам: сверьте с официальным текстом нормы.
      </span>
    </div>
  );
}
