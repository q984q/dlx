import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { TYPICAL } from '../src/design/library';
import { addMast, newProject } from '../src/project/edit';
import { addPlane, updatePlane } from '../src/project/planes';
import { areaCorners, latin, sceneToDxf } from '../src/export/dxfScene';
import { candelaGrid, iesFileName, photometryIes } from '../src/export/ies';
import { dialuxPackage, dialuxReadme } from '../src/export/dialux';
import { parseDxf } from '../src/drawing/dxf';

const type = TYPICAL.find((t) => t.name.includes('200')) ?? TYPICAL[0];

/** A 40 × 20 pitch, two masts, a volleyball plane of its own: something to write out. */
function scene() {
  let project = newProject(40, 20, [type]);
  project = addMast(project, -22, -12, 12, type, 4).project;
  project = addMast(project, 22, 12, 12, type, 4).project;
  const made = addPlane(project, { width: 18, height: 9 });
  return updatePlane(made.project, made.grid.id, { name: 'Волейбол', marking: 'volleyball' });
}

/** Codes and values of a DXF text, as pairs, for the checks below. */
function pairs(text: string) {
  const lines = text.split('\n');
  const out: [string, string][] = [];
  for (let k = 0; k + 1 < lines.length; k += 2) out.push([lines[k], lines[k + 1]]);
  return out;
}

describe('drawing for DIALux', () => {
  it('is a DXF R12 with the header first, the layers and the end of file', () => {
    const text = sceneToDxf(scene());
    const codes = pairs(text);
    expect(codes[0]).toEqual(['0', 'SECTION']);
    expect(codes[1]).toEqual(['2', 'HEADER']);
    expect(text).toContain('AC1009');
    for (const layer of ['KONTUR', 'MASTY', 'SVETILNIKI', 'PRICELY', 'PLOSKOSTI', 'SETKA']) {
      expect(text).toContain(`\n${layer}\n`);
    }
    expect(codes.at(-1)).toEqual(['0', 'EOF']);
    // Every entity lives in a section, and no pair is left without its value.
    expect(text.trimEnd().split('\n').length % 2).toBe(0);
  });

  it('puts the masts and the lamps where they stand, in metres', () => {
    const project = scene();
    const text = sceneToDxf(project);
    // A mast at −22, −12 and another at 22, 12: both as circles on the mast layer.
    expect(text).toMatch(/CIRCLE\n8\nMASTY\n10\n-22\.000\n20\n-12\.000/);
    expect(text).toMatch(/CIRCLE\n8\nMASTY\n10\n22\.000\n20\n12\.000/);
    // Height above the ground is written next to the mast, not guessed by the reader.
    expect(text).toContain('M1 h=12.000');
    // Eight lamps, each with a line to its aim point.
    expect(text.match(/\nSVETILNIKI\n/g)?.length ?? 0).toBeGreaterThanOrEqual(8);
    expect(text).toContain('PRICELY');
  });

  it('writes every calculation plane as a rectangle with its size and height', () => {
    const project = scene();
    const text = sceneToDxf(project);
    const plane = project.grids.at(-1)!;
    const corners = areaCorners(plane);
    expect(text).toContain('PLOSKOST 2:');
    expect(text).toContain('18.000 x 9.000 m, h=0.000');
    expect(text).toContain('(voleybol 18 9)');
    // The rectangle's corners are the plane's own corners, not the pitch's.
    expect(text).toContain(`${corners[0][0].toFixed(3)}`);
  });

  it('reads back with the app own DXF reader: a drawing, not a text that looks like one', () => {
    const project = scene();
    const drawing = parseDxf(sceneToDxf(project));
    // Four sides of the pitch, four of every plane, the walls of a room if there is one.
    expect(drawing.segments.length).toBeGreaterThanOrEqual(4 * (1 + project.grids.length));
    // Both masts come back as circles, and the aim points of their lamps as more circles.
    expect(drawing.circles.length).toBeGreaterThanOrEqual(2 + project.lums.length);
    const [x, y, r] = drawing.circles[0];
    expect(Math.abs(x)).toBeCloseTo(22, 1);
    expect(Math.abs(y)).toBeCloseTo(12, 1);
    expect(r).toBeCloseTo(0.3, 3);
  });

  it('turns Russian names into Latin ones, because DXF R12 has no Unicode', () => {
    expect(latin('Волейбол 18 × 9')).toBe('voleybol 18 9');
    expect(latin('Площадка, №1')).toContain('ploshchadka');
    expect(latin('Щит')).toBe('shchit');
  });
});

describe('luminaire files for DIALux', () => {
  it('is an IESNA LM-63 file with the photometry of the type in candela', () => {
    const text = photometryIes(type);
    const lines = text.split('\n');
    expect(lines[0]).toBe('IESNA:LM-63-2002');
    expect(lines).toContain('TILT=NONE');
    const head = lines.findIndex((l) => l.startsWith('1 '))!;
    const counts = lines[head].trim().split(/\s+/).map(Number);
    expect(counts[0]).toBe(1);
    expect(counts[1]).toBe(Math.round(type.flux));
    expect(counts[3]).toBe(type.photometry.g.length);
    expect(counts[4]).toBe(type.photometry.c.length);
    // The first value after the two angle lists is the peak of the first C-plane, in cd.
    const grid = candelaGrid(type.photometry, type.flux);
    expect(text).toContain(grid[0][0].toFixed(2));
    // At 0° the floodlight points at the ground; the values must not be all zero.
    expect(grid.flat().some((v) => v > 0)).toBe(true);
  });

  it('gives every type a file of its own', () => {
    const taken = new Set<string>();
    expect(iesFileName('Светильник 200 Вт', taken)).toBe('svetilnik-200-vt.ies');
    expect(iesFileName('Светильник 200 Вт', taken)).toBe('svetilnik-200-vt-2.ies');
  });
});

describe('package for DIALux', () => {
  it('is a zip with the plan, one IES per type and a README', () => {
    const project = scene();
    const pkg = dialuxPackage(project);
    expect(pkg.fileName.endsWith('.zip')).toBe(true);
    const files = unzipSync(pkg.data);
    expect(Object.keys(files)).toContain('plan.dxf');
    expect(Object.keys(files)).toContain('README.txt');
    expect(Object.keys(files).filter((n) => n.startsWith('ies/')).length).toBe(project.types.length);
    expect(strFromU8(files['plan.dxf'])).toContain('EOF');
    expect(strFromU8(files['README.txt'])).toContain('DIALux');
    expect(pkg.files).toContain('plan.dxf');
  });

  it('says in the README why the file is not a .dlx', () => {
    const text = dialuxReadme(scene(), ['a.ies']);
    expect(text).toContain('закрытый двоичный формат');
    expect(text).toContain('plan.dxf');
    expect(text).toContain('ies');
  });
});
