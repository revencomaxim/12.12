/**
 * Pure, zero-LLM-cost deterministic language & production-quality filter for
 * VideoRadar and the 30-Video Niche Auto-Learner.
 *
 * Strictly filters non-target-language Reels (non-Latin scripts, Romanized
 * Hindi/Urdu "Hinglish", high-confidence non-English Latin clusters, regional
 * non-English tag/location signals) and low-quality spam/view-farm/glitch clips
 * while preserving minimal/aesthetic English visual Reels and multi-language creators.
 */

export interface ReelFilterInput {
  caption?: string | null;
  transcript?: string | null;
  creatorHandle?: string | null;
  creatorName?: string | null;
  creatorBio?: string | null;
  hashtags?: string[] | null;
  locationName?: string | null;
  audioTitle?: string | null;
  audioArtist?: string | null;
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  durationSec?: number | null;
}

export type ReelFilterCategory = 'off_language' | 'meme_spam' | 'low_quality';

export interface ReelFilterOptions {
  /**
   * When true (default for VideoRadar discovery feeds unless inside a visual-only B-roll filter),
   * rejects empty or hashtag-only captions with zero narrative substance.
   */
  requireNarrativeSubstance?: boolean;
  /**
   * When true (e.g., user explicitly picked the Cinematic B-Roll format filter),
   * allows visual-only minimal/empty captions while still enforcing language & anti-meme gates.
   */
  allowVisualOnly?: boolean;
}

export interface ReelFilterResult {
  allowed: boolean;
  reason?: string;
  category?: ReelFilterCategory;
  detectedScript?: string;
}

type ScriptFamily =
  | 'devanagari'
  | 'arabic_urdu'
  | 'bengali'
  | 'gurmukhi_punjabi'
  | 'gujarati'
  | 'tamil'
  | 'telugu'
  | 'kannada'
  | 'malayalam'
  | 'sinhala'
  | 'myanmar'
  | 'khmer'
  | 'lao'
  | 'cyrillic'
  | 'cjk_kana_hangul'
  | 'thai'
  | 'hebrew'
  | 'greek'
  | 'georgian'
  | 'armenian'
  | 'ethiopic'
  | 'vietnamese_diacritics';

const NON_LATIN_SCRIPT_PATTERNS: ReadonlyArray<{
  script: ScriptFamily;
  regex: RegExp;
  minCount?: number;
}> = [
  { script: 'devanagari', regex: /[\u0900-\u097F]/g },
  { script: 'arabic_urdu', regex: /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF]/g },
  { script: 'bengali', regex: /[\u0980-\u09FF]/g },
  { script: 'gurmukhi_punjabi', regex: /[\u0A00-\u0A7F]/g },
  { script: 'gujarati', regex: /[\u0A80-\u0AFF]/g },
  { script: 'tamil', regex: /[\u0B80-\u0BFF]/g },
  { script: 'telugu', regex: /[\u0C00-\u0C7F]/g },
  { script: 'kannada', regex: /[\u0C80-\u0CFF]/g },
  { script: 'malayalam', regex: /[\u0D00-\u0D7F]/g },
  { script: 'sinhala', regex: /[\u0D80-\u0DFF]/g },
  { script: 'myanmar', regex: /[\u1000-\u109F]/g },
  { script: 'khmer', regex: /[\u1780-\u17FF]/g },
  { script: 'lao', regex: /[\u0E80-\u0EFF]/g },
  { script: 'cyrillic', regex: /[\u0400-\u04FF]/g },
  { script: 'cjk_kana_hangul', regex: /[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g },
  { script: 'thai', regex: /[\u0E00-\u0E7F]/g },
  { script: 'hebrew', regex: /[\u0590-\u05FF]/g },
  { script: 'greek', regex: /[\u0370-\u03FF]/g },
  { script: 'georgian', regex: /[\u10A0-\u10FF]/g },
  { script: 'armenian', regex: /[\u0530-\u058F]/g },
  { script: 'ethiopic', regex: /[\u1200-\u137F]/g },
  {
    script: 'vietnamese_diacritics',
    regex: /[đơưĐƠƯảẻỉỏủỳỷỹỵạẹịọụằắẳẵặậệộựớờởỡợấầẩẫậếềểễệốồổỗộứừửữự]/g,
    minCount: 2,
  },
];

