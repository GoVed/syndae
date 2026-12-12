import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Clock,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Radio,
  Search,
  Sliders,
  Trash2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { ClassifiedChannel } from './channelClassifier';
import { ChannelTriggerPolicy } from '../../types';

interface ChannelsDrawerProps {
  open: boolean;
  onClose: () => void;
  channels: ClassifiedChannel[];
  selectedChannelId: string; // 'all' or session.id
  onSelectChannel: (id: string) => void;
  onCreateSession: () => void;
  onDeleteSession: (id: string) => void;
  onOpenAutomationHub: (tab?: 'scheduled' | 'channels' | 'quiet' | 'history', focusChannelId?: string) => void;
  onQuickTogglePause: (ch: ClassifiedChannel) => void;
  onQuickCyclePolicy: (ch: ClassifiedChannel, next: ChannelTriggerPolicy) => void;
  onQuickRunScheduled: (automationId: string) => void;
  quietHoursActive: boolean;
  deferredCount: number;
}

const TONE_CLASSES: Record<ClassifiedChannel['statusTone'], string> = {
  emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  cyan: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
  rose: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  slate: 'bg-slate-700/40 text-slate-300 border-slate-600/50',
};

export const ChannelsDrawer: React.FC<ChannelsDrawerProps> = ({
  open,
  onClose,
  channels,
  selectedChannelId,
  onSelectChannel,
  onCreateSession,
  onDeleteSession,
  onOpenAutomationHub,
  onQuickTogglePause,
  onQuickCyclePolicy,
  onQuickRunScheduled,
  quietHoursActive,
  deferredCount,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'automation' | 'direct'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return channels.filter(c => {
      if (filter === 'automation' && c.category === 'direct') return false;
      if (filter === 'direct' && c.category !== 'direct') return false;
      if (!q) return true;
      return (
        c.cleanTitle.toLowerCase().includes(q) ||
        c.protocol.toLowerCase().includes(q) ||
        c.activityDescription.toLowerCase().includes(q)
      );
    });
  }, [channels, query, filter]);

  const automationChannels = filtered.filter(c => c.category !== 'direct');
  const directChannels = filtered.filter(c => c.category === 'direct');

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={onClose} />
      <aside className="relative z-50 w-80 sm:w-96 max-w-[90vw] h-full bg-syndae-950 border-r border-syndae-800 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="p-3 border-b border-syndae-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Radio className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-bold tracking-wider uppercase text-slate-100">
              Channels & Automations
            </span>
          </div>
          <div className="flex items-center space-x-1">
            <button
              type="button"
              onClick={() => { onCreateSession(); onClose(); }}
              className="p-1.5 rounded-lg bg-syndae-850 hover:bg-syndae-800 text-slate-300 border border-syndae-700/70"
              title="New Direct Chat"
            >
              <Plus className="w-3.5 h-3.5" />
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

        {/* Search + Filter */}
        <div className="p-2.5 border-b border-syndae-800/80 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Filter channels or rules..."
              className="w-full bg-syndae-900 border border-syndae-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="flex items-center gap-1 text-[10px] font-mono">
            {(['all', 'automation', 'direct'] as const).map(f => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`flex-1 py-1 rounded-md border capitalize transition-colors ${
                  filter === f
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-syndae-900 text-slate-400 border-syndae-800 hover:text-slate-200'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable List */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
          {/* All Activity */}
          <button
            type="button"
            onClick={() => { onSelectChannel('all'); onClose(); }}
            className={`w-full p-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
              selectedChannelId === 'all'
                ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/30'
                : 'bg-syndae-850 hover:bg-syndae-800 text-slate-200 border border-syndae-700/60'
            }`}
          >
            <div className="flex items-center space-x-2">
              <Activity className="w-4 h-4" />
              <span>All Activity (Combined)</span>
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-mono bg-black/20">
              {channels.length}
            </span>
          </button>

          {/* Automation Hub Banner */}
          <button
            type="button"
            onClick={() => { onClose(); onOpenAutomationHub('scheduled'); }}
            className="w-full p-2.5 rounded-xl bg-gradient-to-r from-cyan-950/70 to-amber-950/40 hover:from-cyan-900/70 hover:to-amber-900/50 border border-cyan-500/30 text-left flex items-center justify-between transition-all"
          >
            <div className="flex items-center space-x-2">
              <Zap className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-100">Automation Hub</div>
                <div className="text-[10px] text-slate-400">
                  {quietHoursActive
                    ? `Quiet hours active • ${deferredCount} deferred`
                    : 'Schedules, channel rules, quiet hours & logs'}
                </div>
              </div>
            </div>
            <Sliders className="w-3.5 h-3.5 text-cyan-300" />
          </button>

          {/* Distinct Automation Channels Section */}
          {automationChannels.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <Bot className="w-3 h-3" />
                  <span>Automation Channels</span>
                </span>
                <span className="text-[10px] font-mono text-amber-300/80">
                  {automationChannels.length}
                </span>
              </div>

              {automationChannels.map(ch => {
                const selected = selectedChannelId === ch.id;
                const isScheduled = ch.category === 'scheduled';
                return (
                  <div
                    key={ch.id}
                    onClick={() => { onSelectChannel(ch.id); onClose(); }}
                    className={`group rounded-xl p-2.5 cursor-pointer border-l-2 border transition-all ${
                      selected
                        ? 'bg-cyan-950/40 border-cyan-500/60 border-l-cyan-400 text-white'
                        : 'bg-syndae-900/80 hover:bg-syndae-850 border-syndae-800 border-l-amber-500/70 text-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className={`p-1.5 rounded-lg border shrink-0 ${
                          isScheduled
                            ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}>
                          {isScheduled ? <Clock className="w-3.5 h-3.5" /> : <Zap className="w-3.5 h-3.5" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{ch.cleanTitle}</div>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span className="text-[9px] font-mono uppercase text-slate-400">
                              {ch.protocol}{ch.isGroup ? ' • group' : ''}
                            </span>
                            <span className={`text-[9px] font-mono px-1.5 py-0.2 rounded border ${TONE_CLASSES[ch.statusTone]}`}>
                              {ch.statusLabel}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* What this channel is doing */}
                    <p className="mt-1.5 text-[11px] text-slate-400 leading-snug line-clamp-2">
                      {ch.activityDescription}
                    </p>
                    {ch.customRule && (
                      <div className="mt-1 text-[10px] font-mono text-cyan-300/90 bg-cyan-950/50 border border-cyan-800/50 rounded px-1.5 py-0.5 truncate">
                        Rule: {ch.customRule}
                      </div>
                    )}

                    {/* Inline quick controls */}
                    <div className="mt-2 flex items-center justify-end gap-1 opacity-80 group-hover:opacity-100">
                      {isScheduled && ch.automationRecord && (
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); onQuickRunScheduled(ch.automationRecord!.id); }}
                          className="px-1.5 py-0.5 rounded bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 border border-cyan-700/60 text-[10px] flex items-center gap-1"
                          title="Run now"
                        >
                          <Play className="w-2.5 h-2.5" /> Run
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); onQuickTogglePause(ch); }}
                        className="px-1.5 py-0.5 rounded bg-syndae-850 hover:bg-syndae-800 text-slate-300 border border-syndae-700 text-[10px] flex items-center gap-1"
                        title={ch.statusLabel === 'PAUSED' ? 'Resume automation' : 'Pause automation'}
                      >
                        {ch.statusLabel === 'PAUSED' ? <Play className="w-2.5 h-2.5 text-emerald-400" /> : <Pause className="w-2.5 h-2.5 text-amber-400" />}
                        {ch.statusLabel === 'PAUSED' ? 'Resume' : 'Pause'}
                      </button>
                      {!isScheduled && ch.channelId && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            const next: ChannelTriggerPolicy = ch.policyRecord?.policy === 'muted' ? 'mentions' : 'muted';
                            onQuickCyclePolicy(ch, next);
                          }}
                          className="px-1.5 py-0.5 rounded bg-syndae-850 hover:bg-syndae-800 text-slate-300 border border-syndae-700 text-[10px] flex items-center gap-1"
                          title="Toggle Mute"
                        >
                          <VolumeX className="w-2.5 h-2.5" />
                          {ch.policyRecord?.policy === 'muted' ? 'Unmute' : 'Mute'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onClose();
                          onOpenAutomationHub(isScheduled ? 'scheduled' : 'channels', ch.channelId || undefined);
                        }}
                        className="px-1.5 py-0.5 rounded bg-syndae-850 hover:bg-syndae-800 text-slate-300 border border-syndae-700 text-[10px]"
                        title="Configure rule"
                      >
                        Configure
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Direct / Manual Chats Section */}
          {directChannels.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <MessageSquare className="w-3 h-3" />
                  <span>Direct Chats</span>
                </span>
                <span className="text-[10px] font-mono text-slate-500">{directChannels.length}</span>
              </div>

              {directChannels.map(ch => {
                const selected = selectedChannelId === ch.id;
                return (
                  <div
                    key={ch.id}
                    onClick={() => { onSelectChannel(ch.id); onClose(); }}
                    className={`group flex items-center justify-between p-2 rounded-xl cursor-pointer border transition-all ${
                      selected
                        ? 'bg-syndae-800 text-white border-emerald-500/50'
                        : 'bg-syndae-900/50 hover:bg-syndae-850 text-slate-300 border-syndae-800/70'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-medium truncate">{ch.cleanTitle}</div>
                      <div className="text-[10px] text-slate-500 truncate">{ch.activityDescription}</div>
                    </div>
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); onDeleteSession(ch.id); }}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-950/60 text-slate-500 hover:text-rose-400"
                      title="Delete chat"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
