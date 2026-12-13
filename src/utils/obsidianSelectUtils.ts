export interface ObsidianSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  disabled?: boolean;
  group?: string;
}

export interface ObsidianSelectPartitionedGroup {
  groupLabel: string | null;
  items: Array<{
    option: ObsidianSelectOption;
    flatIndex: number;
  }>;
}

export interface ObsidianSelectCoords {
  left: number;
  top?: number;
  bottom?: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export function partitionObsidianSelectOptions(
  options: ObsidianSelectOption[]
): ObsidianSelectPartitionedGroup[] {
  const groups: ObsidianSelectPartitionedGroup[] = [];
  const groupIndexByName = new Map<string, number>();

  options.forEach((option, flatIndex) => {
    const groupName = option.group?.trim() || null;
    if (!groupName) {
      const last = groups[groups.length - 1];
      if (last && last.groupLabel === null) {
        last.items.push({ option, flatIndex });
      } else {
        groups.push({ groupLabel: null, items: [{ option, flatIndex }] });
      }
      return;
    }

    const existingIdx = groupIndexByName.get(groupName);
    if (existingIdx !== undefined) {
      groups[existingIdx].items.push({ option, flatIndex });
    } else {
      groupIndexByName.set(groupName, groups.length);
      groups.push({ groupLabel: groupName, items: [{ option, flatIndex }] });
    }
  });

  return groups;
}

export function getNextEnabledOptionIndex(
  options: ObsidianSelectOption[],
  currentIndex: number,
  direction: 1 | -1
): number {
  if (options.length === 0) return -1;
  const enabledCount = options.filter((o) => !o.disabled).length;
  if (enabledCount === 0) return -1;

  let idx = currentIndex;
  for (let step = 0; step < options.length; step++) {
    idx = (idx + direction + options.length) % options.length;
    if (!options[idx]?.disabled) {
      return idx;
    }
  }
  return -1;
}

export function computeObsidianSelectPosition(
  triggerRect: { left: number; top: number; bottom: number; width: number },
  viewportWidth: number,
  viewportHeight: number
): ObsidianSelectCoords {
  const safeVw = Math.max(320, viewportWidth);
  const safeVh = Math.max(240, viewportHeight);
  const triggerWidth = Math.max(0, Math.round(triggerRect.width));
  const minWidth = Math.min(safeVw - 24, triggerWidth);
  const desiredMaxWidth = Math.min(safeVw - 24, Math.max(triggerWidth, 320));

  const left = Math.max(
    12,
    Math.min(Math.round(triggerRect.left), safeVw - minWidth - 12)
  );
  const maxWidth = Math.max(minWidth, Math.min(desiredMaxWidth, safeVw - left - 12));

  const spaceBelow = safeVh - triggerRect.bottom;
  const spaceAbove = triggerRect.top;
  const flipUp = spaceBelow < 220 && spaceAbove > 220;

  if (flipUp) {
    return {
      left,
      bottom: Math.round(safeVh - triggerRect.top + 6),
      minWidth,
      maxWidth,
      maxHeight: Math.min(256, Math.max(120, Math.round(spaceAbove - 18))),
      placement: 'top',
    };
  }

  return {
    left,
    top: Math.round(Math.min(safeVh - 120, triggerRect.bottom + 6)),
    minWidth,
    maxWidth,
    maxHeight: Math.min(256, Math.max(120, Math.round(spaceBelow - 18))),
    placement: 'bottom',
  };
}
