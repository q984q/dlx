/**
 * Luminaire files (IES LM-63) written from the photometry the app holds.
 *
 * DIALux needs a file to describe a luminaire: our own types come from a file too, but once a
 * project is built around them the user needs the same distribution again on the other side.
 * Candela values travel as cd/klm of the type, scaled to its flux, so an import shows the same
 * numbers as the calculation here.
 */
import type { LumType, Photometry } from '../model';
import { latin } from './dxfScene';

/** Ten values a line: the classic IES look, and no reader chokes on a longer line. */
function rows(values: number[], digits = 2): string {
  const text = values.map((v) => v.toFixed(digits));
  const lines: string[] = [];
  for (let k = 0; k < text.length; k += 10) lines.push(` ${text.slice(k, k + 10).join(' ')}`);
  return lines.join('\n');
}

/** The intensities of a type in candela at its own flux, row by row for every C-plane. */
export function candelaGrid(ph: Photometry, flux: number): number[][] {
  return ph.c.map((_, ci) => ph.g.map((__, gi) => (ph.i[ci]?.[gi] ?? 0) * (flux / 1000)));
}

/** An IESNA:LM-63-2002 file for one type. */
export function photometryIes(type: LumType, about = 'svet-pola'): string {
  const ph = type.photometry;
  const candela = candelaGrid(ph, type.flux);
  const head = [
    'IESNA:LM-63-2002',
    `[TEST] ${about}`,
    `[MANUFAC] ${about}`,
    `[LUMCAT] ${latin(type.name)}`,
    `[LUMINAIRE] ${latin(type.name)}`,
    `[LAMP] 1 x ${Math.round(type.power)} W, ${Math.round(type.flux)} lm`,
    'TILT=NONE',
    // One lamp, its flux, no multiplier, then the angles; units are metres.
    [1, Math.round(type.flux), 1, ph.g.length, ph.c.length, 1, 1, type.lumArea[0], type.lumArea[1], 0]
      .map((v) => (Number.isInteger(v) ? v : v.toFixed(3)))
      .join(' '),
    rows(ph.g, 1),
    rows(ph.c, 1),
  ];
  const body = candela.map((row) => rows(row)).join('\n');
  return `${head.join('\n')}\n${body}\n`;
}

/** A file name a DIALux user and a Windows folder both accept. */
export function iesFileName(name: string, taken: Set<string>): string {
  const base =
    latin(name)
      .replace(/[^a-z0-9 _-]+/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'luminaire';
  let file = `${base}.ies`;
  for (let n = 2; taken.has(file.toLowerCase()); n++) file = `${base}-${n}.ies`;
  taken.add(file.toLowerCase());
  return file;
}

/** One file per luminaire type of the project, with the names the archive uses. */
export function iesFiles(project: { types: LumType[] }, about?: string): { name: string; text: string }[] {
  const taken = new Set<string>();
  return project.types.map((type) => ({
    name: iesFileName(type.name, taken),
    text: photometryIes(type, about),
  }));
}
