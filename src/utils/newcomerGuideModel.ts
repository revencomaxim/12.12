import type { WorkspaceSection } from '../components/layout/workspaceNavigation';
import type { UiLanguage } from '../i18n/supportedLanguages';

export type TourStepTargetId =
  | 'discover'
  | 'vault'
  | 'studio'
  | 'video-editor'
  | 'pipeline'
  | 'ai-and-tools';

export interface CoreTourStep {
  id: TourStepTargetId;
  stepNumber: number;
  section: WorkspaceSection;
  label: string;
  headline: string;
  description: string;
  highlights: [string, string];
  desktopSelector: string;
  mobileSelector: string;
  fallbackSelector?: string;
}

export interface ContextualQuickTip {
  label: string;
  detail: string;
}

export interface ContextualPageGuide {
  surfaceKey: string;
  title: string;
  summary: string;
  quickTips: ContextualQuickTip[];
  proTip: string;
}

export interface TourRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ResponsiveTourCardPlacement {
  top: number;
  left: number;
  width: number;
  placement: 'bottom-sheet' | 'below' | 'above' | 'right' | 'center';
}

export const TOUR_STORAGE_KEY = 'youtumax_newcomer_tour_v2_status';
export const TOOL_HINTS_STORAGE_KEY = 'youtumax_tool_hints_enabled_v1';

export type TourCompletionStatus = 'pending' | 'completed' | 'dismissed';

interface TourStepCopy {
  label: string;
  headline: string;
  description: string;
  highlights: [string, string];
}

const CORE_TOUR_SELECTORS: ReadonlyArray<{
  id: TourStepTargetId;
  stepNumber: number;
  section: WorkspaceSection;
  desktopSelector: string;
  mobileSelector: string;
  fallbackSelector: string;
}> = [
  {
    id: 'discover',
    stepNumber: 1,
    section: 'discover',
    desktopSelector: '[data-testid="floating-dock-discover"]',
    mobileSelector: '[data-testid="mobile-nav-discover"]',
    fallbackSelector: '[data-testid="workspace-floating-dock"]',
  },
  {
    id: 'vault',
    stepNumber: 2,
    section: 'vault',
    desktopSelector: '[data-testid="floating-dock-vault"]',
    mobileSelector: '[data-testid="mobile-nav-vault"]',
    fallbackSelector: '[data-testid="workspace-floating-dock"]',
  },
  {
    id: 'studio',
    stepNumber: 3,
    section: 'studio',
    desktopSelector: '[data-testid="floating-dock-studio"]',
    mobileSelector: '[data-testid="mobile-nav-studio"]',
    fallbackSelector: '[data-testid="workspace-floating-dock"]',
  },
  {
    id: 'video-editor',
    stepNumber: 4,
    section: 'video-editor',
    desktopSelector: '[data-testid="floating-dock-video-editor"]',
    mobileSelector: '[data-testid="mobile-quick-create-btn"]',
    fallbackSelector: '[data-testid="desktop-quick-create-btn"]',
  },
  {
    id: 'pipeline',
    stepNumber: 5,
    section: 'pipeline',
    desktopSelector: '[data-testid="floating-dock-pipeline"]',
    mobileSelector: '[data-testid="mobile-nav-pipeline"]',
    fallbackSelector: '[data-testid="workspace-floating-dock"]',
  },
  {
    id: 'ai-and-tools',
    stepNumber: 6,
    section: 'discover',
    desktopSelector: '[data-testid="global-ai-agent-btn"]',
    mobileSelector: '[data-testid="mobile-ai-agent-btn"]',
    fallbackSelector: '[data-testid="floating-dock-more-btn"]',
  },
];

