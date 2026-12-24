import React, { useMemo, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import { ExternalLink, Loader2, LogOut, CheckCircle2, RefreshCw } from 'lucide-react';
import type { AuthUser as User } from '../types/auth';
import { GoogleDocExportResult, ScriptBlueprint, StyleDNA } from '../types/script';
import { extractGoogleDocId, isInsufficientScopeError } from '../utils/scriptUtils';
import {
  appendScriptToGoogleDoc,
  createGoogleDocFromScript,
  fetchGoogleDoc,
  FetchedGoogleDoc,
} from '../lib/googleDocs';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ConfirmDialog } from './ConfirmDialog';
import { buildStandaloneGoogleSignInUrl, isRunningInsideIframe } from '../lib/googleAuthUtils';
import { ObsidianSelect, type ObsidianSelectOption } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface GoogleDocsViewProps {
  user: User | null;
  accessToken: string | null;
  isSigningIn: boolean;
  authError: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  savedScripts: ScriptBlueprint[];
  referenceScripts: ScriptBlueprint[];
  selectedScriptId: string;
  onSelectScriptId: (id: string) => void;
  exportHistory: GoogleDocExportResult[];
  onRecordExport: (result: GoogleDocExportResult) => void;
  onAddStyleProfile: (profile: StyleDNA) => void;
  onSelectStyle: (id: string) => void;
  ultraEcoMode?: boolean;
  onLinkScriptDoc?: (
    scriptId: string,
    result: GoogleDocExportResult,
    syncMode: 'dedicated' | 'appended'
  ) => void;
  autoDocSyncEnabled?: boolean;
  onRequestToggleAutoDocSync?: (enabled: boolean) => void;
  pendingAutoSyncCount?: number;
  onSyncPendingDocsNow?: () => Promise<void>;
  isAutoSyncingDocs?: boolean;
  onManualSyncSingleScript?: (scriptId: string) => Promise<void>;
  docSyncingScriptIds?: ReadonlySet<string>;
  docSyncErrorMap?: Record<string, string>;
}

