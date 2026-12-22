import { Router } from 'express';
import type { IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { verifySupabaseToken } from '../lib/supabaseAdmin.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { getOrCreateUser } from '../db/users.ts';
import {
  isCloudSqlConfigured,
  isStudioSyncBackendConfigured,
} from '../db/index.ts';
import {
  deleteStudioMedia,
  deleteStudioRecord,
  getAllUserStudioData,
  getStudioRecord,
  isAllowedStudioCollection,
  upsertStudioMedia,
  upsertStudioRecord,
  upsertWorkspaceSettings,
  type StudioCollectionName,
} from '../db/studioSyncRepo.ts';
import { getUserProfile, upsertUserProfile } from '../db/userProfilesRepo.ts';
import {
  buildDnaRadarPlan,
  triggerBackgroundRadarScout,
} from '../services/radar/index.ts';
import { getSupabaseAdminClient } from '../services/reelsDatabaseService.ts';
import { invalidateBrainCache } from '../../server/creatorBrain.ts';

interface ConnectedSyncSocket {
  ws: WebSocket;
  uid: string | null;
  clientId: string;
}

const syncSocketsByUid = new Map<string, Set<ConnectedSyncSocket>>();

function registerSyncSocket(uid: string, entry: ConnectedSyncSocket) {
  let set = syncSocketsByUid.get(uid);
  if (!set) {
    set = new Set();
    syncSocketsByUid.set(uid, set);
  }
  set.add(entry);
}

function unregisterSyncSocket(entry: ConnectedSyncSocket) {
  if (!entry.uid) return;
  const set = syncSocketsByUid.get(entry.uid);
  if (!set) return;
  set.delete(entry);
  if (set.size === 0) {
    syncSocketsByUid.delete(entry.uid);
  }
}

export function broadcastToUserDevices(
  uid: string,
  originClientId: string | undefined,
  event: Record<string, unknown>
) {
  const set = syncSocketsByUid.get(uid);
  if (!set || set.size === 0) return;
  const serialized = JSON.stringify({
    ...event,
    originClientId: originClientId || '',
    serverTimestamp: new Date().toISOString(),
  });
  for (const peer of set) {
    if (originClientId && peer.clientId === originClientId) continue;
    if (peer.ws.readyState === peer.ws.OPEN) {
      try {
        peer.ws.send(serialized);
      } catch {
        // ignore closed peer error
      }
    }
  }
}

export function createStudioSyncRouter() {
  const router = Router();

  router.use((_req, res, next) => {
    if (!isStudioSyncBackendConfigured()) {
      return res.status(503).json({
        error: 'Cloud sync database is not configured on this server.',
      });
    }
    next();
  });

  router.use(requireAuth);

  // Sync authenticated Supabase user into PostgreSQL `users` table
  router.post('/auth-sync', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const dbUser = await getOrCreateUser(
        user.uid,
        user.email || `${user.uid}@users.local`,
        typeof user.name === 'string' ? user.name : '',
        typeof user.picture === 'string' ? user.picture : ''
      );
      return res.json({
        ok: true,
        uid: dbUser.uid,
        email: dbUser.email,
      });
    } catch (err) {
      console.error('auth-sync error:', err);
      return res.status(500).json({ error: 'Failed to synchronize user account.' });
    }
  });

  // Load full workspace snapshot for authenticated user
  router.get('/bootstrap', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      await getOrCreateUser(
        user.uid,
        user.email || `${user.uid}@users.local`,
        typeof user.name === 'string' ? user.name : '',
        typeof user.picture === 'string' ? user.picture : ''
      );
      const snapshot = await getAllUserStudioData(user.uid);
      return res.json({
        ok: true,
        backend: isCloudSqlConfigured() ? 'cloudsql' : 'supabase',
        ...snapshot,
      });
    } catch (err) {
      console.error('bootstrap error:', err);
      return res.status(500).json({ error: 'Failed to load workspace data from cloud sync.' });
    }
  });

  // Fetch a single studio collection record (e.g., Stage 3 visualProjects cross-device sync)
  router.get('/records/:collection/:recordId', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const { collection, recordId } = req.params;
      if (!isAllowedStudioCollection(collection)) {
        return res.status(400).json({ error: 'Unsupported studio collection.' });
      }
      const payload = await getStudioRecord(user.uid, collection as StudioCollectionName, recordId);
      if (!payload) {
        return res.status(404).json({ ok: false, record: null });
      }
      return res.json({ ok: true, record: payload });
    } catch (err) {
      console.error('record get error:', err);
      return res.status(500).json({ error: 'Failed to load studio item from cloud sync.' });
    }
  });

  // Upsert a single studio collection record
  router.put('/records/:collection/:recordId', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const { collection, recordId } = req.params;
      if (!isAllowedStudioCollection(collection)) {
        return res.status(400).json({ error: 'Unsupported studio collection.' });
      }
      const rawBody = req.body ?? {};
      const payload =
        rawBody && typeof rawBody.payload === 'object' && rawBody.payload !== null
          ? (rawBody.payload as Record<string, unknown>)
          : typeof rawBody === 'object' && rawBody !== null
            ? (rawBody as Record<string, unknown>)
            : null;
      if (!payload || Array.isArray(payload)) {
        return res.status(400).json({ error: 'Record payload must be a JSON object.' });
      }

      const originClientId = req.header('x-studio-client-id') || undefined;
      await getOrCreateUser(
        user.uid,
        user.email || `${user.uid}@users.local`,
        typeof user.name === 'string' ? user.name : '',
        typeof user.picture === 'string' ? user.picture : ''
      );
      const saved = await upsertStudioRecord(
        user.uid,
        collection as StudioCollectionName,
        recordId,
        payload
      );
      if (
        collection === 'scripts' ||
        collection === 'notes' ||
        collection === 'calendarTasks' ||
        collection === 'brandProfiles'
      ) {
        invalidateBrainCache(user.uid);
      }

      broadcastToUserDevices(user.uid, originClientId, {
        type: 'record:upsert',
        collection,
        recordId: saved.recordId,
        payload: { ...payload, id: saved.recordId },
        clientUpdatedAt: saved.clientUpdatedAt,
      });

      return res.json({ ok: true, ...saved });
    } catch (err) {
      console.error('record upsert error:', err);
      return res.status(500).json({ error: 'Failed to save studio item to cloud sync.' });
    }
  });

  // Delete a single studio collection record
  router.delete('/records/:collection/:recordId', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const { collection, recordId } = req.params;
      if (!isAllowedStudioCollection(collection)) {
        return res.status(400).json({ error: 'Unsupported studio collection.' });
      }
      const originClientId = req.header('x-studio-client-id') || undefined;
      await deleteStudioRecord(user.uid, collection as StudioCollectionName, recordId);
      if (
        collection === 'scripts' ||
        collection === 'notes' ||
        collection === 'calendarTasks' ||
        collection === 'brandProfiles'
      ) {
        invalidateBrainCache(user.uid);
      }

      broadcastToUserDevices(user.uid, originClientId, {
        type: 'record:delete',
        collection,
        recordId,
      });

      return res.json({ ok: true });
    } catch (err) {
      console.error('record delete error:', err);
      return res.status(500).json({ error: 'Failed to delete studio item from cloud sync.' });
    }
  });

  // Upsert workspace settings
  router.put('/settings', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const rawBody = req.body ?? {};
      const payload =
        rawBody && typeof rawBody.payload === 'object' && rawBody.payload !== null
          ? (rawBody.payload as Record<string, unknown>)
          : typeof rawBody === 'object' && rawBody !== null
            ? (rawBody as Record<string, unknown>)
            : null;
      if (!payload || Array.isArray(payload)) {
        return res.status(400).json({ error: 'Settings payload must be a JSON object.' });
      }

      const originClientId = req.header('x-studio-client-id') || undefined;
      await getOrCreateUser(
        user.uid,
        user.email || `${user.uid}@users.local`,
        typeof user.name === 'string' ? user.name : '',
        typeof user.picture === 'string' ? user.picture : ''
      );
      const saved = await upsertWorkspaceSettings(user.uid, payload);
      invalidateBrainCache(user.uid);

      broadcastToUserDevices(user.uid, originClientId, {
        type: 'settings:upsert',
        payload: { ...payload, updatedAt: saved.clientUpdatedAt },
        clientUpdatedAt: saved.clientUpdatedAt,
      });

      return res.json({ ok: true, ...saved });
    } catch (err) {
      console.error('settings upsert error:', err);
      return res.status(500).json({ error: 'Failed to save studio settings to cloud sync.' });
    }
  });

  // Fetch normalized creator onboarding profile & compiled AI context
  router.get('/profile', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const profile = await getUserProfile(user.uid);
      return res.json({ ok: true, profile });
    } catch (err) {
      console.error('profile get error:', err);
      return res.status(500).json({ error: 'Failed to load creator profile from cloud sync.' });
    }
  });

  // Upsert normalized creator onboarding profile & compiled AI context
  router.put('/profile', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const rawBody = req.body ?? {};
      const payload =
        rawBody && typeof rawBody.profile === 'object' && rawBody.profile !== null
          ? (rawBody.profile as Record<string, unknown>)
          : typeof rawBody === 'object' && rawBody !== null
            ? (rawBody as Record<string, unknown>)
            : null;
      if (!payload || Array.isArray(payload)) {
        return res.status(400).json({ error: 'Creator profile payload must be a JSON object.' });
      }

      const originClientId = req.header('x-studio-client-id') || undefined;
      const dbUser = await getOrCreateUser(
        user.uid,
        user.email || `${user.uid}@users.local`,
        typeof user.name === 'string' ? user.name : '',
        typeof user.picture === 'string' ? user.picture : ''
      );
      const saved = await upsertUserProfile(user.uid, payload, {
        email: dbUser.email,
        displayName: dbUser.displayName,
      });
      invalidateBrainCache(user.uid);

      broadcastToUserDevices(user.uid, originClientId, {
        type: 'profile:upsert',
        profile: saved,
      });

      // Warm-DB-first: only trigger a background VideoRadar scout on DNA save when
      // the shared niche pool actually has < 18 matching reels in Supabase.
      void (async () => {
        try {
          const nicheLabel = String(saved?.niche || saved?.aiContext?.nicheLabel || '').trim();
          if (!nicheLabel) return;
          const adminClient = getSupabaseAdminClient();
          if (!adminClient) return;
          const plan = buildDnaRadarPlan({
            creatorDna: saved as unknown as Record<string, unknown>,
            primaryNiche: nicheLabel,
            secondaryNiches: saved?.niches || undefined,
            targetAudience:
              saved?.brandIdentity?.targetAudience ||
              saved?.brandVoiceStyle?.targetAudience ||
              undefined,
            targetLanguage:
              typeof (payload as Record<string, unknown>).contentOutputLanguage === 'string'
                ? String((payload as Record<string, unknown>).contentOutputLanguage)
                : undefined,
          });
          if (!Array.isArray(plan.nicheClusters) || plan.nicheClusters.length === 0) return;
          const { count, error } = await adminClient
            .from('global_reels')
            .select('shortcode', { count: 'exact', head: true })
            .overlaps('niche_clusters', plan.nicheClusters)
            .eq('media_unavailable', false);
          if (error) return;
          if ((count ?? 0) >= 18) return;
          triggerBackgroundRadarScout({
            plan,
            scope: 'my_niche',
            formatFilter: 'all',
          });
        } catch {
          // Non-fatal background warm
        }
      })();

      return res.json({ ok: true, profile: saved });
    } catch (err) {
      console.error('profile upsert error:', err);
      return res.status(500).json({ error: 'Failed to save creator profile to cloud sync.' });
    }
  });

  // Batch upsert for one-time migration / backup restore / offline queue flush
  router.post('/batch-upsert', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const { records, settings, media } = (req.body ?? {}) as {
        records?: Array<{
          collection?: string;
          recordId?: string;
          payload?: Record<string, unknown>;
        }>;
        settings?: Record<string, unknown> | null;
        media?: Array<{
          photoId?: string;
          kind?: string;
          fileName?: string;
          mimeType?: string;
          width?: number;
          height?: number;
          byteSize?: number;
          dataUrl?: string;
        }>;
      };

      const originClientId = req.header('x-studio-client-id') || undefined;
      await getOrCreateUser(
        user.uid,
        user.email || `${user.uid}@users.local`,
        typeof user.name === 'string' ? user.name : '',
        typeof user.picture === 'string' ? user.picture : ''
      );

      let savedCount = 0;
      if (Array.isArray(records)) {
        for (const item of records.slice(0, 500)) {
          if (
            !item ||
            !isAllowedStudioCollection(item.collection) ||
            typeof item.recordId !== 'string' ||
            !item.payload ||
            typeof item.payload !== 'object' ||
            Array.isArray(item.payload)
          ) {
            continue;
          }
          await upsertStudioRecord(
            user.uid,
            item.collection,
            item.recordId,
            item.payload
          );
          savedCount++;
        }
      }

      if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
        await upsertWorkspaceSettings(user.uid, settings);
        savedCount++;
      }

      if (Array.isArray(media)) {
        for (const m of media.slice(0, 60)) {
          if (!m || typeof m.photoId !== 'string' || typeof m.dataUrl !== 'string') {
            continue;
          }
          await upsertStudioMedia(user.uid, {
            photoId: m.photoId,
            kind: m.kind,
            fileName: m.fileName || `${m.photoId}.webp`,
            mimeType: m.mimeType || 'image/webp',
            width: Number(m.width) || 1080,
            height: Number(m.height) || 1350,
            byteSize: Number(m.byteSize) || m.dataUrl.length,
            dataUrl: m.dataUrl,
          });
          savedCount++;
        }
      }

      if (savedCount > 0) {
        invalidateBrainCache(user.uid);
        broadcastToUserDevices(user.uid, originClientId, {
          type: 'sync:refresh',
        });
      }

      return res.json({ ok: true, savedCount });
    } catch (err) {
      console.error('batch-upsert error:', err);
      return res.status(500).json({ error: 'Failed to migrate batch records to cloud sync.' });
    }
  });

  // Upload or update stored media asset (images / audio) in cloud studio_media
  router.put('/media/:mediaId', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const { mediaId } = req.params;
      const body = (req.body ?? {}) as {
        kind?: string;
        fileName?: string;
        mimeType?: string;
        width?: number;
        height?: number;
        byteSize?: number;
        dataUrl?: string;
      };
      if (typeof body.dataUrl !== 'string' || !body.dataUrl) {
        return res.status(400).json({ error: 'Missing media dataUrl.' });
      }

      const originClientId = req.header('x-studio-client-id') || undefined;
      await getOrCreateUser(
        user.uid,
        user.email || `${user.uid}@users.local`,
        typeof user.name === 'string' ? user.name : '',
        typeof user.picture === 'string' ? user.picture : ''
      );

      const saved = await upsertStudioMedia(user.uid, {
        photoId: mediaId,
        kind: body.kind,
        fileName: body.fileName || `${mediaId}.webp`,
        mimeType: body.mimeType || 'image/webp',
        width: Number(body.width) || 1080,
        height: Number(body.height) || 1350,
        byteSize: Number(body.byteSize) || body.dataUrl.length,
        dataUrl: body.dataUrl,
      });

      broadcastToUserDevices(user.uid, originClientId, {
        type: 'media:upsert',
        media: saved,
      });

      return res.json({ ok: true, media: saved });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to store media asset.';
      const status =
        msg.includes('Media payload') || msg.includes('10 MB') ? 400 : 500;
      return res.status(status).json({ error: msg });
    }
  });

  // Delete stored media asset
  router.delete('/media/:mediaId', async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const { mediaId } = req.params;
      const originClientId = req.header('x-studio-client-id') || undefined;
      await deleteStudioMedia(user.uid, mediaId);

      broadcastToUserDevices(user.uid, originClientId, {
        type: 'media:delete',
        mediaId,
      });

      return res.json({ ok: true });
    } catch (err) {
      console.error('media delete error:', err);
      return res.status(500).json({ error: 'Failed to delete media asset.' });
    }
  });

  return router;
}

