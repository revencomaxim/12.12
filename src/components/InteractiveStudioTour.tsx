import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Calendar,
  Clapperboard,
  Flame,
  Globe,
  Layers,
  Lightbulb,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Rocket,
  Sparkles,
  Target,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type { CreatorProfile } from '../utils/onboardingUtils';
import { useLanguage } from '../i18n/LanguageContext';
import type { AppLanguage } from '../i18n/translations';
import { computeTourSpotlightAndCamera } from '../utils/tourGeometryUtils';

export type TourNavigationTab = 'home' | 'aiboard' | 'brainstorm' | 'library' | 'studio';

export interface InteractiveStudioTourProps {
  open: boolean;
  creatorProfile?: CreatorProfile | null;
  activeTab: string;
  onNavigateTab: (tab: TourNavigationTab) => void;
  onSkipTour: () => void;
  onFinishTour: (prefillHook: string) => void;
}

type CalloutIconKey =
  | 'sparkles'
  | 'calendar'
  | 'chart'
  | 'layers'
  | 'lightbulb'
  | 'book'
  | 'clapperboard'
  | 'bot'
  | 'zap'
  | 'target'
  | 'flame'
  | 'wand'
  | 'globe'
  | 'rocket';

interface FloatingCallout {
  id: string;
  icon: CalloutIconKey;
  accent: 'amber' | 'teal' | 'emerald';
  title: string;
  body: string;
  slot: 'top-left' | 'top-right' | 'mid-left' | 'mid-right';
}

