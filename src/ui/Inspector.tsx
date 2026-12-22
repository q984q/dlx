import { useRef, useState, type ReactNode } from 'react';
import { aimAngles, MAX_TILT } from '../core/angles';
import { advice, mastLayout, wishHeight } from '../core/advice';
import { zoneOf } from '../core/zones';
import { FIFA_GRID_ID } from '../core/lighting';
import { CUSTOM_ID, normFamilies, normNeeds, normTitle } from '../core/norms';
import { summarize, type Photometry } from '../core/photometry';
import { activeGrid, luminaireFlux, typeOf, type Project } from '../core/project';
import { FENCE_SIDES, fenceOf } from '../core/fence';
import { gridFor, sportOf } from '../core/sports';
import { STANDS_DEFAULT, standDepth, standHeight } from '../core/stands';
import { SPILL_ZONES, SPILL_ZONE_IDS, spillZoneOf, type SpillZone } from '../core/spill';
import { groupOn, TOOL_GROUPS, TOOL_IDS, toolsAll, toolsOff } from '../core/tools';
import { calibratedScale, fitUnderlay, fromDrawing, scaleAbout, toDrawing, underlayDistance, underlayWidth } from '../core/underlay';
import { readPlanImage } from '../plan/underlay-file';
import { mastTwins } from '../core/symmetry';
import {
  addMast,
  autoFix,
  bringToNorm,
  rebuildLayout,
  deleteSelected,
  editGrid,
  gridLocked,
  moveMast,
  movesFor,
  openFiles,
  removeType,
  setAim,
  setCustom,
  setGrid,
  setLampCount,
  setLampFlux,
  setLampType,
  setMaintenance,
  setPitch,
  setDaylightZone,
  setHeightLocked,
  setReflect,
  setEvZ,
  setFence,
  setHall,
  setHallOn,
  setCoords,
  setNorm,
  setSport,
  setSpillZone,
  setStands,
  toggleTool,
  enableAllTools,
  disableAllTools,
  setToolsGroup,
  setSymmetric,
  setUnderlay,
  saveVariant,
  removeVariant,
  renameVariant,
  notify,
} from '../state/actions';
import { endGesture, setState, useOutcome, useStore } from '../state/store';
import { BeamChart } from './BeamChart';
import { lamps, masts, num, plural, short } from './format';
import { Icon } from './Icon';
import { NumberField } from './NumberField';
import { SportPicker } from './SportPicker';
import { HALL_SHARE, KEO_ZONE } from '../core/daylight';
import { defaultWindows, hallOf, MIN_HALL, MOUNTS } from '../core/hall';
import { STATUS_TEXT, tilesOf } from './Scoreboard';
import { useCollapsed } from './sections';

export function Inspector() {
  const project = useStore((s) => s.project)!;
  const selection = useStore((s) => s.selection);
  const busy = useStore((s) => s.aiming !== null);
  return (
    <aside className="inspector" aria-label="Свойства" inert={busy}>
      {selection.kind === 'lamps' ? (
        <LampPanel project={project} ids={selection.ids} />
      ) : selection.kind === 'mast' ? (
        <MastPanel project={project} id={selection.id} />
      ) : (
        <ProjectPanel project={project} />
      )}
    </aside>
  );
}

function Section({ id, title, action, children }: { id?: string; title: string; action?: ReactNode; children: ReactNode }) {
  const { collapsed, toggle } = useCollapsed(id ?? title);
  return (
    <section className={`panel${collapsed ? ' is-collapsed' : ''}`}>
      <header>
        <h2>
          <button
            className="section-toggle"
            aria-expanded={!collapsed}
            onClick={toggle}
            title={collapsed ? 'Развернуть раздел' : 'Свернуть раздел'}
          >
            <Icon name="chevron" size={15} />
            <span>{title}</span>
          </button>
        </h2>
        {action}
      </header>
      {!collapsed && children}
    </section>
  );
}

const clear = () => setState({ selection: { kind: 'none' } });

function PanelHead({ title, note }: { title: string; note?: string }) {
  return (
    <div className="panel-head">
      <button className="icon-button" onClick={clear} aria-label="К свойствам проекта" title="К свойствам проекта (Esc)">
        <Icon name="back" />
      </button>
      <div>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </div>
    </div>
  );
}

function Symmetry({ project, linked }: { project: Project; linked: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={project.symmetric} onChange={(e) => setSymmetric(e.currentTarget.checked)} />
      <span>
        Повторять на зеркальных мачтах
        <small>{linked}</small>
      </span>
    </label>
  );
}

/* ---------- проект ---------- */

