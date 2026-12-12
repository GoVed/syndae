import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { X, Zap } from 'lucide-react';
import {
  ApprovalTicket,
  ChatSession,
  ChannelTriggerPolicy,
  MemoryFile,
} from '../types';
import { ChatInputBar } from './chat/ChatInputBar';
import { useAutomations } from './automations/useAutomations';
import { useUnifiedMessages } from './automations/useUnifiedMessages';
import {
  classifySessionChannel,
  ClassifiedChannel,
} from './automations/channelClassifier';
import { ChannelsDrawer } from './automations/ChannelsDrawer';
import { AutomationHubModal } from './automations/AutomationHubModal';
import { UnifiedMessageFeed } from './automations/UnifiedMessageFeed';

interface UnifiedChatViewProps {
  sessions: ChatSession[];
  activeSession: ChatSession | null;
  operatorName?: string | null;
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  hubOpen: boolean;
  onOpenHub: () => void;
  onCloseHub: () => void;
  onSelectSession: (session: ChatSession) => void;
  onCreateSession: () => void;
  onDeleteSession: (id: string) => void;
  onRenameSession?: (id: string, title: string) => void;
  pendingTickets: ApprovalTicket[];
  onResolveTicket: (ticketId: string, decision: 'approved' | 'rejected', modifiedArgs?: any, reason?: string) => void;
  memoryFiles: MemoryFile[];
  onSendPrompt: (sessionId: string, prompt: string, mode: string, images?: string[]) => void;
  liveThought: string;
  liveStreamingText: string;
  liveToolExecutions: any[];
  isStreaming: boolean;
  isGeneratingOptions?: boolean;
  chatError?: string | null;
  onClearChatError?: () => void;
}

