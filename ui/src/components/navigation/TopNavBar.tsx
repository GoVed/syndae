import React, { useState } from 'react';
import {
  Activity,
  Bell,
  ChevronDown,
  Lock,
  Menu,
  Settings,
  Zap,
} from 'lucide-react';
import { AuthStatus, SystemTelemetry, ApprovalTicket } from '../../types';
import {
  isNotificationSupported,
  getNotificationPermission,
  requestNotificationPermission,
  playNotificationChime,
} from '../../utils/notifications';

export interface TopNavBarProps {
  activeTab: 'chat' | 'settings' | 'models' | 'memory' | 'tools';
  authStatus: AuthStatus | null;
  telemetry: SystemTelemetry | null;
  pendingTickets: ApprovalTicket[];
  showTelemetryStrip: boolean;
  onSelectTab: (tab: 'chat' | 'settings' | 'models' | 'memory' | 'tools') => void;
  onToggleTelemetryStrip: () => void;
  onLock: () => void;
  onOpenChannels?: () => void;
  onOpenAutomations?: () => void;
}

export const TopNavBar: React.FC<TopNavBarProps> = ({
  activeTab,
  telemetry,
  pendingTickets,
  showTelemetryStrip,
  onSelectTab,
  onToggleTelemetryStrip,
  onLock,
  onOpenChannels,
  onOpenAutomations,
}) => {
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(() => getNotificationPermission());

  const handleToggleNotifications = async () => {
    if (notifPerm === 'default') {
      const res = await requestNotificationPermission();
      setNotifPerm(res);
      playNotificationChime();
    } else {
      playNotificationChime();
    }
  };

  const modelLabel =
    telemetry?.active_model?.split(':')[0]?.replace('QuantTrio/', '') || 'Syndae';

  return (
    <nav className="flex-shrink-0 bg-syndae-900/70 backdrop-blur-xl border-b border-syndae-800/50 px-3 py-1.5 pt-[max(0.4rem,env(safe-area-inset-top))] flex items-center justify-between text-xs z-30">
      {/* Left: Sidebar/Channels toggle + Brand / Model selector */}
      <div className="flex items-center gap-1.5 min-w-0">
        {onOpenChannels && (
          <button
            type="button"
            onClick={() => {
              if (activeTab !== 'chat') onSelectTab('chat');
              onOpenChannels();
            }}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-syndae-800/70 transition-colors cursor-pointer"
            title="Channels & Chats"
            aria-label="Open channels"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onSelectTab('chat')}
          className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-syndae-800/60 transition-colors cursor-pointer min-w-0"
          title="Return to Chat"
        >
          <img
            src="/icon-192.png"
            alt="Syndae"
            className="w-5 h-5 rounded-md object-cover shrink-0"
          />
          <span className="font-semibold text-sm text-slate-100 tracking-tight">
            Syndae
          </span>
          {pendingTickets.length > 0 && (
            <span className="bg-rose-600 text-white rounded-full px-1.5 py-0.2 text-[10px] font-bold animate-pulse">
              {pendingTickets.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('models')}
          title="Switch AI model"
          className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-syndae-800/60 transition-colors text-xs cursor-pointer max-w-[200px]"
        >
          <span className="truncate">{modelLabel}</span>
          <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
        </button>
      </div>

      {/* Right: Minimal Icon Controls (No redundant text pills or second header) */}
      <div className="flex items-center gap-1 text-slate-400">
        {onOpenAutomations && (
          <button
            type="button"
            onClick={() => {
              if (activeTab !== 'chat') onSelectTab('chat');
              onOpenAutomations();
            }}
            title="Automations"
            aria-label="Open Automations"
            className="p-2 rounded-lg hover:text-amber-300 hover:bg-syndae-800/70 transition-colors cursor-pointer"
          >
            <Zap className="w-4 h-4" />
          </button>
        )}

        {isNotificationSupported() && (
          <button
            type="button"
            onClick={handleToggleNotifications}
            title={
              notifPerm === 'granted'
                ? 'Alerts active (click to test chime)'
                : 'Enable alerts'
            }
            className={`p-2 rounded-lg transition-colors cursor-pointer ${
              notifPerm === 'granted'
                ? 'text-amber-300 hover:bg-syndae-800/70'
                : 'hover:text-slate-200 hover:bg-syndae-800/70'
            }`}
          >
            <Bell className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleTelemetryStrip}
          title="Toggle Device Stats"
          className={`hidden md:flex p-2 rounded-lg transition-colors cursor-pointer ${
            showTelemetryStrip
              ? 'text-cyan-300 bg-syndae-800/70'
              : 'hover:text-slate-200 hover:bg-syndae-800/70'
          }`}
        >
          <Activity className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab(activeTab === 'settings' ? 'chat' : 'settings')}
          title="Settings"
          aria-label="Open Settings"
          className={`p-2 rounded-lg transition-colors cursor-pointer ${
            activeTab !== 'chat'
              ? 'text-emerald-300 bg-syndae-800/70'
              : 'hover:text-slate-200 hover:bg-syndae-800/70'
          }`}
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onLock}
          title="Lock"
          aria-label="Lock"
          className="p-2 rounded-lg hover:text-rose-300 hover:bg-syndae-800/70 transition-colors cursor-pointer"
        >
          <Lock className="w-4 h-4" />
        </button>
      </div>
    </nav>
  );
};
