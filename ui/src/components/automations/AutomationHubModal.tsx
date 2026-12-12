import React, { useState, useEffect } from 'react';
import {
  Clock,
  History,
  Moon,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  AutomationOverview,
  ChannelTriggerPolicy,
  QuietHoursConfig,
} from '../../types';
import { describeSchedule, formatRelativeTime } from './channelClassifier';
import { ChannelRulesTab, QuietHoursTab } from './AutomationHubTabs';

interface AutomationHubModalProps {
  open: boolean;
  initialTab?: 'scheduled' | 'channels' | 'quiet' | 'history';
  focusChannelId?: string;
  onClose: () => void;
  overview: AutomationOverview;
  busy: boolean;
  onRefresh: () => void;
  onCreateAutomation: (p: {
    name: string;
    description: string;
    schedule_kind: string;
    schedule_value: string;
    prompt: string;
    enabled: boolean;
    dry_run: boolean;
  }) => Promise<boolean>;
  onUpdateAutomation: (id: string, patch: Record<string, unknown>) => Promise<boolean>;
  onDeleteAutomation: (id: string) => Promise<boolean>;
  onRunAutomationNow: (id: string) => Promise<boolean>;
  onUpdateQuietHours: (cfg: QuietHoursConfig) => Promise<boolean>;
  onFlushQuietDigest: () => Promise<boolean>;
  onUpdateChannelRule: (payload: {
    channel_id: string;
    protocol?: string;
    channel_name?: string | null;
    is_group?: boolean;
    policy: ChannelTriggerPolicy;
    mention_keywords?: string | null;
    custom_instructions?: string;
    description?: string;
    is_paused?: boolean;
    dry_run?: boolean;
  }) => Promise<boolean>;
}