const TOUR_COPY_BY_LANG: Record<UiLanguage, Record<TourStepTargetId, TourStepCopy>> = {
  en: {
    discover: {
      label: '1 · Discover',
      headline: 'Find viral videos working in your niche',
      description:
        'VideoRadar shows standout videos performing right now. Filter by format or topic, then save winners to build your inspiration library.',
      highlights: [
        'Use My Niche for strict niche matches or Creative Inspo for fresh visual angles.',
        'Tap any video to study its hook, save it to Library, or adapt it into a script.',
      ],
    },
    vault: {
      label: '2 · Library',
      headline: 'Keep saved videos, hooks, and quick notes together',
      description:
        'Everything you bookmark—winning Reels, trending sounds, and quick voice or photo notes—lives in Library so great ideas never get lost.',
      highlights: [
        'Reuse proven video structures whenever you sit down to create.',
        'Capture a quick idea or image note anytime from the + New button.',
      ],
    },
    studio: {
      label: '3 · Create',
      headline: 'Write shoot-ready projects, run Pre-Flight (0 cr), and film',
      description:
        'Turn a saved video or Video Core points into a sentence-by-sentence script or shot list. Run Pre-Flight Check (0 cr) before filming, then switch straight to Teleprompter.',
      highlights: [
        'Use Pre-Flight Check (0 cr) to catch weak hooks and pacing overflow before you shoot.',
        'Reopen any past script, shot list, or storyboard anytime in Library → Projects.',
      ],
    },
    'video-editor': {
      label: '4 · Video Editor',
      headline: 'Cut pauses, add captions, and export MP4',
      description:
        'Drop your raw clip into Video Editor to remove dead air automatically, add crisp captions, and export a ready-to-post video.',
      highlights: [
        'Works right inside YouTuMax with zero external editing apps required.',
        'Open it anytime from the sidebar, the + New menu, or All Tools.',
      ],
    },
    pipeline: {
      label: '5 · Plan',
      headline: 'Track every video from Idea to Posted',
      description:
        'Use Production Board to see what needs filming next, and flip to Content Calendar to lock in shoot and posting dates.',
      highlights: [
        'Move drafts cleanly across Idea, Ready to Film, Shot, Edited, and Posted.',
        'Switch between Production Board and Content Calendar at the top of Plan.',
      ],
    },
    'ai-and-tools': {
      label: '6 · Ask AI & All Tools',
      headline: 'Your AI partner and all 22 tools, one tap away',
      description:
        'Open Ask AI on any screen for instant hooks, rewrites, or scheduling. Open All Tools anytime to reach Carousels, Visual Studio, Sound Lab, and more.',
      highlights: [
        'Ask AI already knows your niche, voice, saved references, and current page.',
        'Tap the ? Guide button in the top bar anytime for instant tips on any screen.',
      ],
    },
  },
  de: {
    discover: {
      label: '1 · Entdecken',
      headline: 'Finde virale Videos, die in deiner Nische funktionieren',
      description:
        'VideoRadar zeigt dir aktuelle Ausreißer-Reels in deiner Nische. Filtere nach Format oder Thema und speichere starke Vorlagen in deiner Mediathek.',
      highlights: [
        'Nutze „Meine Nische“ für exakte Treffer oder „Kreative Inspo“ für frische Blickwinkel.',
        'Öffne jedes Video, um den Hook zu analysieren, zu speichern oder direkt zu adaptieren.',
      ],
    },
    vault: {
      label: '2 · Mediathek',
      headline: 'Gespeicherte Videos, Hooks und Notizen an einem Ort',
      description:
        'Alle gespeicherten Reels, Sounds und schnellen Ideen bleiben geordnet in deiner Mediathek – griffbereit, sobald du drehst.',
      highlights: [
        'Nutze bewährte Videostrukturen immer wieder als Bauplan.',
        'Halte spontane Ideen oder Foto-Notizen jederzeit über „+ Neu“ fest.',
      ],
    },
    studio: {
      label: '3 · Erstellen',
      headline: 'Skripte schreiben, Pre-Flight (0 cr) prüfen und filmen',
      description:
        'Verwandle ein Reel oder Video-Core-Punkte in ein Satz-für-Satz-Skript oder eine Shotlist. Prüfe vor dem Dreh mit Pre-Flight (0 cr) und wechsle in den Teleprompter.',
      highlights: [
        'Pre-Flight Check (0 cr) erkennt schwache Hooks und zu lange Sätze vor dem Dreh.',
        'Alle früheren Skripte und Shotlists findest du unter Mediathek → Projekte.',
      ],
    },
    'video-editor': {
      label: '4 · Video-Editor',
      headline: 'Pausen schneiden, Untertitel setzen und MP4 exportieren',
      description:
        'Ziehe deinen Rohclip in den lokalen Video-Editor, um Stille automatisch zu entfernen, Untertitel hinzuzufügen und direkt als MP4 zu exportieren.',
      highlights: [
        'Läuft komplett lokal im Browser ohne externe Schnittprogramme.',
        'Jederzeit über die Seitenleiste, „+ Neu“ oder „Alle Tools“ erreichbar.',
      ],
    },
    pipeline: {
      label: '5 · Planen',
      headline: 'Jedes Video von der Idee bis zum Post im Blick',
      description:
        'Im Produktionsboard siehst du sofort, was als Nächstes gedreht wird, und im Content-Kalender legst du Dreh- und Upload-Termine fest.',
      highlights: [
        'Schiebe Entwürfe sauber durch Idee, Drehbereit, Gedreht, Geschnitten und Gepostet.',
        'Wechsle oben zwischen Produktionsboard und Content-Kalender.',
      ],
    },
    'ai-and-tools': {
      label: '6 · Ask AI & Alle Tools',
      headline: 'Dein KI-Partner und alle 22 Tools mit einem Klick',
      description:
        'Öffne Ask AI auf jedem Bildschirm für Hooks, Umschreibungen oder Planung. Über „Alle Tools“ erreichst du Karussells, Visual Studio, Sound Lab und mehr.',
      highlights: [
        'Ask AI kennt bereits deine Nische, Stimme, gespeicherten Vorlagen und aktuelle Seite.',
        'Tippe oben jederzeit auf „? Guide“ für kurze Hinweise zur jeweiligen Ansicht.',
      ],
    },
  },
  ro: {
    discover: {
      label: '1 · Descoperă',
      headline: 'Găsește videoclipuri virale din nișa ta',
      description:
        'VideoRadar îți arată videoclipuri care deja prind în nișa ta. Filtrează după format sau subiect și salvează ce te inspiră.',
      highlights: [
        'Folosește „My Niche” pentru nișa ta sau „Creative Inspo” pentru idei vizuale.',
        'Apasă pe orice video pentru a-l salva în Library sau a-l adapta direct.',
      ],
    },
    vault: {
      label: '2 · Library',
      headline: 'Salvează videoclipuri, sunete și notițe rapide',
      description:
        'Toate ideile tale salvate, hook-urile și sunetele preferate stau organizate aici — gata de folosit când începi să scrii.',
      highlights: [
        'Păstrează clipurile câștigătoare ca referințe pentru următoarele postări.',
        'Capturează idei rapide sau poze cu „+ New” din bara de sus.',
      ],
    },
    studio: {
      label: '3 · Create',
      headline: 'Scrie scenarii, rulează Pre-Flight (0 cr) și filmează',
      description:
        'Transformă orice idee sau Video Core într-un proiect structurat propoziție cu propoziție. Verifică retenția cu Pre-Flight Check (0 cr) și filmează direct din Teleprompter.',
      highlights: [
        'Folosește Pre-Flight Check (0 cr) pentru feedback sincer înainte să apeși Record.',
        'Găsești oricând istoricul proiectelor salvate în Library → Projects.',
      ],
    },
    'video-editor': {
      label: '4 · Video Editor',
      headline: 'Taie pauzele, adaugă subtitrări și exportă',
      description:
        'Încarcă filmarea brută în Video Editor pentru a elimina automat pauzele, a adăuga subtitrări și a exporta MP4 gata de postat.',
      highlights: [
        'Rulează direct în browser fără să instalezi alte aplicații.',
        'Accesibil oricând din bara laterală, „+ New” sau „All Tools”.',
      ],
    },
    pipeline: {
      label: '5 · Plan',
      headline: 'Urmărește fiecare video de la Idee la Postat',
      description:
        'Production Board și Content Calendar îți arată exact ce ai de filmat, editat și publicat săptămâna aceasta.',
      highlights: [
        'Mută proiectele între Idea, Ready to Film, Shot, Edited și Posted.',
        'Comută sus între Production Board și Content Calendar.',
      ],
    },
    'ai-and-tools': {
      label: '6 · Ask AI & All Tools',
      headline: 'Asistentul AI și toate cele 22 de unelte la un tap',
      description:
        'Apasă „Ask AI” pe orice ecran pentru hook-uri, rescrieri sau idei. Deschide „All Tools” oricând vrei acces la Carousels, Visual Studio, Sound Lab și restul uneltelor.',
      highlights: [
        'Ask AI îți cunoaște deja nișa, vocea și scenariile salvate.',
        'Apasă oricând butonul „?” din bara de sus pentru ghidul rapid al paginii.',
      ],
    },
  },
  es: {
    discover: {
      label: '1 · Explorar',
      headline: 'Encuentra vídeos virales que funcionan en tu nicho',
      description:
        'VideoRadar muestra vídeos destacados que están funcionando ahora mismo. Filtra por formato o tema y guarda ganadores en tu biblioteca.',
      highlights: [
        'Usa Mi Nicho para resultados exactos o Inspiración Creativa para nuevos ángulos.',
        'Toca cualquier vídeo para estudiar su hook, guardarlo o adaptarlo a un guion.',
      ],
    },
    vault: {
      label: '2 · Biblioteca',
      headline: 'Reúne vídeos guardados, hooks y notas rápidas',
      description:
        'Todo lo que guardas — Reels ganadores, sonidos y notas rápidas — vive ordenado en tu Biblioteca para crear sin bloqueos.',
      highlights: [
        'Reutiliza estructuras probadas cada vez que te sientes a escribir.',
        'Captura una idea o foto de referencia en cualquier momento con + Nuevo.',
      ],
    },
    studio: {
      label: '3 · Crear',
      headline: 'Escribe proyectos listos, pasa Pre-Flight (0 cr) y graba',
      description:
        'Convierte un vídeo guardado o tus puntos clave en un guion frase por frase o shot list. Pasa Pre-Flight Check (0 cr) y graba en el Teleprompter.',
      highlights: [
        'Usa Pre-Flight Check (0 cr) para detectar hooks débiles antes de grabar.',
        'Reabre cualquier guion o storyboard anterior en Biblioteca → Proyectos.',
      ],
    },
    'video-editor': {
      label: '4 · Editor de vídeo',
      headline: 'Corta pausas, añade subtítulos y exporta MP4',
      description:
        'Arrastra tu clip al Editor local para quitar silencios automáticamente, añadir subtítulos y exportar un MP4 listo para publicar.',
      highlights: [
        'Funciona en tu navegador sin instalar aplicaciones externas.',
        'Ábrelo desde la barra lateral, el menú + Nuevo o Todas las herramientas.',
      ],
    },
    pipeline: {
      label: '5 · Planificar',
      headline: 'Controla cada vídeo desde Idea hasta Publicado',
      description:
        'Usa el Tablero de producción para ver qué toca grabar y cambia al Calendario para fijar fechas de rodaje y publicación.',
      highlights: [
        'Mueve borradores por Idea, Listo para grabar, Grabado, Editado y Publicado.',
        'Cambia entre Tablero y Calendario en la parte superior de Planificar.',
      ],
    },
    'ai-and-tools': {
      label: '6 · Ask AI y Herramientas',
      headline: 'Tu copiloto IA y las 22 herramientas a un toque',
      description:
        'Abre Ask AI en cualquier pantalla para hooks, reescrituras o planificación. Abre Todas las herramientas para Carruseles, Visual Studio y Sound Lab.',
      highlights: [
        'Ask AI ya conoce tu nicho, tu voz, tus referencias y tu pantalla actual.',
        'Toca el botón ? Guía arriba para ver consejos rápidos de cada vista.',
      ],
    },
  },
  fr: {
    discover: {
      label: '1 · Découvrir',
      headline: 'Repérez les vidéos virales qui marchent dans votre niche',
      description:
        'VideoRadar affiche les Reels qui surperforment en ce moment. Filtrez par format ou sujet et enregistrez les meilleurs dans votre bibliothèque.',
      highlights: [
        'Utilisez Ma Niche pour rester ciblé ou Inspo Créative pour de nouveaux angles.',
        'Cliquez sur une vidéo pour analyser son hook, l’enregistrer ou l’adapter.',
      ],
    },
    vault: {
      label: '2 · Bibliothèque',
      headline: 'Gardez vidéos, hooks et notes rapides au même endroit',
      description:
        'Tous vos Reels sauvegardés, sons et notes rapides restent classés dans la Bibliothèque pour ne jamais perdre une bonne idée.',
      highlights: [
        'Réutilisez des structures éprouvées dès que vous passez à l’écriture.',
        'Capturez une idée ou une photo à tout moment via + Nouveau.',
      ],
    },
    studio: {
      label: '3 · Créer',
      headline: 'Écrivez vos scripts, lancez Pre-Flight (0 cr) et filmez',
      description:
        'Transformez un Reel ou vos points clés en script phrase par phrase ou shot list. Vérifiez avec Pre-Flight (0 cr) puis filmez au Téléprompteur.',
      highlights: [
        'Pre-Flight Check (0 cr) repère les hooks faibles et les phrases trop longues.',
        'Retrouvez tous vos anciens projets dans Bibliothèque → Projets.',
      ],
    },
    'video-editor': {
      label: '4 · Éditeur vidéo',
      headline: 'Coupez les silences, sous-titrez et exportez en MP4',
      description:
        'Importez votre rush dans l’Éditeur local pour supprimer les blancs automatiquement, ajouter des sous-titres et exporter un MP4 prêt à poster.',
      highlights: [
        'Fonctionne dans le navigateur sans aucun logiciel externe.',
        'Accessible depuis la barre latérale, + Nouveau ou Tous les outils.',
      ],
    },
    pipeline: {
      label: '5 · Planifier',
      headline: 'Suivez chaque vidéo de l’Idée à la Publication',
      description:
        'Le Tableau de production montre ce qu’il reste à tourner, et le Calendrier fixe vos dates de tournage et de mise en ligne.',
      highlights: [
        'Faites avancer chaque projet d’Idée à Prêt à filmer, Tourné, Monté et Publié.',
        'Basculez entre Tableau et Calendrier en haut de Planifier.',
      ],
    },
    'ai-and-tools': {
      label: '6 · Ask AI & Outils',
      headline: 'Votre partenaire IA et les 22 outils en un clic',
      description:
        'Ouvrez Ask AI sur n’importe quel écran pour des hooks ou réécritures. Ouvrez Tous les outils pour les Carrousels, Visual Studio et Sound Lab.',
      highlights: [
        'Ask AI connaît déjà votre niche, votre voix et vos références sauvegardées.',
        'Cliquez sur ? Guide en haut pour obtenir des astuces sur chaque page.',
      ],
    },
  },
  it: {
    discover: {
      label: '1 · Scopri',
      headline: 'Trova i video virali che funzionano nella tua nicchia',
      description:
        'VideoRadar mostra i Reel che stanno spiccando ora. Filtra per formato o tema e salva i migliori nella tua libreria.',
      highlights: [
        'Usa La mia nicchia per risultati mirati o Ispirazione creativa per nuovi tagli.',
        'Apri qualsiasi video per studiarne il hook, salvarlo o adattarlo in script.',
      ],
    },
    vault: {
      label: '2 · Libreria',
      headline: 'Tieni insieme video salvati, hook e note veloci',
      description:
        'Tutti i Reel salvati, i suoni e le note rapide restano organizzati nella Libreria, pronti quando inizi a scrivere.',
      highlights: [
        'Riutilizza strutture già vincenti ogni volta che prepari un nuovo video.',
        'Salva un’idea o una foto di riferimento in un attimo con + Nuovo.',
      ],
    },
    studio: {
      label: '3 · Crea',
      headline: 'Scrivi script pronti, esegui Pre-Flight (0 cr) e gira',
      description:
        'Trasforma un video o i tuoi punti chiave in uno script frase per frase o in una shot list. Controlla con Pre-Flight (0 cr) e gira con il Teleprompter.',
      highlights: [
        'Pre-Flight Check (0 cr) individua hook deboli e ritmo lento prima di girare.',
        'Riapri ogni progetto passato in qualsiasi momento da Libreria → Progetti.',
      ],
    },
    'video-editor': {
      label: '4 · Editor video',
      headline: 'Taglia le pause, aggiungi sottotitoli ed esporta MP4',
      description:
        'Carica la clip grezza nell’Editor locale per rimuovere le pause in automatico, inserire sottotitoli ed esportare un MP4 pronto.',
      highlights: [
        'Funziona direttamente nel browser senza app esterne.',
        'Sempre accessibile dalla barra laterale, + Nuovo o Tutti gli strumenti.',
      ],
    },
    pipeline: {
      label: '5 · Pianifica',
      headline: 'Segui ogni video dall’Idea alla Pubblicazione',
      description:
        'La Board di produzione mostra cosa girare dopo e il Calendario fissa le date di ripresa e pubblicazione.',
      highlights: [
        'Sposta le bozze tra Idea, Pronto da girare, Girato, Montato e Pubblicato.',
        'Passa da Board a Calendario in alto nella sezione Pianifica.',
      ],
    },
    'ai-and-tools': {
      label: '6 · Ask AI e Strumenti',
      headline: 'Il tuo partner AI e tutti i 22 strumenti a portata di tap',
      description:
        'Apri Ask AI su qualsiasi schermata per hook, riscritture o piani. Apri Tutti gli strumenti per Caroselli, Visual Studio e Sound Lab.',
      highlights: [
        'Ask AI conosce già la tua nicchia, la tua voce e i riferimenti salvati.',
        'Tocca ? Guida in alto in qualsiasi momento per consigli rapidi sulla pagina.',
      ],
    },
  },
  pt: {
    discover: {
      label: '1 · Explorar',
      headline: 'Encontre vídeos virais que funcionam no seu nicho',
      description:
        'O VideoRadar mostra Reels que estão se destacando agora. Filtre por formato ou tema e salve os melhores na sua biblioteca.',
      highlights: [
        'Use Meu Nicho para foco total ou Inspiração Criativa para novos ângulos.',
        'Toque em qualquer vídeo para estudar o hook, salvar ou adaptar em roteiro.',
      ],
    },
    vault: {
      label: '2 · Biblioteca',
      headline: 'Mantenha vídeos salvos, hooks e notas rápidas juntos',
      description:
        'Tudo o que você salva — Reels vencedores, áudios e notas rápidas — fica organizado na Biblioteca para nunca perder boas ideias.',
      highlights: [
        'Reaproveite estruturas comprovadas sempre que sentar para criar.',
        'Capture uma ideia ou foto de referência a qualquer hora em + Novo.',
      ],
    },
    studio: {
      label: '3 · Criar',
      headline: 'Escreva roteiros prontos, rode Pre-Flight (0 cr) e grave',
      description:
        'Transforme um vídeo salvo ou seus pontos-chave em um roteiro frase por frase ou shot list. Valide no Pre-Flight (0 cr) e grave no Teleprompter.',
      highlights: [
        'O Pre-Flight Check (0 cr) detecta hooks fracos e ritmo longo antes de gravar.',
        'Reabra projetos antigos a qualquer momento em Biblioteca → Projetos.',
      ],
    },
    'video-editor': {
      label: '4 · Editor de vídeo',
      headline: 'Corte pausas, adicione legendas e exporte em MP4',
      description:
        'Arraste seu vídeo bruto para o Editor local para remover silêncios automaticamente, adicionar legendas e exportar um MP4 pronto.',
      highlights: [
        'Funciona direto no navegador sem instalar programas externos.',
        'Abra quando quiser pela barra lateral, + Novo ou Todas as ferramentas.',
      ],
    },
    pipeline: {
      label: '5 · Planejar',
      headline: 'Acompanhe cada vídeo da Ideia até Postado',
      description:
        'Use o Quadro de produção para ver o que gravar em seguida e o Calendário para definir datas de gravação e publicação.',
      highlights: [
        'Mova rascunhos entre Ideia, Pronto para gravar, Gravado, Editado e Postado.',
        'Alterne entre Quadro e Calendário no topo de Planejar.',
      ],
    },
    'ai-and-tools': {
      label: '6 · Ask AI e Ferramentas',
      headline: 'Seu parceiro de IA e todas as 22 ferramentas a um toque',
      description:
        'Abra o Ask AI em qualquer tela para hooks, reescritas ou agenda. Abra Todas as ferramentas para Carrosséis, Visual Studio e Sound Lab.',
      highlights: [
        'O Ask AI já conhece seu nicho, sua voz e suas referências salvas.',
        'Toque no botão ? Guia no topo para dicas rápidas da página atual.',
      ],
    },
  },
  ru: {
    discover: {
      label: '1 · Обзор',
      headline: 'Находите вирусные видео, которые работают в вашей нише',
      description:
        'VideoRadar показывает Reels, которые прямо сейчас пробивают охваты. Фильтруйте по формату или теме и сохраняйте лучшие в библиотеку.',
      highlights: [
        'Используйте «Моя ниша» для точных совпадений или «Творческие идеи» для свежих приёмов.',
        'Нажмите на любое видео, чтобы разобрать хук, сохранить или адаптировать в сценарий.',
      ],
    },
    vault: {
      label: '2 · Библиотека',
      headline: 'Сохранённые видео, хуки и быстрые заметки в одном месте',
      description:
        'Всё, что вы сохранили — сильные Reels, звуки и быстрые заметки — хранится в Библиотеке, чтобы идеи никогда не терялись.',
      highlights: [
        'Повторно используйте рабочие структуры каждый раз, когда садитесь писать.',
        'Фиксируйте идею или фото-референс в любой момент через «+ Новый».',
      ],
    },
    studio: {
      label: '3 · Создать',
      headline: 'Пишите сценарии, проверяйте Pre-Flight (0 cr) и снимайте',
      description:
        'Превратите сохранённый ролик или ключевые тезисы в сценарий фраза за фразой или шот-лист. Проверьте через Pre-Flight (0 cr) и снимите с Телесуфлёром.',
      highlights: [
        'Pre-Flight Check (0 cr) ловит слабые хуки и перегруз по темпу до съёмки.',
        'Все прошлые сценарии и раскадровки доступны в Библиотека → Проекты.',
      ],
    },
    'video-editor': {
      label: '4 · Видеоредактор',
      headline: 'Вырезайте паузы, добавляйте субтитры и экспортируйте MP4',
      description:
        'Загрузите исходник в локальный Видеоредактор, чтобы автоматически убрать тишину, добавить субтитры и экспортировать готовый MP4.',
      highlights: [
        'Работает прямо в браузере без установки сторонних программ.',
        'Открывается в любой момент из бокового меню, «+ Новый» или «Все инструменты».',
      ],
    },
    pipeline: {
      label: '5 · План',
      headline: 'Ведите каждый ролик от Идеи до Публикации',
      description:
        'Доска производства показывает, что снимать дальше, а Календарь помогает закрепить даты съёмок и публикаций.',
      highlights: [
        'Переносите проекты по этапам: Идея, Готово к съёмке, Снято, Смонтировано, Опубликовано.',
        'Переключайтесь между Доской и Календарём в верхней части раздела «План».',
      ],
    },
    'ai-and-tools': {
      label: '6 · Ask AI и инструменты',
      headline: 'Ваш ИИ-партнёр и все 22 инструмента в один клик',
      description:
        'Открывайте Ask AI на любом экране для хуков, переписывания или плана. В разделе «Все инструменты» доступны Карусели, Visual Studio и Sound Lab.',
      highlights: [
        'Ask AI уже знает вашу нишу, голос, сохранённые референсы и текущий экран.',
        'Нажмите «? Гид» в верхней панели, чтобы получить подсказки по текущей странице.',
      ],
    },
  },
};

