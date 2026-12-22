import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { aimAngles } from '../core/angles';
import type { Luminaire, Mast, Project } from '../core/project';
import { mastTwins, type LampMove } from '../core/symmetry';
import { clamp } from '../core/vec';
import { moveAims, moveMast, moveUnderlay, movesFor, setUnderlay } from '../state/actions';
import { endGesture, getState, setState, useOutcome, useStore, type Layers, type Selection } from '../state/store';
import { Icon } from '../ui/Icon';
import { num } from '../ui/format';
import { drawPlan, fitCamera, lux, toScreen, toWorld, type Camera, type PlanStyle } from './draw';
import { onUnderlayImage } from './underlay-image';
import { Legend } from './Legend';
import { useMap } from './use-map';

const LAYERS: { id: keyof Layers; name: string }[] = [
  { id: 'map', name: 'Карта' },
  { id: 'lines', name: 'Изолинии' },
  { id: 'values', name: 'Числа' },
  { id: 'rays', name: 'Лучи' },
];

type Hit = { kind: 'lamp'; lamp: Luminaire } | { kind: 'mast'; mast: Mast };

interface Drag {
  kind: 'pan' | 'lamps' | 'mast' | 'box' | 'underlay';
  pointer: number;
  /** Экранные координаты нажатия. */
  sx: number;
  sy: number;
  camera: Camera;
  project: Project;
  moves: LampMove[];
  lead: Luminaire | null;
  mast: Mast | null;
  tag: string;
  moved: boolean;
  /** Следующий прожектор в стопке под курсором: его выбирает повторный щелчок. */
  next: Luminaire | null;
}

const SNAP = 0.5;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;
let dragCount = 0;

