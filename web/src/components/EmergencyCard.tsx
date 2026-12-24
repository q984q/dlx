import { ShieldAlert } from 'lucide-react';
import { emergencySurvey, emergencyVerdict, PANIC_LUX, ROUTE_LUX, ROUTE_RATIO } from '../calc/emergency';
import type { Project } from '../model';
import { fmt } from '../render/colormap';
import { More } from './More';
import { NumberField } from './NumberField';

interface Props {
  project: Project;
  apply: (fn: (p: Project) => Project) => void;
}

/** Emergency lighting of EN 1838: the escape route at 1 lx and the anti-panic area at 0.5 lx. */
export default function EmergencyCard({ project, apply }: Props) {
  const share = project.emergencyShare ?? 0;
  const survey = emergencySurvey(project, share);
  if (!project.lums.length) return null;
  return (
    <section className="card">
      <h3>
        <ShieldAlert size={14} /> Аварийное освещение
      </h3>
      <NumberField
        label="Аварийный поток, %"
        value={share * 100}
        min={0}
        max={100}
        step={5}
        digits={0}
        onCommit={(v) => apply((p) => ({ ...p, emergencyShare: Math.min(1, Math.max(0, v / 100)) }))}
      />
      {survey ? (
        <>
          <div className="metrics">
            <div className="metric" title={`Норма EN 1838 — не меньше ${ROUTE_LUX} лк на полу пути`}>
              <span>Путь, мин. лк</span>
              <b className={survey.routeOk ? 'ok' : 'bad'}>
                {fmt(survey.route.min, 1)} <small>/ {ROUTE_LUX}</small>
              </b>
            </div>
            <div className="metric" title={`Норма EN 1838 — не меньше ${fmt(PANIC_LUX, 1)} лк в антипанической зоне`}>
              <span>Антипаника, мин.</span>
              <b className={survey.areaOk ? 'ok' : 'bad'}>
                {fmt(survey.area.min, 1)} <small>/ {fmt(PANIC_LUX, 1)}</small>
              </b>
            </div>
            <div className="metric" title={`Наибольшее отношение максимума к минимуму вдоль пути — ${ROUTE_RATIO}`}>
              <span>Путь макс/мин</span>
              <b className={survey.ratioOk ? 'ok' : 'bad'}>
                {Number.isFinite(survey.route.ratio) ? fmt(survey.route.ratio, 0) : '∞'}{' '}
                <small>/ {ROUTE_RATIO}</small>
              </b>
            </div>
          </div>
          <p className={survey.ok ? 'result ok' : 'result bad'}>{emergencyVerdict(survey)}</p>
        </>
      ) : (
        <p className="muted small">Поставьте долю аварийного потока — посчитаются путь и антипаника.</p>
      )}
      <More title="Что считается">
        <p>
          EN 1838: на полу пути эвакуации не меньше {ROUTE_LUX} лк, отношение максимума к минимуму вдоль
          пути не больше {ROUTE_RATIO}; по всей площади (антипаническая зона) — не меньше{' '}
          {fmt(PANIC_LUX, 1)} лк. Путь — длинная ось объекта через центр, точки через 0,5 м.
        </p>
        <p>
          Горит только аварийный поток: доля обычного потока {Math.round(share * 100)} % у светильников,
          которые не отмечены как «не горит в аварии» (это можно сделать у каждой мачты). Отражённый свет
          не учитывается — результат получается ниже, а не выше настоящего.
        </p>
      </More>
    </section>
  );
}
