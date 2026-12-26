import type { CardColor, CardDefId, SealKind, ShadowKind } from '../engine/types';

export const CARD_TEXT: Record<CardDefId, string> = {
  'trace-1': '+1 أثر أمام لاعب آخر.',
  'trace-3': '+3 آثار (+4 على خليفة).',
  'trace-7': '+7 آثار، الزائد لا يُرحّل.',
  'salt-load-10': '+10 آثار، تكشف ظلاً واحداً.',
  'salt-pile-15': '+15 أثراً، تكشف ظلاً واحداً.',
  wind: 'تمحو كل آثار لاعب (عدا ونيس).',
  nap: 'يتخطّى الهدف دوره القادم.',
  fire: 'تحرق كل أوراق يد لاعب.',
  swap: 'تنقل يد لاعب إلى لاعب آخر.',
  saddlebag: 'بدّل الشخصية أو خذ اليد أو ديناراً.',
  untie: 'أزل أو انقل ورقة زرقاء.',
  'dinar-card': 'تمنح لاعباً دينار ملح واحداً.',
  'oasis-breath': 'تعيد بشرياً خارجاً (+ 7 دنانير).',
  rope: 'حبلان يربطان لاعبين مختلفين.',
  tongue: 'يُمنع اللاعب من الكلام لدورة.',
  shackle: 'يعطّل قدرة الشخصية ويسمح بمحو ونيس.',
  'last-moment': 'اعكس آثارك على صاحب آخر أثر.',
  'guard-hand': 'ألغِ ورقة أثناء مهلة الرد (عدا السوداء).',
  mirror: 'اكشف ظلاً لمن يحمل 8 أوراق فأكثر.',
  night: 'تبدأ ليلة السراب وتُخلط الكومة بعدها.',
  qibli: 'يُكشف ظل وينتقل ظل يساراً لحظياً.',
};

export const COLOR_LABELS: Record<CardColor, string> = {
  red: 'أثر',
  green: 'أمر',
  blue: 'قيد دائم',
  yellow: 'لحظية',
  black: 'حدث',
};

export const SHADOW_IMAGES: Record<ShadowKind, string> = {
  human: '/images/shadows/shadow-human.jpg',
  mirage: '/images/shadows/shadow-mirage.jpg',
  guide: '/images/shadows/shadow-guide.jpg',
  tracker: '/images/shadows/shadow-tracker.jpg',
};

export const SHADOW_LABELS: Record<ShadowKind, string> = {
  human: 'مسافر',
  mirage: 'سراب',
  guide: 'الدليل',
  tracker: 'قصّاص الأثر',
};

export const SEAL_IMAGES: Record<SealKind, string> = {
  ash: '/images/seals/seal-ash.jpg',
  mask: '/images/seals/seal-mask.jpg',
  eye: '/images/seals/seal-eye.jpg',
  hand: '/images/seals/seal-hand.jpg',
};

export const SEAL_LABELS: Record<SealKind, string> = {
  ash: 'ختم الرماد',
  mask: 'ختم القناع',
  eye: 'ختم العين',
  hand: 'ختم اليد',
};

export const BACK_IMAGES = {
  deck: '/images/backs/back-deck.jpg',
  shadow: '/images/backs/back-shadow.jpg',
  character: '/images/backs/back-character.jpg',
} as const;

export const ICON_IMAGES = {
  dinar: '/images/icons/dinar.jpg',
  bone: '/images/icons/bone.jpg',
  shield: '/images/icons/shield.jpg',
  lantern: '/images/icons/lantern.jpg',
} as const;

export const BG_IMAGES = {
  day: '/images/backgrounds/bg-camp-day.jpg',
  night: '/images/backgrounds/bg-camp-night.jpg',
  oasis: '/images/backgrounds/bg-oasis.jpg',
} as const;
