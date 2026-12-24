import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, Footprints, Lightbulb, RotateCcw, RotateCw, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Grid, Project } from '../model';
import { eyeHeightOf, gaze, glareVerdict, personShadow, viewFigures, type Viewer, type ViewFigures } from '../calc/observer';
import { color, fmt, formatLux } from '../render/colormap';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { getModel } from '../render3d/modelStore';
import { whenSurfacesReady } from '../render3d/surfaces';
import { Stadium, type CameraPreset, type Pick3D, type StadiumView } from '../render3d/stadium';

interface Props {
  project: Project;
  grid?: Grid;
  scaleMax: number;
  aims: boolean;
  selectedMast?: number;
  selectedLum?: number;
  /** Keeps the camera exposure of this project across remounts. */
  exposure?: { current: number };
  /** A backdrop without any controls (the welcome screen). */
  backdrop?: boolean;
  /** Name tags of the masts; off by default in a dense project. */
  labels?: boolean;
  /** Glare rating the chosen norm allows; the person panel compares with it. */
  grLimit?: number;
  /** Min, average and max of the calculation: the legend says what the colours mean. */
  stats?: { min: number; avg: number; max: number };
  /** What a click in the picture picked: a lamp, a mast, a stand, a block, a model or a plane. */
  onPick?: (pick: Pick3D | null) => void;
  /** The object the panels are about: it gets an outline in the picture. */
  selected?: Pick3D;
}

/** Parsed models by key: a grandstand is loaded once and then copied for every corner of the site. */
const modelCache = new Map<string, THREE.Object3D>();

/** The worker the person is made of, parsed once and shared by every view of the program. */
let workerScene: THREE.Object3D | null = null;

async function loadModel(key: string): Promise<THREE.Object3D | null> {
  const ready = modelCache.get(key);
  if (ready) return ready;
  const bytes = await getModel(key);
  if (!bytes) return null;
  const loader = new GLTFLoader();
  // Poly Haven and other libraries ship meshopt-compressed files; three decodes them in a few ms.
  loader.setMeshoptDecoder(MeshoptDecoder);
  // A .glb may still point at a texture by a relative path: the kit's shared palette lives next to it.
  const gltf = await loader.parseAsync(bytes, new URL('models/', document.baseURI).href);
  modelCache.set(key, gltf.scene);
  return gltf.scene;
}

interface World {
  stadium: Stadium;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  render: () => void;
}

/** The walking keys by their physical position: WASD works in the Russian layout as well. */
const WALK_CODES = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ShiftLeft', 'ShiftRight',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);
const walkCode = (e: KeyboardEvent): string | null => {
  if (WALK_CODES.has(e.code)) return e.code;
  // Fallback for browsers that give no code: the letter itself, Cyrillic included.
  const byKey: Record<string, string> = {
    w: 'KeyW', ц: 'KeyW', a: 'KeyA', ф: 'KeyA', s: 'KeyS', ы: 'KeyS', d: 'KeyD', в: 'KeyD',
    q: 'KeyQ', й: 'KeyQ', e: 'KeyE', у: 'KeyE',
    arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight',
    shift: 'ShiftLeft',
  };
  return byKey[e.key.toLowerCase()] ?? null;
};

/** Brightness of a lamp as the eye sees it: LED panels are bright, so millions of cd/m² happen. */
const luminance = (value: number) =>
  value >= 1e6 ? `${(value / 1e6).toFixed(1)} млн кд/м²` : value >= 1e3 ? `${Math.round(value / 1e3)} тыс кд/м²` : `${Math.round(value)} кд/м²`;

const PRESETS: [CameraPreset, string][] = [
  ['overview', 'Обзор'],
  ['stand', 'С трибуны'],
  ['player', 'С поля'],
  ['top', 'Сверху'],
];

