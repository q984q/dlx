import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EYE_HEIGHT } from '../core/lighting';
import { intensityAt, summarize, tableOf } from '../core/photometry';
import { luminaireFlux, type Project } from '../core/project';
import { DEG, frameFromAim } from '../core/vec';
import { Legend } from '../plan/Legend';
import { useMap } from '../plan/use-map';
import { setState, useOutcome, useStore } from '../state/store';
import type { Observer } from '../core/lighting';
import { num } from '../ui/format';
import { Ground } from './ground';
import { lookFrom, Rig, world } from './rig';

interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  ground: Ground;
  rig: Rig;
  draw: () => void;
}

type Spot = 'overview' | 'stand' | 'player';

export default function SceneView() {
  const project = useStore((s) => s.project)!;
  const key = useStore((s) => s.key);
  const selection = useStore((s) => s.selection);
  const [chart, setChart] = useState(false);
  const [rays, setRays] = useState(false);
  const outcome = useOutcome()!;
  const map = useMap(project, outcome.shown.z);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [failed, setFailed] = useState(false);
  const [spot, setSpot] = useState<Spot>('overview');
  const { results } = outcome;
  const blinded = useMemo(() => results.observers.reduce((a, b) => (b.gr > a.gr ? b : a)), [results]);
  const source = useMemo(() => blindingLamp(project, blinded), [project, blinded]);

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setClearColor('#070b10');
    el.prepend(renderer.domElement);
    renderer.domElement.setAttribute('aria-label', 'Объёмный вид поля. Мышью вращайте, колесом приближайте.');
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 3000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.maxPolarAngle = Math.PI / 2 - 0.005;
    controls.maxDistance = 600;
    const ground = new Ground();
    const rig = new Rig();
    scene.add(ground.mesh, rig.group);

    let queued = 0;
    const draw = () => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        camera.updateMatrixWorld();
        rig.face(camera);
        renderer.render(scene, camera);
      });
    };
    controls.addEventListener('change', draw);
    const observer = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return;
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      draw();
    });
    observer.observe(el);

    // Щелчок без вращения выбирает прожектор или мачту.
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      const hit = rig.pick(ray);
      setState({
        selection: hit?.lampId ? { kind: 'lamps', ids: [hit.lampId] } : hit?.mastId ? { kind: 'mast', id: hit.mastId } : { kind: 'none' },
      });
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    stage.current = { renderer, scene, camera, controls, ground, rig, draw };
    return () => {
      cancelAnimationFrame(queued);
      observer.disconnect();
      controls.dispose();
      ground.dispose();
      rig.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.ground.update(project.ground, project.pitch, map, results.fifa.eh.avg, project.maintenance, chart);
    s.draw();
  }, [project, map, results, chart]);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    const picked = new Set(
      selection.kind === 'lamps' ? selection.ids : selection.kind === 'mast' ? project.luminaires.filter((l) => l.mastId === selection.id).map((l) => l.id) : [],
    );
    s.rig.rebuild(project, picked, rays);
    s.draw();
  }, [project, selection, rays]);

  const go = (to: Spot) => {
    const s = stage.current;
    if (!s) return;
    setSpot(to);
    const [eye, target] = viewpoint(to, project, blinded, source);
    s.camera.fov = to === 'player' ? 70 : to === 'stand' ? 54 : 50;
    s.camera.updateProjectionMatrix();
    s.camera.position.copy(eye);
    s.controls.target.copy(target);
    // Глаза игрока ниже предела вращения, поэтому камера смотрит вверх только в этом виде.
    s.controls.maxPolarAngle = to === 'player' ? Math.PI * 0.62 : Math.PI / 2 - 0.005;
    s.controls.update();
    s.draw();
  };
  useEffect(() => go('overview'), [key]);

  if (failed) {
    return (
      <div className="scene-failed">
        <p>Браузер не дал включить трёхмерную графику (WebGL). План и отчёт работают без неё.</p>
      </div>
    );
  }
  return (
    <div className="stage">
      <div className="stage-canvas" ref={host} />
      <div className="stage-bar">
        {chart && <Legend map={map} />}
        <div className="chips" role="group" aria-label="Откуда смотреть">
          <button aria-pressed={spot === 'overview'} onClick={() => go('overview')}>
            Обзор
          </button>
          <button aria-pressed={spot === 'stand'} onClick={() => go('stand')}>
            С трибуны
          </button>
          <button aria-pressed={spot === 'player'} onClick={() => go('player')} title="Место и направление взгляда, где слепит сильнее всего">
            Глазами игрока, GR {num(blinded.gr)}
          </button>
        </div>
        <div className="chips" role="group" aria-label="Что показать">
          <button aria-pressed={chart} onClick={() => setChart(!chart)}>
            Карта
          </button>
          <button aria-pressed={rays} onClick={() => setRays(!rays)}>
            Лучи
          </button>
        </div>
      </div>
    </div>
  );
}