// Curated high-frequency Romanized Hindi/Urdu ("Hinglish") words (zero common English collisions)
const ROMANIZED_HINDI_URDU_WORDS = new Set<string>([
  'hai',
  'hain',
  'nahi',
  'nahin',
  'kya',
  'kaise',
  'kyun',
  'kyunki',
  'bhai',
  'yaar',
  'karo',
  'karna',
  'karte',
  'karta',
  'karti',
  'karne',
  'karke',
  'mein',
  'aap',
  'aapko',
  'aapka',
  'aapki',
  'hum',
  'humara',
  'hamara',
  'dekho',
  'dekhiye',
  'samjho',
  'liye',
  'wala',
  'wali',
  'wale',
  'bhi',
  'aur',
  'toh',
  'bahut',
  'bohot',
  'sabse',
  'apna',
  'apne',
  'apni',
  'zindagi',
  'paisa',
  'paise',
  'dosto',
  'doston',
  'kuch',
  'matlab',
  'bilkul',
  'sirf',
  'khud',
  'abhi',
  'phir',
  'lekin',
  'agar',
  'chahiye',
  'hota',
  'hoti',
  'hote',
  'raha',
  'rahi',
  'rahe',
  'gaya',
  'gayi',
  'gaye',
  'yeh',
  'woh',
  'mera',
  'meri',
  'tera',
  'teri',
  'tumhe',
  'lagta',
  'lagti',
  'lagte',
  'banao',
  'sikho',
  'batata',
  'batao',
  'zaroor',
  'isliye',
  'pehle',
  'saath',
  'aaj',
  'khush',
  'shuru',
  'kaam',
  'logon',
  'sakta',
  'sakti',
  'sakte',
  'duniya',
  'sapne',
  'mehnat',
  'bina',
  'waqt',
  'samay',
  'jaise',
  'waise',
  'itna',
  'itni',
  'kitna',
  'kitni',
  'milta',
  'milti',
  'chalo',
  'rakho',
  'socho',
  'dost',
  'bhaiyo',
  'behen',
  'yaaron',
  'ladka',
  'ladki',
  'pagal',
  'mazaa',
  'maza',
  'mast',
  'jhakaas',
  'kadak',
  'bakwas',
  'faltu',
  'kamaal',
  'shandar',
  'zabardast',
  'bindass',
  'beizzati',
  'rishta',
  'shaadi',
  'pyaar',
  'pyar',
  'ishq',
  'mohabbat',
  'dosti',
  'khabar',
  'dhamaka',
  'tadka',
  'jugaad',
  'dekhte',
  'sunlo',
  'samajh',
  'batate',
  'bataunga',
  'sikhenge',
  'milega',
  'milenge',
  'chahiye',
  'dekhna',
  'kuchh',
  'bahot',
  'tumhara',
  'humse',
  'iska',
  'iski',
  'iske',
  'unka',
  'unki',
  'unke',
  'raat',
  'pta',
  'pata',
  'agr',
  'barish',
  'baarish',
  'dosto',
  'doston',
  'bohot',
  'samjho',
  'liye',
  'wala',
  'wali',
  'wale',
  'nhi',
  'karke',
  'jisse',
  'zyada',
  'jyada',
  'thoda',
  'ekdum',
  'zarur',
  'achha',
  'accha',
  'behtar',
  'kisi',
  'baat',
  'zyada',
  'jyada',
  'samajhna',
  'seekho',
  'seekhna',
  'banane',
  'banaya',
  'banayi',
  'dikhao',
  'dikhata',
  'bataya',
  'bataiye',
  'kijiye',
  'rehta',
  'rehti',
  'chalta',
  'chalti',
  'karoge',
  'karega',
  'karenge',
  'hoga',
  'hogi',
  'honge',
  'dekhne',
  'sahi',
  'galat',
  'jaldi',
  'dheere',
  'achha',
  'accha',
  'theek',
  'tareeka',
  'tarika',
  'asli',
  'sasta',
  'mehnga',
  'kamyabi',
  'manzil',
  'safar',
  'paani',
  'khana',
  'ghar',
  'shehar',
  'desh',
  'dukaan',
  'chhota',
  'bada',
  'naya',
  'purana',
  'bura',
  'upar',
  'neeche',
  'andar',
  'bahar',
  'aage',
  'peeche',
  'sawaal',
  'jawaab',
]);

const ROMANIZED_HINDI_URDU_PHRASES: ReadonlyArray<RegExp> = [
  /\bvideo\s+ko\b/i,
  /\bkya\s+hai\b/i,
  /\bkaise\s+kare\b/i,
  /\bkaise\s+banaye\b/i,
  /\bdekho\s+bhai\b/i,
  /\bkaro\s+bhai\b/i,
  /\bmera\s+naam\b/i,
  /\bcomment\s+karo\b/i,
  /\bfollow\s+karo\b/i,
  /\bshare\s+karo\b/i,
  /\bsave\s+karo\b/i,
  /\btag\s+karo\b/i,
  /\blike\s+karo\b/i,
  /\bsach\s+mein\b/i,
  /\bmujhe\s+lagta\b/i,
  /\btere\s+liye\b/i,
  /\bapne\s+dost\b/i,
];

