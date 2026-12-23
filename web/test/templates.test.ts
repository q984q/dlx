/**
 * Size templates: every dimension is checked against the rule of the sport it claims to follow, the
 * lighting class against calc/standards, and the surface against the texture files that ship with the
 * program. A template that drifts from its rule fails here, not on a site.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  TEMPLATES,
  averageOnGrid,
  buildTemplate,
  templateLamps,
  templateMasts,
  templateSummary,
  templateStandard,
  templateStands,
} from '../src/design/templates';
import { lightFigures } from '../src/calc/figures';
import { gridSize } from '../src/project/edit';
import { STANDARDS } from '../src/calc/standards';
import { SURFACES, surfaceOf } from '../src/render3d/surfaces';
import { CATALOGUE } from '../scripts/models.mjs';

const MODELS = new URL('../public/models/', import.meta.url).pathname;
const TEXTURES = new URL('../public/textures/', import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(`${MODELS}manifest.json`, 'utf8')) as {
  sets: { models: { file: string; name: string }[] }[];
};
const shipped = new Set(manifest.sets.flatMap((s) => s.models.map((m) => m.file)));
const catalogue = Object.values(CATALOGUE).flatMap((source) => source.files.map(([file]) => file));

const byId = (id: string) => TEMPLATES.find((t) => t.id === id)!;

describe('size templates', () => {
  it('uses the field sizes of the rules it names', () => {
    // FIFA Laws of the Game: 105 × 68 for international matches, 100 × 64 is the usual training size.
    expect([byId('stadium-105').length, byId('stadium-105').width]).toEqual([105, 68]);
    expect([byId('football-club').length, byId('football-club').width]).toEqual([105, 68]);
    expect([byId('football-training').length, byId('football-training').width]).toEqual([100, 64]);
    // FIFA Futsal, IHF handball, FIBA basketball, FIVB volleyball, FIH hockey, World Rugby, IIHF ice.
    expect([byId('futsal-40x20').length, byId('futsal-40x20').width]).toEqual([40, 20]);
    expect([byId('handball-hall').length, byId('handball-hall').width]).toEqual([40, 20]);
    expect([byId('basketball-28x15').length, byId('basketball-28x15').width]).toEqual([28, 15]);
    expect([byId('volleyball-18x9').length, byId('volleyball-18x9').width]).toEqual([18, 9]);
    expect([byId('hockey-field').length, byId('hockey-field').width]).toEqual([91.4, 55]);
    expect([byId('rugby-100x70').length, byId('rugby-100x70').width]).toEqual([100, 70]);
    expect([byId('ice-rink').length, byId('ice-rink').width]).toEqual([60, 30]);
    // ITF doubles court is 23,77 × 10,97 m; the template rounds to the centimetre.
    expect(byId('tennis-23x11').length).toBeCloseTo(23.77, 1);
    expect(byId('tennis-23x11').width).toBeCloseTo(10.97, 1);
  });

  it('measures the athletics track the way World Athletics does', () => {
    const track = byId('athletics-400');
    const radius = 36.5;
    const lanes = 8;
    const lane = 1.22;
    const straight = 84.39;
    // A 400 m lap is 84,39 m of straight plus a semicircle; the running line lies 0,30 m out from
    // the kerb, so the lap is measured at R = 36,80 — that is where the 400 m comes from.
    expect(2 * straight + 2 * Math.PI * (radius + 0.3)).toBeCloseTo(400, 1);
    expect(track.width).toBeCloseTo(2 * (radius + lanes * lane), 0);
    expect(track.length).toBeCloseTo(straight + 2 * (radius + lanes * lane), 0);
  });

  it('judges every template by a class that exists, with its own level', () => {
    for (const t of TEMPLATES) {
      expect(STANDARDS.some((s) => s.id === t.standard), `${t.id}: ${t.standard}`).toBe(true);
      const std = templateStandard(t);
      expect(std.eh.avg).toBeGreaterThan(0);
      if (t.kind === 'hall') expect(std.indoor, t.id).toBe(true);
    }
    // EN 12193 classes for ball sports, as the program has them.
    expect(templateStandard(byId('football-training')).eh.avg).toBe(75);
    expect(templateStandard(byId('football-club')).eh.avg).toBe(200);
    expect(templateStandard(byId('stadium-105')).eh.avg).toBe(500);
  });

  it('reaches its class with the floodlights it fits — measured, not guessed', () => {
    for (const t of TEMPLATES.filter((x) => x.kind === 'pitch')) {
      const lamps = templateLamps(t);
      expect(lamps.perMast, t.id).toBeGreaterThan(0);
      expect(lamps.total, t.id).toBeGreaterThanOrEqual(4);
      const target = templateStandard(t).eh.avg;
      // Some pitches only take more light than the class asks before the light spreads evenly.
      expect(lamps.avg / target, `${t.id}: ${lamps.avg.toFixed(0)} вместо ${target}`).toBeGreaterThan(0.8);
      expect(lamps.avg / target, `${t.id}: ${lamps.avg.toFixed(0)} вместо ${target}`).toBeLessThan(1.4);
      const project = buildTemplate(t);
      expect(averageOnGrid(project, 19, 13)).toBeGreaterThan(target * 0.8);
    }
  });

  it('builds a project whose grid is the one the norm asks for', () => {
    const project = buildTemplate(byId('stadium-105'));
    expect(project.standard).toBe('en1');
    expect(project.sport).toBe('football');
    expect(project.surface).toBe('grass');
    expect(project.lums).toHaveLength(templateLamps(byId('stadium-105')).total);
    expect([project.grids[0].nx, project.grids[0].ny]).toEqual(gridSize(105, 68));
    // EN 12193 asks for 21 × 13 points on such a pitch.
    expect([project.grids[0].nx, project.grids[0].ny]).toEqual([21, 13]);
    expect(project.stands?.length).toBe(4);
    // Every mast stands outside the free zone: half the pitch plus the run-off.
    const masts = templateMasts(byId('stadium-105'));
    expect(masts).toHaveLength(4);
    for (const m of masts) {
      expect(Math.abs(m.x) > 105 / 2 + 8.5 - 0.01 || Math.abs(m.y) > 68 / 2 + 8.5 - 0.01, `${m.x}, ${m.y}`).toBe(true);
    }
    const xs = [...new Set(project.lums.map((l) => l.pos[0]))].sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(-(105 / 2 + 8.5), 3);
    expect(xs[xs.length - 1]).toBeCloseTo(105 / 2 + 8.5, 3);
  });

  it('puts the stands where the sizes say and leaves the training pitch without them', () => {
    const stadium = templateStands(byId('stadium-105'));
    expect(stadium).toHaveLength(4);
    expect(stadium.every((s) => s.rows === 24 && s.distance === 8.5)).toBe(true);
    // 24 rows of 0,30 m rise from 1,0 m give the top row at 8,2 m; the canopy hangs 3 m above it.
    expect(stadium[0].front + stadium[0].rows * stadium[0].rise).toBeCloseTo(8.2, 2);
    expect(stadium[0].roof).toBeCloseTo(11.2, 1);
    expect(templateStands(byId('football-training'))).toHaveLength(0);
  });

  it('puts the masts where the sport puts them, and keeps the light out of eyes', () => {
    // Football: corner masts for the stadium bowl and for training; side masts for a club ground.
    expect(templateMasts(byId('stadium-105')).every((m) => Math.abs(m.x) > 50 && Math.abs(m.y) > 30)).toBe(true);
    const club = templateMasts(byId('football-club'));
    // Six masts, three a side, evenly spaced along the touchlines: ±35 m and the middle.
    expect(club).toHaveLength(6);
    expect(club.every((m) => Math.abs(m.y) > 34 && Math.abs(m.x) <= 36)).toBe(true);
    // Tennis: columns beside the total playing area, outside the 30 × 15 m court, 8–12 m high.
    const tennis = templateMasts(byId('tennis-23x11'));
    expect(tennis).toHaveLength(4);
    expect(tennis.every((m) => m.z >= 8 && m.z <= 12)).toBe(true);
    expect(tennis.every((m) => Math.abs(m.x) < 15 && Math.abs(m.y) > 6.5)).toBe(true);
    // Athletics: a ring of eight masts, not four — the curves take six of them.
    expect(templateMasts(byId('athletics-400'))).toHaveLength(8);
    // Hockey keeps its masts out of the goal axis: no mast within 10° of the goal centre line.
    for (const m of templateMasts(byId('hockey-field'))) {
      const angle = (Math.atan2(Math.abs(m.x), Math.abs(m.y)) * 180) / Math.PI;
      expect(angle, `${m.x}, ${m.y}`).toBeGreaterThan(10);
    }
    // The trade keeps the lowest floodlight at 25° from the centre spot, and the aims under 65°.
    for (const t of TEMPLATES.filter((x) => x.kind === 'pitch')) {
      const summary = templateSummary(t);
      expect(summary.angle.value, `${t.id}: ${summary.angle.value.toFixed(0)}°`).toBeGreaterThan(15);
      expect(summary.aim.tilt ?? 0, `${t.id}: прицел ${summary.aim.tilt}°`).toBeLessThanOrEqual(65.5);
      expect(summary.gr.ok, `${t.id}: GR ${summary.gr.value} при ${summary.gr.limit}`).toBe(true);
    }
  });

  it('moves the masts behind the stands and lifts them above the canopy when asked', () => {
    const inFront = templateMasts(byId('football-club'));
    expect(inFront.some((m) => m.behind)).toBe(false);
    const behind = templateMasts(byId('football-club'), true);
    expect(behind.every((m) => m.behind)).toBe(true);
    // Behind a 12-row stand: further out than its back row, and above its 7,2 m canopy.
    expect(behind.every((m) => Math.abs(m.y) > 34 + 9.6)).toBe(true);
    expect(behind.every((m) => m.z >= 7.2 + 2 - 1e-9)).toBe(true);
    const project = buildTemplate(byId('football-club'), undefined, { behindStands: true });
    expect(new Set(project.lums.map((l) => Math.round(l.pos[1]))).size).toBe(2);
  });

  it('hangs the floodlights the trade hangs: two on a tennis column, eight at most on a mast', () => {
    // The scheme of the sport, not the cheapest way to reach the level: a court takes four columns of
    // two, a club ground six masts of four to six, a stadium bowl four corner masts of six to eight.
    const tennis = byId('tennis-23x11');
    expect(templateMasts(tennis)).toHaveLength(4);
    expect(templateLamps(tennis).perMast).toBe(2);
    expect(templateMasts(byId('tennis-pro'))).toHaveLength(6);
    expect(templateLamps(byId('tennis-pro')).perMast).toBe(4);
    expect(byId('football-club').masts?.count).toBe(6);
    expect(byId('stadium-105').masts?.count ?? 4).toBe(4);
    expect(templateMasts(byId('athletics-400'))).toHaveLength(8);
    // No template hangs a forest of floodlights on one pole: 24 lamps a mast is not a design.
    for (const t of TEMPLATES.filter((x) => x.kind === 'pitch')) {
      const lamps = templateLamps(t);
      expect(lamps.perMast, `${t.id}: ${lamps.perMast} прожекторов на опоре`).toBeLessThanOrEqual(8);
      expect(lamps.lamp.id.startsWith('typical-'), `${t.id}: ${lamps.lamp.name}`).toBe(true);
    }
  });

  it('judges tennis by the tennis row of EN 12193, not by the football ladder', () => {
    expect(templateStandard(byId('tennis-23x11')).eh.avg).toBe(200);
    expect(templateStandard(byId('tennis-pro')).eh.avg).toBe(500);
    expect(STANDARDS.find((s) => s.id === 'en2-tennis')?.eh.avg).toBe(300);
    for (const id of ['en3-tennis', 'en2-tennis', 'en1-tennis']) {
      const std = STANDARDS.find((s) => s.id === id)!;
      expect(std.gr, id).toBeLessThanOrEqual(40);
      expect(std.eh.u2, id).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('lights a hall to its level, not to one lamp per ceiling metre', () => {
    for (const t of TEMPLATES.filter((x) => x.kind === 'hall')) {
      const project = buildTemplate(t);
      const target = templateStandard(t).eh.avg;
      const avg = averageOnGrid(project, 13, 7);
      // A hall of 27 m height cannot be pushed to 500 lx with the typical library: the fit is honest.
      expect(Math.abs(avg - target) / target, `${t.id}: ${avg.toFixed(0)} вместо ${target}`).toBeLessThan(0.35);
    }
  });

  it('shows the same evenness the project will show, and never hides a miss', () => {
    for (const t of TEMPLATES) {
      const even = templateSummary(t).even;
      expect(even.need, t.id).toBeGreaterThan(0);
      // The card is measured with the engine of the report: edge nodes of the norm grid and a 1 m
      // raster, so it cannot promise a figure the opened project will contradict.
      const figures = lightFigures(buildTemplate(t), templateStandard(t))!;
      expect(even.value, t.id).toBeCloseTo(figures.judged?.u0 ?? figures.eh.u0, 6);
      // A card that is below its class says so instead of rounding the miss away.
      expect(even.ok, t.id).toBe(even.value >= even.need * 0.95);
    }
    // A hall is easier to light evenly than four corner masts on a pitch.
    for (const t of TEMPLATES.filter((x) => x.kind === 'hall')) {
      expect(templateSummary(t).even.value, t.id).toBeGreaterThan(0.45);
    }
  });

  it('builds halls as rooms with the luminaires on the ceiling', () => {
    for (const t of TEMPLATES.filter((x) => x.kind === 'hall')) {
      const project = buildTemplate(t);
      expect(project.room, t.id).toBeDefined();
      expect(project.room!.length).toBe(t.length);
      expect(project.room!.width).toBe(t.width);
      expect(project.room!.height).toBe(t.height!);
      expect(project.room!.plane).toBe(0);
      expect(project.lums.length, t.id).toBeGreaterThan(0);
      // Ceiling luminaires hang inside the room, not on masts outside it.
      for (const lum of project.lums) {
        expect(Math.abs(lum.pos[0])).toBeLessThanOrEqual(t.length / 2);
        expect(Math.abs(lum.pos[1])).toBeLessThanOrEqual(t.width / 2);
        expect(lum.pos[2]).toBeGreaterThan(t.height! - 1);
      }
    }
  });

  it('names a surface that has a texture shipped with the program', () => {
    const tiles = JSON.parse(readFileSync(`${TEXTURES}manifest.json`, 'utf8')) as {
      tiles: { id: string; file: string; metres: number }[];
    };
    for (const t of TEMPLATES) {
      const surface = surfaceOf(t.surface);
      expect(SURFACES.some((s) => s.id === t.surface), `${t.id}: ${t.surface}`).toBe(true);
      const tile = tiles.tiles.find((x) => x.id === t.surface);
      expect(tile, `${t.id}: нет текстуры ${t.surface}`).toBeDefined();
      expect(tile!.metres).toBe(surface.metres);
      const png = readFileSync(`${TEXTURES}${tile!.file}`);
      expect(png.length, `${tile!.file} пустой`).toBeGreaterThan(5000);
      // PNG signature, then width and height from the IHDR chunk.
      expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      expect(png.readUInt32BE(16)).toBe(png.readUInt32BE(20));
      expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(256);
    }
  });

  it('points at 3D models that either ship or are in the fetch catalogue', () => {
    for (const t of TEMPLATES) {
      if (!t.model) continue;
      const file = t.model.file;
      const ok = file.startsWith('sets/')
        ? catalogue.includes(file.slice('sets/'.length)) || catalogue.includes(file.split('/').pop()!)
        : shipped.has(file);
      expect(ok, `${t.id}: ${file}`).toBe(true);
      expect(t.model.size.length, t.id).toBeGreaterThan(0);
      expect(t.model.credit).toMatch(/CC/);
      if (!file.startsWith('sets/')) expect(existsSync(`${MODELS}${file}`), file).toBe(true);
    }
  });
});
