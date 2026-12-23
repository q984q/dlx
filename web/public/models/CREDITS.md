# Готовые 3D-модели в программе

Модели — оформление сцены. Освещённость считается по фотометрии светильников, а не по внешнему
виду модели; тень объекта попадает в расчёт только тогда, когда он же задан как «Постройка».

## Город вокруг площадки — Kenney, CC0

`kenney-building-small-a.glb`, `kenney-building-small-c.glb`, `kenney-grass-trees.glb`,
`kenney-grass-trees-tall.glb`, `kenney-pavement.glb`, `kenney-road-straight.glb`

Набор Starter Kit City Builder, https://kenney.nl/assets, https://github.com/KenneyNL/Starter-Kit-City-Builder.
Лицензия CC0 1.0 — указание авторства не требуется, но мы его оставляем.

Модели набора сделаны в условных единицах (плитка = 1 единица), поэтому в манифесте у каждой
модели свой масштаб: поле «Масштаб» переводит единицы в метры.

## Монтажник на поле — Quaternius, CC0

`quaternius-worker.glb` — рабочего в каске и жилете изображает готовая модель: набор
Ultimate Modular Men Pack, https://quaternius.com/packs/ultimatemodularcharacters.html,
лицензия CC0 1.0 (указание авторства не требуется, но мы его оставляем). Автор — Quaternius,
файл взят из открытой витрины набора. Модель поставляется в T-позе без анимации; стойку и шаг
задаёт код (`web/src/render3d/person.ts`), материалы заменяются на шейдеры освещения программы.

## Стадионы и арены — vinish.dev, CC BY 4.0

Скачиваются скриптом `node web/scripts/models.mjs fetch vinish` (файлы кладутся в `sets/vinish`,
рядом появляется CREDITS.md с указанием авторства по каждой модели):

- `football-stadium.glb` — футбольная чаша 182,20 × 144,20 × 29,50 м вокруг поля 105 × 68 м;
- `athletics-stadium.glb` — легкоатлетический стадион;
- `indoor-arena.glb` — крытая арена 112,20 × 97,44 × 26,96 м;
- `ice-hockey-arena.glb` — ледовая арена;
- `covered-grandstand.glb` — крытая трибуна 62 × 19,05 × 22,93 м;
- `standing-terrace.glb` — терраса 30,10 × 8,46 × 5,15 м;
- `floodlight-tower.glb` — мачта с 24 прожекторами, 45,80 м, 8 149 треугольников;
- `giant-screen.glb` — видеоэкран;
- `turnstile.glb` — турникет;
- `players-tunnel.glb` — тоннель игроков.

Указание авторства: «"<Модель>" by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0».
Условие CC BY — указание авторства сохраняется; в программе строка авторства хранится вместе с
моделью и печатается в отчёте на листе «Оборудование».
