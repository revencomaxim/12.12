import React, { useState } from 'react';
import {
  BookOpen,
  Check,
  ExternalLink,
  Flame,
  GraduationCap,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { AiCustomSkill, BrandProfile } from '../types/aiBoard';
import { aiFetch } from '../utils/aiClientUtils';
import { sanitizeCustomSkillForCloud } from '../utils/aiBoardUtils';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';

interface AiSkillTrainerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeBrand?: BrandProfile | null;
  skills: AiCustomSkill[];
  activeSkillId: string | null;
  onSaveAndActivateSkill: (skill: AiCustomSkill) => void;
  onSelectSkill: (skillId: string | null) => void;
  onDeleteSkill: (skillId: string) => void;
}

const STARTER_SKILL_PRESETS: Array<{
  id: string;
  label: string;
  title: string;
  brief: string;
}> = [
  {
    id: 'storyteller-cinematic',
    label: 'Cinematic Storyteller & Voice',
    title: 'Cinematic Voice Storyteller',
    brief:
      "Your today's skill is to be a professional master storyteller combining cinematic visual scenes, atmospheric pacing, J-cut/L-cut audio transitions, vocal cadence & whisper/proximity dynamics, and psychological tension so every piece feels like a short A24 / Netflix documentary film.",
  },
  {
    id: 'behavioral-psych',
    label: 'Behavioral Psychology Director',
    title: 'Behavioral Psychology Director',
    brief:
      'Act as an elite behavioral psychologist and visual neuro-storyteller. Combine cognitive biases (curiosity gaps, Zeigarnik open loops, spotlight effect, loss aversion) with moody visual framing and subtext.',
  },
  {
    id: 'conversion-funnel',
    label: 'DM Funnel & Direct Response',
    title: 'High-Trust DM Funnel Architect',
    brief:
      'Master value-first educational storytelling that naturally transitions into high-intent keyword comment DM triggers without ever sounding salesy or generic.',
  },
  {
    id: 'sound-design-editor',
    label: 'Rhythm & Sound Design Editor',
    title: 'Sensory Sound & Cut Architect',
    brief:
      'Master retention editing through acoustic contrast, room-tone drops, pre-lap foley, visual match cuts, and 2-4 second micro-pattern interrupts.',
  },
];