export function createStudioSyncWebSocketServer() {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws: WebSocket, request: IncomingMessage) => {
    let clientId = `client-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      const parsedUrl = new URL(request.url || '/ws/studio-sync', 'http://localhost');
      const rawClientId = parsedUrl.searchParams.get('clientId');
      if (rawClientId && rawClientId.trim()) {
        clientId = rawClientId.trim().slice(0, 96);
      }
    } catch {
      // keep generated clientId
    }

    const entry: ConnectedSyncSocket = { ws, uid: null, clientId };

    const authTimeout = setTimeout(() => {
      if (!entry.uid && ws.readyState === ws.OPEN) {
        ws.close(4001, 'Auth timeout');
      }
    }, 15_000);

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'ping') {
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: 'pong' }));
          }
          return;
        }
        if (msg.type === 'auth' && typeof msg.token === 'string' && msg.token.trim()) {
          const decoded = await verifySupabaseToken(msg.token.trim());
          clearTimeout(authTimeout);
          if (entry.uid && entry.uid !== decoded.uid) {
            unregisterSyncSocket(entry);
          }
          entry.uid = decoded.uid;
          registerSyncSocket(decoded.uid, entry);
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: 'ready', uid: decoded.uid, clientId: entry.clientId }));
          }
        }
      } catch {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ type: 'error', error: 'Invalid sync auth token.' }));
          ws.close(4003, 'Unauthorized');
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      unregisterSyncSocket(entry);
    });
  });

  return {
    handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    },
    close(): Promise<void> {
      return new Promise((resolve) => {
        for (const client of wss.clients) {
          try {
            if (client.readyState === client.OPEN || client.readyState === client.CONNECTING) {
              client.close(1001, 'Server shutting down');
            }
          } catch {
            // ignore close error on broken socket
          }
        }
        wss.close(() => resolve());
      });
    },
  };
}