// Lightweight unmistakable non-English Latin stopword sets (used only when targetLanguage is English)
const NON_ENGLISH_LATIN_CLUSTERS: ReadonlyArray<{ lang: string; words: ReadonlySet<string> }> = [
  {
    lang: 'spanish',
    words: new Set([
      'que',
      'para',
      'como',
      'pero',
      'porque',
      'estoy',
      'tienes',
      'todos',
      'esta',
      'estos',
      'nunca',
      'siempre',
      'cuando',
      'donde',
      'aqui',
      'quiero',
      'puedes',
      'haciendo',
      'tambien',
      'puede',
      'mejor',
      'mucho',
      'desde',
      'sobre',
      'tiene',
      'hacer',
    ]),
  },
  {
    lang: 'portuguese',
    words: new Set([
      'voce',
      'voces',
      'tambem',
      'muito',
      'isso',
      'aqui',
      'entao',
      'agora',
      'porque',
      'fazer',
      'melhor',
      'sempre',
      'quem',
      'tudo',
      'nao',
      'esta',
      'estou',
      'pode',
      'como',
      'para',
      'sobre',
      'onde',
      'quando',
      'ainda',
    ]),
  },
  {
    lang: 'indonesian',
    words: new Set([
      'yang',
      'dan',
      'tidak',
      'untuk',
      'dengan',
      'dari',
      'ini',
      'itu',
      'bisa',
      'kamu',
      'aku',
      'saya',
      'kalau',
      'karena',
      'sudah',
      'buat',
      'banget',
      'biar',
      'aja',
      'bang',
      'kita',
      'lagi',
      'juga',
      'sama',
    ]),
  },
  {
    lang: 'turkish',
    words: new Set([
      'icin',
      'ama',
      'cok',
      'degil',
      'nasil',
      'neden',
      'boyle',
      'simdi',
      'burada',
      'olan',
      'gibi',
      'kadar',
      'olarak',
      'daha',
      'benim',
      'senin',
      'bir',
      'veya',
      'hakkinda',
      'zaman',
    ]),
  },
  {
    lang: 'french',
    words: new Set([
      'avec',
      'pour',
      'dans',
      'mais',
      'vous',
      'nous',
      'tout',
      'tres',
      'cette',
      'sont',
      'fait',
      'etre',
      'aussi',
      'comme',
      'quand',
      'toujours',
      'jamais',
      'aujourd',
      'alors',
      'votre',
      'notre',
      'chez',
    ]),
  },
  {
    lang: 'german',
    words: new Set([
      'und',
      'nicht',
      'auch',
      'aber',
      'oder',
      'wenn',
      'weil',
      'hier',
      'noch',
      'sehr',
      'kann',
      'wird',
      'sind',
      'haben',
      'schon',
      'immer',
      'mein',
      'dein',
      'jetzt',
      'einfach',
      'wirklich',
      'durch',
    ]),
  },
  {
    lang: 'italian',
    words: new Set([
      'che',
      'perche',
      'anche',
      'questo',
      'questa',
      'sono',
      'tutto',
      'sempre',
      'quando',
      'dove',
      'fare',
      'come',
      'dopo',
      'prima',
      'molto',
      'senza',
      'degli',
      'della',
      'delle',
    ]),
  },
  {
    lang: 'tagalog',
    words: new Set([
      'ang',
      'mga',
      'pero',
      'kasi',
      'dito',
      'yung',
      'naman',
      'talaga',
      'hindi',
      'pwede',
      'sana',
      'parang',
      'ako',
      'ikaw',
      'tayo',
      'natin',
      'nila',
      'kayo',
      'siya',
      'grabe',
      'sobrang',
      'ganito',
      'ganun',
    ]),
  },
  {
    lang: 'romanized_arabic',
    words: new Set([
      'habibi',
      'wallah',
      'wallahi',
      'yalla',
      'shukran',
      'khalas',
      'yaani',
      'mashallah',
      'inshallah',
      'alhamdulillah',
      'subhanallah',
      'marhaba',
      'kifak',
      'shabab',
      'mabrook',
      'tamam',
    ]),
  },
  {
    lang: 'polish',
    words: new Set([
      'jest',
      'nie',
      'tego',
      'bardzo',
      'tutaj',
      'teraz',
      'zawsze',
      'nigdy',
      'tylko',
      'wszystko',
      'moze',
      'ktory',
      'ktore',
      'przez',
      'przed',
      'dzieki',
      'wiecej',
      'dlaczego',
      'bedzie',
    ]),
  },
  {
    lang: 'romanian',
    words: new Set([
      'este',
      'pentru',
      'sunt',
      'foarte',
      'acum',
      'aici',
      'cand',
      'unde',
      'doar',
      'toate',
      'despre',
      'daca',
      'poti',
      'faci',
      'mereu',
      'niciodata',
      'deci',
    ]),
  },
  {
    lang: 'dutch',
    words: new Set([
      'niet',
      'voor',
      'maar',
      'deze',
      'altijd',
      'nooit',
      'hier',
      'waar',
      'wanneer',
      'alleen',
      'alles',
      'omdat',
      'kunnen',
      'hebben',
      'worden',
      'jullie',
      'mijn',
      'jouw',
      'echt',
    ]),
  },
];

const ENGLISH_ANCHOR_STOPWORDS = new Set<string>([
  'the',
  'and',
  'that',
  'this',
  'with',
  'from',
  'your',
  'have',
  'what',
  'when',
  'how',
  'why',
  'just',
  'about',
  'into',
  'they',
  'their',
  'there',
  'here',
  'make',
  'more',
  'most',
  'will',
  'would',
  'could',
  'should',
  'because',
  'before',
  'after',
  'never',
  'always',
  'every',
  'people',
  'using',
  'actually',
  'really',
]);

