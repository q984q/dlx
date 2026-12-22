import { describe, expect, it } from 'vitest';
import { mountingCsv, mountingRows } from '../src/report/mounting';
import { TYPICAL } from '../src/design/library';
import { addMast, newProject } from '../src/project/edit';
import { placeLuminaires, DEFAULT_ROOM, roomProject } from '../src/project/room';

describe('the installation sheet', () => {
  it('lists every luminaire with the numbers the calculation used', () => {
    const type = TYPICAL.find((t) => t.id === 'led-200') ?? TYPICAL[0];
    const project = addMast(newProject(42, 22, [type]), 0, 16, 18, type, 4).project;
    const rows = mountingRows(project);
    expect(rows).toHaveLength(project.lums.length);
    expect(rows[0].group).toBe('М1');
    expect(rows[0].n).toBe(1);
    expect(rows[0].x).toBe(0);
    expect(rows[0].y).toBe(16);
    expect(rows[0].z).toBe(18);
    // The aim point is on the ground inside the pitch, and the tilt points the lamp down.
    expect(rows[0].aim).not.toBeNull();
    expect(Math.abs(rows[0].aim![0])).toBeLessThan(21);
    expect(rows[0].tilt).toBeGreaterThan(0);
  });

  it('names room luminaires as С, not as masts, and keeps them on the ceiling', () => {
    const type = TYPICAL.find((t) => t.id === 'led-200') ?? TYPICAL[0];
    const room = { ...DEFAULT_ROOM };
    const base = roomProject(room, [type]);
    const project = placeLuminaires(base, room, { cols: 2, rows: 2, height: 2.8, type });
    const rows = mountingRows(project);
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.group.startsWith('С'))).toBe(true);
    expect(rows.every((r) => Math.abs(r.z - 2.8) < 1e-9)).toBe(true);
  });

  it('writes a spreadsheet an installer can read: header, all rows, commas as decimals', () => {
    const type = TYPICAL.find((t) => t.id === 'led-200') ?? TYPICAL[0];
    const project = addMast(newProject(42, 22, [type]), 0, 16, 18, type, 2).project;
    const csv = mountingCsv(project, new Date(2026, 4, 5));
    const lines = csv.split('\r\n');
    expect(lines[0]).toContain('Проект;');
    expect(lines[2]).toBe('Дата;05.05.2026');
    expect(lines[6]).toContain('Группа;№;Тип;X, м;Y, м;Высота установки, м');
    expect(lines).toHaveLength(7 + 2);
    expect(lines[7]).toMatch(/^М1;1;1;0,00;16,00;18,00;/);
  });
});
