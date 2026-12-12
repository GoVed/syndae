import React from 'react';
import { ArrowDown, Zap } from 'lucide-react';
import { ApprovalTicket, ChatMessage } from '../../types';
import { MessageItem } from '../chat/MessageItem';
import { StreamingResponse } from '../chat/StreamingResponse';
import { ApprovalTicketCard } from '../chat/ApprovalTicketCard';
import { ClassifiedChannel } from './channelClassifier';

interface UnifiedMessageFeedProps {
  messages: ChatMessage[];
  operatorName?: string | null;
  selectedChannelId: string;
  channelBySessionId: Map<string, ClassifiedChannel>;
  isStreaming: boolean;
  isGeneratingOptions: boolean;
  liveStreamingText: string;
  liveThought: string;
  liveToolExecutions: any[];
  visibleTickets: ApprovalTicket[];
  expandedThoughts: Record<string, boolean>;
  activeOtherMsgId: string | null;
  otherInputText: string;
  editingTicket: { id: string; argsJson: string } | null;
  rejectReason: Record<string, string>;
  containerRef: React.RefObject<HTMLDivElement>;
  bottomRef: React.RefObject<HTMLDivElement>;
  isAtBottom: boolean;
  onScroll: () => void;
  onScrollToBottom: () => void;
  onSelectChannel: (id: string) => void;
  onToggleThought: (id: string) => void;
  onSendOption: (opt: string, sessionId: string) => void;
  onToggleOther: (msgId: string) => void;
  onChangeOtherText: (val: string) => void;
  onSubmitOther: (text: string, sessionId: string) => void;
  onSetEditingTicket: React.Dispatch<React.SetStateAction<{ id: string; argsJson: string } | null>>;
  onSetRejectReason: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onResolveTicket: (ticketId: string, decision: 'approved' | 'rejected', modifiedArgs?: any, reason?: string) => void;
}

export const UnifiedMessageFeed: React.FC<UnifiedMessageFeedProps> = ({
  messages,
  operatorName,
  selectedChannelId,
  channelBySessionId,
  isStreaming,
  isGeneratingOptions,
  liveStreamingText,
  liveThought,
  liveToolExecutions,
  visibleTickets,
  expandedThoughts,
  activeOtherMsgId,
  otherInputText,
  editingTicket,
  rejectReason,
  containerRef,
  bottomRef,
  isAtBottom,
  onScroll,
  onScrollToBottom,
  onSelectChannel,
  onToggleThought,
  onSendOption,
  onToggleOther,
  onChangeOtherText,
  onSubmitOther,
  onSetEditingTicket,
  onSetRejectReason,
  onResolveTicket,
}) => {
  const isEmpty = messages.length === 0 && !isStreaming && visibleTickets.length === 0;

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      <div
        ref={containerRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-6 py-4"
      >
        <div className="max-w-3xl mx-auto w-full min-h-full flex flex-col">
          {isEmpty ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16">
              <h1 className="text-2xl sm:text-3xl font-medium text-slate-100 tracking-tight">
                {operatorName ? `How can I help, ${operatorName}?` : 'How can I help?'}
              </h1>
            </div>
          ) : (
            <div className="space-y-4 pb-2">
              {messages.map((msg, idx) => {
                const prev = messages[idx - 1];
                const ch = channelBySessionId.get(msg.session_id);
                const showChannelPill =
                  selectedChannelId === 'all' &&
                  ch &&
                  ch.category !== 'direct' &&
                  (!prev || prev.session_id !== msg.session_id);

                return (
                  <React.Fragment key={msg.id}>
                    {showChannelPill && (
                      <div className="flex items-center gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => onSelectChannel(ch.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-950/35 text-amber-300 border border-amber-500/30 hover:bg-amber-900/40 cursor-pointer transition-colors"
                          title={ch.activityDescription}
                        >
                          <Zap className="w-2.5 h-2.5" />
                          <span>{ch.cleanTitle}</span>
                        </button>
                      </div>
                    )}
                    <MessageItem
                      message={msg}
                      nextMessage={messages[idx + 1]}
                      isStreaming={isStreaming}
                      isThoughtOpen={expandedThoughts[msg.id] ?? false}
                      activeOtherMsgId={activeOtherMsgId}
                      otherInputText={otherInputText}
                      onToggleThought={onToggleThought}
                      onSendOption={opt => onSendOption(opt, msg.session_id)}
                      onToggleOther={onToggleOther}
                      onChangeOtherText={onChangeOtherText}
                      onSubmitOther={text => onSubmitOther(text, msg.session_id)}
                    />
                  </React.Fragment>
                );
              })}

              {isStreaming && (
                <StreamingResponse
                  liveStreamingText={liveStreamingText}
                  liveThought={liveThought}
                  liveToolExecutions={liveToolExecutions}
                  isGeneratingOptions={isGeneratingOptions}
                />
              )}

              {visibleTickets.map(ticket => (
                <ApprovalTicketCard
                  key={ticket.ticket_id}
                  ticket={ticket}
                  editingTicket={editingTicket}
                  rejectReason={rejectReason}
                  onSetEditingTicket={onSetEditingTicket}
                  onSetRejectReason={onSetRejectReason}
                  onResolveTicket={onResolveTicket}
                />
              ))}

              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {!isAtBottom && !isEmpty && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20">
          <button
            type="button"
            onClick={onScrollToBottom}
            className="p-2 rounded-full bg-syndae-850/95 hover:bg-syndae-800 text-slate-200 shadow-lg border border-syndae-700 cursor-pointer"
            aria-label="Scroll to bottom"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
