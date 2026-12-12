import { useState, useEffect, useCallback } from 'react';
import { ChatMessage } from '../../types';

export function useUnifiedMessages(
  selectedChannelId: string,
  isStreaming: boolean,
  sessionsCount: number
) {
  const [unifiedMessages, setUnifiedMessages] = useState<ChatMessage[]>([]);

  const fetchUnified = useCallback(async () => {
    try {
      const url =
        selectedChannelId === 'all'
          ? '/api/chat/messages/unified?limit=250'
          : `/api/chat/sessions/${selectedChannelId}/messages`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.messages)) {
          setUnifiedMessages(data.messages);
        }
      }
    } catch (e) {
      console.error('Failed to fetch unified messages:', e);
    }
  }, [selectedChannelId]);

  useEffect(() => {
    fetchUnified();
  }, [fetchUnified, isStreaming, sessionsCount]);

  useEffect(() => {
    const timer = setInterval(fetchUnified, 8000);
    return () => clearInterval(timer);
  }, [fetchUnified]);

  return { unifiedMessages, fetchUnified };
}
