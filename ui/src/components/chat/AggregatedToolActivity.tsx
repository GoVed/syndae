import React, { useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  XCircle,
  Clock,
  ChevronDown,
  ChevronRight,
  Code2,
  Loader2,
} from 'lucide-react';
import { ToolExecutionCard } from './types';
import { formatToolActivity, FormattedToolInfo } from './toolFormatter';

export { formatToolActivity };
export type { FormattedToolInfo };

export interface AggregatedToolActivityProps {
  executions: ToolExecutionCard[];
  defaultExpanded?: boolean;
}

interface GroupedStep {
  stepNum: number;
  thought: string | null;
  text: string | null;
  items: ToolExecutionCard[];
}

function formatDuration(ms?: number): string | null {
  if (!ms || ms <= 0) return null;
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export const AggregatedToolActivity: React.FC<AggregatedToolActivityProps> = ({
  executions,
  defaultExpanded = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [openRawParams, setOpenRawParams] = useState<Record<string, boolean>>({});

  const groupedSteps = useMemo<GroupedStep[]>(() => {
    if (!executions || executions.length === 0) return [];
    const groups: GroupedStep[] = [];
    const byStep = new Map<number, GroupedStep>();

    executions.forEach((exec, idx) => {
      const stepNum = exec.step && exec.step > 0 ? exec.step : idx + 1;
      let group = byStep.get(stepNum);
      if (!group) {
        group = {
          stepNum,
          thought: exec.thought?.trim() || null,
          text: exec.text?.trim() || null,
          items: [],
        };
        byStep.set(stepNum, group);
        groups.push(group);
      } else {
        if (!group.thought && exec.thought?.trim()) group.thought = exec.thought.trim();
        if (!group.text && exec.text?.trim()) group.text = exec.text.trim();
      }
      group.items.push(exec);
    });

    return groups;
  }, [executions]);

  if (!executions || executions.length === 0) {
    return null;
  }

  const toggleRawParams = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenRawParams(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const runningExec = executions.find(
    e => e.status === 'running' || e.status === 'pending_approval'
  );
  const completedCount = executions.filter(e => e.status === 'completed').length;
  const rejectedCount = executions.filter(e => e.status === 'rejected').length;
  const isAllDone = !runningExec && completedCount + rejectedCount === executions.length;

  let headerTitle = '';
  if (runningExec) {
    const info = formatToolActivity(runningExec.tool_name, runningExec.arguments);
    const stepLabel = runningExec.step ? `Step ${runningExec.step}: ` : '';
    headerTitle = `${stepLabel}${info.actionDescription}`;
  } else if (isAllDone) {
    if (executions.length === 1) {
      const info = formatToolActivity(executions[0].tool_name, executions[0].arguments);
      headerTitle = `Completed ${info.friendlyName}`;
    } else {
      const uniqueNames = Array.from(
        new Set(executions.map(e => formatToolActivity(e.tool_name, e.arguments).friendlyName))
      );
      const stepSuffix = groupedSteps.length > 1 ? ` across ${groupedSteps.length} steps` : '';
      headerTitle = `Completed ${executions.length} actions${stepSuffix} (${uniqueNames.join(', ')})`;
    }
  } else {
    headerTitle = `Actions in progress (${completedCount}/${executions.length} completed)`;
  }

  return (
    <div className="w-full max-w-3xl rounded-xl border border-syndae-750/70 bg-syndae-900/85 backdrop-blur-md shadow-sm transition-all duration-200 hover:border-syndae-700 overflow-hidden">
      {/* Aggregated Single Header */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setIsExpanded(!isExpanded)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsExpanded(!isExpanded);
          }
        }}
        className="w-full px-3.5 py-2.5 flex items-center justify-between text-left select-none cursor-pointer group bg-syndae-850/60 hover:bg-syndae-800/60 transition-colors"
      >
        <div className="flex items-center space-x-2.5 min-w-0 flex-1 mr-2">
          <div className="relative flex items-center justify-center w-6 h-6 shrink-0 rounded-lg bg-syndae-950 border border-white/5">
            {runningExec ? (
              <>
                <Loader2 className="w-3.5 h-3.5 text-cyan-400 smooth-spin-ring" />
                <span className="absolute w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping opacity-75" />
              </>
            ) : rejectedCount > 0 ? (
              <XCircle className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            )}
          </div>

          <div className="flex items-center space-x-2 min-w-0 flex-1">
            <span className="text-xs font-medium text-slate-200 truncate">
              {headerTitle}
            </span>
            {executions.length > 1 && runningExec && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-cyan-950/70 border border-cyan-500/30 text-cyan-300 shrink-0">
                {completedCount + 1}/{executions.length}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center space-x-1.5 shrink-0 text-slate-400 group-hover:text-slate-200 text-xs transition-colors">
          <span className="text-[11px] text-slate-400 font-normal hidden sm:inline">
            {isExpanded ? 'Hide timeline' : `View timeline (${executions.length})`}
          </span>
          <span className="text-[11px] text-slate-400 font-normal sm:hidden">
            {isExpanded ? 'Hide' : `${executions.length}`}
          </span>
          {isExpanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          )}
        </div>
      </div>

      {/* Expandable Step-by-Step Chronological Timeline (Grouped by Step) */}
      {isExpanded && (
        <div className="border-t border-syndae-800/80 p-3 sm:p-4 space-y-3.5 bg-syndae-950/80">
          <div className="relative pl-3 space-y-4 before:absolute before:left-1 before:top-2.5 before:bottom-2 before:w-0.5 before:bg-syndae-800">
            {groupedSteps.map((group, gIdx) => {
              const stepRunning = group.items.some(i => i.status === 'running');
              const stepPending = group.items.some(i => i.status === 'pending_approval');
              const stepRejected = group.items.some(i => i.status === 'rejected');
              const totalMs = group.items.reduce((sum, i) => sum + (i.duration_ms || 0), 0);
              const totalDurationText = formatDuration(totalMs);

              return (
                <div key={`step-${group.stepNum}-${gIdx}`} className="relative pl-4 text-xs">
                  {/* Single Timeline Bullet per Step */}
                  <div className="absolute -left-3.5 top-1 flex items-center justify-center w-5 h-5 rounded-full bg-syndae-900 border border-syndae-750">
                    {stepRunning ? (
                      <Loader2 className="w-3 h-3 text-cyan-400 smooth-spin-ring" />
                    ) : stepPending ? (
                      <Clock className="w-3 h-3 text-amber-400" />
                    ) : stepRejected ? (
                      <XCircle className="w-3 h-3 text-rose-400" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    )}
                  </div>

                  <div className="space-y-2">
                    {/* Step Heading + Parallel Badge + Total Duration */}
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-medium">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-300">
                          Step {gIdx + 1}
                        </span>
                        {group.items.length > 1 && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-syndae-850 text-slate-400 border border-syndae-750">
                            {group.items.length} parallel actions
                          </span>
                        )}
                      </div>
                      {totalDurationText && (
                        <span className="text-[10px] font-mono text-slate-500">
                          {totalDurationText}
                        </span>
                      )}
                    </div>

                    {/* Step Reasoning (Shown ONCE per step before its tool calls) */}
                    {group.thought && (
                      <div className="p-2.5 rounded-lg bg-purple-950/20 border border-purple-900/40 text-purple-200/90 text-[11px] leading-relaxed">
                        <div className="flex items-center gap-1.5 font-medium text-purple-300 text-[10.5px] mb-1">
                          <Brain className="w-3 h-3 text-purple-400" />
                          <span>Step Reasoning</span>
                        </div>
                        <div className="whitespace-pre-wrap font-sans text-purple-200/80 pl-4.5 break-words">
                          {group.thought}
                        </div>
                      </div>
                    )}

                    {/* Step Conversational Statement */}
                    {group.text && (
                      <div className="px-3 py-1.5 rounded-lg bg-syndae-850/80 border border-syndae-750/70 text-slate-200 text-xs leading-relaxed font-sans break-words">
                        {group.text}
                      </div>
                    )}

                    {/* Tool Action Cards inside this Step */}
                    <div className="space-y-2">
                      {group.items.map((exec, idx) => {
                        const info = formatToolActivity(exec.tool_name, exec.arguments);
                        const StepIcon = info.icon;
                        const rawKey = exec.id || `${gIdx}-${idx}`;
                        const isRawOpen = openRawParams[rawKey] || false;
                        const itemDuration = formatDuration(exec.duration_ms);

                        return (
                          <div
                            key={rawKey}
                            className="p-2.5 rounded-lg bg-syndae-900/90 border border-syndae-800/90 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center space-x-2 min-w-0">
                                <StepIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="font-semibold text-slate-100 truncate">
                                  {info.friendlyName}
                                </span>
                                <code className="text-[10px] font-mono text-slate-500 bg-syndae-950 px-1.5 py-0.5 rounded border border-white/5">
                                  {exec.tool_name}
                                </code>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {group.items.length > 1 && itemDuration && (
                                  <span className="text-[10px] font-mono text-slate-500">
                                    {itemDuration}
                                  </span>
                                )}
                                <span
                                  className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                                    exec.status === 'running'
                                      ? 'bg-cyan-950/70 text-cyan-300 border border-cyan-500/30 animate-pulse'
                                      : exec.status === 'pending_approval'
                                      ? 'bg-amber-950/70 text-amber-300 border border-amber-500/30'
                                      : exec.status === 'rejected'
                                      ? 'bg-rose-950/70 text-rose-300 border border-rose-500/30'
                                      : 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/30'
                                  }`}
                                >
                                  {exec.status === 'running'
                                    ? 'In progress'
                                    : exec.status === 'pending_approval'
                                    ? 'Pending approval'
                                    : exec.status === 'rejected'
                                    ? 'Rejected'
                                    : 'Completed'}
                                </span>
                              </div>
                            </div>

                            {info.summaryDetail && (
                              <p className="text-[11.5px] text-slate-300 break-words pl-5">
                                {info.summaryDetail}
                              </p>
                            )}

                            <div className="pt-1 pl-5">
                              <button
                                type="button"
                                onClick={e => toggleRawParams(rawKey, e)}
                                className="inline-flex items-center space-x-1 text-[10.5px] text-slate-400 hover:text-cyan-300 transition-colors select-none cursor-pointer"
                              >
                                <Code2 className="w-3 h-3" />
                                <span>
                                  {isRawOpen ? 'Hide raw parameters & output' : 'Show raw parameters & output'}
                                </span>
                              </button>

                              {isRawOpen && (
                                <div className="mt-2 space-y-2 font-mono text-[10.5px]">
                                  <div>
                                    <div className="text-[9.5px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                                      Parameters
                                    </div>
                                    <pre className="p-2 rounded bg-syndae-950 border border-syndae-800 text-slate-300 overflow-x-auto max-h-36">
                                      {JSON.stringify(exec.arguments, null, 2)}
                                    </pre>
                                  </div>
                                  {exec.output && (
                                    <div>
                                      <div className="text-[9.5px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                                        Output
                                      </div>
                                      <pre className="p-2 rounded bg-syndae-950 border border-syndae-800 text-emerald-300 overflow-x-auto max-h-36">
                                        {exec.output}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
