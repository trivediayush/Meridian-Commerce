import { useState } from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { PRODUCTION_RUNBOOK, TOTAL_RUNBOOK_STEPS } from '../data/runbook';

interface RunbookViewProps {
  completedStepIds: string[];
  onToggleStep: (stepId: string, completed: boolean) => Promise<void>;
  onInspectBlueprint: (filePath: string) => void;
}

export function RunbookView({
  completedStepIds,
  onToggleStep,
  onInspectBlueprint,
}: RunbookViewProps) {
  const [activePhaseId, setActivePhaseId] = useState(PRODUCTION_RUNBOOK[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const completedSet = new Set(completedStepIds);
  const percent = TOTAL_RUNBOOK_STEPS > 0 ? Math.round((completedSet.size / TOTAL_RUNBOOK_STEPS) * 100) : 0;
  const activePhase = PRODUCTION_RUNBOOK.find((p) => p.id === activePhaseId) ?? PRODUCTION_RUNBOOK[0];

  async function copyCommands(stepId: string, commands: string) {
    await navigator.clipboard.writeText(commands);
    setCopiedId(stepId);
    setTimeout(() => setCopiedId(null), 1800);
  }

  async function handleToggle(stepId: string, nextVal: boolean) {
    setTogglingId(stepId);
    try {
      await onToggleStep(stepId, nextVal);
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header + Persistent Completion Progress */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              Production DevSecOps &amp; Cloud Hosting Runbook
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Hands-on production standards for Docker Compose, Kubernetes-native PostgreSQL 16 HA (CloudNativePG &amp; StatefulSet), GitHub OIDC DevSecOps CI/CD, Terraform IaC, ECS/ALB/Nginx, and Restricted Kubernetes.
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-2xl font-bold text-slate-900 tabular-nums">{percent}%</div>
            <div className="text-xs text-slate-500 tabular-nums">
              {completedSet.size} of {TOTAL_RUNBOOK_STEPS} milestones verified
            </div>
          </div>
        </div>
        <div className="mt-4 h-2 w-full bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-700 transition-all duration-200"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {/* Phase Navigation Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {PRODUCTION_RUNBOOK.map((phase) => {
          const isActive = phase.id === activePhase.id;
          const phaseDone = phase.steps.filter((s) => completedSet.has(s.id)).length;
          return (
            <button
              key={phase.id}
              type="button"
              onClick={() => setActivePhaseId(phase.id)}
              className={`text-left p-3.5 rounded-lg border transition-colors ${
                isActive
                  ? 'bg-white border-blue-700 ring-1 ring-blue-700'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-mono text-slate-500 tabular-nums">
                <span>Phase {phase.number}</span>
                <span>
                  {phaseDone}/{phase.steps.length}
                </span>
              </div>
              <div className="mt-1.5 text-xs font-semibold text-slate-900 leading-snug">
                {phase.title}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Phase Content */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200">
          <p className="text-xs font-mono text-blue-700">
            Phase {activePhase.number} · {activePhase.stack}
          </p>
          <h3 className="mt-1 text-lg font-semibold text-slate-900">{activePhase.title}</h3>
          <p className="mt-1 text-sm text-slate-600">{activePhase.subtitle}</p>
        </div>

        <div className="divide-y divide-slate-200">
          {activePhase.steps.map((step) => {
            const checked = completedSet.has(step.id);
            return (
              <div key={step.id} className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={togglingId === step.id}
                      onChange={(e) => handleToggle(step.id, e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <div>
                      <span
                        className={`text-base font-semibold ${
                          checked ? 'text-slate-500 line-through' : 'text-slate-900'
                        }`}
                      >
                        {step.title}
                      </span>
                      <p className="mt-1 text-sm text-slate-600">{step.objective}</p>
                    </div>
                  </label>

                  {step.relatedBlueprint && (
                    <button
                      type="button"
                      onClick={() => onInspectBlueprint(step.relatedBlueprint!)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                    >
                      Open {step.relatedBlueprint.split('/').pop()}
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Production CLI Commands Block */}
                <div className="rounded-md overflow-hidden border border-slate-200">
                  <div className="px-3.5 py-2 bg-slate-900 text-slate-300 flex items-center justify-between text-xs">
                    <span className="font-mono">Production Shell Commands</span>
                    <button
                      type="button"
                      onClick={() => copyCommands(step.id, step.commands)}
                      className="inline-flex items-center gap-1 text-slate-200 hover:text-white whitespace-nowrap"
                    >
                      {copiedId === step.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-4 bg-slate-950 text-slate-100 text-xs leading-relaxed overflow-x-auto">
                    <code>{step.commands}</code>
                  </pre>
                </div>

                {/* Verification & Production Standard Details — hairline separated without nested boxes */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">Verification Gate</div>
                    <p className="mt-1 text-slate-600 leading-relaxed">{step.verification}</p>
                  </div>
                  <div className="md:border-l md:border-slate-200 md:pl-6">
                    <div className="font-semibold text-slate-900">Production Engineering Standard</div>
                    <p className="mt-1 text-slate-600 leading-relaxed">{step.productionStandard}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
