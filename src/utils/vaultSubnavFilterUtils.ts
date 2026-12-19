import type { ScriptBlueprint } from '../types/script';
import { isBangerScript } from './vaultUtils';

export type VaultSubnavMode = 'blueprints' | 'hooks' | 'docs' | 'analyzer' | 'dm-inbox';

export interface VaultCategoryOption {
  value: string;
  label: string;
  count?: number;
}

export function getVaultSubnavCategoryOptions(params: {
  mode: VaultSubnavMode;
  referenceScripts: ScriptBlueprint[];
  savedScripts: ScriptBlueprint[];
  hookCategories: readonly string[];
}): VaultCategoryOption[] {
  const { mode, referenceScripts, savedScripts, hookCategories } = params;

  if (mode === 'hooks') {
    return [
      { value: 'All', label: 'All Hook Categories' },
      ...hookCategories.map((category) => ({
        value: category,
        label: category,
      })),
    ];
  }

  if (mode === 'docs') {
    const combined = [...savedScripts, ...referenceScripts];
    const counts = new Map<string, number>();
    for (const script of combined) {
      const cat = (script.category || '').trim();
      if (!cat) continue;
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    return [
      { value: 'All', label: 'All Categories', count: combined.length },
      ...sorted.map(([category, count]) => ({
        value: category,
        label: `${category} (${count})`,
        count,
      })),
    ];
  }

  // Default: Reference Blueprints (and fallback for analyzer / dm-inbox)
  const bangerCount = referenceScripts.filter((s) => isBangerScript(s)).length;
  const counts = new Map<string, number>();
  for (const script of referenceScripts) {
    const cat = (script.category || '').trim();
    if (!cat) continue;
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  const sorted = Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));

  const options: VaultCategoryOption[] = [
    {
      value: 'All',
      label:
        referenceScripts.length > 0
          ? `All Categories (${referenceScripts.length})`
          : 'All Categories',
      count: referenceScripts.length,
    },
  ];

  if (bangerCount > 0) {
    options.push({
      value: 'Banger Winners',
      label: `Banger Winners (${bangerCount})`,
      count: bangerCount,
    });
  }

  for (const [category, count] of sorted) {
    options.push({
      value: category,
      label: `${category} (${count})`,
      count,
    });
  }

  return options;
}

export function filterScriptsByCategoryTag(
  scripts: ScriptBlueprint[],
  categoryTag?: string | null
): ScriptBlueprint[] {
  const normalized = (categoryTag || '').trim();
  if (!normalized || normalized === 'All') return scripts;
  if (normalized === 'Banger Winners') {
    return scripts.filter((s) => isBangerScript(s));
  }
  return scripts.filter((s) => (s.category || '').trim() === normalized);
}

export function resolveVaultCategoryOnModeChange(
  currentCategory: string,
  nextOptions: VaultCategoryOption[]
): string {
  if (!currentCategory || currentCategory === 'All') return 'All';
  return nextOptions.some((opt) => opt.value === currentCategory)
    ? currentCategory
    : 'All';
}
