export type VaultHookCategory =
  | 'Speed-Teach & Compressed Value'
  | 'Proof-First & Instant Visual Payoff'
  | 'Contrarian & Myth-Breaking'
  | 'Curiosity Gap & Open Loop'
  | 'Storytelling & In-Media-Res'
  | 'Mistake-Fix & Negative Frame'
  | 'Experiment, Challenge & Empirical Test'
  | 'Blueprint, System & Repeatable Framework'
  | 'Identity, Audience Callout & Relatable Truth'
  | 'Cinematic, Visual & Silent Pattern Interrupts';

export const VAULT_HOOK_CATEGORIES: readonly VaultHookCategory[] = [
  'Speed-Teach & Compressed Value',
  'Proof-First & Instant Visual Payoff',
  'Contrarian & Myth-Breaking',
  'Curiosity Gap & Open Loop',
  'Storytelling & In-Media-Res',
  'Mistake-Fix & Negative Frame',
  'Experiment, Challenge & Empirical Test',
  'Blueprint, System & Repeatable Framework',
  'Identity, Audience Callout & Relatable Truth',
  'Cinematic, Visual & Silent Pattern Interrupts',
] as const;
