import { useEffect, useRef, useState } from 'react';
import { pitchFrame, snapToFrame } from '../project/frame';
import { drawPlan, fitView, hitTest, toScreen, toWorld, type PlanScene, type View } from '../render/drawPlan';
import { coord, formatLux, short } from '../render/colormap';

interface Props {
  scene: PlanScene;
  /** The view is re-fitted when this changes. */
  fitKey: string;
  placing: boolean;
  onPlace: (x: number, y: number) => void;
  /** True while the plan waits for a rectangle to be dragged for a new calculation plane. */
  drawing: boolean;
  onDrawPlane: (corners: { x0: number; y0: number; x1: number; y1: number }) => void;
  /** A corner of the selected plane was dragged: its new centre and sides, in metres. */
  onResizePlane: (id: string, shape: { x: number; y: number; width: number; height: number }) => void;
  /** The centre handle of the selected plane was dragged: the plane keeps its size and turn. */
  onMovePlane: (id: string, x: number, y: number) => void;
  /** Arrow keys move the selected plane by a step, one undo step per press. */
  onNudgePlane: (id: string, dx: number, dy: number) => void;
  onSelectPlane: (id: string) => void;
  onSelect: (mast?: number, lum?: number) => void;
  /** A click on a stand, a building or a ready-made model: the panels follow the pick. */
  onPickObject?: (hit: { kind: 'stand' | 'building'; index: number } | { kind: 'decor'; id: string }) => void;
  /** Dragging one mast moves every mast: the layout is shifted rigidly, aim points stay put. */
  linked?: boolean;
  /** Targets of all masts, with the layout unchanged: the call the linked drag makes. */
  onDragMasts?: (to: { id: number; x: number; y: number }[]) => void;
  onDragStart: (kind: 'aim' | 'mast' | 'plane') => void;
  onDragEnd: () => void;
  onDragAim: (lum: number, x: number, y: number) => void;
  onDragMast: (mast: number, x: number, y: number) => void;
  /** Maintained horizontal illuminance at a point of the calculation plane. */
  probe: (x: number, y: number) => number;
  /** Arrow keys move the selected mast or aim point; Shift makes the step finer. */
  onNudge: (kind: 'aim' | 'mast', id: number, dx: number, dy: number) => void;
}

type Drag =
  | { kind: 'pan'; px: number; py: number; view: View; moved: boolean; plane?: string }
  | { kind: 'plane'; x0: number; y0: number; x1: number; y1: number }
  | {
      kind: 'corner';
      id: string;
      /** The corner that stays put: the opposite one, in world metres. */
      fx: number;
      fy: number;
      ax: [number, number, number];
      ay: [number, number, number];
      px: number;
      py: number;
      moved: boolean;
    }
  | {
      kind: 'move';
      id: string;
      px: number;
      py: number;
      /** Where the pointer started, in world metres, and the centre at that moment. */
      wx0: number;
      wy0: number;
      cx: number;
      cy: number;
      moved: boolean;
    }
  | { kind: 'aim'; lum: number; px: number; py: number; moved: boolean }
  | {
      kind: 'mast';
      mast: number;
      px: number;
      py: number;
      dx: number;
      dy: number;
      moved: boolean;
      /** Where every mast stood when the drag began, and where the dragged one stood: the link. */
      start?: { id: number; x: number; y: number }[];
      ox?: number;
      oy?: number;
    };

