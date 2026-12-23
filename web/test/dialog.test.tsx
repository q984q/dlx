import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NewObjectDialog } from '../src/components/NewObjectDialog';

/** Окно конструктора рисуется без браузера: шаги и первые плитки на месте, ничего не падает. */
describe('окно «Новый объект»', () => {
  const draw = (mode: 'pitch' | 'room') =>
    renderToStaticMarkup(<NewObjectDialog mode={mode} onClose={() => {}} onCreate={() => {}} />);

  it('показывает шаги конструктора и выбор объекта', () => {
    const html = draw('pitch');
    for (const step of ['Объект', 'Вид', 'Размеры', 'Норма', 'Опоры', 'Итог']) expect(html).toContain(step);
    expect(html).toContain('Площадка');
    expect(html).toContain('Помещение');
  });

  it('открывается на той вкладке, с которой позвали', () => {
    expect(draw('room')).toContain('aria-current="true"');
  });
});

describe('каждый шаг конструктора рисуется', () => {
  const draw = (mode: 'pitch' | 'room', step: number) =>
    renderToStaticMarkup(<NewObjectDialog mode={mode} initialStep={step} onClose={() => {}} onCreate={() => {}} />);

  it('шаги площадки: вид, размеры, норма, опоры, итог', () => {
    expect(draw('pitch', 1)).toContain('Бадминтон');
    expect(draw('pitch', 2)).toContain('Забор по периметру');
    expect(draw('pitch', 3)).toContain('Класс II');
    expect(draw('pitch', 4)).toContain('Прожекторов на мачту');
    expect(draw('pitch', 5)).toContain('Создать площадку');
  });

  it('шаги помещения: пресеты, размеры, норма, ряды, итог', () => {
    expect(draw('room', 1)).toContain('Спортзал');
    expect(draw('room', 2)).toContain('Рабочая плоскость');
    expect(draw('room', 3)).toContain('лк на РП');
    expect(draw('room', 4)).toContain('Светильников в ряду');
    expect(draw('room', 5)).toContain('Создать помещение');
  });
});