export function PlanView() {
  const project = useStore((s) => s.project)!;
  const key = useStore((s) => s.key);
  const layers = useStore((s) => s.layers);
  const selection = useStore((s) => s.selection);
  const tool = useStore((s) => s.underlayTool);
  const calib = useStore((s) => s.calib);
  const outcome = useOutcome()!;
  const map = useMap(project, outcome.shown.z);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<{ key: string; camera: Camera } | null>(null);
  const [hover, setHover] = useState<Hit | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [grabbing, setGrabbing] = useState(false);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; camera: Camera; x: number; y: number } | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  // Картинка подложки приходит асинхронно: когда она загрузилась, холст надо перерисовать.
  const [imageTick, setImageTick] = useState(0);

  const fitted = useMemo(() => fitCamera(project, size.w, size.h, size.w < 600 ? 34 : 56), [key, size.w, size.h]);
  const camera = view && view.key === key ? view.camera : fitted;
  const setCamera = (c: Camera) => setView({ key, camera: c });

  useEffect(() => onUnderlayImage(() => setImageTick((t) => t + 1)), []);
  // Ушли в 3D или в отчёт — инструмент подложки больше не нужен.
  useEffect(() => () => setState({ underlayTool: 'off', calib: [] }), []);

  useEffect(() => {
    void document.fonts.load("600 12px 'Sofia Sans Extra Condensed Variable'", '0лк').then(() => setFontsReady(true));
    const el = host.current!;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const picked = useMemo(() => new Set(pickedIds(project, selection)), [project, selection]);
  const linked = useMemo(
    () => new Set(selection.kind === 'lamps' && project.symmetric ? movesFor(project, selection.ids).map((m) => m.id) : []),
    [project, selection],
  );

  useLayoutEffect(() => {
    const el = canvas.current!;
    if (size.w === 0 || size.h === 0) return;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(size.w * ratio);
    const h = Math.round(size.h * ratio);
    if (el.width !== w || el.height !== h) {
      el.width = w;
      el.height = h;
    }
    const ctx = el.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const style: PlanStyle = {
      theme: 'night',
      layers,
      picked,
      linked,
      mastId: selection.kind === 'mast' ? selection.id : null,
      hover: hover ? { kind: hover.kind, id: hover.kind === 'lamp' ? hover.lamp.id : hover.mast.id } : null,
      text: clamp(camera.scale * 1.7, 11, 16),
      labels: true,
      zone: true,
      calib,
    };
    drawPlan(ctx, size.w, size.h, camera, project, outcome, map, style);
  }, [size, camera, project, outcome, map, layers, picked, linked, selection, hover, fontsReady, calib, imageTick]);

  // Колесо слушаем напрямую: React вешает пассивный обработчик, а странице прокручиваться нельзя.
  useEffect(() => {
    const el = canvas.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015) * (e.deltaMode === 1 ? 18 : 1));
      setCamera(zoomAt(camera, size, e.clientX - r.left, e.clientY - r.top, k));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const place = (e: ReactPointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const hitAll = (sx: number, sy: number, touch: boolean): { lamps: Luminaire[]; mast: Mast | null } => {
    const near = touch ? 24 : 11;
    const dist = (x: number, y: number) => {
      const [a, b] = toScreen(camera, size.w, size.h, x, y);
      return Math.hypot(a - sx, b - sy);
    };
    const visible = project.luminaires.filter((l) => layers.rays || picked.has(l.id));
    const lamps = visible
      .map((l) => ({ l, d: dist(l.aim[0], l.aim[1]) - (picked.has(l.id) ? 3 : 0) }))
      .filter((q) => q.d <= near)
      .sort((a, b) => a.d - b.d)
      .map((q) => q.l);
    const mast = project.masts.map((m) => ({ m, d: dist(m.x, m.y) })).filter((q) => q.d <= near + 3).sort((a, b) => a.d - b.d)[0]?.m ?? null;
    return { lamps, mast };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    // В показе клиенту поле только рассматривают: правок нет.
    const readOnly = getState().present;
    const p = place(e);
    pointers.current.set(e.pointerId, p);
    e.currentTarget.setPointerCapture(e.pointerId);
    setCursor(null);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [typeof p, typeof p];
      drag.current = null;
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), camera, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return;
    }
    const busy = getState().aiming !== null;
    // Инструмент подложки перехватывает мышь: с ним план не выбирает мачты и не панорамируется.
    if (!readOnly && !busy && tool === 'calibrate' && project.underlay) {
      drag.current = {
        pointer: e.pointerId,
        sx: p.x,
        sy: p.y,
        camera,
        project,
        tag: `calib-${++dragCount}`,
        moved: false,
        next: null,
        kind: 'pan',
        mast: null,
        lead: null,
        moves: [],
      };
      return;
    }
    if (!readOnly && !busy && tool === 'move' && project.underlay) {
      drag.current = {
        pointer: e.pointerId,
        sx: p.x,
        sy: p.y,
        camera,
        project,
        tag: `underlay-${++dragCount}`,
        moved: false,
        next: null,
        kind: 'underlay',
        mast: null,
        lead: null,
        moves: [],
      };
      return;
    }
    const { lamps, mast } = e.button === 1 || busy || readOnly ? { lamps: [], mast: null } : hitAll(p.x, p.y, e.pointerType === 'touch');
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const base = { pointer: e.pointerId, sx: p.x, sy: p.y, camera, project, tag: `drag-${++dragCount}`, moved: false, next: null };
    if (mast && !(lamps[0] && picked.has(lamps[0].id))) {
      setState({ selection: { kind: 'mast', id: mast.id } });
      drag.current = { ...base, kind: 'mast', mast, moves: [], lead: null };
      return;
    }
    if (lamps.length) {
      const current = selection.kind === 'lamps' ? selection.ids : [];
      const lead = lamps.find((l) => current.includes(l.id)) ?? lamps[0]!;
      let ids = current;
      if (additive) ids = current.includes(lead.id) ? current.filter((id) => id !== lead.id) : [...current, lead.id];
      else if (!current.includes(lead.id)) ids = [lead.id];
      setState({ selection: ids.length ? { kind: 'lamps', ids } : { kind: 'none' } });
      const again = !additive && current.length === 1 && current[0] === lead.id && lamps.length > 1;
      const next = again ? lamps[(lamps.indexOf(lead) + 1) % lamps.length]! : null;
      drag.current = { ...base, kind: 'lamps', mast: null, lead, next, moves: movesFor(project, ids) };
      return;
    }
    drag.current = { ...base, kind: e.shiftKey && !readOnly ? 'box' : 'pan', mast: null, lead: null, moves: [] };
    setGrabbing(!e.shiftKey);
  };

  const queued = useRef<{ x: number; y: number; type: string } | null>(null);
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = place(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    const first = queued.current === null;
    queued.current = { ...p, type: e.pointerType };
    // Мышь шлёт события чаще, чем рисуются кадры: берём последнее положение раз в кадр.
    if (first) requestAnimationFrame(() => {
      const q = queued.current;
      queued.current = null;
      if (q && canvas.current) moveRef.current(q.x, q.y, q.type);
    });
  };

  const onMove = (x: number, y: number, type: string) => {
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const start = pinch.current;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const next = zoomAt(start.camera, size, start.x, start.y, Math.hypot(a.x - b.x, a.y - b.y) / Math.max(20, start.distance));
      setCamera({ ...next, x: next.x - (mid.x - start.x) / next.scale, y: next.y + (mid.y - start.y) / next.scale });
      return;
    }
    const d = drag.current;
    if (!d) {
      if (type === 'touch') return;
      const { lamps, mast } = hitAll(x, y, false);
      setHover(mast ? { kind: 'mast', mast } : lamps[0] ? { kind: 'lamp', lamp: lamps[0] } : null);
      setCursor({ x, y });
      return;
    }
    if (!d.moved && Math.hypot(x - d.sx, y - d.sy) < (type === 'touch' ? 8 : 3)) return;
    d.moved = true;
    const dx = (x - d.sx) / d.camera.scale;
    const dy = -(y - d.sy) / d.camera.scale;
    if (d.kind === 'pan') setCamera({ ...d.camera, x: d.camera.x - dx, y: d.camera.y - dy });
    if (d.kind === 'box') setBox({ x0: Math.min(d.sx, x), y0: Math.min(d.sy, y), x1: Math.max(d.sx, x), y1: Math.max(d.sy, y) });
    if (d.kind === 'lamps' && d.lead) {
      const nx = snap(d.lead.aim[0] + dx) - d.lead.aim[0];
      const ny = snap(d.lead.aim[1] + dy) - d.lead.aim[1];
      moveAims(d.project, d.moves, nx, ny, d.tag);
    }
    if (d.kind === 'mast' && d.mast) moveMast(d.mast.id, snap(d.mast.x + dx), snap(d.mast.y + dy), d.mast.h, d.tag);
    if (d.kind === 'underlay') moveUnderlay(d.project, dx, dy, d.tag);
  };
  const moveRef = useRef(onMove);
  moveRef.current = onMove;

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const readOnly = getState().present;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setGrabbing(false);
    endGesture();
    if (d.kind === 'box') {
      if (box) selectBox(box);
      setBox(null);
      return;
    }
    if (!d.moved && !readOnly && tool === 'calibrate' && e.type !== 'pointercancel' && d.kind === 'pan') {
      const [wx, wy] = toWorld(camera, size.w, size.h, d.sx, d.sy);
      const point: [number, number] = [Math.round(wx * 10) / 10, Math.round(wy * 10) / 10];
      const kept = calib.length >= 2 ? [] : calib;
      setState({ calib: [...kept, point] });
      return;
    }
    if (d.moved || e.type === 'pointercancel') return;
    if (d.kind === 'pan') setState({ selection: { kind: 'none' } });
    if (d.next) setState({ selection: { kind: 'lamps', ids: [d.next.id] } });
  };

  const selectBox = (b: { x0: number; y0: number; x1: number; y1: number }) => {
    const inside = project.luminaires.filter((l) => {
      const [x, y] = toScreen(camera, size.w, size.h, l.aim[0], l.aim[1]);
      return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
    });
    const before = selection.kind === 'lamps' ? selection.ids : [];
    const ids = [...new Set([...before, ...inside.map((l) => l.id)])];
    if (ids.length) setState({ selection: { kind: 'lamps', ids } });
  };

  const zoom = (k: number) => setCamera(zoomAt(camera, size, size.w / 2, size.h / 2, k));

  return (
    <div className="stage">
      <div className="stage-canvas" ref={host}>
        <canvas
          ref={canvas}
          tabIndex={0}
          aria-label="План поля. Стрелки двигают выбранное, Delete удаляет, Esc снимает выбор."
          className={grabbing ? 'is-grabbing' : hover ? 'is-hover' : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => {
            setHover(null);
            setCursor(null);
          }}
        />
        {box && <div className="marquee" style={{ left: box.x0, top: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0 }} />}
        {tool !== 'off' && (
          <div className="underlay-hint" role="status">
            {tool === 'move'
              ? 'Тяните план мышью: подложка едет вместе с курсором, поле и мачты остаются на месте.'
              : calib.length === 0
                ? 'Щёлкните первую точку на плане — например, угол разметки. Потом вторую.'
                : calib.length === 1
                  ? 'Первая точка есть. Щёлкните вторую — и укажите расстояние между ними в свойствах проекта.'
                  : 'Две точки отмечены: укажите расстояние в свойствах проекта и нажмите «Применить».'}
            <button onClick={() => setState({ underlayTool: 'off', calib: [] })}>Готово</button>
          </div>
        )}
        {cursor && <Readout project={project} hover={hover} cursor={cursor} lux={map.sample(...toWorld(camera, size.w, size.h, cursor.x, cursor.y))} size={size} />}
      </div>
      <div className="stage-bar">
        {layers.map && <Legend map={map} />}
        <div className="chips" role="group" aria-label="Что показать на плане">
          {LAYERS.map((l) => (
            <button key={l.id} aria-pressed={layers[l.id]} onClick={() => setState({ layers: { ...layers, [l.id]: !layers[l.id] } })}>
              {l.name}
            </button>
          ))}
        </div>
        {project.underlay && (
          <div className="chips" role="group" aria-label="Подложка плана">
            <button
              aria-pressed={project.underlay.visible}
              onClick={() => setUnderlay({ ...project.underlay!, visible: !project.underlay!.visible })}
            >
              Подложка
            </button>
          </div>
        )}
        <div className="chips" role="group" aria-label="Масштаб">
          <button onClick={() => zoom(1 / 1.35)} aria-label="Отдалить" title="Отдалить">
            <Icon name="minus" />
          </button>
          <button onClick={() => zoom(1.35)} aria-label="Приблизить" title="Приблизить">
            <Icon name="plus" />
          </button>
          <button onClick={() => setView(null)} aria-label="Показать всё" title="Показать всё">
            <Icon name="fit" />
          </button>
        </div>
      </div>
    </div>
  );
}

