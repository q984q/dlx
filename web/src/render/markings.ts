/** Football (or small-sided) pitch markings in pitch-local metres, origin at the centre spot. */
export type Shape =
  | { kind: 'line'; points: [number, number][]; close?: boolean }
  | { kind: 'arc'; x: number; y: number; r: number; from: number; to: number }
  | { kind: 'dot'; x: number; y: number };

const PI = Math.PI;

const box = (x0: number, y0: number, x1: number, y1: number): Shape => ({
  kind: 'line',
  points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
  close: true,
});

export function pitchMarkings(length: number, width: number): Shape[] {
  const L = length / 2;
  const W = width / 2;
  const full = length >= 60;
  const circle = full ? 9.15 : Math.min(3, W / 3);
  const shapes: Shape[] = [
    box(-L, -W, L, W),
    { kind: 'line', points: [[0, -W], [0, W]] },
    { kind: 'arc', x: 0, y: 0, r: circle, from: 0, to: 2 * PI },
    { kind: 'dot', x: 0, y: 0 },
  ];
  for (const side of [-1, 1]) {
    const goalLine = side * L;
    const inward = (d: number) => goalLine - side * d;
    const goal = full ? 3.66 : 1.5;
    shapes.push(box(goalLine, -goal, goalLine + side * (full ? 2 : 1), goal));
    if (full) {
      const area = Math.min(20.16, W);
      const small = Math.min(9.16, W);
      shapes.push(box(inward(16.5), -area, goalLine, area), box(inward(5.5), -small, goalLine, small));
      shapes.push({ kind: 'dot', x: inward(11), y: 0 });
      const half = Math.acos(5.5 / 9.15);
      const facing = side > 0 ? PI : 0;
      shapes.push({ kind: 'arc', x: inward(11), y: 0, r: 9.15, from: facing - half, to: facing + half });
    } else {
      const r = Math.min(6, W - goal);
      const top = side > 0 ? [PI / 2, PI] : [0, PI / 2];
      const bottom = side > 0 ? [PI, 1.5 * PI] : [1.5 * PI, 2 * PI];
      shapes.push(
        { kind: 'arc', x: goalLine, y: goal, r, from: top[0], to: top[1] },
        { kind: 'arc', x: goalLine, y: -goal, r, from: bottom[0], to: bottom[1] },
        { kind: 'line', points: [[inward(r), -goal], [inward(r), goal]] },
        { kind: 'dot', x: inward(r), y: 0 },
      );
    }
    for (const up of [-1, 1]) {
      const start = side > 0 ? (up > 0 ? PI : PI / 2) : up > 0 ? 1.5 * PI : 0;
      shapes.push({ kind: 'arc', x: goalLine, y: up * W, r: full ? 1 : 0.25, from: start, to: start + PI / 2 });
    }
  }
  return shapes;
}
