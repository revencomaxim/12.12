import { db, isCloudSqlConfigured, withTransientDbRetry } from './index.ts';
import { users } from './schema.ts';
import { isSupabaseStudioConfigured, sbGetOrCreateUser } from './supabaseStudioStore.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName = '',
  photoUrl = ''
) {
  try {
    const cleanUid = uid.trim().slice(0, 128);
    const cleanEmail = (email || `${cleanUid}@users.local`).trim().slice(0, 320);
    const cleanName = displayName.trim().slice(0, 160);
    const cleanPhoto = photoUrl.trim().slice(0, 1024);

    if (!isCloudSqlConfigured()) {
      if (isSupabaseStudioConfigured()) {
        return await sbGetOrCreateUser(cleanUid, cleanEmail, cleanName, cleanPhoto);
      }
      return {
        uid: cleanUid,
        email: cleanEmail,
        displayName: cleanName,
        photoUrl: cleanPhoto,
        updatedAt: new Date(),
      };
    }

    const result = await withTransientDbRetry(
      () =>
        db
          .insert(users)
          .values({
            uid: cleanUid,
            email: cleanEmail,
            displayName: cleanName,
            photoUrl: cleanPhoto,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: {
              email: cleanEmail,
              displayName: cleanName,
              photoUrl: cleanPhoto,
              updatedAt: new Date(),
            },
          })
          .returning(),
      'getOrCreateUser'
    );

    return result[0];
  } catch (error) {
    console.error('Failed to upsert cloud sync user:', error);
    throw new Error('Could not synchronize user profile. Please try again later.', {
      cause: error,
    });
  }
}
