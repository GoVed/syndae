import React from 'react';

interface ChatEmptyStateProps {
  onSelectSuggestion: (prompt: string) => void;
}

export const ChatEmptyState: React.FC<ChatEmptyStateProps> = ({ onSelectSuggestion }) => (
  <div className="flex flex-col items-center justify-center h-full text-center max-w-xl mx-auto space-y-4 p-4 my-auto animate-fade-in">
    <div className="w-16 h-16 rounded-2xl border border-emerald-500/30 flex items-center justify-center shadow-lg overflow-hidden">
      <img src="/icon-192.png" alt="Syndae AI" className="w-full h-full object-cover" />
    </div>
    <div className="space-y-1.5">
      <h3 className="text-lg font-bold text-slate-100">How can I help you today?</h3>
      <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-md mx-auto">
        Your private on-device AI companion. Ready for chats, complex reasoning, memory organization, and autonomous task assistance.
      </p>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full pt-2 text-left">
      <button
        type="button"
        onClick={() => onSelectSuggestion('What can you help me with and how does your memory work?')}
        className="p-3 rounded-xl bg-syndae-900/60 hover:bg-syndae-850 border border-syndae-800/80 hover:border-zinc-700 transition-all duration-200 text-xs group cursor-pointer shadow-sm hover:-translate-y-0.5"
      >
        <div className="font-semibold text-slate-200 group-hover:text-white flex items-center space-x-1.5">
          <span>✨ Explore Capabilities</span>
        </div>
        <div className="text-[11px] text-slate-400 mt-1">Discover tools, skills, and memory features</div>
      </button>

      <button
        type="button"
        onClick={() => onSelectSuggestion('Help me organize a plan for my current project.')}
        className="p-3 rounded-xl bg-syndae-900/60 hover:bg-syndae-850 border border-syndae-800/80 hover:border-zinc-700 transition-all duration-200 text-xs group cursor-pointer shadow-sm hover:-translate-y-0.5"
      >
        <div className="font-semibold text-slate-200 group-hover:text-white flex items-center space-x-1.5">
          <span>⚡ Plan a Mission or Task</span>
        </div>
        <div className="text-[11px] text-slate-400 mt-1">Break down objectives into concrete steps</div>
      </button>
    </div>
  </div>
);
