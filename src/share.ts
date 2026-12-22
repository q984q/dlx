import { unzlibSync, zlibSync } from 'fflate';
import type { Project } from './core/project';

/** Проект вместе с именем файла: то, что нужно, чтобы показать его клиенту. */
export interface Shared {
  project: Project;
  origin: string;
}

interface ClientWindow extends Window {
  __SVETOPOLE_CLIENT__?: unknown;
}

const HASH = '#p=';

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64 = (text: string): Uint8Array => {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

function looksLikeProject(v: unknown): v is Project {
  const p = v as Partial<Project> | null;
  return !!p && p.version === 1 && Array.isArray(p.types) && Array.isArray(p.masts) && Array.isArray(p.luminaires) && Array.isArray(p.grids);
}

/** Ссылка не должна лопаться от длины: подложка плана весит больше всего остального. */
const SHARE_LIMIT = 700_000;

/** Подложка не влезет в ссылку: предупредить в окне «Показать клиенту». */
export const shareTrims = (project: Project): boolean => !!project.underlay && JSON.stringify(project).length > SHARE_LIMIT;

/** Ссылка на этот же сайт с проектом внутри: открывается сразу в объёмном виде. */
export function shareUrl(project: Project, origin: string): string {
  const url = new URL(location.href);
  const payload = shareTrims(project) ? { project: { ...project, underlay: undefined }, origin } : { project, origin };
  url.hash = `p=${toBase64(zlibSync(new TextEncoder().encode(JSON.stringify(payload)), { level: 9 }))}`;
  return url.toString();
}

/** Проект из адресной строки. */
export function readShared(): Shared | null {
  if (!location.hash.startsWith(HASH)) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(unzlibSync(fromBase64(location.hash.slice(HASH.length))))) as Partial<Shared>;
    return looksLikeProject(data.project) ? { project: data.project, origin: String(data.origin ?? '') } : null;
  } catch {
    return null;
  }
}

/** Проект, вшитый в файл для клиента. */
export function readClientFile(): Shared | null {
  const data = (window as ClientWindow).__SVETOPOLE_CLIENT__ as Partial<Shared> | undefined;
  return data && looksLikeProject(data.project) ? { project: data.project, origin: String(data.origin ?? '') } : null;
}

export const isClientFile = (): boolean => (window as ClientWindow).__SVETOPOLE_CLIENT__ !== undefined;

/** Вставлен ли весь код программы прямо в страницу: тогда страницу можно отдать клиенту как есть. */
const selfContained = (): boolean => {
  const modules = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"]')];
  return modules.length > 0 && modules.every((s) => !s.src);
};

export const canMakeFile = (): boolean => selfContained() || import.meta.env.DEV;

const inject = (html: string, shared: Shared): string => {
  const payload = JSON.stringify(shared).replace(/</g, '\\u003c');
  const tag = `<script>window.__SVETOPOLE_CLIENT__=${payload};</script>`;
  // Данные ставим сразу после <head>: вся программа сборки тоже лежит в head, так что они окажутся раньше неё.
  // Искать </head> строкой нельзя — этот текст встречается внутри самого кода программы.
  return html.replace(/<head[^>]*>/i, (head) => `${head}${tag}`);
};

/**
 * Готовый файл для клиента: та же программа со вшитым проектом. Открывается двойным щелчком,
 * без сервера и интернета: страница запускает себя заново и сразу показывает объёмный вид.
 */
export async function clientFile(shared: Shared): Promise<Blob | null> {
  if (selfContained()) return new Blob([inject(document.documentElement.outerHTML, shared)], { type: 'text/html' });
  // В режиме разработки код лежит отдельными файлами, поэтому берём собранную страницу как есть.
  try {
    const response = await fetch(new URL('client.html', location.href));
    if (!response.ok) return null;
    return new Blob([inject(await response.text(), shared)], { type: 'text/html' });
  } catch {
    return null;
  }
}
