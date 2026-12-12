import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ApprovalTicket,
  ChatSession,
  ChatMessage,
  AuthStatus,
} from '../types';

interface UseChatStateProps {
  refreshAuditData: () => void;
  setAuthStatus: React.Dispatch<React.SetStateAction<AuthStatus | null>>;
  setPendingTickets: React.Dispatch<React.SetStateAction<ApprovalTicket[]>>;
}

export const useChatState = ({
  refreshAuditData,
  setAuthStatus,
  setPendingTickets,
}: UseChatStateProps) => {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [liveThought, setLiveThought] = useState('');
  const [liveStreamingText, setLiveStreamingText] = useState('');
  const [liveToolExecutions, setLiveToolExecutions] = useState<any[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isGeneratingOptions, setIsGeneratingOptions] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const activeSessionRef = useRef<ChatSession | null>(null);
  activeSessionRef.current = activeSession;
  const liveStreamingTextRef = useRef('');
  liveStreamingTextRef.current = liveStreamingText;
  const liveThoughtRef = useRef('');
  liveThoughtRef.current = liveThought;
  const liveToolExecutionsRef = useRef<any[]>([]);
  liveToolExecutionsRef.current = liveToolExecutions;
  const liveStepRef = useRef(1);

  const resetStreamingState = useCallback(() => {
    setIsStreaming(false);
    setIsGeneratingOptions(false);
    setLiveStreamingText('');
    setLiveThought('');
    setLiveToolExecutions([]);
    liveStepRef.current = 1;
  }, []);

  const loadMessages = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`/api/chat/sessions/${sessionId}/messages`);
      const data = await res.json();
      if (data.success) {
        setMessages(data.messages);
      }
    } catch (e) {
      console.error('Failed to load messages', e);
    }
  }, []);

  useEffect(() => {
    resetStreamingState();
    setChatError(null);
    if (activeSession?.id) {
      loadMessages(activeSession.id);
    } else {
      setMessages([]);
    }
  }, [activeSession?.id, loadMessages, resetStreamingState]);

  // Streaming watchdog: polls messages and pending tickets if turn finishes or pauses without socket done
  useEffect(() => {
    if (!isStreaming || !activeSession?.id) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/chat/sessions/${activeSession.id}/messages`);
        const data = await res.json();
        if (data.success && Array.isArray(data.messages) && data.messages.length > 0) {
          const lastMsg = data.messages[data.messages.length - 1];
          if (lastMsg && lastMsg.role === 'assistant') {
            setMessages(data.messages);
            resetStreamingState();
          }
        }

        // Check for any pending approval tickets in case socket disconnected
        const tRes = await fetch('/api/hitl/tickets');
        const tData = await tRes.json();
        if (tData.success && Array.isArray(tData.pending)) {
          setPendingTickets(tData.pending);
        }
      } catch (err) {
        console.error('Watchdog polling error', err);
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [isStreaming, activeSession?.id, setPendingTickets]);

  const handleCreateSession = useCallback(async (mode: 'chat' | 'mission') => {
    try {
      const res = await fetch('/api/chat/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (data.success) {
        setSessions(prev => [data.session, ...prev]);
        setActiveSession(data.session);
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  const handleDeleteSession = useCallback(async (id: string) => {
    try {
      await fetch(`/api/chat/sessions/${id}`, { method: 'DELETE' });
      setSessions(prev => {
        const remaining = prev.filter(s => s.id !== id);
        if (activeSessionRef.current?.id === id) {
          setActiveSession(remaining[0] || null);
        }
        return remaining;
      });
    } catch (e) {
      console.error(e);
    }
  }, []);

  const handleRenameSession = useCallback(async (id: string, newTitle: string) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    try {
      const res = await fetch(`/api/chat/sessions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed }),
      });
      const data = await res.json();
      if (data.success && data.session) {
        setSessions(prev => prev.map(s => (s.id === id ? { ...s, title: data.session.title } : s)));
        setActiveSession(prev => (prev?.id === id ? { ...prev, title: data.session.title } : prev));
      }
    } catch (e) {
      console.error('Failed to rename session', e);
    }
  }, []);

  const handleSendPrompt = useCallback(async (sessionId: string, prompt: string, mode: string, images?: string[]) => {
    const optimisticMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      session_id: sessionId,
      role: 'user',
      content: prompt,
      thought: null,
      images: images && images.length > 0 ? images : null,
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, optimisticMsg]);
    resetStreamingState();
    setIsStreaming(true);
    setChatError(null);

    try {
      const res = await fetch('/api/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          prompt,
          mode,
          images: images && images.length > 0 ? images : undefined,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setIsStreaming(false);
        setChatError(data.error || 'Failed to dispatch prompt');
        loadMessages(sessionId);
      }
    } catch (e) {
      setIsStreaming(false);
      setChatError(e instanceof Error ? e.message : 'Network communication error');
      console.error(e);
      loadMessages(sessionId);
    }
  }, [loadMessages, resetStreamingState]);

  const handleIncomingChatEvent = useCallback((evt: any, eventSessionId?: string) => {
    const isForActiveSession = !eventSessionId || eventSessionId === activeSessionRef.current?.id;

    if (evt.type === 'session_title_updated' && evt.title) {
      const updatedId = eventSessionId || activeSessionRef.current?.id;
      if (updatedId) {
        setSessions(prev =>
          prev.map(s => (s.id === updatedId ? { ...s, title: evt.title } : s))
        );
        setActiveSession(prev => (prev?.id === updatedId ? { ...prev, title: evt.title } : prev));
      }
      return;
    }

    if (evt.type === 'onboarding_completed') {
      setAuthStatus(prev => (prev ? { ...prev, onboarded: true } : null));
      return;
    }

    if (evt.type === 'generating_options') {
      if (isForActiveSession) {
        setIsGeneratingOptions(true);
      }
      return;
    }

    if (evt.type === 'tool_pending_approval') {
      setPendingTickets(prev => [
        ...prev.filter(t => t.ticket_id !== evt.ticket.ticket_id),
        evt.ticket,
      ]);
      if (isForActiveSession) {
        setLiveToolExecutions(prev =>
          prev.map(item =>
            item.tool_name === evt.ticket.tool_name ? { ...item, status: 'pending_approval' } : item
          )
        );
      }
      return;
    } else if (evt.type === 'tool_approved') {
      if (isForActiveSession) {
        setLiveToolExecutions(prev =>
          prev.map(item =>
            item.id === evt.ticket_id ? { ...item, status: 'approved' } : item
          )
        );
      }
      return;
    } else if (evt.type === 'tool_rejected') {
      if (isForActiveSession) {
        setLiveToolExecutions(prev =>
          prev.map(item =>
            item.id === evt.ticket_id ? { ...item, status: 'rejected' } : item
          )
        );
      }
      return;
    }

    if (!isForActiveSession) {
      if (evt.type === 'queued' || evt.type === 'queue_started' || evt.type === 'done') {
        fetch('/api/chat/sessions')
          .then(r => r.json())
          .then(sData => {
            if (sData.success && Array.isArray(sData.sessions)) {
              setSessions(sData.sessions);
            }
          })
          .catch(() => {});
      }
      if (evt.type === 'tool_completed') {
        refreshAuditData();
      }
      return;
    }

    const targetSessionId = activeSessionRef.current?.id;

    if (evt.type === 'queued') {
      setIsStreaming(true);
      setLiveStreamingText(`⏳ Queued in GPU scheduler (Position ${evt.queue_position}/${evt.total_queued}). Waiting for inference slot...`);
    } else if (evt.type === 'queue_started') {
      setIsStreaming(true);
      setLiveStreamingText(prev => (prev.startsWith('⏳ Queued in GPU scheduler') ? '' : prev));
      if (liveToolExecutionsRef.current.length > 0) {
        liveStepRef.current += 1;
        setLiveStreamingText('');
        setLiveThought('');
      }
      if (targetSessionId) {
        loadMessages(targetSessionId);
      }
    } else if (evt.type === 'thought') {
      setIsStreaming(true);
      setLiveThought(prev => prev + (evt.content || ''));
    } else if (evt.type === 'token') {
      setIsStreaming(true);
      setLiveStreamingText(prev => prev + (evt.content || ''));
    } else if (evt.type === 'tool_call_started') {
      const stepNum = liveStepRef.current;
      const stepText = liveStreamingTextRef.current.trim();
      const stepThought = liveThoughtRef.current.trim();
      if (stepText) setLiveStreamingText('');
      if (stepThought) setLiveThought('');
      setLiveToolExecutions(prev => [
        ...prev,
        {
          id: evt.id,
          tool_name: evt.tool_name,
          arguments: evt.arguments,
          status: 'running',
          step: stepNum,
          text: stepText || null,
          thought: stepThought || null,
        },
      ]);
    } else if (evt.type === 'tool_completed') {
      setLiveToolExecutions(prev =>
        prev.map(item =>
          item.id === evt.id
            ? { ...item, status: 'completed', output: evt.output, success: evt.success, duration_ms: evt.duration_ms }
            : item
        )
      );
      refreshAuditData();
    } else if (evt.type === 'done') {
      if (targetSessionId) {
        fetch(`/api/chat/sessions/${targetSessionId}/messages`)
          .then(r => r.json())
          .then(d => {
            if (d.success && Array.isArray(d.messages)) {
              setMessages(d.messages);
            }
          })
          .catch(err => {
            console.error('Failed to reload messages on done:', err);
          })
          .finally(() => {
            resetStreamingState();
            fetch('/api/auth/status')
              .then(r => r.json())
              .then(s => setAuthStatus(s))
              .catch(() => {});
            fetch('/api/chat/sessions')
              .then(r => r.json())
              .then(sData => {
                if (sData.success && Array.isArray(sData.sessions)) {
                  setSessions(sData.sessions);
                }
              })
              .catch(() => {});
          });
      } else {
        resetStreamingState();
      }
    } else if (evt.type === 'error') {
      resetStreamingState();
      setChatError(evt.message || 'Inference engine connection error. The model may still be initializing.');
      if (targetSessionId) {
        loadMessages(targetSessionId);
      }
    }
  }, [loadMessages, refreshAuditData, resetStreamingState, setAuthStatus, setPendingTickets]);

  return {
    sessions,
    setSessions,
    activeSession,
    setActiveSession,
    messages,
    setMessages,
    liveThought,
    liveStreamingText,
    liveToolExecutions,
    isStreaming,
    setIsStreaming,
    isGeneratingOptions,
    chatError,
    setChatError,
    loadMessages,
    handleCreateSession,
    handleDeleteSession,
    handleRenameSession,
    handleSendPrompt,
    handleIncomingChatEvent,
  };
};
