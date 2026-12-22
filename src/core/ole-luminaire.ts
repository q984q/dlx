import { readCfb } from './cfb.ts';
import type { Photometry } from './photometry.ts';
import { repairName } from './text.ts';

/** Чтение подряд идущих полей из потока DIALux: числа little-endian, строки с длиной и UTF-16LE. */
export class Reader {
  readonly view: DataView;
  constructor(
    readonly bytes: Uint8Array,
    public at = 0,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  u32(): number {
    const v = this.view.getUint32(this.at, true);
    this.at += 4;
    return v;
  }
  f64(): number {
    const v = this.view.getFloat64(this.at, true);
    this.at += 8;
    return v;
  }
  f64s(n: number): number[] {
    return Array.from({ length: n }, () => this.f64());
  }
  str(): string {
    const n = this.u32();
    if (n > 4096 || this.at + n * 2 > this.bytes.length) throw new Error('Неверная длина строки');
    let s = '';
    for (let i = 0; i < n; i++, this.at += 2) s += String.fromCharCode(this.view.getUint16(this.at, true));
    return s;
  }
}

const EMITTER = 'DataItem0/LightEmittingObj0/';

/** Описание светильника, вложенное в проект DIALux 4 отдельным OLE-документом. */
export function readOleLuminaire(bytes: Uint8Array): Omit<Photometry, 'id' | 'size'> {
  const streams = readCfb(bytes);
  const lamp = streams.get(`${EMITTER}LampData0/CONTENTS`);
  const photometric = streams.get(`${EMITTER}PhotometricObj/CONTENTS`);
  if (!lamp || !photometric) throw new Error('В описании светильника нет фотометрии');

  const lampView = new DataView(lamp.buffer, lamp.byteOffset, lamp.byteLength);
  const power = lampView.getFloat64(24, true);
  const flux = lampView.getFloat64(48, true);

  const r = new Reader(photometric, 128);
  const file = r.str();
  const name = r.str();
  const article = r.str();
  r.str();
  const nC = r.u32();
  const nG = r.u32();
  r.u32();
  r.f64s(10);
  if (nC < 1 || nC > 720 || nG < 2 || nG > 721) throw new Error('Неверный размер таблицы сил света');
  const c = r.f64s(nC);
  const g = r.f64s(nG);
  const intensity = r.f64s(nC * nG);

  const source = file.split(/[\\/]/).pop() ?? file;
  return {
    name: repairName(name) || repairName(article) || repairName(source.replace(/(\.ies|\.ldt|\.uld)+$/i, '')),
    source: repairName(source),
    power,
    flux,
    c,
    g,
    intensity,
  };
}
