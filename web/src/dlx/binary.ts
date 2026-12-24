/** Little-endian helpers for DIALux's serialized object stream. */
export class Bin {
  readonly view: DataView;
  private readonly utf16 = new TextDecoder('utf-16le');

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length() {
    return this.bytes.length;
  }

  u32(o: number) {
    return o >= 0 && o + 4 <= this.length ? this.view.getUint32(o, true) : NaN;
  }

  f64(o: number) {
    return o >= 0 && o + 8 <= this.length ? this.view.getFloat64(o, true) : NaN;
  }

  f64s(o: number, n: number): number[] {
    const out = new Array<number>(n);
    for (let k = 0; k < n; k++) out[k] = this.f64(o + 8 * k);
    return out;
  }

  /** uint32 character count followed by UTF-16LE text. */
  str(o: number, max = 2000): { s: string; end: number } | null {
    const n = this.u32(o);
    if (!(n >= 0 && n <= max) || o + 4 + 2 * n > this.length) return null;
    return { s: this.utf16.decode(this.bytes.subarray(o + 4, o + 4 + 2 * n)), end: o + 4 + 2 * n };
  }

  matches(o: number, needle: Uint8Array) {
    if (o < 0 || o + needle.length > this.length) return false;
    for (let k = 0; k < needle.length; k++) if (this.bytes[o + k] !== needle[k]) return false;
    return true;
  }

  findAll(needle: Uint8Array, from = 0, to = this.length): number[] {
    const out: number[] = [];
    let i = this.bytes.indexOf(needle[0], from);
    while (i >= 0 && i + needle.length <= to) {
      if (this.matches(i, needle)) out.push(i);
      i = this.bytes.indexOf(needle[0], i + 1);
    }
    return out;
  }
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function u32le(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, true);
  return b;
}

export function utf16le(s: string): Uint8Array {
  const b = new Uint8Array(s.length * 2);
  const dv = new DataView(b.buffer);
  for (let k = 0; k < s.length; k++) dv.setUint16(2 * k, s.charCodeAt(k), true);
  return b;
}

/** Tag that follows a class name where an object of that class is defined. */
export const DEF_TAG = new Uint8Array([0x04, 0x00, 0x16, 0x05]);

export function classMarker(name: string): Uint8Array {
  return concat(u32le(name.length), utf16le(name), DEF_TAG);
}
