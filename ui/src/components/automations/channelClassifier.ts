import { AutomationRecord, ChannelPolicyRecord, ChatSession } from '../../types';

export type ChannelCategory = 'scheduled' | 'inbound' | 'direct';

export interface ClassifiedChannel {
  id: string;
  session: ChatSession;
  category: ChannelCategory;
  protocol: string;
  cleanTitle: string;
  channelId: string | null;
  isGroup: boolean;
  statusLabel: string;
  statusTone: 'emerald' | 'amber' | 'cyan' | 'rose' | 'slate';
  activityDescription: string;
  customRule: string | null;
  policyRecord?: ChannelPolicyRecord;
  automationRecord?: AutomationRecord;
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'idle';
  const ts = Date.parse(iso);
  if (isNaN(ts)) return 'idle';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function describeSchedule(kind: string, value: string): string {
  if (kind === 'daily') return `Daily at ${value}`;
  if (kind === 'interval') return `Every ${value}m`;
  if (kind === 'once') return `One-time (${value.slice(0, 16).replace('T', ' ')})`;
  return `${kind}: ${value}`;
}

function parseSessionHeader(title: string): {
  tag: string | null;
  cleanTitle: string;
  channelId: string | null;
} {
  const tagMatch = title.match(/^\[([A-Z0-9_-]+)\]\s*(.*)$/i);
  if (!tagMatch) {
    return { tag: null, cleanTitle: title || 'Untitled Chat', channelId: null };
  }
  const tag = tagMatch[1].toLowerCase();
  let rest = tagMatch[2].trim();
  let channelId: string | null = null;
  const idMatch = rest.match(/^(.*)\s+\(([^)]+)\)$/);
  if (idMatch) {
    rest = idMatch[1].trim();
    channelId = idMatch[2].trim();
  }
  return { tag, cleanTitle: rest || title, channelId };
}

export function classifySessionChannel(
  session: ChatSession,
  policies: ChannelPolicyRecord[],
  automations: AutomationRecord[]
): ClassifiedChannel {
  const parsed = parseSessionHeader(session.title || '');
  const linkedAuto = automations.find(a => a.session_id === session.id);

  // 1. Scheduled Automation Channel
  if (parsed.tag === 'automation' || linkedAuto) {
    const auto = linkedAuto;
    const isDry = auto?.dry_run ?? false;
    const isPaused = auto ? !auto.enabled : false;
    const sched = auto ? describeSchedule(auto.schedule_kind, auto.schedule_value) : 'Scheduled task';
    const descBase = auto?.description?.trim() || sched;
    const lastStr = auto?.last_run_at ? `Last ran ${formatRelativeTime(auto.last_run_at)}` : 'Awaiting first run';

    return {
      id: session.id,
      session,
      category: 'scheduled',
      protocol: 'automation',
      cleanTitle: auto?.name || parsed.cleanTitle,
      channelId: auto?.id || null,
      isGroup: false,
      statusLabel: isPaused ? 'PAUSED' : isDry ? 'DRY-RUN' : 'SCHEDULED',
      statusTone: isPaused ? 'slate' : isDry ? 'amber' : 'cyan',
      activityDescription: `${descBase} • ${sched} • ${lastStr}`,
      customRule: auto?.prompt ? auto.prompt.slice(0, 90) : null,
      automationRecord: auto,
    };
  }

  // 2. Inbound Event Automation Channel ([PROTOCOL] Name (channel_id))
  if (parsed.tag) {
    const policy = policies.find(
      p =>
        (parsed.channelId && p.channel_id === parsed.channelId) ||
        (p.protocol.toLowerCase() === parsed.tag &&
          p.channel_name &&
          p.channel_name.toLowerCase() === parsed.cleanTitle.toLowerCase())
    );
    const isGroup = policy?.is_group ?? false;
    const effectivePolicy = policy?.policy || (isGroup ? 'mentions' : 'all');
    const isPaused = Boolean(policy?.is_paused);
    const isDry = Boolean(policy?.dry_run);

    let statusLabel = 'LIVE';
    let statusTone: ClassifiedChannel['statusTone'] = 'emerald';
    if (isPaused) {
      statusLabel = 'PAUSED';
      statusTone = 'rose';
    } else if (isDry) {
      statusLabel = 'DRY-RUN';
      statusTone = 'amber';
    } else if (effectivePolicy === 'muted' || effectivePolicy === 'manual') {
      statusLabel = effectivePolicy.toUpperCase();
      statusTone = 'slate';
    } else if (effectivePolicy === 'mentions') {
      statusLabel = 'MENTIONS';
      statusTone = 'amber';
    }

    const actionText = isPaused
      ? 'Automation paused (events skipped)'
      : isDry
        ? 'Logging inbound events only (no LLM replies)'
        : effectivePolicy === 'muted'
          ? 'Muted — ambient events ignored'
          : effectivePolicy === 'manual'
            ? 'Manual only — responds when you message'
            : effectivePolicy === 'mentions'
              ? `Monitoring ${isGroup ? 'group' : 'channel'} for @mentions & keywords`
              : `Auto-triaging all incoming ${parsed.tag.toUpperCase()} events`;

    const customDesc = policy?.description?.trim();
    const activityDescription = customDesc
      ? `${customDesc} • ${formatRelativeTime(session.updated_at)}`
      : `${actionText} • Active ${formatRelativeTime(session.updated_at)}`;

    return {
      id: session.id,
      session,
      category: 'inbound',
      protocol: parsed.tag,
      cleanTitle: parsed.cleanTitle,
      channelId: parsed.channelId || policy?.channel_id || null,
      isGroup,
      statusLabel,
      statusTone,
      activityDescription,
      customRule: policy?.custom_instructions?.trim() || null,
      policyRecord: policy,
    };
  }

  // 3. Direct / Manual User Chat
  return {
    id: session.id,
    session,
    category: 'direct',
    protocol: 'direct',
    cleanTitle: parsed.cleanTitle,
    channelId: null,
    isGroup: false,
    statusLabel: 'DIRECT',
    statusTone: 'slate',
    activityDescription: `Direct conversation • Active ${formatRelativeTime(session.updated_at)}`,
    customRule: null,
  };
}