function ProjectPanel({ project }: { project: Project }) {
  const { norm, results, criteria } = useOutcome()!;
  const tools = useStore((s) => s.tools);
  const { pitch } = project;
  const aiming = useStore((s) => s.aiming) !== null;
  const sport = sportOf(project);
  const hall = hallOf(project);
  const notes = advice(project, norm, results, criteria);
  const wish = wishHeight(project, norm);
  const tallest = Math.max(...project.masts.map((m) => m.h));
  const locked = !!project.heightLocked;
  const lift = !locked && tallest + 0.5 < wish;
  const corners = mastLayout(project) === 'corners';
  const verticalOk = !criteria.some((c) => c.group === 'Вертикальная освещённость' && c.status === 'fail');
  const step = locked
    ? `Мачты остаются ${short(tallest, 0)} м: программа переберёт прицелы и число прожекторов и оставит лучший вариант — сама остановится, когда требования сойдутся или улучшать станет нечего.`
    : lift
      ? `Мачты поднимутся с ${short(tallest, 0)} до ${short(wish, 0)} м, потом подберутся прицелы и число прожекторов; если вертикаль или ровность наводкой не добрать, программа сама переставит мачты в раскладку с опорами за воротами.`
      : 'Мачты уже на расчётной высоте: программа подберёт прицелы, доберёт или снимет свет и сама переберёт раскладки, если вертикаль не выходит.';
  return (
    <>
      <ToolsSection />
      <NormSection project={project} />
      <Section title="Рекомендации">
        <ul className="advice-compact">
          {notes.slice(0, 3).map((a) => (
            <li key={a.id} className={`is-${a.tone}`}>
              <strong>{a.title}</strong>
              <span>{a.body}</span>
            </li>
          ))}
        </ul>
        {notes.length > 3 && <p className="note">Ещё {notes.length - 3} — в отчёте, раздел «Рекомендации».</p>}
        <button className="button is-primary" onClick={() => void autoFix()} disabled={aiming}>
          <Icon name="target" />
          Исправить всё автоматически
        </button>
        <p className="note">{step}</p>
        <button className="button is-small" onClick={() => void bringToNorm()} disabled={aiming}>
          {locked ? 'Только наводка и свет' : lift ? `Поднять мачты до ${short(wish, 0)} м` : 'Только наводка и свет'}
        </button>
        {corners && !verticalOk && !locked && (
          <>
            <div className="pair">
              <button className="button" onClick={() => void rebuildLayout('sides6')} disabled={aiming}>
                <Icon name="target" />6 вдоль бровок
              </button>
              <button className="button" onClick={() => void rebuildLayout('mixed8')} disabled={aiming}>
                <Icon name="target" />4 по углам + 4 вдоль
              </button>
            </div>
            <p className="note">
              Вертикальные плоскости ({norm.ev?.avg ? `Eв от ${short(norm.ev.avg, 0)} лк` : 'вертикаль'}) с угловых мачт не добрать: поперёк поля
              светят только мачты вдоль бровок. Прожекторы поделятся поровну, прицелы подберёт наводка.
            </p>
          </>
        )}
      </Section>
      <Section id="field" title={sport.place === 'hall' ? 'Площадка и зал' : 'Поле и площадка'}>
        <SportPicker value={sport.id} onChange={setSport} />
        <p className="note">
          {sport.place === 'hall' ? 'Зал: ' : 'Открытая площадка: '}
          по линиям {short(sport.pa.l, 2)} × {short(sport.pa.w, 2)} м
          {sport.ta ? `, с зоной безопасности ${short(sport.ta.l, 2)} × ${short(sport.ta.w, 2)} м` : ''}
          . Сетка расчёта — {gridFor(sport).nx} × {gridFor(sport).ny} точек. Мачты при смене вида остаются на месте.
        </p>
        <div className="fields">
          <NumberField label="Длина" unit="м" min={10} max={200} step={1} value={pitch.l} onChange={(v) => setPitch(v, pitch.w)} />
          <NumberField label="Ширина" unit="м" min={5} max={150} step={1} value={pitch.w} onChange={(v) => setPitch(pitch.l, v)} />
          <NumberField
            label="Коэф. эксплуатации"
            min={0.3}
            max={1}
            step={0.01}
            value={project.maintenance}
            onChange={setMaintenance}
          />
        </div>
        <p className="note">Какая доля света останется к концу срока между чистками. FIFA и УЕФА берут 0,9 для светодиодов.</p>
        {hall ? (
          <div className="hall-box">
            <div className="fields">
              <NumberField
                label="Высота зала"
                unit="м"
                min={MIN_HALL}
                max={40}
                step={0.5}
                value={hall.h}
                onChange={(h) => setHall({ h })}
              />
              {hall.kind === 'dome' ? (
                <NumberField
                  label="Стена у свода"
                  unit="м"
                  min={0}
                  max={Math.max(1, hall.h - 1)}
                  step={0.5}
                  value={hall.wall ?? 2}
                  onChange={(wall) => setHall({ wall })}
                />
              ) : null}
            </div>
            <div className="chips" role="group" aria-label="Форма перекрытия">
              <button aria-pressed={hall.kind === 'flat'} onClick={() => setHall({ kind: 'flat' })} title="Обычный зал: стены и плоский потолок">
                Зал
              </button>
              <button aria-pressed={hall.kind === 'dome'} onClick={() => setHall({ kind: 'dome' })} title="Надувной свод: стена и круговой купол над площадкой">
                Купол
              </button>
            </div>
            <div className="chips" role="group" aria-label="Крепление прожекторов">
              {MOUNTS.map((m) => (
                <button key={m.id} aria-pressed={hall.mount === m.id} onClick={() => setHall({ mount: m.id })} title={m.hint}>
                  {m.name}
                </button>
              ))}
            </div>
            <p className="note">
              Трибуны и ограда к залу не относятся: раздел «Трибуны и ограда» скрыт, стены и перекрытие рисуются по помещению.
            </p>
            <p className="note">
              {hall.mount === 'mast'
                ? 'Опоры стоят на полу: так делают высокие залы и арены.'
                : hall.mount === 'wall'
                  ? 'Кронштейны на стенах: обычная схема верхнебокового света для зала 8 м и ниже. Мачт нет.'
                  : 'Подвесы к перекрытию: прожекторы висят рядами над площадкой, мачт нет.'}{' '}
              Высота подвеса — {short(Math.max(3, hall.h - 1.5), 1)} м при зале {short(hall.h, 1)} м.
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={!!hall.windows}
                onChange={(e) => setHall({ windows: e.currentTarget.checked ? defaultWindows() : undefined })}
              />
              <span>
                В зале есть окна
                <small>Ленты остекления видно в 3D и на плане. По ним же оценивается дневной свет: КЕО методом раздельного потока, без солнца и затенения соседями.</small>
              </span>
            </label>
            {hall.windows ? (
              <>
                <div className="chips" role="group" aria-label="Стены с окнами">
                  {FENCE_SIDES.map((side) => (
                    <button
                      key={side.id}
                      aria-pressed={hall.windows!.sides[side.id]}
                      onClick={() =>
                        setHall({
                          windows: { ...hall.windows!, sides: { ...hall.windows!.sides, [side.id]: !hall.windows!.sides[side.id] } },
                        })
                      }
                    >
                      {side.name}
                    </button>
                  ))}
                </div>
                <div className="chips" role="group" aria-label="Пояс светового климата">
                  {['1', '2', '3'].map((z, i) => (
                    <button
                      key={z}
                      aria-pressed={(project.daylightZone ?? '3') === z}
                      onClick={() => setDaylightZone(z)}
                      title={`Пояс светового климата ${['I', 'II', 'III'][i]}: требуемый КЕО для зала ${(KEO_ZONE[z]! * HALL_SHARE).toFixed(2).replace('.', ',')} %`}
                    >
                      {['I', 'II', 'III'][i]}
                    </button>
                  ))}
                </div>
                <div className="fields">
                  <NumberField
                    label="Низ окна"
                    unit="м"
                    min={0}
                    max={Math.max(1, hall.h - 1)}
                    step={0.1}
                    value={hall.windows.sill}
                    onChange={(sill) => setHall({ windows: { ...hall.windows!, sill } })}
                  />
                  <NumberField
                    label="Верх окна"
                    unit="м"
                    min={0.5}
                    max={hall.h}
                    step={0.1}
                    value={hall.windows.top}
                    onChange={(top) => setHall({ windows: { ...hall.windows!, top } })}
                  />
                </div>
              </>
            ) : null}
            <label className="check">
              <input type="checkbox" checked={!!project.reflect} onChange={(e) => setReflect(e.currentTarget.checked)} />
              <span>
                Учитывать переотражённый свет
                <small>
                  Пол, стены и свод возвращают часть потока: добавка Φ·ρ/(A·(1 − ρ)) равномерно по площадке, коэффициенты отражения 0,2 / 0,5 / 0,7.
                  Это оценка, а не трассировка лучей: добавка одинаковая, тени и блики от отражений не считаются.
                </small>
              </span>
            </label>
          </div>
        ) : (
          <label className="check">
            <input type="checkbox" checked={!!project.hall} onChange={(e) => setHallOn(e.currentTarget.checked)} />
            <span>
              Над площадкой есть здание: зал или купол
              <small>Стены и перекрытие ограничат высоту подвеса, прожекторы можно ставить на стены и свод. Дневной свет не считается.</small>
            </span>
          </label>
        )}
        <label className="check">
          <input type="checkbox" checked={!!project.heightLocked} onChange={(e) => setHeightLocked(e.currentTarget.checked)} />
          <span>
            Установка уже построена, высота мачт зафиксирована
            <small>Советы и доводка перестанут предлагать подъём и перестановку мачт: останутся прицелы, число и тип прожекторов.</small>
          </span>
        </label>
      </Section>
      {tools.spill && sport.place === 'outdoor' && (
        <Section title="Засветка за участком">
          <label className="row">
            <span>Зона окружения</span>
            <select
              className="select"
              aria-label="Зона окружения по CIE 150"
              value={spillZoneOf(project)}
              onChange={(e) => setSpillZone(e.currentTarget.value as SpillZone)}
            >
              {SPILL_ZONE_IDS.map((id) => (
                <option key={id} value={id}>
                  {id}: до {SPILL_ZONES[id].limit} лк — {SPILL_ZONES[id].where}
                </option>
              ))}
            </select>
          </label>
          <p className="note">
            Свет, уходящий за границу участка, проверяется по CIE 150: E1 — 2 лк, E2 — 5, E3 — 10, E4 — 25 лк. Считается горизонтальная
            освещённость на земле в полосах 5, 10, 20 и 30 м от границы.
          </p>
        </Section>
      )}
      {/* Трибуны и ограда — атрибуты открытой площадки: в зале их заменяют стены. */}
      {(tools.stands || tools.fence) && !hall && <BarrierSection project={project} />}
      {tools.variants && <VariantsSection project={project} />}
      {tools.underlay && <UnderlaySection project={project} />}
      {tools.grid && <GridSection project={project} />}
      {tools.masts && <MastList project={project} />}
      {tools.types && <TypeList project={project} />}
    </>
  );
}

