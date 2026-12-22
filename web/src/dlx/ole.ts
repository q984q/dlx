/** Minimal reader for OLE2 / Compound File Binary containers (.dlx files and the luminaires inside them). */
const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END = 0xfffffffa; // values >= END are special markers, not sector numbers
const NONE = 0xffffffff;

export function isOle(data: Uint8Array, at = 0): boolean {
  return SIGNATURE.every((b, k) => data[at + k] === b);
}

/** Returns every stream, keyed by its path inside the container. */
export function readOle(data: Uint8Array): Map<string, Uint8Array> {
  if (data.length < 512 || !isOle(data)) throw new Error('Это не файл DIALux 4 (нет структуры OLE2).');
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u32 = (o: number) => dv.getUint32(o, true);
  const secSize = 1 << dv.getUint16(0x1e, true);
  const miniSize = 1 << dv.getUint16(0x20, true);
  const numFat = u32(0x2c);
  const dirStart = u32(0x30);
  const miniCutoff = u32(0x38);
  const miniFatStart = u32(0x3c);
  let difatSector = u32(0x44);
  const numDifat = u32(0x48);
  const perSector = secSize / 4;
  const sectorOffset = (n: number) => (n + 1) * secSize;
  const sector = (n: number) => {
    const o = sectorOffset(n);
    if (o >= data.length) throw new Error('Повреждённый OLE2: сектор за концом файла.');
    return data.subarray(o, o + secSize);
  };

  const difat: number[] = [];
  for (let k = 0; k < 109; k++) {
    const s = u32(0x4c + 4 * k);
    if (s < END) difat.push(s);
  }
  for (let k = 0; k < numDifat && difatSector < END; k++) {
    const base = sectorOffset(difatSector);
    for (let j = 0; j < perSector - 1; j++) {
      const s = u32(base + 4 * j);
      if (s < END) difat.push(s);
    }
    difatSector = u32(base + secSize - 4);
  }

  const fat: number[] = [];
  for (const s of difat.slice(0, numFat)) {
    const base = sectorOffset(s);
    for (let j = 0; j < perSector; j++) fat.push(u32(base + 4 * j));
  }

  const chain = (start: number, table: number[]) => {
    const out: number[] = [];
    for (let n = start; n < END; n = table[n]) {
      if (out.length > table.length || n >= table.length) throw new Error('Повреждённый OLE2: цепочка секторов.');
      out.push(n);
    }
    return out;
  };

  const read = (start: number, size: number) => {
    const out = new Uint8Array(size);
    let o = 0;
    for (const n of chain(start, fat)) {
      if (o >= size) break;
      const s = sector(n).subarray(0, size - o);
      out.set(s, o);
      o += s.length;
    }
    return out;
  };

  const dir = read(dirStart, chain(dirStart, fat).length * secSize);
  const dirView = new DataView(dir.buffer);
  const decoder = new TextDecoder('utf-16le');
  const entries: { name: string; type: number; left: number; right: number; child: number; start: number; size: number }[] = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nameLen = Math.max(0, Math.min(64, dirView.getUint16(o + 64, true)) - 2);
    entries.push({
      name: decoder.decode(dir.subarray(o, o + nameLen)),
      type: dir[o + 66],
      left: dirView.getUint32(o + 68, true),
      right: dirView.getUint32(o + 72, true),
      child: dirView.getUint32(o + 76, true),
      start: dirView.getUint32(o + 116, true),
      size: dirView.getUint32(o + 120, true),
    });
  }
  const root = entries[0];
  const miniStream = root.size ? read(root.start, root.size) : new Uint8Array(0);
  const miniFat: number[] = [];
  for (const n of chain(miniFatStart, fat)) {
    const base = sectorOffset(n);
    for (let j = 0; j < perSector; j++) miniFat.push(u32(base + 4 * j));
  }

  const readMini = (start: number, size: number) => {
    const out = new Uint8Array(size);
    let o = 0;
    for (const n of chain(start, miniFat)) {
      if (o >= size) break;
      const s = miniStream.subarray(n * miniSize, n * miniSize + Math.min(miniSize, size - o));
      out.set(s, o);
      o += s.length;
    }
    return out;
  };

  const streams = new Map<string, Uint8Array>();
  const seen = new Set<number>();
  const walk = (id: number, prefix: string) => {
    if (id === NONE || id >= entries.length || seen.has(id)) return;
    seen.add(id);
    const e = entries[id];
    walk(e.left, prefix);
    if (e.type === 2) {
      streams.set(prefix + e.name, e.size < miniCutoff ? readMini(e.start, e.size) : read(e.start, e.size));
    } else if (e.type === 1) {
      walk(e.child, prefix + e.name + '/');
    }
    walk(e.right, prefix);
  };
  walk(root.child, '');
  return streams;
}
