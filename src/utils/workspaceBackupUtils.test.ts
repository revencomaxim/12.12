import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countTotalWorkspaceBackupItems,
  createWorkspaceBackupEnvelope,
  parseWorkspaceBackupEnvelope,
} from './workspaceBackupUtils';

test('createWorkspaceBackupEnvelope and parseWorkspaceBackupEnvelope round-trip all workspace state cleanly', () => {
  const envelope = createWorkspaceBackupEnvelope(
    {
      scripts: [
        {
          id: 'sc-1',
          dayNumber: 1,
          seriesTotal: 30,
          title: 'Morning Gym Hook',
          subtitle: '24fps rule',
          category: 'Filmmaking',
          targetLength: '~40s',
          goal: 'Teach shutter angle',
          studioSetup: { framingAndLighting: 'Moody', bRollNeeded: 'Gym pans' },
          timeline: [],
          caption: 'Caption',
          source: 'custom',
          createdAt: '2026-12-03T10:00:00.000Z',
          updatedAt: '2026-12-03T11:00:00.000Z',
        },
      ],
      styles: [],
      brainstorms: [],
      chats: [],
      tracks: [
        {
          id: 'tr-1',
          title: 'Track 1',
          prompt: 'Darkroom synth',
          model: 'gemini-4-hydrogen',
          mood: 'Moody',
          lyrics: '',
          audioDataUrl: 'data:audio/wav;base64,HUGE_AUDIO',
          createdAt: '2026-12-03T10:00:00.000Z',
        },
      ],
      analyses: [],
      notes: [
        {
          id: 'note-1',
          title: 'Spark Idea',
          content: 'Shoot slow pan across dumbbell rack',
          category: 'b-roll',
          status: 'inbox',
          priority: 'important',
          pinned: false,
          remindAt: null,
          snoozeCount: 0,
          createdAt: '2026-12-03T10:00:00.000Z',
          updatedAt: '2026-12-03T10:00:00.000Z',
        },
      ],
      calendarTasks: [],
      carouselDecks: [],
      carouselBlueprints: [],
      carouselStyleRefs: [],
      focusSprints: [],
      scriptLearnings: [],
      productionBoards: [],
      sceneLocations: [],
      scenePlans: [],
      aiBoardBrands: [],
      aiBoards: [],
      aiBoardFolders: [],
      aiBoardVault: [],
      productionSettings: {
        videosDone: 5,
        videoGoalTarget: 30,
        seriesModeEnabled: true,
        seriesTotal: 30,
      },
      exportHistory: [],
      lastActivity: null,
    },
    '2026-12-03T11:30:00.000Z'
  );

  assert.equal(envelope.app, 'mr-studio');
  assert.equal(envelope.itemCounts.scripts, 1);
  assert.equal(envelope.itemCounts.notes, 1);
  // Stripped large inline track audio blob cleanly
  assert.equal(envelope.data.tracks[0]?.audioDataUrl, undefined);

  const parsed = parseWorkspaceBackupEnvelope(JSON.stringify(envelope));
  assert.equal(parsed.data.scripts[0]?.title, 'Morning Gym Hook');
  assert.equal(parsed.data.notes[0]?.title, 'Spark Idea');
  assert.equal(parsed.data.productionSettings.videosDone, 5);
  assert.equal(countTotalWorkspaceBackupItems(parsed.data), 3);
});

test('parseWorkspaceBackupEnvelope throws clear error for invalid JSON or wrong app format', () => {
  assert.throws(() => parseWorkspaceBackupEnvelope('not json'), /not valid JSON/i);
  assert.throws(
    () => parseWorkspaceBackupEnvelope(JSON.stringify({ app: 'other', data: {} })),
    /valid YouTuMax workspace backup/i
  );
});
