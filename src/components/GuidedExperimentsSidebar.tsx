import { CheckCircle2, FlaskConical, Play } from 'lucide-react';

export interface SidebarExperimentItem {
  id: string;
  title: string;
  badge?: string;
  description?: string;
  objective?: string;
  instructions?: string;
  expectedObservation?: string;
  explanation?: string;
  apply: () => void;
}

export interface SidebarExperimentGroup {
  label: string;
  experiments: SidebarExperimentItem[];
}

interface GuidedExperimentsSidebarProps {
  title?: string;
  subtitle?: string;
  activeId: string | null;
  onSelect: (exp: SidebarExperimentItem) => void;
  experiments?: SidebarExperimentItem[];
  groups?: SidebarExperimentGroup[];
  accent?: 'blue' | 'emerald';
}

export function GuidedExperimentsSidebar({
  title = 'Guided Laboratory Experiments',
  subtitle,
  activeId,
  onSelect,
  experiments,
  groups,
  accent = 'blue',
}: GuidedExperimentsSidebarProps) {
  const sections: SidebarExperimentGroup[] = groups
    ? groups
    : experiments
      ? [{ label: '', experiments }]
      : [];

  const totalCount = sections.reduce((sum, g) => sum + g.experiments.length, 0);

  const selectedCardClass =
    accent === 'emerald'
      ? 'border-emerald-600 bg-emerald-50/90 ring-2 ring-emerald-600/20 shadow-xs'
      : 'border-blue-600 bg-blue-50/90 ring-2 ring-blue-600/20 shadow-xs';

  const selectedBadgeClass =
    accent === 'emerald'
      ? 'bg-emerald-600 text-white border-emerald-600'
      : 'bg-blue-600 text-white border-blue-600';

  const selectedButtonClass =
    accent === 'emerald'
      ? 'border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700'
      : 'border-blue-700 bg-blue-600 text-white hover:bg-blue-700';

  const unselectedHoverButtonClass =
    accent === 'emerald'
      ? 'border-slate-300 bg-white text-slate-800 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-900'
      : 'border-slate-300 bg-white text-slate-800 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-900';

  return (
    <div className="space-y-3 border-t border-slate-200 pt-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-700">
            <FlaskConical
              className={`h-3.5 w-3.5 ${
                accent === 'emerald' ? 'text-emerald-600' : 'text-blue-600'
              }`}
            />
            <span>{title}</span>
          </div>
          {subtitle && (
            <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
              {subtitle}
            </p>
          )}
        </div>
        <span className="shrink-0 rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 tabular-nums">
          {totalCount}
        </span>
      </div>

      <div className="space-y-4">
        {sections.map((section, sIdx) => (
          <div key={section.label || `sec-${sIdx}`} className="space-y-2.5">
            {section.label && (
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {section.label}
              </div>
            )}

            <div className="space-y-2.5">
              {section.experiments.map((exp) => {
                const isSelected = activeId === exp.id;
                return (
                  <div
                    key={exp.id}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`rounded-lg border p-3 transition-all ${
                      isSelected
                        ? selectedCardClass
                        : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {exp.badge && (
                            <span
                              className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                isSelected
                                  ? selectedBadgeClass
                                  : 'border-slate-300 bg-white text-slate-700'
                              }`}
                            >
                              {exp.badge}
                            </span>
                          )}
                          {isSelected && (
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${selectedBadgeClass}`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Active
                            </span>
                          )}
                        </div>
                        <h3 className="text-xs font-semibold leading-snug text-slate-900">
                          {exp.title}
                        </h3>
                      </div>
                    </div>

                    <div className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-slate-700">
                      {exp.description && <p>{exp.description}</p>}
                      {exp.objective && (
                        <p>
                          <strong className="font-semibold text-slate-900">Objective: </strong>
                          {exp.objective}
                        </p>
                      )}
                      {exp.instructions && (
                        <p>
                          <strong className="font-semibold text-slate-900">Instructions: </strong>
                          {exp.instructions}
                        </p>
                      )}
                      {exp.expectedObservation && (
                        <p>
                          <strong className="font-semibold text-slate-900">
                            Expected Observation:{' '}
                          </strong>
                          {exp.expectedObservation}
                        </p>
                      )}
                      {exp.explanation && (
                        <p className="text-slate-600">
                          <strong className="font-semibold text-slate-800">Explanation: </strong>
                          {exp.explanation}
                        </p>
                      )}
                    </div>

                    <div className="mt-2.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onSelect(exp)}
                        className={`inline-flex w-full items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          isSelected ? selectedButtonClass : unselectedHoverButtonClass
                        }`}
                      >
                        {isSelected ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Loaded Experiment</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3" />
                            <span>Load Experiment</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
