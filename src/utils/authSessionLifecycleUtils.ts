import { hasResolvedOnboarding, type CreatorProfile } from './onboardingUtils';

export type AuthEventAction =
  | 'bootstrap'
  | 'silent-refresh'
  | 'user-changed'
  | 'signed-out';

export interface AuthTransitionInput {
  event: string;
  hasBootstrapped: boolean;
  prevUserId: string | null;
  nextUserId: string | null;
  prevEmailVerified?: boolean;
  nextEmailVerified?: boolean;
}

/**
 * Classifies incoming Supabase Auth / cross-tab session events so silent token
 * refreshes and duplicate tab-focus `SIGNED_IN` events NEVER trigger workspace
 * remounts, loading flashes, or state resets, while genuine sign-outs and
 * account switches still isolate per-user state cleanly.
 */
export function classifyAuthTransition(input: AuthTransitionInput): AuthEventAction {
  const {
    event,
    hasBootstrapped,
    prevUserId,
    nextUserId,
    prevEmailVerified = false,
    nextEmailVerified = false,
  } = input;

  if (!hasBootstrapped) {
    return 'bootstrap';
  }

  if (event === 'SIGNED_OUT') {
    return prevUserId !== null ? 'signed-out' : 'silent-refresh';
  }

  // Supabase frequently re-emits TOKEN_REFRESHED and INITIAL_SESSION on tab focus
  // or iPhone unlock. For the same user (or transient null refresh blips), keep
  // active workspace state completely untouched.
  if (event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') {
    if (nextUserId === prevUserId) {
      return 'silent-refresh';
    }
    if (nextUserId !== null && nextUserId !== prevUserId) {
      return 'user-changed';
    }
    return 'silent-refresh';
  }

  // Supabase v2 also re-emits SIGNED_IN when a tab regains focus after sleep.
  if (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'STORAGE_SYNC') {
    if (nextUserId === prevUserId) {
      if (nextUserId !== null && !prevEmailVerified && nextEmailVerified) {
        return 'user-changed';
      }
      return 'silent-refresh';
    }
    if (nextUserId !== null) {
      return 'user-changed';
    }
    // Only treat cross-tab storage clearing as a sign-out if a user was signed in
    if (event === 'STORAGE_SYNC' && prevUserId !== null) {
      return 'signed-out';
    }
    return 'silent-refresh';
  }

  if (nextUserId === prevUserId) {
    return 'silent-refresh';
  }
  if (nextUserId === null && prevUserId !== null) {
    return 'signed-out';
  }
  return 'user-changed';
}

/**
 * Ensures a background Cloud Sync reconnect or empty snapshot never wipes an
 * already-resolved in-memory creator calibration profile for the same user
 * (which would otherwise unmount WorkspaceShell and flash Onboarding).
 */
export function shouldPreserveInMemoryCreatorProfile(
  currentProfile: CreatorProfile | null | undefined,
  incomingMergedProfile: CreatorProfile | null | undefined,
  currentUserId: string | null | undefined
): boolean {
  if (incomingMergedProfile) return false;
  if (!currentProfile || !hasResolvedOnboarding(currentProfile)) return false;
  if (!currentUserId) return true;
  const profileOwnerUid = currentProfile.calibratedByUid || currentProfile.userUid;
  return !profileOwnerUid || profileOwnerUid === currentUserId;
}
