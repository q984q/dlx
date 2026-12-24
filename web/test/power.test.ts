import { describe, expect, it } from 'vitest';
import { TYPICAL } from '../src/design/library';
import { addMast, newProject } from '../src/project/edit';
import { DEFAULT_ROOM, placeLuminaires, roomProject } from '../src/project/room';
import { DEFAULT_PRICES, estimate, estimateCsv } from '../src/report/estimate';
import { AMPACITY, earthing, powerDesign, protectionRadius, rodsFor } from '../src/report/power';
import { controlPoints, protocolCsv, protocolSummary } from '../src/report/protocol';

const floodlight = () => TYPICAL.find((t) => t.id === 'led-200') ?? TYPICAL[0];

describe('electrical design', () => {
  it('gives every mast a line, a breaker and a cable that carries it', () => {
    const type = floodlight();
    let project = newProject(105, 68, [type]);
    for (const [x, y] of [[-40, -24], [0, -26], [40, -24], [-40, 24], [0, 26], [40, 24]]) {
      project = addMast(project, x, y, 25, type, 4).project;
    }
    const design = powerDesign(project);
    expect(design.circuits).toHaveLength(6);
    expect(design.totalPower).toBeCloseTo(project.lums.reduce((s, l) => s + l.power, 0), 6);
    for (const circuit of design.circuits) {
      // The breaker never sits below the design current, and the cable always carries the breaker.
      expect(circuit.breaker).toBeGreaterThanOrEqual(circuit.current * 0.999);
      const ampacity = AMPACITY.find((a) => a.s === circuit.section)!.a;
      expect(ampacity).toBeGreaterThanOrEqual(circuit.breaker);
      expect(circuit.drop).toBeLessThanOrEqual(5.0001);
      expect(circuit.cable).toContain('5×');
      expect(circuit.length).toBeGreaterThan(25);
    }
    // The feeder sums the lines up and is thicker than any of them.
    expect(design.feeder.power).toBeCloseTo(design.totalPower, 6);
    expect(design.feeder.section).toBeGreaterThanOrEqual(Math.max(...design.circuits.map((c) => c.section)));
    expect(design.warnings).toEqual([]);
  });

  it('counts a room from a single board and keeps the drop inside the norm', () => {
    const type = TYPICAL.find((t) => t.id.startsWith('indoor-')) ?? TYPICAL[0];
    const room = { ...DEFAULT_ROOM };
    const project = placeLuminaires(roomProject(room, [type]), room, { cols: 4, rows: 3, height: 3.1, type });
    const design = powerDesign(project);
    expect(design.circuits.length).toBeGreaterThan(0);
    expect(design.earth).toBeNull();
    expect(design.lightning).toBeNull();
    for (const circuit of design.circuits) expect(circuit.name.startsWith('С')).toBe(true);
  });

  it('needs more earth rods in dry sand than in clay', () => {
    expect(rodFor(30).rods).toBeLessThan(rodFor(300).rods);
    const { rods, resistance } = rodsFor(100, 10);
    expect(resistance).toBeLessThanOrEqual(10);
    expect(rods).toBeGreaterThan(1);
    expect(earthing(100, rods)).toBeCloseTo(resistance, 6);
  });

  it('protects the ground around a mast by the rolling sphere', () => {
    // A 45 m sphere over a 25 m mast reaches 40 m; the whole 105×68 pitch does not fit under six masts.
    expect(protectionRadius(25, 45)).toBeCloseTo(Math.sqrt(2 * 45 * 25 - 625), 6);
    expect(protectionRadius(50, 45)).toBe(0);
    const type = floodlight();
    const project = addMast(newProject(105, 68, [type]), 0, 0, 25, type, 4).project;
    const design = powerDesign(project);
    expect(design.lightning?.radius).toBeGreaterThan(30);
    expect(design.lightning?.covered).toBe(false);
  });
});

const rodFor = (soil: number) => rodsFor(soil, soil > 100 ? 30 : 10);

describe('the estimate', () => {
  it('counts what the project and the electrical sheet say', () => {
    const type = floodlight();
    let project = newProject(105, 68, [type]);
    project = addMast(project, -40, -24, 25, type, 4).project;
    const design = powerDesign(project);
    const cost = estimate(project, design);
    const fixtures = cost.items.find((i) => i.key.startsWith('lum:'))!;
    expect(fixtures.qty).toBe(4);
    expect(fixtures.price).toBe(DEFAULT_PRICES.lum);
    const mast = cost.items.find((i) => i.key === 'mast')!;
    expect(mast.qty).toBeCloseTo(25, 6);
    const cable = cost.items.find((i) => i.key === 'cable')!;
    expect(cable.qty).toBe(Math.round(design.circuits[0].length + design.feeder.length));
    // The total is the sum of its parts plus design and commissioning.
    expect(cost.total).toBe(cost.materials + cost.works + cost.design + cost.commissioning);
    expect(cost.design).toBeCloseTo((cost.materials + cost.works) * 0.1, 0);
    expect(cost.perLuminaire).toBeCloseTo(cost.total / 4, 6);
  });

  it('follows the prices the user typed in and writes them to Excel', () => {
    const type = floodlight();
    const project = addMast(newProject(42, 22, [type]), 0, 16, 18, type, 2).project;
    const design = powerDesign(project);
    const cheap = estimate(project, design, { lum: 1000 });
    const dear = estimate(project, design, { lum: 100_000 });
    expect(dear.total).toBeGreaterThan(cheap.total);
    const csv = estimateCsv(project, dear);
    expect(csv).toContain('Смета;');
    expect(csv).toContain('Всего');
    expect(csv.split('\r\n').length).toBeGreaterThan(6);
  });
});

describe('the acceptance protocol', () => {
  it('marks nine check points plus the darkest cell and leaves the measured column empty', () => {
    const type = floodlight();
    const project = addMast(newProject(42, 22, [type]), 0, 16, 18, type, 4).project;
    const grid = project.grids[0];
    const values = new Float64Array(grid.nx * grid.ny).fill(200);
    values[7] = 50;
    const points = controlPoints(grid, values);
    expect(points).toHaveLength(10);
    expect(points[points.length - 1].lux).toBe(50);
    expect(points[points.length - 1].where).toContain('тёмная');
    const summary = protocolSummary(values);
    expect(summary[1].calc).toMatch(/50/);
    const csv = protocolCsv(project, grid, values);
    // The calculated column is filled, the measured one is left for the person with the luxmeter.
    const row = csv.split('\r\n').find((line) => line.startsWith('1;'))!;
    expect(row.endsWith(';;')).toBe(true);
  });
});
