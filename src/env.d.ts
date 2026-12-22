/// <reference types="vite/client" />

declare module 'virtual:examples' {
  import type { Project } from './core/project';
  const items: { file: string; project: Project }[];
  export default items;
}
