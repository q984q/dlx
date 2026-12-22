import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readDlx } from '../src/core/dlx';

/** Проекты из корня репозитория. */
export const FILES = {
  small: '123Проект1.dlx',
  uncounted: 'Project09102026 v 2.dlx',
  stadium: 'Project09102026.dlx',
  taraz: 'Тараз футбольное поля.dlx',
  timur: 'Футбольное поля Тимур.dlx',
} as const;

export const load = (name: string) =>
  readDlx(new Uint8Array(readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url))))).project;
