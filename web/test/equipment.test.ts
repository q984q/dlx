import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COURT, MARKINGS, markingKind } from '../src/render/markings';
import { sportEquipment } from '../src/render3d/equipment';
import type { Area } from '../src/model';

/** A field of `length × width` metres in a Z-up scene, long side along x. */
function field(length: number, width: number, turned = false): Area {
  return {
    name: 'поле',
    center: [0, 0, 0],
    ax: turned ? [0, 1, 0] : [1, 0, 0],
    ay: turned ? [1, 0, 0] : [0, 1, 0],
    width: length,
    height: width,
  };
}

const box = (marking: string, area: Area) => {
  const group = sportEquipment(marking, area, 0);
  const bounds = new THREE.Box3().setFromObject(group);
  return { group, bounds, size: bounds.getSize(new THREE.Vector3()) };
};

const round = (v: number) => Math.round(v * 100) / 100;

describe('the equipment of a pitch', () => {
  it('hangs on the sport: no football goals on a volleyball court', () => {
    const football = box('football', field(COURT.football[0], COURT.football[1]));
    const volleyball = box('volleyball', field(COURT.volleyball[0], COURT.volleyball[1]));
    // The goals of a football pitch stand at both ends; a volleyball net stands in the middle.
    expect(football.bounds.min.x).toBeLessThan(-52);
    expect(Math.abs(volleyball.bounds.max.x)).toBeLessThan(1);
    // Перекладина 2,44 м плюс радиус штанги 0,08 м.
    expect(round(football.size.z)).toBeCloseTo(2.52, 1);
    expect(round(volleyball.size.z)).toBeCloseTo(2.59, 1); // столбы 2,55 м плюс радиус 0,04 м
    expect(round(volleyball.size.y)).toBeCloseTo(10.08, 1);
  });

  it('gives every ball game in the list its own equipment, and nothing to a pool', () => {
    for (const { id } of MARKINGS) {
      const [length, width] = COURT[id as Exclude<typeof id, 'none'>] ?? [40, 20];
      const { group, bounds } = box(id, field(length, width));
      if (id === 'pool' || id === 'athletics' || id === 'none') {
        expect(group.children.length, `${id} не должен иметь инвентаря`).toBe(0);
        continue;
      }
      expect(group.children.length, `${id} без инвентаря`).toBeGreaterThan(0);
      expect(bounds.isEmpty(), `${id} с пустой геометрией`).toBe(false);
      // Every object of the list stands inside the field, plus a goal depth at most.
      expect(bounds.min.y).toBeGreaterThan(-width / 2 - 3);
      expect(bounds.max.y).toBeLessThan(width / 2 + 3);
    }
  });

  it('follows the rule-book sizes of each sport', () => {
    const football = box('football', field(105, 68));
    // Ворота 7,32 × 2,44 м: низ перекладины на 2,44 м, штанга радиусом 0,08 м даёт 2,52 м.
    expect(round(football.size.z)).toBeCloseTo(2.52, 1);
    // Перекладина — штанга длиной 7,32 м на высоте 2,44 м.
    let crossbar: THREE.Mesh | undefined;
    football.group.traverse((node) => {
      if (node instanceof THREE.Mesh && node.geometry instanceof THREE.CylinderGeometry && round(node.geometry.parameters.height) === 7.32) crossbar = node;
    });
    expect(crossbar, 'перекладины 7,32 м нет').toBeTruthy();
    football.group.updateMatrixWorld(true);
    const bar = new THREE.Box3().setFromObject(crossbar!);
    expect(round(bar.max.z)).toBeCloseTo(2.52, 1);
    expect(round(bar.max.y - bar.min.y)).toBeCloseTo(7.32, 1);
    expect(round(football.bounds.max.y)).toBeCloseTo(34, 0); // угловые флажки стоят по углам поля

    const futsal = box('futsal', field(40, 20));
    // Мини-футбол и гандбол: створ 3 м, высота 2 м.
    expect(round(futsal.size.z)).toBeCloseTo(2.05, 1);
    expect(round(futsal.size.y)).toBeCloseTo(3.1, 1); // створ 3 м плюс радиус штанги 0,05 м
    expect(round(futsal.size.x)).toBeCloseTo(42, 0); // сетка глубиной 1 м за линией

    const hockey = box('field-hockey', field(91.4, 55));
    expect(round(hockey.size.z)).toBeCloseTo(2.19, 1);
    expect(round(hockey.size.y)).toBeCloseTo(3.76, 1);

    const ice = box('ice-hockey', field(60, 30));
    expect(round(ice.size.z)).toBeCloseTo(1.26, 1);
    expect(round(ice.size.y)).toBeCloseTo(1.91, 1);

    const rugby = box('rugby', field(100, 70));
    // H-стойки: штанги 5,6 м, перекладина 3 м, верх на 6 м.
    expect(round(rugby.size.z)).toBeCloseTo(6, 1);
    expect(round(rugby.size.y)).toBeCloseTo(5.72, 1);

    const tennis = box('tennis', field(23.77, 10.97));
    // Сетка 1,07 м у стоек, 0,914 м в центре; столбы на 1,07 м.
    expect(round(tennis.size.z)).toBeCloseTo(1.11, 1);
    expect(round(tennis.size.y)).toBeCloseTo(12.88, 1);

    const badminton = box('badminton', field(13.4, 6.1));
    expect(round(badminton.size.z)).toBeCloseTo(1.59, 1);
    expect(round(badminton.size.y)).toBeCloseTo(6.18, 1);
  });

  it('stands the basket at the FIBA heights, rim 3,05 m and board 1,8 × 1,05', () => {
    const { group, bounds } = box('basketball', field(28, 15));
    let rim: THREE.Mesh | undefined;
    group.traverse((node) => {
      if (node instanceof THREE.Mesh && node.geometry instanceof THREE.TorusGeometry) rim = node;
    });
    expect(rim, 'кольца нет').toBeTruthy();
    group.updateMatrixWorld(true);
    const height = new THREE.Vector3().setFromMatrixPosition(rim!.matrixWorld).z;
    expect(height).toBeCloseTo(3.05, 2);
    // Верх щита: низ 2,90 м + 1,05 м.
    expect(round(bounds.max.z)).toBeCloseTo(3.95, 1); // низ 2,90 + 1,05
    // Лицо щита в 1,2 м от лицевой: 14 − 1,2 = 12,8 м.
    expect(bounds.max.x).toBeCloseTo(12.8, 1);
    expect(bounds.min.x).toBeCloseTo(-12.8, 1);
  });

  it('turns with the field: a court drawn across the axes keeps its net in the middle', () => {
    const turned = box('volleyball', field(18, 9, true));
    // Поле повёрнуто: длина вдоль y. Сетка стоит на середине длины (x = 0), столбы — по ширине.
    expect(Math.abs(turned.bounds.min.y)).toBeLessThan(0.1);
    expect(Math.abs(turned.bounds.max.y)).toBeLessThan(0.1);
    expect(round(turned.size.x)).toBeCloseTo(10, 0);
  });

  it('leaves a bare court as an empty group, not a pair of goals', () => {
    const none = sportEquipment('none', field(40, 20), 0);
    expect(none.children).toHaveLength(0);
    expect(sportEquipment(undefined as unknown as string, field(40, 20), 0).children.length).toBeGreaterThan(0);
    expect(markingKind('hockey')).toBe('field-hockey');
  });
});
