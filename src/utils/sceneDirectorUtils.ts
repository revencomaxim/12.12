import type {
  CameraMovementKind,
  LightingMoodTheme,
  ProductionBoard,
  SceneLocation,
  ScenePlan,
  SceneShot,
  SceneShotCategory,
  SceneVibeId,
  SceneZone,
  SceneZoneType,
  ScriptBlueprint,
  ShotSizeCode,
  TimelineBeat,
  WorkoutPresetId,
} from '../types/script.ts';
import { LIGHTING_PRESETS, sanitizeProductionBoardForSync } from './storyboardUtils.ts';

export const SCENE_PLAN_SAFE_MAX_BYTES = 740_000;
export const SCENE_LOCATION_SAFE_MAX_BYTES = 240_000;
export const FLOOR_TWO_ELEVATION = 5.2;
export const DEFAULT_GYM_LAYOUT_VERSION = 2;

const LEGACY_GYM_WALKTHROUGH_VIDEO_URL =
  '/assets/aistudio/ScreenRecording_11-27-2026_17-08-24_1_68041b73.mp4';

export const DEFAULT_GYM_WALKTHROUGH_VIDEO_URL = '/assets/gym-walkthrough-ref.mp4';

/**
 * Strips third-party gym brand names or logo mentions so the app, 3D scene,
 * and AI-generated shot lists stay 100% brand-free and distraction-free.
 */