/**
 * Панель инструментов: разделы свойств по категориям. Выключенный инструмент убирает свой
 * раздел из панели, но ничего не стирает — настройки остаются в проекте.
 */
function ToolsSection() {
  const tools = useStore((s) => s.tools);
  const off = toolsOff(tools);
  const hidden = TOOL_IDS.filter((id) => !tools[id])
    .map((id) => TOOL_GROUPS.flatMap((g) => g.tools).find((t) => t.id === id)?.name ?? id);
  const all = toolsAll(tools);
  return (
    <Section
      id="tools"
      title="Инструменты"
      action={
        <button
          className="button is-small"
          onClick={() => (all ? disableAllTools() : enableAllTools())}
          title={all ? 'Скрыть все разделы: останутся норма, советы и поле' : 'Вернуть все разделы панели'}
        >
          {all ? 'Скрыть всё' : 'Включить всё'}
        </button>
      }
    >
      <p className="note">
        {all
          ? 'Все разделы на виду. Щёлкните по категории, чтобы убрать всю группу, или по разделу — по одному.'
          : `Скрыто ${off} из ${TOOL_IDS.length}: ${hidden.join(', ')}. Настройки в проекте сохранены.`}
      </p>
      <div className="tools">
        {TOOL_GROUPS.map((group) => {
          const on = groupOn(tools, group);
          const whole = on === group.tools.length;
          return (
            <div className="tools-group" key={group.id}>
              <button
                className={`tools-group-name${whole ? ' is-on' : on ? ' is-part' : ''}`}
                onClick={() => setToolsGroup(group.id, !whole)}
                title={whole ? `Скрыть категорию «${group.name}»` : `Включить всю категорию «${group.name}»`}
              >
                {group.name}
                <small>
                  {on}/{group.tools.length}
                </small>
              </button>
              <div className="chips is-presets" role="group" aria-label={group.name}>
                {group.tools.map((tool) => (
                  <button
                    key={tool.id}
                    aria-pressed={tools[tool.id]}
                    title={tool.hint}
                    onClick={() => toggleTool(tool.id)}
                  >
                    {tool.name}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/**
 * Норма: что требуется от класса, что уже есть по расчёту и как сменить класс без выпадающего
 * списка — кнопками по семействам, с числом люксов на каждой.
 */
function NormSection({ project }: { project: Project }) {
  const outcome = useOutcome()!;
  const { norm } = outcome;
  const sport = sportOf(project);
  const [pick, setPick] = useState(false);
  const [allNeeds, setAllNeeds] = useState(false);
  const tiles = tilesOf(outcome).filter((t) => t.limit !== '');
  // На виду — четыре главных числа; остальное (перепады, все четыре плоскости) по щелчку.
  const main = tiles.filter((t) => t.id === 'avg' || t.id === 'u2' || t.id === 'gr' || t.label === 'Eв ср');
  const shown = allNeeds ? tiles : main;
  const failed = tiles.filter((t) => t.status === 'fail').length;
  return (
    <Section
      id="norm"
      title="Норма"
      action={
        <button className="button is-small" aria-expanded={pick} onClick={() => setPick((v) => !v)}>
          {pick ? 'Готово' : 'Сменить класс'}
        </button>
      }
    >
      <div className="norm-head">
        <strong>{normTitle(norm)}</strong>
        <span>{norm.scope}</span>
      </div>
      {pick && <NormPicker sport={sport.id} value={norm.id} onChange={setNorm} />}
      <ul className="needs-list" aria-label="Требования класса и текущие значения">
        {shown.map((t) => (
          <li key={t.id} className={`is-${t.status}`} title={`${t.hint}: ${STATUS_TEXT[t.status]}`}>
            <span className="need-name">{t.label}</span>
            <span className="need-value">
              {t.value}
              {t.unit && <small>{t.unit}</small>}
            </span>
            <span className="need-limit">{t.limit}</span>
          </li>
        ))}
      </ul>
      {tiles.length > shown.length && (
        <button className="button is-small needs-more" onClick={() => setAllNeeds(true)}>
          Ещё {plural(tiles.length - shown.length, 'требование', 'требования', 'требований')}
        </button>
      )}
      {allNeeds && tiles.length > main.length && (
        <button className="button is-small needs-more" onClick={() => setAllNeeds(false)}>
          Только главное
        </button>
      )}
      <p className="note">
        {failed === 0
          ? 'Все требования класса выполнены.'
          : `Не выполнено ${failed} из ${tiles.length} — что с этим делать, ниже в «Рекомендациях».`}
      </p>
      {norm.id === CUSTOM_ID ? <CustomNorm project={project} /> : null}
      {norm.note && <p className="note">{norm.note}</p>}
      {norm.url && (
        <p className="note">
          <a href={norm.url} target="_blank" rel="noreferrer">
            {norm.source}
          </a>
        </p>
      )}
    </Section>
  );
}

/** Выбор класса кнопками: семейство, класс и требуемая средняя освещённость — всё на виду. */
function NormPicker({ sport, value, onChange }: { sport: string; value: string; onChange: (id: string) => void }) {
  return (
    <div className="norm-grid">
      {normFamilies(sport).map(({ family, norms }) => (
        <div className="norm-family" key={family}>
          <span className="norm-family-name">{family}</span>
          <div className="chips is-presets" role="group" aria-label={family}>
            {norms.map((n) => (
              <button
                key={n.id}
                aria-pressed={n.id === value}
                title={`${n.scope}. ${normNeeds(n)}`}
                onClick={() => onChange(n.id)}
              >
                <span className="norm-name">{n.name}</span>
                {n.eh.avg || n.eh.min ? <small>{num(n.eh.avg ?? n.eh.min ?? 0, 0)} лк</small> : null}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="norm-family">
        <span className="norm-family-name">Техзадание</span>
        <div className="chips is-presets">
          <button aria-pressed={value === CUSTOM_ID} onClick={() => onChange(CUSTOM_ID)} title="Свои требования: значения задаёте вы">
            Свои требования
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Трибуны и ограда: всё, что стоит вокруг поля и влияет на свет и на расстановку опор.
 * Трибуны дают тень всегда, ограда — только если отмечена глухой.
 */
function BarrierSection({ project }: { project: Project }) {
  const tools = useStore((s) => s.tools);
  const fence = fenceOf(project);
  const stands = project.stands;
  const sideCount = FENCE_SIDES.filter((x) => fence.sides[x.id]).length;
  const height = stands ? standHeight(stands) : 0;
  const depth = stands ? standDepth(stands) : 0;
  const setRise = (rise: number) => stands && setStands({ ...stands, rise: Math.round(rise * 1000) / 1000 });
  const oddRise = stands ? stands.rise > 0.8 || stands.rise < 0.2 : false;
  const title = tools.stands && tools.fence ? 'Трибуны и ограда' : tools.stands ? 'Трибуны' : 'Ограда';
  return (
    <Section title={title}>
      {tools.stands && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={!!stands}
              onChange={(e) => setStands(e.currentTarget.checked ? { ...STANDS_DEFAULT } : undefined)}
            />
            <span>
              Трибуны вдоль бровок
              <small>Затеняют поле и проверяются при расстановке опор: опора не должна стоять в трибуне.</small>
            </span>
          </label>
          {stands && (
            <>
              <div className="fields">
                <NumberField
                  label="Рядов"
                  min={2}
                  max={40}
                  digits={0}
                  value={stands.rows}
                  onChange={(rows) => setStands({ ...stands, rows: Math.round(rows) })}
                />
                <NumberField
                  label="Отступ"
                  unit="м"
                  min={5}
                  max={40}
                  step={0.5}
                  value={stands.gap}
                  onChange={(gap) => setStands({ ...stands, gap })}
                />
                {/* Высота и подъём — одно и то же: высота = ряды × подъём. Меняйте любое поле. */}
                <NumberField
                  label="Высота трибуны"
                  unit="м"
                  min={0.5}
                  max={40}
                  step={0.1}
                  value={height}
                  onChange={(h) => setRise(h / stands.rows)}
                />
                <NumberField label="Подъём ряда" unit="м" min={0.15} max={1.2} step={0.05} value={stands.rise} onChange={setRise} />
                <NumberField
                  label="Глубина ряда"
                  unit="м"
                  min={0.5}
                  max={1.4}
                  step={0.05}
                  value={stands.tread}
                  onChange={(tread) => setStands({ ...stands, tread })}
                />
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!stands.behindGoals}
                  onChange={(e) => setStands({ ...stands, behindGoals: e.currentTarget.checked })}
                />
                <span>
                  Ещё две трибуны за воротами
                  <small>Та же высота и глубина, отступ — от лицевой линии. Тень от них тоже входит в расчёт.</small>
                </span>
              </label>
              <p className={`note${oddRise ? ' is-warning' : ''}`}>
                {plural(stands.rows, 'ряд', 'ряда', 'рядов')} по {short(stands.tread, 2)} м: высота {short(height, 2)} м, глубина{' '}
                {short(depth, 1)} м, первый ряд в {short(stands.gap, 1)} м от бровки.
                {oddRise
                  ? ' Подъём ряда выше 0,8 м или ниже 0,2 м — так не строят: для такой высоты обычно берут другое число рядов.'
                  : ''}
              </p>
            </>
          )}
        </>
      )}
      {tools.fence && (
        <>
          <label className="check">
            <input type="checkbox" checked={fence.enabled} onChange={(e) => setFence({ enabled: e.currentTarget.checked })} />
            <span>
              Ограда по периметру
              <small>
                Высота {short(fence.height, 1)} м, отступ {short(fence.offset, 1)} м, сторон: {sideCount}.{' '}
                {fence.opaque ? 'Глухой забор: тень входит в расчёт.' : 'Сетка свет не держит.'}
              </small>
            </span>
          </label>
          {fence.enabled && (
            <>
              <div className="fields">
                <NumberField
                  label="Высота"
                  unit="м"
                  min={0.8}
                  max={6}
                  step={0.1}
                  value={fence.height}
                  onChange={(height) => setFence({ height })}
                />
                <NumberField
                  label="Отступ"
                  unit="м"
                  min={1}
                  max={20}
                  step={0.5}
                  value={fence.offset}
                  onChange={(offset) => setFence({ offset })}
                />
              </div>
              <div className="chips" role="group" aria-label="С каких сторон ограда">
                {FENCE_SIDES.map((side) => (
                  <button
                    key={side.id}
                    aria-pressed={fence.sides[side.id]}
                    onClick={() => setFence({ sides: { ...fence.sides, [side.id]: !fence.sides[side.id] } })}
                  >
                    {side.name}
                  </button>
                ))}
              </div>
              <label className="check">
                <input type="checkbox" checked={fence.opaque} onChange={(e) => setFence({ opaque: e.currentTarget.checked })} />
                <span>
                  Глухой забор вместо сетки
                  <small>Профлист или бетон держит свет: забор становится препятствием, и тень от него входит в расчёт.</small>
                </span>
              </label>
            </>
          )}
        </>
      )}
    </Section>
  );
}

/**
 * Варианты: снимки установки с показателями. Сравнение живёт в отчёте, здесь — только
 * сохранить, переименовать и удалить.
 */
function VariantsSection({ project }: { project: Project }) {
  const list = project.variants ?? [];
  return (
    <Section title="Варианты">
      <p className="note">
        Снимок установки с показателями: «четыре мачты по 20 м» и «шесть по 18» можно сравнить на одном листе отчёта.
      </p>
      <button className="button is-small" onClick={() => saveVariant()}>
        <Icon name="check" />
        Сохранить вариант
      </button>
      {list.length === 0 ? (
        <p className="note">Пока пусто. Сохраните нынешний расчёт, поменяйте установку и сохраните второй — разница будет видна в отчёте.</p>
      ) : (
        <ul className="variants">
          {list.map((v) => (
            <li key={v.id}>
              <input
                value={v.name}
                aria-label="Название варианта"
                onChange={(e) => renameVariant(v.id, e.currentTarget.value)}
                onBlur={() => endGesture()}
              />
              <span>
                {num(v.metrics.eh)} лк · GR {num(v.metrics.gr)} · {num(v.metrics.power / 1000, 1)} кВт
              </span>
              <button className="icon-button" onClick={() => removeVariant(v.id)} aria-label={`Удалить вариант «${v.name}»`}>
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && <p className="note">Сравнение вариантов — в отчёте, раздел «Варианты».</p>}
    </Section>
  );
}

/**
 * Подложка плана: чертёж участка под моделью. Масштаб задаётся калибровкой по двум точкам,
 * положение — протяжкой на плане, поворот и размер — числами в этом разделе.
 */
function UnderlaySection({ project }: { project: Project }) {
  const u = project.underlay;
  const tool = useStore((s) => s.underlayTool);
  const calib = useStore((s) => s.calib);
  const [real, setReal] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const image = await readPlanImage(file);
      setUnderlay(fitUnderlay(project, image));
      setState({ underlayTool: 'move', calib: [] });
      notify('Подложка загружена. Выставьте масштаб: «Калибровка» — две точки и известное расстояние.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось открыть файл');
    } finally {
      setBusy(false);
    }
  };

  const pair = calib.length === 2 ? (calib as [[number, number], [number, number]]) : null;
  const measured = pair ? underlayDistance(pair[0], pair[1]) : 0;
  const toggleTool = (next: 'move' | 'calibrate') =>
    setState({ underlayTool: tool === next ? 'off' : next, calib: [] });

  return (
    <Section title="Подложка плана">
      <p className="note">
        Растровый план участка под моделью: по нему ставят поле и мачты по факту. Виден на плане и на газоне в 3D. PDF и DXF
        сохраните картинкой PNG или JPG.
      </p>
      <label className={`button is-small${busy ? ' is-busy' : ''}`}>
        <Icon name="upload" />
        {u ? 'Заменить план' : 'Загрузить план'}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/*"
          hidden
          disabled={busy}
          onChange={(e) => {
            void load(e.currentTarget.files?.[0]);
            e.currentTarget.value = '';
          }}
        />
      </label>
      {error && <p className="note is-error">{error}</p>}
      {u ? (
        <>
          <label className="check">
            <input type="checkbox" checked={u.visible} onChange={(e) => setUnderlay({ ...u, visible: e.currentTarget.checked })} />
            <span>
              Показывать подложку
              <small>
                {Math.round(u.width)} × {Math.round(u.height)} пикселей, {(u.mPerPx * 1000).toFixed(1)} мм на пиксель
              </small>
            </span>
          </label>
          <div className="fields">
            <NumberField
              label="Ширина"
              unit="м"
              min={1}
              max={3000}
              value={underlayWidth(u)}
              onChange={(v) => setUnderlay({ ...u, mPerPx: v / u.width })}
            />
            <NumberField label="X" unit="м" min={-2000} max={2000} value={u.cx} onChange={(cx) => setUnderlay({ ...u, cx })} />
            <NumberField label="Y" unit="м" min={-2000} max={2000} value={u.cy} onChange={(cy) => setUnderlay({ ...u, cy })} />
            <NumberField
              label="Поворот"
              unit="°"
              min={-180}
              max={180}
              value={u.rotation}
              onChange={(rotation) => setUnderlay({ ...u, rotation })}
            />
            <NumberField
              label="Видимость"
              min={0.05}
              max={1}
              step={0.05}
              value={u.opacity}
              onChange={(opacity) => setUnderlay({ ...u, opacity })}
            />
          </div>
          <div className="pair">
            <button className="button is-small" aria-pressed={tool === 'move'} onClick={() => toggleTool('move')}>
              <Icon name="move" />
              Двигать по плану
            </button>
            <button className="button is-small" aria-pressed={tool === 'calibrate'} onClick={() => toggleTool('calibrate')}>
              <Icon name="target" />
              Калибровка
            </button>
          </div>
          {tool === 'calibrate' && (
            <p className="note">
              {calib.length === 0
                ? 'Щёлкните на плане две точки, расстояние между которыми известно, — например, углы разметки.'
                : calib.length === 1
                  ? 'Первая точка отмечена. Щёлкните вторую.'
                  : `Сейчас между точками ${short(measured, 1)} м. Впишите настоящее расстояние и нажмите «Применить».`}
            </p>
          )}
          {pair && (
            <>
              <div className="fields">
                <NumberField
                  label="Расстояние"
                  unit="м"
                  min={0.5}
                  max={500}
                  step={0.5}
                  value={real ?? Math.round(measured * 10) / 10}
                  onChange={setReal}
                />
              </div>
              <button
                className="button is-small is-primary"
                onClick={() => {
                  const scale = calibratedScale(u, pair[0], pair[1], real ?? measured);
                  setUnderlay(scaleAbout(u, pair[0], scale));
                  setState({ underlayTool: 'off', calib: [] });
                  setReal(null);
                  notify('Масштаб подложки выставлен по двум точкам.');
                }}
              >
                Применить
              </button>
            </>
          )}
          <button className="button is-small" onClick={() => {
            setUnderlay(undefined);
            setState({ underlayTool: 'off', calib: [] });
          }}>
            <Icon name="cross" />
            Убрать подложку
          </button>
        </>
      ) : null}
    </Section>
  );
}

/** Уровни, которые чаще всего пишут в техзадании заказчика. */
const PRESETS: { lux: number; u2: number; u1: number; note: string }[] = [
  { lux: 250, u2: 0.6, u1: 0.4, note: 'тренировки, любительские игры' },
  { lux: 500, u2: 0.7, u1: 0.5, note: 'игра, режим «игра» регламента КФФ' },
  { lux: 750, u2: 0.7, u1: 0.5, note: 'национальный чемпионат по пособию FIFA' },
  { lux: 1000, u2: 0.7, u1: 0.5, note: 'матчи с трансляцией, режим «игра» КФФ' },
  { lux: 1400, u2: 0.7, u1: 0.5, note: 'телетрансляция, категории 4 и 5 КФФ' },
];

function CustomNorm({ project }: { project: Project }) {
  const { custom } = project;
  const optional = { placeholder: 'не задано' };
  return (
    <>
    <div className="chips is-presets" role="group" aria-label="Готовые уровни из техзадания">
      {PRESETS.map((p) => (
        <button
          key={p.lux}
          aria-pressed={custom.avg === p.lux}
          title={p.note}
          onClick={() => setCustom({ avg: p.lux, u2: p.u2, u1: p.u1, gr: 50 })}
        >
          {p.lux} лк
        </button>
      ))}
    </div>
    <p className="note">
      250 лк — тренировки и любительские игры, 500 — игра (режим «игра» регламента КФФ), 750 — национальный чемпионат по пособию FIFA,
      1000–1400 — матчи с трансляцией. После выбора нажмите «Довести светом» — число прожекторов подберётся под цель.
    </p>
    <div className="fields">
      <NumberField {...optional} label="Eср от" unit="лк" min={1} max={5000} step={10} value={custom.avg} onChange={(avg) => setCustom({ avg })} onClear={() => setCustom({ avg: undefined })} />
      <NumberField {...optional} label="Eмин от" unit="лк" min={1} max={5000} step={10} value={custom.min} onChange={(min) => setCustom({ min })} onClear={() => setCustom({ min: undefined })} />
      <NumberField {...optional} label="Eмин/Eср от" min={0.05} max={1} step={0.05} value={custom.u2} onChange={(u2) => setCustom({ u2 })} onClear={() => setCustom({ u2: undefined })} />
      <NumberField {...optional} label="Eмин/Eмакс от" min={0.05} max={1} step={0.05} value={custom.u1} onChange={(u1) => setCustom({ u1 })} onClear={() => setCustom({ u1: undefined })} />
      <NumberField {...optional} label="GR до" min={20} max={90} step={1} value={custom.gr} onChange={(gr) => setCustom({ gr })} onClear={() => setCustom({ gr: undefined })} />
    </div>
    </>
  );
}

function GridSection({ project }: { project: Project }) {
  const locked = gridLocked(project);
  const grid = activeGrid(project);
  const { shown, results } = useOutcome()!;
  if (locked) {
    return (
      <Section title="Расчётная сетка">
        <p className="note">
          {shown.nx} × {shown.ny} точек по линиям поля, высота {short(shown.z)} м. Этого требует выбранная норма.
        </p>
        <EvHeight project={project} />
      </Section>
    );
  }
  return (
    <Section title="Расчётная сетка">
      {project.grids.length > 1 && (
        <select className="select" aria-label="Сетка" value={project.gridId === FIFA_GRID_ID ? grid.id : project.gridId} onChange={(e) => setGrid(e.currentTarget.value)}>
          {project.grids.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}, {short(g.rect.l)} × {short(g.rect.w)} м
            </option>
          ))}
        </select>
      )}
      <EvHeight project={project} />
      <div className="fields">
        <NumberField label="Точек вдоль" min={3} max={60} digits={0} value={grid.nx} onChange={(v) => editGrid(grid.id, { nx: Math.round(v) })} />
        <NumberField label="Точек поперёк" min={3} max={60} digits={0} value={grid.ny} onChange={(v) => editGrid(grid.id, { ny: Math.round(v) })} />
        <NumberField label="Высота" unit="м" min={0} max={3} step={0.1} value={grid.z} onChange={(z) => editGrid(grid.id, { z })} />
      </div>
      {grid.dialux && (
        <table className="compare">
          <thead>
            <tr>
              <th scope="col">лк</th>
              <th scope="col">Eср</th>
              <th scope="col">Eмин</th>
              <th scope="col">Eмакс</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Сейчас</th>
              <td>{num(results.main.avg, 1)}</td>
              <td>{num(results.main.min, 1)}</td>
              <td>{num(results.main.max, 1)}</td>
            </tr>
            <tr>
              <th scope="row">DIALux, из файла</th>
              <td>{num(grid.dialux.avg, 1)}</td>
              <td>{num(grid.dialux.min, 1)}</td>
              <td>{num(grid.dialux.max, 1)}</td>
            </tr>
          </tbody>
        </table>
      )}
    </Section>
  );
}

/**
 * Высота плоскостей вертикальной освещённости. FIFA и EN 12193 считают вертикаль на 1 м;
 * в проектах КФФ плоскости иногда задают на 1,5 м — тогда проверка и отчёт идут по ним.
 */
function EvHeight({ project }: { project: Project }) {
  const value = project.evZ ?? 1;
  return (
    <>
      <label className="row">
        <span>Плоскости Eв</span>
        <select
          className="select"
          aria-label="Высота плоскостей вертикальной освещённости"
          value={String(value)}
          onChange={(e) => setEvZ(Number(e.currentTarget.value))}
        >
          <option value="1">1 м — FIFA, EN 12193</option>
          <option value="1.5">1,5 м — если так задано проектом</option>
        </select>
      </label>
      <p className="note">
        Горизонталь всегда считается на 1 м над газоном. Высота вертикальных плоскостей пересчитывает Eв и проверку класса.
      </p>
    </>
  );
}

function MastList({ project }: { project: Project }) {
  const coords = useStore((s) => s.coords);
  const selection = useStore((s) => s.selection);
  const drawing = project.underlay && coords === 'drawing' ? project.underlay : null;
  const place = (id: string, h: number, x: number, y: number) => {
    if (drawing) {
      const world = fromDrawing(drawing, x, y);
      moveMast(id, world.x, world.y, h);
    } else {
      moveMast(id, x, y, h);
    }
  };
  return (
    <Section
      title={hallOf(project) ? 'Точки установки' : 'Мачты'}
      action={
        <button className="button is-small" onClick={addMast}>
          <Icon name="plus" size={15} />
          Добавить
        </button>
      }
    >
      {project.underlay && <CoordSwitch value={coords} onChange={setCoords} />}
      <p className="note">
        {drawing
          ? 'X и Y — метры от левого нижнего угла подложки вдоль её сторон: числа можно взять прямо с чертежа.'
          : 'X — вдоль длины поля, Y — поперёк; 0; 0 — центр поля. С подложкой координаты можно вводить с чертежа.'}
      </p>
      <div className="coord-table" role="table" aria-label="Координаты мачт">
        <div className="coord-row is-head" role="row">
          <span role="columnheader">{hallOf(project) ? 'Точка' : 'Мачта'}</span>
          <span role="columnheader">X, м</span>
          <span role="columnheader">Y, м</span>
          <span role="columnheader">Выс.</span>
          <span role="columnheader">шт.</span>
        </div>
        {project.masts.map((m) => {
          const shown = drawing ? toDrawing(drawing, m.x, m.y) : { x: m.x, y: m.y };
          const active = selection.kind === 'mast' && selection.id === m.id;
          return (
            <div className={`coord-row${active ? ' is-active' : ''}`} role="row" key={m.id}>
              <button
                className="coord-name"
                role="rowheader"
                onClick={() => setState({ selection: { kind: 'mast', id: m.id } })}
                title={`Открыть мачту ${m.name}`}
              >
                {m.name}
              </button>
              <NumberField
                compact={`X мачты ${m.name}`}
                min={-300}
                max={400}
                step={0.5}
                value={shown.x}
                onChange={(x) => place(m.id, m.h, x, shown.y)}
              />
              <NumberField
                compact={`Y мачты ${m.name}`}
                min={-300}
                max={400}
                step={0.5}
                value={shown.y}
                onChange={(y) => place(m.id, m.h, shown.x, y)}
              />
              <NumberField
                compact={`Высота мачты ${m.name}`}
                min={3}
                max={80}
                step={1}
                digits={1}
                value={m.h}
                onChange={(h) => place(m.id, h, shown.x, shown.y)}
              />
              <span className="coord-count">{project.luminaires.filter((l) => l.mastId === m.id).length}</span>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function TypeList({ project }: { project: Project }) {
  const input = useRef<HTMLInputElement>(null);
  const used = (t: Photometry) => project.luminaires.filter((l) => l.typeId === t.id).length;
  const sorted = [...project.types].sort((a, b) => used(b) - used(a));
  return (
    <Section
      title="Прожекторы"
      action={
        <button className="button is-small" onClick={() => input.current?.click()}>
          <Icon name="plus" size={15} />
          IES, LDT
        </button>
      }
    >
      <input
        ref={input}
        type="file"
        accept=".ies,.ldt"
        multiple
        hidden
        onChange={(e) => {
          if (e.currentTarget.files) void openFiles([...e.currentTarget.files]);
          e.currentTarget.value = '';
        }}
      />
      <ul className="types">
        {sorted.map((t) => (
          <li key={t.id}>
            <details>
              <summary>
                <strong>{t.name}</strong>
                <span>{used(t) ? `${used(t)} шт.` : 'не стоит'}</span>
              </summary>
              <TypeCard type={t} />
              {used(t) === 0 && (
                <button className="button is-small" onClick={() => removeType(t.id)}>
                  <Icon name="trash" size={15} />
                  Убрать из проекта
                </button>
              )}
            </details>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function TypeCard({ type }: { type: Photometry }) {
  const s = summarize(type);
  return (
    <div className="type-card">
      <BeamChart type={type} />
      <dl className="facts">
        <div>
          <dt>Мощность</dt>
          <dd>{num(type.power, type.power % 1 ? 1 : 0)} Вт</dd>
        </div>
        <div>
          <dt>Поток</dt>
          <dd>{num(type.flux)} лм</dd>
        </div>
        <div>
          <dt>Отдача</dt>
          <dd>{num(s.efficacy)} лм/Вт</dd>
        </div>
        <div>
          <dt>Луч по уровню 50 %</dt>
          <dd>
            {num(s.beam50[0])}° × {num(s.beam50[1])}°
          </dd>
        </div>
        <div>
          <dt>Сила света</dt>
          <dd>{num((s.peak * type.flux) / 1e6)} ккд</dd>
        </div>
      </dl>
    </div>
  );
}

/* ---------- мачта ---------- */

function MastPanel({ project, id }: { project: Project; id: string }) {
  const mast = project.masts.find((m) => m.id === id);
  const coords = useStore((s) => s.coords);
  if (!mast) return null;
  const own = project.luminaires.filter((l) => l.mastId === id);
  const twins = mastTwins(project, mast);
  const typeIds = new Set(own.map((l) => l.typeId));
  const power = own.reduce((sum, l) => sum + (typeOf(project, l)?.power ?? 0), 0);
  const { pitch } = project;
  // Координаты можно смотреть от центра поля и от угла подложки — так, как они подписаны на чертеже.
  const drawing = project.underlay && coords === 'drawing' ? project.underlay : null;
  const shown = drawing ? toDrawing(drawing, mast.x, mast.y) : { x: mast.x, y: mast.y };
  const place = (x: number, y: number) => {
    if (drawing) {
      const world = fromDrawing(drawing, x, y);
      moveMast(id, world.x, world.y, mast.h);
    } else {
      moveMast(id, x, y, mast.h);
    }
  };
  const toGoal = Math.abs(mast.x - pitch.cx) - pitch.l / 2;
  const toSide = Math.abs(mast.y - pitch.cy) - pitch.w / 2;
  const room = hallOf(project);
  return (
    <>
      <PanelHead
        title={room ? `Точка установки ${mast.name}` : `Мачта ${mast.name}`}
        note={`${lamps(own.length)}, ${num(power / 1000, 1)} кВт`}
      />
      <Section id="mast-place" title="Место">
        {project.underlay && <CoordSwitch value={coords} onChange={setCoords} />}
        <div className="fields">
          <NumberField label="X" unit="м" min={-300} max={400} step={0.5} value={shown.x} onChange={(x) => place(x, shown.y)} />
          <NumberField label="Y" unit="м" min={-300} max={400} step={0.5} value={shown.y} onChange={(y) => place(shown.x, y)} />
          <NumberField
            label={room ? 'Подвес' : 'Высота'}
            unit="м"
            min={3}
            max={room ? Math.max(3.5, room.h) : 80}
            step={room ? 0.5 : 1}
            value={mast.h}
            onChange={(h) => moveMast(id, mast.x, mast.y, h)}
          />
        </div>
        <p className="note">
          {drawing
            ? 'X и Y — метры от левого нижнего угла подложки вдоль её сторон, как на чертеже.'
            : 'X — вдоль длины поля, Y — поперёк; 0; 0 — центр поля.'}{' '}
          {room
            ? `Высота подвеса ограничена перекрытием: ${short(Math.max(3, room.h - 0.4), 1)} м при зале ${short(room.h, 1)} м. Точка не выходит за стены.`
            : toGoal >= 0 && toSide >= 0
              ? `От лицевой линии ${short(toGoal, 1)} м, от боковой ${short(toSide, 1)} м.`
              : 'Мачта стоит над полем — опоры выносят за линии.'}{' '}
          Стрелки двигают на 0,5 м, с Shift — на 5 м.
        </p>
        <Symmetry
          project={project}
          linked={twins.length ? `Зеркально стоят ${twins.map((t) => t.mast.name).join(', ')}` : 'Зеркальных мачт нет'}
        />
      </Section>
      <Section id="mast-lamps" title="Прожекторы">
        <div className="fields">
          <NumberField label="Количество" min={1} max={200} digits={0} value={own.length} onChange={(v) => setLampCount(id, Math.round(v))} />
        </div>
        <TypeSelect project={project} value={typeIds.size === 1 ? [...typeIds][0]! : ''} onChange={(t) => setLampType(own.map((l) => l.id), t)} />
        <ul className="rows is-lamps">
          {own.map((l, i) => (
            <li key={l.id}>
              <button onClick={() => setState({ selection: { kind: 'lamps', ids: [l.id] } })}>
                <strong>{i + 1}</strong>
                <span>
                  {short(l.aim[0], 1)}; {short(l.aim[1], 1)}
                </span>
                <Tilt value={aimAngles(l).tilt} />
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <button className="button is-danger" onClick={deleteSelected} disabled={project.masts.length === 1}>
        <Icon name="trash" />
        {project.symmetric && twins.length ? `Удалить ${masts(twins.length + 1)}` : 'Удалить мачту'}
      </button>
    </>
  );
}

/** Переключатель системы координат: от центра поля или от угла подложки. */
function CoordSwitch({ value, onChange }: { value: 'model' | 'drawing'; onChange: (v: 'model' | 'drawing') => void }) {
  return (
    <div className="chips" role="group" aria-label="Система координат">
      <button aria-pressed={value === 'model'} onClick={() => onChange('model')}>
        От центра поля
      </button>
      <button aria-pressed={value === 'drawing'} onClick={() => onChange('drawing')}>
        От угла чертежа
      </button>
    </div>
  );
}

const Tilt = ({ value }: { value: number }) => (
  <span className={value > MAX_TILT ? 'is-steep' : undefined} title={value > MAX_TILT ? 'Положе 70° от вертикали: может слепить игроков' : 'Угол от вертикали'}>
    {num(value, 1)}°
  </span>
);

function TypeSelect({ project, value, onChange }: { project: Project; value: string; onChange: (id: string) => void }) {
  return (
    <select className="select" aria-label="Тип прожектора" value={value} onChange={(e) => onChange(e.currentTarget.value)}>
      {!value && <option value="">Разные типы</option>}
      {project.types.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}, {num(t.flux)} лм
        </option>
      ))}
    </select>
  );
}

/* ---------- прожекторы ---------- */

function LampPanel({ project, ids }: { project: Project; ids: string[] }) {
  const chosen = project.luminaires.filter((l) => ids.includes(l.id));
  const first = chosen[0];
  if (!first) return null;
  const single = chosen.length === 1;
  const mast = project.masts.find((m) => m.id === first.mastId);
  const own = project.luminaires.filter((l) => l.mastId === first.mastId);
  const index = own.findIndex((l) => l.id === first.id);
  const linked = movesFor({ ...project, symmetric: true }, ids).length - ids.length;
  const typeIds = new Set(chosen.map((l) => l.typeId));
  const type = typeOf(project, first);
  const fluxes = new Set(chosen.map((l) => luminaireFlux(l, typeOf(project, l))));
  const angles = aimAngles(first);
  const select = (i: number) => setState({ selection: { kind: 'lamps', ids: [own[(i + own.length) % own.length]!.id] } });

  return (
    <>
      <PanelHead
        title={single ? `Прожектор ${index + 1}` : `Выбрано: ${lamps(chosen.length)}`}
        note={single ? `Мачта ${mast?.name ?? ''}, ${type?.name ?? ''}` : 'Тяните любой крестик, чтобы сдвинуть все сразу'}
      />
      {single && (
        <div className="stepper">
          <button className="button is-small" onClick={() => select(index - 1)}>
            <Icon name="left" size={15} />
            Предыдущий
          </button>
          <button className="button is-small" onClick={() => select(index + 1)}>
            Следующий
            <Icon name="right" size={15} />
          </button>
        </div>
      )}
      <Section id="lamp-aim" title="Куда светит">
        {single && (
          <>
            <div className="fields">
              <NumberField label="X" unit="м" min={-300} max={400} step={0.5} value={first.aim[0]} onChange={(v) => setAim(first.id, 0, v)} />
              <NumberField label="Y" unit="м" min={-300} max={400} step={0.5} value={first.aim[1]} onChange={(v) => setAim(first.id, 1, v)} />
            </div>
            <dl className="facts">
              <div>
                <dt>Куда светит</dt>
                <dd>{zoneOf(project.pitch, first.aim[0], first.aim[1])}</dd>
              </div>
              <div>
                <dt>От вертикали</dt>
                <dd>
                  <Tilt value={angles.tilt} />
                </dd>
              </div>
              <div>
                <dt>Азимут от оси X</dt>
                <dd>{num(angles.azimuth, 1)}°</dd>
              </div>
              <div>
                <dt>До точки по земле</dt>
                <dd>{num(angles.distance, 1)} м</dd>
              </div>
            </dl>
            {angles.tilt > MAX_TILT && <p className="note is-warning">Луч положе 70° от вертикали. Руководства FIFA и УЕФА советуют не наводить так: это слепит игроков.</p>}
          </>
        )}
        <Symmetry
          project={project}
          linked={linked ? `Зеркально светят ещё ${num(linked)}` : 'Зеркальных прожекторов нет'}
        />
      </Section>
      <Section id="lamp-type" title="Прибор">
        <TypeSelect project={project} value={typeIds.size === 1 ? first.typeId : ''} onChange={(t) => setLampType(ids, t)} />
        <div className="fields">
          <NumberField
            label="Поток"
            unit="лм"
            min={100}
            max={2_000_000}
            step={1000}
            digits={0}
            placeholder="разный"
            value={fluxes.size === 1 ? [...fluxes][0] : undefined}
            onChange={(v) => setLampFlux(ids, v)}
            onClear={() => setLampFlux(ids, undefined)}
          />
        </div>
        {chosen.some((l) => l.flux !== undefined) && type && (
          <p className="note">
            Поток задан вручную, по паспорту {num(type.flux)} лм.{' '}
            <button className="link" onClick={() => setLampFlux(ids, undefined)}>
              Вернуть паспортный
            </button>
          </p>
        )}
        {single && type && <TypeCard type={type} />}
      </Section>
      <button className="button is-danger" onClick={deleteSelected}>
        <Icon name="trash" />
        {project.symmetric && linked ? `Удалить ${lamps(chosen.length + linked)}` : `Удалить ${lamps(chosen.length)}`}
      </button>
    </>
  );
}