export function buildCoreToolTourSteps(language: UiLanguage = 'en'): CoreTourStep[] {
  const copyMap = TOUR_COPY_BY_LANG[language] ?? TOUR_COPY_BY_LANG.en;
  return CORE_TOUR_SELECTORS.map((meta) => {
    const copy = copyMap[meta.id];
    return {
      id: meta.id,
      stepNumber: meta.stepNumber,
      section: meta.section,
      label: copy.label,
      headline: copy.headline,
      description: copy.description,
      highlights: copy.highlights,
      desktopSelector: meta.desktopSelector,
      mobileSelector: meta.mobileSelector,
      fallbackSelector: meta.fallbackSelector,
    };
  });
}

const CONTEXTUAL_PAGE_GUIDES: Record<string, ContextualPageGuide> = {
  videoradar: {
    surfaceKey: 'videoradar',
    title: 'VideoRadar · Discover',
    summary: 'Spot proven short-form videos in your niche and turn winners into your own scripts.',
    quickTips: [
      {
        label: 'Filter by Format',
        detail: 'Pick Talking Head, Cinematic B-Roll, or Storytelling to match how you film.',
      },
      {
        label: 'My Niche vs. Creative Inspo',
        detail: 'Stay strictly inside your niche, or switch to Creative Inspo for fresh pacing ideas.',
      },
      {
        label: 'Save or Adapt',
        detail: 'Open any video card to save it to Library or adapt its hook straight into a new Project.',
      },
    ],
    proTip: 'Press Load Fresh whenever you want a brand-new batch of niche videos.',
  },
  sounds: {
    surfaceKey: 'sounds',
    title: 'Sounds Library',
    summary: 'Find trending background tracks, sound effects, and AI-generated audio for your videos.',
    quickTips: [
      {
        label: 'Preview & Save',
        detail: 'Listen to tracks right in place and bookmark favorites into your Library.',
      },
      {
        label: 'Explore SFX & AI Sound Lab',
        detail: 'Use All Tools to jump to SFX Vault risers or generate custom background music.',
      },
      {
        label: 'Pair with Your Script',
        detail: 'Link a saved sound to your video so editing stays fast and consistent.',
      },
    ],
    proTip: 'Check Saved Sounds in Library when you are ready to edit.',
  },
  vault: {
    surfaceKey: 'vault',
    title: 'Library · Saved Inspiration',
    summary: 'Your personal vault of saved videos, reusable hooks, audio tracks, and quick notes.',
    quickTips: [
      {
        label: 'Reuse Proven Winners',
        detail: 'Open any saved video to clone its pacing and structure into a new script.',
      },
      {
        label: 'Switch Library Tabs',
        detail: 'Move between Saved Reels, Saved Sounds, and Quick Notes at the top.',
      },
      {
        label: 'Capture Fast',
        detail: 'Tap + New anytime to drop a quick idea or image note into your Library.',
      },
    ],
    proTip: 'Saving 3–5 favorite Reels gives Ask AI much sharper examples of your style.',
  },
  notes: {
    surfaceKey: 'notes',
    title: 'Quick Notes',
    summary: 'Capture half-formed hooks, reminders, and visual references before you forget them.',
    quickTips: [
      {
        label: 'Drop Ideas Fast',
        detail: 'Write a quick line or snap a photo reference in seconds.',
      },
      {
        label: 'Turn Notes Into Projects',
        detail: 'Promote any promising note straight into Projects when you are ready to script or film.',
      },
      {
        label: 'Ask AI to Expand',
        detail: 'Open Ask AI to turn rough bullet notes into 3 strong opening hooks.',
      },
    ],
    proTip: 'Use + New → Quick Note from any screen without leaving what you are working on.',
  },
  scripts: {
    surfaceKey: 'scripts',
    title: 'Projects · Create',
    summary:
      'Build sentence-by-sentence scripts or Music + SFX shot lists, verify retention with Pre-Flight Check (0 cr), and film in Teleprompter.',
    quickTips: [
      {
        label: 'Video Core & AI Co-Pilot (0 cr)',
        detail: 'Brainstorm key points with Co-Pilot and sync them straight into Video Core before generating.',
      },
      {
        label: 'Pre-Flight Check (0 cr) & Teleprompter',
        detail: 'Audit hook, 3–7s bridge, and pacing live, then switch to breath-line Teleprompter to shoot.',
      },
      {
        label: 'Find Saved History in Library → Projects',
        detail: 'Create starts clean every time; all past scripts and shot lists stay organized in Library → Projects.',
      },
    ],
    proTip: 'Every project automatically syncs with your Production Board and Today’s Plan Director Center.',
  },
  'video-editor': {
    surfaceKey: 'video-editor',
    title: 'Video Editor · Rough Cut',
    summary: 'Trim dead air, style captions, and export a polished vertical video in your browser.',
    quickTips: [
      {
        label: 'Import Raw Footage',
        detail: 'Drop a recorded clip to inspect the timeline and audio waveform.',
      },
      {
        label: 'Remove Silence & Add Captions',
        detail: 'Tighten pacing automatically and generate readable on-screen captions.',
      },
      {
        label: 'Export Ready MP4',
        detail: 'Download a clean social-ready video when your cut feels tight.',
      },
    ],
    proTip: 'Link a project from Library → Projects so your spoken lines guide the cut.',
  },
  pipeline: {
    surfaceKey: 'pipeline',
    title: 'Plan · Production Board',
    summary: 'See every video and carousel moving cleanly from Idea to Posted.',
    quickTips: [
      {
        label: 'Track Your Stages',
        detail: 'Review what sits in Idea, Ready to Film, Shot, Edited, and Posted.',
      },
      {
        label: 'Switch to Content Calendar',
        detail: 'Tap Content Calendar right above the board to schedule exact filming and post dates.',
      },
      {
        label: 'Check Today’s Plan Director Center',
        detail: 'Tap Today’s Plan in the top bar for your #1 Move Today, secondary signals, and 1-tap deep links.',
      },
    ],
    proTip: 'Batch-filming 2–3 Ready to Film scripts in one session keeps your week stress-free.',
  },
  calendar: {
    surfaceKey: 'calendar',
    title: 'Plan · Content Calendar',
    summary: 'Map out filming sessions, editing slots, and posting dates across your week.',
    quickTips: [
      {
        label: 'Schedule Your Week',
        detail: 'Assign realistic shoot and post days so drafts actually ship.',
      },
      {
        label: 'Flip Back to Board',
        detail: 'Switch to Production Board anytime to view projects grouped by status.',
      },
      {
        label: 'Ask AI to Reschedule',
        detail: 'Tell Ask AI if your week changes and it can help adjust your plan.',
      },
    ],
    proTip: 'Open Today’s Plan in the top bar each morning to see only what matters today.',
  },
  dna: {
    surfaceKey: 'dna',
    title: 'Creator Profile · Voice & Niche',
    summary: 'Tune your niche, audience, tone of voice, and visual preferences so AI sounds like you.',
    quickTips: [
      {
        label: 'Keep Your Niche Sharp',
        detail: 'VideoRadar uses your Creator Profile to filter viral videos specifically for you.',
      },
      {
        label: 'Dial In Your Voice',
        detail: 'Update your speaking style and goals anytime your content direction evolves.',
      },
      {
        label: 'Replay Tour Anytime',
        detail: 'Use this guide or Profile settings whenever you want a quick refresher.',
      },
    ],
    proTip: 'Updating your niche immediately refreshes your VideoRadar recommendations.',
  },
};