interface TourChapter {
  id: string;
  stepNumber: number;
  durationSec: number;
  sectionTag: string;
  headline: string;
  story: string;
  hopeNote: string;
  tab: TourNavigationTab;
  selector: string;
  fallbackSelector?: string;
  cameraMode: 'wide' | 'zoom';
  zoomScale: number;
  callouts: FloatingCallout[];
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface CameraState {
  scale: number;
  tx: number;
  ty: number;
  scrollY: number;
}

const DEFAULT_CAMERA: CameraState = { scale: 1, tx: 0, ty: 0, scrollY: 0 };

function renderCalloutIcon(icon: CalloutIconKey, className: string) {
  switch (icon) {
    case 'calendar':
      return <Calendar className={className} />;
    case 'chart':
      return <BarChart3 className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'lightbulb':
      return <Lightbulb className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'clapperboard':
      return <Clapperboard className={className} />;
    case 'bot':
      return <Bot className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'target':
      return <Target className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'wand':
      return <Wand2 className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'rocket':
      return <Rocket className={className} />;
    default:
      return <Sparkles className={className} />;
  }
}

function buildChapters(
  language: AppLanguage,
  nicheShort: string,
  goalLabel: string,
  hasViralDNA: boolean
): TourChapter[] {
  if (language === 'ro') {
    return [
      {
        id: 'welcome-hq',
        stepNumber: 1,
        durationSec: 20,
        sectionTag: 'Centrul Tău de Azi',
        headline: 'Un loc liniștit în care știi exact ce creezi azi',
        story: `Fără haos și fără presiune inutilă. Studioul tău este deja calibrat pentru ${nicheShort}, ca fiecare zi să te ducă mai aproape de ${goalLabel}.`,
        hopeNote: 'Când ai claritate din prima minută, consecvența devine naturală.',
        tab: 'home',
        selector: '[data-tour="today-hq-roadmap"]',
        cameraMode: 'wide',
        zoomScale: 1,
        callouts: [
          {
            id: 'ro-hq-1',
            icon: 'flame',
            accent: 'amber',
            title: 'Sprinturi de Focus de 25 min',
            body: 'Alege un singur pas clar și termină-l fără distrageri — progresul mic zilnic construiește rezultate mari.',
            slot: 'top-left',
          },
          {
            id: 'ro-hq-2',
            icon: 'calendar',
            accent: 'teal',
            title: 'Calendar Vizual pe Săptămână',
            body: 'Planifică filmări, editări și postări într-o secundă și vezi exact ritmul tău real.',
            slot: 'top-right',
          },
          {
            id: 'ro-hq-3',
            icon: 'globe',
            accent: 'emerald',
            title: 'Română & Engleză Instant',
            body: 'Schimbă limba interfeței oricând din bara de sus ca să lucrezi exact așa cum gândești.',
            slot: 'mid-right',
          },
        ],
      },
      {
        id: 'ig-pulse',
        stepNumber: 2,
        durationSec: 24,
        sectionTag: 'Puls Real Instagram',
        headline: 'Cifre adevărate, decizii cu încredere',
        story:
          'Ne apropiem de Pulsul Instagram: citește live urmăritorii, like-urile și comentariile reale și îți permite să introduci exact vizionările tale din Insights.',
        hopeNote: 'Zero numere inventate — vezi ce funcționează cu adevărat și repeți cu succes.',
        tab: 'home',
        selector: '[data-tour="ig-pulse-panel"]',
        cameraMode: 'zoom',
        zoomScale: 1.13,
        callouts: [
          {
            id: 'ro-ig-1',
            icon: 'chart',
            accent: 'teal',
            title: '100% Vizionări Reale',
            body: 'Când Instagram ascunde redările publice, apasă „+ Vizionări reale” pe orice Reel pentru cifra exactă din Insights.',
            slot: 'top-left',
          },
          {
            id: 'ro-ig-2',
            icon: 'sparkles',
            accent: 'amber',
            title: 'Tipare Săptămânale AI',
            body: 'Îți arată limpede ce subiecte și ritmuri ți-au adus cea mai bună reacție din partea audienței.',
            slot: 'top-right',
          },
          {
            id: 'ro-ig-3',
            icon: 'zap',
            accent: 'emerald',
            title: 'Trimitere Directă în Calendar',
            body: 'Transformă concluziile în acțiuni programate sau idei noi pe Tabla de Strategie cu un singur click.',
            slot: 'mid-right',
          },
        ],
      },
      {
        id: 'strategy-board',
        stepNumber: 3,
        durationSec: 24,
        sectionTag: 'Tablă de Strategie',
        headline: 'Transformă inspirația în avantajul tău vizual',
        story: hasViralDNA
          ? `Tabla ta păstrează deja ADN-ul tău din ${nicheShort} și tiparele clipurilor tale câștigătoare. Conectează orice grup direct la chat-ul AI.`
          : `Adună idei bune, referințe din ${nicheShort} și notițe vocale pe aceeași planșă. Conectează-le la AI ca fiecare propunere să pornească din dovezi reale.`,
        hopeNote: 'Nu mai pierzi ideile bune prin zeci de foldere sau salvări uitate.',
        tab: 'aiboard',
        selector: '[data-tour="strategy-board-stage"]',
        fallbackSelector: '[data-tour="strategy-board"]',
        cameraMode: 'zoom',
        zoomScale: 1.04,
        callouts: [
          {
            id: 'ro-board-1',
            icon: 'layers',
            accent: 'amber',
            title: 'Planșă Vizuală Vie',
            body: 'Organizează link-uri, capturi, unghiuri și idei într-un singur loc ușor de urmărit.',
            slot: 'top-left',
          },
          {
            id: 'ro-board-2',
            icon: 'wand',
            accent: 'teal',
            title: 'Conectare 1-Click la AI',
            body: 'Leagă grupul tău de referințe la chat și primește hook-uri inspirate din ce chiar prinde.',
            slot: 'top-right',
          },
        ],
      },
      {
        id: 'brainstorm',
        stepNumber: 4,
        durationSec: 24,
        sectionTag: 'Brainstorm & Hook-uri',
        headline: 'Nu te mai blochezi niciodată în fața paginii goale',
        story: `Scrie un gând brut sau alege o scânteie calibrată pe ${nicheShort}. Brainstorm îl transformă rapid în unghiuri curajoase și prime 2 secunde imposibil de ignorat.`,
        hopeNote: 'O singură idee bună poate aprinde o săptămână întreagă de postări puternice.',
        tab: 'brainstorm',
        selector: '[data-tour="brainstorm-studio"]',
        cameraMode: 'zoom',
        zoomScale: 1.05,
        callouts: [
          {
            id: 'ro-br-1',
            icon: 'lightbulb',
            accent: 'amber',
            title: 'Unghiuri care Opresc Scroll-ul',
            body: 'Primești variante A/B de deschidere gândite exact pentru oamenii pe care vrei să îi atragi.',
            slot: 'top-left',
          },
          {
            id: 'ro-br-2',
            icon: 'zap',
            accent: 'teal',
            title: 'Direct în Scenariu',
            body: 'Îți place o idee? Cu un click o trimiți direct în Studio, gata structurată pe secunde.',
            slot: 'top-right',
          },
        ],
      },
      {
        id: 'vault',
        stepNumber: 5,
        durationSec: 22,
        sectionTag: 'Arhiva de Referințe',
        headline: 'Fiecare reușită face studioul tău mai inteligent',
        story: `Arhiva păstrează ADN-ul tău de stil, structurile pentru ${nicheShort} și toate scenariile tale câștigătoare. Clonează orice formulă dovedită într-o clipă.`,
        hopeNote: 'Munca ta bună se adună în timp și devine propria ta bibliotecă de creștere.',
        tab: 'library',
        selector: '[data-tour="reference-vault-content"]',
        fallbackSelector: '[data-tour="reference-vault"]',
        cameraMode: 'zoom',
        zoomScale: 1.05,
        callouts: [
          {
            id: 'ro-vault-1',
            icon: 'book',
            accent: 'teal',
            title: 'ADN-ul Tău de Stil',
            body: 'Păstrează tonul, ritmul și modul tău autentic de a vorbi în fiecare material nou.',
            slot: 'top-left',
          },
          {
            id: 'ro-vault-2',
            icon: 'target',
            accent: 'amber',
            title: 'Reutilizează Ce Funcționează',
            body: 'Când un video prinde bine, îl salvezi aici și îi replici structura fără efort.',
            slot: 'top-right',
          },
        ],
      },
      {
        id: 'script-studio',
        stepNumber: 6,
        durationSec: 24,
        sectionTag: 'Studio Scenarii',
        headline: 'De la scânteie brută la video gata de filmat',
        story:
          'Studio Scenarii împarte ideea ta în momente clare, ușor de ajustat — poți schimba începutul, scurta mijlocul, transforma în Carusel sau deschide Teleprompterul.',
        hopeNote: 'Intri în fața camerei relaxat, știind exact ce spui și de ce va prinde.',
        tab: 'studio',
        selector: '[data-tour="script-studio-timeline"]',
        fallbackSelector: '[data-tour="script-studio"]',
        cameraMode: 'zoom',
        zoomScale: 1.06,
        callouts: [
          {
            id: 'ro-sc-1',
            icon: 'clapperboard',
            accent: 'amber',
            title: 'Ritm Pas cu Pas',
            body: 'Vezi vizual deschiderea, tensiunea și finalul, ca fiecare secundă să păstreze atenția.',
            slot: 'top-left',
          },
          {
            id: 'ro-sc-2',
            icon: 'sparkles',
            accent: 'teal',
            title: 'Video + Carusel + Teleprompter',
            body: 'Un singur scenariu devine rapid și carusel salvabil, și text gata de citit la filmare.',
            slot: 'top-right',
          },
        ],
      },
      {
        id: 'copilot',
        stepNumber: 7,
        durationSec: 22,
        sectionTag: 'Agent AI Personal',
        headline: 'Un partener creativ care chiar îți cunoaște povestea',
        story: `Apasă AI Agent din bara de sus pe orice pagină. Îți știe profilul de ${nicheShort}, vocea, calendarul și ideile — și poate face acțiuni reale în locul tău.`,
        hopeNote: 'Nu trebuie să mai explici niciodată de la zero cine ești sau ce creezi.',
        tab: 'home',
        selector: '[data-tour="copilot-btn"]',
        fallbackSelector: '[data-tour="copilot-drawer"]',
        cameraMode: 'zoom',
        zoomScale: 1,
        callouts: [
          {
            id: 'ro-cop-1',
            icon: 'bot',
            accent: 'teal',
            title: 'Mereu la Un Click Distanță',
            body: 'Cere un hook mai puternic, o reprogramare rapidă sau o idee nouă chiar în timp ce lucrezi.',
            slot: 'mid-left',
          },
          {
            id: 'ro-cop-2',
            icon: 'wand',
            accent: 'amber',
            title: 'Acționează Direct în Studio',
            body: 'Poate salva notițe, crea scenarii sau trimite idei direct pe Tabla ta de Strategie.',
            slot: 'mid-right',
          },
        ],
      },
      {
        id: 'finale-launch',
        stepNumber: 8,
        durationSec: 20,
        sectionTag: 'Ești Pregătit',
        headline: 'Următorul tău pas mare începe cu o singură postare',
        story: `Tot sistemul lucrează acum discret în spatele scenei pentru ${nicheShort}. Poți oricând să actualizezi profilul sau să revezi acest tur din Setări.`,
        hopeNote: 'Hai să deschidem Brainstorm cu primul tău unghi pregătit — ai tot ce îți trebuie.',
        tab: 'home',
        selector: '[data-tour="settings-btn"]',
        fallbackSelector: '[data-tour="today-hq-roadmap"]',
        cameraMode: 'wide',
        zoomScale: 1,
        callouts: [
          {
            id: 'ro-fin-1',
            icon: 'rocket',
            accent: 'amber',
            title: 'Primul Tău Succes Te Așteaptă',
            body: 'Apasă butonul de mai jos și intrăm direct în Brainstorm cu un unghi pregătit special pentru tine.',
            slot: 'top-left',
          },
          {
            id: 'ro-fin-2',
            icon: 'sparkles',
            accent: 'teal',
            title: 'Evoluează Odată Cu Tine',
            body: 'Când un clip nou devine viral sau îți schimbi direcția, recalibrezi profilul în 30 de secunde.',
            slot: 'top-right',
          },
        ],
      },
    ];
  }

  return [
    {
      id: 'welcome-hq',
      stepNumber: 1,
      durationSec: 20,
      sectionTag: 'Today HQ',
      headline: 'A calmer way to build momentum every single day',
      story: `Welcome inside your studio. Everything behind the scenes is already tuned for ${nicheShort}—so you spend your energy creating toward ${goalLabel}, not guessing what comes next.`,
      hopeNote: 'When your next move is crystal clear, consistency starts feeling effortless.',
      tab: 'home',
      selector: '[data-tour="today-hq-roadmap"]',
      cameraMode: 'wide',
      zoomScale: 1,
      callouts: [
        {
          id: 'en-hq-1',
          icon: 'flame',
          accent: 'amber',
          title: '25-Min Focus Sprints',
          body: 'Pick one realistic task and finish it calmly—small daily wins build unstoppable creative momentum.',
          slot: 'top-left',
        },
        {
          id: 'en-hq-2',
          icon: 'calendar',
          accent: 'teal',
          title: 'Visual Weekly Planner',
          body: 'Map out shoots, edits, and posts in seconds so your best ideas actually reach your audience.',
          slot: 'top-right',
        },
        {
          id: 'en-hq-3',
          icon: 'globe',
          accent: 'emerald',
          title: 'Switch Languages Anytime',
          body: 'Flip between English and Romanian right from the top bar so your workspace feels like home.',
          slot: 'mid-right',
        },
      ],
    },
    {
      id: 'ig-pulse',
      stepNumber: 2,
      durationSec: 24,
      sectionTag: 'Real Instagram Pulse',
      headline: 'Real numbers that give you real confidence',
      story:
        "Let's zoom into Daily Instagram Pulse. It pulls your live followers, likes, and comments—and lets you verify exact Reels views from Instagram Insights with one tap.",
      hopeNote: 'Zero fabricated metrics—just honest feedback so you double down on what truly connects.',
      tab: 'home',
      selector: '[data-tour="ig-pulse-panel"]',
      cameraMode: 'zoom',
      zoomScale: 1.13,
      callouts: [
        {
          id: 'en-ig-1',
          icon: 'chart',
          accent: 'teal',
          title: '100% Honest Real Views',
          body: 'When Instagram hides public play counts, tap "+ Real Views" on any Reel to log your exact Insights number.',
          slot: 'top-left',
        },
        {
          id: 'en-ig-2',
          icon: 'sparkles',
          accent: 'amber',
          title: 'Weekly AI Pattern Brief',
          body: 'Spots the exact hooks, topics, and pacing your audience responded to most this week.',
          slot: 'top-right',
        },
        {
          id: 'en-ig-3',
          icon: 'zap',
          accent: 'emerald',
          title: '1-Click Schedule & Wire',
          body: 'Turn real insights directly into calendar reminders or fresh ideas on your Strategy Board.',
          slot: 'mid-right',
        },
      ],
    },
    {
      id: 'strategy-board',
      stepNumber: 3,
      durationSec: 24,
      sectionTag: 'Strategy Board',
      headline: 'Turn your best inspiration into a living creative engine',
      story: hasViralDNA
        ? `Your visual board already holds your ${nicheShort} DNA and winning video patterns. Drop extra references or voice notes in, then wire them straight into AI Chat.`
        : `Collect standout ${nicheShort} posts, voice thoughts, and brand pillars on one open canvas. Wire any group straight to AI so every new idea is backed by real proof.`,
      hopeNote: 'Your sharpest references finally work for you instead of getting buried in saved folders.',
      tab: 'aiboard',
      selector: '[data-tour="strategy-board-stage"]',
      fallbackSelector: '[data-tour="strategy-board"]',
      cameraMode: 'zoom',
      zoomScale: 1.07,
      callouts: [
        {
          id: 'en-board-1',
          icon: 'layers',
          accent: 'amber',
          title: 'Visual Creative Canvas',
          body: 'Group winning posts, screenshots, and rough angles visually so patterns jump off the screen.',
          slot: 'top-left',
        },
        {
          id: 'en-board-2',
          icon: 'wand',
          accent: 'teal',
          title: 'Wire Proof to AI Chat',
          body: 'Connect any cluster to chat and generate fresh angles inspired by real winners—never generic templates.',
          slot: 'top-right',
        },
      ],
    },
    {
      id: 'brainstorm',
      stepNumber: 4,
      durationSec: 24,
      sectionTag: 'Ideas & Brainstorm',
      headline: 'Never stare at a blank page wondering what to post',
      story: `Drop a quick half-formed thought or tap a tailored ${nicheShort} spark. Guided Brainstorm shapes it into bold perspectives and scroll-stopping opening lines in seconds.`,
      hopeNote: 'One genuine spark is all it takes to unlock a full week of resonant content.',
      tab: 'brainstorm',
      selector: '[data-tour="brainstorm-studio"]',
      cameraMode: 'zoom',
      zoomScale: 1.08,
      callouts: [
        {
          id: 'en-br-1',
          icon: 'lightbulb',
          accent: 'amber',
          title: 'Scroll-Stopping Hook Lab',
          body: 'Tests multiple opening angles tailored to your exact niches, voice, and audience psychology.',
          slot: 'top-left',
        },
        {
          id: 'en-br-2',
          icon: 'zap',
          accent: 'teal',
          title: 'Instant Draft Handoff',
          body: 'Love an angle? Send it straight into Script Studio with a single click—zero copy-pasting.',
          slot: 'top-right',
        },
      ],
    },
    {
      id: 'vault',
      stepNumber: 5,
      durationSec: 22,
      sectionTag: 'Reference Vault',
      headline: 'Every win makes your studio smarter over time',
      story: `Your Vault safeguards your ${nicheShort} Style DNA, reusable frameworks, and every top-performing script you mark as a winner so you can clone what already works.`,
      hopeNote: 'Instead of starting from zero every week, your creative breakthroughs compound.',
      tab: 'library',
      selector: '[data-tour="reference-vault-content"]',
      fallbackSelector: '[data-tour="reference-vault"]',
      cameraMode: 'zoom',
      zoomScale: 1.08,
      callouts: [
        {
          id: 'en-vault-1',
          icon: 'book',
          accent: 'teal',
          title: 'Living Style DNA',
          body: 'Captures your natural phrasing, rhythm, and tone so every draft genuinely sounds like you.',
          slot: 'top-left',
        },
        {
          id: 'en-vault-2',
          icon: 'target',
          accent: 'amber',
          title: 'Clone Proven Blueprints',
          body: 'Turn your past winners into repeatable structures whenever you need a reliable high-performer.',
          slot: 'top-right',
        },
      ],
    },
    {
      id: 'script-studio',
      stepNumber: 6,
      durationSec: 24,
      sectionTag: 'Script Studio',
      headline: 'Shape rough thoughts into camera-ready stories',
      story:
        'Script Studio lays out every post beat by beat—making it effortless to sharpen your opening, tighten pacing, spin into a high-save Carousel, or launch Teleprompter mode.',
      hopeNote: 'Hit record feeling calm, prepared, and proud of what you are about to share.',
      tab: 'studio',
      selector: '[data-tour="script-studio-timeline"]',
      fallbackSelector: '[data-tour="script-studio"]',
      cameraMode: 'zoom',
      zoomScale: 1.07,
      callouts: [
        {
          id: 'en-sc-1',
          icon: 'clapperboard',
          accent: 'amber',
          title: 'Beat-by-Beat Pacing',
          body: 'Spot slow lines instantly and fine-tune your hook, story arc, and closing call-to-action.',
          slot: 'top-left',
        },
        {
          id: 'en-sc-2',
          icon: 'sparkles',
          accent: 'teal',
          title: '1-Click Carousel & Teleprompter',
          body: 'Multiply one strong idea into a swipe deck or film smoothly right from your screen.',
          slot: 'top-right',
        },
      ],
    },
    {
      id: 'copilot',
      stepNumber: 7,
      durationSec: 22,
      sectionTag: 'YouTuMax AI Agent',
      headline: 'A thoughtful creative partner who already knows your voice',
      story: `Spotlighting YouTuMax AI Agent in your top bar—it already knows your ${nicheShort} profile, skills, boards, and calendar, ready to rewrite a line or schedule your next post.`,
      hopeNote: 'Ask naturally from any screen without ever repeating your backstory.',
      tab: 'home',
      selector: '[data-tour="copilot-btn"]',
      fallbackSelector: '[data-tour="copilot-drawer"]',
      cameraMode: 'wide',
      zoomScale: 1,
      callouts: [
        {
          id: 'en-cop-1',
          icon: 'bot',
          accent: 'teal',
          title: 'Context-Aware Anywhere',
          body: 'Open from any tab for fast hook rewrites, niche research, or calm strategic direction.',
          slot: 'mid-left',
        },
        {
          id: 'en-cop-2',
          icon: 'wand',
          accent: 'amber',
          title: 'Takes Real Action For You',
          body: 'Ask it to create a note, schedule a filming slot, or drop ideas straight onto your Strategy Board.',
          slot: 'mid-right',
        },
      ],
    },
    {
      id: 'finale-launch',
      stepNumber: 8,
      durationSec: 20,
      sectionTag: 'Ready To Create',
      headline: 'Your next breakthrough starts with just one great post',
      story: `Everything is calibrated silently in the background for ${nicheShort}. You can update your profile, add new viral winners, or replay this interactive preview anytime in Settings.`,
      hopeNote: "Let's jump straight into Brainstorm with your first tailored hook waiting for you.",
      tab: 'home',
      selector: '[data-tour="settings-btn"]',
      fallbackSelector: '[data-tour="today-hq-roadmap"]',
      cameraMode: 'wide',
      zoomScale: 1,
      callouts: [
        {
          id: 'en-fin-1',
          icon: 'rocket',
          accent: 'amber',
          title: 'Launch Into Your First Win',
          body: 'Tap below to open Brainstorm with a custom opening angle already loaded for your audience.',
          slot: 'top-left',
        },
        {
          id: 'en-fin-2',
          icon: 'sparkles',
          accent: 'teal',
          title: 'Grows Alongside You',
          body: 'Whenever a post takes off or your focus shifts, update your AI profile in 30 seconds.',
          slot: 'top-right',
        },
      ],
    },
  ];
}

export const InteractiveStudioTour: React.FC<InteractiveStudioTourProps> = ({
  open,
  creatorProfile,
  activeTab,
  onNavigateTab,
  onSkipTour,
  onFinishTour,
}) => {
  const { language, setLanguage, t } = useLanguage();
  const prefersReducedMotion = useReducedMotion();
  const [chapterIndex, setChapterIndex] = useState<number>(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(true);
  const [zoomEnabled, setZoomEnabled] = useState<boolean>(true);
  const [chapterElapsedMs, setChapterElapsedMs] = useState<number>(0);
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [cameraState, setCameraState] = useState<CameraState>(DEFAULT_CAMERA);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  const lastTickRef = useRef<number>(0);

  const nicheLabel =
    creatorProfile?.aiContext?.nicheLabel ||
    creatorProfile?.niche ||
    (language === 'ro' ? 'nișa ta' : 'your niche');
  const nicheShort = nicheLabel.length > 42 ? `${nicheLabel.slice(0, 40)}…` : nicheLabel;
  const goalLabel =
    creatorProfile?.aiContext?.primaryGoalLabel ||
    (language === 'ro' ? 'creștere constantă pe Instagram' : 'consistent Instagram growth');
  const hasViralDNA = Boolean(
    creatorProfile?.viralVideoInsights &&
      (creatorProfile.viralVideoInsights.provenHooks.length > 0 ||
        creatorProfile.viralVideoInsights.winningTopics.length > 0)
  );
  const topHookAngle =
    creatorProfile?.viralVideoInsights?.provenHooks?.[0] ||
    creatorProfile?.aiContext?.viralHookAngles?.[0]?.hookLine ||
    (language === 'ro'
      ? `O perspectivă surprinzătoare din ${nicheLabel} care oprește scroll-ul în 2 secunde`
      : `Contrarian ${nicheLabel} breakdown that stops the scroll in 2 seconds`);

  const chapters = useMemo(
    () => buildChapters(language, nicheShort, goalLabel, hasViralDNA),
    [language, nicheShort, goalLabel, hasViralDNA]
  );

  const currentChapter = chapters[chapterIndex] || chapters[0];
  const isLastChapter = chapterIndex === chapters.length - 1;

  const getCameraStageEl = (): HTMLElement | null =>
    document.getElementById('studio-tour-content-stage') ||
    document.getElementById('studio-tour-camera-stage');

  // Helper to apply/reset smooth GPU camera zoom transform on the content stage (keeping TopBar stationary & crisp)
  const applyStageCamera = useCallback(
    (cam: CameraState, instant = false) => {
      if (typeof document === 'undefined') return;
      const stage = getCameraStageEl();
      if (!stage) return;

      if (cam.scale === 1 && cam.tx === 0 && cam.ty === 0) {
        stage.style.transition =
          instant || prefersReducedMotion
            ? 'none'
            : 'transform 460ms cubic-bezier(0.22, 1, 0.36, 1)';
        stage.style.transformOrigin = '0px 0px';
        stage.style.transform = '';
        stage.style.willChange = '';
      } else {
        stage.style.willChange = 'transform';
        stage.style.transformOrigin = '0px 0px';
        stage.style.transition =
          instant || prefersReducedMotion
            ? 'none'
            : 'transform 620ms cubic-bezier(0.22, 1, 0.36, 1)';
        stage.style.transform = `translate3d(${cam.tx.toFixed(1)}px, ${cam.ty.toFixed(1)}px, 0) scale(${cam.scale.toFixed(3)})`;
      }
      setCameraState(cam);
    },
    [prefersReducedMotion]
  );

  const resetStageCameraImmediately = useCallback(() => {
    if (typeof document === 'undefined') return;
    for (const id of ['studio-tour-content-stage', 'studio-tour-camera-stage']) {
      const stage = document.getElementById(id);
      if (stage) {
        stage.style.transition = '';
        stage.style.transformOrigin = '';
        stage.style.transform = '';
        stage.style.willChange = '';
      }
    }
    setCameraState(DEFAULT_CAMERA);
  }, []);

  // Lock horizontal overflow without breaking sticky TopBar while tour is open
  useEffect(() => {
    if (!open) {
      resetStageCameraImmediately();
      return;
    }
    setChapterIndex(0);
    setChapterElapsedMs(0);
    setIsAutoPlaying(!prefersReducedMotion);
    setZoomEnabled(true);

    const prevOverflowX = document.documentElement.style.overflowX;
    document.documentElement.style.overflowX = 'clip';

    return () => {
      document.documentElement.style.overflowX = prevOverflowX;
      resetStageCameraImmediately();
    };
  }, [open, prefersReducedMotion, resetStageCameraImmediately]);

  // Auto-switch workspace tab when advancing chapters
  useEffect(() => {
    if (!open) return;
    if (activeTab !== currentChapter.tab) {
      onNavigateTab(currentChapter.tab);
    }
  }, [open, currentChapter.tab, activeTab, onNavigateTab]);

  // Measure target untransformed rect, scroll cleanly, then spotlight/zoom once without mid-transition jumps
  const focusCurrentChapter = useCallback(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setViewport({ w: vw, h: vh });

    const stage = getCameraStageEl();
    if (stage) {
      stage.style.transition = 'none';
      stage.style.transform = '';
      stage.style.transformOrigin = '0px 0px';
    }

    const findVisibleEl = (selector?: string): HTMLElement | null => {
      if (!selector) return null;
      const matches = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
      for (const candidate of matches) {
        const r = candidate.getBoundingClientRect();
        if (r.width >= 10 && r.height >= 10) return candidate;
      }
      return null;
    };

    const el =
      findVisibleEl(currentChapter.selector) || findVisibleEl(currentChapter.fallbackSelector);

    if (!el) {
      setTargetRect(null);
      applyStageCamera(DEFAULT_CAMERA, false);
      return;
    }

    const rawRect = el.getBoundingClientRect();
    const isTopBarEl = Boolean(el.closest('header'));
    if (!isTopBarEl) {
      const needsScroll = rawRect.top < 76 || rawRect.bottom > vh - 196;
      if (needsScroll) {
        el.scrollIntoView({ behavior: 'auto', block: 'center' });
      }
    }

    const baseRect = el.getBoundingClientRect();
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const result = computeTourSpotlightAndCamera({
      rect: {
        left: baseRect.left,
        top: baseRect.top,
        width: baseRect.width,
        height: baseRect.height,
      },
      viewport: { w: vw, h: vh },
      zoomEnabled,
      prefersReducedMotion: Boolean(prefersReducedMotion),
      cameraMode: currentChapter.cameraMode,
      zoomScale: currentChapter.zoomScale,
      isTopBarTarget: isTopBarEl,
    });

    if (stage) {
      void stage.offsetHeight;
    }
    applyStageCamera({ scale: result.scale, tx: result.tx, ty: result.ty, scrollY }, false);
    setTargetRect(result.spotlight);
  }, [
    currentChapter.selector,
    currentChapter.fallbackSelector,
    currentChapter.cameraMode,
    currentChapter.zoomScale,
    zoomEnabled,
    prefersReducedMotion,
    applyStageCamera,
  ]);

  useLayoutEffect(() => {
    if (!open) return;
    // Wait until the requested tab actually mounts before measuring, avoiding Next->switch->jump glitches
    if (activeTab !== currentChapter.tab) {
      setTargetRect(null);
      resetStageCameraImmediately();
      return;
    }

    const timer = window.setTimeout(() => focusCurrentChapter(), 230);
    const onResize = () => focusCurrentChapter();
    window.addEventListener('resize', onResize);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, [
    open,
    chapterIndex,
    activeTab,
    currentChapter.tab,
    zoomEnabled,
    focusCurrentChapter,
    resetStageCameraImmediately,
  ]);

  // Smooth Auto-Play progress loop
  useEffect(() => {
    if (!open || !isAutoPlaying) return;
    const chapterDurationMs = currentChapter.durationSec * 1000;
    lastTickRef.current = performance.now();

    let rafId = 0;
    const tick = (now: number) => {
      const dt = Math.min(now - lastTickRef.current, 120);
      lastTickRef.current = now;

      setChapterElapsedMs((prev) => {
        const next = prev + dt;
        if (next >= chapterDurationMs) {
          if (chapterIndex < chapters.length - 1) {
            setChapterIndex((idx) => idx + 1);
            return 0;
          }
          setIsAutoPlaying(false);
          return chapterDurationMs;
        }
        return next;
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, isAutoPlaying, chapterIndex, chapters.length, currentChapter.durationSec]);

  const handleGoToChapter = useCallback(
    (idx: number, keepPlaying = false) => {
      const safeIdx = Math.max(0, Math.min(chapters.length - 1, idx));
      setChapterIndex(safeIdx);
      setChapterElapsedMs(0);
      if (!keepPlaying) setIsAutoPlaying(false);
    },
    [chapters.length]
  );

  // Keyboard shortcuts: Esc to exit, Left/Right to navigate, Space to toggle Auto-Play
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSkipTour();
      } else if (e.key === 'ArrowRight') {
        if (chapterIndex < chapters.length - 1) handleGoToChapter(chapterIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        if (chapterIndex > 0) handleGoToChapter(chapterIndex - 1);
      } else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        setIsAutoPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, chapterIndex, chapters.length, handleGoToChapter, onSkipTour]);

  if (!open || typeof document === 'undefined') return null;

  const isMobile = viewport.w < 768;
  const chapterProgressPct = Math.min(
    100,
    Math.round((chapterElapsedMs / (currentChapter.durationSec * 1000)) * 100)
  );
  const isCurrentlyZoomed = cameraState.scale > 1.01;

  // Smart non-overlapping floating pop-up callout placement (desktop)
  const getCalloutPositionStyle = (slot: FloatingCallout['slot']): React.CSSProperties => {
    const bubbleW = 264;
    const marginX = 20;
    const topSafe = 66;
    const midSafe = Math.max(topSafe + 132, Math.min(viewport.h * 0.44, viewport.h - 330));

    switch (slot) {
      case 'top-left':
        return { top: topSafe, left: marginX, width: bubbleW };
      case 'top-right':
        return { top: topSafe, right: marginX, width: bubbleW };
      case 'mid-left':
        return { top: midSafe, left: marginX, width: bubbleW };
      case 'mid-right':
      default:
        return { top: midSafe, right: marginX, width: bubbleW };
    }
  };

  return (
    <OverlayPortal tier="TOAST_TOOLTIP" overlayId="interactive-studio-tour" lockScroll>
    <div
      data-testid="interactive-studio-tour"
      role="dialog"
      aria-modal="true"
      aria-label={`${currentChapter.sectionTag}: ${currentChapter.headline}`}
      className={`fixed inset-0 w-full h-[100dvh] overflow-hidden ${LAYER_CLASS.TOAST_TOOLTIP} pointer-events-auto select-none`}
    >
      {/* Cinematic Spotlight Cutout */}
      {targetRect && currentChapter.cameraMode === 'zoom' ? (
        <motion.div
          aria-hidden="true"
          className="fixed rounded-2xl pointer-events-none"
          animate={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
          }}
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
          }
          style={{
            boxShadow: '0 0 0 9999px rgba(4, 8, 12, 0.72), 0 0 42px rgba(242, 140, 40, 0.22)',
            border: '1.5px solid rgba(242, 140, 40, 0.92)',
          }}
        >
          {!prefersReducedMotion && (
            <motion.div
              aria-hidden="true"
              className="absolute -inset-1.5 rounded-2xl border border-[#2BB3C0]/55 pointer-events-none"
              animate={{ opacity: [0.7, 0.18, 0.7], scale: [1, 1.012, 1] }}
              transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}
        </motion.div>
      ) : (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none transition-opacity duration-500"
          style={{
            background:
              'radial-gradient(circle at 50% 35%, rgba(7, 11, 14, 0.34) 0%, rgba(4, 8, 12, 0.78) 78%)',
          }}
        />
      )}

      {/* Top Floating Tour Header Strip (Live Indicator, Zoom Tag, Language Switch, Exit) */}
      <div className={`fixed top-3 left-3 right-3 sm:left-5 sm:right-5 ${LAYER_CLASS.TOAST_TOOLTIP} flex items-center justify-between gap-2 pointer-events-none max-w-[calc(100vw-24px)] sm:max-w-[calc(100vw-40px)]`}>
        <div className="pointer-events-auto min-w-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B1217]/94 backdrop-blur-md border border-[#223440] shadow-lg overflow-hidden">
          <span className="relative flex h-2 w-2 shrink-0">
            {!prefersReducedMotion && isAutoPlaying && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#2DD4BF] opacity-75" />
            )}
            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#2DD4BF]" />
          </span>
          <span className="text-[10px] font-mono font-semibold tracking-wider text-[#E6EEF2] truncate">
            {t('tourBadge')}
          </span>
          <span className="text-[#4B6370] hidden sm:inline shrink-0">·</span>
          <span className="text-[10px] font-mono text-[#F28C28] hidden sm:inline shrink-0">
            {isCurrentlyZoomed ? t('tourZoomInTag') : t('tourWideViewTag')}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          {/* Quick EN / RO toggle right inside the tour */}
          <div className="inline-flex items-center rounded-lg bg-[#0B1217]/92 backdrop-blur-md border border-[#223440] p-0.5 shadow-lg">
            {(['en', 'ro'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLanguage(code)}
                className={`px-2 py-1 rounded text-[10px] font-mono font-semibold uppercase transition-colors cursor-pointer ${
                  language === code
                    ? 'bg-[#2BB3C0] text-[#070B0E]'
                    : 'text-[#8CA2AE] hover:text-[#F1F5F6]'
                }`}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Camera Zoom In / Out Toggle (desktop zoom chapters) */}
          {!isMobile && currentChapter.cameraMode === 'zoom' && (
            <button
              type="button"
              onClick={() => setZoomEnabled((z) => !z)}
              title={zoomEnabled ? 'Zoom Out' : 'Zoom In'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B1217]/92 backdrop-blur-md border border-[#223440] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#CFE0E8] hover:text-white shadow-lg transition-colors cursor-pointer"
            >
              {zoomEnabled ? (
                <Minimize2 className="w-3.5 h-3.5 text-[#2BB3C0]" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 text-[#F28C28]" />
              )}
              <span className="hidden md:inline">
                {zoomEnabled ? t('tourWideViewTag') : t('tourZoomInTag')}
              </span>
            </button>
          )}

          <button
            type="button"
            data-testid="tour-skip-btn"
            onClick={onSkipTour}
            aria-label={t('tourSkipBtn')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1217]/92 backdrop-blur-md border border-[#223440] hover:border-[#F28C28]/60 text-[11px] font-medium text-[#C2D3DC] hover:text-white shadow-lg transition-colors cursor-pointer"
          >
            <span>{t('tourSkipBtn')}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Staggered Alive Floating Pop-Up Messages (Desktop: anchored around spotlight) */}
      {!isMobile && (
        <AnimatePresence mode="wait">
          <motion.div
            key={`callouts-${currentChapter.id}-${language}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className={`fixed inset-0 ${LAYER_CLASS.TOAST_TOOLTIP} pointer-events-none`}
          >
            {currentChapter.callouts.map((callout, idx) => {
              const accentColor =
                callout.accent === 'amber'
                  ? {
                      border: 'border-[#F28C28]/45',
                      iconBg: 'bg-[#F28C28]/14 text-[#F28C28]',
                      dot: 'bg-[#F28C28]',
                    }
                  : callout.accent === 'emerald'
                    ? {
                        border: 'border-[#34D399]/45',
                        iconBg: 'bg-[#34D399]/14 text-[#34D399]',
                        dot: 'bg-[#34D399]',
                      }
                    : {
                        border: 'border-[#2BB3C0]/45',
                        iconBg: 'bg-[#2BB3C0]/14 text-[#2BB3C0]',
                        dot: 'bg-[#2BB3C0]',
                      };

              return (
                <motion.div
                  key={callout.id}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: 18, scale: 0.92 }
                  }
                  animate={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : {
                          opacity: 1,
                          y: [0, -4, 0],
                          scale: 1,
                        }
                  }
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.95 }}
                  transition={{
                    opacity: { delay: 0.28 + idx * 0.36, duration: 0.42, ease: 'easeOut' },
                    scale: { delay: 0.28 + idx * 0.36, duration: 0.45, ease: [0.22, 1, 0.36, 1] },
                    y: prefersReducedMotion
                      ? { duration: 0.01 }
                      : {
                          delay: 0.7 + idx * 0.36,
                          duration: 4.2 + idx * 0.5,
                          repeat: Infinity,
                          ease: 'easeInOut',
                        },
                  }}
                  style={getCalloutPositionStyle(callout.slot)}
                  className={`fixed pointer-events-auto rounded-xl bg-[#0B1319]/94 backdrop-blur-md border ${accentColor.border} p-3.5 shadow-[0_14px_38px_rgba(0,0,0,0.52)]`}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${accentColor.iconBg}`}
                    >
                      {renderCalloutIcon(callout.icon, 'w-3.5 h-3.5')}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${accentColor.dot}`} />
                        <p className="text-[12px] font-semibold text-[#F4F8FA] leading-snug">
                          {callout.title}
                        </p>
                      </div>
                      <p className="mt-1 text-[11px] text-[#B6C8D2] leading-relaxed">
                        {callout.body}
                      </p>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        </AnimatePresence>
      )}

      {/* Sleek Bottom Floating Director Dock */}
      <div className={`fixed bottom-3 sm:bottom-5 inset-x-3 sm:inset-x-0 ${LAYER_CLASS.TOAST_TOOLTIP} flex justify-center pointer-events-none`}>
        <AnimatePresence mode="wait">
          <motion.div
            key={`${currentChapter.id}-${language}`}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 14, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 8, scale: 0.99 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-auto w-full max-w-[760px] rounded-2xl bg-[#0B1218]/96 backdrop-blur-xl border border-[#243744] shadow-[0_24px_64px_rgba(0,0,0,0.68)] p-4 sm:p-5 text-[#E6EEF2]"
          >
            {/* Chapter Title + Story */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider">
                  <span className="text-[#F28C28] tabular-nums">
                    {currentChapter.stepNumber} {t('tourStepOf')} {chapters.length}
                  </span>
                  <span className="text-[#4F6875]">·</span>
                  <span className="text-[#2DD4BF]">{currentChapter.sectionTag}</span>
                </div>
                <h2 className="mt-1 text-base sm:text-lg font-display font-bold text-white leading-snug tracking-tight">
                  {currentChapter.headline}
                </h2>
                <p className="mt-1 text-xs sm:text-[13px] text-[#B7C8D3] leading-relaxed">
                  {currentChapter.story}
                </p>
              </div>
            </div>

            {/* Warm Hopeful Takeaway Strip */}
            <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-[#081016] border border-[#1B2D38] px-3 py-2 text-[11px] sm:text-xs text-[#D5E6EE]">
              <Sparkles className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
              <span className="leading-snug">{currentChapter.hopeNote}</span>
            </div>

            {/* Mobile compact feature callout pills */}
            {isMobile && currentChapter.callouts.length > 0 && (
              <div className="mt-2.5 grid grid-cols-1 gap-1.5 max-h-[140px] overflow-y-auto pr-0.5">
                {currentChapter.callouts.slice(0, 2).map((c) => (
                  <div
                    key={c.id}
                    className="flex items-start gap-2 rounded-lg bg-[#0D171E] border border-[#1E313D] px-2.5 py-2"
                  >
                    <span className="mt-0.5 text-[#2BB3C0] shrink-0">
                      {renderCalloutIcon(c.icon, 'w-3.5 h-3.5')}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#F1F5F6] leading-tight">
                        {c.title}
                      </p>
                      <p className="text-[10.5px] text-[#9FB3BE] leading-snug mt-0.5">
                        {c.body}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Animated Interactive Chapter Progress Bar */}
            <div
              className="mt-3.5 grid gap-1.5"
              style={{ gridTemplateColumns: `repeat(${chapters.length}, minmax(0, 1fr))` }}
            >
              {chapters.map((ch, idx) => {
                const isPast = idx < chapterIndex;
                const isCurrent = idx === chapterIndex;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    aria-label={`${idx + 1}. ${ch.sectionTag}`}
                    title={`${idx + 1}. ${ch.sectionTag}`}
                    onClick={() => handleGoToChapter(idx, false)}
                    className="group relative h-2 rounded-full bg-[#192831] overflow-hidden cursor-pointer"
                  >
                    <div
                      className={`h-full rounded-full transition-all ${
                        isPast
                          ? 'bg-[#2DD4BF] w-full'
                          : isCurrent
                            ? 'bg-gradient-to-r from-[#2DD4BF] to-[#F28C28]'
                            : 'w-0 group-hover:w-full group-hover:bg-[#2A414E]'
                      }`}
                      style={
                        isCurrent
                          ? { width: `${Math.max(8, chapterProgressPct)}%` }
                          : undefined
                      }
                    />
                  </button>
                );
              })}
            </div>

            {/* Dock Action Controls */}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="tour-prev-btn"
                  onClick={() => handleGoToChapter(chapterIndex - 1, false)}
                  disabled={chapterIndex === 0}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#233642] text-xs font-medium text-[#C5D4DD] hover:bg-[#142129] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {t('tourBackBtn')}
                </button>

                <button
                  type="button"
                  data-testid="tour-autoplay-btn"
                  onClick={() => setIsAutoPlaying((p) => !p)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    isAutoPlaying
                      ? 'border-[#2BB3C0]/55 bg-[#2BB3C0]/12 text-[#8DE6EF]'
                      : 'border-[#233642] text-[#A9BCC7] hover:bg-[#142129] hover:text-white'
                  }`}
                >
                  {isAutoPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      {t('tourPauseBtn')}
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      {t('tourPlayBtn')}
                    </>
                  )}
                </button>
              </div>

              <span className="text-[10px] font-mono text-[#6E8693] hidden md:inline">
                {t('tourHintKeys')}
              </span>

              {isLastChapter ? (
                <button
                  type="button"
                  data-testid="tour-finish-create-script-btn"
                  onClick={() => {
                    resetStageCameraImmediately();
                    onFinishTour(topHookAngle);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#F79B3E] text-[#080C0F] text-xs font-semibold shadow-[0_6px_22px_rgba(242,140,40,0.35)] transition-colors cursor-pointer"
                >
                  <Rocket className="w-3.5 h-3.5 shrink-0" />
                  {t('tourFinishBtn')}
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="tour-next-btn"
                  onClick={() => handleGoToChapter(chapterIndex + 1, false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#F79B3E] text-[#080C0F] text-xs font-semibold transition-colors cursor-pointer"
                >
                  {t('tourNextBtn')}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
    </OverlayPortal>
  );
};