export const AiSkillTrainerModal: React.FC<AiSkillTrainerModalProps> = ({
  isOpen,
  onClose,
  activeBrand,
  skills,
  activeSkillId,
  onSaveAndActivateSkill,
  onSelectSkill,
  onDeleteSkill,
}) => {
  const [skillName, setSkillName] = useState('');
  const [brief, setBrief] = useState('');
  const [referenceUrlsText, setReferenceUrlsText] = useState('');
  const [scope, setScope] = useState<'today' | 'always'>('today');
  const [isResearching, setIsResearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewSkill, setPreviewSkill] = useState<AiCustomSkill | null>(null);

  if (!isOpen) return null;

  const inspectedSkill =
    previewSkill || skills.find((s) => s.id === activeSkillId) || skills[0] || null;

  const handleApplyStarter = (preset: (typeof STARTER_SKILL_PRESETS)[number]) => {
    setSkillName(preset.title);
    setBrief(preset.brief);
    setErrorMsg(null);
  };

  const handleResearchAndTrain = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBrief = brief.trim();
    if (!cleanBrief || isResearching) return;

    setIsResearching(true);
    setErrorMsg(null);

    try {
      const urls = referenceUrlsText
        .split(/[\s,\n]+/)
        .map((u) => u.trim())
        .filter((u) => /^https?:\/\//i.test(u));

      const resp = await aiFetch('/api/agent/research-skill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillName: skillName.trim() || undefined,
          brief: cleanBrief,
          referenceUrls: urls,
          scope,
          brandName: activeBrand?.name || 'My Workspace',
          brandVoice: activeBrand
            ? `${activeBrand.voiceSummary || ''} ${activeBrand.speakingStyle || ''}`.trim()
            : '',
        }),
      });

      const data = (await resp.json()) as {
        skill?: Partial<AiCustomSkill>;
        error?: string;
      };

      if (!resp.ok || !data.skill) {
        throw new Error(data.error || 'Skill research failed. Try again.');
      }

      const trained = sanitizeCustomSkillForCloud(data.skill);
      setPreviewSkill(trained);
      onSaveAndActivateSkill(trained);
      setSkillName('');
      setBrief('');
      setReferenceUrlsText('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to research and train skill right now.'
      );
    } finally {
      setIsResearching(false);
    }
  };

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="ai-skill-trainer-modal" onForceClose={onClose} lockScroll>
    <div
      data-testid="ai-skill-trainer-modal"
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/75 backdrop-blur-sm p-4`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90dvh] rounded-2xl border flex flex-col overflow-hidden shadow-2xl"
        style={{
          backgroundColor: 'var(--ab-surface, #11141B)',
          borderColor: 'var(--ab-border, #222633)',
          color: 'var(--ab-text, #F3F4F6)',
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{
            borderColor: 'var(--ab-border, #222633)',
            backgroundColor: 'var(--ab-surface-elevated, #151923)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--ab-accent-soft, rgba(139, 92, 246,0.16))',
                color: 'var(--ab-accent, #8b5cf6)',
              }}
            >
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold truncate">
                  AI Specialist Skill Trainer &amp; Deep Research Lab
                </h2>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-md border border-violet-500/40 bg-violet-500/10 text-violet-400">
                  Live Web Grounded
                </span>
              </div>
              <p className="text-xs truncate" style={{ color: 'var(--ab-muted, #94A3B8)' }}>
                Tell the AI its mission for today — it researches live sources across the web and compiles an expert Mastery Playbook.
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close Skill Trainer"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--ab-muted, #94A3B8)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Left = Train New Skill, Right = Trained Skills Library & Playbook Inspector */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Left Column: Brief + Live Research Trigger */}
          <form
            onSubmit={handleResearchAndTrain}
            className="lg:col-span-6 p-5 border-b lg:border-b-0 lg:border-r space-y-4 overflow-y-auto"
            style={{ borderColor: 'var(--ab-border, #222633)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono uppercase tracking-wider text-violet-400 flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5" />
                1. Define Today&apos;s Specialist Skill
              </span>
              <div className="inline-flex rounded-lg border p-0.5 text-[11px]" style={{ borderColor: 'var(--ab-border, #222633)' }}>
                <button
                  type="button"
                  onClick={() => setScope('today')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    scope === 'today' ? 'bg-[#ffffff] text-slate-950' : 'text-[var(--ab-muted)]'
                  }`}
                >
                  Today&apos;s Skill
                </button>
                <button
                  type="button"
                  onClick={() => setScope('always')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    scope === 'always' ? 'bg-[#ffffff] text-slate-950' : 'text-[var(--ab-muted)]'
                  }`}
                >
                  Permanent Skill
                </button>
              </div>
            </div>

            {/* 1-Click Starter Blueprints */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium" style={{ color: 'var(--ab-muted, #94A3B8)' }}>
                Quick-fill example missions:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_SKILL_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`skill-preset-${preset.id}`}
                    onClick={() => handleApplyStarter(preset)}
                    className="px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors hover:border-violet-400 cursor-pointer"
                    style={{
                      borderColor: 'var(--ab-border, #222633)',
                      backgroundColor: 'var(--ab-surface-elevated, #151923)',
                    }}
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Specialist Title (optional)
              </label>
              <input
                data-testid="skill-trainer-name-input"
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
                placeholder="e.g. Cinematic Voice Storyteller"
                className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none focus:border-violet-400"
                style={{
                  borderColor: 'var(--ab-border, #222633)',
                  backgroundColor: 'var(--ab-surface-subtle, #0D1016)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                What should the AI research, master, and act as?
              </label>
              <textarea
                data-testid="skill-trainer-brief-input"
                rows={5}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder='e.g. "Your today&apos;s skill is to be a professional storyteller combining cinematic scenes, vocal pacing, J-cuts, and psychological hooks so we can build something crazy..."'
                className="w-full rounded-xl border px-3 py-2.5 text-xs leading-relaxed focus:outline-none focus:border-violet-400 resize-none"
                style={{
                  borderColor: 'var(--ab-border, #222633)',
                  backgroundColor: 'var(--ab-surface-subtle, #0D1016)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Reference URLs / Articles / Videos to study (optional)
              </label>
              <input
                value={referenceUrlsText}
                onChange={(e) => setReferenceUrlsText(e.target.value)}
                placeholder="Paste any https:// links separated by spaces or commas..."
                className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none focus:border-violet-400"
                style={{
                  borderColor: 'var(--ab-border, #222633)',
                  backgroundColor: 'var(--ab-surface-subtle, #0D1016)',
                }}
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              data-testid="skill-trainer-submit-btn"
              disabled={isResearching || !brief.trim()}
              className="w-full py-2.5 px-4 rounded-xl font-semibold text-xs text-white flex items-center justify-center gap-2 shadow-lg disabled:opacity-40 cursor-pointer"
              style={{ backgroundColor: 'var(--ab-accent, #8b5cf6)' }}
            >
              {isResearching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Researching live web &amp; compiling specialist mastery...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Research &amp; Train Specialist Skill</span>
                </>
              )}
            </button>
          </form>

          {/* Right Column: Trained Skills Switcher + Active Playbook Breakdown */}
          <div className="lg:col-span-6 p-5 flex flex-col gap-4 overflow-y-auto">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5" />
                  2. Active &amp; Saved Specialist Skills ({skills.length})
                </span>
                {activeSkillId && (
                  <button
                    type="button"
                    onClick={() => onSelectSkill(null)}
                    className="text-[11px] text-violet-400 hover:underline cursor-pointer"
                  >
                    Deactivate Skill
                  </button>
                )}
              </div>

              {skills.length === 0 ? (
                <div
                  className="rounded-xl border p-4 text-xs text-center space-y-1"
                  style={{
                    borderColor: 'var(--ab-border, #222633)',
                    backgroundColor: 'var(--ab-surface-subtle, #0D1016)',
                    color: 'var(--ab-muted, #94A3B8)',
                  }}
                >
                  <p className="font-semibold text-[var(--ab-text)]">No custom skills trained yet</p>
                  <p>
                    Pick a quick-fill mission on the left or describe your own specialist role and click Research &amp; Train.
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {skills.map((sk) => {
                    const isSelected = sk.id === activeSkillId;
                    return (
                      <div
                        key={sk.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs transition-colors ${
                          isSelected
                            ? 'border-violet-400 bg-violet-500/15 text-violet-300 font-semibold'
                            : 'border-[var(--ab-border)] bg-[var(--ab-surface-elevated)] text-[var(--ab-text)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewSkill(sk);
                            onSelectSkill(isSelected ? null : sk.id);
                          }}
                          className="flex items-center gap-1.5 cursor-pointer text-left"
                        >
                          {isSelected ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <Flame className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                          )}
                          <span className="truncate max-w-[170px]">{sk.name}</span>
                          {sk.scope === 'today' && (
                            <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300">
                              Today
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          title="Delete skill"
                          onClick={() => {
                            if (previewSkill?.id === sk.id) setPreviewSkill(null);
                            onDeleteSkill(sk.id);
                          }}
                          className="p-0.5 text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Playbook Inspector */}
            {inspectedSkill && (
              <div
                data-testid="trained-skill-playbook"
                className="rounded-xl border p-4 space-y-3 text-xs"
                style={{
                  borderColor: 'var(--ab-border, #222633)',
                  backgroundColor: 'var(--ab-surface-subtle, #0D1016)',
                }}
              >
                <div className="flex items-start justify-between gap-2 border-b pb-2.5" style={{ borderColor: 'var(--ab-border, #222633)' }}>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-violet-400">{inspectedSkill.name}</h3>
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                        {inspectedSkill.id === activeSkillId ? 'Active in AI' : 'Trained'}
                      </span>
                    </div>
                    {inspectedSkill.tagline && (
                      <p className="text-[11px] mt-0.5" style={{ color: 'var(--ab-muted, #94A3B8)' }}>
                        {inspectedSkill.tagline}
                      </p>
                    )}
                  </div>
                  {inspectedSkill.id !== activeSkillId && (
                    <button
                      type="button"
                      onClick={() => onSelectSkill(inspectedSkill.id)}
                      className="px-2.5 py-1 rounded-lg bg-[#ffffff] text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
                    >
                      Activate Skill
                    </button>
                  )}
                </div>

                {inspectedSkill.researchSummary && (
                  <div>
                    <div className="text-[10px] font-mono uppercase text-violet-400 mb-1">
                      Researched Mastery Doctrine
                    </div>
                    <p className="text-[11px] leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--ab-text, #E2E8F0)' }}>
                      {inspectedSkill.researchSummary}
                    </p>
                  </div>
                )}

                {inspectedSkill.corePrinciples.length > 0 && (
                  <div>
                    <div className="text-[10px] font-mono uppercase text-emerald-400 mb-1">
                      Non-Negotiable Expert Principles ({inspectedSkill.corePrinciples.length})
                    </div>
                    <ul className="space-y-1 text-[11px]">
                      {inspectedSkill.corePrinciples.map((p, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="text-violet-400 font-bold">{idx + 1}.</span>
                          <span>{p}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {inspectedSkill.frameworks.length > 0 && (
                  <div>
                    <div className="text-[10px] font-mono uppercase text-cyan-400 mb-1">
                      Tactical Execution Frameworks
                    </div>
                    <div className="space-y-1.5">
                      {inspectedSkill.frameworks.map((fw, fIdx) => (
                        <div
                          key={fIdx}
                          className="rounded-lg border p-2"
                          style={{
                            borderColor: 'var(--ab-border, #222633)',
                            backgroundColor: 'var(--ab-surface, #11141B)',
                          }}
                        >
                          <div className="font-semibold text-violet-300 text-[11px]">{fw.title}</div>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--ab-muted, #94A3B8)' }}>
                            {fw.steps.join(' → ')}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {inspectedSkill.signatureTechniques.length > 0 && (
                  <div>
                    <div className="text-[10px] font-mono uppercase text-purple-400 mb-1">
                      Signature Craft Moves
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {inspectedSkill.signatureTechniques.map((tech, tIdx) => (
                        <span
                          key={tIdx}
                          className="px-2 py-0.5 rounded-md border text-[10px]"
                          style={{
                            borderColor: 'var(--ab-border, #222633)',
                            backgroundColor: 'var(--ab-surface-elevated, #151923)',
                          }}
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {inspectedSkill.citations && inspectedSkill.citations.length > 0 && (
                  <div>
                    <div className="text-[10px] font-mono uppercase text-[var(--ab-muted)] mb-1">
                      Live Web Research Sources ({inspectedSkill.citations.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {inspectedSkill.citations.map((cit, cIdx) => (
                        <a
                          key={cIdx}
                          href={cit.uri}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] hover:border-violet-400"
                          style={{
                            borderColor: 'var(--ab-border, #222633)',
                            color: 'var(--ab-muted, #94A3B8)',
                          }}
                        >
                          <span className="truncate max-w-[160px]">{cit.title}</span>
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};
