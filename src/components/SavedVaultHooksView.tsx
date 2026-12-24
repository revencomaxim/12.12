import React, { useState } from 'react';
import {
  Bookmark,
  BookOpen,
  FileText,
  Inbox,
  Kanban,
  Zap,
} from 'lucide-react';
import type { AuthUser as User } from '../types/auth';
import { ReelsResearchFeedView } from './ReelsResearchFeedView';
import { VaultHookBankView, type QuickPickSubjectChip } from './VaultHookBankView';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import { ReferenceVaultView } from './ReferenceVaultView';
import {
  InstagramDmInboxView,
  type DmTailoredConceptItem,
} from './InstagramDmInboxView';
import { PipelineBoardSection } from './PipelineBoardSection';
import { GoogleDocsView } from './GoogleDocsView';
import type {
  DissectReelPayload,
  GlobalReelItem,
  ReelWorkspaceTransferPayload,
} from '../types/reelsFeed';
import type {
  GoogleDocExportResult,
  ProductionStage,
  ScriptBlueprint,
  StyleDNA,
} from '../types/script';
import type { CarouselDeck } from '../utils/carouselUtils';
import type { AiBoard } from '../types/aiBoard';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils';
import type { LibrarySubTab } from '../utils/mobileNavUtils';
import type { VaultHookCategory } from '../data/vaultHookBank';
import { filterScriptsByCategoryTag } from '../utils/vaultSubnavFilterUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type VaultTabId = 'reels' | 'hooks' | 'blueprints' | 'dm-inbox' | 'pipeline' | 'docs';

interface SavedVaultHooksViewProps {
  initialTab?: LibrarySubTab;
  controlledTab?: VaultTabId;
  hideInternalTabs?: boolean;
  isAiDrawerOpen?: boolean;
  user: User | null;
  accessToken: string | null;
  isSigningIn: boolean;
  authError: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  defaultNicheLabel?: string;
  activeProfileId?: string;
  savedScripts: ScriptBlueprint[];
  referenceScripts: ScriptBlueprint[];
  styleProfiles: StyleDNA[];
  activeStyleId: string;
  activeStyle: StyleDNA;
  carouselDecks: CarouselDeck[];
  aiBoards: AiBoard[];
  activeAiBoardId: string;
  docsSelectedScriptId: string;
  onSelectDocsScriptId: (id: string) => void;
  exportHistory: GoogleDocExportResult[];
  onRecordExport: (entry: GoogleDocExportResult) => void;
  onSelectStyle: (id: string) => void;
  onAddStyleProfile: (profile: StyleDNA) => void;
  onUpdateStyleProfile?: (profile: StyleDNA) => void;
  onDeleteStyleProfile?: (styleId: string) => void;
  onCloneToStudio: (refScript: ScriptBlueprint) => void;
  onBrainstormFromReference: (refScript: ScriptBlueprint) => void;
  examplePackLoaded: boolean;
  onLoadExamplePack: () => void;
  ultraEcoMode: boolean;
  seriesModeEnabled: boolean;
  cameraGear?: string;
  gearFormat?: CreatorPersonalization['gearFormat'];
  nicheSummary?: string;
  defaultProductionFormat?: any;
  contentOutputLanguage?: string;
  tabooWords?: string[];
  quickPickSubjects: QuickPickSubjectChip[];
  onDissectReelIntoScript: (payload: DissectReelPayload) => void;
  onSendReelToVideoAnalyzer: (payload: ReelWorkspaceTransferPayload) => void;
  onSendReelToBoardAgent: (payload: ReelWorkspaceTransferPayload) => void;
  onAddReelToBoard: (reel: GlobalReelItem) => Promise<void> | void;
  onAdaptReelInStudio?: (reel: GlobalReelItem) => void;
  onBuildBlueprintInStudio?: (script: ScriptBlueprint) => void;
  onSendHookToBoard: (payload: {
    title: string;
    content: string;
    categoryTag: string;
  }) => void;
  onOpenHookInStudio: (payload: {
    subject: string;
    variation: any;
    sourceTemplate: string;
    category: string;
    productionFormat: any;
  }) => void;
  onOpenSettingsIntegrations: () => void;
  onNotify: (msg: string) => void;
  onSendDmConceptToBoard: (payload: {
    concept: DmTailoredConceptItem;
    sourceUrl: string | null;
    senderNote: string | null;
    whyItWorked: string;
  }) => void;
  onOpenDmConceptInStudio: (payload: {
    concept: DmTailoredConceptItem;
    sourceUrl: string | null;
    senderNote: string | null;
    whyItWorked: string;
  }) => void;
  onUpdateCreatorMemory: (store: CreatorMemoryStore) => void;
  onOpenAutoCreatedBoard: (board: AiBoard) => void;
  onOpenScript: (scriptId: string) => void;
  onStartFilmingScript: (scriptId: string) => void;
  onAdvanceScriptStage: (script: ScriptBlueprint, nextStage: ProductionStage) => void;
  onOpenCarousel: (deckId: string) => void;
  onAdvanceCarouselStage: (deck: CarouselDeck, nextStage: ProductionStage) => void;
  onLinkScriptDoc: (
    scriptId: string,
    result: GoogleDocExportResult,
    syncMode: 'dedicated' | 'appended'
  ) => void;
  autoDocSyncEnabled: boolean;
  onRequestToggleAutoDocSync: (next: boolean) => void;
  pendingAutoDocQueueCount: number;
  onSyncPendingDocsNow: () => Promise<void>;
  isAutoSyncingDocs: boolean;
  onManualSyncSingleScript: (scriptId: string) => Promise<void>;
  docSyncingScriptIds: ReadonlySet<string>;
  docSyncErrorMap: Record<string, string>;
  categoryFilter?: string;
  onCategoryFilterChange?: (nextCategory: string) => void;
}