function viewpoint(to: Spot, p: Project, blinded: Observer, source: [number, number, number] | null): [THREE.Vector3, THREE.Vector3] {
  const { cx, cy, l, w } = p.pitch;
  if (to === 'player') {
    // Игрок смотрит туда, где слепит сильнее всего.
    const eye = world([blinded.x, blinded.y, EYE_HEIGHT]);
    return [eye, source ? world([source[0], source[1], source[2] - 9]) : lookFrom(blinded.x, blinded.y, EYE_HEIGHT, blinded.azimuth, -12)[1]];
  }
  if (to === 'stand') {
    const eye = world([cx - l * 0.04, cy - w / 2 - 22, 15]);
    return [eye, world([cx, cy - w * 0.12, 5])];
  }
  // Обзор: камера отходит так, чтобы в кадр попали и поле, и мачты.
  const box = new THREE.Box3();
  const corners: [number, number][] = [
    [cx - p.ground.l / 2, cy - p.ground.w / 2],
    [cx + p.ground.l / 2, cy - p.ground.w / 2],
    [cx - p.ground.l / 2, cy + p.ground.w / 2],
    [cx + p.ground.l / 2, cy + p.ground.w / 2],
    ...p.masts.map((m): [number, number] => [m.x, m.y]),
  ];
  for (const [x, y] of corners) {
    box.expandByPoint(world([x, y, 0]));
    box.expandByPoint(world([x, y, Math.max(6, mastsTop(p, x, y))]));
  }
  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getSize(new THREE.Vector3()).length() / 2;
  const from = new THREE.Vector3(l >= w ? -0.62 : -0.45, 0.5, l >= w ? 0.6 : 0.78).normalize();
  const far = Math.max(40, (radius / Math.tan((25 * DEG))) * 0.8);
  return [center.clone().addScaledVector(from, far), center];
}

const mastsTop = (p: Project, x: number, y: number) => p.masts.find((m) => m.x === x && m.y === y)?.h ?? 0;

/** Прожектор, который светит в глаза наблюдателю сильнее остальных. */
function blindingLamp(p: Project, o: Observer): [number, number, number] | null {
  let best: [number, number, number] | null = null;
  let bestValue = 0;
  const view: [number, number, number] = [Math.cos(o.azimuth * DEG), Math.sin(o.azimuth * DEG), -Math.tan(2 * DEG)];
  for (const l of p.luminaires) {
    const type = p.types.find((t) => t.id === l.typeId);
    if (!type) continue;
    const v: [number, number, number] = [l.pos[0] - o.x, l.pos[1] - o.y, l.pos[2] - EYE_HEIGHT];
    const d = Math.hypot(...v);
    const to: [number, number, number] = [v[0] / d, v[1] / d, v[2] / d];
    if (to[0] * view[0] + to[1] * view[1] + to[2] * view[2] < 0.25) continue;
    const f = frameFromAim(l.pos, l.aim, l.roll);
    const value = intensityAt(tableOf(type), to[0] * f.dir[0] + to[1] * f.dir[1] + to[2] * f.dir[2], 0, 0) * (luminaireFlux(l, type) / 1000 / summarize(type).peak);
    if (value > bestValue) {
      bestValue = value;
      best = [l.pos[0], l.pos[1], l.pos[2]];
    }
  }
  return best;
}
