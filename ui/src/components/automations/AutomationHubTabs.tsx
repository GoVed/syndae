import React, { useState, useEffect } from 'react';
import { Save } from 'lucide-react';
import {
  ChannelPolicyRecord,
  ChannelTriggerPolicy,
  QuietHoursConfig,
} from '../../types';

interface ChannelRulesTabProps {
  channels: ChannelPolicyRecord[];
  focusChannelId?: string;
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

export const ChannelRulesTab: React.FC<ChannelRulesTabProps> = ({
  channels,
  focusChannelId,
  onUpdateChannelRule,
}) => {
  const [editingChId, setEditingChId] = useState<string | null>(focusChannelId || null);
  const [chDraft, setChDraft] = useState<{
    policy: ChannelTriggerPolicy;
    description: string;
    custom_instructions: string;
    is_paused: boolean;
    dry_run: boolean;
  } | null>(null);

  const startEdit = (ch: ChannelPolicyRecord) => {
    setEditingChId(ch.channel_id);
    setChDraft({
      policy: ch.policy,
      description: ch.description || '',
      custom_instructions: ch.custom_instructions || '',
      is_paused: Boolean(ch.is_paused),
      dry_run: Boolean(ch.dry_run),
    });
  };

  useEffect(() => {
    if (focusChannelId) {
      const found = channels.find(c => c.channel_id === focusChannelId);
      if (found) startEdit(found);
    }
  }, [focusChannelId, channels]);

  return (
    <div className="space-y-2">
      {channels.map(ch => {
        const isEditing = editingChId === ch.channel_id && chDraft;
        return (
          <div key={ch.channel_id} className="rounded-xl bg-syndae-900/70 border border-syndae-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-white flex items-center gap-2 flex-wrap">
                  <span>{ch.channel_name || ch.channel_id}</span>
                  <span className="text-[10px] font-mono uppercase text-amber-300 bg-amber-950/60 border border-amber-700/50 px-1.5 rounded">
                    {ch.protocol}
                  </span>
                  <span className="text-[10px] font-mono text-slate-300 bg-syndae-850 px-1.5 rounded">
                    {ch.policy}
                  </span>
                  {ch.is_paused && <span className="text-[10px] font-mono text-rose-300 bg-rose-950/70 px-1.5 rounded">PAUSED</span>}
                  {ch.dry_run && <span className="text-[10px] font-mono text-amber-300 bg-amber-950/70 px-1.5 rounded">DRY-RUN</span>}
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {ch.description || `Monitors ${ch.protocol} ${ch.is_group ? 'group' : 'direct'} (${ch.policy})`}
                </p>
                {ch.custom_instructions && (
                  <div className="text-[10px] font-mono text-cyan-300 mt-0.5">Rule: {ch.custom_instructions}</div>
                )}
              </div>
              {!isEditing && (
                <button
                  type="button"
                  onClick={() => startEdit(ch)}
                  className="px-2.5 py-1 rounded-lg bg-syndae-850 hover:bg-syndae-800 text-xs text-slate-200 border border-syndae-700 shrink-0"
                >
                  Edit Rule
                </button>
              )}
            </div>
            {isEditing && chDraft && (
              <div className="pt-2 border-t border-syndae-800 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={chDraft.policy}
                    onChange={e => setChDraft({ ...chDraft, policy: e.target.value as ChannelTriggerPolicy })}
                    className="bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="all">Always Respond (All)</option>
                    <option value="mentions">Mentions Only</option>
                    <option value="muted">Muted</option>
                    <option value="manual">Manual Only</option>
                  </select>
                  <input
                    value={chDraft.description}
                    onChange={e => setChDraft({ ...chDraft, description: e.target.value })}
                    placeholder="Describe what this channel is doing..."
                    className="bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <input
                  value={chDraft.custom_instructions}
                  onChange={e => setChDraft({ ...chDraft, custom_instructions: e.target.value })}
                  placeholder="Custom automation instruction (e.g. Summarize only, never auto-reply)"
                  className="w-full bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                />
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-4 text-xs text-slate-300">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={chDraft.is_paused} onChange={e => setChDraft({ ...chDraft, is_paused: e.target.checked })} />
                      <span>Pause channel</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={chDraft.dry_run} onChange={e => setChDraft({ ...chDraft, dry_run: e.target.checked })} />
                      <span>Dry-run (log only)</span>
                    </label>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setEditingChId(null)} className="px-2.5 py-1 rounded bg-syndae-850 text-xs text-slate-400">
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onUpdateChannelRule({
                          channel_id: ch.channel_id,
                          protocol: ch.protocol,
                          channel_name: ch.channel_name,
                          is_group: ch.is_group,
                          policy: chDraft.policy,
                          mention_keywords: ch.mention_keywords,
                          description: chDraft.description,
                          custom_instructions: chDraft.custom_instructions,
                          is_paused: chDraft.is_paused,
                          dry_run: chDraft.dry_run,
                        });
                        setEditingChId(null);
                      }}
                      className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <Save className="w-3 h-3" /> Save
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

interface QuietHoursTabProps {
  quietHours: QuietHoursConfig;
  deferredCount: number;
  busy: boolean;
  onUpdateQuietHours: (cfg: QuietHoursConfig) => Promise<boolean>;
  onFlushQuietDigest: () => Promise<boolean>;
}

export const QuietHoursTab: React.FC<QuietHoursTabProps> = ({
  quietHours,
  deferredCount,
  busy,
  onUpdateQuietHours,
  onFlushQuietDigest,
}) => {
  const [qhForm, setQhForm] = useState<QuietHoursConfig>(quietHours);

  useEffect(() => {
    setQhForm(quietHours);
  }, [quietHours]);

  return (
    <div className="rounded-xl bg-syndae-900/80 border border-syndae-800 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-xs font-bold text-white">Quiet Hours & Digest Batching</h3>
          <p className="text-[11px] text-slate-400">
            Defer inbound automation triggers during quiet hours and deliver one consolidated summary when quiet hours end.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={qhForm.enabled}
            onChange={e => setQhForm({ ...qhForm, enabled: e.target.checked })}
          />
          <span>Enabled</span>
        </label>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="text-[10px] font-mono text-slate-400 block mb-1">Start (HH:MM)</label>
          <input type="time" value={qhForm.start_hhmm} onChange={e => setQhForm({ ...qhForm, start_hhmm: e.target.value })} className="w-full bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100" />
        </div>
        <div>
          <label className="text-[10px] font-mono text-slate-400 block mb-1">End (HH:MM)</label>
          <input type="time" value={qhForm.end_hhmm} onChange={e => setQhForm({ ...qhForm, end_hhmm: e.target.value })} className="w-full bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100" />
        </div>
        <div>
          <label className="text-[10px] font-mono text-slate-400 block mb-1">UTC Offset (mins)</label>
          <input type="number" value={qhForm.timezone_offset_mins} onChange={e => setQhForm({ ...qhForm, timezone_offset_mins: Number(e.target.value) })} className="w-full bg-syndae-950 border border-syndae-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono" />
        </div>
      </div>
      <div className="flex items-center justify-between pt-2 border-t border-syndae-800">
        <div className="text-xs text-slate-400">
          Currently buffered for digest: <strong className="text-amber-300">{deferredCount}</strong> event(s)
        </div>
        <div className="flex items-center gap-2">
          {deferredCount > 0 && (
            <button type="button" onClick={onFlushQuietDigest} disabled={busy} className="px-3 py-1.5 rounded-lg bg-amber-600/80 hover:bg-amber-500 text-white text-xs font-semibold">
              Flush Digest Now
            </button>
          )}
          <button type="button" onClick={() => onUpdateQuietHours(qhForm)} disabled={busy} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1">
            <Save className="w-3.5 h-3.5" /> Save Quiet Hours
          </button>
        </div>
      </div>
    </div>
  );
};
