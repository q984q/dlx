import { useEffect, useRef } from 'react';
import { activeGrid, type Project } from '../core/project';
import { drawPlan, fitCamera, type PlanStyle } from '../plan/draw';
import { MapField } from '../plan/map-field';

const W = 320;
const H = 200;
const NONE: ReadonlySet<string> = new Set();

/** Миниатюра проекта: та же карта освещённости, что на плане, но без подписей. */
export function Thumb({ project, light = true }: { project: Project; light?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    // Расчёт отложен, чтобы список появился сразу, а миниатюры дорисовались следом.
    const timer = setTimeout(() => {
      const el = canvas.current;
      const ctx = el?.getContext('2d');
      if (!el || !ctx) return;
      const map = new MapField();
      if (light) map.update(project, activeGrid(project).z, 1600);
      el.width = W * 2;
      el.height = H * 2;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      const style: PlanStyle = {
        theme: 'night',
        layers: { map: light, lines: false, values: false, rays: false },
        picked: NONE,
        linked: NONE,
        mastId: null,
        hover: null,
        text: 11,
        labels: false,
      };
      drawPlan(ctx, W, H, fitCamera(project, W, H, 14), project, null, map, style);
    }, 0);
    return () => clearTimeout(timer);
  }, [project, light]);
  return <canvas ref={canvas} className="thumb" aria-hidden="true" />;
}
