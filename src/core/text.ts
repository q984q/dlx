/** Кодировки. Файлы фотометрии и названия светильников приходят в UTF-8, cp1251 и GBK вперемешку. */

const cp1251 = new TextDecoder('windows-1251');
let toByte: Map<string, number> | null = null;

function cp1251Byte(ch: string): number | undefined {
  if (!toByte) {
    toByte = new Map();
    for (let b = 128; b < 256; b++) toByte.set(cp1251.decode(new Uint8Array([b])), b);
  }
  return toByte.get(ch);
}

// Буквы, которых нет ни в русском, ни в казахском, но которые появляются, когда GBK прочитан как cp1251.
const ALIEN = /[ЂЃѓЉЊЌЋЏђљњќћџЎўЈґЄєЇїЅѕ]/g;

function fromGbk(run: string): string | null {
  if (run.length % 2) return null;
  const bytes = [...run].map(cp1251Byte);
  if (bytes.some((b) => b === undefined)) return null;
  const fixed = new TextDecoder('gbk').decode(new Uint8Array(bytes as number[]));
  return fixed.includes('\ufffd') ? null : fixed;
}

/**
 * Китайские производители пишут названия в GBK, а русская Windows читает их как cp1251: «20°»
 * превращается в «20Ўг». Байты A1–A3 в GBK отданы знакам, поэтому пары на Ў, ў и Ј восстанавливаются
 * всегда, а длинные куски — только если в них есть хотя бы две чужие буквы.
 */
export function repairName(text: string): string {
  return text
    .replace(/[\u0080-\uffff]{4,}/g, (run) => ((run.match(ALIEN)?.length ?? 0) >= 2 ? (fromGbk(run) ?? run) : run))
    .replace(/[ЎўЈ][\u0080-\uffff]/g, (pair) => fromGbk(pair) ?? pair)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Текст фотометрического файла: UTF-8, если читается без ошибок, иначе cp1251. */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return cp1251.decode(bytes);
  }
}
