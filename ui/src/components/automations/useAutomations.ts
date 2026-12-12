import { useState, useEffect, useCallback } from 'react';
import {
  AutomationOverview,
  ChannelTriggerPolicy,
  QuietHoursConfig,
} from '../../types';

const EMPTY_OVERVIEW: AutomationOverview = {
  automations: [],
  channels: [],
  quiet_hours: {
    enabled: false,
    start_hhmm: '23:00',
    end_hhmm: '07:00',
    timezone_offset_mins: -new Date().getTimezoneOffset(),
  },
  quiet_hours_active: false,
  deferred_count: 0,
  recent_runs: [],
};

export const useAutomations = () => {
  const [overview, setOverview] = useState<AutomationOverview>(EMPTY_OVERVIEW);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/automations');
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setOverview({
            automations: data.automations || [],
            channels: data.channels || [],
            quiet_hours: data.quiet_hours || EMPTY_OVERVIEW.quiet_hours,
            quiet_hours_active: Boolean(data.quiet_hours_active),
            deferred_count: data.deferred_count || 0,
            recent_runs: data.recent_runs || [],
          });
        }
      }
    } catch (e) {
      console.error('Failed to fetch automations:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const createAutomation = async (payload: {
    name: string;
    description: string;
    schedule_kind: string;
    schedule_value: string;
    prompt: string;
    enabled: boolean;
    dry_run: boolean;
  }) => {
    setBusy(true);
    try {
      const res = await fetch('/api/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) await refresh();
      return res.ok;
    } finally {
      setBusy(false);
    }
  };

  const updateAutomation = async (
    id: string,
    patch: Partial<{
      name: string;
      description: string;
      schedule_kind: string;
      schedule_value: string;
      prompt: string;
      enabled: boolean;
      dry_run: boolean;
    }>
  ) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/automations/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) await refresh();
      return res.ok;
    } finally {
      setBusy(false);
    }
  };

  const deleteAutomation = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/automations/${id}`, { method: 'DELETE' });
      if (res.ok) await refresh();
      return res.ok;
    } finally {
      setBusy(false);
    }
  };

  const runAutomationNow = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/automations/${id}/run`, { method: 'POST' });
      if (res.ok) await refresh();
      return res.ok;
    } finally {
      setBusy(false);
    }
  };

  const updateQuietHours = async (cfg: QuietHoursConfig) => {
    setBusy(true);
    try {
      const res = await fetch('/api/automations/quiet-hours', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfg),
      });
      if (res.ok) await refresh();
      return res.ok;
    } finally {
      setBusy(false);
    }
  };

  const flushQuietDigest = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/automations/quiet-hours/flush', { method: 'POST' });
      if (res.ok) await refresh();
      return res.ok;
    } finally {
      setBusy(false);
    }
  };

  const updateChannelRule = async (payload: {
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
  }) => {
    setBusy(true);
    try {
      const res = await fetch('/api/tools/channels/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) await refresh();
      return res.ok;
    } finally {
      setBusy(false);
    }
  };

  return {
    overview,
    loading,
    busy,
    refresh,
    createAutomation,
    updateAutomation,
    deleteAutomation,
    runAutomationNow,
    updateQuietHours,
    flushQuietDigest,
    updateChannelRule,
  };
};
