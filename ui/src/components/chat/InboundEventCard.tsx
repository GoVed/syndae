import React, { useState } from 'react';
import { CornerDownRight, Layers, Maximize2 } from 'lucide-react';
import { ParsedAggregatedToolEvent, ParsedToolEvent } from './types';
import { resolveImageUrl } from './helpers';

interface InboundEventCardProps {
  aggregatedEvent: ParsedAggregatedToolEvent | null;
  parsedToolEvent: ParsedToolEvent | null;
  attachedImages: string[];
  onContentClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  onOpenLightbox: (url: string) => void;
}

const AttachedImageGrid: React.FC<{
  images: string[];
  onOpenLightbox: (url: string) => void;
}> = ({ images, onOpenLightbox }) => {
  if (images.length === 0) return null;
  const gridClass =
    images.length === 1
      ? 'grid-cols-1 max-w-md'
      : images.length === 2
      ? 'grid-cols-2 max-w-lg'
      : 'grid-cols-2 sm:grid-cols-3';

  return (
    <div className={`pt-1 grid gap-2.5 ${gridClass}`}>
      {images.map((img, idx) => {
        const resolvedUrl = resolveImageUrl(img);
        return (
          <div
            key={idx}
            onClick={e => {
              e.stopPropagation();
              onOpenLightbox(resolvedUrl);
            }}
            className="relative group cursor-pointer overflow-hidden rounded-xl border border-white/10 hover:border-emerald-500/50 bg-black/40 transition-all shadow-md hover:scale-[1.01]"
          >
            <img
              src={resolvedUrl}
              alt={`Attached image ${idx + 1}`}
              className="w-full max-h-72 object-cover rounded-xl"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-white text-xs font-medium">
              <Maximize2 className="w-4 h-4" />
              <span>View</span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const InboundEventCard: React.FC<InboundEventCardProps> = ({
  aggregatedEvent,
  parsedToolEvent,
  attachedImages,
  onContentClick,
  onOpenLightbox,
}) => {
  const [expandedLongEvent, setExpandedLongEvent] = useState(false);

  if (aggregatedEvent) {
    return (
      <div
        onClick={onContentClick}
        className="w-full max-w-full sm:max-w-3xl rounded-2xl p-4 text-xs leading-relaxed bg-gradient-to-r from-emerald-950/40 via-syndae-900 to-syndae-900 border border-emerald-500/35 shadow-md space-y-3 min-w-0 overflow-hidden select-text"
      >
        <div className="flex items-center justify-between text-[11px] font-mono text-emerald-300 border-b border-emerald-900/40 pb-2 gap-2 flex-wrap">
          <div className="flex items-center space-x-2 shrink-0">
            <span className="font-semibold flex items-center space-x-1.5">
              <Layers className="w-3.5 h-3.5 text-emerald-400" />
              <span>Incoming {aggregatedEvent.protocol} Burst</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-900/50 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono">
              {aggregatedEvent.events.length} updates
            </span>
          </div>
          <span className="text-slate-400 text-[10px] truncate max-w-[260px] text-right font-sans">
            {aggregatedEvent.channel}
          </span>
        </div>

        {aggregatedEvent.notice && (
          <div className="px-3 py-1.5 rounded-xl bg-amber-950/30 border border-amber-500/30 text-amber-200 text-[11px] flex items-center gap-2">
            <span className="shrink-0 text-amber-400">⚠️</span>
            <span>{aggregatedEvent.notice}</span>
          </div>
        )}

        <div className="space-y-2">
          {aggregatedEvent.events.map((sub, i) => (
            <div
              key={i}
              className="rounded-xl bg-syndae-950/60 border border-emerald-900/35 p-3 space-y-1.5 transition-colors hover:border-emerald-700/50"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-semibold text-emerald-200 truncate">{sub.senderName}</span>
                  {sub.timestamp && (
                    <span className="text-[10px] font-mono text-slate-500 shrink-0">{sub.timestamp}</span>
                  )}
                </div>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-syndae-900 text-emerald-400/90 border border-emerald-900/50 shrink-0">
                  #{sub.eventIndex} of {sub.totalEvents}
                </span>
              </div>

              {sub.replyTo && (
                <div className="flex items-start gap-1.5 px-2.5 py-1 rounded bg-emerald-950/30 border-l-2 border-emerald-400 text-[11px] text-slate-300 font-sans break-words">
                  <CornerDownRight className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <span className="text-emerald-400 font-mono text-[10px] mr-1.5 font-semibold">Replying to:</span>
                    <span className="italic">{sub.replyTo}</span>
                  </div>
                </div>
              )}

              {sub.mentions && (
                <div className="text-[11px] text-amber-300/90 font-mono">{sub.mentions}</div>
              )}

              <div className="text-slate-100 text-[13.5px] font-sans font-medium px-0.5 leading-relaxed break-words whitespace-pre-wrap">
                "{sub.messageText}"
              </div>

              {sub.attachment && (
                <div className="text-[11px] text-blue-300 font-mono pt-0.5">
                  Attachment: {sub.attachment}
                </div>
              )}
            </div>
          ))}
        </div>

        <AttachedImageGrid images={attachedImages} onOpenLightbox={onOpenLightbox} />

        {aggregatedEvent.rawContent && (
          <details className="text-[11px] text-slate-400 font-mono pt-1">
            <summary className="cursor-pointer hover:text-slate-200 select-none">
              Technical event details
            </summary>
            <div className="mt-1.5 p-2 rounded bg-syndae-950/80 border border-slate-800 text-[10px] text-slate-400 whitespace-pre-wrap max-h-40 overflow-y-auto overflow-x-auto break-all">
              {aggregatedEvent.rawContent}
            </div>
          </details>
        )}
      </div>
    );
  }

  if (!parsedToolEvent) return null;

  const text = parsedToolEvent.messageText;
  const isLong = text.length > 260 || text.split('\n').length > 4;
  const displayText =
    isLong && !expandedLongEvent
      ? `${text.split('\n').slice(0, 4).join('\n').slice(0, 260).trim()}…`
      : text;

  return (
    <div
      onClick={onContentClick}
      className="w-full max-w-full sm:max-w-3xl rounded-2xl p-4 text-xs leading-relaxed bg-gradient-to-r from-emerald-950/40 via-syndae-900 to-syndae-900 border border-emerald-500/35 shadow-md space-y-2.5 min-w-0 overflow-hidden select-text"
    >
      <div className="flex items-center justify-between text-[11px] font-mono text-emerald-300 border-b border-emerald-900/40 pb-1.5 gap-2">
        <span className="font-semibold flex items-center space-x-1 shrink-0">
          <span>Incoming {parsedToolEvent.protocol} Message</span>
        </span>
        <span className="text-slate-400 text-[10px] truncate max-w-[200px] text-right">
          {parsedToolEvent.channel}
        </span>
      </div>

      {parsedToolEvent.replyTo && (
        <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded bg-emerald-950/40 border-l-2 border-emerald-400 text-[11px] text-slate-200 font-sans break-words">
          <CornerDownRight className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span className="text-emerald-400 font-mono text-[10px] mr-1.5 font-semibold">Replying to:</span>
            <span className="text-slate-200 italic">{parsedToolEvent.replyTo}</span>
          </div>
        </div>
      )}

      <AttachedImageGrid images={attachedImages} onOpenLightbox={onOpenLightbox} />

      <div className="space-y-1.5">
        <div className="text-slate-100 text-[13px] font-sans px-0.5 leading-relaxed break-words whitespace-pre-wrap">
          {!isLong && !text.includes('\n') ? `"${displayText}"` : displayText}
        </div>
        {isLong && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              setExpandedLongEvent(v => !v);
            }}
            className="text-[11px] text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
          >
            {expandedLongEvent ? 'Show less' : 'Show full message'}
          </button>
        )}
      </div>

      {parsedToolEvent.rawContent && (
        <details className="text-[11px] text-slate-400 font-mono pt-1">
          <summary className="cursor-pointer hover:text-slate-200 select-none">
            Technical event details
          </summary>
          <div className="mt-1.5 p-2 rounded bg-syndae-950/80 border border-slate-800 text-[10px] text-slate-400 whitespace-pre-wrap max-h-40 overflow-y-auto overflow-x-auto break-all">
            {parsedToolEvent.rawContent}
          </div>
        </details>
      )}
    </div>
  );
};
