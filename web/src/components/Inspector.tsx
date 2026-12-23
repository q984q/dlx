import { AlertTriangle, ArrowLeft, Check, ChevronRight, Copy, Crosshair, FlipHorizontal2, FlipVertical2, LayoutGrid, Lock, LockOpen, MousePointerClick, Plus, Search, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import * as aiming from '../calc/aiming';
import { aimPoint, orientationOf, rotationFrom } from '../calc/orientation';
import type { Luminaire, Project } from '../model';
import * as edit from '../project/edit';
import { fieldOf, pitchFrame } from '../project/frame';
import { coord, fmt, short } from '../render/colormap';
import { NumberField } from './NumberField';

interface Props {
  project: Project;
  selectedMast?: number;
  selectedLum?: number;
  onSelect: (mast?: number, lum?: number) => void;
  apply: (fn: (p: Project) => Project) => void;
  placing: boolean;
  onPlacing: (v: boolean) => void;
  newMast: { z: number; count: number; typeId: string };
  onNewMast: (v: { z: number; count: number; typeId: string }) => void;
  onImport: () => void;
}

type Sort = 'number' | 'height' | 'count' | 'power';

export function Inspector(props: Props) {
  const { project, selectedMast, selectedLum, onSelect, apply, newMast, onNewMast } = props;
  /** Search and order of the group list: seventy masts on a stadium is more than the eye can scan. */
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('number');
  const room = project.room;
  const masts = edit.masts(project);
  const mast = masts.find((m) => m.id === selectedMast);
  const lum = mast?.lums.find((l) => l.id === selectedLum);
  const ground = edit.groundHeight(project);
  const type = (id: string) => project.types.find((t) => t.id === id);
  const typeSelect = (value: string, onChange: (id: string) => void) => (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {!value && <option value="">разные</option>}
      {project.types.map((t) => (
        <option key={t.id} value={t.id}>{t.name}</option>
      ))}
    </select>
  );

  const addSection = (
    <section className="card">
      <h3>{room ? 'Новый светильник' : 'Новая мачта'}</h3>
      {project.types.length ? (
        <>
          {typeSelect(type(newMast.typeId) ? newMast.typeId : project.types[0].id, (typeId) => onNewMast({ ...newMast, typeId }))}
          <NumberField label={room ? 'Подвес, м' : 'Высота, м'} value={newMast.z} min={1} max={80} step={1} onCommit={(z) => onNewMast({ ...newMast, z })} />
          <NumberField label={room ? 'В группе' : 'Прожекторов'} value={newMast.count} min={1} max={96} step={1} digits={0} onCommit={(count) => onNewMast({ ...newMast, count: Math.round(count) })} />
          <button className={props.placing ? 'active' : 'wide'} onClick={() => props.onPlacing(!props.placing)}>
            <MousePointerClick size={15} /> {props.placing ? 'Отменить установку' : 'Поставить на плане'}
          </button>
        </>
      ) : (
        <p className="muted">Сначала добавьте светильник из файла IES или LDT.</p>
      )}
      <button className="link" onClick={props.onImport}>
        <Upload size={14} /> светильник из IES / LDT
      </button>
    </section>
  );

  if (!mast) {
    const found = masts.filter((m) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      const head = `${room ? 'С' : 'М'}${m.id + 1}`.toLowerCase();
      const names = m.lums.map((l) => type(l.typeId)?.name ?? '').join(' ');
      return head.includes(q) || names.toLowerCase().includes(q) || String(m.lums.length) === q;
    });
    const sorted = [...found].sort((a, b) => {
      if (sort === 'height') return b.z - a.z;
      if (sort === 'count') return b.lums.length - a.lums.length;
      if (sort === 'power') {
        const power = (m: typeof a) => m.lums.reduce((s, l) => s + l.power, 0);
        return power(b) - power(a);
      }
      return a.id - b.id;
    });
    return (
      <>
        <section className="card">
          <h3>{room ? 'Светильники' : 'Мачты'} ({masts.length})</h3>
          {!room && masts.length > 0 && (
            <div className="row">
              <button
                title="Скопировать все мачты с зеркальными прицелами на другую боковую"
                onClick={() => apply((p) => edit.mirrorLayout(p, 'touchline'))}
              >
                <FlipVertical2 size={15} /> Все на другую боковую
              </button>
              <button
                title="Скопировать все мачты с зеркальными прицелами на другую половину"
                onClick={() => apply((p) => edit.mirrorLayout(p, 'halfway'))}
              >
                <FlipHorizontal2 size={15} /> Все на другую половину
              </button>
            </div>
          )}
          {masts.length > 6 && (
            <div className="list-tools">
              <label className="search">
                <Search size={13} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`найти ${room ? 'С12' : 'М12'} или тип`} aria-label="Поиск по группам" />
              </label>
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Порядок групп">
                <option value="number">по номеру</option>
                <option value="height">по высоте</option>
                <option value="count">по числу светильников</option>
                <option value="power">по мощности</option>
              </select>
            </div>
          )}
          {sorted.length === 0 && <p className="muted small">Ничего не найдено: очистите поиск.</p>}
          {sorted.map((m) => (
            <button key={m.id} className="mast-row" onClick={() => onSelect(m.id)}>
              <i>{room ? 'С' : 'М'}{m.id + 1}</i>
              <span>
                <b>{m.lums.length} {room ? 'свет.' : 'прож.'} · {short(m.z - ground)} м</b>
                <small>X {coord(m.x)} · Y {coord(m.y)}</small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
          <p className="muted small" title="На вкладке «План» они перетаскиваются мышью, с Shift — точнее">
            {room ? 'Выберите светильник — откроются подвес и наклон' : 'Выберите мачту — появятся прицелы'}
          </p>
        </section>
        {addSection}
      </>
    );
  }

  const common = mast.lums.every((l) => l.typeId === mast.lums[0].typeId) ? mast.lums[0].typeId : '';
  const aimOf = (l: Luminaire) => aimPoint(l.pos, l.rot, ground);
  const field = fieldOf(project);
  const frame = field && pitchFrame(field);
  /** Copies the mast with its aims mirrored; offered only where no mast stands yet. */
  const mirror = (across: 'touchline' | 'halfway', label: string, Icon: typeof FlipVertical2) => {
    const [u, v] = frame?.local(mast.x, mast.y) ?? [0, 0];
    const [x, y] = frame?.world(across === 'halfway' ? -u : u, across === 'touchline' ? -v : v) ?? [mast.x, mast.y];
    const taken = masts.some((m) => Math.hypot(m.x - x, m.y - y) < 2);
    return (
      <button
        disabled={!frame || taken}
        title={taken ? 'Там уже стоит мачта' : 'Копия мачты с зеркальными прицелами'}
        onClick={() => {
          const copy = edit.mirrorMast(project, mast.id, across);
          apply(() => copy.project);
          onSelect(copy.poleId);
        }}
      >
        <Icon size={15} /> {label}
      </button>
    );
  };

  return (
    <>
      <section className="card">
        <div className="row spread">
          <h2>{room ? `Светильник С${mast.id + 1}` : `Мачта М${mast.id + 1}`}</h2>
          <button className="link" onClick={() => onSelect()}>
            <ArrowLeft size={14} /> {room ? 'все светильники' : 'все мачты'}
          </button>
        </div>
        {mast.fixed ? (
          <>
            {/* A planted mast is set out on site: its point is read, not typed over. The lamps on it
                are still aimed, spread and mirrored, so the panel keeps the work that is left. */}
            <p className="muted small" title="Опора посажена на точку: её место не меняется ни мышью, ни числом. Прицелы и приборы двигаются как обычно">
              <Lock size={13} /> Закреплена: X {short(mast.x)} · Y {short(mast.y)} · высота {short(mast.z)} м. Двигаются только
              приборы — тяните прицелы или снимите замок.
            </p>
            <button onClick={() => apply((p) => edit.setMastFixed(p, mast.id, false))} title="Разрешить переставлять опору">
              <LockOpen size={15} /> Снять замок
            </button>
          </>
        ) : (
          <>
            <NumberField label="X, м" value={mast.x} onCommit={(x) => apply((p) => edit.moveMast(p, mast.id, { x }))} />
            <NumberField label="Y, м" value={mast.y} onCommit={(y) => apply((p) => edit.moveMast(p, mast.id, { y }))} />
            <NumberField label="Высота, м" value={mast.z} min={1} max={80} step={1} onCommit={(z) => apply((p) => edit.moveMast(p, mast.id, { z }))} />
            <button
              onClick={() => apply((p) => edit.setMastFixed(p, mast.id, true))}
              title="Поставить опору на точку: после этого двигаются только приборы, а мачта стоит где поставлена"
            >
              <Lock size={15} /> Закрепить опору
            </button>
          </>
        )}
        {typeSelect(common, (id) => type(id) && apply((p) => edit.setMastType(p, mast.id, type(id)!)))}
        {!room && (
          <div className="advice">
            {/* Правила посадки и наводки — с числами: FIFA/Philips и практика монтажа, см.
                docs/Углы лучей и наводка.md. Проверка ничего не меняет, она показывает, что не так. */}
            <h4>Посадка и наводка по правилам</h4>
            {/* Норма — красным (уклон оси), практика пособия и монтажа — жёлтым: это повод
                подумать, а не брак. */}
            {aiming.mastAdvice(project, mast.id).map((item) => (
              <p key={item.id} className={item.ok ? 'ok' : item.soft ? 'warn' : 'bad'} title={item.soft ? 'Практика: рекомендация, а не норма' : 'Норма'}>
                {item.ok ? <Check size={12} /> : <AlertTriangle size={12} />}
                <span>{item.text}</span>
              </p>
            ))}
            {(() => {
              const spot = aiming.footprintOf(project, lum ?? mast.lums[0], project.types);
              return spot ? <p className="ok"><Crosshair size={12} /><span>{spot.label}</span></p> : null;
            })()}
          </div>
        )}
        {!room && project.grids.length > 0 && (
          <label className="field" title="Мачта привязана к плоскости: она едет вместе с ней и уходит вместе с ней. «Не привязана» — стоит на месте, что бы ни делали с плоскостями">
            <span>Плоскость</span>
            <select
              value={edit.planeOfMast(project, mast.id) ?? ''}
              onChange={(e) => apply((p) => edit.setMastPlane(p, mast.id, e.target.value || undefined))}
            >
              <option value="">не привязана</option>
              {project.grids.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!!project.emergencyShare && (
          <label className="check" title="Светильники этой мачты не горят, когда пропадает питание">
            <input
              type="checkbox"
              checked={mast.lums.every((l) => l.emergency === 0)}
              onChange={(e) => apply((p) => edit.setMastEmergency(p, mast.id, e.target.checked ? 0 : undefined))}
            />
            <span>не горит в аварии</span>
          </label>
        )}
        <div className="row">
          <button onClick={() => apply((p) => edit.addLum(p, mast.id))}>
            <Plus size={15} /> {room ? 'светильник' : 'прожектор'}
          </button>
          {!room && (
            <button onClick={() => apply((p) => edit.spreadAims(p, mast.id))} title="Равномерно распределить точки прицеливания по ближней части поля">
              <LayoutGrid size={15} /> Расставить прицелы
            </button>
          )}
          <button
            onClick={() => {
              const copy = edit.duplicateMast(project, mast.id);
              apply(() => copy.project);
              onSelect(copy.poleId);
            }}
          >
            <Copy size={15} /> {room ? 'Копия' : 'Копия мачты'}
          </button>
          {!room && mirror('touchline', 'На другую боковую', FlipVertical2)}
          {!room && mirror('halfway', 'На другую половину', FlipHorizontal2)}
          {!room && (
            <button
              title="Отразить прицелы этой мачты, не копируя её: свет уйдёт на другую половину"
              onClick={() => apply((p) => edit.mirrorAims(p, mast.id, 'touchline'))}
            >
              <FlipVertical2 size={15} /> Отразить прицелы
            </button>
          )}
          <button
            className="danger"
            onClick={() => {
              apply((p) => edit.removeMast(p, mast.id));
              onSelect();
            }}
          >
            <Trash2 size={15} /> Удалить
          </button>
        </div>
      </section>

      {lum && (
        <section className="card selected">
          <h3><Crosshair size={14} /> {room ? 'Светильник' : 'Прожектор'} {mast.lums.indexOf(lum) + 1}</h3>
          {typeSelect(lum.typeId, (id) => type(id) && apply((p) => edit.setType(p, lum.id, type(id)!)))}
          {(() => {
            const target = aimOf(lum);
            const aim = orientationOf(lum.rot);
            const turn = (change: Partial<typeof aim>) =>
              apply((p) => ({ ...p, lums: p.lums.map((l) => (l.id === lum.id ? { ...l, rot: rotationFrom({ ...aim, ...change }) } : l)) }));
            return (
              <>
                {target && !room && (
                  <>
                    <NumberField label="Прицел X, м" value={target[0]} onCommit={(x) => apply((p) => edit.aimLum(p, lum.id, x, target[1]))} />
                    <NumberField label="Прицел Y, м" value={target[1]} onCommit={(y) => apply((p) => edit.aimLum(p, lum.id, target[0], y))} />
                  </>
                )}
                <NumberField label="Наклон от вертикали, °" value={aim.tilt} min={0} max={120} step={1} digits={1} onCommit={(tilt) => turn({ tilt })} />
                <NumberField label="Азимут (от оси X), °" value={aim.azimuth} min={-360} max={360} step={1} digits={1} onCommit={(azimuth) => turn({ azimuth })} />
                <NumberField label="Поворот вокруг оси, °" value={aim.spin} min={-180} max={180} step={5} digits={1} onCommit={(spin) => turn({ spin })} />
              </>
            );
          })()}
          <button
            className="danger"
            onClick={() => {
              apply((p) => edit.removeLum(p, lum.id));
              onSelect(mast.lums.length > 1 ? mast.id : undefined);
            }}
          >
            <Trash2 size={15} /> Удалить прожектор
          </button>
        </section>
      )}

      <section className="card">
        <h3>Прожекторы ({mast.lums.length})</h3>
        <table className="lums">
          <thead>
            <tr>
              <th>№</th>
              <th>прицел X</th>
              <th>прицел Y</th>
              <th>наклон</th>
            </tr>
          </thead>
          <tbody>
            {mast.lums.map((l, k) => {
              const t = aimOf(l);
              return (
                <tr key={l.id} className={l.id === selectedLum ? 'active' : ''} onClick={() => onSelect(mast.id, l.id)}>
                  <td>{k + 1}</td>
                  <td>{t ? coord(t[0]) : '—'}</td>
                  <td>{t ? coord(t[1]) : '—'}</td>
                  <td>{fmt(orientationOf(l.rot).tilt)}°</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {addSection}
    </>
  );
}
