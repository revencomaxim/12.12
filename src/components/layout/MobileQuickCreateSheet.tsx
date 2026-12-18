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
  const actions: Array<{
    id: string;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
  }> = [
    {
      id: 'quick-note',
      label: '+ Quick Note',
      subtitle: 'Capture a spark, hook, or reminder',
      icon: StickyNote,
      onClick: onOpenQuickNote,
    },
    ...(onOpenImageNoteCapture
      ? [
          {
            id: 'image-note',
            label: '+ Photo / Image Note',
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
            label: '+ Quick IG Stories',
            subtitle: 'Draft a rapid story sequence',
            icon: Sparkles,
            onClick: onOpenQuickIgStories,
          },
        ]
      : []),
    ...(onOpenGuidedScript
      ? [
          {
            id: 'guided-script',
            label: '+ Guided Script',
            subtitle: 'Build a beat-by-beat short-form script',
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
            subtitle: 'Cut silence, captions, -14 LUFS & GPU MP4',
            icon: Scissors,
            onClick: onOpenVideoEditor,
          },
        ]
      : []),
    ...(onCreateNewBoard
      ? [
          {
            id: 'new-board',
            label: '+ New Strategy Board',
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
      title="Quick Create"
      subtitle="Start capturing or building in one tap"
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
              className="w-full flex items-center gap-3 min-h-[54px] px-3.5 py-2.5 rounded-xl bg-[#161B22] border border-white/[0.08] hover:border-[#E89D3C]/45 text-left transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-[#0B0E11] border border-white/[0.08] flex items-center justify-center text-[#E89D3C] shrink-0">
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold text-[#F8FAFC] truncate">
                  {action.label}
                </div>
                <div className="text-[11.5px] text-[#94A3B8] truncate mt-0.5">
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
