import { useEffect, useRef, useState } from 'react';
import { drawPlan, fitView, hitTest, toScreen, toWorld, type PlanScene, type View } from '../render/drawPlan';
import { coord, formatLux } from '../render/colormap';

interface Props {
  scene: PlanScene;
  /** The view is re-fitted when this changes. */
  fitKey: string;
  placing: boolean;
  onPlace: (x: number, y: number) => void;
  onSelect: (mast?: number, lum?: number) => void;
  onDragStart: (kind: 'aim' | 'mast') => void;
  onDragEnd: () => void;
  onDragAim: (lum: number, x: number, y: number) => void;
  onDragMast: (mast: number, x: number, y: number) => void;
  /** Maintained horizontal illuminance at a point of the calculation plane. */
  probe: (x: number, y: number) => number;
  /** Arrow keys move the selected mast or aim point; Shift makes the step finer. */
  onNudge: (kind: 'aim' | 'mast', id: number, dx: number, dy: number) => void;
}

type Drag =
  | { kind: 'pan'; px: number; py: number; view: View; moved: boolean }
  | { kind: 'aim'; lum: number; px: number; py: number; moved: boolean }
  | { kind: 'mast'; mast: number; px: number; py: number; dx: number; dy: number; moved: boolean };

export function PlanView(props: Props) {
  const { scene, fitKey, placing } = props;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number; lux: number } | null>(null);
  const [hover, setHover] = useState(false);
  const drag = useRef<Drag | null>(null);
  const fitted = useRef('');

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) });
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!size.w || !size.h) return;
    // The view is fitted when another project or sheet is opened, not when the box grows by the
    // width of a scrollbar: re-fitting on every resize made the plan jump while objects were added.
    if (fitted.current === fitKey) return;
    fitted.current = fitKey;
    setView(fitView(scene, size.w, size.h));
  }, [fitKey, size, scene]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !view || !size.w) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = size.w * ratio;
    el.height = size.h * ratio;
    const ctx = el.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawPlan(ctx, size.w, size.h, view, scene);
  }, [scene, view, size]);

  const zoom = (factor: number, px = size.w / 2, py = size.h / 2) => {
    setView((v) => {
      if (!v) return v;
      const [x, y] = toWorld(v, size.w, size.h, px, py);
      const scale = Math.max(0.3, Math.min(200, v.scale * factor));
      return { scale, cx: x - (px - size.w / 2) / scale, cy: y + (py - size.h / 2) / scale };
    });
  };

  useEffect(() => {
    const el = canvas.current!;
    // Registered by hand because React's wheel listener is passive and cannot stop page scrolling.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const local = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const snap = (v: number, fine: boolean) => (fine ? Math.round(v * 10) / 10 : Math.round(v * 2) / 2);

  const onDown = (e: React.PointerEvent) => {
    if (!view) return;
    const [px, py] = local(e);
    const [x, y] = toWorld(view, size.w, size.h, px, py);
    if (placing) {
      props.onPlace(snap(x, e.shiftKey), snap(y, e.shiftKey));
      return;
    }
    canvas.current!.setPointerCapture(e.pointerId);
    const hit = hitTest(scene, view, size.w, size.h, px, py);
    if (hit?.kind === 'aim') {
      props.onSelect(hit.mast, hit.lum);
      drag.current = { kind: 'aim', lum: hit.lum, px, py, moved: false };
    } else if (hit?.kind === 'mast') {
      props.onSelect(hit.mast);
      const mast = scene.masts.find((m) => m.id === hit.mast)!;
      const [mx, my] = toScreen(view, size.w, size.h, mast.x, mast.y);
      drag.current = { kind: 'mast', mast: hit.mast, px, py, dx: mx - px, dy: my - py, moved: false };
    } else {
      drag.current = { kind: 'pan', px, py, view, moved: false };
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!view) return;
    const [px, py] = local(e);
    const [x, y] = toWorld(view, size.w, size.h, px, py);
    const d = drag.current;
    if (!d) {
      setCursor({ x, y, lux: props.probe(x, y) });
      setHover(!!hitTest(scene, view, size.w, size.h, px, py));
      return;
    }
    if (!d.moved && Math.hypot(px - d.px, py - d.py) < 4) return;
    if (d.kind === 'pan') {
      d.moved = true;
      setView({ scale: d.view.scale, cx: d.view.cx - (px - d.px) / d.view.scale, cy: d.view.cy + (py - d.py) / d.view.scale });
      return;
    }
    if (!d.moved) props.onDragStart(d.kind);
    d.moved = true;
    if (d.kind === 'aim') {
      props.onDragAim(d.lum, snap(x, e.shiftKey), snap(y, e.shiftKey));
    } else {
      const [mx, my] = toWorld(view, size.w, size.h, px + d.dx, py + d.dy);
      props.onDragMast(d.mast, snap(mx, e.shiftKey), snap(my, e.shiftKey));
    }
    setCursor({ x, y, lux: NaN });
  };

  /** Arrow keys move what is selected: a pitch is aligned to the mouse, but fine tuning is a keyboard job. */
  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const dx = e.code === 'ArrowLeft' ? -1 : e.code === 'ArrowRight' ? 1 : 0;
    const dy = e.code === 'ArrowUp' ? -1 : e.code === 'ArrowDown' ? 1 : 0;
    if (!dx && !dy) return;
    const mast = scene.masts.find((m) => m.id === scene.selectedMast);
    if (!mast) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.1 : 0.5;
    const lum = mast.lums.find((l) => l.id === scene.selectedLum);
    if (lum) props.onNudge('aim', lum.id, dx * step, dy * step);
    else props.onNudge('mast', mast.id, dx * step, dy * step);
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'pan' && !d.moved) props.onSelect();
    else if (d?.kind !== 'pan' && d?.moved) props.onDragEnd();
  };

  return (
    <div className="plan" ref={box} tabIndex={0} onKeyDown={onKey} aria-label="План: стрелки двигают выбранную мачту или прицел">
      <canvas
        ref={canvas}
        style={{ width: size.w, height: size.h, cursor: placing ? 'crosshair' : hover ? 'grab' : 'default' }}
        onPointerDown={(e) => {
          box.current?.focus({ preventScroll: true });
          onDown(e);
        }}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => setCursor(null)}
      />
      <div className="plan-tools">
        <button onClick={() => zoom(1.4)} title="Приблизить">+</button>
        <button onClick={() => zoom(1 / 1.4)} title="Отдалить">−</button>
        <button onClick={() => setView(fitView(scene, size.w, size.h))} title="Показать всё">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M1 5V1h4M9 1h4v4M13 9v4H9M5 13H1V9" />
          </svg>
        </button>
      </div>
      {cursor && (
        <div className="probe">
          X {coord(cursor.x)} · Y {coord(cursor.y)}
          {Number.isFinite(cursor.lux) && <b> · {formatLux(cursor.lux)} лк</b>}
        </div>
      )}
      {placing && <div className="hint">Щёлкните на плане, где поставить мачту</div>}
      {!placing && (scene.selectedMast !== undefined) && view && (
        <div className="hint keys">Стрелки — сдвинуть {scene.selectedLum !== undefined ? 'прицел' : 'мачту'} на 0,5 м · с Shift — на 0,1 м</div>
      )}
    </div>
  );
}