const DEFAULT_PAGE_GUIDE: ContextualPageGuide = {
  surfaceKey: 'workspace',
  title: 'YouTuMax Studio',
  summary: 'Follow the 4-step creator flow: Discover viral ideas, save to Library, Create, and Plan.',
  quickTips: [
    {
      label: 'Find & Save Ideas',
      detail: 'Start in Discover to spot winning niche videos and bookmark favorites.',
    },
    {
      label: 'Create Faster',
      detail: 'Use Create to write scripts, design carousels, or cut raw footage in Video Editor.',
    },
    {
      label: 'Explore All 22 Tools',
      detail: 'Open All Tools anytime to search every studio organized by workflow step.',
    },
  ],
  proTip: 'Ask AI is available on every screen whenever you want a hook, rewrite, or idea.',
};

export type GuideTranslator = (key: string, params?: Record<string, string | number>) => string;

function localizeContextualPageGuide(
  base: ContextualPageGuide,
  t?: GuideTranslator
): ContextualPageGuide {
  if (!t) return base;
  const prefix = `guide.pages.${base.surfaceKey}`;
  const pick = (key: string, fallback: string): string => {
    const translated = t(key);
    return translated && translated !== key ? translated : fallback;
  };
  return {
    surfaceKey: base.surfaceKey,
    title: pick(`${prefix}.title`, base.title),
    summary: pick(`${prefix}.summary`, base.summary),
    quickTips: base.quickTips.map((tip, idx) => ({
      label: pick(`${prefix}.tip${idx + 1}Label`, tip.label),
      detail: pick(`${prefix}.tip${idx + 1}Detail`, tip.detail),
    })),
    proTip: pick(`${prefix}.proTip`, base.proTip),
  };
}