export const AutomationHubModal: React.FC<AutomationHubModalProps> = ({
  open,
  initialTab = 'scheduled',
  focusChannelId,
  onClose,
  overview,
  busy,
  onRefresh,
  onCreateAutomation,
  onUpdateAutomation,
  onDeleteAutomation,
  onRunAutomationNow,
  onUpdateQuietHours,
  onFlushQuietDigest,
  onUpdateChannelRule,
}) => {
  const [tab, setTab] = useState<'scheduled' | 'channels' | 'quiet' | 'history'>(initialTab);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [scheduleKind, setScheduleKind] = useState<'daily' | 'interval' | 'once'>('daily');
  const [scheduleValue, setScheduleValue] = useState('08:00');
  const [prompt, setPrompt] = useState('');
  const [dryRun, setDryRun] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    const ok = await onCreateAutomation({
      name: name.trim(),
      description: description.trim(),
      schedule_kind: scheduleKind,
      schedule_value: scheduleValue.trim(),
      prompt: prompt.trim(),
      enabled: true,
      dry_run: dryRun,
    });
    if (ok) {
      setName('');
      setDescription('');
      setPrompt('');
      setDryRun(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 w-full max-w-4xl max-h-[88vh] bg-syndae-950 border border-syndae-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-syndae-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-bold text-white">Automation Hub</h2>
            {overview.quiet_hours_active && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                Quiet Hours Active
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              className="p-1.5 rounded-lg bg-syndae-850 hover:bg-syndae-800 text-slate-300 border border-syndae-700"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-syndae-850 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-4 pt-2 border-b border-syndae-800 flex gap-2 text-xs font-mono overflow-x-auto">
          {[
            { id: 'scheduled', label: `Schedules (${overview.automations.length})`, icon: Clock },
            { id: 'channels', label: `Channel Rules (${overview.channels.length})`, icon: Radio },
            { id: 'quiet', label: `Quiet Hours${overview.deferred_count ? ` (${overview.deferred_count})` : ''}`, icon: Moon },
            { id: 'history', label: `Run History (${overview.recent_runs.length})`, icon: History },
          ].map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`px-3 py-2 border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  tab === item.id
                    ? 'border-amber-400 text-amber-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === 'scheduled' && (
            <>
              <form onSubmit={handleCreate} className="rounded-xl bg-syndae-900/80 border border-syndae-800 p-3 space-y-2.5">
                <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                  <span>New Scheduled Automation</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Name (e.g. Morning Briefing)"
                    className="bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    required
                  />
                  <select
                    value={scheduleKind}
                    onChange={e => {
                      const k = e.target.value as 'daily' | 'interval' | 'once';
                      setScheduleKind(k);
                      setScheduleValue(k === 'daily' ? '08:00' : k === 'interval' ? '60' : new Date(Date.now() + 3600000).toISOString());
                    }}
                    className="bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="daily">Daily (HH:MM)</option>
                    <option value="interval">Every N Minutes</option>
                    <option value="once">One-Time (ISO UTC)</option>
                  </select>
                  <input
                    value={scheduleValue}
                    onChange={e => setScheduleValue(e.target.value)}
                    placeholder={scheduleKind === 'daily' ? '08:00' : scheduleKind === 'interval' ? '60' : '2026-12-12T15:00:00Z'}
                    className="bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
                    required
                  />
                </div>
                <input
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="Short description of what this channel does..."
                  className="w-full bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                />
                <textarea
                  value={prompt}
                  onChange={e => setPrompt(e.target.value)}
                  rows={2}
                  placeholder="Instruction / prompt Syndae should execute on schedule..."
                  className="w-full bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                  required
                />
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                    <input type="checkbox" checked={dryRun} onChange={e => setDryRun(e.target.checked)} />
                    <span>Dry-run mode (log runs without invoking LLM)</span>
                  </label>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    Create Automation
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {overview.automations.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">No scheduled automations yet.</p>
                ) : (
                  overview.automations.map(a => (
                    <div key={a.id} className="rounded-xl bg-syndae-900/70 border border-syndae-800 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-white">{a.name}</span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60">
                            {describeSchedule(a.schedule_kind, a.schedule_value)}
                          </span>
                          {a.dry_run && <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700/60">DRY-RUN</span>}
                          {!a.enabled && <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">PAUSED</span>}
                        </div>
                        <p className="text-[11px] text-slate-400">{a.description || a.prompt}</p>
                        <div className="text-[10px] font-mono text-slate-500">
                          Last: {a.last_run_at ? formatRelativeTime(a.last_run_at) : 'never'} • Next: {a.next_run_at ? a.next_run_at.slice(0, 16).replace('T', ' ') + ' UTC' : 'paused'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button type="button" onClick={() => onRunAutomationNow(a.id)} className="px-2 py-1 rounded bg-cyan-950 hover:bg-cyan-900 text-cyan-300 border border-cyan-800 text-[11px] flex items-center gap-1">
                          <Play className="w-3 h-3" /> Run
                        </button>
                        <button type="button" onClick={() => onUpdateAutomation(a.id, { enabled: !a.enabled })} className="px-2 py-1 rounded bg-syndae-850 hover:bg-syndae-800 text-slate-200 border border-syndae-700 text-[11px] flex items-center gap-1">
                          {a.enabled ? <Pause className="w-3 h-3 text-amber-400" /> : <Play className="w-3 h-3 text-emerald-400" />}
                          {a.enabled ? 'Pause' : 'Enable'}
                        </button>
                        <button type="button" onClick={() => onUpdateAutomation(a.id, { dry_run: !a.dry_run })} className="px-2 py-1 rounded bg-syndae-850 hover:bg-syndae-800 text-slate-300 border border-syndae-700 text-[11px]">
                          {a.dry_run ? 'Live' : 'Dry-Run'}
                        </button>
                        <button type="button" onClick={() => onDeleteAutomation(a.id)} className="p-1.5 rounded hover:bg-rose-950 text-slate-400 hover:text-rose-400">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {tab === 'channels' && (
            <ChannelRulesTab
              channels={overview.channels}
              focusChannelId={focusChannelId}
              onUpdateChannelRule={onUpdateChannelRule}
            />
          )}

          {tab === 'quiet' && (
            <QuietHoursTab
              quietHours={overview.quiet_hours}
              deferredCount={overview.deferred_count}
              busy={busy}
              onUpdateQuietHours={onUpdateQuietHours}
              onFlushQuietDigest={onFlushQuietDigest}
            />
          )}

          {tab === 'history' && (
            <div className="space-y-1.5">
              {overview.recent_runs.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No automation runs recorded yet.</p>
              ) : (
                overview.recent_runs.map(run => (
                  <div key={run.id} className="rounded-lg bg-syndae-900/70 border border-syndae-800 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] uppercase px-1.5 py-0.2 rounded bg-syndae-850 text-cyan-300">{run.source_kind}</span>
                        <span className="font-semibold text-slate-200 truncate">{run.source_name}</span>
                        <span className="font-mono text-[10px] px-1.5 rounded bg-emerald-950/70 text-emerald-300">{run.status}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">{run.summary}</p>
                    </div>
                    <span className="text-[10px] font-mono text-slate-500 shrink-0">{formatRelativeTime(run.created_at)}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