const FORBIDDEN_GYM_BRAND_RE =
  /\b(basic[\s\-]*fit|mcfit|planet\s+fitness|anytime\s+fitness|gold'?s\s+gym|equinox|puregym|fitness\s+first|john\s+reed|virgin\s+active)\b/gi;

export function sanitizeBrandFreeText(input: unknown, maxLen = 600): string {
  if (typeof input !== 'string') return '';
  const cleaned = input
    .replace(FORBIDDEN_GYM_BRAND_RE, 'the gym')
    .replace(/\b(gym\s+logo|brand\s+logo|orange\s+logo|neon\s+logo)\b/gi, 'clean facade')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned.slice(0, maxLen);
}

export interface WorkoutPresetMeta {
  id: WorkoutPresetId;
  label: string;
  shortLabel: string;
  summary: string;
  defaultExercises: string[];
  recommendedZones: string[];
}

export const WORKOUT_PRESETS: WorkoutPresetMeta[] = [
  {
    id: 'push',
    label: 'Push Day',
    shortLabel: 'Push',
    summary: 'Chest, front/side delts & triceps — East dumbbell wall, North machine circuit, West plate-loaded presses & NE ring-light cables.',
    defaultExercises: [
      'Incline Dumbbell Press',
      'Seated Chest Press Machine',
      'Plate-Loaded Chest Press & Smith',
      'Cable Flyes & Crossovers',
      'Lateral Raises (Mirror)',
      'Tricep Rope Pushdowns',
    ],
    recommendedZones: [
      'exterior-facade',
      'turnstile-lobby',
      'lounge-portal',
      'free-weights-mirror',
      'functional-turf',
      'machine-floor',
      'plate-loaded-strength',
      'floor2-recovery-cables',
    ],
  },
  {
    id: 'pull',
    label: 'Pull Day',
    shortLabel: 'Pull',
    summary: 'Back thickness, lats & rear delts — North lat machines, West plate-loaded rows, East heavy dumbbells & Floor 2 cables.',
    defaultExercises: [
      'Wide-Grip Lat Pulldown',
      'Plate-Loaded Chest-Supported Row',
      'Single-Arm Dumbbell Row',
      'Cable Face Pulls',
      'Incline Dumbbell Curls',
    ],
    recommendedZones: [
      'turnstile-lobby',
      'lounge-portal',
      'free-weights-mirror',
      'functional-turf',
      'machine-floor',
      'plate-loaded-strength',
      'floor2-recovery-cables',
    ],
  },
  {
    id: 'legs',
    label: 'Leg Day',
    shortLabel: 'Legs',
    summary: 'Floor 2 Olympic lifting platforms, West leg press/hack squat & Smith rigs, plus NE turf sled pushes.',
    defaultExercises: [
      'Barbell Back Squat',
      'Romanian Deadlift',
      'Weighted Sled Push',
      'Plate-Loaded Leg Press',
      'Walking Lunges on Turf',
    ],
    recommendedZones: [
      'exterior-facade',
      'upper-mezzanine',
      'functional-turf',
      'plate-loaded-strength',
      'machine-floor',
    ],
  },
  {
    id: 'upper',
    label: 'Upper / Aesthetic',
    shortLabel: 'Upper',
    summary: 'Sculpted physique pump under East clerestory mirrors, NE ring-light cables & Floor 2 starry recovery booths.',
    defaultExercises: [
      'Incline Bench Press',
      'Weighted Pull-Ups',
      'Cable Lateral Raises',
      'Hammer Curls',
      'Overhead Tricep Extensions',
    ],
    recommendedZones: [
      'lounge-portal',
      'free-weights-mirror',
      'functional-turf',
      'plate-loaded-strength',
      'floor2-recovery-cables',
      'upper-mezzanine',
    ],
  },
  {
    id: 'cardio',
    label: 'Cardio & Conditioning',
    shortLabel: 'Cardio',
    summary: 'Wood-plank dual treadmill corridor, front-right bike rows & explosive North-East turf sled sprints.',
    defaultExercises: [
      'Treadmill Tempo Run',
      'Stationary Bike Interval',
      'Turf Sled Sprint',
      'Box Jumps',
      'Recovery Booth Cooldown',
    ],
    recommendedZones: [
      'exterior-facade',
      'turnstile-lobby',
      'lounge-portal',
      'cardio-alley',
      'functional-turf',
      'floor2-recovery-cables',
    ],
  },
  {
    id: 'custom',
    label: 'Custom Shoot',
    shortLabel: 'Custom',
    summary: 'Build any custom training split, athlete story, or solo discipline film across all 10 mapped zones.',
    defaultExercises: [
      'Opening Arrival Walk',
      'Primary Compound Lift',
      'Accessory Isolation Pump',
      'Floor 2 Platform & Recovery Payoff',
    ],
    recommendedZones: [
      'exterior-facade',
      'turnstile-lobby',
      'lounge-portal',
      'cardio-alley',
      'free-weights-mirror',
      'functional-turf',
      'machine-floor',
      'plate-loaded-strength',
      'floor2-recovery-cables',
      'upper-mezzanine',
    ],
  },
];

export interface SceneVibeMeta {
  id: SceneVibeId;
  label: string;
  shortLabel: string;
  description: string;
  lightingCue: string;
  colorMood: LightingMoodTheme;
  defaultShutterFps: string;
}

export const SCENE_VIBES: SceneVibeMeta[] = [
  {
    id: 'moody-darkroom',
    label: 'Moody Darkroom Film',
    shortLabel: 'Moody Darkroom',
    description: 'Sculpted shadows, crushed blacks, directional window/overhead shafts, slow deliberate camera movement.',
    lightingCue: 'Expose for highlights (-0.7 EV), embrace deep shadow falloff, backlight dust & silhouette edges.',
    colorMood: 'darkroom-warm',
    defaultShutterFps: '24fps · 1/48s · Lock 4400K',
  },
  {
    id: 'viral-match-cut',
    label: 'Fast Viral Match-Cuts',
    shortLabel: 'Viral Match-Cuts',
    description: 'Whip-pans, foreground wipes through steel bars, tempo-locked sound hits, punchy kinetic framing.',
    lightingCue: 'Crisp high-micro-contrast exposure, match highlight lines across cuts for seamless rhythmic transitions.',
    colorMood: 'high-contrast',
    defaultShutterFps: '24fps & 60fps accents · 180° shutter',
  },
  {
    id: 'clean-commercial',
    label: 'Clean Commercial Documentary',
    shortLabel: 'Commercial Doc',
    description: 'Architectural symmetry, crisp geometric framing, balanced natural light from clerestory windows.',
    lightingCue: 'Balanced key from high windows, clean neutral white balance (5000K), architectural leading lines.',
    colorMood: 'clean-daylight',
    defaultShutterFps: '24fps · 1/48s · Lock 5000K',
  },
  {
    id: 'gritty-handheld',
    label: 'Raw Gritty Handheld',
    shortLabel: 'Gritty Handheld',
    description: 'Intimate 35mm/50mm breathing camera, close skin/chalk texture, imperfect foreground obstructions.',
    lightingCue: 'Hard practical overhead pools, zero fill, preserve raw texture on iron plates and forearms.',
    colorMood: 'teal-amber',
    defaultShutterFps: '24fps · 1/60s · Subtle handheld micro-shake',
  },
  {
    id: 'late-night-contrast',
    label: 'Late-Night Contrast',
    shortLabel: 'Late-Night',
    description: 'Empty-gym solitude, stark overhead strips, glass reflections, starry Floor 2 ceiling silhouettes.',
    lightingCue: 'Underexpose ambience (-1.0 EV) so overhead LED rings & Floor 2 starry panel pop against dark steel.',
    colorMood: 'darkroom-warm',
    defaultShutterFps: '24fps · 1/48s · Lock 4000K',
  },
];

export const SCENE_SHOT_CATEGORIES: Array<{
  id: SceneShotCategory;
  label: string;
  shortLabel: string;
}> = [
  { id: 'wide', label: 'Wide Establishing', shortLabel: 'Wide' },
  { id: 'close-up', label: 'Close-Up', shortLabel: 'Close-Up' },
  { id: 'detail', label: 'Detail / Macro', shortLabel: 'Detail' },
  { id: 'head-frame', label: 'Head Frame', shortLabel: 'Head Frame' },
  { id: 'light-frame', label: 'Light Frame', shortLabel: 'Light Frame' },
  { id: 'environment', label: 'Environment', shortLabel: 'Environment' },
  { id: 'transition', label: 'Transition', shortLabel: 'Transition' },
  { id: 'impossible', label: 'Impossible / Creative', shortLabel: 'Impossible' },
];

/**
 * True 1:1 Architectural Floorplan matched frame-by-frame to the 60.8s walkthrough video:
 * Floor 1 (8 zones forming the exact counter-clockwise loop):
 *   1. South-Center Exterior Facade & Steps (0:00-0:03)
 *   2. Sliding Doors & Revolving Turnstile Vestibule (0:03-0:06)
 *   3. Low-Ceiling Lounge Bar & Panoramic Glass Partition (0:07-0:14)
 *   4. South/Front Wood-Plank Cardio & Dual Treadmill Alley (0:15-0:17 & 0:45-0:49)
 *   5. East Wall Free Weights, Continuous Dumbbell Rack & Clerestory Mirrors (0:18-0:25)
 *   6. North-East Functional Sled Turf Strip & Circular Ring-Light Bays (0:26-0:30)
 *   7. North Back-Center White-Floor Selectorized Machine Circuit (0:31-0:37)
 *   8. West Perimeter Plate-Loaded, Leg Press & Smith Strength Zone (0:38-0:44 -> loops to Cardio!)
 * Floor 2 (2 enclosed upper-story rooms with flat drop ceiling & exterior windows):
 *   9. Floor 2 Starry-Sky Wood-Partition Recovery Booths & Upper Cables (0:50-0:51)
 *  10. Floor 2 Columned Olympic Lifting Platforms & Power Rack Hall (0:52-0:56)
 */
export const DEFAULT_TWO_FLOOR_GYM_LOCATION: SceneLocation = {
  id: 'loc-main-two-floor-gym',
  name: 'Main 2-Floor Gym',
  subtitle: '1:1 10-zone architectural layout · Floor 1 360° Hall & Enclosed Floor 2 Upper Level',
  floors: 2,
  isDefaultGym: true,
  layoutVersion: DEFAULT_GYM_LAYOUT_VERSION,
  referenceVideoUrl: DEFAULT_GYM_WALKTHROUGH_VIDEO_URL,
  zones: [
    {
      id: 'exterior-facade',
      name: '01 · Exterior Facade & Entry Steps',
      floor: 1,
      zoneType: 'exterior',
      bounds: { x: 0, z: 16.0, width: 10.0, depth: 4.5 },
      lightingProfile: 'Natural daylight or twilight spill against clean symmetrical 2-story white rectangular architecture',
      description:
        'Symmetrical two-story white architectural facade with three upper/lower window bays, wide concrete entry steps flanked by twin handrails, and recessed central sliding glass doors.',
      equipment: ['Concrete Entry Steps', 'Twin Metal Handrails', 'Central Sliding Glass Doors'],
      signatureAngles: [
        'Ultra-low wide shot from bottom concrete step looking straight up the twin handrails toward the glass entry',
        'Dead-center symmetrical 2-story exterior establishing shot as you cross into the dark glass doorway',
      ],
    },
    {
      id: 'turnstile-lobby',
      name: '02 · Sliding Doors & Revolving Turnstile',
      floor: 1,
      zoneType: 'entrance',
      bounds: { x: 0, z: 11.2, width: 8.4, depth: 4.4 },
      lightingProfile: 'Overhead vestibule linear strip glinting off full-height cylindrical steel turnstile bars',
      description:
        'Compact entry vestibule directly inside the sliding doors featuring the check-in kiosk on the left, full-height cylindrical steel revolving turnstile cage center, and side exit door right.',
      equipment: ['Full-Height Revolving Turnstile Cage', 'Left Check-In Kiosk', 'Side Exit Door'],
      signatureAngles: [
        'Dead-center symmetry through the vertical turnstile cage bars as you push through',
        'Foreground steel bar wipe transition cutting straight from vestibule into the lounge',
      ],
    },
    {
      id: 'lounge-portal',
      name: '03 · Lounge Bar & Panoramic Glass Wall',
      floor: 1,
      zoneType: 'lounge',
      bounds: { x: 0, z: 6.4, width: 14.0, depth: 4.6 },
      lightingProfile: 'Low-ceiling warm pendant & linear lights contrasting with the panoramic glass wall into the bright open-truss hall',
      description:
        'Low-ceiling entry lounge with vending and locker bank along the left (West) wall, a long elevated wooden bar counter with stools along the right (East) wall, and a full-width panoramic glass partition ahead overlooking Floor 1.',
      equipment: ['Right-Side Elevated Bar Counter & Stools', 'Left-Side Vending & Lockers', 'North Panoramic Glass Wall'],
      signatureAngles: [
        'Phone flat on the wooden right-side bar counter shooting reflection + panoramic glass reveal of Floor 1',
        'Slow push-in walking straight down the lounge toward the glass wall as the exposed-truss hall expands ahead',
      ],
    },
    {
      id: 'cardio-alley',
      name: '04 · Wood-Plank Cardio & Dual Treadmill Alley',
      floor: 1,
      zoneType: 'cardio',
      bounds: { x: -2.5, z: 0.1, width: 22.0, depth: 7.4 },
      lightingProfile: 'High exposed roof trusses with parallel overhead LED strips reflecting cleanly across light wood-plank flooring',
      description:
        'Front/South zone immediately past the lounge glass wall on distinctive light wood-plank flooring: bikes and ellipticals near the right entry opening into two long facing East–West rows of treadmills with a central wooden walkway.',
      equipment: ['Dual Facing Treadmill Rows (10+)', 'Central Wood-Plank Walkway', 'Stationary Bikes & Ellipticals'],
      signatureAngles: [
        'Floor-level one-point vanishing perspective straight down the central wood corridor between facing treadmills',
        'Low tracking silhouette shot walking back from the West strength floor through the dual treadmill alley',
      ],
    },
    {
      id: 'free-weights-mirror',
      name: '05 · Free Weights & Clerestory Mirror Wall',
      floor: 1,
      zoneType: 'free-weights',
      bounds: { x: 13.0, z: -2.0, width: 8.2, depth: 11.6 },
      lightingProfile: 'High horizontal clerestory daylight windows directly above the East full-length mirror wall carving crisp shoulder rim light',
      description:
        'Dark rubber lifting strip running along the entire right (East) perimeter wall: continuous wall-to-wall 2-tier dumbbell rack directly against the mirror wall facing a long parallel line of 6+ adjustable benches.',
      equipment: ['East Wall Continuous 2-Tier Dumbbell Rack', 'Parallel Row of 6+ Adjustable Benches', 'Full-Length Mirror Wall', 'High Clerestory Windows'],
      signatureAngles: [
        'Impossible through-the-rack shot: phone perched on lower dumbbell shelf peeking between heavy hex heads during incline press',
        '45° off-axis mirror-split head frame using high East clerestory backlight for sculpted shoulder rim light',
      ],
    },
    {
      id: 'functional-turf',
      name: '06 · Sled Turf & Circular Ring-Light Bays',
      floor: 1,
      zoneType: 'turf',
      bounds: { x: 12.2, z: -13.0, width: 9.8, depth: 9.2 },
      lightingProfile: 'Suspended white circular ring LED fixtures casting dramatic top-down halo light pools over the turf & functional bays',
      description:
        'North-East corner continuing straight north past Free Weights: narrow high-contrast sled turf lane running north–south, marked functional training bays along the East wall under circular ceiling ring lights, plyo boxes, and adjacent cable rig.',
      equipment: ['North–South Sled Turf Strip', 'Suspended Circular Ring LED Lights', 'Functional Training Bays & Plyo Boxes', 'Adjacent Cable Rig'],
      signatureAngles: [
        'Directly on the turf looking 45° straight up so the circular overhead ring light forms a geometric halo behind your shoulders',
        'Ultra-low turf-skimming tracking shot sliding along the lane lines during cable flyes or sled drive',
      ],
    },
    {
      id: 'machine-floor',
      name: '07 · White-Floor Selectorized Machine Circuit',
      floor: 1,
      zoneType: 'machines',
      bounds: { x: -0.6, z: -11.0, width: 14.8, depth: 13.2 },
      lightingProfile: 'Bright overhead truss fixtures bouncing soft fill off the distinctive light-gray/white circuit flooring against dark weight stacks',
      description:
        'Back-center (North) hall featuring distinctive light-gray/white flooring filled with parallel rows of pin-loaded selectorized machines (chest press, pec deck, shoulder press, lat pulldown, seated row) creating crisp shoot-through aisles.',
      equipment: ['Seated Chest Press & Pec Deck', 'Shoulder Press & Lat Pulldown', 'Pin-Loaded Weight-Stack Towers', 'Light-Gray Circuit Floor'],
      signatureAngles: [
        'Impossible weight-stack shoot-through: lens behind guide rods looking straight through moving black plates into your press',
        '15cm macro detail of the steel selector pin snapping into the weight stack on the audio bass drop',
      ],
    },
    {
      id: 'plate-loaded-strength',
      name: '08 · Plate-Loaded & Smith Strength Wall',
      floor: 1,
      zoneType: 'plate-loaded',
      bounds: { x: -13.0, z: -10.8, width: 8.6, depth: 13.6 },
      lightingProfile: 'Directional overhead bay lighting cutting across heavy iron plate horns, Smith guide rails & structural West columns',
      description:
        'West (left) perimeter wall on dark rubber flooring completing the Floor 1 loop back to the Treadmill Alley: plate-loaded presses, leg press/hack squat, Smith machine stations, dual cable crossover racks, and tall wall columns.',
      equipment: ['Plate-Loaded Presses & Rows', 'Leg Press / Hack Squat', 'Smith Machine Stations', 'Dual Cable Crossover Towers'],
      signatureAngles: [
        'Impossible plate-horn framing: shoot through the circular weight-plate sleeve as you load a 20kg plate onto the press',
        'Vertical Smith rail leading-line shot locked tight to the chrome bar traveling straight up past the lens',
      ],
    },
    {
      id: 'floor2-recovery-cables',
      name: '09 · Floor 2 Starry Recovery Booths & Upper Cables',
      floor: 2,
      zoneType: 'recovery',
      bounds: { x: 8.2, z: 3.4, width: 13.6, depth: 8.6 },
      lightingProfile: 'Recessed dark starry-sky pinpoint LED canopy above warm wooden privacy booths opening to crisp upper exterior window light',
      description:
        'Enclosed Floor 2 front/east wing with flat white drop ceiling, wooden half-height privacy booths housing recovery massage chairs directly beneath a recessed starry-sky pinpoint ceiling panel, and adjacent upper cable stations.',
      equipment: ['Starry-Sky Pinpoint LED Ceiling Canopy', 'Wooden Privacy Recovery Booths', 'Upper-Floor Cable Stations', 'Exterior Upper Windows'],
      signatureAngles: [
        'Low upward silhouette hero frame placing the recessed starry-sky pinpoint canopy directly above your shoulders',
        'Quiet post-workout recovery portrait framed through the warm wooden privacy booth slats',
      ],
    },
    {
      id: 'upper-mezzanine',
      name: '10 · Floor 2 Olympic Platforms & Columned Hall',
      floor: 2,
      zoneType: 'mezzanine',
      bounds: { x: -4.2, z: -7.6, width: 20.8, depth: 12.0 },
      lightingProfile: 'Flat white drop ceiling with recessed square LED panels + crisp multi-pane exterior perimeter windows + clean white square columns',
      description:
        'Enclosed Floor 2 main strength hall with flat white drop ceiling, tall square white structural columns down the center, exterior multi-pane windows along the perimeter, and wood-inlay Olympic deadlift/squat platforms with power racks on dark rubber.',
      equipment: ['Wood-Inlay Olympic Lifting Platforms', 'Heavy Power Squat Racks', 'Tall Square White Structural Columns', 'Multi-Pane Perimeter Windows'],
      signatureAngles: [
        'Architectural depth-compression shot peeking past a blurred white square column toward the Olympic power rack',
        'Floor-level barbell-end perspective along the wood-inlay deadlift platform silhouette against the upper exterior windows',
      ],
    },
  ],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

/**
 * Returns only scene plans belonging to the specified location ID so switching rooms
 * never displays shots from a different location.
 */
export function filterScenePlansForLocation(
  plans: readonly ScenePlan[],
  locationId: string
): ScenePlan[] {
  if (!Array.isArray(plans) || !locationId) return [];
  return plans.filter((plan) => plan.locationId === locationId);
}

/**
 * Replaces untouched legacy gym default locations with the neutral Minimal Loft Studio preset
 * while preserving any user-scanned or customized locations.
 */
export function upgradeDefaultGymLocationIfStale(locations: SceneLocation[]): SceneLocation[] {
  const neutralDefault = BUILT_IN_STUDIO_ROOM_PRESETS[0];
  if (!Array.isArray(locations) || locations.length === 0) {
    return [neutralDefault];
  }
  const replaced = locations.map((loc) => {
    const isUntouchedDefaultGym =
      (loc.id === DEFAULT_TWO_FLOOR_GYM_LOCATION.id || loc.isDefaultGym) &&
      loc.createdAt === loc.updatedAt;
    return isUntouchedDefaultGym ? neutralDefault : loc;
  });
  const seen = new Set<string>();
  return replaced.filter((loc) => {
    if (seen.has(loc.id)) return false;
    seen.add(loc.id);
    return true;
  });
}

/**
 * Strips untouched legacy Push Day gym starter plans so new users start cleanly in their active room,
 * while preserving any plans the user actually customized, filmed, or created.
 */
export function upgradeStarterScenePlanIfStale(
  plans: ScenePlan[],
  _location: SceneLocation = BUILT_IN_STUDIO_ROOM_PRESETS[0]
): ScenePlan[] {
  if (!Array.isArray(plans) || plans.length === 0) {
    return [];
  }
  return plans.filter((plan) => {
    if (plan.id !== 'scene-plan-push-day-starter') return true;
    const userModified =
      plan.createdAt !== plan.updatedAt || plan.shots.some((s) => s.filmed);
    return userModified;
  });
}

export function createStarterPushDayScenePlan(
  location: SceneLocation = DEFAULT_TWO_FLOOR_GYM_LOCATION
): ScenePlan {
  const now = new Date().toISOString();
  const shots: SceneShot[] = [
    {
      id: 'shot-a-exterior',
      orderIndex: 0,
      shotCode: 'A',
      timecode: '0:00–0:03',
      phase: 'Arrival & Environment',
      title: 'Symmetrical Entry Steps Ascent',
      exerciseOrBeat: 'Opening Arrival Walk',
      category: 'environment',
      isImpossibleAngle: false,
      zoneId: 'exterior-facade',
      floor: 1,
      cameraPos: { x: -1.8, y: 0.45, z: 17.8 },
      targetPos: { x: 0.0, y: 1.85, z: 14.0 },
      cameraPlacement: 'Phone resting on bottom South concrete step, tilted 20° upward along the twin handrails toward the central sliding glass doors.',
      lensAndSettings: '13mm Ultra-Wide (0.5x) · 24fps · 1/48s · -0.7 EV',
      lightingDirection: 'Expose for the crisp white two-story facade so your walking silhouette cuts dark and graphic.',
      movementAndAction: 'Walk briskly past the low lens up the central steps; let your gym bag brush the left border as sliding doors open.',
      foregroundTrick: 'Twin entry handrails create razor-sharp converging diagonal lines straight into the doorway.',
      soundCue: 'Crisp sneaker impact on concrete + sliding glass door hiss + low bass swell.',
      soloRigTip: 'Prop phone against water bottle on bottom step; hit record and walk cleanly into the vestibule.',
      onScreenText: 'PUSH DAY · ZERO NOISE.',
      filmed: false,
    },
    {
      id: 'shot-b-turnstile',
      orderIndex: 1,
      shotCode: 'B',
      timecode: '0:03–0:06',
      phase: 'Arrival & Environment',
      title: 'Turnstile Cage Bar Symmetry Wipe',
      exerciseOrBeat: 'Entering the Vestibule',
      category: 'impossible',
      isImpossibleAngle: true,
      zoneId: 'turnstile-lobby',
      floor: 1,
      cameraPos: { x: 0.0, y: 1.5, z: 9.5 },
      targetPos: { x: 0.0, y: 1.5, z: 12.6 },
      cameraPlacement: 'Mounted on mini tripod directly inside the North side of the cylindrical steel turnstile cage facing South.',
      lensAndSettings: '24mm (1x) · 24fps · 1/48s · Lock 4400K',
      lightingDirection: 'Overhead vestibule strip glints sharply off the curved vertical steel bars.',
      movementAndAction: 'Push through the revolving turnstile straight toward camera; let a steel bar sweep across the lens as a natural wipe cut.',
      foregroundTrick: 'Vertical turnstile cage bars slice the 9:16 frame into geometric thirds and trigger an organic whip-wipe.',
      soundCue: 'Metallic turnstile click-clack amplified + whoosh cut right as bar crosses lens.',
      soloRigTip: 'Set 10s timer or Bluetooth shutter, step outside turnstile, walk smoothly through.',
      onScreenText: 'LOCK IN.',
      filmed: false,
    },
    {
      id: 'shot-c-lounge-glass',
      orderIndex: 2,
      shotCode: 'C',
      timecode: '0:06–0:10',
      phase: 'Setup & Tension',
      title: 'Lounge Counter & Panoramic Glass Reveal',
      exerciseOrBeat: 'Wrist Wraps & Focus Prep',
      category: 'light-frame',
      isImpossibleAngle: false,
      zoneId: 'lounge-portal',
      floor: 1,
      cameraPos: { x: 4.8, y: 1.25, z: 7.2 },
      targetPos: { x: 1.2, y: 1.35, z: 3.6 },
      cameraPlacement: 'Lens resting flush on the right-side wooden lounge bar counter angled North through the panoramic glass partition onto the wood-plank cardio hall.',
      lensAndSettings: '48mm (2x) · 24fps · 1/48s · Shallow DOF',
      lightingDirection: 'Warm low-ceiling lounge pendants on your forearms contrasted against the bright open-truss hall beyond the glass.',
      movementAndAction: 'Pull wrist wraps tight in the foreground while keeping eyes locked straight through the glass onto Floor 1.',
      foregroundTrick: 'Wooden bar surface creates a glossy dark reflection across the bottom 18% of the vertical frame.',
      soundCue: 'Velcro rip of wrist wraps + deep rhythmic sub-pulse.',
      soloRigTip: 'Rest phone directly on the right-side bar edge angled toward the glass wall; zero tripod needed.',
      filmed: false,
    },
    {
      id: 'shot-d-dumbbell-rack',
      orderIndex: 3,
      shotCode: 'D',
      timecode: '0:10–0:15',
      phase: 'Setup & Tension',
      title: 'East Wall Through-the-Dumbbell-Rack Hero',
      exerciseOrBeat: 'Incline Dumbbell Press',
      category: 'impossible',
      isImpossibleAngle: true,
      zoneId: 'free-weights-mirror',
      floor: 1,
      cameraPos: { x: 15.8, y: 0.72, z: -0.6 },
      targetPos: { x: 11.4, y: 1.35, z: -1.6 },
      cameraPlacement: 'Phone tucked upright on the lower tier of the East wall dumbbell rack shooting West THROUGH a 6-inch gap between heavy dumbbells toward the incline bench row.',
      lensAndSettings: '24mm (1x) · 60fps (slowed to 40%) · 1/120s · -0.5 EV',
      lightingDirection: 'High East clerestory windows above the full-length mirror wall carve a crisp white rim light across shoulders and forearms.',
      movementAndAction: 'Kick heavy dumbbells up into the first controlled eccentric incline press; lock eyes straight ahead.',
      foregroundTrick: 'Out-of-focus matte iron dumbbell heads frame the left and right edges like a dark mechanical vignette.',
      soundCue: 'Heavy iron clink + slow breath exhale as dumbbells drop into stretch.',
      soloRigTip: 'Wedge phone safely between two unused lower-tier dumbbells facing West toward your incline bench.',
      onScreenText: 'CONTROL THE NEGATIVE.',
      filmed: false,
    },
    {
      id: 'shot-e-mirror-headframe',
      orderIndex: 4,
      shotCode: 'E',
      timecode: '0:15–0:19',
      phase: 'Peak Effort',
      title: 'Clerestory Mirror Rim Head Frame',
      exerciseOrBeat: 'Lateral Raises (Mirror)',
      category: 'head-frame',
      isImpossibleAngle: false,
      zoneId: 'free-weights-mirror',
      floor: 1,
      cameraPos: { x: 11.2, y: 1.66, z: -5.4 },
      targetPos: { x: 16.2, y: 1.62, z: -4.2 },
      cameraPlacement: 'Eye-level 45° off-axis facing East toward the full-length mirror wall so eyes sit cleanly on the upper-third line.',
      lensAndSettings: '77mm (3x) · 24fps · 1/48s · Lock 4600K',
      lightingDirection: 'High East clerestory strip illuminates brow and deltoid cap while background shadows fall dark.',
      movementAndAction: 'Pause 1 second at peak lateral raise contraction; subtle jaw clench with gaze locked in the mirror.',
      foregroundTrick: 'Mirror seam creates a double-perspective echo showing both shoulder silhouette and front focus.',
      soundCue: 'Sharp inhale + subtle metallic weight graze.',
      soloRigTip: 'Place tripod at chin height 2m off-axis so the stand stays completely hidden from the mirror reflection.',
      filmed: false,
    },
    {
      id: 'shot-f-cable-halo',
      orderIndex: 5,
      shotCode: 'F',
      timecode: '0:19–0:24',
      phase: 'Peak Effort',
      title: 'NE Ring-Light Halo Cable Flye',
      exerciseOrBeat: 'Cable Flyes & Crossovers',
      category: 'light-frame',
      isImpossibleAngle: false,
      zoneId: 'functional-turf',
      floor: 1,
      cameraPos: { x: 12.0, y: 0.35, z: -10.2 },
      targetPos: { x: 12.2, y: 2.5, z: -13.6 },
      cameraPlacement: 'Phone flat on the North-East sled turf lane tilted 45° upward so the suspended circular ring LED crowns your shoulders.',
      lensAndSettings: '13mm–24mm · 24fps · 1/48s · Expose for ring (-1.0 EV)',
      lightingDirection: 'Overhead circular LED ring carves an angelic top-down rim halo around your arms and tensioned cables.',
      movementAndAction: 'Step forward onto the turf lane into the ring pool and sweep both cable handles together directly over the lens axis.',
      foregroundTrick: 'Dual tensioned cables converge diagonally into the bright geometric ceiling ring.',
      soundCue: 'Cable pulley whir + deep cinematic riser.',
      soloRigTip: 'Rest phone on a rubber bumper plate on the sled turf angled straight up toward the circular ring light.',
      onScreenText: 'EARN THE TENSION.',
      filmed: false,
    },
    {
      id: 'shot-g-machine-stack',
      orderIndex: 6,
      shotCode: 'G',
      timecode: '0:24–0:29',
      phase: 'Peak Effort',
      title: 'White-Floor Weight-Stack Shoot-Through',
      exerciseOrBeat: 'Seated Chest Press Machine',
      category: 'impossible',
      isImpossibleAngle: true,
      zoneId: 'machine-floor',
      floor: 1,
      cameraPos: { x: 2.4, y: 1.12, z: -13.6 },
      targetPos: { x: -1.4, y: 1.25, z: -11.4 },
      cameraPlacement: 'Lens positioned behind the pin-loaded weight-stack guide rods in the North white-floor circuit looking straight through moving plates.',
      lensAndSettings: '48mm (2x) · 60fps · 1/120s · Manual Focus on athlete',
      lightingDirection: 'Light-gray circuit floor bounces soft clean upward fill against stark matte-black moving iron plates.',
      movementAndAction: 'Drive handles forward; as the stack rises into frame, it mechanically reveals and conceals your torso.',
      foregroundTrick: 'Moving steel plates act as a rhythmic mechanical shutter opening and closing across the lens.',
      soundCue: 'Crisp steel stack clack synced to a beat transient.',
      soloRigTip: 'Set mini tripod on the rear frame crossbar clear of moving cables and plates.',
      filmed: false,
    },
    {
      id: 'shot-h-plate-horn',
      orderIndex: 7,
      shotCode: 'H',
      timecode: '0:29–0:34',
      phase: 'Creative Cutaway',
      title: 'West Wall Plate-Sleeve Load & Smith Drive',
      exerciseOrBeat: 'Plate-Loaded Chest Press & Smith',
      category: 'detail',
      isImpossibleAngle: true,
      zoneId: 'plate-loaded-strength',
      floor: 1,
      cameraPos: { x: -11.8, y: 1.05, z: -11.2 },
      targetPos: { x: -14.2, y: 1.18, z: -9.8 },
      cameraPlacement: 'Tight angle on the West wall plate-loaded sleeve capturing the 20kg iron plate sliding directly past the lens edge.',
      lensAndSettings: '24mm Macro / 48mm · 60fps · 1/120s · High contrast',
      lightingDirection: 'Hard directional bay overhead beam grazes knurled steel and matte iron plate edges.',
      movementAndAction: 'Slide a heavy iron plate onto the horn with a decisive clang, then cut straight into a low-angle Smith press drive.',
      foregroundTrick: 'Circular center hole of the plate acts as an iris wipe transition into the press set.',
      soundCue: 'Heavy metallic CLANG — hard cut cue into the final act.',
      soloRigTip: 'Brace phone on the adjacent bench seat angled slightly up toward the loading horn.',
      filmed: false,
    },
    {
      id: 'shot-i-treadmill-corridor',
      orderIndex: 8,
      shotCode: 'I',
      timecode: '0:34–0:39',
      phase: 'Creative Cutaway',
      title: 'Wood-Plank Dual Treadmill Corridor Walk',
      exerciseOrBeat: 'Looping Back After Heavy Sets',
      category: 'wide',
      isImpossibleAngle: false,
      zoneId: 'cardio-alley',
      floor: 1,
      cameraPos: { x: -11.4, y: 0.42, z: 0.1 },
      targetPos: { x: 4.5, y: 1.45, z: 0.1 },
      cameraPlacement: 'Floor-level dead-center on the wood-plank walkway between the two facing rows of treadmills looking East toward the entrance.',
      lensAndSettings: '13mm Ultra-Wide (0.5x) · 24fps · 1/48s · Grid on',
      lightingDirection: 'Exposed industrial trusses and overhead light bars create deep architectural symmetry along the wooden aisle.',
      movementAndAction: 'Walk calmly away from camera down the exact center of the dual treadmill corridor holding your bottle and straps.',
      foregroundTrick: 'Twin symmetric rows of dark treadmill decks compress toward a razor-sharp vanishing point.',
      soundCue: 'Ambient gym room tone widening + deep atmospheric sustain.',
      soloRigTip: 'Set phone flat on the wood floor propped by your shoe or mini tripod at the West end of the aisle.',
      filmed: false,
    },
    {
      id: 'shot-j-starry-recovery',
      orderIndex: 9,
      shotCode: 'J',
      timecode: '0:39–0:44',
      phase: 'Outro & Payoff',
      title: 'Floor 2 Starry Canopy Recovery Silhouette',
      exerciseOrBeat: 'Post-Set Cooldown & Outro',
      category: 'close-up',
      isImpossibleAngle: false,
      zoneId: 'floor2-recovery-cables',
      floor: 2,
      cameraPos: { x: 9.6, y: 6.1, z: 4.6 },
      targetPos: { x: 7.4, y: 7.35, z: 2.2 },
      cameraPlacement: 'Low chest-height angle inside the Floor 2 wooden recovery booth area tilted upward so the dark starry-sky pinpoint ceiling fills the top half.',
      lensAndSettings: '48mm (2x) · 24fps · 1/48s · -0.8 EV',
      lightingDirection: 'Warm wooden privacy booth edges one side while tiny white ceiling pinpoints shimmer in crisp bokeh behind.',
      movementAndAction: 'Slow controlled exhale, shoulders drop, calm eye contact with the lens for 1.5 seconds before cutting to black.',
      foregroundTrick: 'Vertical wooden privacy-booth slat blurs softly across the right 12% edge for intimate depth.',
      soundCue: 'Music cuts cleanly on exhale — 0.4s quiet room silence before loop.',
      soloRigTip: 'Rest phone on the wooden booth partition shelf tilted slightly up toward the starry ceiling canopy.',
      onScreenText: 'SAME TIME TOMORROW.',
      filmed: false,
    },
  ];

  return {
    id: 'scene-plan-push-day-starter',
    title: 'Push Day — 1:1 Architectural Cinema',
    subtitle: '10-shot A-to-Z counter-clockwise walkthrough blueprint · Floor 1 & Floor 2',
    locationId: location.id,
    workoutPreset: 'push',
    exercises: [...WORKOUT_PRESETS[0].defaultExercises],
    vibe: 'moody-darkroom',
    targetDurationSeconds: 44,
    directorNotes:
      'Film Floor 1 in exact counter-clockwise spatial order (Steps → Turnstile → Lounge Glass → East Free Weights → NE Ring-Light Turf → North White-Floor Machines → West Plate-Loaded Wall → Wood-Plank Treadmill Corridor), then head upstairs to Floor 2 Starry Recovery Booths for the quiet outro.',
    visualStoryArc:
      'Opens with stark 2-story exterior symmetry and a turnstile cage wipe, builds tension through the lounge glass reveal and impossible through-rack/weight-stack shots, opens wide down the wood-plank treadmill alley, and resolves under the Floor 2 starry canopy.',
    lightingBlueprint:
      'Expose -0.7 EV for highlights everywhere. Leverage East clerestory mirror rim light, NE circular ring-light halos, North white-floor bounce fill, and the Floor 2 starry-sky ceiling canopy.',
    shots,
    createdAt: now,
    updatedAt: now,
  };
}

export function getShotCodeForIndex(index: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (index >= 0 && index < letters.length) {
    return letters[index];
  }
  return `S${index + 1}`;
}

export function getZoneCenter3D(zone: SceneZone): { x: number; y: number; z: number } {
  const baseY = zone.floor === 2 ? FLOOR_TWO_ELEVATION : 0;
  return {
    x: zone.bounds.x,
    y: baseY + 1.4,
    z: zone.bounds.z,
  };
}

const VALID_SHOT_CATEGORIES = new Set<SceneShotCategory>([
  'wide',
  'close-up',
  'detail',
  'head-frame',
  'light-frame',
  'environment',
  'transition',
  'impossible',
]);

const VALID_PHASES: ReadonlyArray<SceneShot['phase']> = [
  'Arrival & Environment',
  'Setup & Tension',
  'Peak Effort',
  'Creative Cutaway',
  'Outro & Payoff',
];

const VALID_ZONE_TYPES = new Set<SceneZoneType>([
  'exterior',
  'entrance',
  'lounge',
  'cardio',
  'free-weights',
  'turf',
  'machines',
  'plate-loaded',
  'recovery',
  'mezzanine',
  'custom',
]);

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeAiScenePlan(
  raw: Record<string, unknown>,
  options: {
    location: SceneLocation;
    workoutPreset: WorkoutPresetId;
    exercises: string[];
    vibe: SceneVibeId;
    targetDurationSeconds: number;
  }
): ScenePlan {
  const now = new Date().toISOString();
  const zones = options.location.zones.length > 0 ? options.location.zones : DEFAULT_TWO_FLOOR_GYM_LOCATION.zones;
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const rawShots = Array.isArray(raw.shots) ? raw.shots : [];
  const totalSec = clampNumber(options.targetDurationSeconds, 15, 180, 45);
  const count = Math.max(1, Math.min(16, rawShots.length || 8));
  const segLen = Math.max(2, Math.round(totalSec / count));

  const normalizedShots: SceneShot[] = rawShots.slice(0, 16).map((item, idx) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const rawZoneId = typeof obj.zoneId === 'string' ? obj.zoneId.trim() : '';
    const matchedZone =
      zoneById.get(rawZoneId) ||
      zones.find((z) => z.name.toLowerCase() === rawZoneId.toLowerCase()) ||
      zones[idx % zones.length];

    const floor: 1 | 2 = matchedZone.floor === 2 ? 2 : 1;
    const baseY = floor === 2 ? FLOOR_TWO_ELEVATION : 0;

    // Distribute camera pin inside zone footprint deterministically if AI omits coords
    const angle = (idx * 2.39996) % (Math.PI * 2);
    const radiusX = Math.max(0.8, matchedZone.bounds.width * 0.28);
    const radiusZ = Math.max(0.8, matchedZone.bounds.depth * 0.28);
    const fallbackCamX = Number((matchedZone.bounds.x + Math.cos(angle) * radiusX).toFixed(2));
    const fallbackCamZ = Number((matchedZone.bounds.z + Math.sin(angle) * radiusZ).toFixed(2));
    const fallbackCamY = Number((baseY + 1.35).toFixed(2));

    const rawCam = (obj.cameraPos && typeof obj.cameraPos === 'object' ? obj.cameraPos : {}) as Record<string, unknown>;
    const rawTarget = (obj.targetPos && typeof obj.targetPos === 'object' ? obj.targetPos : {}) as Record<string, unknown>;

    const minX = matchedZone.bounds.x - matchedZone.bounds.width * 0.55;
    const maxX = matchedZone.bounds.x + matchedZone.bounds.width * 0.55;
    const minZ = matchedZone.bounds.z - matchedZone.bounds.depth * 0.55;
    const maxZ = matchedZone.bounds.z + matchedZone.bounds.depth * 0.55;

    const camX = clampNumber(rawCam.x, minX, maxX, fallbackCamX);
    const camZ = clampNumber(rawCam.z, minZ, maxZ, fallbackCamZ);
    const camY = clampNumber(rawCam.y, baseY + 0.25, baseY + 3.6, fallbackCamY);

    const tgtX = clampNumber(rawTarget.x, minX - 4, maxX + 4, matchedZone.bounds.x);
    const tgtZ = clampNumber(rawTarget.z, minZ - 4, maxZ + 4, matchedZone.bounds.z);
    const tgtY = clampNumber(rawTarget.y, 0.2, FLOOR_TWO_ELEVATION + 4.2, baseY + 1.4);

    const rawCat = typeof obj.category === 'string' ? obj.category.trim().toLowerCase() : 'wide';
    const category: SceneShotCategory = VALID_SHOT_CATEGORIES.has(rawCat as SceneShotCategory)
      ? (rawCat as SceneShotCategory)
      : 'wide';

    const rawPhase = typeof obj.phase === 'string' ? obj.phase.trim() : '';
    const phase: SceneShot['phase'] = VALID_PHASES.includes(rawPhase as SceneShot['phase'])
      ? (rawPhase as SceneShot['phase'])
      : VALID_PHASES[Math.min(VALID_PHASES.length - 1, Math.floor((idx / count) * VALID_PHASES.length))];

    const startS = idx * segLen;
    const endS = Math.min(totalSec, (idx + 1) * segLen);
    const fmt = (s: number) => `0:${String(Math.max(0, Math.round(s))).padStart(2, '0')}`;

    return {
      id: `shot-${Date.now()}-${idx + 1}`,
      orderIndex: idx,
      shotCode: getShotCodeForIndex(idx),
      timecode: sanitizeBrandFreeText(obj.timecode, 24) || `${fmt(startS)}–${fmt(endS)}`,
      phase,
      title: sanitizeBrandFreeText(obj.title, 120) || `Shot ${getShotCodeForIndex(idx)}`,
      exerciseOrBeat:
        sanitizeBrandFreeText(obj.exerciseOrBeat, 120) ||
        options.exercises[idx % Math.max(1, options.exercises.length)] ||
        'Cinematic Cutaway',
      category,
      isImpossibleAngle: Boolean(obj.isImpossibleAngle) || category === 'impossible',
      zoneId: matchedZone.id,
      floor,
      cameraPos: { x: camX, y: camY, z: camZ },
      targetPos: { x: tgtX, y: tgtY, z: tgtZ },
      cameraPlacement:
        sanitizeBrandFreeText(obj.cameraPlacement, 320) ||
        `Place lens inside ${matchedZone.name} facing primary subject with strong architectural lines.`,
      lensAndSettings:
        sanitizeBrandFreeText(obj.lensAndSettings, 140) || '24mm (1x) · 24fps · 1/48s · -0.5 EV',
      lightingDirection:
        sanitizeBrandFreeText(obj.lightingDirection, 280) || matchedZone.lightingProfile,
      movementAndAction:
        sanitizeBrandFreeText(obj.movementAndAction, 320) ||
        'Controlled slow push-in synchronized with the peak rep.',
      foregroundTrick:
        sanitizeBrandFreeText(obj.foregroundTrick, 280) ||
        'Use nearby frame geometry to add depth in the foreground edge.',
      soundCue: sanitizeBrandFreeText(obj.soundCue, 180) || 'Natural iron/room impact + subtle bass hit.',
      soloRigTip:
        sanitizeBrandFreeText(obj.soloRigTip, 240) ||
        'Prop phone on mini tripod or adjacent bench edge and run a 20-second take.',
      ...(typeof obj.onScreenText === 'string' && obj.onScreenText.trim()
        ? { onScreenText: sanitizeBrandFreeText(obj.onScreenText, 80) }
        : {}),
      filmed: false,
    };
  });

  const presetMeta = WORKOUT_PRESETS.find((p) => p.id === options.workoutPreset) || WORKOUT_PRESETS[0];

  return {
    id: `scene-plan-${Date.now()}`,
    title:
      sanitizeBrandFreeText(raw.title, 160) ||
      `${presetMeta.label} — ${options.location.name}`,
    subtitle:
      sanitizeBrandFreeText(raw.subtitle, 200) ||
      `${normalizedShots.length}-shot A-to-Z blueprint · ${options.location.name}`,
    locationId: options.location.id,
    workoutPreset: options.workoutPreset,
    exercises: options.exercises.map((e) => sanitizeBrandFreeText(e, 80)).filter(Boolean).slice(0, 12),
    vibe: options.vibe,
    targetDurationSeconds: totalSec,
    directorNotes:
      sanitizeBrandFreeText(raw.directorNotes, 800) ||
      'Shoot zone by zone to minimize camera resets, starting with exterior/entrance and ending with your strongest cutaway.',
    visualStoryArc:
      sanitizeBrandFreeText(raw.visualStoryArc, 800) ||
      'Builds from architectural isolation into tight mechanical tension and a high-contrast climax.',
    lightingBlueprint:
      sanitizeBrandFreeText(raw.lightingBlueprint, 800) ||
      'Expose for highlights and embrace architectural shadows for sculpted contrast.',
    shots: normalizedShots,
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeScannedLocation(
  raw: Record<string, unknown>,
  fallbackName = 'Scanned Location'
): SceneLocation {
  const now = new Date().toISOString();
  const rawZones = Array.isArray(raw.zones) ? raw.zones : [];
  const zonesCount = Math.max(1, Math.min(12, rawZones.length || 4));
  const cols = Math.min(3, Math.ceil(Math.sqrt(zonesCount)));

  const zones: SceneZone[] = (rawZones.length > 0 ? rawZones.slice(0, 12) : [{}]).map((item, idx) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const rawType = typeof obj.zoneType === 'string' ? obj.zoneType.trim().toLowerCase() : 'custom';
    const zoneType: SceneZoneType = VALID_ZONE_TYPES.has(rawType as SceneZoneType)
      ? (rawType as SceneZoneType)
      : 'custom';
    const floor: 1 | 2 = Number(obj.floor) === 2 ? 2 : 1;

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const defaultX = Number(((col - (cols - 1) / 2) * 10.5).toFixed(1));
    const defaultZ = Number(((row - 0.5) * 9.5).toFixed(1));
    const rawBounds = (obj.bounds && typeof obj.bounds === 'object' ? obj.bounds : {}) as Record<string, unknown>;

    const equipment = Array.isArray(obj.equipment)
      ? obj.equipment
          .slice(0, 10)
          .map((e) => sanitizeBrandFreeText(e, 60))
          .filter(Boolean)
      : [];
    const signatureAngles = Array.isArray(obj.signatureAngles)
      ? obj.signatureAngles
          .slice(0, 6)
          .map((a) => sanitizeBrandFreeText(a, 180))
          .filter(Boolean)
      : [];

    const safeName = sanitizeBrandFreeText(obj.name, 80) || `Zone ${idx + 1}`;
    const safeIdBase = safeName
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);

    return {
      id: `${safeIdBase || 'zone'}-${idx + 1}`,
      name: safeName,
      floor,
      zoneType,
      bounds: {
        x: clampNumber(rawBounds.x, -20, 20, defaultX),
        z: clampNumber(rawBounds.z, -16, 16, defaultZ),
        width: clampNumber(rawBounds.width, 4, 24, 9),
        depth: clampNumber(rawBounds.depth, 4, 18, 8),
      },
      lightingProfile:
        sanitizeBrandFreeText(obj.lightingProfile, 240) ||
        'Directional practical and ambient architectural lighting.',
      description:
        sanitizeBrandFreeText(obj.description, 400) ||
        'Mapped filming zone extracted from location walkthrough visuals.',
      equipment: equipment.length > 0 ? equipment : ['Architectural Features', 'Primary Props'],
      signatureAngles:
        signatureAngles.length > 0
          ? signatureAngles
          : ['Low architectural wide emphasizing depth lines'],
    };
  });

  const hasFloor2 = zones.some((z) => z.floor === 2);

  return {
    id: `loc-${Date.now()}`,
    name: sanitizeBrandFreeText(raw.name, 100) || sanitizeBrandFreeText(fallbackName, 100) || 'Custom Location',
    subtitle:
      sanitizeBrandFreeText(raw.subtitle, 180) ||
      `${zones.length}-zone mapped space · ${hasFloor2 ? '2 Floors' : 'Single Floor'}`,
    floors: hasFloor2 ? 2 : 1,
    isDefaultGym: false,
    zones,
    createdAt: now,
    updatedAt: now,
  };
}

function mapCategoryToShotSize(category: SceneShotCategory): ShotSizeCode {
  switch (category) {
    case 'detail':
      return 'ECU';
    case 'close-up':
      return 'CU';
    case 'head-frame':
      return 'MCU';
    case 'light-frame':
      return 'MS';
    case 'environment':
    case 'wide':
      return 'WS';
    case 'impossible':
      return 'POV';
    case 'transition':
      return 'OTS';
  }
}

function inferCameraMove(text: string): CameraMovementKind {
  const lower = text.toLowerCase();
  if (/whip|pan|wipe/.test(lower)) return 'Whip-Pan';
  if (/orbit|arc|circle/.test(lower)) return 'Orbit';
  if (/push|dolly|forward|walk/.test(lower)) return 'Push-In';
  if (/track|slide|skim|lateral/.test(lower)) return 'Slide';
  if (/handheld|breath|raw/.test(lower)) return 'Handheld';
  return 'Static';
}

export function scenePlanToStoryboard(
  plan: ScenePlan,
  location: SceneLocation
): ProductionBoard {
  const now = new Date().toISOString();
  const vibeMeta = SCENE_VIBES.find((v) => v.id === plan.vibe) || SCENE_VIBES[0];
  const zoneMap = new Map(location.zones.map((z) => [z.id, z]));
  const shots = plan.shots.slice(0, 12);
  const segLen = Math.max(2, Math.round(plan.targetDurationSeconds / Math.max(1, shots.length)));

  const frames = shots.map((shot, idx) => {
    const startSec = idx * segLen;
    const endSec = Math.min(plan.targetDurationSeconds, (idx + 1) * segLen);
    const zone = zoneMap.get(shot.zoneId);
    const zoneLabel = zone ? `${zone.name} (F${zone.floor})` : `Floor ${shot.floor}`;

    return {
      id: `sb-scene-frame-${idx + 1}`,
      beatIndex: idx,
      timeSegment: shot.timecode || `0:${String(startSec).padStart(2, '0')}–0:${String(endSec).padStart(2, '0')}`,
      startSec,
      endSec,
      section: `${shot.shotCode} · ${shot.title}`,
      shotType: mapCategoryToShotSize(shot.category),
      cameraMove: inferCameraMove(`${shot.movementAndAction} ${shot.cameraPlacement}`),
      splitScreenMode: 'none' as const,
      splitLeftLabel: '',
      splitRightLabel: '',
      visualCue: `${zoneLabel} — ${shot.cameraPlacement} ${shot.movementAndAction}`,
      onScreenText: shot.onScreenText || '',
      spokenScript: `${shot.exerciseOrBeat} · ${shot.foregroundTrick}`,
      lightingNote: `${shot.lightingDirection} (${shot.lensAndSettings})`,
      bRollNote: `Solo tip: ${shot.soloRigTip} | Sound: ${shot.soundCue}`,
      framingMood: vibeMeta.colorMood,
      ...(shot.aiConceptImageDataUrl ? { aiImageDataUrl: shot.aiConceptImageDataUrl } : {}),
    };
  });

  const timelineCues = frames.map((f, idx) => ({
    id: `cue-scene-${idx + 1}`,
    startSec: f.startSec,
    endSec: f.endSec,
    title: f.section,
    actionNote: f.visualCue.slice(0, 220),
    onScreenText: f.onScreenText,
    cueType: (idx === 0 ? 'lighting' : 'shot') as 'shot' | 'lighting',
    color: idx % 2 === 0 ? '#e4e4e7' : '#7dd3fc',
    frameId: f.id,
  }));

  const canvasItems = [
    {
      id: 'memo-scene-arc',
      kind: 'memo' as const,
      x: 40,
      y: 40,
      width: 300,
      height: 170,
      title: `Scene Director · ${location.name}`,
      body: `${plan.visualStoryArc}\n\nLighting: ${plan.lightingBlueprint}`,
      accentColor: '#7dd3fc',
      zIndex: 1,
    },
    {
      id: 'memo-scene-notes',
      kind: 'checklist' as const,
      x: 370,
      y: 40,
      width: 310,
      height: 190,
      title: 'Location Shot Flow',
      body: shots
        .slice(0, 8)
        .map((s) => `[${s.shotCode}] ${s.title} — ${s.exerciseOrBeat}`)
        .join('\n'),
      accentColor: '#38bdf8',
      zIndex: 2,
    },
  ];

  const lightingPreset =
    LIGHTING_PRESETS.find((p) => p.mood === vibeMeta.colorMood) || LIGHTING_PRESETS[0];
  const lightingNodes = lightingPreset.nodes.map((node, idx) => ({
    ...node,
    id: `ln-scene-${idx + 1}`,
  }));

  return sanitizeProductionBoardForSync({
    id: `board-scene-${Date.now()}`,
    title: plan.title,
    subtitle: `${location.name} · ${vibeMeta.label}`,
    totalDurationSeconds: plan.targetDurationSeconds,
    aspectRatio: '9:16',
    lightingPresetName: vibeMeta.label,
    frames,
    lightingNodes,
    canvasItems,
    drawings: [],
    timelineCues,
    createdAt: now,
    updatedAt: now,
  });
}

const SIX_BEAT_TEMPLATE: Array<{ timeSegment: string; section: string }> = [
  { timeSegment: '0:00–0:06', section: 'Visual & Location Hook' },
  { timeSegment: '0:06–0:13', section: 'Tension & Setup' },
  { timeSegment: '0:13–0:20', section: 'Core Effort & Impossible Angle' },
  { timeSegment: '0:20–0:27', section: 'Mechanical Detail & Rhythm' },
  { timeSegment: '0:27–0:34', section: 'Scale & Light-Frame Payoff' },
  { timeSegment: '0:34–0:42', section: 'Quiet Outro & Loop' },
];

export function scenePlanToScriptBlueprint(
  plan: ScenePlan,
  location: SceneLocation,
  dayNumber = 31,
  seriesTotal = 30
): ScriptBlueprint {
  const now = new Date().toISOString();
  const zoneMap = new Map(location.zones.map((z) => [z.id, z]));
  const shots = plan.shots;

  // Group shots evenly into Cutline Studio's exact 6-beat structure
  const timeline: TimelineBeat[] = SIX_BEAT_TEMPLATE.map((slot, beatIdx) => {
    const startIdx = Math.floor((beatIdx * shots.length) / 6);
    const endIdx = Math.max(startIdx + 1, Math.floor(((beatIdx + 1) * shots.length) / 6));
    const bucket = shots.slice(startIdx, Math.min(shots.length, endIdx));
    const primary = bucket[0];
    const visualLines = bucket
      .map((s) => {
        const z = zoneMap.get(s.zoneId);
        return `[${s.shotCode} · ${z?.name || `Floor ${s.floor}`}] ${s.cameraPlacement} ${s.movementAndAction}`;
      })
      .join(' ');

    return {
      id: `beat-scene-${beatIdx + 1}`,
      timeSegment: primary?.timecode || slot.timeSegment,
      section: primary ? `${slot.section} (${primary.shotCode})` : slot.section,
      visualCue: visualLines || 'Architectural establishing shot.',
      onScreenText: bucket.find((b) => b.onScreenText)?.onScreenText || (beatIdx === 0 ? plan.title.toUpperCase().slice(0, 32) : ''),
      spokenScript: primary
        ? `${primary.exerciseOrBeat}: ${primary.foregroundTrick}`
        : 'Hold for clean atmospheric sound design.',
    };
  });

  const bRollList = shots
    .map((s) => {
      const z = zoneMap.get(s.zoneId);
      return `[${s.shotCode}] ${s.title} @ ${z?.name || `F${s.floor}`} (${s.lensAndSettings})`;
    })
    .join('\n');

  return {
    id: `script-scene-${Date.now()}`,
    dayNumber,
    seriesTotal,
    title: plan.title,
    subtitle: `${location.name} · ${plan.shots.length}-shot cinematic floor plan`,
    category: 'Scene Director Shoot',
    targetLength: `~${plan.targetDurationSeconds} seconds`,
    goal: plan.visualStoryArc,
    studioSetup: {
      framingAndLighting: plan.lightingBlueprint,
      bRollNeeded: bRollList,
    },
    timeline,
    caption: `${plan.title}\n\n${plan.visualStoryArc}\n\n#cinematography #filmmaking #gymfilm #solocreator`,
    source: 'generated',
    productionStage: 'scripted',
    createdAt: now,
    updatedAt: now,
  };
}

export function estimateScenePlanBytes(plan: ScenePlan): number {
  try {
    return new TextEncoder().encode(JSON.stringify(plan)).length;
  } catch {
    return JSON.stringify(plan).length * 2;
  }
}

export function sanitizeSceneLocationForSync(loc: SceneLocation): SceneLocation {
  const now = new Date().toISOString();
  return {
    id: loc.id.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 120) || `loc-${Date.now()}`,
    name: sanitizeBrandFreeText(loc.name, 140) || 'Mapped Location',
    subtitle: sanitizeBrandFreeText(loc.subtitle, 220),
    floors: loc.floors === 2 ? 2 : 1,
    ...(loc.isDefaultGym ? { isDefaultGym: true } : {}),
    ...(loc.referenceVideoUrl
      ? {
          referenceVideoUrl: (loc.referenceVideoUrl === LEGACY_GYM_WALKTHROUGH_VIDEO_URL
            ? DEFAULT_GYM_WALKTHROUGH_VIDEO_URL
            : loc.referenceVideoUrl
          ).slice(0, 300),
        }
      : {}),
    zones: (loc.zones || []).slice(0, 14).map((z, idx) => ({
      id: (z.id || `zone-${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 64),
      name: sanitizeBrandFreeText(z.name, 100) || `Zone ${idx + 1}`,
      floor: z.floor === 2 ? 2 : 1,
      zoneType: VALID_ZONE_TYPES.has(z.zoneType) ? z.zoneType : 'custom',
      bounds: {
        x: clampNumber(z.bounds?.x, -25, 25, 0),
        z: clampNumber(z.bounds?.z, -25, 25, 0),
        width: clampNumber(z.bounds?.width, 2, 30, 8),
        depth: clampNumber(z.bounds?.depth, 2, 30, 8),
      },
      lightingProfile: sanitizeBrandFreeText(z.lightingProfile, 260),
      description: sanitizeBrandFreeText(z.description, 500),
      equipment: (z.equipment || []).slice(0, 12).map((e) => sanitizeBrandFreeText(e, 80)).filter(Boolean),
      signatureAngles: (z.signatureAngles || []).slice(0, 8).map((a) => sanitizeBrandFreeText(a, 200)).filter(Boolean),
    })),
    createdAt: loc.createdAt || now,
    updatedAt: loc.updatedAt || now,
  };
}

export function sanitizeScenePlanForSync(plan: ScenePlan): ScenePlan {
  const now = new Date().toISOString();
  const base: ScenePlan = {
    id: plan.id.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 120) || `scene-${Date.now()}`,
    title: sanitizeBrandFreeText(plan.title, 180) || 'Untitled Scene Plan',
    subtitle: sanitizeBrandFreeText(plan.subtitle, 220),
    locationId: (plan.locationId || DEFAULT_TWO_FLOOR_GYM_LOCATION.id).slice(0, 128),
    workoutPreset: WORKOUT_PRESETS.some((p) => p.id === plan.workoutPreset) ? plan.workoutPreset : 'push',
    exercises: (plan.exercises || []).slice(0, 14).map((e) => sanitizeBrandFreeText(e, 100)).filter(Boolean),
    vibe: SCENE_VIBES.some((v) => v.id === plan.vibe) ? plan.vibe : 'moody-darkroom',
    targetDurationSeconds: Math.round(clampNumber(plan.targetDurationSeconds, 10, 300, 44)),
    directorNotes: sanitizeBrandFreeText(plan.directorNotes, 1200),
    visualStoryArc: sanitizeBrandFreeText(plan.visualStoryArc, 1200),
    lightingBlueprint: sanitizeBrandFreeText(plan.lightingBlueprint, 1200),
    shots: (plan.shots || []).slice(0, 18).map((s, idx) => ({
      id: (s.id || `shot-${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 64),
      orderIndex: idx,
      shotCode: (s.shotCode || getShotCodeForIndex(idx)).slice(0, 8),
      timecode: sanitizeBrandFreeText(s.timecode, 30),
      phase: VALID_PHASES.includes(s.phase) ? s.phase : 'Peak Effort',
      title: sanitizeBrandFreeText(s.title, 140) || `Shot ${getShotCodeForIndex(idx)}`,
      exerciseOrBeat: sanitizeBrandFreeText(s.exerciseOrBeat, 120),
      category: VALID_SHOT_CATEGORIES.has(s.category) ? s.category : 'wide',
      isImpossibleAngle: Boolean(s.isImpossibleAngle),
      zoneId: (s.zoneId || 'free-weights-mirror').slice(0, 80),
      floor: s.floor === 2 ? 2 : 1,
      cameraPos: {
        x: clampNumber(s.cameraPos?.x, -30, 30, 0),
        y: clampNumber(s.cameraPos?.y, 0, 15, 1.4),
        z: clampNumber(s.cameraPos?.z, -30, 30, 0),
      },
      targetPos: {
        x: clampNumber(s.targetPos?.x, -30, 30, 0),
        y: clampNumber(s.targetPos?.y, 0, 15, 1.4),
        z: clampNumber(s.targetPos?.z, -30, 30, 0),
      },
      cameraPlacement: sanitizeBrandFreeText(s.cameraPlacement, 380),
      lensAndSettings: sanitizeBrandFreeText(s.lensAndSettings, 160),
      lightingDirection: sanitizeBrandFreeText(s.lightingDirection, 320),
      movementAndAction: sanitizeBrandFreeText(s.movementAndAction, 380),
      foregroundTrick: sanitizeBrandFreeText(s.foregroundTrick, 320),
      soundCue: sanitizeBrandFreeText(s.soundCue, 220),
      soloRigTip: sanitizeBrandFreeText(s.soloRigTip, 280),
      ...(s.onScreenText ? { onScreenText: sanitizeBrandFreeText(s.onScreenText, 100) } : {}),
      filmed: Boolean(s.filmed),
      ...(typeof s.aiConceptImageDataUrl === 'string' &&
      s.aiConceptImageDataUrl.startsWith('data:image/') &&
      s.aiConceptImageDataUrl.length < 180_000
        ? { aiConceptImageDataUrl: s.aiConceptImageDataUrl }
        : {}),
    })),
    createdAt: plan.createdAt || now,
    updatedAt: plan.updatedAt || now,
  };

  // Enforce safe Firestore payload ceiling by stripping optional AI stills if oversized
  if (estimateScenePlanBytes(base) > SCENE_PLAN_SAFE_MAX_BYTES) {
    return {
      ...base,
      shots: base.shots.map((s) => {
        const copy = { ...s };
        delete copy.aiConceptImageDataUrl;
        return copy;
      }),
    };
  }
  return base;
}

export const BUILT_IN_STUDIO_ROOM_PRESETS: SceneLocation[] = [
  {
    id: 'preset-room-loft-window',
    name: 'Minimal Loft Studio (Natural Window)',
    subtitle: '3-zone apartment daylight & tungsten loft set',
    floors: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    zones: [
      {
        id: 'loft-window-key',
        name: 'South Tall Window Key Zone',
        floor: 1,
        zoneType: 'lounge',
        bounds: { x: -6, z: -4, width: 10, depth: 9 },
        lightingProfile: 'Soft north-side directional window light with deep negative fill opposite.',
        description: 'Tall industrial window key + matte black negative fill flag and low concrete bench.',
        equipment: ['Tall industrial window', 'Matte black negative fill flag', 'Low concrete bench'],
        signatureAngles: ['45° Rembrandt close-up facing window', 'Low wide silhouette against mullions'],
      },
      {
        id: 'loft-hero-desk',
        name: 'Concrete Island & Gear Table',
        floor: 1,
        zoneType: 'machines',
        bounds: { x: 6, z: -4, width: 10, depth: 9 },
        lightingProfile: 'Overhead practical pendant + warm 2700K tungsten accent lamp.',
        description: 'Concrete hero table with camera slider rig and practical tungsten desk lamp.',
        equipment: ['Concrete hero table', 'Camera slider rig', 'Warm practical desk lamp'],
        signatureAngles: ['Top-down flatlay of camera/lens swap', 'Eye-level rack focus over foreground coffee cup'],
      },
      {
        id: 'loft-corridor-walk',
        name: 'Entry Concrete Corridor',
        floor: 1,
        zoneType: 'entrance',
        bounds: { x: 0, z: 6, width: 18, depth: 7 },
        lightingProfile: 'Strong architectural leading lines with shafted rim light.',
        description: 'Textured concrete corridor leading into open steel doorway.',
        equipment: ['Textured concrete wall', 'Open steel doorway'],
        signatureAngles: ['Low 24mm push-in walk toward camera', 'Frame-within-a-frame doorway reveal'],
      },
    ],
  },
  {
    id: 'preset-darkroom-desk',
    name: 'Darkroom Edit Suite & Desk',
    subtitle: 'Controlled moody color-grading bay & lens shelf studio',
    floors: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    zones: [
      {
        id: 'darkroom-edit-bay',
        name: 'Color Grading Monitor Bay',
        floor: 1,
        zoneType: 'machines',
        bounds: { x: 0, z: -4, width: 12, depth: 8 },
        lightingProfile: 'Deep darkroom obsidian walls, warm 3000K bias backlight behind monitor, crisp cyan screen glow.',
        description: 'Ultrawide grading monitor desk with subtle tube key light for talking-head edit breakdowns.',
        equipment: ['Ultrawide color grading display', 'Color panel / mouse', 'Key tube light'],
        signatureAngles: ['Over-the-shoulder timeline scrub', 'Tight 50mm side profile lit by monitor glow'],
      },
      {
        id: 'darkroom-shelf-bg',
        name: 'Lens Shelf & Practical Wall',
        floor: 1,
        zoneType: 'free-weights',
        bounds: { x: 0, z: 5, width: 12, depth: 7 },
        lightingProfile: 'Soft rim light skimming matte black shelving and vintage film camera silhouette.',
        description: 'Matte dark cinema lens rack with practical warm Edison accent.',
        equipment: ['Cinema lens rack', 'Practical warm Edison bulb', 'Acoustic slat panels'],
        signatureAngles: ['Shallow f/1.8 talking-head opener with warm bokeh background'],
      },
    ],
  },
  {
    id: 'preset-urban-alley',
    name: 'Night Rain Alley & Neon Overpass',
    subtitle: 'High-contrast wet asphalt & corner neon storefront set',
    floors: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    zones: [
      {
        id: 'alley-wet-asphalt',
        name: 'Wet Asphalt Leading Corridor',
        floor: 1,
        zoneType: 'turf',
        bounds: { x: 0, z: -5, width: 9, depth: 14 },
        lightingProfile: 'High-contrast cyan/amber reflections off wet pavement, moody fog separation.',
        description: 'Narrow alley corridor with reflective puddles and overhead sodium backlight.',
        equipment: ['Reflective puddles', 'Brick/concrete side walls', 'Overhead sodium streetlight'],
        signatureAngles: ['Ultra-low 24mm puddle reflection tracking shot', '85mm compressed silhouette walk'],
      },
      {
        id: 'alley-storefront',
        name: 'Corner Neon Glass Storefront',
        floor: 1,
        zoneType: 'exterior',
        bounds: { x: 0, z: 8, width: 14, depth: 7 },
        lightingProfile: 'Rich turquoise & amber neon practical spill onto face and wet jacket.',
        description: 'Night glass storefront corner for reflections and turn-around hooks.',
        equipment: ['Glass reflection window', 'Corner crosswalk light'],
        signatureAngles: ['35mm moody stop-and-turn hook framed through neon reflection'],
      },
    ],
  },
];