export const UnifiedChatView: React.FC<UnifiedChatViewProps> = ({
  sessions,
  activeSession,
  operatorName,
  drawerOpen,
  onCloseDrawer,
  hubOpen,
  onOpenHub,
  onCloseHub,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  pendingTickets,
  onResolveTicket,
  onSendPrompt,
  liveThought,
  liveStreamingText,
  liveToolExecutions,
  isStreaming,
  isGeneratingOptions = false,
  chatError,
  onClearChatError,
}) => {
  const [selectedChannelId, setSelectedChannelId] = useState<string>('all');
  const [hubTab, setHubTab] = useState<'scheduled' | 'channels' | 'quiet' | 'history'>('scheduled');
  const [hubFocusChannel, setHubFocusChannel] = useState<string | undefined>(undefined);

  const [inputPrompt, setInputPrompt] = useState('');
  const [mode] = useState<'chat' | 'mission'>('chat');
  const [attachedImages, setAttachedImages] = useState<string[]>([]);
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [activeOtherMsgId, setActiveOtherMsgId] = useState<string | null>(null);
  const [otherInputText, setOtherInputText] = useState('');
  const [editingTicket, setEditingTicket] = useState<{ id: string; argsJson: string } | null>(null);
  const [rejectReason, setRejectReason] = useState<Record<string, string>>({});
  const [isAtBottom, setIsAtBottom] = useState(true);

  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const automations = useAutomations();
  const { unifiedMessages } = useUnifiedMessages(selectedChannelId, isStreaming, sessions.length);

  const classifiedChannels = useMemo<ClassifiedChannel[]>(
    () =>
      sessions.map(s =>
        classifySessionChannel(s, automations.overview.channels, automations.overview.automations)
      ),
    [sessions, automations.overview.channels, automations.overview.automations]
  );

  const channelBySessionId = useMemo(() => {
    const map = new Map<string, ClassifiedChannel>();
    for (const ch of classifiedChannels) map.set(ch.id, ch);
    return map;
  }, [classifiedChannels]);

  const selectedChannel =
    selectedChannelId === 'all' ? null : channelBySessionId.get(selectedChannelId) || null;

  const scrollToBottom = useCallback((smooth = false) => {
    bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
    setIsAtBottom(true);
  }, []);

  useEffect(() => {
    if (isAtBottom) scrollToBottom(false);
  }, [unifiedMessages.length, liveStreamingText, isAtBottom, scrollToBottom]);

  const handleSelectChannel = (id: string) => {
    setSelectedChannelId(id);
    if (id !== 'all') {
      const target = sessions.find(s => s.id === id);
      if (target) onSelectSession(target);
    }
  };

  const resolveTargetSessionId = (preferredSessionId?: string): string | null =>
    preferredSessionId || selectedChannel?.id || activeSession?.id || sessions[0]?.id || null;

  const handleSend = () => {
    const trimmed = inputPrompt.trim();
    if (!trimmed && attachedImages.length === 0) return;
    const targetId = resolveTargetSessionId();
    if (!targetId) return;
    if (selectedChannel && activeSession?.id !== selectedChannel.id) {
      onSelectSession(selectedChannel.session);
    }
    onSendPrompt(targetId, trimmed, mode, attachedImages.length > 0 ? attachedImages : undefined);
    setInputPrompt('');
    setAttachedImages([]);
  };

  const handleSendOption = (text: string, msgSessionId?: string) => {
    const targetId = resolveTargetSessionId(msgSessionId);
    if (!targetId) return;
    const targetSession = sessions.find(s => s.id === targetId);
    if (targetSession && activeSession?.id !== targetId) {
      onSelectSession(targetSession);
    }
    onSendPrompt(targetId, text, mode);
  };

  const handleQuickTogglePause = async (ch: ClassifiedChannel) => {
    if (ch.category === 'scheduled' && ch.automationRecord) {
      await automations.updateAutomation(ch.automationRecord.id, {
        enabled: !ch.automationRecord.enabled,
      });
    } else if (ch.channelId) {
      await automations.updateChannelRule({
        channel_id: ch.channelId,
        protocol: ch.protocol,
        channel_name: ch.cleanTitle,
        is_group: ch.isGroup,
        policy: ch.policyRecord?.policy || (ch.isGroup ? 'mentions' : 'all'),
        mention_keywords: ch.policyRecord?.mention_keywords || null,
        is_paused: !ch.policyRecord?.is_paused,
      });
    }
  };

  const handleQuickCyclePolicy = async (ch: ClassifiedChannel, next: ChannelTriggerPolicy) => {
    if (!ch.channelId) return;
    await automations.updateChannelRule({
      channel_id: ch.channelId,
      protocol: ch.protocol,
      channel_name: ch.cleanTitle,
      is_group: ch.isGroup,
      policy: next,
      mention_keywords: ch.policyRecord?.mention_keywords || null,
    });
  };

  const visibleTickets =
    selectedChannelId === 'all'
      ? pendingTickets
      : pendingTickets.filter(t => t.session_id === selectedChannelId);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-syndae-950 relative overflow-hidden">
      {selectedChannel && (
        <div className="flex justify-center pt-2 px-4 shrink-0">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-syndae-900/90 border border-syndae-800 text-xs text-slate-300 shadow-sm max-w-full">
            {selectedChannel.category !== 'direct' && <Zap className="w-3 h-3 text-amber-400 shrink-0" />}
            <span className="font-medium text-white truncate">{selectedChannel.cleanTitle}</span>
            <span className="text-[10px] text-slate-500 hidden sm:inline truncate max-w-[260px]">
              {selectedChannel.activityDescription}
            </span>
            <button
              type="button"
              onClick={() => setSelectedChannelId('all')}
              className="p-0.5 rounded-full hover:bg-syndae-800 text-slate-400 hover:text-white cursor-pointer"
              title="Show all activity"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      <UnifiedMessageFeed
        messages={unifiedMessages}
        operatorName={operatorName}
        selectedChannelId={selectedChannelId}
        channelBySessionId={channelBySessionId}
        isStreaming={isStreaming}
        isGeneratingOptions={isGeneratingOptions}
        liveStreamingText={liveStreamingText}
        liveThought={liveThought}
        liveToolExecutions={liveToolExecutions}
        visibleTickets={visibleTickets}
        expandedThoughts={expandedThoughts}
        activeOtherMsgId={activeOtherMsgId}
        otherInputText={otherInputText}
        editingTicket={editingTicket}
        rejectReason={rejectReason}
        containerRef={containerRef}
        bottomRef={bottomRef}
        isAtBottom={isAtBottom}
        onScroll={() => {
          const el = containerRef.current;
          if (!el) return;
          setIsAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
        }}
        onScrollToBottom={() => scrollToBottom(true)}
        onSelectChannel={handleSelectChannel}
        onToggleThought={id =>
          setExpandedThoughts(prevMap => ({ ...prevMap, [id]: !prevMap[id] }))
        }
        onSendOption={handleSendOption}
        onToggleOther={msgId => {
          setActiveOtherMsgId(activeOtherMsgId === msgId ? null : msgId);
          setOtherInputText('');
        }}
        onChangeOtherText={setOtherInputText}
        onSubmitOther={(text, sessionId) => {
          handleSendOption(text, sessionId);
          setActiveOtherMsgId(null);
          setOtherInputText('');
        }}
        onSetEditingTicket={setEditingTicket}
        onSetRejectReason={setRejectReason}
        onResolveTicket={onResolveTicket}
      />

      <ChatInputBar
        inputPrompt={inputPrompt}
        isStreaming={isStreaming}
        mode={mode}
        chatError={chatError}
        textareaRef={textareaRef}
        onChangePrompt={setInputPrompt}
        onSend={handleSend}
        onClearChatError={onClearChatError}
        attachedImages={attachedImages}
        onAddImages={imgs => setAttachedImages(prev => [...prev, ...imgs])}
        onRemoveImage={idx => setAttachedImages(prev => prev.filter((_, i) => i !== idx))}
        channelFilterLabel={selectedChannel ? selectedChannel.cleanTitle : null}
        onClearChannelFilter={selectedChannel ? () => setSelectedChannelId('all') : undefined}
      />

      <ChannelsDrawer
        open={drawerOpen}
        onClose={onCloseDrawer}
        channels={classifiedChannels}
        selectedChannelId={selectedChannelId}
        onSelectChannel={handleSelectChannel}
        onCreateSession={onCreateSession}
        onDeleteSession={onDeleteSession}
        onOpenAutomationHub={(t = 'scheduled', focusCh) => {
          setHubTab(t);
          setHubFocusChannel(focusCh);
          onOpenHub();
        }}
        onQuickTogglePause={handleQuickTogglePause}
        onQuickCyclePolicy={handleQuickCyclePolicy}
        onQuickRunScheduled={id => { automations.runAutomationNow(id); }}
        quietHoursActive={automations.overview.quiet_hours_active}
        deferredCount={automations.overview.deferred_count}
      />

      <AutomationHubModal
        open={hubOpen}
        initialTab={hubTab}
        focusChannelId={hubFocusChannel}
        onClose={onCloseHub}
        overview={automations.overview}
        busy={automations.busy}
        onRefresh={automations.refresh}
        onCreateAutomation={automations.createAutomation}
        onUpdateAutomation={automations.updateAutomation}
        onDeleteAutomation={automations.deleteAutomation}
        onRunAutomationNow={automations.runAutomationNow}
        onUpdateQuietHours={automations.updateQuietHours}
        onFlushQuietDigest={automations.flushQuietDigest}
        onUpdateChannelRule={automations.updateChannelRule}
      />
    </div>
  );
};