const REGIONAL_NON_ENGLISH_TAGS = new Set<string>([
  'hindi',
  'hindireels',
  'hindimotivation',
  'hindiquotes',
  'hindistatus',
  'hindisong',
  'urdu',
  'urdushayari',
  'urdupoetry',
  'urduquotes',
  'shayari',
  'bollywood',
  'bollywoodsongs',
  'desimemes',
  'pakistanireels',
  'pakistan',
  'pakistani',
  'karachi',
  'lahore',
  'islamabad',
  'indianreels',
  'india',
  'mumbai',
  'delhi',
  'newdelhi',
  'bangalore',
  'bengaluru',
  'kolkata',
  'jaipur',
  'hyderabad',
  'pune',
  'chennai',
  'bhojpuri',
  'punjabi',
  'marathi',
  'tamil',
  'telugu',
  'gujarati',
  'kannada',
  'malayalam',
  'hindustani',
  'indians',
  'desi',
  'reelsindia',
  'exploreindia',
  'viralindia',
  'trendingindia',
  'indiamemes',
  'indianmemes',
  'cricketreels',
  'iplreels',
  'tollywood',
  'kollywood',
  'mollywood',
  'sandalwood',
  'whatsappstatus',
  'statusvideo',
  'sadstatus',
  'lovestatus',
  'hindimemes',
  'bollywoodmemes',
  'indiancomedy',
  'desicomedy',
  'desivibes',
  'punjabireels',
  'marathireels',
  'tamilreels',
  'telugureels',
  'gujaratireels',
  'kannadareels',
  'malayalamreels',
  'bengalireels',
  'bhojpurireels',
  'indiatrending',
  'reelskarofeelkaro',
  'reelitfeelit',
  'indianhumour',
  'desihumour',
  'noida',
  'gurgaon',
  'gurugram',
  'indore',
  'surat',
  'patna',
  'bhopal',
  'nagpur',
  'kochi',
  'coimbatore',
  'bangladesh',
  'bangladeshi',
  'dhaka',
  'bangla',
  'bengali',
  'nepal',
  'nepali',
  'kathmandu',
  'srilanka',
  'sinhala',
  'lollywood',
  'bharat',
  'hindustan',
  'punjabistatus',
  'urdustatus',
  'desivlog',
  'indianvlogger',
  'pakistanivlogger',
  'indiancreator',
  'pakistanicreator',
  'delhigram',
  'mumbaigram',
  'karachigram',
  'lahoregram',
]);

const REGIONAL_HANDLE_PATTERN =
  /(hindireels|indianreels|reelsindia|pakistanireels|bollywood|lollywood|desimeme|desicomedy|desivlog|tollywood|kollywood|shayari|whatsappstatus|cricketreels|hindimeme|indianmeme|punjabireels|tamilreels|telugureels|marathireels|gujaratireels|bengalireels|bhojpurireels)/i;

const REGIONAL_HANDLE_SEGMENT_PATTERN =
  /(^|[._-])(pakistan|pakistani|indian|india|bharat|hindustan|karachi|lahore|islamabad|rawalpindi|faisalabad|multan|peshawar|mumbai|delhi|newdelhi|bangalore|bengaluru|kolkata|hyderabad|chennai|pune|jaipur|lucknow|ahmedabad|chandigarh|dhaka|bangladesh|bangladeshi|bangla|kathmandu|nepal|nepali|srilanka|urdu|hindi|punjabi|marathi|gujarati|tamil|telugu|kannada|malayalam|bengali|bhojpuri|desi)($|[._0-9-])/i;

const REGIONAL_AUDIO_CUE_PATTERN =
  /\b(bollywood|lollywood|bhojpuri|tollywood|kollywood|mollywood|qawwali|ghazal|shayari|bhajan|hindi\s+(?:song|lofi|remix|music|dialogue|podcast|audio)|punjabi\s+(?:song|lofi|remix|music|beats)|urdu\s+(?:song|poetry|shayari|dialogue|audio)|pakistani\s+(?:song|drama|ost|music)|indian\s+(?:lofi|remix|song|bgm)|desi\s+(?:remix|lofi|beats|hip\s*hop)|tamil\s+(?:song|bgm|status)|telugu\s+(?:song|bgm|status)|marathi\s+(?:song|status)|gujarati\s+(?:song|status)|bengali\s+(?:song|lofi)|bangla\s+(?:song|gaan)|nepali\s+(?:song|geet))\b/i;

const REGIONAL_LOCATION_WORDS = new Set<string>([
  'india',
  'pakistan',
  'bangladesh',
  'nepal',
  'mumbai',
  'delhi',
  'karachi',
  'lahore',
  'islamabad',
  'bangalore',
  'bengaluru',
  'kolkata',
  'jaipur',
  'hyderabad',
  'pune',
  'chennai',
  'lucknow',
  'ahmedabad',
  'chandigarh',
  'rawalpindi',
  'faisalabad',
  'multan',
  'peshawar',
  'dhaka',
  'kathmandu',
  'hindi',
  'urdu',
  'bollywood',
  'lollywood',
  'shayari',
  'bhojpuri',
  'tollywood',
  'kollywood',
  'bangla',
]);

const FOLLOW_BAIT_TAGS = new Set<string>([
  'f4f',
  'l4l',
  'followforfollow',
  'follow4follow',
  'likeforlike',
  'like4like',
  'gaintrick',
  'viralpost',
  'trendingnow',
  'follow4like',
  'followme',
  'followback',
  'sub4sub',
  'instafollow',
  'followforlike',
  'likesforlikes',
  'tagafriend',
]);

const MEME_SPAM_HASHTAGS = new Set<string>([
  'meme',
  'memes',
  'memesdaily',
  'dailymemes',
  'bestmemes',
  'dankmemes',
  'dank',
  'shitpost',
  'shitposting',
  'funnyvideos',
  'funnyreels',
  'funnymemes',
  'funny',
  'prank',
  'pranks',
  'prankvideo',
  'prankvideos',
  'prankster',
  'comedy',
  'comedyvideos',
  'comedyreels',
  'relatablememes',
  'roast',
  'roasting',
  'troll',
  'trolling',
  'trollvideos',
  'fails',
  'epicfails',
  'viralmemes',
  'followforfollow',
  'tagafriend',
  'repost',
  'reposts',
  'memepage',
  'memespage',
  'sarcasm',
  'sarcasticmemes',
  'darkhumor',
  'darkmemes',
  'hoodmemes',
  'wholesomememes',
  'whatsappstatus',
  'statusvideo',
  'sadstatus',
]);