function mapInitialTab(sub?: LibrarySubTab): VaultTabId {
  if (sub === 'hooks') return 'hooks';
  if (sub === 'dm-inbox') return 'dm-inbox';
  if (sub === 'pipeline') return 'pipeline';
  if (sub === 'docs') return 'docs';
  if (sub === 'vault') return 'blueprints';
  return 'reels';
}

export const SavedVaultHooksView: React.FC<SavedVaultHooksViewProps> = ({
  initialTab,
  controlledTab,
  hideInternalTabs = false,
  isAiDrawerOpen = false,
  user,
  accessToken,
  isSigningIn,
  authError,
  onSignIn,
  onSignOut,
  defaultNicheLabel = '',
  activeProfileId = 'default',
  savedScripts,
  referenceScripts,
  styleProfiles,
  activeStyleId,
  activeStyle,
  carouselDecks,
  docsSelectedScriptId,
  onSelectDocsScriptId,
  exportHistory,
  onRecordExport,
  onSelectStyle,
  onAddStyleProfile,
  onUpdateStyleProfile,
  onDeleteStyleProfile,
  onCloneToStudio,
  onBrainstormFromReference,
  examplePackLoaded,
  onLoadExamplePack,
  ultraEcoMode,
  seriesModeEnabled,
  cameraGear = '',
  gearFormat,
  nicheSummary = '',
  defaultProductionFormat = 'cinematic_visual',
  contentOutputLanguage = '',
  tabooWords = [],
  quickPickSubjects,
  onDissectReelIntoScript,
  onSendReelToVideoAnalyzer,
  onSendReelToBoardAgent,
  onAddReelToBoard,
  onAdaptReelInStudio,
  onBuildBlueprintInStudio,
  onSendHookToBoard,
  onOpenHookInStudio,
  onOpenSettingsIntegrations,
  onNotify,
  onSendDmConceptToBoard,
  onOpenDmConceptInStudio,
  onUpdateCreatorMemory,
  onOpenAutoCreatedBoard,
  onOpenScript,
  onStartFilmingScript,
  onAdvanceScriptStage,
  onOpenCarousel,
  onAdvanceCarouselStage,
  onLinkScriptDoc,
  autoDocSyncEnabled,
  onRequestToggleAutoDocSync,
  pendingAutoDocQueueCount,
  onSyncPendingDocsNow,
  isAutoSyncingDocs,
  onManualSyncSingleScript,
  docSyncingScriptIds,
  docSyncErrorMap,
  categoryFilter = 'All',
  onCategoryFilterChange,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [internalTab, setInternalTab] = useState<VaultTabId>(() => mapInitialTab(initialTab));
  const activeTab = controlledTab ?? internalTab;
  const filteredDocsSavedScripts = filterScriptsByCategoryTag(savedScripts, categoryFilter);
  const filteredDocsReferenceScripts = filterScriptsByCategoryTag(referenceScripts, categoryFilter);

  const tabs: Array<{
    id: VaultTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'reels', label: t('explore:vaultTabs.savedReels'), icon: Bookmark },
    { id: 'hooks', label: t('explore:vaultTabs.hookBank'), icon: Zap },
    { id: 'blueprints', label: t('explore:vaultTabs.referenceBlueprints', { count: referenceScripts.length }), icon: BookOpen },
    { id: 'dm-inbox', label: t('explore:vaultTabs.dmInbox'), icon: Inbox },
    { id: 'pipeline', label: t('explore:vaultTabs.pipelineBoard'), icon: Kanban },
    { id: 'docs', label: t('explore:vaultTabs.googleDocs'), icon: FileText },
  ];

  return (
    <div data-testid="saved-vault-hooks-view" className="min-h-0 flex flex-col">
      {!hideInternalTabs && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-5">
          <div className="inline-flex flex-wrap gap-1 bg-[#111215] border border-white/[0.09] rounded-xl p-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`vault-tab-${tab.id}`}
                  onClick={() => setInternalTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'reels' && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <ReelsResearchFeedView
            initialMode="vault"
            isAiDrawerOpen={isAiDrawerOpen}
            userId={user?.uid || 'local-user'}
            activeProfileId={activeProfileId}
            defaultNicheLabel={defaultNicheLabel}
            onDissectReelIntoScript={onDissectReelIntoScript}
            onSendReelToVideoAnalyzer={onSendReelToVideoAnalyzer}
            onSendReelToBoardAgent={onSendReelToBoardAgent}
            onAddReelToBoard={onAddReelToBoard}
            onAdaptInStudio={onAdaptReelInStudio}
          />
        </div>
      )}

      {activeTab === 'hooks' && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <VaultHookBankView
            userId={user?.uid || 'local-user'}
            defaultProductionFormat={defaultProductionFormat}
            voiceDnaSummary={
              activeStyle ? `${activeStyle.voiceTone} · ${activeStyle.hookPattern}` : ''
            }
            cameraGearSummary={cameraGear}
            nicheSummary={nicheSummary}
            contentOutputLanguage={contentOutputLanguage}
            tabooWords={tabooWords}
            quickPickSubjects={quickPickSubjects}
            externalCategoryFilter={categoryFilter as VaultHookCategory | 'All'}
            onCategoryFilterChange={onCategoryFilterChange}
            onSendToBoard={onSendHookToBoard}
            onOpenInProductionStudio={onOpenHookInStudio}
            onNotify={onNotify}
          />
        </div>
      )}

      {activeTab === 'blueprints' && (
        <ReferenceVaultView
          key={`ref-vault-${activeProfileId}`}
          activeProfileId={activeProfileId}
          referenceScripts={referenceScripts}
          savedScripts={savedScripts}
          styleProfiles={styleProfiles}
          activeStyleId={activeStyleId}
          onSelectStyle={onSelectStyle}
          onAddStyleProfile={onAddStyleProfile}
          onUpdateStyleProfile={onUpdateStyleProfile}
          onDeleteStyleProfile={onDeleteStyleProfile}
          onCloneToStudio={onCloneToStudio}
          onBrainstormFromReference={onBrainstormFromReference}
          onBuildInStudio={onBuildBlueprintInStudio}
          ultraEcoMode={ultraEcoMode}
          examplePackLoaded={examplePackLoaded}
          onLoadExamplePack={onLoadExamplePack}
          gearFormat={gearFormat}
          externalCategoryFilter={categoryFilter}
          onCategoryFilterChange={onCategoryFilterChange}
        />
      )}

      {activeTab === 'dm-inbox' && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <InstagramDmInboxView
            userId={user?.uid || 'local-user'}
            scripts={savedScripts}
            onOpenSettingsIntegrations={onOpenSettingsIntegrations}
            onNotify={onNotify}
            onSendConceptToBoard={onSendDmConceptToBoard}
            onOpenConceptInStudio={onOpenDmConceptInStudio}
            onUpdateCreatorMemory={onUpdateCreatorMemory}
            onOpenAutoCreatedBoard={onOpenAutoCreatedBoard}
          />
        </div>
      )}

      {activeTab === 'pipeline' && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <PipelineBoardSection
            scripts={savedScripts.filter((s) => !s.archived)}
            carouselDecks={carouselDecks}
            seriesModeEnabled={seriesModeEnabled}
            onOpenScript={onOpenScript}
            onStartFilmingScript={onStartFilmingScript}
            onAdvanceScriptStage={onAdvanceScriptStage}
            onOpenCarousel={onOpenCarousel}
            onAdvanceCarouselStage={onAdvanceCarouselStage}
          />
        </div>
      )}

      {activeTab === 'docs' && (
        <GoogleDocsView
          user={user}
          accessToken={accessToken}
          isSigningIn={isSigningIn}
          authError={authError}
          onSignIn={onSignIn}
          onSignOut={onSignOut}
          savedScripts={filteredDocsSavedScripts}
          referenceScripts={filteredDocsReferenceScripts}
          selectedScriptId={docsSelectedScriptId}
          onSelectScriptId={onSelectDocsScriptId}
          exportHistory={exportHistory}
          onRecordExport={onRecordExport}
          onAddStyleProfile={onAddStyleProfile}
          onSelectStyle={onSelectStyle}
          ultraEcoMode={ultraEcoMode}
          onLinkScriptDoc={onLinkScriptDoc}
          autoDocSyncEnabled={autoDocSyncEnabled}
          onRequestToggleAutoDocSync={onRequestToggleAutoDocSync}
          pendingAutoSyncCount={pendingAutoDocQueueCount}
          onSyncPendingDocsNow={onSyncPendingDocsNow}
          isAutoSyncingDocs={isAutoSyncingDocs}
          onManualSyncSingleScript={onManualSyncSingleScript}
          docSyncingScriptIds={docSyncingScriptIds}
          docSyncErrorMap={docSyncErrorMap}
        />
      )}
    </div>
  );
};
