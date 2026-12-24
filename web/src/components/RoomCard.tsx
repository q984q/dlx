import { Grid2x2, Lightbulb, Rows3, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import type { Figures } from '../calc/check';
import { ROOM_STANDARDS, standardById } from '../calc/standards';
import { TYPICAL } from '../design/library';
import { mountHeight, roomIndex, roomLight } from '../calc/indoor';
import { meanHeight, riseForAngle, roofAngle, ROOFS, roofHeightAt, roofIsFlat, roofLabel, roofOf } from '../calc/roof';
import { ugrSurvey } from '../calc/ugr';
import { fmt, formatLux } from '../render/colormap';
import type { Project, RoofKind, Room } from '../model';
import { placeLuminaires, usualPlacement } from '../project/room';
import { More } from './More';
import { NumberField } from './NumberField';
import { useState } from 'react';

interface Props {
  project: Project;
  /** Average illuminance on the working plane, when it is calculated. */
  filled?: number | null;
  /** The level the chosen norm asks for, lx. */
  need?: { avg: number } | null;
  /** The norm the project is checked against, for the hint about room norms. */
  standard: string;
  /** Расчётные показатели: по прямому свету проверяется равномерность, с отражённым — справочно. */
  figures?: Omit<Figures, 'gr'> | null;
  apply: (fn: (p: Project) => Project) => void;
}

/** A starting rise for each roof, m: enough to be visible on a usual room. */
function slopeStart(kind: RoofKind): number {
  return kind === 'shed' ? 1.2 : kind === 'gable' ? 1.6 : kind === 'hip' ? 1.8 : 1.0;
}

/** Room dimensions, surfaces and the rows of luminaires hung from its ceiling. */
export default function RoomCard({ project, standard, filled, need, figures, apply }: Props) {
  const room = project.room;
  const light = useMemo(() => (room ? roomLight(project, room) : null), [project, room]);
  const ugr = useMemo(() => (room ? ugrSurvey(project, room) : null), [project, room]);
  const [place, setPlace] = useState<{ cols: number; rows: number; height: number } | null>(null);
  /** Hang the luminaires under the slope instead of one flat height. */
  const [follow, setFollow] = useState(true);
  const [pick, setPick] = useState('');
  const types = project.types;
  const own = project.types.filter((t) => project.lums.some((l) => l.typeId === t.id));
  const catalogue = [...project.types, ...TYPICAL.filter((t) => !project.types.some((p) => p.id === t.id))];
  // Ceiling luminaires by default: a room is lit by downlights, not by a pitch floodlight.
  const indoor = types.find((t) => t.id.startsWith('indoor-'));
  const type = catalogue.find((t) => t.id === pick) ?? own[own.length - 1] ?? indoor ?? types[types.length - 1];
  const usual = room && type ? usualPlacement(room, type) : null;
  const placed = project.lums.length;
  const cols = place?.cols ?? usual?.cols ?? 3;
  const rows = place?.rows ?? usual?.rows ?? 2;
  const height = place?.height ?? usual?.height ?? 2.8;
  const power = project.lums.reduce((s, l) => s + l.power, 0) / 1000;
  const roof = room ? roofOf(room) : null;
  const pitched = !!room && !roofIsFlat(roof!);
  // Lamps left above a lowered roof would hang outside the room: say so instead of recalculating lies.
  const aboveRoof = room
    ? project.lums.filter((l) => l.pos[2] > roofHeightAt(room, l.pos[0], l.pos[1]) - 0.01).length
    : 0;

  if (!room || !roof) return null;

  const setRoom = (patch: Partial<Room>) => apply((p) => ({ ...p, room: { ...p.room!, ...patch } }));
  const resize = (patch: Partial<Room>) =>
    apply((p) => {
      const next = { ...p.room!, ...patch };
      // The grid follows the dimensions; the luminaires stay, so the calculation is honest.
      return {
        ...p,
        room: next,
        field: p.field && { ...p.field, width: next.length, height: next.width },
        grids: p.grids.map((g) => ({
          ...g,
          width: next.length,
          height: next.width,
          center: [0, 0, next.plane],
        })),
      };
    });

  const setRoof = (patch: Partial<typeof roof>) => setRoom({ roof: { ...roof, ...patch } });
  const spread = () => {
    if (!type) return;
    apply((p) => placeLuminaires(p, p.room!, { cols, rows, height, type, tilt: 0, follow: follow && pitched }));
    // Keep what was just placed in the fields, so the next step starts from it.
    setPlace({ cols, rows, height });
    setPick(type.id);
  };

  return (
    <section className="card">
      <h3>
        <Rows3 size={15} /> Помещение
      </h3>
      <div className="grid-2">
        <NumberField label="Длина" value={room.length} min={2} max={200} step={0.5} digits={1} onCommit={(v) => resize({ length: v })} />
        <NumberField label="Ширина" value={room.width} min={2} max={200} step={0.5} digits={1} onCommit={(v) => resize({ width: v })} />
        <NumberField label="Высота" value={room.height} min={2} max={30} step={0.1} digits={1} onCommit={(v) => resize({ height: v })} />
        <NumberField label="РП, м" value={room.plane} min={0} max={2} step={0.1} digits={2} onCommit={(v) => resize({ plane: v })} />
      </div>
      <h4 className="sub">Крыша</h4>
      <div className="row">
        <label className="field grow">
          <span>Тип</span>
          <select
            value={roof.kind}
            aria-label="Тип крыши"
            onChange={(e) => {
              const kind = e.target.value as RoofKind;
              // A new roof starts with a sensible pitch, so the picture changes at once.
              setRoof({ kind, rise: kind === 'flat' ? 0 : Math.max(0.6, roof.rise || Math.round(slopeStart(kind))) });
            }}
          >
            {ROOFS.map((r) => (
              <option key={r.id} value={r.id} title={r.hint}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        {pitched && (
          <NumberField label="Подъём, м" value={roof.rise} min={0.2} max={20} step={0.1} digits={1} onCommit={(v) => setRoof({ rise: v })} />
        )}
      </div>
      {pitched && (
        <>
          <div className="row">
            <NumberField
              label="Уклон, °"
              value={Math.round(roofAngle(room))}
              min={1}
              max={70}
              step={1}
              digits={0}
              onCommit={(deg) => setRoof({ rise: Math.round(riseForAngle(room, deg) * 100) / 100 })}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={(roof.ridge ?? 'x') === 'x'}
                onChange={(e) => setRoof({ ridge: e.target.checked ? 'x' : 'y' })}
              />
              конёк вдоль длины
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
            подвешивать светильники по скату
          </label>
          <p className="muted small">
            {roofLabel(room)}. Средняя высота {fmt(meanHeight(room), 1)} м; отражённый свет считается
            по скатам, форма пятен — нет.
          </p>
          {aboveRoof > 0 && (
            <p className="advice">
              {aboveRoof} св. выше новой крыши — нажмите «Расставить», чтобы повесить их заново.
            </p>
          )}
        </>
      )}

      <div className="grid-2">
        <NumberField label="ρ пот., %" value={room.ceiling * 100} min={0} max={90} step={5} digits={0} onCommit={(v) => setRoom({ ceiling: v / 100 })} />
        <NumberField label="ρ стен, %" value={room.walls * 100} min={0} max={90} step={5} digits={0} onCommit={(v) => setRoom({ walls: v / 100 })} />
        <NumberField label="ρ пола, %" value={room.floor * 100} min={0} max={90} step={5} digits={0} onCommit={(v) => setRoom({ floor: v / 100 })} />
        <div className="metric">
          <span>Индекс помещения</span>
          <b>{fmt(roomIndex(room, mountHeight(project, room)), 2)}</b>
        </div>
        {pitched && (
          <div className="metric" title="Средняя высота потолка: по ней считаются индекс и объём">
            <span>Средняя высота</span>
            <b>{fmt(meanHeight(room), 1)} м</b>
          </div>
        )}
      </div>
      {!ROOM_STANDARDS.some((s) => s.id === standard) && (
        <p className="muted small">
          Норма выбирается ниже, в «Проверке по норме»; для помещения подойдут «Помещения: …» —
          они стоят первыми в списке.
        </p>
      )}

      {figures?.judged?.basis === 'direct' && figures.direct && (
        <p className="muted small">
          Равномерность U0 <b className="strong">{fmt(figures.judged.u0, 2)}</b> — по прямому свету, по ней и вердикт
          нормы; {fmt(figures.eh.u0, 2)} — с отражённым (справочно). Отражённая добавка одна на все точки, поэтому она
          поднимает Eмин и завышает равномерность: проверять по ней нельзя.
        </p>
      )}

      <h4 className="sub">Свет и его источники</h4>
      <div className="metrics">
        <div className="metric">
          <span>Отражённый свет, лк</span>
          <b>{light ? formatLux(light.indirect) : '—'}</b>
        </div>
        <div className="metric">
          <span>На пол прямой</span>
          <b>{light ? `${formatLux(light.floor)} лк` : '—'}</b>
        </div>
        <div className="metric">
          <span>На стены</span>
          <b>{light ? `${formatLux(light.walls)} лк` : '—'}</b>
        </div>
        <div className="metric">
          <span>На потолок</span>
          <b>{light ? `${formatLux(light.ceiling)} лк` : '—'}</b>
        </div>
        <div className="metric">
          <span>На пол / поток</span>
          <b>{light ? `${fmt(light.utilization * 100, 0)} %` : '—'}</b>
        </div>
        <div
          className="metric"
          title={
            ugr
              ? `Хуже всего — ${ugr.at[0].toFixed(1).replace('.', ',')}; ${ugr.at[1].toFixed(1).replace('.', ',')} м, фон ${fmt(ugr.background, 1)} кд/м²`
              : 'Нужны светильники'
          }
        >
          <span>Ослеплённость UGR</span>
          <b>
            {ugr ? fmt(ugr.max) : '—'}
            {ugr && standardById(standard)?.ugr !== undefined && <small> / {standardById(standard)!.ugr}</small>}
          </b>
        </div>
      </div>
      <More title="Отражённый свет и UGR">
        <p>
          Отражённый свет — средняя по помещению величина: поток, попавший на стены, потолок и пол,
          распределяется по всем поверхностям и суммируется рядом отражений. Форма пятен отражённого
          света и мебель не моделируются.
        </p>
        <p>
          UGR считается по CIE 117 для наблюдателя с глазом на 1,2 м: у каждой стены лицом внутрь и в
          середине помещения; в карточке — худшее из положений. Чем меньше светящая площадь
          светильника и чем выше его яркость, тем больше UGR. Предел берётся из нормы помещения
          (офис 19, чертёжный зал 16, коридор 25). С DIALux значение не сверялось.
        </p>
      </More>

      <h4 className="sub">
        <Grid2x2 size={14} /> Светильники
      </h4>
      <div className="row spread">
        <span className="muted small">
          {placed ? `${placed} шт. · ${fmt(power, 1)} кВт` : 'ни одного'}
          {type ? ` · ${type.name}` : ''}
        </span>
        {placed > 0 && (
          <button className="icon" title="Убрать все светильники" onClick={() => apply((p) => ({ ...p, lums: [] }))}>
            <Trash2 size={14} />
          </button>
        )}
      </div>
      <select value={type?.id ?? ''} onChange={(e) => setPick(e.target.value)} aria-label="Светильник помещения">
        <option value="">— выберите светильник —</option>
        {project.types.length > 0 && (
          <optgroup label="Из проекта">
            {project.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} — {Math.round(t.flux).toLocaleString('ru-RU')} лм
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Типовые (расчётная модель, не товар)">
          {TYPICAL.filter((t) => !project.types.some((p) => p.id === t.id)).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} — {Math.round(t.flux).toLocaleString('ru-RU')} лм
            </option>
          ))}
        </optgroup>
      </select>
      <div className="grid-2">
        <NumberField label="Рядов" value={rows} min={1} max={40} step={1} digits={0} onCommit={(v) => setPlace({ cols, rows: v, height })} />
        <NumberField label="В ряду" value={cols} min={1} max={40} step={1} digits={0} onCommit={(v) => setPlace({ cols: v, rows, height })} />
        <NumberField label="Подвес, м" value={height} min={1} max={30} step={0.1} digits={2} onCommit={(v) => setPlace({ cols, rows, height: v })} />
        <button className="primary" onClick={spread} disabled={!type}>
          <Lightbulb size={15} /> Расставить
        </button>
      </div>
      {need && placed > 0 && typeof filled === 'number' && filled > need.avg * 1.4 && (
        <p className="advice">
          Сейчас {formatLux(filled)} лк — больше нормы в {fmt(filled / need.avg, 1)} раза. Хватит примерно{' '}
          {Math.max(1, Math.round((placed * need.avg) / filled))} шт. вместо {placed}.
        </p>
      )}
      <p className="muted small">
        Светильники ставятся рядами, потоком вниз; тип берётся последний из применённых. Дальше
        каждый можно сдвинуть и наклонить в панели «Мачты» — там они показаны по одному.
      </p>
    </section>
  );
}