const MEME_SPAM_HANDLE_PATTERN =
  /(^|[._-])(meme|memes|shitpost|shitposting|dank|dankmemes|prank|pranks|prankster|troll|trolling|roast|fails|epicfails|funnyvideos|funnyreels|viralmemes|relatablememes|dailymemes|memepage|memespage|repost|repostpage|clipfarm|viralclips|laughfactory|comedyreels|comedyvideos)($|[._0-9-])|(memes|shitpost|pranks|dankmemes|funnyvideos|funnyreels|viralmemes|relatablememes|dailymemes|memepage|repostpage|viralclips)$/i;

const MEME_SPAM_CAPTION_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(shitpost|shitposting|dank\s+memes?|relatable\s+memes?|viral\s+memes?|daily\s+memes?|memes?\s+daily|meme\s+page)\b/i,
  /\b(public\s+prank|prank\s+gone\s+wrong|gold\s+digger\s+prank|pranking\s+strangers|funny\s+videos?|try\s+not\s+to\s+laugh|epic\s+fails?|funny\s+fails?)\b/i,
  /\b(tag\s+a\s+friend|tag\s+your\s+(bestie|friend|homie|bro)|send\s+this\s+to\s+(a\s+friend|your\s+crush|someone\s+who)|double\s+tap\s+if\s+you\s+(agree|relate|laugh)|follow\s+for\s+follow|follow\s+for\s+more\s+memes)\b/i,
  /\bcomment\s+["'“”]?link["'“”]?\b/i,
  /\b(dm\s+for\s+(credit|removal)|credit\s+to\s+the\s+owner|no\s+copyright\s+intended|repost\s+from\s+@)\b/i,
];

const SHORT_CAPTION_MEME_KEYWORD_PATTERN =
  /\b(memes?|pranks?|pranking|shitpost|trolling|roasting|fails|laughing\s+so\s+hard|lol\s+lmao)\b/i;

const CULINARY_ROAST_SAFE_PATTERN =
  /\b(coffee\s+roast|roast(ed|ing)?\s+(coffee|beans|garlic|chicken|pork|beef|lamb|vegetables|veggies|potatoes|peppers|tomatoes|nuts))\b/i;

export function normalizeTargetLanguage(raw?: string | null): string {
  const cleaned = String(raw || '').trim();
  return cleaned || 'English';
}

export function isEnglishTargetLanguage(targetLanguage?: string | null): boolean {
  const norm = normalizeTargetLanguage(targetLanguage).toLowerCase();
  return (
    norm === 'en' ||
    norm === 'eng' ||
    norm === 'english' ||
    norm.startsWith('en-') ||
    norm.startsWith('en_') ||
    norm.startsWith('english ')
  );
}

export function isGermanTargetLanguage(targetLanguage?: string | null): boolean {
  const norm = normalizeTargetLanguage(targetLanguage).toLowerCase();
  return (
    norm === 'de' ||
    norm === 'deu' ||
    norm === 'ger' ||
    norm === 'german' ||
    norm === 'deutsch' ||
    norm.startsWith('de-') ||
    norm.startsWith('de_') ||
    norm.startsWith('german ')
  );
}

function getAllowedNonLatinScriptsForLanguage(targetLanguage: string): ReadonlySet<ScriptFamily> {
  const norm = normalizeTargetLanguage(targetLanguage).toLowerCase();
  if (/(hindi|marathi|nepali|sanskrit|devanagari)/.test(norm)) {
    return new Set<ScriptFamily>(['devanagari']);
  }
  if (/(arabic|urdu|persian|farsi|pashto)/.test(norm)) {
    return new Set<ScriptFamily>(['arabic_urdu']);
  }
  if (/(bengali|bangla)/.test(norm)) {
    return new Set<ScriptFamily>(['bengali']);
  }
  if (/(punjabi|gurmukhi)/.test(norm)) {
    return new Set<ScriptFamily>(['gurmukhi_punjabi']);
  }
  if (/gujarati/.test(norm)) {
    return new Set<ScriptFamily>(['gujarati']);
  }
  if (/tamil/.test(norm)) {
    return new Set<ScriptFamily>(['tamil']);
  }
  if (/telugu/.test(norm)) {
    return new Set<ScriptFamily>(['telugu']);
  }
  if (/kannada/.test(norm)) {
    return new Set<ScriptFamily>(['kannada']);
  }
  if (/malayalam/.test(norm)) {
    return new Set<ScriptFamily>(['malayalam']);
  }
  if (
    norm === 'ru' ||
    norm === 'rus' ||
    norm.startsWith('ru-') ||
    norm.startsWith('ru_') ||
    norm.includes('русск') ||
    /(russian|ukrainian|bulgarian|serbian|belarusian|kazakh|cyrillic)/.test(norm)
  ) {
    return new Set<ScriptFamily>(['cyrillic']);
  }
  if (/(japanese|chinese|mandarin|cantonese|korean|cjk|hangul)/.test(norm)) {
    return new Set<ScriptFamily>(['cjk_kana_hangul']);
  }
  if (/thai/.test(norm)) {
    return new Set<ScriptFamily>(['thai']);
  }
  if (/sinhala/.test(norm)) {
    return new Set<ScriptFamily>(['sinhala']);
  }
  if (/(burmese|myanmar)/.test(norm)) {
    return new Set<ScriptFamily>(['myanmar']);
  }
  if (/(khmer|cambodian)/.test(norm)) {
    return new Set<ScriptFamily>(['khmer']);
  }
  if (/lao/.test(norm)) {
    return new Set<ScriptFamily>(['lao']);
  }
  if (/hebrew/.test(norm)) {
    return new Set<ScriptFamily>(['hebrew']);
  }
  if (/greek/.test(norm)) {
    return new Set<ScriptFamily>(['greek']);
  }
  if (/georgian/.test(norm)) {
    return new Set<ScriptFamily>(['georgian']);
  }
  if (/armenian/.test(norm)) {
    return new Set<ScriptFamily>(['armenian']);
  }
  if (/(amharic|ethiopic)/.test(norm)) {
    return new Set<ScriptFamily>(['ethiopic']);
  }
  if (/vietnamese/.test(norm)) {
    return new Set<ScriptFamily>(['vietnamese_diacritics']);
  }
  // Latin-script languages (English, Spanish, Portuguese, French, German, Romanian, Italian, Turkish, Indonesian, etc.)
  return new Set<ScriptFamily>();
}