export const GoogleDocsView: React.FC<GoogleDocsViewProps> = ({
  user,
  accessToken,
  isSigningIn,
  authError,
  onSignIn,
  onSignOut,
  savedScripts,
  referenceScripts,
  selectedScriptId,
  onSelectScriptId,
  exportHistory,
  onRecordExport,
  onAddStyleProfile,
  onSelectStyle,
  ultraEcoMode = true,
  onLinkScriptDoc,
  autoDocSyncEnabled = false,
  onRequestToggleAutoDocSync,
  pendingAutoSyncCount = 0,
  onSyncPendingDocsNow,
  isAutoSyncingDocs = false,
  onManualSyncSingleScript,
  docSyncingScriptIds,
  docSyncErrorMap,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const allScripts = useMemo(
    () => [...savedScripts, ...referenceScripts],
    [savedScripts, referenceScripts]
  );

  const selectedScript = useMemo(() => {
    if (selectedScriptId) {
      const explicit = allScripts.find((s) => s.id === selectedScriptId);
      if (explicit) return explicit;
    }
    return savedScripts[0] ?? null;
  }, [allScripts, savedScripts, selectedScriptId]);

  // Create New Doc state
  const [customDocTitle, setCustomDocTitle] = useState('');
  const [isCreatingDoc, setIsCreatingDoc] = useState(false);
  const [exportStatus, setExportStatus] = useState<GoogleDocExportResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Append to Existing Doc state (with mandatory confirmation dialog!)
  const [appendDocInput, setAppendDocInput] = useState('');
  const [isInspectingAppendTarget, setIsInspectingAppendTarget] = useState(false);
  const [pendingAppendDoc, setPendingAppendDoc] = useState<FetchedGoogleDoc | null>(null);
  const [isAppending, setIsAppending] = useState(false);

  // Import & Analyze Style DNA from Google Doc
  const [importDocInput, setImportDocInput] = useState('');
  const [isFetchingImport, setIsFetchingImport] = useState(false);
  const [importedDoc, setImportedDoc] = useState<FetchedGoogleDoc | null>(null);
  const [isAnalyzingDoc, setIsAnalyzingDoc] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccessMessage, setImportSuccessMessage] = useState<string | null>(null);

  const isConnected = Boolean(user && accessToken);

  const handleReconnectGoogleDocs = async () => {
    setExportError(null);
    setImportError(null);
    await onSignIn();
  };

  const handleCreateNewDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setExportError(null);
    setExportStatus(null);
    if (!accessToken) {
      setExportError('Sign in with Google first to create a Google Doc.');
      return;
    }
    if (!selectedScript) {
      setExportError('Select a script to export.');
      return;
    }

    setIsCreatingDoc(true);
    try {
      const result = await createGoogleDocFromScript(
        selectedScript,
        accessToken,
        customDocTitle.trim() || undefined
      );
      setExportStatus(result);
      onRecordExport(result);
      onLinkScriptDoc?.(selectedScript.id, result, 'dedicated');
      setCustomDocTitle('');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to create Google Doc.');
    } finally {
      setIsCreatingDoc(false);
    }
  };

  const handlePrepareAppend = async (e: React.FormEvent) => {
    e.preventDefault();
    setExportError(null);
    setExportStatus(null);
    if (!accessToken) {
      setExportError('Sign in with Google first to append to an existing Google Doc.');
      return;
    }
    if (!selectedScript) {
      setExportError('Select a script to append.');
      return;
    }

    const docId = extractGoogleDocId(appendDocInput);
    if (!docId) {
      setExportError('Paste a valid Google Docs URL (https://docs.google.com/document/d/...) or Document ID.');
      return;
    }

    setIsInspectingAppendTarget(true);
    try {
      const targetDoc = await fetchGoogleDoc(docId, accessToken);
      setPendingAppendDoc(targetDoc);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Could not read that Google Doc. Verify the link and your access permissions.'
      );
    } finally {
      setIsInspectingAppendTarget(false);
    }
  };

  const handleConfirmAppend = async () => {
    if (!pendingAppendDoc || !selectedScript || !accessToken) return;
    setIsAppending(true);
    setExportError(null);
    try {
      const result = await appendScriptToGoogleDoc(
        pendingAppendDoc.documentId,
        selectedScript,
        accessToken
      );
      setExportStatus(result);
      onRecordExport(result);
      onLinkScriptDoc?.(selectedScript.id, result, 'appended');
      setPendingAppendDoc(null);
      setAppendDocInput('');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to append script to Google Doc.');
      setPendingAppendDoc(null);
    } finally {
      setIsAppending(false);
    }
  };

  const handleFetchImportDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError(null);
    setImportSuccessMessage(null);
    if (!accessToken) {
      setImportError('Sign in with Google first to read a Google Doc.');
      return;
    }
    const docId = extractGoogleDocId(importDocInput);
    if (!docId) {
      setImportError('Paste a valid Google Docs URL or Document ID.');
      return;
    }

    setIsFetchingImport(true);
    try {
      const doc = await fetchGoogleDoc(docId, accessToken);
      if (!doc.text || doc.text.trim().length < 40) {
        throw new Error('That Google Doc appears to be empty or too short to analyze.');
      }
      setImportedDoc(doc);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not fetch Google Doc.');
    } finally {
      setIsFetchingImport(false);
    }
  };

  const handleAnalyzeImportedDoc = async () => {
    if (!importedDoc) return;
    setImportError(null);
    setImportSuccessMessage(null);
    setIsAnalyzingDoc(true);
    try {
      const res = await aiFetch('/api/style/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: importedDoc.text,
          sourceLabel: `Google Doc: ${importedDoc.title}`,
          ecoMode: ultraEcoMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not analyze document style.');
      }
      onAddStyleProfile(data.styleDNA);
      onSelectStyle(data.styleDNA.id);
      setImportSuccessMessage(
        `Extracted and activated Style DNA "${data.styleDNA.name}" from "${importedDoc.title}".`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to analyze Google Doc.');
    } finally {
      setIsAnalyzingDoc(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header & Google Connection Card */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-[#1A2830] pb-8">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-mono text-[#2BB3C0]">{t('workspace:googleDocs.googleDocsWorkspaceIntegration')}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F1F5F6]">{t('workspace:googleDocs.exportTableFormattedScriptsAnalyze')}</h1>
        </div>

        <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-5 w-full lg:w-auto lg:min-w-[290px] space-y-3">
          {isConnected ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-[#34D399]">{t('workspace:googleDocs.connectedToGoogleDocs')}</div>
                  <div className="mt-1 text-sm font-semibold text-[#F1F5F6]">
                    {user?.displayName || t('workspace:auto.googleAccount')}
                  </div>
                  <div className="text-xs text-[#7D939E]">{user?.email}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleReconnectGoogleDocs}
                    disabled={isSigningIn}
                    title={t('workspace:googleDocs.reOpenGooglePermissionScreen')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSigningIn ? 'animate-spin' : ''}`} />{t('workspace:googleDocs.reconnect')}</button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A2B3BC] bg-[#111B21] border border-[#24353F] hover:text-[#F1F5F6] rounded-md cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />{t('workspace:googleDocs.signOut')}</button>
                </div>
              </div>
              {authError && (
                <div role="alert" className="text-xs text-[#FCA5A5] space-y-1.5">
                  <p>{authError}</p>
                  {isRunningInsideIframe() && typeof window !== 'undefined' && (
                    <a
                      href={buildStandaloneGoogleSignInUrl(window.location.href, true)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold text-[#2BB3C0] hover:text-[#4AD1DF] underline"
                    >{t('workspace:googleDocs.authorizeGoogleDocsInNew')}<ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          ) : user ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[#2BB3C0]">{t('workspace:googleDocs.signedInWithGoogle')}</div>
                  <div className="mt-1 text-sm font-semibold text-[#F1F5F6]">
                    {user.displayName || t('workspace:auto.googleAccount')}
                  </div>
                  <div className="text-xs text-[#7D939E]">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#A2B3BC] bg-[#111B21] border border-[#24353F] hover:text-[#F1F5F6] rounded-md cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />{t('workspace:googleDocs.signOut')}</button>
              </div>
              <p className="text-xs text-[#8CA0AB] leading-relaxed">{t('workspace:googleDocs.yourStudioStaysSignedIn')}</p>
              <button
                type="button"
                onClick={handleReconnectGoogleDocs}
                disabled={isSigningIn}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSigningIn ? 'animate-spin' : ''}`} />
                {isSigningIn ? t('workspace:auto.authorizingDocs') : t('workspace:auto.authorizeGoogleDocsExport')}
              </button>
              {authError && (
                <div role="alert" className="text-xs text-[#FCA5A5] space-y-1.5">
                  <p>{authError}</p>
                  {isRunningInsideIframe() && typeof window !== 'undefined' && (
                    <a
                      href={buildStandaloneGoogleSignInUrl(window.location.href, true)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold text-[#2BB3C0] hover:text-[#4AD1DF] underline"
                    >{t('workspace:googleDocs.authorizeGoogleDocsInNew')}<ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs text-[#A2B3BC]">{t('workspace:googleDocs.signInWithYourGoogle')}</div>
              <GoogleSignInButton
                onClick={onSignIn}
                disabled={isSigningIn}
                label={isSigningIn ? 'Connecting...' : t('workspace:auto.signInWithGoogle')}
              />
              {authError && (
                <div role="alert" className="text-xs text-[#FCA5A5] space-y-1.5">
                  <p>{authError}</p>
                  {isRunningInsideIframe() && typeof window !== 'undefined' && (
                    <a
                      href={buildStandaloneGoogleSignInUrl(window.location.href, true)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold text-[#2BB3C0] hover:text-[#4AD1DF] underline"
                    >{t('workspace:googleDocs.openGoogleSignInIn')}<ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Main 2-Column Google Docs Operations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Column 1: Export or Append Script */}
        <section className="lg:col-span-7 bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 sm:p-8 space-y-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#F1F5F6]">{t('workspace:googleDocs.k01SendScriptToGoogle')}</h2>
          </div>

          <div>
            <label htmlFor="docs-script-select" className="block text-xs font-semibold text-[#A2B3BC] mb-1.5">{t('workspace:googleDocs.selectScriptBlueprint')}</label>
            <ObsidianSelect
              id="docs-script-select"
              ariaLabel={t('workspace:ariaLabels.selectScriptBlueprint')}
              value={selectedScript?.id || ''}
              onChange={onSelectScriptId}
              options={[
                ...savedScripts.map<ObsidianSelectOption>((s) => ({
                  value: s.id,
                  label: `Day ${s.dayNumber}: ${s.title}`,
                  group: 'Your Saved Scripts',
                })),
                ...referenceScripts.map<ObsidianSelectOption>((s) => ({
                  value: s.id,
                  label: `Day ${s.dayNumber}: ${s.title}`,
                  group: 'Reference Script Blueprints',
                })),
              ]}
            />
          </div>

          {/* Option A: Create New Google Doc */}
          <form onSubmit={handleCreateNewDoc} className="space-y-3 pt-4 border-t border-[#1A2830]">
            <h3 className="text-sm font-semibold text-[#F1F5F6]">{t('workspace:googleDocs.optionACreateNewGoogle')}</h3>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                aria-label={t('workspace:googleDocs.optionalCustomGoogleDocTitle')}
                value={customDocTitle}
                onChange={(e) => setCustomDocTitle(e.target.value)}
                placeholder={
                  selectedScript
                    ? t('workspace:auto.day', { v1: selectedScript.dayNumber, v2: selectedScript.title })
                    : t('workspace:auto.documentTitle')
                }
                className="flex-1 px-3 py-2 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
              />
              <button
                type="submit"
                disabled={isCreatingDoc || !isConnected}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {isCreatingDoc && <Loader2 className="w-4 h-4 animate-spin" />}
                {isCreatingDoc ? t('workspace:auto.formattingDoc') : t('workspace:auto.createGoogleDoc')}
              </button>
            </div>
          </form>

          {/* Option B: Append to Existing Google Doc */}
          <form onSubmit={handlePrepareAppend} className="space-y-3 pt-5 border-t border-[#1A2830]">
            <h3 className="text-sm font-semibold text-[#F1F5F6]">{t('workspace:googleDocs.optionBAppendToExisting')}</h3>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                aria-label={t('workspace:googleDocs.existingGoogleDocUrlOr')}
                value={appendDocInput}
                onChange={(e) => setAppendDocInput(e.target.value)}
                placeholder="https://docs.google.com/document/d/.../edit"
                className="flex-1 px-3 py-2 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
              />
              <button
                type="submit"
                disabled={isInspectingAppendTarget || !isConnected}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-[#E2EBEE] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {isInspectingAppendTarget && <Loader2 className="w-4 h-4 animate-spin" />}
                {isInspectingAppendTarget ? t('workspace:auto.checkingDoc') : t('workspace:auto.reviewAppend')}
              </button>
            </div>
          </form>

          {exportError && (
            <div
              role="alert"
              className="p-3.5 text-sm text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-md space-y-2.5"
            >
              <p>{exportError}</p>
              {isInsufficientScopeError(exportError) && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs text-[#D7E2E7]">{t('workspace:googleDocs.yourCurrentGoogleSessionDoes')}</p>
                  <button
                    type="button"
                    onClick={handleReconnectGoogleDocs}
                    disabled={isSigningIn}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSigningIn ? 'animate-spin' : ''}`} />
                    {isSigningIn ? 'Reconnecting...' : t('workspace:googleDocs.reconnectGrantGoogleDocsPermission')}
                  </button>
                </div>
              )}
            </div>
          )}

          {exportStatus && (
            <div className="p-4 bg-[#10B981]/10 border border-[#10B981]/30 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-sm text-[#A7F3D0]">
                <CheckCircle2 className="w-4 h-4 text-[#34D399] mt-0.5 shrink-0" />
                <span>
                  {exportStatus.mode === 'created'
                    ? t('workspace:auto.createdFormattedGoogleDoc', { v1: exportStatus.title })
                    : exportStatus.mode === 'updated'
                      ? t('workspace:auto.updatedFormattedGoogleDoc', { v1: exportStatus.title })
                      : t('workspace:auto.appendedFormattedScriptTo', { v1: exportStatus.title })}
                </span>
              </div>
              <a
                href={exportStatus.documentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#38bdf8] hover:text-[#7dd3fc] underline whitespace-nowrap"
              >{t('workspace:googleDocs.openInGoogleDocs')}<ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {/* Auto Doc Sync Card */}
          <div
            data-testid="docs-auto-sync-card"
            className="pt-5 border-t border-[#1A2830] space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#F1F5F6]">{t('workspace:googleDocs.autoGoogleDocSync')}</h3>
                  {pendingAutoSyncCount > 0 && (
                    <span className="font-mono text-[11px] text-[#7dd3fc]">
                      {pendingAutoSyncCount}{t('workspace:googleDocs.pending')}</span>
                  )}
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {autoDocSyncEnabled
                    ? isConnected
                      ? t('workspace:auto.automaticallyKeepsDedicatedGoogleDocs')
                      : t('workspace:auto.autoSyncIsEnabledAuthorize')
                    : t('workspace:auto.pausedByDefaultEnableTo')}
                </p>
              </div>
              {onRequestToggleAutoDocSync && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoDocSyncEnabled}
                  data-testid="docs-auto-sync-toggle"
                  onClick={() => onRequestToggleAutoDocSync(!autoDocSyncEnabled)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    autoDocSyncEnabled
                      ? 'bg-[#38bdf8] border-[#38bdf8]'
                      : 'bg-[#111B21] border-[#2C404C]'
                  }`}
                >
                  <span className="sr-only">{t('workspace:googleDocs.toggleAutoGoogleDocSync')}</span>
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                      autoDocSyncEnabled
                        ? 'translate-x-5.5 bg-[#070B0E]'
                        : 'translate-x-1 bg-[#8CA0AB]'
                    }`}
                  />
                </button>
              )}
            </div>

            {selectedScript?.googleDocId && selectedScript.googleDocSyncMode === 'dedicated' && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#090F13] border border-[#1E2E37] rounded-md px-3 py-2 text-xs">
                <div className="min-w-0">
                  <span className="text-[#8CA0AB]">{t('workspace:googleDocs.selectedScriptLinkedToDoc')}{' '}</span>
                  <a
                    href={selectedScript.googleDocUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#2BB3C0] hover:underline font-medium"
                  >{t('workspace:googleDocs.openLinkedDoc')}</a>
                  {docSyncErrorMap?.[selectedScript.id] && (
                    <p className="text-[11px] text-[#FCA5A5] mt-0.5">
                      {docSyncErrorMap[selectedScript.id]}
                    </p>
                  )}
                </div>
                {onManualSyncSingleScript && (
                  <button
                    type="button"
                    disabled={!isConnected || Boolean(docSyncingScriptIds?.has(selectedScript.id))}
                    onClick={() => void onManualSyncSingleScript(selectedScript.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#E2EBEE] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${docSyncingScriptIds?.has(selectedScript.id) ? 'animate-spin' : ''}`}
                    />{t('workspace:googleDocs.syncThisDocNow')}</button>
                )}
              </div>
            )}

            {onSyncPendingDocsNow && pendingAutoSyncCount > 0 && (
              <button
                type="button"
                disabled={!isConnected || isAutoSyncingDocs}
                onClick={() => void onSyncPendingDocsNow()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isAutoSyncingDocs ? 'animate-spin' : ''}`} />
                {isAutoSyncingDocs
                  ? t('workspace:auto.syncingPendingDocs')
                  : t('workspace:auto.syncPendingLinkedDoc', { v1: pendingAutoSyncCount, v2: pendingAutoSyncCount === 1 ? '' : 's' })}
              </button>
            )}
          </div>
        </section>

        {/* Column 2: Import & Analyze Google Doc Style DNA + Export Log */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 space-y-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#F1F5F6]">{t('workspace:googleDocs.k02ImportAnalyzeAGoogle')}</h2>
            </div>

            <form onSubmit={handleFetchImportDoc} className="space-y-3">
              <label htmlFor="import-doc-url" className="block text-xs font-semibold text-[#A2B3BC]">{t('workspace:googleDocs.googleDocUrlOrDocument')}</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="import-doc-url"
                  type="text"
                  value={importDocInput}
                  onChange={(e) => setImportDocInput(e.target.value)}
                  placeholder="https://docs.google.com/document/d/.../edit"
                  className="flex-1 px-3 py-2 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
                <button
                  type="submit"
                  disabled={isFetchingImport || !isConnected}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-[#E2EBEE] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {isFetchingImport && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isFetchingImport ? 'Reading...' : t('workspace:auto.loadDoc')}
                </button>
              </div>
            </form>

            {importedDoc && (
              <div className="space-y-3 pt-3 border-t border-[#1A2830]">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-[#F1F5F6] truncate">
                    {importedDoc.title}
                  </div>
                  <span className="font-mono text-xs tabular-nums text-[#2BB3C0] shrink-0">
                    {importedDoc.text.length.toLocaleString()}{t('workspace:googleDocs.chars')}</span>
                </div>
                <pre className="max-h-44 overflow-y-auto p-3 text-xs font-mono text-[#C6D4DB] bg-[#090F13] border border-[#1E2E37] rounded-md whitespace-pre-wrap">
                  {importedDoc.text.slice(0, 1200)}
                  {importedDoc.text.length > 1200 ? '\n...' : ''}
                </pre>
                <button
                  type="button"
                  onClick={handleAnalyzeImportedDoc}
                  disabled={isAnalyzingDoc}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isAnalyzingDoc && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isAnalyzingDoc ? t('workspace:auto.analyzingStyleDna') : t('workspace:auto.extractActivateStyleDna')}
                </button>
              </div>
            )}

            {importError && (
              <div role="alert" className="space-y-2 text-xs text-[#FCA5A5]">
                <p>{importError}</p>
                {isInsufficientScopeError(importError) && (
                  <button
                    type="button"
                    onClick={handleReconnectGoogleDocs}
                    disabled={isSigningIn}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSigningIn ? 'animate-spin' : ''}`} />{t('workspace:googleDocs.reconnectGrantGoogleDocsPermission')}</button>
                )}
              </div>
            )}

            {importSuccessMessage && (
              <p className="text-xs text-[#34D399] font-medium">{importSuccessMessage}</p>
            )}
          </section>

          {/* Export History */}
          <section className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 space-y-3">
            <h3 className="font-display text-lg font-bold text-[#F1F5F6]">{t('workspace:googleDocs.recentGoogleDocsExports')}</h3>
            {exportHistory.length === 0 ? (
              <p className="text-xs text-[#7D939E]">{t('workspace:googleDocs.documentsYouCreateOrUpdate')}</p>
            ) : (
              <ul className="divide-y divide-[#1A2830]">
                {exportHistory.map((item, idx) => (
                  <li
                    key={`${item.documentId}-${idx}`}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#F1F5F6] truncate">{item.title}</div>
                      <div className="text-xs text-[#7D939E]">
                        {item.mode === 'created'
                          ? t('workspace:auto.createdNewDocument')
                          : item.mode === 'updated'
                            ? t('workspace:auto.autoSyncedDocumentUpdates')
                            : t('workspace:auto.appendedEpisode')}
                      </div>
                    </div>
                    <a
                      href={item.documentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#38bdf8] hover:text-[#7dd3fc] shrink-0"
                    >{t('workspace:googleDocs.open')}<ExternalLink className="w-3 h-3" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Mandatory Explicit Confirmation Dialog Before Modifying an Existing Google Doc */}
      <ConfirmDialog
        open={pendingAppendDoc !== null}
        title={t('workspace:googleDocs.appendScriptToExistingGoogle')}
        description={t('workspace:auto.thisActionWillModifyAn')}
        details={
          pendingAppendDoc && selectedScript
            ? [
                `Target Doc: ${pendingAppendDoc.title}`,
                `Document ID: ${pendingAppendDoc.documentId}`,
                `Script to Append: Day ${selectedScript.dayNumber} — ${selectedScript.title}`,
              ]
            : []
        }
        confirmLabel="Confirm & Append"
        isBusy={isAppending}
        onCancel={() => setPendingAppendDoc(null)}
        onConfirm={handleConfirmAppend}
      />
    </div>
  );
};
