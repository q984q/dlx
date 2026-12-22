/**
 * A project as a link: the JSON is deflated and packed into the address after «#». Nothing is sent
 * anywhere — the link carries the project itself, so it works without a server and without an account.
 * That is the honest half of «поделиться»: anyone with the link sees the same numbers, but edits are
 * not synchronised and the link dies with the project it carries.
 */
import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate';
import type { Project } from '../model';

const MARK = '#p=';

/** Address strings longer than this are refused by browsers and by messengers. */
export const MAX_LINK = 30_000;

export const isProject = (value: unknown): value is Project => {
  const p = value as Project | null;
  return !!p && p.format === 'dlx-web/1' && Array.isArray(p.lums) && Array.isArray(p.grids) && p.grids.length > 0;
};

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  // Chunked, or a long project blows the argument limit of String.fromCharCode.
  for (let k = 0; k < bytes.length; k += 0x8000) binary += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (text: string): Uint8Array => {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let k = 0; k < binary.length; k++) bytes[k] = binary.charCodeAt(k);
  return bytes;
};

export interface ShareResult {
  /** The address, or null when the project does not fit. */
  url: string | null;
  /** Size of the link, characters. */
  length: number;
  /** Why it does not fit, in words for the user. */
  reason?: string;
}

/** A link to the project on the given origin and path. */
export function shareLink(project: Project, base = `${location.origin}${location.pathname}`): ShareResult {
  let text: string;
  try {
    text = toBase64Url(zlibSync(strToU8(JSON.stringify(project)), { level: 9 }));
  } catch {
    return { url: null, length: 0, reason: 'проект не удалось сжать' };
  }
  const url = `${base}${MARK}${text}`;
  if (url.length > MAX_LINK) {
    return { url: null, length: url.length, reason: `ссылка выходит на ${Math.round(url.length / 1000)} тыс. символов — столько браузер и мессенджер не принимают. Скачайте файл .json` };
  }
  return { url, length: url.length };
}

/** The project from an address, or null when there is none or it is broken. */
export function projectFromLink(hash: string): Project | null {
  if (!hash.startsWith(MARK)) return null;
  try {
    return JSON.parse(strFromU8(unzlibSync(fromBase64Url(hash.slice(MARK.length))))) as Project;
  } catch {
    return null;
  }
}
