/** Types for the model checker, so the tests can read the same glTF logic the script uses. */
export interface GlbInfo {
  version: number;
  meshes: number;
  materials: number;
  textures: number;
  triangles: number;
  /** Overall size in the model's own units, metres for a well-made file; null when no accessor has bounds. */
  size: number[] | null;
  animated: number;
}
export function parseGlb(buffer: Uint8Array): { version: number; json: Record<string, unknown> };
export function describeGlb(buffer: Uint8Array): GlbInfo;
export interface ModelSetEntry {
  file: string;
  name: string;
  scale: number;
  size?: string;
}
export interface Manifest {
  sets?: { id?: string; title: string; licence: string; credit: string; models: ModelSetEntry[] }[];
}
export function mergeManifest(manifest: Manifest, id: string, source: { title: string; licence: string; credit: (name: string) => string }, entries: { file: string; name: string; size?: string; scale: number }[]): Manifest;
export function fetchSource(
  name: string,
  source: { title: string; licence: string; credit: (name: string) => string; base: string; files: [string, string][] },
  modelsDir?: string,
): Promise<number>;
export const CATALOGUE: Record<string, { title: string; licence: string; base: string; files: [string, string][] }>;