export default function View3D({
  project,
  grid,
  scaleMax,
  aims,
  selectedMast,
  selectedLum,
  exposure,
  backdrop,
  labels = true,
  grLimit = 50,
  stats,
  onPick,
  selected,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  /** The click handler of the latest render: the listeners are attached once, the props change. */
  const pickHandler = useRef(onPick);
  useEffect(() => {
    pickHandler.current = onPick;
  }, [onPick]);
  const framed = useRef(false);
  /** Re-frames the chosen preset after a resize, until the user moves the camera. */
  const reframe = useRef<() => void>(() => {});
  // The map of illuminance is the first thing to show: a night photo of a bright lawn says nothing
  // about where it is darker and where lighter. The photo is one click away.
  const [mode, setMode] = useState<StadiumView['mode']>('lux');
  const [beams, setBeams] = useState(true);
  const [rotate, setRotate] = useState(!!backdrop);
  const [preset, setPreset] = useState<CameraPreset>('overview');
  const [failed, setFailed] = useState(false);
  const [walking, setWalking] = useState(false);
  const [eyes, setEyes] = useState(true);
  const [person, setPerson] = useState<Viewer | null>(null);
  /** Stature of the person: a child sees a different picture and a different glare rating. */
  const [stature, setStature] = useState(1.75);
  const [view, setView] = useState<ViewFigures | null>(null);
  /** Where the shadow was last built, so walking does not rebuild it every frame. */
  const shadowKey = useRef('');
  /** Keys held down right now, and whether the pointer is dragging the view. */
  const keys = useRef(new Set<string>());
  const look = useRef<{ x: number; y: number } | null>(null);

  /** How much of the welcome screen's left side the card covers, in pixels. */
  const covered = () => {
    const el = host.current!;
    const card = backdrop && el.clientWidth > 900 ? el.closest('.welcome')?.querySelector<HTMLElement>('.welcome-card') : null;
    return card ? card.offsetLeft + card.offsetWidth : 0;
  };

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    el.prepend(renderer.domElement);
    const stadium = new Stadium(exposure);
    if (workerScene) stadium.setPersonModel(workerScene);
    // A driver that cannot compile the character's shader leaves the figure of boxes in its place
    // instead of a hole in the picture.
    renderer.debug.onShaderError = () => {
      queueMicrotask(() => {
        stadium.dropWorker();
        renderer.render(stadium.scene, camera);
      });
    };
    const camera = new THREE.PerspectiveCamera(40, el.clientWidth / Math.max(1, el.clientHeight), 1, 5000);
    camera.up.set(0, 0, 1);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.minDistance = 4;
    controls.maxDistance = 700;
    controls.enabled = !backdrop;
    const render = () => {
      stadium.follow(camera);
      stadium.glare(camera);
      renderer.render(stadium.scene, camera);
    };
    controls.addEventListener('change', render);
    let moved = false;
    controls.addEventListener('start', () => (moved = true));
    /** Size of the last picture, so a panel growing by a few pixels is told apart from a resize. */
    let sized = { w: el.clientWidth, h: el.clientHeight };
    const observer = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return;
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      const grew = Math.abs(el.clientWidth - sized.w) / Math.max(1, sized.w) + Math.abs(el.clientHeight - sized.h) / Math.max(1, sized.h);
      sized = { w: el.clientWidth, h: el.clientHeight };
      // On the welcome screen a card covers the left part, so the stadium moves to the right.
      const card = covered();
      if (card) camera.setViewOffset(el.clientWidth, el.clientHeight, -card / 2, 0, el.clientWidth, el.clientHeight);
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
      // A new preset or a real window resize re-frames the camera; a scrollbar that came and went
      // does not, or the scene would twitch every time a card in the panel changed height.
      if (!moved && (!framed.current || grew > 0.2)) reframe.current();
      render();
    });
    observer.observe(el);
    // The surface tiles arrive after the first frame: repaint the ground and redraw once they do.
    whenSurfacesReady(() => {
      stadium.refreshSurfaces();
      render();
    });
    world.current = { stadium, renderer, camera, controls, render };
    return () => {
      observer.disconnect();
      controls.dispose();
      stadium.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      world.current = null;
      framed.current = false;
    };
  }, [backdrop]);

  // A click picks the object under the pointer — a mast, a lamp, a stand, a block, a model or a
  // plane — and the panels follow. A drag turns the camera, so only a click without movement counts.
  useEffect(() => {
    const w = world.current;
    if (!w || backdrop) return;
    const canvas = w.renderer.domElement;
    const ndc = new THREE.Vector2();
    const under = (e: PointerEvent): Pick3D | null => {
      const rect = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -(((e.clientY - rect.top) / rect.height) * 2 - 1));
      return w.stadium.pickAt(w.camera, ndc);
    };
    let down: { x: number; y: number; at: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY, at: Date.now() };
    };
    const onUp = (e: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || e.button !== 0) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5 || Date.now() - start.at > 700) return;
      pickHandler.current?.(under(e));
    };
    let hovered = 0;
    const onMove = (e: PointerEvent) => {
      if (e.buttons) return;
      const now = Date.now();
      if (now - hovered < 70) return;
      hovered = now;
      canvas.style.cursor = under(e) ? 'pointer' : '';
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointermove', onMove);
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointermove', onMove);
      canvas.style.cursor = '';
    };
  }, [backdrop]);

  useEffect(() => {
    const w = world.current;
    if (!w) return;
    w.stadium.update(project, {
      mode,
      scaleMax,
      beams: beams && preset !== 'top',
      aims,
      labels: !backdrop && labels,
      selectedMast,
      selectedLum,
      grid,
      floorSurface: walking,
      selected,
    });
    reframe.current = () => {
      const side = 0.04 + covered() / Math.max(1, host.current!.clientWidth);
      w.stadium.frame(w.camera, w.controls.target, preset, project, { labels: !backdrop && labels, side });
      w.controls.update();
    };
    if (!framed.current) {
      framed.current = true;
      reframe.current();
    }
    w.render();
  }, [project, grid, scaleMax, aims, selectedMast, selectedLum, mode, beams, preset, backdrop, labels, walking, selected]);

  useEffect(() => {
    const w = world.current;
    if (!w || !rotate) return;
    w.controls.autoRotate = true;
    w.controls.autoRotateSpeed = backdrop ? 0.35 : 0.8;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      w.controls.update((now - last) / 1000);
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      w.controls.autoRotate = false;
    };
  }, [rotate, backdrop]);

  // Ready-made models of the site: loaded from the browser's store and shown where the project puts them.
  const [missing, setMissing] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    const list = project.decor ?? [];
    if (!list.length) {
      setMissing([]);
      world.current?.stadium.setDecor([]);
      return;
    }
    void Promise.all(
      list.map(async (decor) => {
        try {
          const object = await loadModel(decor.key);
          return object ? { decor, object: object.clone(true) } : { decor, object: null };
        } catch {
          return { decor, object: null };
        }
      }),
    ).then((items) => {
      if (!alive || !world.current) return;
      world.current.stadium.setDecor(items.filter((i): i is { decor: typeof i.decor; object: THREE.Object3D } => !!i.object));
      world.current.render();
      setMissing(items.filter((i) => !i.object).map((i) => i.decor.name));
    });
    return () => {
      alive = false;
    };
  }, [project.decor]);

  // The person is a ready-made worker shipped with the program (Quaternius, CC0): parsed from a
  // local file, no network. Until it is ready a stand-in figure of boxes stands on the pitch.
  useEffect(() => {
    let alive = true;
    void new GLTFLoader()
      .loadAsync(new URL('models/quaternius-worker.glb', document.baseURI).href)
      .then((gltf) => {
        workerScene = gltf.scene;
        if (!alive || !world.current) return;
        world.current.stadium.setPersonModel(gltf.scene);
        world.current.render();
      })
      // A missing or broken file is not a broken program: the stand-in figure keeps its place.
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  /** The pitch the person walks on, and the box they cannot leave. */
  const bounds = () => {
    const room = project.room;
    if (room) return { cx: 0, cy: 0, halfX: Math.max(1, room.length / 2 - 0.35), halfY: Math.max(1, room.width / 2 - 0.35), ground: 0 };
    const field = project.field ?? project.grids[0];
    const shell = project.shell;
    const halfX = shell ? shell.length / 2 : (field?.width ?? 40) / 2 + 12;
    const halfY = shell ? shell.width / 2 : (field?.height ?? 20) / 2 + 12;
    const [cx, cy] = shell ? shell.center : [field?.center[0] ?? 0, field?.center[1] ?? 0];
    return { cx, cy, halfX, halfY: halfY, ground: field?.center[2] ?? 0 };
  };

  const startWalking = () => {
    const box = bounds();
    setPerson({ x: box.cx, y: box.cy, azimuth: 0, pitch: -4, ground: box.ground, height: stature });
    setWalking(true);
    setRotate(false);
    const w = world.current;
    if (w) w.controls.enabled = false;
  };

  const stopWalking = () => {
    setWalking(false);
    setView(null);
    const w = world.current;
    if (!w) return;
    w.controls.enabled = !backdrop;
    w.stadium.setPerson(null);
    w.stadium.setShadow(null);
    w.stadium.frame(w.camera, w.controls.target, preset, project, { labels: !backdrop && labels });
    w.controls.update();
    w.render();
  };

  // Keys and the mouse move the person; the render loop follows the change.
  useEffect(() => {
    const w = world.current;
    if (!w || !walking || !person) return;
    const el = w.renderer.domElement;
    const box = bounds();
    const down = (e: KeyboardEvent) => {
      const code = walkCode(e);
      if (!code) return;
      // Typing in a field must not walk the person away.
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keys.current.add(code);
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      const code = walkCode(e);
      if (code) keys.current.delete(code);
    };
    const pointerDown = (e: PointerEvent) => {
      look.current = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    };
    const pointerMove = (e: PointerEvent) => {
      if (!look.current) return;
      const dx = e.clientX - look.current.x;
      const dy = e.clientY - look.current.y;
      look.current = { x: e.clientX, y: e.clientY };
      setPerson((p) =>
        p && {
          ...p,
          azimuth: p.azimuth - dx * 0.3,
          pitch: Math.max(-70, Math.min(70, p.pitch - dy * 0.25)),
        },
      );
    };
    const pointerUp = () => (look.current = null);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    el.addEventListener('pointerdown', pointerDown);
    el.addEventListener('pointermove', pointerMove);
    el.addEventListener('pointerup', pointerUp);
    el.addEventListener('pointercancel', pointerUp);
    el.style.cursor = 'grab';

    let frame = 0;
    let last = performance.now();
    let sinceCalc = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const held = keys.current;
      const forward = (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0) - (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0);
      const strafe = (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) - (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0);
      const turn = (held.has('KeyQ') ? 1 : 0) - (held.has('KeyE') ? 1 : 0);
      if (forward || strafe || turn) {
        setPerson((p) => {
          if (!p) return p;
          const a = p.azimuth * (Math.PI / 180);
          const azimuth = p.azimuth + turn * 70 * dt;
          const speed = (held.has('ShiftLeft') || held.has('ShiftRight') ? 5 : 1.6) * dt;
          const x = p.x + (Math.cos(a) * forward + Math.sin(a) * strafe) * speed;
          const y = p.y + (Math.sin(a) * forward - Math.cos(a) * strafe) * speed;
          return {
            ...p,
            azimuth,
            x: Math.max(box.cx - box.halfX + 0.4, Math.min(box.cx + box.halfX - 0.4, x)),
            y: Math.max(box.cy - box.halfY + 0.4, Math.min(box.cy + box.halfY - 0.4, y)),
          };
        });
      }
      sinceCalc += dt;
      if (sinceCalc > 0.12) {
        sinceCalc = 0;
        // The figures are what the person sees right now: not too often, not too rarely.
        setPerson((p) => {
          if (p) setView(viewFigures(project, p));
          return p;
        });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      keys.current.clear();
      look.current = null;
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      el.removeEventListener('pointerdown', pointerDown);
      el.removeEventListener('pointermove', pointerMove);
      el.removeEventListener('pointerup', pointerUp);
      el.removeEventListener('pointercancel', pointerUp);
      el.style.cursor = '';
    };
  }, [walking, project, person !== null]);

  // The camera sits in the person's eyes, or just behind the shoulder.
  useEffect(() => {
    const w = world.current;
    if (!w || !walking || !person) return;
    const eyeZ = (person.ground ?? 0) + eyeHeightOf(person);
    const [dx, dy, dz] = gaze(person);
    if (eyes) {
      w.camera.position.set(person.x, person.y, eyeZ);
      w.camera.lookAt(person.x + dx * 10, person.y + dy * 10, eyeZ + dz * 10);
    } else {
      // Over the shoulder: the person stands right of centre, so the panel does not cover him.
      const behind = 8;
      const side = 1.2;
      const ground = person.ground ?? 0;
      w.camera.position.set(person.x - dx * behind, person.y - dy * behind, eyeZ + 1.7);
      w.camera.lookAt(person.x + dx * 4 + dy * side, person.y + dy * 4 - dx * side, ground + 1.0);
    }
    w.stadium.setPerson(person, eyes);
    // The shadow is rebuilt when the person has actually moved or turned.
    const key = `${person.x.toFixed(2)}:${person.y.toFixed(2)}:${person.azimuth.toFixed(0)}`;
    if (shadowKey.current !== key) {
      shadowKey.current = key;
      w.stadium.setShadow(personShadow(project, person), person.ground ?? 0);
    }
    w.stadium.follow(w.camera);
    w.render();
  }, [walking, person, eyes]);

  const verdict = view ? glareVerdict(view.gr, grLimit) : null;
  // The lamps that actually glare: inside the 60° cone, the brightest in the eye first.
  const brightest = view ? [...view.veiling].sort((a, b) => b.eyeLux - a.eyeLux).slice(0, 3) : [];

  const go = (next: CameraPreset) => {
    const w = world.current;
    if (!w) return;
    setPreset(next);
    w.stadium.frame(w.camera, w.controls.target, next, project);
    w.controls.update();
    w.render();
  };

  /**
   * The picture as a file for the customer: the render plus a heading, the date and the scale, so a
   * screenshot in a message still says what it shows and on what scale. Not a photo — a drawing
   * made from the same photometry as the numbers.
   */
  const snapshot = () => {
    const w = world.current;
    if (!w) return;
    w.render();
    const src = w.renderer.domElement;
    const head = Math.round(src.height * 0.1);
    const foot = Math.round(src.height * 0.08);
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height + head + foot;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    const pad = Math.round(src.width * 0.026);
    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, head);

    const title = Math.round(head * 0.3);
    ctx.fillStyle = '#eef2fb';
    ctx.font = `600 ${title}px 'Inter Variable', system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(project.name.slice(0, 90), pad, head * 0.42);
    ctx.fillStyle = '#9fb0cd';
    ctx.font = `400 ${Math.round(title * 0.62)}px 'Inter Variable', system-ui, sans-serif`;
    const date = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    ctx.fillText(`${mode === 'lux' ? 'Освещённость по расчёту' : 'Ночной вид по расчёту'} · ${date} · ${project.lums.length} свет. · ${fmt(project.lums.reduce((sum, l) => sum + l.power, 0) / 1000, 1)} кВт`, pad, head * 0.72);

    if (mode === 'lux') {
      // The same colour bar as on screen, with its ends named in lux.
      const barW = Math.round(src.width * 0.22);
      const barX = out.width - pad - barW;
      const barY = Math.round(head * 0.4);
      const barH = Math.round(head * 0.16);
      for (let k = 0; k < barW; k++) {
        ctx.fillStyle = color(1 - k / barW);
        ctx.fillRect(barX + k, barY, 1.5, barH);
      }
      ctx.fillStyle = '#eef2fb';
      ctx.font = `500 ${Math.round(title * 0.52)}px 'Inter Variable', system-ui, sans-serif`;
      ctx.textAlign = 'right';
      ctx.fillText('0', barX - 8, barY + barH / 2);
      ctx.textAlign = 'left';
      ctx.fillText(`${formatLux(scaleMax)} лк`, barX + barW + 8, barY + barH / 2);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#7f8fab';
    ctx.font = `400 ${Math.round(title * 0.52)}px 'Inter Variable', system-ui, sans-serif`;
    const note = project.room
      ? 'Свет поля · расчёт по фотометрии светильников; яркость пола соответствует расчётной освещённости'
      : 'Свет поля · расчёт по фотометрии прожекторов; яркость газона соответствует расчётной освещённости';
    ctx.fillText(note, pad, out.height - foot * 0.45);
    if (walking) {
      ctx.textAlign = 'right';
      ctx.fillText(`человек: рост ${stature.toFixed(2).replace('.', ',')} м, глаза ${eyeHeightOf({ height: stature }).toFixed(2).replace('.', ',')} м`, out.width - pad, out.height - foot * 0.45);
    }

    const link = document.createElement('a');
    link.href = out.toDataURL('image/png');
    link.download = `${project.name.replace(/[\\/:*?"<>|]+/g, '_')} — вид.png`;
    link.click();
  };

  return (
    <div className="view3d" ref={host}>
      {failed && !backdrop && <p className="view3d-note">Браузер не поддерживает WebGL, поэтому 3D недоступно. План и расчёты работают.</p>}
      {!backdrop && missing.length > 0 && (
        <p className="view3d-note models">
          {missing.length === 1 ? `Модель «${missing[0]}» не найдена` : `Моделей не найдено: ${missing.length}`} в этом браузере — файлы
          живут в браузере, где их загрузили. Загрузите .glb снова на вкладке «3D-модели».
        </p>
      )}
      {!failed && !backdrop && (
        <>
          <div className="overlay top">
            <div className="segmented glass">
              <button
                className={mode === 'photo' ? 'active' : ''}
                onClick={() => setMode('photo')}
                title="Как это выглядит ночью: трава и лучи прожекторов"
              >
                Ночной вид
              </button>
              <button
                className={mode === 'lux' ? 'active' : ''}
                onClick={() => setMode('lux')}
                title="Цвет показывает освещённость по расчёту: тёмно-синий — темно, красный и белый — ярко"
              >
                Карта, лк
              </button>
            </div>
            <div className="segmented glass">
              {PRESETS.map(([id, label]) => (
                <button
                  key={id}
                  className={preset === id && !walking ? 'active' : ''}
                  onClick={() => go(id)}
                  disabled={walking}
                  title={walking ? 'Сначала выйдите из режима человека' : undefined}
                >{label}</button>
              ))}
            </div>
            <div className="segmented glass tools">
              <button className={beams && mode === 'photo' ? 'on' : ''} disabled={mode !== 'photo'} onClick={() => setBeams(!beams)} title="Лучи прожекторов">
                <Lightbulb size={15} /> <span>Лучи</span>
              </button>
              <button className={rotate ? 'on' : ''} onClick={() => setRotate(!rotate)} title="Облёт вокруг поля">
                <RotateCw size={15} /> <span>Облёт</span>
              </button>
              <button
                className={walking ? 'on' : ''}
                onClick={() => (walking ? stopWalking() : startWalking())}
                title={`Человек ${project.room ? 'в помещении' : project.shell ? 'под куполом' : 'на поле'}: пройтись и посмотреть, слепит ли свет`}
              >
                <Footprints size={15} /> <span>Человек</span>
              </button>
              <button onClick={snapshot} title="Сохранить картинку PNG">
                <Camera size={15} /> <span>Снимок</span>
              </button>
            </div>
          </div>
          {mode === 'lux' && (
            <div className="legend glass">
              <b>Освещённость по расчёту, лк</b>
              <div className="legend-bar">
                <span>0</span>
                <i style={{ background: `linear-gradient(90deg, ${Array.from({ length: 11 }, (_, k) => color(k / 10)).join(',')})` }} />
                <span>{formatLux(scaleMax)}</span>
              </div>
              {stats && (
                <small>
                  мин {formatLux(stats.min)} · средняя {formatLux(stats.avg)} · макс {formatLux(stats.max)}
                </small>
              )}
            </div>
          )}
          {mode === 'photo' && stats && (
            <div className="legend glass">
              <b>Ночной вид по расчёту</b>
              <small>
                мин {formatLux(stats.min)} · средняя {formatLux(stats.avg)} · макс {formatLux(stats.max)} лк · белым
                выгорает пересвет
              </small>
            </div>
          )}
          {!backdrop && !project.lums.length && mode === 'lux' && (
            <p className="view3d-note empty">
              Светильников пока нет: карта пустая. Поставьте мачту или нажмите «Подобрать освещение».
            </p>
          )}
          {walking && person && (
            <div className="walk glass">
              <div className="walk-head">
                <b>
                  <UserRound size={15} /> Человек {project.room ? 'в помещении' : project.shell ? 'под куполом' : 'на поле'}
                </b>
                <div className="walk-tools">
                  <button className={eyes ? 'on' : ''} onClick={() => setEyes(true)} title="Смотреть глазами человека">
                    Глазами
                  </button>
                  <button className={!eyes ? 'on' : ''} onClick={() => setEyes(false)} title="Смотреть на человека со стороны">
                    Со стороны
                  </button>
                  <button className="icon" onClick={stopWalking} aria-label="Выйти из режима человека">
                    <X size={15} />
                  </button>
                </div>
              </div>
              <div className="walk-stature" role="group" aria-label="Рост человека">
                <span>Рост</span>
                {([1.75, 1.55, 1.25] as const).map((h) => (
                  <button
                    key={h}
                    className={stature === h ? 'on' : ''}
                    onClick={() => {
                      setStature(h);
                      setPerson((p) => (p ? { ...p, height: h } : p));
                    }}
                    title={`Взрослый ${h} м — глаза на ${eyeHeightOf({ height: h }).toFixed(2).replace('.', ',')} м`}
                  >
                    {h.toFixed(2).replace('.', ',')} м
                  </button>
                ))}
                <em>глаза {eyeHeightOf(person).toFixed(2).replace('.', ',')} м</em>
              </div>
              <div className="walk-pad">
                {([
                  ['KeyW', <ArrowUp size={14} />, 'Шаг вперёд'],
                  ['ArrowLeft', <ArrowLeft size={14} />, 'Шаг влево'],
                  ['ArrowDown', <ArrowDown size={14} />, 'Шаг назад'],
                  ['ArrowRight', <ArrowRight size={14} />, 'Шаг вправо'],
                  ['KeyQ', <RotateCcw size={14} />, 'Повернуться влево'],
                  ['KeyE', <RotateCw size={14} />, 'Повернуться вправо'],
                ] as [string, ReactNode, string][]).map(([code, sign, title]) => (
                  <button
                    key={code}
                    title={title}
                    aria-label={title}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      keys.current.add(code);
                    }}
                    onPointerUp={() => keys.current.delete(code)}
                    onPointerLeave={() => keys.current.delete(code)}
                    onPointerCancel={() => keys.current.delete(code)}
                  >
                    {sign}
                  </button>
                ))}
              </div>
              <div className="walk-figures">
                {project.room ? (
                  <div className="walk-gr">
                    <b>—</b>
                    <span>ГР — для площадок</span>
                  </div>
                ) : (
                  <div className={verdict ? `walk-gr ${verdict.level}` : 'walk-gr'}>
                    <b>{view ? Math.round(view.gr) : '—'}</b>
                    <span>ГР, норма ≤ {grLimit}</span>
                  </div>
                )}
                <div>
                  <b>{view ? formatLux(view.faceLux) : '—'}</b>
                  <span>лк на лицо</span>
                </div>
                <div>
                  <b>{view ? formatLux(view.floorLux) : '—'}</b>
                  <span>лк под ногами</span>
                </div>
                <div>
                  <b>{view ? view.veiling.length : '—'}</b>
                  <span>в зоне ослепления</span>
                </div>
              </div>
              {project.room ? (
                <p className="walk-verdict">
                  В помещении нормируются UGR и пульсация. UGR считается в карточке помещения (CIE 117, глаз 1,2 м);
                  пульсация здесь не считается — это паспортный коэффициент драйвера, а не кривая силы света.
                </p>
              ) : (
                verdict && <p className={`walk-verdict ${verdict.level}`}>{verdict.text}</p>
              )}
              {brightest.length > 0 ? (
                <ul className="walk-lamps">
                  {brightest.map((s) => (
                    <li key={s.id}>
                      М{s.id + 1} · {Math.round(s.angle)}° от взгляда · {luminance(s.luminance)} ·{' '}
                      {formatLux(s.eyeLux)} лк в глаз
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="walk-lamps">В поле зрения нет ламп под углом до 60°.</p>
              )}
              <p className="walk-hint">
                W A S D или стрелки на экране — идти, Shift — быстрее, мышь — смотреть, Q E — повернуться.
                Раскладка клавиатуры любая. ГР считается по CIE 112 для того направления, куда вы смотрите.
                Фигура — монтажник в каске и жилете (модель Quaternius, CC0).
              </p>
            </div>
          )}
          <p className="caption">
            {mode !== 'photo'
              ? 'Горизонтальная освещённость на расчётном растре: та же шкала, что на плане и в таблице.'
              : project.room
                ? 'Яркость пола — по расчёту прямого света: экспозиция выставлена по средней освещённости, тёмные углы остаются тёмными, а пятна в разы ярче среднего выгорают в белое. Голубая рамка — рабочая плоскость.'
                : 'Яркость газона — по расчёту прямого света: экспозиция выставлена по средней освещённости, тёмные углы остаются тёмными, а пятна в разы ярче среднего выгорают в белое. Мачты и лучи показаны условно.'}
          </p>
        </>
      )}
    </div>
  );
}
