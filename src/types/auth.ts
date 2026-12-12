export interface AuthUser {
  uid: string;
  id: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isAnonymous?: boolean;
  provider?: string | null;
  getIdToken?: (forceRefresh?: boolean) => Promise<string>;
}