function foldDiacritics(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function resolveTargetLatinClusterLang(targetLanguage?: string | null): string | null {
  const norm = foldDiacritics(normalizeTargetLanguage(targetLanguage)).toLowerCase();
  if (
    norm === 'de' ||
    norm === 'deu' ||
    norm === 'ger' ||
    norm === 'german' ||
    norm === 'deutsch' ||
    norm.startsWith('de-') ||
    norm.startsWith('de_') ||
    norm.startsWith('german ')
  ) {
    return 'german';
  }
  if (
    norm === 'ro' ||
    norm === 'ron' ||
    norm === 'rum' ||
    norm.includes('romanian') ||
    norm.includes('romana') ||
    norm.startsWith('ro-') ||
    norm.startsWith('ro_')
  ) {
    return 'romanian';
  }
  if (
    norm === 'es' ||
    norm === 'spa' ||
    norm.includes('spanish') ||
    norm.includes('espanol') ||
    norm.startsWith('es-') ||
    norm.startsWith('es_')
  ) {
    return 'spanish';
  }
  if (
    norm === 'fr' ||
    norm === 'fra' ||
    norm === 'fre' ||
    norm.includes('french') ||
    norm.includes('francais') ||
    norm.startsWith('fr-') ||
    norm.startsWith('fr_')
  ) {
    return 'french';
  }
  if (
    norm === 'it' ||
    norm === 'ita' ||
    norm.includes('italian') ||
    norm.includes('italiano') ||
    norm.startsWith('it-') ||
    norm.startsWith('it_')
  ) {
    return 'italian';
  }
  if (
    norm === 'pt' ||
    norm === 'por' ||
    norm.includes('portuguese') ||
    norm.includes('portugues') ||
    norm.startsWith('pt-') ||
    norm.startsWith('pt_')
  ) {
    return 'portuguese';
  }
  return null;
}

export function extractHashtagsFromText(text?: string | null): string[] {
  if (!text) return [];
  const matches = String(text).match(/#([\p{L}\p{N}_]+)/gu);
  if (!matches) return [];
  return matches.map((tag) => tag.slice(1).toLowerCase());
}

export function extractHashtagsFromReel(reel: ReelFilterInput): string[] {
  const rawList: string[] = [];
  if (Array.isArray(reel.hashtags)) {
    for (const tag of reel.hashtags) {
      const cleaned = String(tag || '')
        .trim()
        .replace(/^#+/, '')
        .toLowerCase();
      if (cleaned) rawList.push(cleaned);
    }
  }
  rawList.push(...extractHashtagsFromText(reel.caption));
  rawList.push(...extractHashtagsFromText(reel.creatorBio));
  return rawList;
}

function stripNonCopyArtifacts(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/@[a-z0-9._]+/gi, ' ')
    .replace(/#[\p{L}\p{N}_]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeLatinWords(text: string): string[] {
  const cleaned = stripNonCopyArtifacts(text);
  if (!cleaned) return [];
  const folded = foldDiacritics(cleaned).toLowerCase();
  const matches = folded.match(/[a-z]{2,}/g);
  return matches || [];
}

function detectDisallowedNonLatinScript(
  combinedText: string,
  allowedScripts: ReadonlySet<ScriptFamily>
): { script: ScriptFamily; count: number } | null {
  if (!combinedText) return null;
  let totalDisallowed = 0;
  let dominantScript: ScriptFamily | null = null;
  let dominantCount = 0;
  let dominantMinCount = 2;

  for (const entry of NON_LATIN_SCRIPT_PATTERNS) {
    if (allowedScripts.has(entry.script)) continue;
    const matches = combinedText.match(entry.regex);
    const count = matches ? matches.length : 0;
    const minNeeded = entry.minCount ?? 2;
    if (count > 0) {
      totalDisallowed += count;
      if (count > dominantCount) {
        dominantCount = count;
        dominantScript = entry.script;
        dominantMinCount = minNeeded;
      }
    }
  }

  if (dominantScript && (dominantCount >= dominantMinCount || (dominantMinCount <= 2 && totalDisallowed >= 2))) {
    return { script: dominantScript, count: totalDisallowed };
  }
  return null;
}

function hasRegionalLocationOrBioSignal(locationName?: string | null, creatorBio?: string | null): boolean {
  const sources = [locationName, creatorBio].filter(Boolean) as string[];
  for (const src of sources) {
    const folded = foldDiacritics(String(src)).toLowerCase();
    const words = folded.match(/[a-z]{3,}/g) || [];
    for (const w of words) {
      if (REGIONAL_LOCATION_WORDS.has(w)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Evaluates a Reel candidate against language purity and production-quality gates.
 *
 * Rules:
 * - Quality & spam gates run for ALL target languages.
 * - Unrelated non-Latin scripts are blocked for ALL target languages (respecting
 *   the target language's native script when non-English).
 * - Romanized Hindi/Urdu ("Hinglish"), non-English Latin stopword clusters, and
 *   regional non-English tag/location gates run strictly when `targetLanguage` is English.
 */
export function evaluateReelLanguageAndQuality(
  reel: ReelFilterInput,
  targetLanguage = 'English',
  opts?: ReelFilterOptions
): ReelFilterResult {
  const effectiveLang = normalizeTargetLanguage(targetLanguage);
  const targetIsEnglish = isEnglishTargetLanguage(effectiveLang);
  const targetIsGerman = isGermanTargetLanguage(effectiveLang);
  const targetLatinClusterLang = resolveTargetLatinClusterLang(effectiveLang);
  const enforceWesternLatinRegionalGate =
    targetIsEnglish || targetIsGerman || targetLatinClusterLang !== null;

  const caption = String(reel.caption || '');
  const transcript = String(reel.transcript || '');
  const creatorHandle = String(reel.creatorHandle || '');
  const creatorName = String(reel.creatorName || '');
  const creatorBio = String(reel.creatorBio || '');
  const locationName = String(reel.locationName || '');
  const audioTitle = String(reel.audioTitle || '');
  const audioArtist = String(reel.audioArtist || '');

  const rawHashtags = extractHashtagsFromReel(reel);
  const uniqueHashtags = Array.from(new Set(rawHashtags));

  // D1. Ultra-short glitch clips (applies to all target languages)
  if (
    typeof reel.durationSec === 'number' &&
    Number.isFinite(reel.durationSec) &&
    reel.durationSec > 0 &&
    reel.durationSec < 3
  ) {
    return { allowed: false, reason: 'low_quality_spam', category: 'low_quality' };
  }

  // D2. Hashtag stuffing / follow-bait spam (applies to all target languages)
  if (uniqueHashtags.length > 22) {
    return { allowed: false, reason: 'spam_hashtag_stuffing', category: 'meme_spam' };
  }
  let followBaitCount = 0;
  for (const tag of uniqueHashtags) {
    if (FOLLOW_BAIT_TAGS.has(tag)) {
      followBaitCount += 1;
    }
  }
  if (followBaitCount >= 3) {
    const copyWithoutTags = stripNonCopyArtifacts(`${caption} ${transcript}`);
    if (copyWithoutTags.length < 60) {
      return { allowed: false, reason: 'spam_hashtag_stuffing', category: 'meme_spam' };
    }
  }

  // D3. Engagement-ratio view-farm anomaly (applies to all target languages)
  if (
    typeof reel.views === 'number' &&
    Number.isFinite(reel.views) &&
    reel.views >= 50_000 &&
    typeof reel.likes === 'number' &&
    Number.isFinite(reel.likes) &&
    reel.likes > 0 &&
    reel.likes / reel.views < 0.0015
  ) {
    return { allowed: false, reason: 'low_engagement_spam', category: 'low_quality' };
  }

  // A. Non-Latin Script Gate (runs BEFORE meme gate so off-language counts are attributed cleanly)
  const combinedScriptText = [
    caption,
    transcript,
    creatorName,
    creatorBio,
    locationName,
    audioTitle,
    audioArtist,
    uniqueHashtags.join(' '),
  ]
    .filter(Boolean)
    .join(' ');

  const allowedScripts = getAllowedNonLatinScriptsForLanguage(effectiveLang);
  const disallowedScript = detectDisallowedNonLatinScript(combinedScriptText, allowedScripts);
  if (disallowedScript) {
    return {
      allowed: false,
      reason: 'non_latin_script',
      category: 'off_language',
      detectedScript: disallowedScript.script,
    };
  }

  // C. Regional Non-English Tag / Handle / Location / Audio Gate (English & German Latin targets)
  if (enforceWesternLatinRegionalGate) {
    for (const tag of uniqueHashtags) {
      if (REGIONAL_NON_ENGLISH_TAGS.has(tag)) {
        return {
          allowed: false,
          reason: 'regional_non_english_tags',
          category: 'off_language',
        };
      }
    }
    if (
      REGIONAL_HANDLE_PATTERN.test(creatorHandle) ||
      REGIONAL_HANDLE_PATTERN.test(creatorName) ||
      REGIONAL_HANDLE_SEGMENT_PATTERN.test(creatorHandle) ||
      REGIONAL_HANDLE_SEGMENT_PATTERN.test(creatorName)
    ) {
      return {
        allowed: false,
        reason: 'regional_non_english_tags',
        category: 'off_language',
      };
    }
    if (hasRegionalLocationOrBioSignal(locationName, creatorBio)) {
      return {
        allowed: false,
        reason: 'regional_non_english_tags',
        category: 'off_language',
      };
    }

    const audioCombined = `${audioTitle} ${audioArtist}`.trim();
    if (audioCombined) {
      if (REGIONAL_AUDIO_CUE_PATTERN.test(audioCombined)) {
        return {
          allowed: false,
          reason: 'regional_non_english_audio',
          category: 'off_language',
        };
      }
      const audioTitleClean = audioTitle.trim();
      if (audioTitleClean) {
        const audioTokens = tokenizeLatinWords(audioTitleClean);
        const audioHinglishDistinct = new Set<string>();
        for (const t of audioTokens) {
          if (ROMANIZED_HINDI_URDU_WORDS.has(t)) audioHinglishDistinct.add(t);
        }
        const audioHasPhrase = ROMANIZED_HINDI_URDU_PHRASES.some((re) => re.test(audioTitleClean));
        if (audioHasPhrase || audioHinglishDistinct.size >= 2) {
          return {
            allowed: false,
            reason: 'regional_non_english_audio',
            category: 'off_language',
          };
        }
      }
    }

    // B. Romanized Hindi/Urdu ("Hinglish") & Non-Target Latin Stopword Gate
    const copyText = `${caption} ${transcript}`.trim();
    const tokens = tokenizeLatinWords(copyText);

    if (tokens.length > 0) {
      const distinctHinglish = new Set<string>();
      let hinglishHits = 0;
      for (const token of tokens) {
        if (ROMANIZED_HINDI_URDU_WORDS.has(token)) {
          distinctHinglish.add(token);
          hinglishHits += 1;
        }
      }

      let phraseHits = 0;
      for (const phraseRe of ROMANIZED_HINDI_URDU_PHRASES) {
        if (phraseRe.test(copyText)) {
          phraseHits += 1;
        }
      }

      const effectiveDistinct = distinctHinglish.size + phraseHits;
      const effectiveHits = hinglishHits + phraseHits * 2;
      const ratio = effectiveHits / tokens.length;

      if (
        (tokens.length <= 25 && effectiveDistinct >= 2) ||
        effectiveDistinct >= 3 ||
        (tokens.length >= 4 && effectiveHits >= 2 && ratio >= 0.12)
      ) {
        return {
          allowed: false,
          reason: 'romanized_non_english',
          category: 'off_language',
        };
      }

      // Other non-target Latin stopword cluster rejection (for >= 5 Latin words so minimal captions pass)
      if (tokens.length >= 5) {
        let englishHits = 0;
        for (const token of tokens) {
          if (ENGLISH_ANCHOR_STOPWORDS.has(token)) {
            englishHits += 1;
          }
        }
        const targetClusterWords = targetLatinClusterLang
          ? NON_ENGLISH_LATIN_CLUSTERS.find((c) => c.lang === targetLatinClusterLang)?.words
          : undefined;
        let targetClusterHits = 0;
        if (targetClusterWords) {
          for (const token of tokens) {
            if (targetClusterWords.has(token)) {
              targetClusterHits += 1;
            }
          }
        }
        const anchorHits = Math.max(englishHits, targetClusterHits);
        const anchorRatio = anchorHits / tokens.length;

        for (const cluster of NON_ENGLISH_LATIN_CLUSTERS) {
          if (targetIsGerman && cluster.lang === 'german') continue;
          if (targetLatinClusterLang && cluster.lang === targetLatinClusterLang) continue;
          const matchedDistinct = new Set<string>();
          let matchedHits = 0;
          for (const token of tokens) {
            if (cluster.words.has(token)) {
              matchedDistinct.add(token);
              matchedHits += 1;
            }
          }
          if (
            matchedDistinct.size >= 4 &&
            (targetClusterHits === 0 || matchedHits > targetClusterHits * 1.5) &&
            (anchorRatio < 0.08 || matchedHits >= Math.max(4, anchorHits * 2))
          ) {
            return {
              allowed: false,
              reason: 'romanized_non_english',
              category: 'off_language',
            };
          }
        }
      }
    }
  }

  // D4. Anti-Meme, Anti-Prank, Anti-Repost & Engagement-Bait Gate (applies to ALL target languages)
  for (const tag of uniqueHashtags) {
    if (MEME_SPAM_HASHTAGS.has(tag)) {
      return { allowed: false, reason: 'meme_prank_repost_spam', category: 'meme_spam' };
    }
  }
  if (
    MEME_SPAM_HANDLE_PATTERN.test(creatorHandle) ||
    MEME_SPAM_HANDLE_PATTERN.test(creatorName)
  ) {
    return { allowed: false, reason: 'meme_prank_repost_spam', category: 'meme_spam' };
  }
  const combinedCopy = `${caption} ${transcript}`.trim();
  if (combinedCopy) {
    for (const spamRe of MEME_SPAM_CAPTION_PATTERNS) {
      if (spamRe.test(combinedCopy)) {
        return { allowed: false, reason: 'meme_prank_repost_spam', category: 'meme_spam' };
      }
    }
    const strippedCopy = stripNonCopyArtifacts(combinedCopy);
    if (
      strippedCopy.length < 110 &&
      SHORT_CAPTION_MEME_KEYWORD_PATTERN.test(strippedCopy) &&
      !CULINARY_ROAST_SAFE_PATTERN.test(strippedCopy)
    ) {
      return { allowed: false, reason: 'meme_prank_repost_spam', category: 'meme_spam' };
    }
  }

  // D5. Empty / Hashtag-Only Caption Substance Gate (VideoRadar feeds unless visual-only B-roll filter is active)
  if (opts?.requireNarrativeSubstance && !opts?.allowVisualOnly) {
    const narrativeCopy = stripNonCopyArtifacts(`${caption} ${transcript}`);
    const narrativeWords = narrativeCopy.match(/[a-zA-Z0-9\p{L}]{2,}/gu) || [];
    if (narrativeCopy.length < 8 || narrativeWords.length < 2) {
      return { allowed: false, reason: 'empty_no_substance', category: 'meme_spam' };
    }
  }

  return { allowed: true };
}