export function getContextualPageTooltipGuide(
  surfaceKey: string,
  t?: GuideTranslator
): ContextualPageGuide {
  const normalized = (surfaceKey || '').trim().toLowerCase();
  let base: ContextualPageGuide = DEFAULT_PAGE_GUIDE;
  if (CONTEXTUAL_PAGE_GUIDES[normalized]) {
    base = CONTEXTUAL_PAGE_GUIDES[normalized];
  } else if (normalized.includes('sound') || normalized.includes('sfx')) {
    base = CONTEXTUAL_PAGE_GUIDES.sounds;
  } else if (normalized.includes('note')) {
    base = CONTEXTUAL_PAGE_GUIDES.notes;
  } else if (normalized.includes('vault') || normalized.includes('library')) {
    base = CONTEXTUAL_PAGE_GUIDES.vault;
  } else if (
    normalized.includes('script') ||
    normalized.includes('studio') ||
    normalized.includes('carousel')
  ) {
    base = CONTEXTUAL_PAGE_GUIDES.scripts;
  } else if (normalized.includes('editor')) {
    base = CONTEXTUAL_PAGE_GUIDES['video-editor'];
  } else if (normalized.includes('calendar') || normalized.includes('timeline')) {
    base = CONTEXTUAL_PAGE_GUIDES.calendar;
  } else if (normalized.includes('pipeline') || normalized.includes('board')) {
    base = CONTEXTUAL_PAGE_GUIDES.pipeline;
  } else if (normalized.includes('dna') || normalized.includes('profile')) {
    base = CONTEXTUAL_PAGE_GUIDES.dna;
  }
  return localizeContextualPageGuide(base, t);
}

