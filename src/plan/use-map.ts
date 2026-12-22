import { useMemo } from 'react';
import type { Project } from '../core/project';
import { MapField } from './map-field';

const shared = new MapField();

/** Карта освещённости открытого проекта. Одна на план, 3D и отчёт, поэтому считается один раз. */
export function useMap(project: Project, z: number): MapField {
  return useMemo(() => {
    shared.update(project, z);
    return shared;
  }, [project, z]);
}
