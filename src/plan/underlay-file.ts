/**
 * Загрузка подложки из файла. PDF и DXF браузер картинкой не открывает, поэтому их
 * сначала сохраняют в PNG или JPG; здесь картинка уменьшается до разумного размера и
 * упаковывается в data URL, чтобы проект остался одним файлом.
 */

export interface PlanImage {
  data: string;
  width: number;
  height: number;
}

/** Длинная сторона подложки в пикселях: больше не нужно, а проект растёт. */
export const MAX_SIDE = 1800;
/** Больше этого PNG не держим: чертёж с фото ужимаем в JPEG. */
const PNG_LIMIT = 900_000;

const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });

const openImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Браузер не открыл картинку. Сохраните план в PNG или JPG.'));
    image.src = src;
  });

export async function readPlanImage(file: File, maxSide = MAX_SIDE): Promise<PlanImage> {
  if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) {
    throw new Error('Нужна картинка: PNG или JPG. PDF и DXF сохраните картинкой.');
  }
  const url = await readAsDataUrl(file);
  const image = await openImage(url);
  const sourceW = image.naturalWidth || image.width;
  const sourceH = image.naturalHeight || image.height;
  if (!(sourceW > 0 && sourceH > 0)) throw new Error('В картинке нет размера.');
  const scale = Math.min(1, maxSide / Math.max(sourceW, sourceH));
  const width = Math.max(1, Math.round(sourceW * scale));
  const height = Math.max(1, Math.round(sourceH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { data: url, width: sourceW, height: sourceH };
  // Белая подложка: у чертежей прозрачный фон иначе превращается в чёрный.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, width, height);
  let data = canvas.toDataURL('image/png');
  if (data.length > PNG_LIMIT) data = canvas.toDataURL('image/jpeg', 0.85);
  return { data, width, height };
}
