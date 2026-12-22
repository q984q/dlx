/**
 * Чтение составных документов OLE2 / CFB. В таком контейнере DIALux 4 хранит
 * и сам проект, и вложенные в него описания светильников.
 */

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffe;
const FREE = 0xffffffff;

export function isCfb(bytes: Uint8Array): boolean {
  return bytes.length >= 512 && SIGNATURE.every((b, i) => bytes[i] === b);
}

/** Возвращает все потоки контейнера: путь вида «ProjectData0/CONTENTS» → содержимое. */
export function readCfb(bytes: Uint8Array): Map<string, Uint8Array> {
  if (!isCfb(bytes)) throw new Error('Это не OLE-контейнер');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sectorSize = 1 << view.getUint16(30, true);
  const miniSize = 1 << view.getUint16(32, true);
  const dirStart = view.getUint32(48, true);
  const miniCutoff = view.getUint32(56, true);
  const miniFatStart = view.getUint32(60, true);
  const difatStart = view.getUint32(68, true);
  const perSector = sectorSize / 4;
  const offsetOf = (sector: number) => (sector + 1) * sectorSize;

  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = view.getUint32(76 + i * 4, true);
    if (s < END_OF_CHAIN) fatSectors.push(s);
  }
  for (let s = difatStart, guard = 0; s < END_OF_CHAIN && guard < 10000; guard++) {
    const base = offsetOf(s);
    if (base + sectorSize > bytes.length) break;
    for (let i = 0; i < perSector - 1; i++) {
      const f = view.getUint32(base + i * 4, true);
      if (f < END_OF_CHAIN) fatSectors.push(f);
    }
    s = view.getUint32(base + (perSector - 1) * 4, true);
  }

  const fat = new Uint32Array(fatSectors.length * perSector).fill(FREE);
  fatSectors.forEach((s, i) => {
    const base = offsetOf(s);
    for (let j = 0; j < perSector && base + j * 4 + 4 <= bytes.length; j++) {
      fat[i * perSector + j] = view.getUint32(base + j * 4, true);
    }
  });

  const readChain = (start: number): Uint8Array => {
    const sectors: number[] = [];
    for (let s = start; s < END_OF_CHAIN && s < fat.length; s = fat[s]!) {
      sectors.push(s);
      if (sectors.length > fat.length) throw new Error('Контейнер повреждён: цепочка секторов зациклена');
    }
    const out = new Uint8Array(sectors.length * sectorSize);
    sectors.forEach((s, i) => out.set(bytes.subarray(offsetOf(s), offsetOf(s) + sectorSize), i * sectorSize));
    return out;
  };

  const dir = readChain(dirStart);
  const dirView = new DataView(dir.buffer);
  const count = Math.floor(dir.length / 128);
  const entry = (i: number) => {
    const o = i * 128;
    const nameLength = Math.max(0, dirView.getUint16(o + 64, true) - 2);
    let name = '';
    for (let j = 0; j < nameLength; j += 2) name += String.fromCharCode(dirView.getUint16(o + j, true));
    return {
      name,
      type: dir[o + 66]!,
      left: dirView.getUint32(o + 68, true),
      right: dirView.getUint32(o + 72, true),
      child: dirView.getUint32(o + 76, true),
      start: dirView.getUint32(o + 116, true),
      size: dirView.getUint32(o + 120, true),
    };
  };

  const root = entry(0);
  const mini = root.start < END_OF_CHAIN ? readChain(root.start) : new Uint8Array();
  const miniFatBytes = miniFatStart < END_OF_CHAIN ? readChain(miniFatStart) : new Uint8Array();
  const miniFat = new Uint32Array(miniFatBytes.buffer, 0, miniFatBytes.length >> 2);

  const readStream = (start: number, size: number): Uint8Array => {
    if (size >= miniCutoff) return readChain(start).subarray(0, size);
    const out = new Uint8Array(size);
    let at = 0;
    for (let s = start; s < END_OF_CHAIN && s < miniFat.length && at < size; s = miniFat[s]!) {
      out.set(mini.subarray(s * miniSize, s * miniSize + Math.min(miniSize, size - at)), at);
      at += miniSize;
    }
    return out;
  };

  const streams = new Map<string, Uint8Array>();
  const seen = new Set<number>();
  const walk = (i: number, prefix: string) => {
    if (i >= count || seen.has(i)) return;
    seen.add(i);
    const e = entry(i);
    walk(e.left, prefix);
    if (e.type === 2) streams.set(prefix + e.name, readStream(e.start, e.size));
    else if (e.type === 1) walk(e.child, `${prefix}${e.name}/`);
    walk(e.right, prefix);
  };
  walk(root.child, '');
  return streams;
}
