import { Zap } from 'lucide-react';
import { energyOf, kwhText, usualHours, USUAL_TARIFF } from '../calc/energy';
import type { Stats } from '../calc/illuminance';
import type { Project } from '../model';
import { fmt } from '../render/colormap';
import { More } from './More';
import { NumberField } from './NumberField';

interface Props {
  project: Project;
  stats?: Stats;
  apply: (fn: (p: Project) => Project) => void;
}

/**
 * What the light costs to run: installed power, how much of it falls on a square metre and on
 * 100 lx, how many kilowatt-hours a year it burns and — in a room — the LENI of EN 15193.
 */
export default function EnergyCard({ project, stats, apply }: Props) {
  const hours = project.hoursPerYear ?? usualHours(project);
  const tariff = project.tariff ?? USUAL_TARIFF;
  const energy = energyOf(project, stats?.avg ?? null, hours, tariff);
  if (!project.lums.length || !(energy.area > 0)) return null;
  return (
    <section className="card">
      <h3>
        <Zap size={14} /> Энергия
      </h3>
      <div className="metrics">
        <div className="metric">
          <span>Мощность</span>
          <b>
            {fmt(energy.power / 1000, 2)} <small>кВт</small>
          </b>
        </div>
        <div className="metric">
          <span>
            Вт/м² <small>на {fmt(energy.area, 0)} м²</small>
          </span>
          <b>{fmt(energy.density, 1)}</b>
        </div>
        <div className="metric" title="Удельная мощность на 100 лк освещённости — так сравнивают установки разной яркости">
          <span>Вт/м²·100 лк</span>
          <b>{energy.perLux === null ? '—' : fmt(energy.perLux, 1)}</b>
        </div>
        <div className="metric">
          <span>кВт·ч в год</span>
          <b>{kwhText(energy.kwh)}</b>
        </div>
        <div className="metric" title={`${kwhText(energy.kwh)} кВт·ч по ${fmt(tariff, 0)} за киловатт-час`}>
          <span>Счёт в год</span>
          <b>{kwhText(energy.cost)}</b>
        </div>
        {energy.leni !== null && (
          <div className="metric" title="LENI по EN 15193 без датчиков и дневного света — верхняя граница">
            <span>LENI, кВт·ч/м²</span>
            <b>{fmt(energy.leni, 1)}</b>
          </div>
        )}
      </div>
      <div className="grid-2">
        <NumberField
          label="Часов в год"
          value={hours}
          min={100}
          max={8760}
          step={100}
          digits={0}
          onCommit={(v) => apply((p) => ({ ...p, hoursPerYear: Math.round(v) }))}
        />
        <NumberField
          label="Тариф за кВт·ч"
          value={tariff}
          min={1}
          max={1000}
          step={1}
          digits={0}
          onCommit={(v) => apply((p) => ({ ...p, tariff: Math.round(v * 100) / 100 }))}
        />
      </div>
      <More title="Как посчитано">
        <p>
          Установленная мощность — сумма по светильникам, без пусковых потерь драйверов. Киловатт-часы —
          мощность на часы горения, всё время на полную: диммирование и датчики не учтены, поэтому
          расход будет не больше этой цифры.
        </p>
        <p>
          LENI (EN 15193-1) — расход на квадратный метр помещения за год. Здесь он взят с коэффициентами
          F_C = F_O = F_D = 1: свет горит все часы и не использует дневной свет. С датчиком движения и
          постоянной освещённостью LENI ниже — насколько, решает проект автоматизации. Счёт — киловатт-часы
          по вашему тарифу, без платы за мощность и обслуживание.
        </p>
      </More>
    </section>
  );
}
