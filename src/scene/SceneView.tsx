import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EYE_HEIGHT, type Observer } from '../core/lighting';
import { intensityAt, summarize, tableOf } from '../core/photometry';
import { luminaireFlux, type Project } from '../core/project';
import { sportOf } from '../core/sports';
import { DEG, frameFromAim } from '../core/vec';
import { Legend } from '../plan/Legend';
import { onUnderlayImage } from '../plan/underlay-image';
import { useMap } from '../plan/use-map';
import { download, fileBase, projectTitle } from '../state/actions';
import { setState, useOutcome, useStore, type Outcome } from '../state/store';
import { lamps, masts, num, short } from '../ui/format';
import { Icon } from '../ui/Icon';
import { verdict } from '../ui/Scoreboard';
import { toggleFullscreen } from '../ui/TopBar';
import { Ground } from './ground';
import { DEFAULT_DETAIL, lookFrom, Rig, world, type RigDetail } from './rig';

interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  ground: Ground;
  rig: Rig;
  draw: () => void;
  fly: (eye: THREE.Vector3, target: THREE.Vector3, fov: number) => void;
}

type Spot = 'overview' | 'stand' | 'player';

export default function SceneView() {
  const project = useStore((s) => s.project)!;
  const key = useStore((s) => s.key);
  const selection = useStore((s) => s.selection);
  const present = useStore((s) => s.present);
  const origin = useStore((s) => s.origin);
  const snapshot = useStore((s) => s.snapshot);
  const [chart, setChart] = useState(false);
  const [rays, setRays] = useState(false);
  const [detail, setDetail] = useState<RigDetail>(DEFAULT_DETAIL);
  // Трибуны, заданные в проекте, показываются всегда; переключатель может их скрыть.
  const detailNow: RigDetail = { ...detail, stands: detail.stands || !!project.stands };
  const outcome = useOutcome()!;
  const map = useMap(project, outcome.shown.z);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  /** Текущий автоматический вид: его пересчитываем, когда меняется размер кадра. */
  const auto = useRef<Spot | null>('overview');
  const goRef = useRef<(to: Spot) => void>(() => {});
  const [failed, setFailed] = useState(false);
  const [spot, setSpot] = useState<Spot>('overview');
  const { results } = outcome;
  const blinded = useMemo(() => results.observers.reduce((a, b) => (b.gr > a.gr ? b : a)), [results]);
  const source = useMemo(() => blindingLamp(project, blinded), [project, blinded]);

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    el.prepend(renderer.domElement);
    renderer.domElement.setAttribute('aria-label', 'Объёмный вид поля. Мышью вращайте, колесом приближайте.');
    const scene = new THREE.Scene();
    scene.background = backdrop();
    // Дальние предметы тонут в темноте: так у газона есть горизонт, а не резкий край.
    scene.fog = new THREE.Fog('#080e13', 380, 1100);
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 3000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.maxPolarAngle = Math.PI / 2 - 0.005;
    controls.maxDistance = 900;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    const ground = new Ground();
    const rig = new Rig();
    scene.add(ground.group, rig.group);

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

    // Плавный перелёт между видами: камера едет, а не прыгает.
    const flight = { on: false, from: 0, dur: 0, eye0: new THREE.Vector3(), eye1: new THREE.Vector3(), at0: new THREE.Vector3(), at1: new THREE.Vector3(), fov0: 42, fov1: 42 };
    const step = () => {
      if (!flight.on) return;
      const t = Math.min(1, (performance.now() - flight.from) / flight.dur);
      const ease = 1 - (1 - t) ** 3;
      camera.position.lerpVectors(flight.eye0, flight.eye1, ease);
      controls.target.lerpVectors(flight.at0, flight.at1, ease);
      camera.fov = flight.fov0 + (flight.fov1 - flight.fov0) * ease;
      camera.updateProjectionMatrix();
      controls.update();
      draw();
      if (t < 1) requestAnimationFrame(step);
      else flight.on = false;
    };
    const fly = (eye: THREE.Vector3, target: THREE.Vector3, fov: number, dur = 900) => {
      flight.eye0.copy(camera.position);
      flight.eye1.copy(eye);
      flight.at0.copy(controls.target);
      flight.at1.copy(target);
      flight.fov0 = camera.fov;
      flight.fov1 = fov;
      flight.from = performance.now();
      flight.dur = dur;
      flight.on = true;
      requestAnimationFrame(step);
    };

    controls.addEventListener('change', draw);
    controls.addEventListener('start', () => {
      flight.on = false;
      auto.current = null;
    });
    const observer = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return;
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      // Покадровый вид подгоняем под новый размер: открыли показ — поле снова вписано в кадр.
      const autoSpot = auto.current;
      if (autoSpot) goRef.current(autoSpot);
      else draw();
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

    stage.current = { renderer, scene, camera, controls, ground, rig, draw, fly };
    return () => {
      cancelAnimationFrame(queued);
      observer.disconnect();
      controls.dispose();
      ground.dispose();
      rig.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      if (scene.background instanceof THREE.Texture) scene.background.dispose();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.ground.update(
      { ground: project.ground, pitch: project.pitch, underlay: project.underlay },
      map,
      results.fifa.eh.avg,
      project.maintenance,
      chart,
      sportOf(project).place === 'hall',
    );
    s.draw();
  }, [project, map, results, chart]);

  // Подложка грузится асинхронно: когда пришла, поверхность и сцена перерисовываются.
  useEffect(
    () =>
      onUnderlayImage(() => {
        const s = stage.current;
        if (!s) return;
        s.ground.refresh();
        s.draw();
      }),
    [],
  );

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    const picked = new Set(
      selection.kind === 'lamps' ? selection.ids : selection.kind === 'mast' ? project.luminaires.filter((l) => l.mastId === selection.id).map((l) => l.id) : [],
    );
    s.rig.rebuild(project, picked, rays, detailNow);
    s.draw();
  }, [project, selection, rays, detail]);

  const go = (to: Spot, animate = true) => {
    const s = stage.current;
    if (!s) return;
    auto.current = to;
    setSpot(to);
    const [eye, target] = viewpoint(to, project, blinded, source, s.camera.aspect);
    const fov = to === 'player' ? 70 : to === 'stand' ? 54 : 50;
    s.controls.maxPolarAngle = to === 'player' ? Math.PI * 0.62 : Math.PI / 2 - 0.005;
    if (animate) s.fly(eye, target, fov);
    else {
      s.camera.position.copy(eye);
      s.controls.target.copy(target);
      s.camera.fov = fov;
      s.camera.updateProjectionMatrix();
      s.controls.update();
      s.draw();
    }
  };
  useEffect(() => {
    goRef.current = go;
  });

  useEffect(() => {
    go('overview', false);
    // При открытии камера сразу встаёт на место, дальше виды сменяются плавно.
    const timer = setTimeout(() => go('overview', false), 60);
    return () => clearTimeout(timer);
  }, [key]);

  useEffect(() => {
    if (!snapshot) return;
    // Ждём пересчёта размеров: окно уже закрылось, поле стало на весь экран.
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const s = stage.current;
        const el = host.current;
        if (!s || !el || !el.clientWidth) return;
        // Снимок делаем в двойном разрешении: так его не стыдно вставить в презентацию.
        const ratio = Math.min(2, window.devicePixelRatio || 1) * 2;
        const restore = () => {
          s.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
          s.renderer.setSize(el.clientWidth, el.clientHeight, false);
          s.draw();
          setState({ snapshot: null });
        };
        s.renderer.setPixelRatio(ratio);
        s.renderer.setSize(el.clientWidth, el.clientHeight, false);
        s.camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
        s.camera.updateProjectionMatrix();
        s.camera.updateMatrixWorld();
        s.rig.face(s.camera);
        s.renderer.render(s.scene, s.camera);
        const canvas = s.renderer.domElement;
        canvas.toBlob((blob) => {
          if (blob) download(`${fileBase()}, 3D.png`, blob);
          restore();
        }, 'image/png');
      }),
    );
    return () => cancelAnimationFrame(raf);
  }, [snapshot]);

  if (failed) {
    return (
      <div className="scene-failed">
        <p>Браузер не дал включить трёхмерную графику (WebGL). План и отчёт работают без неё.</p>
      </div>
    );
  }
  return (
    <div className={`stage${present ? ' is-present' : ''}`}>
      <div className="stage-canvas" ref={host}>
        {present && <PresentCard project={project} outcome={outcome} origin={origin} />}
      </div>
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
          {!present && (
            <button aria-pressed={rays} onClick={() => setRays(!rays)}>
              Лучи
            </button>
          )}
          {!present && (
            <button
              aria-pressed={detail.lattice}
              onClick={() => setDetail({ ...detail, lattice: !detail.lattice })}
              title="Решётчатые мачты вместо трубчатых: четыре пояса, кольца и раскосы"
            >
              Решётка
            </button>
          )}
          {!present && (
            <button
              aria-pressed={detail.fence}
              onClick={() => setDetail({ ...detail, fence: !detail.fence })}
              title="Ограда по периметру участка: столбы, нитки и сетка"
            >
              Ограда
            </button>
          )}
          {!present && (
            <button
              aria-pressed={detailNow.stands}
              onClick={() => setDetail({ ...detail, stands: !detailNow.stands })}
              title="Трибуны вдоль бровок: ряды, подъём и отступ задаются в свойствах проекта. В расчёт не входят"
            >
              Трибуны
            </button>
          )}
        </div>
        <div className="chips is-end" role="group" aria-label="Экран">
          <button onClick={() => setState({ snapshot: Date.now() })} title="Сохранить снимок" aria-label="Сохранить снимок">
            <Icon name="camera" />
          </button>
          <button onClick={toggleFullscreen} title="Во весь экран" aria-label="Во весь экран">
            <Icon name="fit" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Карточка для клиента: что за объект и что получилось. */
function PresentCard({ project, outcome, origin }: { project: Project; outcome: Outcome; origin: string }) {
  const { ok, text } = verdict(outcome.criteria);
  const pick = (id: string) => outcome.criteria.find((c) => c.id === id);
  const avg = pick('avg') ?? pick('ev0');
  const u2 = pick('u2');
  const gr = pick('gr');
  return (
    <div className="present-card">
      <h1>{projectTitle(project, origin)}</h1>
      <p>
        {short(project.pitch.l)} × {short(project.pitch.w)} м · {lamps(project.luminaires.length)} · {masts(project.masts.length)}
      </p>
      <dl>
        {avg && (
          <div>
            <dt>Освещённость</dt>
            <dd>{num(avg.value, 0)} лк</dd>
          </div>
        )}
        {u2 && (
          <div>
            <dt>Равномерность</dt>
            <dd>{num(u2.value, 2)}</dd>
          </div>
        )}
        {gr && (
          <div>
            <dt>GR</dt>
            <dd>{num(gr.value, 0)}</dd>
          </div>
        )}
      </dl>
      <span className={`present-verdict ${ok ? 'is-pass' : 'is-fail'}`}>
        <Icon name={ok ? 'check' : 'cross'} size={15} />
        {text}
      </span>
      <span className="present-hint">Вращайте мышью, колесо — приблизить</span>
    </div>
  );
}

function backdrop(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const sky = ctx.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, '#0a121a');
  sky.addColorStop(0.62, '#0b141c');
  sky.addColorStop(1, '#050a0e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 4, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function viewpoint(to: Spot, p: Project, blinded: Observer, source: [number, number, number] | null, aspect: number): [THREE.Vector3, THREE.Vector3] {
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
  // Обзор: камера отходит так, чтобы в кадр попали и поле, и мачты, и занимает кадр целиком.
  const points: THREE.Vector3[] = [];
  const corners: [number, number][] = [
    [cx - p.ground.l / 2, cy - p.ground.w / 2],
    [cx + p.ground.l / 2, cy - p.ground.w / 2],
    [cx - p.ground.l / 2, cy + p.ground.w / 2],
    [cx + p.ground.l / 2, cy + p.ground.w / 2],
    ...p.masts.map((m): [number, number] => [m.x, m.y]),
  ];
  for (const [x, y] of corners) points.push(world([x, y, 0]), world([x, y, Math.max(6, mastsTop(p, x, y))]));
  const box = new THREE.Box3().setFromPoints(points);
  const from = new THREE.Vector3(l >= w ? -0.5 : -0.4, 0.84, l >= w ? 0.5 : 0.72).normalize();
  // Два прохода: сначала подбираем дистанцию, потом сдвигаем точку взгляда к центру содержимого
  // и подбираем дистанцию заново — после сдвига крайние точки проецируются иначе.
  let target = box.getCenter(new THREE.Vector3());
  let far = 0;
  for (let pass = 0; pass < 2; pass++) {
    const fit = frame(points, target, from, 50, aspect);
    far = fit.far;
    target = target.clone().addScaledVector(fit.up, fit.shift);
  }
  return [target.clone().addScaledVector(from, far), target];
}

/**
 * Насколько далеко отодвинуть камеру и насколько поднять точку взгляда: считаем по крайним точкам сцены,
 * а не по описанной сфере — иначе плоское поле занимает половину кадра, а вокруг пустота.
 */
function frame(points: THREE.Vector3[], center: THREE.Vector3, from: THREE.Vector3, fov: number, aspect: number) {
  const forward = from.clone().negate();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const tanV = Math.tan((fov * DEG) / 2);
  const tanH = tanV * Math.max(0.35, aspect);
  let far = 0;
  for (const point of points) {
    const v = point.clone().sub(center);
    const z = v.dot(forward);
    // Глубина точки от камеры — far + z: точки перед целью ближе, поэтому запас им нужен больше.
    far = Math.max(far, Math.abs(v.dot(up)) / tanV - z, Math.abs(v.dot(right)) / tanH - z);
  }
  far = Math.max(32, far * 1.08);
  // Центруем по вертикали: сверху остаётся место под верхушки мачт, снизу — под их основания.
  let low = Infinity;
  let high = -Infinity;
  for (const point of points) {
    const v = point.clone().sub(center);
    const depth = Math.max(1, far + v.dot(forward));
    const projected = (v.dot(up) * far) / depth;
    low = Math.min(low, projected);
    high = Math.max(high, projected);
  }
  return { far, shift: (low + high) / 2, up };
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
