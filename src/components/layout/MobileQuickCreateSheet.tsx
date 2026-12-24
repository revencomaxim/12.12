import React from 'react';
import {
  Camera,
  FileText,
  LayoutGrid,
  Scissors,
  Sparkles,
  StickyNote,
} from 'lucide-react';
import { MobileSheet } from './MobileSheet';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';

export interface MobileQuickCreateSheetProps {
  open: boolean;
  onClose: () => void;
  onOpenQuickNote: () => void;
  onOpenImageNoteCapture?: () => void;
  onOpenQuickIgStories?: () => void;
  onOpenGuidedScript?: () => void;
  onOpenVideoEditor?: () => void;
  onCreateNewBoard?: () => void;
}

export const MobileQuickCreateSheet: React.FC<MobileQuickCreateSheetProps> = ({
  open,
  onClose,
  onOpenQuickNote,
  onOpenImageNoteCapture,
  onOpenQuickIgStories,
  onOpenGuidedScript,
  onOpenVideoEditor,
  onCreateNewBoard,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const actions: Array<{
    id: string;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
  }> = [
    {
      id: 'quick-note',
      label: 'Quick Note',
      subtitle: 'Save an idea, hook, or reminder',
      icon: StickyNote,
      onClick: onOpenQuickNote,
    },
    ...(onOpenImageNoteCapture
      ? [
          {
            id: 'image-note',
            label: 'Photo / Image Note',
            subtitle: 'Snap or upload visual inspiration',
            icon: Camera,
            onClick: onOpenImageNoteCapture,
          },
        ]
      : []),
    ...(onOpenQuickIgStories
      ? [
          {
            id: 'ig-stories',
            label: 'Quick IG Stories',
            subtitle: 'Draft a daily story sequence',
            icon: Sparkles,
            onClick: onOpenQuickIgStories,
          },
        ]
      : []),
    ...(onOpenGuidedScript
      ? [
          {
            id: 'guided-script',
            label: 'New Guided Script',
            subtitle: 'Write a beat-by-beat video script',
            icon: FileText,
            onClick: onOpenGuidedScript,
          },
        ]
      : []),
    ...(onOpenVideoEditor
      ? [
          {
            id: 'video-editor',
            label: 'Edit Video / Rough Cut',
            subtitle: 'Cut silence, add captions & export MP4',
            icon: Scissors,
            onClick: onOpenVideoEditor,
          },
        ]
      : []),
    ...(onCreateNewBoard
      ? [
          {
            id: 'new-board',
            label: 'New Strategy Board',
            subtitle: 'Start a fresh visual campaign canvas',
            icon: LayoutGrid,
            onClick: onCreateNewBoard,
          },
        ]
      : []),
  ];

  return (
    <MobileSheet
      open={open}
      onClose={onClose}
      overlayId="mobile-quick-create-sheet"
      testId="mobile-quick-create-sheet"
      title={t('workspace:mobileQuickCreate.quickCreate')}
      subtitle={t('workspace:auto.startCapturingOrBuildingIn')}
      heightMode="auto"
    >
      <div className="space-y-2">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              data-testid={`mobile-quick-create-${action.id}`}
              onClick={() => {
                onClose();
                action.onClick();
              }}
              className="w-full flex items-center gap-3 min-h-[54px] px-3.5 py-2.5 rounded-xl bg-[#111215] border border-white/[0.09] hover:border-white/[0.18] hover:bg-[#191a1f] text-left transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-[#191a1f] border border-white/[0.09] flex items-center justify-center text-[#d0d6e0] shrink-0">
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold text-[#f7f8f8] truncate">
                  {action.label}
                </div>
                <div className="text-[11.5px] text-[#8a8f98] truncate mt-0.5">
                  {action.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </MobileSheet>
  );
};
