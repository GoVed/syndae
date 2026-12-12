import React, { useRef, useState } from 'react';
import { ArrowUp, AlertTriangle, Plus, X } from 'lucide-react';

export interface ChatInputBarProps {
  inputPrompt: string;
  isStreaming: boolean;
  mode: 'chat' | 'mission';
  chatError?: string | null;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  onChangePrompt: (val: string) => void;
  onSend: (images?: string[]) => void;
  onClearChatError?: () => void;
  attachedImages?: string[];
  onAddImages?: (imgs: string[]) => void;
  onRemoveImage?: (index: number) => void;
  channelFilterLabel?: string | null;
  onClearChannelFilter?: () => void;
}

export const ChatInputBar: React.FC<ChatInputBarProps> = ({
  inputPrompt,
  isStreaming,
  mode,
  chatError,
  textareaRef,
  onChangePrompt,
  onSend,
  onClearChatError,
  attachedImages = [],
  onAddImages,
  onRemoveImage,
  channelFilterLabel,
  onClearChannelFilter,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const canSend = !isStreaming && (inputPrompt.trim().length > 0 || attachedImages.length > 0);

  const handleSend = () => {
    if (!canSend) return;
    onSend(attachedImages.length > 0 ? attachedImages : undefined);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const processImageFiles = (files: File[]) => {
    const validFiles = files.filter(f => f.type.startsWith('image/'));
    if (validFiles.length === 0) return;
    validFiles.forEach(file => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          onAddImages?.([reader.result]);
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      processImageFiles(Array.from(e.target.files));
      e.target.value = '';
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      processImageFiles(imageFiles);
    }
  };

  return (
    <div
      onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
      onDragLeave={e => { e.preventDefault(); setIsDragging(false); }}
      onDrop={e => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files) processImageFiles(Array.from(e.dataTransfer.files));
      }}
      className="px-3 sm:px-6 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-2 bg-syndae-900/0 flex-shrink-0"
    >
      <div className="max-w-3xl mx-auto w-full space-y-2">
        {chatError && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-rose-950/50 border border-rose-800/60 text-rose-200 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-rose-300 flex items-center justify-between">
                <span>Notice</span>
                {onClearChatError && (
                  <button
                    type="button"
                    onClick={onClearChatError}
                    className="text-slate-400 hover:text-white text-[11px]"
                  >
                    Dismiss
                  </button>
                )}
              </div>
              <div className="text-slate-300 text-xs leading-relaxed whitespace-pre-wrap">{chatError}</div>
            </div>
          </div>
        )}

        <input
          type="file"
          ref={fileInputRef}
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFileChange}
        />

        {attachedImages.length > 0 && (
          <div className="flex items-center gap-2 px-2 overflow-x-auto">
            {attachedImages.map((imgSrc, idx) => (
              <div
                key={idx}
                className="relative w-12 h-12 rounded-xl overflow-hidden border border-syndae-700 shrink-0 bg-syndae-900"
              >
                <img src={imgSrc} alt={`Attachment ${idx + 1}`} className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => onRemoveImage?.(idx)}
                  className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-black/80 text-white hover:bg-rose-600"
                  title="Remove image"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* ChatGPT / Gemini style minimal floating pill composer */}
        <div
          className={`flex items-end gap-1.5 bg-syndae-900/90 border rounded-3xl px-2.5 py-1.5 shadow-lg shadow-black/30 transition-all ${
            isDragging
              ? 'border-emerald-500 ring-2 ring-emerald-500/25'
              : 'border-syndae-750/80 hover:border-syndae-700 focus-within:border-syndae-600'
          }`}
        >
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isStreaming}
            className="mb-0.5 p-2 rounded-full text-slate-400 hover:text-white hover:bg-syndae-800 transition-colors shrink-0 disabled:opacity-40 cursor-pointer"
            title="Attach image"
            aria-label="Attach image"
          >
            <Plus className="w-4.5 h-4.5" />
          </button>

          <div className="flex-1 min-w-0 flex flex-col">
            {channelFilterLabel && (
              <div className="flex items-center gap-1 pt-1 px-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-syndae-850 text-emerald-300 text-[10px] font-medium border border-syndae-750">
                  <span>{channelFilterLabel}</span>
                  {onClearChannelFilter && (
                    <button
                      type="button"
                      onClick={onClearChannelFilter}
                      className="text-slate-400 hover:text-white ml-0.5"
                      title="Back to all channels"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </span>
              </div>
            )}

            <textarea
              ref={textareaRef}
              rows={1}
              value={inputPrompt}
              onChange={e => onChangePrompt(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              disabled={isStreaming}
              placeholder={
                attachedImages.length > 0
                  ? 'Add a message...'
                  : mode === 'mission'
                  ? 'Define autonomous mission goal...'
                  : 'Ask Syndae'
              }
              className="w-full bg-transparent py-2 px-1 text-sm text-slate-100 placeholder:text-slate-500 leading-relaxed resize-none focus:outline-none min-h-[38px] max-h-36"
            />
          </div>

          <button
            type="button"
            onClick={handleSend}
            disabled={!canSend}
            className={`mb-0.5 p-2 rounded-full transition-all flex items-center justify-center shrink-0 ${
              !canSend
                ? 'bg-syndae-800 text-slate-600 cursor-not-allowed'
                : 'bg-white text-black hover:bg-slate-200 cursor-pointer'
            }`}
            title="Send message"
            aria-label="Send message"
          >
            <ArrowUp className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      </div>
    </div>
  );
};