/**
 * Computes clamped, non-overlapping card coordinates for the Interactive Tour
 * across small mobile (360x740), standard phones (390x844), tablets (768x1024),
 * and desktop viewports (1440x900).
 */
export function computeResponsiveTourCardPosition(
  targetRect: TourRect | null,
  viewport: { width: number; height: number },
  cardWidth = 360,
  cardHeight = 290
): ResponsiveTourCardPlacement {
  const margin = viewport.width < 640 ? 12 : 20;
  const clampedWidth = Math.min(cardWidth, Math.max(260, viewport.width - margin * 2));
  const clampLeft = (left: number) =>
    Math.max(margin, Math.min(left, viewport.width - clampedWidth - margin));
  const clampTop = (top: number) =>
    Math.max(margin, Math.min(top, viewport.height - cardHeight - margin));

  // Mobile (< 768px): dock cleanly above bottom nav or below top header, never clipping
  if (viewport.width < 768) {
    const left = Math.round((viewport.width - clampedWidth) / 2);
    if (!targetRect) {
      return {
        top: Math.round(clampTop((viewport.height - cardHeight) / 2)),
        left,
        width: clampedWidth,
        placement: 'center',
      };
    }

    const targetCenterY = targetRect.top + targetRect.height / 2;
    // If target is in lower half (mobile bottom nav), place card safely above it
    if (targetCenterY > viewport.height * 0.55) {
      const aboveTop = Math.max(64, targetRect.top - cardHeight - 16);
      return {
        top: Math.round(clampTop(aboveTop)),
        left,
        width: clampedWidth,
        placement: 'above',
      };
    }

    // If target is in upper half (mobile top bar), place card safely below it
    const belowTop = targetRect.top + targetRect.height + 16;
    return {
      top: Math.round(clampTop(belowTop)),
      left,
      width: clampedWidth,
      placement: 'below',
    };
  }

  // Desktop / Tablet (>= 768px)
  if (!targetRect) {
    return {
      top: Math.round(clampTop((viewport.height - cardHeight) / 2)),
      left: Math.round((viewport.width - clampedWidth) / 2),
      width: clampedWidth,
      placement: 'center',
    };
  }

  // Target in left navigation rail -> place card neatly to the right of the rail
  if (targetRect.left < 220 && targetRect.top > 56) {
    const rightLeft = targetRect.left + targetRect.width + 18;
    if (rightLeft + clampedWidth + margin <= viewport.width) {
      return {
        top: Math.round(clampTop(targetRect.top - 12)),
        left: Math.round(rightLeft),
        width: clampedWidth,
        placement: 'right',
      };
    }
  }

  // Target in top bar -> place card cleanly underneath aligned to target right/center
  const belowTop = targetRect.top + targetRect.height + 16;
  if (belowTop + cardHeight + margin <= viewport.height) {
    const idealLeft = targetRect.left + targetRect.width / 2 - clampedWidth / 2;
    return {
      top: Math.round(belowTop),
      left: Math.round(clampLeft(idealLeft)),
      width: clampedWidth,
      placement: 'below',
    };
  }

  // Fallback: place above target
  return {
    top: Math.round(clampTop(targetRect.top - cardHeight - 16)),
    left: Math.round(clampLeft(targetRect.left + targetRect.width / 2 - clampedWidth / 2)),
    width: clampedWidth,
    placement: 'above',
  };
}

export function readTourCompletionStatus(storage?: Pick<Storage, 'getItem'> | null): TourCompletionStatus {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return 'pending';
  try {
    const raw = store.getItem(TOUR_STORAGE_KEY);
    if (raw === 'completed' || raw === 'dismissed') return raw;
  } catch {
    // ignore storage errors
  }
  return 'pending';
}

export function writeTourCompletionStatus(
  status: TourCompletionStatus,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(TOUR_STORAGE_KEY, status);
  } catch {
    // ignore storage errors
  }
}

export function readToolHintsEnabled(storage?: Pick<Storage, 'getItem'> | null): boolean {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return true;
  try {
    const raw = store.getItem(TOOL_HINTS_STORAGE_KEY);
    if (raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return true;
}

export function writeToolHintsEnabled(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(TOOL_HINTS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}
