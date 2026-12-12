import { describe, it, expect } from 'vitest';
import { classifySessionChannel, describeSchedule } from '../components/automations/channelClassifier';

describe('channelClassifier', () => {
  it('classifies scheduled automation sessions separately with schedule description', () => {
    const res = classifySessionChannel(
      {
        id: 's-auto',
        title: '[AUTOMATION] Morning Briefing',
        created_at: '2026-12-11T08:00:00Z',
        updated_at: '2026-12-11T08:00:00Z',
      },
      [],
      [
        {
          id: 'a-1',
          name: 'Morning Briefing',
          description: 'Summarizes overnight alerts',
          schedule_kind: 'daily',
          schedule_value: '08:00',
          prompt: 'Give me a morning summary',
          session_id: 's-auto',
          enabled: true,
          dry_run: false,
          last_run_at: null,
          next_run_at: '2026-12-12T08:00:00Z',
          last_status: 'scheduled',
          created_at: '2026-12-11T08:00:00Z',
          updated_at: '2026-12-11T08:00:00Z',
        },
      ]
    );
    expect(res.category).toBe('scheduled');
    expect(res.statusLabel).toBe('SCHEDULED');
    expect(res.activityDescription).toContain('Summarizes overnight alerts');
    expect(res.activityDescription).toContain('Daily at 08:00');
  });

  it('classifies inbound channels with policy, custom rule, and paused/dry-run states', () => {
    const res = classifySessionChannel(
      {
        id: 's-in',
        title: '[EMAIL] Alerts (alerts@example.com)',
        created_at: '2026-12-11T08:00:00Z',
        updated_at: '2026-12-11T08:00:00Z',
      },
      [
        {
          channel_id: 'alerts@example.com',
          protocol: 'email',
          channel_name: 'Alerts',
          is_group: false,
          policy: 'all',
          mention_keywords: null,
          custom_instructions: 'Summarize only, never reply',
          description: 'Tracks billing alerts',
          is_paused: false,
          dry_run: true,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      []
    );
    expect(res.category).toBe('inbound');
    expect(res.statusLabel).toBe('DRY-RUN');
    expect(res.activityDescription).toContain('Tracks billing alerts');
    expect(res.customRule).toBe('Summarize only, never reply');
  });

  it('classifies regular user sessions as direct chats', () => {
    const res = classifySessionChannel(
      {
        id: 's-direct',
        title: 'Project Planning',
        created_at: '2026-12-11T08:00:00Z',
        updated_at: '2026-12-11T08:00:00Z',
      },
      [],
      []
    );
    expect(res.category).toBe('direct');
    expect(res.statusLabel).toBe('DIRECT');
    expect(describeSchedule('interval', '30')).toBe('Every 30m');
  });
});
