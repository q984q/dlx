/**
 * Версия приложения и время сборки. Номер берётся из `web/package.json` — выпуск это одна правка
 * там, и он же виден на стартовом экране, в строке состояния и на листах отчёта. Первый вопрос при
 * жалобе «а вот тут не так» — какая версия открыта.
 */
import pkg from '../package.json';

/** Время сборки, «2026-12-22 15:40» по UTC; подставляет vite.config.ts. */
declare const __APP_BUILD__: string;

export const VERSION = pkg.version;

export const BUILD = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : '';

export const buildTitle = BUILD ? `версия ${VERSION}, сборка ${BUILD} UTC` : `версия ${VERSION}`;