export function PlanView(props: Props) {
  const { scene, fitKey, placing, drawing } = props;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number; lux: number } | null>(null);
  const [hover, setHover] = useState(false);
  /** The pointer is over a planted mast: the cursor says it will not move. */
  const [locked, setLocked] = useState(false);
  /** Which handle of the selected plane the pointer is over, so the cursor says what will happen. */
  const [handle, setHandle] = useState<'corner' | 'centre' | null>(null);
  const drag = useRef<Drag | null>(null);
  const fitted = useRef('');
  /** The rectangle being dragged for a new plane, drawn on top of the plan. */
  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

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
    if (draft) {
      // The rectangle under the mouse, with its size, so the plane is measured before it exists.
      const [ax, ay] = toScreen(view, size.w, size.h, Math.min(draft.x0, draft.x1), Math.max(draft.y0, draft.y1));
      const [bx, by] = toScreen(view, size.w, size.h, Math.max(draft.x0, draft.x1), Math.min(draft.y0, draft.y1));
      const w = bx - ax;
      const h = by - ay;
      ctx.fillStyle = 'rgba(255,201,77,0.16)';
      ctx.fillRect(ax, ay, w, h);
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = 'rgba(255,209,102,0.95)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(ax, ay, w, h);
      ctx.setLineDash([]);
      const text = `${short(Math.abs(draft.x1 - draft.x0))} × ${short(Math.abs(draft.y1 - draft.y0))} м`;
      ctx.font = "600 12px 'Inter Variable', system-ui, sans-serif";
      const tw = ctx.measureText(text).width + 12;
      const tx = Math.min(Math.max(ax + w / 2 - tw / 2, 4), size.w - tw - 4);
      const ty = Math.max(ay - 22, 4);
      ctx.fillStyle = 'rgba(10,14,22,0.85)';
      ctx.fillRect(tx, ty, tw, 18);
      ctx.fillStyle = '#ffe6a8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, tx + tw / 2, ty + 9);
    }
    // Handles on the selected plane: its size is set by numbers, but the corners are worth dragging.
    const chosen = scene.planes?.find((p) => p.selected);
    if (chosen && view && !draft) {
      for (const [wx, wy] of cornersOf(chosen.grid)) {
        const [sx, sy] = toScreen(view, size.w, size.h, wx, wy);
        ctx.fillStyle = 'rgba(10,14,22,0.9)';
        ctx.fillRect(sx - 5, sy - 5, 10, 10);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(sx - 3, sy - 3, 6, 6);
      }
      // A diamond in the middle: the corner handles change the size, this one changes the place.
      const [mx, my] = toScreen(view, size.w, size.h, chosen.grid.center[0], chosen.grid.center[1]);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(10,14,22,0.9)';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(-4, -4, 8, 8);
      ctx.restore();
    }
  }, [scene, view, size, draft]);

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

  /** Corners of a plane in world metres, in the order of its own axes. */
  const cornersOf = (g: { center: number[]; ax: number[]; ay: number[]; width: number; height: number }) =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([su, sv]) => [
      g.center[0] + (g.ax[0] * su * g.width) / 2 + (g.ay[0] * sv * g.height) / 2,
      g.center[1] + (g.ax[1] * su * g.width) / 2 + (g.ay[1] * sv * g.height) / 2,
    ]);

  /** The corner of the selected plane under the pointer, if any: these are the handles to drag. */
  const cornerAt = (px: number, py: number) => {
    if (!view) return null;
    const chosen = scene.planes?.find((p) => p.selected);
    // A vertical plane from a .dlx has no rectangle on the plan to drag by its corners.
    if (!chosen || Math.abs(chosen.grid.ax[2]) > 1e-6 || Math.abs(chosen.grid.ay[2]) > 1e-6) return null;
    const corners = cornersOf(chosen.grid);
    for (let k = 0; k < 4; k++) {
      const [sx, sy] = toScreen(view, size.w, size.h, corners[k][0], corners[k][1]);
      if (Math.hypot(sx - px, sy - py) <= 10) return { id: chosen.grid.id, grid: chosen.grid, corners, k };
    }
    return null;
  };

  /** The centre handle of the selected plane under the pointer, if any. */
  const centreAt = (px: number, py: number) => {
    if (!view) return null;
    const chosen = scene.planes?.find((p) => p.selected);
    if (!chosen) return null;
    const [sx, sy] = toScreen(view, size.w, size.h, chosen.grid.center[0], chosen.grid.center[1]);
    return Math.hypot(sx - px, sy - py) <= 11 ? chosen.grid : null;
  };

  const local = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const snap = (v: number, fine: boolean) => (fine ? Math.round(v * 10) / 10 : Math.round(v * 2) / 2);
  /**
   * A point rounded to the grid of the pitch, not of the world: 0,5 m along its own axes, 0,1 m with
   * Shift. On a field turned by a few degrees a grid of X and Y would put a mast a few centimetres
   * off the line it is meant to stand on; the frame of the field never does.
   */
  const frame = scene.field ? pitchFrame(scene.field) : undefined;
  const onGrid = (x: number, y: number, fine: boolean): [number, number] =>
    frame ? snapToFrame(frame, x, y, fine) : [snap(x, fine), snap(y, fine)];

  /** The smallest plane under the cursor: overlapping planes are picked from the top one down. */
  const planeAt = (x: number, y: number): string | undefined => {
    const hit = scene.planes
      ?.filter(({ grid }) => {
        const dx = x - grid.center[0];
        const dy = y - grid.center[1];
        const u = dx * grid.ax[0] + dy * grid.ax[1];
        const v = dx * grid.ay[0] + dy * grid.ay[1];
        return Math.abs(u) <= grid.width / 2 && Math.abs(v) <= grid.height / 2;
      })
      .sort((a, b) => a.grid.width * a.grid.height - b.grid.width * b.grid.height);
    return hit?.[0]?.grid.id;
  };

  const onDown = (e: React.PointerEvent) => {
    if (!view) return;
    const [px, py] = local(e);
    const [x, y] = toWorld(view, size.w, size.h, px, py);
    if (placing) {
      const [gx, gy] = onGrid(x, y, e.shiftKey);
      props.onPlace(gx, gy);
      return;
    }
    if (drawing) {
      // A rectangle from the first corner: the plane is made when the mouse is let go.
      const corner = { x0: snap(x, e.shiftKey), y0: snap(y, e.shiftKey), x1: snap(x, e.shiftKey), y1: snap(y, e.shiftKey) };
      setDraft(corner);
      drag.current = { kind: 'plane', ...corner };
      canvas.current!.setPointerCapture(e.pointerId);
      return;
    }
    const corner = cornerAt(px, py);
    if (corner) {
      // The opposite corner stays put; the plane keeps its turn and only changes its sides.
      const [fx, fy] = corner.corners[(corner.k + 2) % 4];
      drag.current = {
        kind: 'corner',
        id: corner.id,
        fx,
        fy,
        ax: corner.grid.ax as [number, number, number],
        ay: corner.grid.ay as [number, number, number],
        px,
        py,
        moved: false,
      };
      canvas.current!.setPointerCapture(e.pointerId);
      return;
    }
    const centre = centreAt(px, py);
    if (centre) {
      drag.current = {
        kind: 'move',
        id: centre.id,
        px,
        py,
        wx0: x,
        wy0: y,
        cx: centre.center[0],
        cy: centre.center[1],
        moved: false,
      };
      canvas.current!.setPointerCapture(e.pointerId);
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
      if (mast.fixed) {
        // A planted mast stays put; the drag pans the plan instead, and the aim crosses are the only
        // handles on this mast that still move.
        drag.current = { kind: 'pan', px, py, view, moved: false, plane: planeAt(x, y) };
        canvas.current!.setPointerCapture(e.pointerId);
        return;
      }
      const [mx, my] = toScreen(view, size.w, size.h, mast.x, mast.y);
      // With the link on, the whole group is carried by the same offset: the picture keeps its shape.
      const linked = props.linked && scene.masts.length > 1 && !!props.onDragMasts;
      drag.current = {
        kind: 'mast',
        mast: hit.mast,
        px,
        py,
        dx: mx - px,
        dy: my - py,
        moved: false,
        ...(linked ? { start: scene.masts.map((m) => ({ id: m.id, x: m.x, y: m.y })), ox: mast.x, oy: mast.y } : {}),
      };
    } else if (hit?.kind === 'stand' || hit?.kind === 'building') {
      // Everything in the object is picked by a click, not only the masts: a stand, a block of a
      // building, a ready-made model. The drag that follows pans the plan, as on the bare ground.
      props.onPickObject?.({ kind: hit.kind, index: hit.kind === 'stand' ? hit.stand : hit.building });
      drag.current = { kind: 'pan', px, py, view, moved: false, plane: planeAt(x, y) };
    } else if (hit?.kind === 'decor') {
      props.onPickObject?.({ kind: 'decor', id: hit.decor });
      drag.current = { kind: 'pan', px, py, view, moved: false, plane: planeAt(x, y) };
    } else if (hit?.kind === 'plane') {
      // A click inside a plane chooses it: its numbers, its size and its masts come to the panels.
      props.onSelectPlane(hit.plane);
      drag.current = { kind: 'pan', px, py, view, moved: false, plane: hit.plane };
    } else {
      drag.current = { kind: 'pan', px, py, view, moved: false, plane: planeAt(x, y) };
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!view) return;
    const [px, py] = local(e);
    const [x, y] = toWorld(view, size.w, size.h, px, py);
    const d = drag.current;
    if (!d) {
      setCursor({ x, y, lux: props.probe(x, y) });
      const over = hitTest(scene, view, size.w, size.h, px, py);
      setHover(!!over || (!drawing && planeAt(x, y) !== undefined));
      setLocked(over?.kind === 'mast' && scene.masts.find((m) => m.id === over.mast)?.fixed === true);
      setHandle(cornerAt(px, py) ? 'corner' : centreAt(px, py) ? 'centre' : null);
      return;
    }
    if (d.kind === 'plane') {
      const next = { x0: d.x0, y0: d.y0, x1: snap(x, e.shiftKey), y1: snap(y, e.shiftKey) };
      setDraft(next);
      drag.current = { kind: 'plane', ...next };
      setCursor({ x, y, lux: NaN });
      return;
    }
    if (d.kind === 'corner') {
      if (!d.moved && Math.hypot(px - d.px, py - d.py) < 3) return;
      if (!d.moved) props.onDragStart('plane');
      d.moved = true;
      const wx = snap(x, e.shiftKey);
      const wy = snap(y, e.shiftKey);
      const side = (v: number, was: number) => (Math.abs(v) < 0.5 ? Math.sign(v || was) * 0.5 : v);
      const du = side((wx - d.fx) * d.ax[0] + (wy - d.fy) * d.ax[1], 1);
      const dv = side((wx - d.fx) * d.ay[0] + (wy - d.fy) * d.ay[1], 1);
      const cx = d.fx + (d.ax[0] * du + d.ay[0] * dv) / 2;
      const cy = d.fy + (d.ax[1] * du + d.ay[1] * dv) / 2;
      const round = (v: number) => Math.round(v * 100) / 100;
      props.onResizePlane(d.id, { x: round(cx), y: round(cy), width: round(Math.abs(du)), height: round(Math.abs(dv)) });
      setCursor({ x, y, lux: NaN });
      return;
    }
    if (d.kind === 'move') {
      if (!d.moved && Math.hypot(px - d.px, py - d.py) < 3) return;
      if (!d.moved) props.onDragStart('plane');
      d.moved = true;
      props.onMovePlane(d.id, snap(d.cx + (x - d.wx0), e.shiftKey), snap(d.cy + (y - d.wy0), e.shiftKey));
      setCursor({ x, y, lux: NaN });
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
      const [ax, ay] = onGrid(x, y, e.shiftKey);
      props.onDragAim(d.lum, ax, ay);
    } else {
      const [mx, my] = toWorld(view, size.w, size.h, px + d.dx, py + d.dy);
      const [tx, ty] = onGrid(mx, my, e.shiftKey);
      if (d.start && props.onDragMasts) {
        const offX = tx - (d.ox ?? tx);
        const offY = ty - (d.oy ?? ty);
        props.onDragMasts(d.start.map((m) => ({ id: m.id, x: Math.round((m.x + offX) * 100) / 100, y: Math.round((m.y + offY) * 100) / 100 })));
      } else {
        props.onDragMast(d.mast, tx, ty);
      }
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
    const plane = scene.planes?.find((p) => p.selected)?.grid;
    if (!mast && !plane) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.1 : 0.5;
    // Arrows step along the axes of the pitch, as the mouse does: on a turned field X and Y are not
    // the directions the plan is drawn in.
    const [sx, sy] = frame ? [frame.eu[0] * dx + frame.ev[0] * dy, frame.eu[1] * dx + frame.ev[1] * dy] : [dx, dy];
    if (!mast) {
      props.onNudgePlane(plane!.id, dx * step, dy * step);
      return;
    }
    const lum = mast.lums.find((l) => l.id === scene.selectedLum);
    if (lum) props.onNudge('aim', lum.id, sx * step, sy * step);
    else if (!mast.fixed) props.onNudge('mast', mast.id, sx * step, sy * step);
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'plane') {
      setDraft(null);
      const width = Math.abs(d.x1 - d.x0);
      const height = Math.abs(d.y1 - d.y0);
      if (Math.min(width, height) >= 0.5) props.onDrawPlane({ x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 });
      return;
    }
    if (d?.kind === 'pan' && !d.moved) {
      if (d.plane) props.onSelectPlane(d.plane);
      else props.onSelect();
    } else if (d?.kind === 'move') {
      if (d.moved) props.onDragEnd();
      else props.onSelectPlane(d.id);
    } else if (d?.kind === 'mast' || d?.kind === 'aim' || d?.kind === 'corner') {
      if (d.moved) props.onDragEnd();
    }
  };

  return (
    <div className="plan" ref={box} tabIndex={0} onKeyDown={onKey} aria-label="План: стрелки двигают выбранную мачту, прицел или плоскость">
      <canvas
        ref={canvas}
        style={{
          width: size.w,
          height: size.h,
          cursor:
            placing || drawing
              ? 'crosshair'
              : handle === 'corner'
                ? 'nwse-resize'
                : handle === 'centre'
                  ? 'move'
                  : locked
                    ? 'not-allowed'
                    : hover
                      ? 'grab'
                      : 'default',
        }}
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
      {drawing && <div className="hint">Потяните мышью по плану от угла к углу — это будет плоскость</div>}
      {props.linked && !placing && !drawing && scene.masts.length > 1 && (
        <div className="hint link">Мачты связаны: тянете одну — едут все</div>
      )}
      {!placing && !drawing && scene.selectedMast !== undefined && view && (
        <div className="hint keys">Стрелки — сдвинуть {scene.selectedLum !== undefined ? 'прицел' : 'мачту'} на 0,5 м · с Shift — на 0,1 м</div>
      )}
      {!placing && !drawing && scene.selectedMast === undefined && scene.planes?.some((p) => p.selected) && view && (
        <div className="hint keys">
          Углы — размер, ромб в центре — сдвинуть плоскость · стрелки — на 0,5 м, с Shift — на 0,1 м
        </div>
      )}
    </div>
  );
}
