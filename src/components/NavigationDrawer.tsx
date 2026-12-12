import React, { useEffect } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Calendar,
  FileText,
  Film,
  LayoutGrid,
  Radar,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import type { ActiveTab } from './TopBar';

interface NavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: ActiveTab;
  onSelectDestination: (tab: ActiveTab, subView?: string) => void;
  connectedIgHandle?: string | null;
  activeNicheLabel?: string | null;
  dueReminderCount?: number;
  systemStatus?: 'healthy' | 'degraded' | 'offline' | 'checking' | 'auth-required';
}

interface DrawerNavItem {
  id: string;
  label: string;
  tab: ActiveTab;
  subView?: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  badgeTone?: 'petrol' | 'amber' | 'neutral';
}

export const NavigationDrawer: React.FC<NavigationDrawerProps> = ({
  isOpen,
  onClose,
  activeTab,
  onSelectDestination,
  connectedIgHandle,
  activeNicheLabel,
  dueReminderCount = 0,
  systemStatus = 'healthy',
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const createItems: DrawerNavItem[] = [
    {
      id: 'ai-agent-board',
      label: 'AI Agent Board',
      tab: 'aiboard',
      icon: LayoutGrid,
    },
    {
      id: 'script-studio',
      label: 'Script Studio',
      tab: 'studio',
      icon: FileText,
    },
    {
      id: 'schedule-focus',
      label: 'Schedule & Focus',
      tab: 'schedule',
      icon: Calendar,
      badge: dueReminderCount > 0 ? String(dueReminderCount) : undefined,
      badgeTone: 'amber',
    },
  ];

  const discoverAnalyzeItems: DrawerNavItem[] = [
    {
      id: 'videoradar',
      label: 'VideoRadar',
      tab: 'videoradar',
      icon: Radar,
      badge: 'LIVE',
      badgeTone: 'petrol',
    },
    {
      id: 'analyzer',
      label: 'Video Analyzer',
      tab: 'analyzer',
      icon: Film,
    },
    {
      id: 'performance',
      label: 'My Channel',
      tab: 'performance',
      icon: TrendingUp,
    },
  ];

  const systemItems: DrawerNavItem[] = [
    {
      id: 'profile',
      label: 'Profile & Brand DNA',
      tab: 'profile',
      icon: UserCheck,
    },
    {
      id: 'system-status',
      label: 'System Status',
      tab: 'system-status',
      icon: Activity,
      badge:
        systemStatus === 'healthy'
          ? 'OK'
          : systemStatus === 'degraded'
            ? 'WARN'
            : systemStatus === 'offline'
              ? 'ERR'
              : systemStatus === 'auth-required'
                ? 'AUTH'
                : '...',
      badgeTone: systemStatus === 'healthy' ? 'petrol' : 'amber',
    },
  ];

  const isItemActive = (item: DrawerNavItem): boolean => {
    if (item.tab === 'schedule' && (activeTab === 'schedule' || activeTab === 'home' || activeTab === 'notes')) {
      return true;
    }
    if (item.tab === 'videoradar' && (activeTab === 'videoradar' || activeTab === 'tracked' || activeTab === 'vault' || activeTab === 'library')) {
      return true;
    }
    return activeTab === item.tab;
  };

  const renderNavItem = (item: DrawerNavItem) => {
    const Icon = item.icon;
    const active = isItemActive(item);
    return (
      <button
        key={item.id}
        type="button"
        data-testid={`drawer-nav-${item.id}`}
        onClick={() => {
          onSelectDestination(item.tab, item.subView);
          onClose();
        }}
        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-[8px] text-[13px] text-left transition-all duration-150 active:scale-[0.97] cursor-pointer ${
          active
            ? 'bg-[#123138] text-[#F3F5F7] border border-[#1D4D57] shadow-sm'
            : 'text-[#C2CBD4] hover:text-[#F3F5F7] hover:bg-[#192029]/90 border border-transparent'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon
            className={`w-4 h-4 shrink-0 ${
              active ? 'text-[#E89D3C]' : 'text-[#8D99A6]'
            }`}
          />
          <span className="font-body font-medium truncate">{item.label}</span>
        </span>
        {item.badge && (
          <span
            className={`font-mono text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded-[4px] shrink-0 ${
              item.badgeTone === 'petrol'
                ? 'bg-[#123138] text-[#38B27A] border border-[#1D4D57]'
                : 'bg-[#261D12] text-[#E89D3C] border border-[#E89D3C]/35'
            }`}
          >
            {item.badge}
          </span>
        )}
      </button>
    );
  };

  const cleanHandle = connectedIgHandle ? connectedIgHandle.replace(/^@/, '') : '';

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="stitch-navigation-drawer"
      onForceClose={onClose}
      lockScroll
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex bg-[#0B0E11]/75 backdrop-blur-md`}
        onClick={onClose}
      >
        <motion.nav
          aria-label="Workspace Navigation Drawer"
          data-testid="navigation-drawer"
          initial={{ x: -300, opacity: 0.7 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: -300, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 380, damping: 34, mass: 0.85 }}
          onClick={(e) => e.stopPropagation()}
          className="w-[296px] max-w-[85vw] h-full bg-[#13181E]/90 backdrop-blur-md border-r border-[#222B35] flex flex-col justify-between shadow-2xl"
        >
          {/* Drawer Header */}
          <div className="h-14 px-4 border-b border-[#222B35] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <span className="font-body text-[15px] font-bold tracking-tight text-[#F3F5F7]">
                YouTu<span className="text-[#E89D3C]">Max</span>
              </span>
              <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded-[4px] bg-[#123138] text-[#8D99A6] border border-[#1D4D57]">
                STUDIO OS
              </span>
            </div>
            <button
              type="button"
              data-testid="drawer-close-btn"
              onClick={onClose}
              aria-label="Close navigation drawer"
              className="p-1.5 rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-[#192029] transition-colors active:scale-[0.97] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Streamlined 3-Group Hierarchy */}
          <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
            <div>
              <div className="px-3 mb-2 font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B6773]">
                CREATE
              </div>
              <div className="space-y-1">{createItems.map(renderNavItem)}</div>
            </div>

            <div>
              <div className="px-3 mb-2 font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B6773]">
                DISCOVER &amp; ANALYZE
              </div>
              <div className="space-y-1">{discoverAnalyzeItems.map(renderNavItem)}</div>
            </div>

            <div>
              <div className="px-3 mb-2 font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B6773]">
                SYSTEM
              </div>
              <div className="space-y-1">{systemItems.map(renderNavItem)}</div>
            </div>
          </div>

          {/* Drawer Footer */}
          <div className="px-4 py-3 border-t border-[#222B35] bg-[#0B0E11]/70 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#F3F5F7] truncate font-mono">
                  {cleanHandle ? `@${cleanHandle}` : 'Creator Workspace'}
                </div>
                <div className="text-[11px] text-[#8D99A6] truncate">
                  {activeNicheLabel || 'Brand DNA ready'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectDestination('profile');
                  onClose();
                }}
                className="px-2.5 py-1 text-[11px] font-medium text-[#8D99A6] hover:text-[#F3F5F7] bg-[#13181E] border border-[#222B35] hover:border-[#E89D3C]/60 rounded-[6px] active:scale-[0.97] cursor-pointer shrink-0"
              >
                Brand DNA
              </button>
            </div>
          </div>
        </motion.nav>
      </motion.div>
    </OverlayPortal>
  );
};
