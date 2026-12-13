import React, { useEffect, useState } from 'react';
import type { AuthUser as User } from '../types/auth';
import {
  Check,
  Compass,
  Globe,
  HelpCircle,
  Inbox,
  Loader2,
  LogIn,
  LogOut,
  Palette,
  RefreshCw,
  Settings,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { VoiceDnaSettingsTab } from './VoiceDnaSettingsTab';
import { useLanguage } from '../i18n/LanguageContext';
import type { CreatorProfile } from '../utils/onboardingUtils';
import type { VoiceDnaProfile } from '../utils/voiceDnaUtils';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils';
import type { BrandProfile } from '../types/aiBoard';
import { normalizeBrandIdentity, type BrandIdentityProfile } from '../utils/brandDnaUtils';

interface ProfileVoiceDnaViewProps {
  user: User | null;
  isGuestSession: boolean;
  isSigningIn: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onExitGuest: () => Promise<void> | void;
  creatorProfile: CreatorProfile | null;
  activeBrand?: BrandProfile | null;
  onSaveBrandIdentity?: (identity: BrandIdentityProfile) => Promise<void> | void;
  personalHelperName?: string;
  onChangePersonalHelperName?: (nextName: string) => void;
  voiceDna: VoiceDnaProfile | null;
  onUpdateVoiceDna: (next: VoiceDnaProfile | null) => void;
  creatorMemory: CreatorMemoryStore | null;
  onUpdateCreatorMemory: (next: CreatorMemoryStore) => void;
  onReanalyzeRadarProfile?: () => Promise<{
    nicheLabel: string;
    interestTags: string[];
    source: string;
    count: number;
    radarStatus: string;
  }>;
  onRecalibrateProfile: () => void;
  onOpenFullSettings: () => void;
  onStartTour: () => void;
  onOpenDmInbox: () => void;
}

export const ProfileVoiceDnaView: React.FC<ProfileVoiceDnaViewProps> = ({
  user,
  isGuestSession,
  isSigningIn,
  onSignIn,
  onSignOut,
  onExitGuest,
  creatorProfile,
  activeBrand = null,
  onSaveBrandIdentity,
  personalHelperName = 'AI Helper',
  onChangePersonalHelperName,
  voiceDna,
  onUpdateVoiceDna,
  creatorMemory,
  onUpdateCreatorMemory,
  onReanalyzeRadarProfile,
  onRecalibrateProfile,
  onOpenFullSettings,
  onStartTour,
  onOpenDmInbox,
}) => {
  const { language, setLanguage, supportedLanguages } = useLanguage();
  const [reanalyzing, setReanalyzing] = useState(false);
  const [reanalyzeNote, setReanalyzeNote] = useState<string | null>(null);
  const [brandDraft, setBrandDraft] = useState<BrandIdentityProfile>(() =>
    normalizeBrandIdentity(creatorProfile?.brandIdentity, creatorProfile, activeBrand)
  );
  const [helperNameDraft, setHelperNameDraft] = useState<string>(personalHelperName);
  const [brandSavedAt, setBrandSavedAt] = useState<string | null>(null);
  const [isSavingBrand, setIsSavingBrand] = useState(false);
  const [brandSaveError, setBrandSaveError] = useState<string | null>(null);

  useEffect(() => {
    setBrandDraft(normalizeBrandIdentity(creatorProfile?.brandIdentity, creatorProfile, activeBrand));
  }, [creatorProfile, activeBrand]);

  useEffect(() => {
    setHelperNameDraft(personalHelperName);
  }, [personalHelperName]);

  const activeNiche =
    creatorProfile?.radarProfile?.nicheLabel ||
    creatorProfile?.aiContext?.nicheLabel ||
    creatorProfile?.niche ||
    'Not calibrated yet';

  const interestTags: string[] =
    creatorProfile?.radarProfile?.interestTags ||
    creatorProfile?.aiContext?.selectedNiches ||
    [];

  const handleReanalyze = async () => {
    if (!onReanalyzeRadarProfile || reanalyzing) return;
    setReanalyzing(true);
    setReanalyzeNote(null);
    try {
      const res = await onReanalyzeRadarProfile();
      setReanalyzeNote(
        `Updated niche "${res.nicheLabel}" (${res.interestTags.length} interests, ${res.count} seeded Reels).`
      );
    } catch (err) {
      setReanalyzeNote(
        err instanceof Error ? err.message : 'Re-analysis failed.'
      );
    } finally {
      setReanalyzing(false);
    }
  };

  const handleSaveBrandDna = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveBrandIdentity || isSavingBrand) return;
    const cleaned = normalizeBrandIdentity(brandDraft, creatorProfile, activeBrand);
    setBrandDraft(cleaned);
    setIsSavingBrand(true);
    setBrandSaveError(null);
    try {
      if (onChangePersonalHelperName && helperNameDraft.trim() !== personalHelperName) {
        onChangePersonalHelperName(helperNameDraft);
      }
      await onSaveBrandIdentity(cleaned);
      setBrandSavedAt('Brand DNA saved & synced across AI Agent, Script Studio, and Video Analyzer.');
      window.setTimeout(() => setBrandSavedAt(null), 3500);
    } catch (err) {
      setBrandSaveError(
        err instanceof Error ? err.message : 'Saved locally, but cloud sync could not complete.'
      );
    } finally {
      setIsSavingBrand(false);
    }
  };

  return (
    <main
      data-testid="profile-voice-dna-view"
      className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6"
    >
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#222B35]">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#E89D3C]" />
            <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">
              CREATOR CALIBRATION &amp; BRAND DNA
            </span>
          </div>
          <h1 className="font-title text-[22px] font-semibold text-[#F3F5F7]">
            Profile &amp; Brand DNA
          </h1>
          <p className="text-[13px] text-[#8D99A6]">
            Define your Brand Identity, Voice DNA cadence, niche calibration, and account settings. Everything saved here powers the AI Agent, Script Studio, and Video Analyzer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenDmInbox}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#13181E] border border-[#222B35] hover:border-[#1D4D57] text-[12px] font-medium text-[#D6DEE6] active:scale-[0.97] cursor-pointer"
          >
            <Inbox className="w-3.5 h-3.5 text-[#38B27A]" />
            <span>DM Inbox</span>
          </button>
          <button
            type="button"
            onClick={onStartTour}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#13181E] border border-[#222B35] hover:border-[#E89D3C] text-[12px] font-medium text-[#D6DEE6] active:scale-[0.97] cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5 text-[#E89D3C]" />
            <span>Replay Tour</span>
          </button>
          <button
            type="button"
            data-testid="profile-open-full-settings-btn"
            onClick={onOpenFullSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#E89D3C] text-[#0B0E11] text-[12px] font-semibold active:scale-[0.97] cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>All Studio Settings</span>
          </button>
        </div>
      </header>

      {/* Brand Identity & Creative DNA Card (Folded cleanly from standalone Brands UI) */}
      <section
        data-testid="profile-brand-identity-section"
        className="bg-[#13181E] border border-[#222B35] hover:border-[#2E3A47] transition-all duration-200 rounded-[10px] p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#222B35]">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#E89D3C]" />
            <div>
              <h2 className="font-label text-[14px] font-bold uppercase tracking-[0.06em] text-[#F3F5F7]">
                BRAND IDENTITY &amp; DNA
              </h2>
              <p className="text-[12px] text-[#8D99A6]">
                Injected automatically into AI Agent prompts, Script Studio drafts, and Video Analyzer remixes.
              </p>
            </div>
          </div>
          {brandSavedAt && (
            <span
              data-testid="brand-dna-saved-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[#123138] border border-[#1D4D57] text-[11px] font-medium text-[#38B27A]"
            >
              <Check className="w-3.5 h-3.5" />
              Saved
            </span>
          )}
        </div>

        <form onSubmit={handleSaveBrandDna} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">
                Brand Name
              </span>
              <input
                type="text"
                data-testid="brand-dna-name-input"
                value={brandDraft.brandName}
                onChange={(e) => setBrandDraft((p) => ({ ...p, brandName: e.target.value }))}
                placeholder="e.g. Revenco Film Lab"
                className="w-full rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-[13px] text-[#F3F5F7] placeholder:text-[#5B6773] focus:border-[#E89D3C] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">
                Target Audience
              </span>
              <input
                type="text"
                data-testid="brand-dna-audience-input"
                value={brandDraft.targetAudience}
                onChange={(e) => setBrandDraft((p) => ({ ...p, targetAudience: e.target.value }))}
                placeholder="e.g. Solo filmmakers, founders & creators scaling short-form"
                className="w-full rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-[13px] text-[#F3F5F7] placeholder:text-[#5B6773] focus:border-[#E89D3C] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">
                Positioning
              </span>
              <textarea
                rows={2}
                data-testid="brand-dna-positioning-input"
                value={brandDraft.positioning}
                onChange={(e) => setBrandDraft((p) => ({ ...p, positioning: e.target.value }))}
                placeholder="What makes your perspective unmistakable in 1–2 sentences?"
                className="w-full rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-[13px] text-[#F3F5F7] placeholder:text-[#5B6773] focus:border-[#E89D3C] focus:outline-none resize-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">
                Visual / Creative Vibe
              </span>
              <textarea
                rows={2}
                data-testid="brand-dna-visual-vibe-input"
                value={brandDraft.visualVibe}
                onChange={(e) => setBrandDraft((p) => ({ ...p, visualVibe: e.target.value }))}
                placeholder="e.g. Warm tungsten rim light, dark obsidian frames, crisp B-roll proof"
                className="w-full rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-[13px] text-[#F3F5F7] placeholder:text-[#5B6773] focus:border-[#E89D3C] focus:outline-none resize-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">
                Core Offers / Products
              </span>
              <input
                type="text"
                data-testid="brand-dna-offers-input"
                value={brandDraft.coreOffers}
                onChange={(e) => setBrandDraft((p) => ({ ...p, coreOffers: e.target.value }))}
                placeholder="e.g. Creator Studio Membership, Color LUT Pack, 1:1 Advisory"
                className="w-full rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-[13px] text-[#F3F5F7] placeholder:text-[#5B6773] focus:border-[#E89D3C] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">
                Tone of Voice
              </span>
              <input
                type="text"
                data-testid="brand-dna-tone-input"
                value={brandDraft.toneOfVoice}
                onChange={(e) => setBrandDraft((p) => ({ ...p, toneOfVoice: e.target.value }))}
                placeholder="e.g. Direct, calm authority, zero-fluff, tactile specificity"
                className="w-full rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-[13px] text-[#F3F5F7] placeholder:text-[#5B6773] focus:border-[#E89D3C] focus:outline-none"
              />
            </label>

            {onChangePersonalHelperName && (
              <label className="block space-y-1.5 md:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">
                    Personal AI Helper Name
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    Appears in your top Daily Brief pill &amp; AI Agent context
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={24}
                  data-testid="brand-dna-helper-name-input"
                  value={helperNameDraft}
                  onChange={(e) => setHelperNameDraft(e.target.value)}
                  onBlur={() => {
                    onChangePersonalHelperName(helperNameDraft);
                  }}
                  placeholder="e.g. Poppy, Max, Tom, AI"
                  className="w-full sm:max-w-xs rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-[13px] text-[#F3F5F7] placeholder:text-[#5B6773] focus:border-[#E89D3C] focus:outline-none"
                />
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {brandSaveError ? (
              <span className="text-[12px] text-[#FCA5A5]">{brandSaveError}</span>
            ) : brandSavedAt ? (
              <span className="text-[12px] text-[#38B27A]">{brandSavedAt}</span>
            ) : (
              <span className="text-[12px] text-[#8D99A6]">
                Updates persist locally &amp; to cloud sync automatically.
              </span>
            )}
            <button
              type="submit"
              data-testid="save-brand-dna-btn"
              disabled={isSavingBrand}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[#E89D3C] text-[#0B0E11] text-[12px] font-semibold hover:opacity-90 active:scale-[0.97] disabled:opacity-60 cursor-pointer"
            >
              {isSavingBrand ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving…</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Brand DNA</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Top Grid: Niche & VideoRadar Calibration + Account & Preferences */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-[#13181E] border border-[#222B35] rounded-[10px] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#E89D3C]">
                ACTIVE NICHE &amp; INTEREST PROFILE
              </div>
              <h2 className="text-[16px] font-semibold text-[#F3F5F7] mt-1">
                {activeNiche}
              </h2>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onReanalyzeRadarProfile && (
                <button
                  type="button"
                  data-testid="profile-reanalyze-btn"
                  disabled={reanalyzing}
                  onClick={() => void handleReanalyze()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#123138] border border-[#1D4D57] hover:border-[#E89D3C] text-[12px] font-medium text-[#F3F5F7] active:scale-[0.97] cursor-pointer disabled:opacity-50"
                >
                  {reanalyzing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E89D3C]" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-[#38B27A]" />
                  )}
                  <span>Re-analyze Profile &amp; Interests</span>
                </button>
              )}
              <button
                type="button"
                onClick={onRecalibrateProfile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#E89D3C] text-[12px] font-medium text-[#C2CBD4] active:scale-[0.97] cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Recalibrate</span>
              </button>
            </div>
          </div>

          {interestTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {interestTags.map((tag: string) => (
                <span
                  key={tag}
                  className="px-2.5 py-1 rounded-[6px] bg-[#0B0E11] border border-[#222B35] font-mono text-[11px] text-[#C2CBD4]"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}

          {creatorProfile?.radarProfile?.voiceSummary && (
            <p className="text-[13px] leading-[1.5] text-[#8D99A6] bg-[#0B0E11] border border-[#222B35] rounded-[6px] p-3">
              {creatorProfile.radarProfile.voiceSummary}
            </p>
          )}

          {reanalyzeNote && (
            <div className="text-[12px] font-mono text-[#38B27A] bg-[#123138]/50 border border-[#1D4D57] rounded-[6px] px-3 py-2">
              {reanalyzeNote}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-[#13181E] border border-[#222B35] rounded-[10px] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">
              ACCOUNT &amp; LANGUAGE
            </div>

            {user ? (
              <div className="flex items-center justify-between gap-3 bg-[#0B0E11] border border-[#222B35] rounded-[6px] p-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[#F3F5F7] truncate">
                    {user.displayName || user.email || 'Signed-in Creator'}
                  </div>
                  <div className="text-[11px] font-mono text-[#8D99A6] truncate">
                    {user.email || 'Cloud sync enabled'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[#222B35] text-[12px] text-[#C2CBD4] hover:text-[#F3F5F7] hover:border-[#E04F4F] active:scale-[0.97] cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <div className="bg-[#0B0E11] border border-[#222B35] rounded-[6px] p-3 space-y-2.5">
                <div className="text-[12px] text-[#C2CBD4]">
                  {isGuestSession
                    ? 'Temporary Guest Sandbox active. Sign in with Google to save permanently across devices.'
                    : 'Not signed in to cloud sync.'}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={() => void onSignIn()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#E89D3C] text-[#0B0E11] text-[12px] font-semibold active:scale-[0.97] cursor-pointer disabled:opacity-50"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{isSigningIn ? 'Signing in...' : 'Sign In with Google'}</span>
                  </button>
                  {isGuestSession && (
                    <button
                      type="button"
                      onClick={() => void onExitGuest()}
                      className="px-3 py-1.5 rounded-[6px] border border-[#222B35] text-[12px] text-[#8D99A6] hover:text-[#F3F5F7] active:scale-[0.97] cursor-pointer"
                    >
                      Exit Guest Session
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#222B35]">
            <div className="flex items-center gap-2 text-[13px] text-[#D6DEE6]">
              <Globe className="w-4 h-4 text-[#E89D3C]" />
              <span>Workspace Language</span>
            </div>
            <div className="inline-flex items-center bg-[#0B0E11] border border-[#222B35] rounded-[6px] p-0.5">
              {supportedLanguages.map((langOpt) => (
                <button
                  key={langOpt.code}
                  type="button"
                  onClick={() => setLanguage(langOpt.code)}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded-[4px] active:scale-[0.97] cursor-pointer ${
                    language === langOpt.code
                      ? 'bg-[#E89D3C] text-[#0B0E11] font-semibold'
                      : 'text-[#8D99A6] hover:text-[#F3F5F7]'
                  }`}
                >
                  {langOpt.shortLabel}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Embedded Voice DNA & Creator Memory Editor */}
      <section className="bg-[#13181E] border border-[#222B35] rounded-[10px] p-5">
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-[#222B35]">
          <Sparkles className="w-4 h-4 text-[#E89D3C]" />
          <h2 className="font-label text-[14px] font-bold uppercase tracking-[0.06em] text-[#F3F5F7]">
            VOICE DNA &amp; CREATOR MEMORY
          </h2>
        </div>
        <VoiceDnaSettingsTab
          voiceDna={voiceDna}
          onUpdateVoiceDna={onUpdateVoiceDna}
          creatorNiche={creatorProfile?.niche}
          creatorMemory={creatorMemory}
          onUpdateCreatorMemory={onUpdateCreatorMemory}
        />
      </section>
    </main>
  );
};