function pickedIds(project: Project, s: Selection): string[] {
  if (s.kind === 'lamps') return s.ids;
  if (s.kind === 'mast') return project.luminaires.filter((l) => l.mastId === s.id).map((l) => l.id);
  return [];
}

function zoomAt(c: Camera, size: { w: number; h: number }, sx: number, sy: number, k: number): Camera {
  const scale = clamp(c.scale * k, 0.8, 120);
  const [wx, wy] = toWorld(c, size.w, size.h, sx, sy);
  return { scale, x: wx - (sx - size.w / 2) / scale, y: wy + (sy - size.h / 2) / scale };
}

function Readout({ project, hover, cursor, lux: value, size }: { project: Project; hover: Hit | null; cursor: { x: number; y: number }; lux: number | null; size: { w: number; h: number } }) {
  let text = value === null ? '' : `${lux(value)} лк`;
  let detail = '';
  if (hover?.kind === 'lamp') {
    const l = project.luminaires.find((q) => q.id === hover.lamp.id) ?? hover.lamp;
    const mast = project.masts.find((m) => m.id === l.mastId);
    const index = project.luminaires.filter((q) => q.mastId === l.mastId).findIndex((q) => q.id === l.id);
    text = `${mast?.name ?? ''}, прожектор ${index + 1}`;
    detail = `${num(aimAngles(l).tilt)}° от вертикали`;
  }
  if (hover?.kind === 'mast') {
    text = `Мачта ${hover.mast.name}`;
    const twins = project.symmetric ? mastTwins(project, hover.mast) : [];
    detail = twins.length ? `вместе с ${twins.map((t) => t.mast.name).join(', ')}` : '';
  }
  if (!text) return null;
  const right = cursor.x > size.w - 180;
  const style = { top: Math.max(8, cursor.y - 38), ...(right ? { right: size.w - cursor.x + 14 } : { left: cursor.x + 14 }) };
  return (
    <div className="readout" style={style}>
      {text}
      {detail && <small>{detail}</small>}
    </div>
  );
}
