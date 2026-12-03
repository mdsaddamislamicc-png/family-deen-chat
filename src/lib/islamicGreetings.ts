import { IslamicGreetingCard } from '../components/IslamicGreetingCard';

export type IslamicGreetingCardId =
  | 'assalamualaikum'
  | 'jumma_mubarak'
  | 'eid_mubarak'
  | 'mashaallah'
  | 'jazakallah_khair'
  | 'warm_family_smile';

export interface IslamicGreetingCardDef {
  id: IslamicGreetingCardId;
  title: string;
  arabicLine: string;
  subtitle: string;
  footerText: string;
  gradientClass: string;
  motif:
    | 'crescent_lantern'
    | 'dome_minaret'
    | 'eid_moon'
    | 'star_bloom'
    | 'dua_hands'
    | 'family_warmth';
}

export const ISLAMIC_GREETING_CARDS: readonly IslamicGreetingCardDef[] = [
  {
    id: 'assalamualaikum',
    title: 'Assalamualaikum',
    arabicLine: 'السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ',
    subtitle: 'Peace, mercy & blessings of Allah be upon you and our family.',
    footerText: 'Warm Family Salam · Zero Storage Card',
    gradientClass: 'from-[#081E15] via-[#0E3626] to-[#14532D]',
    motif: 'crescent_lantern',
  },
  {
    id: 'jumma_mubarak',
    title: 'Jumma Mubarak',
    arabicLine: 'جُمُعَةٌ مُبَارَكَةٌ',
    subtitle: 'May this blessed Friday bring light, forgiveness & barakah.',
    footerText: 'Blessed Friday Dua · Remember in Prayers',
    gradientClass: 'from-[#07211A] via-[#0F4232] to-[#166534]',
    motif: 'dome_minaret',
  },
  {
    id: 'eid_mubarak',
    title: 'Eid Mubarak',
    arabicLine: 'تَقَبَّلَ اللَّهُ مِنَّا وَمِنْكُمْ',
    subtitle: 'Wishing our entire family joy, gratitude & endless barakah.',
    footerText: 'Eid Celebration · Family Love',
    gradientClass: 'from-[#091F18] via-[#12412E] to-[#1D5B3A]',
    motif: 'eid_moon',
  },
  {
    id: 'mashaallah',
    title: 'MashaAllah',
    arabicLine: 'مَا شَاءَ اللَّهُ لَا قُوَّةَ إِلَّا بِاللَّهِ',
    subtitle: 'Allah has willed it — so proud and grateful for this blessing!',
    footerText: 'Alhamdulillah · Protected by Dua',
    gradientClass: 'from-[#082218] via-[#114430] to-[#15803D]',
    motif: 'star_bloom',
  },
  {
    id: 'jazakallah_khair',
    title: 'JazakAllah Khair',
    arabicLine: 'جَزَاكَ اللَّهُ خَيْرًا',
    subtitle: 'May Allah reward you abundantly with goodness in both worlds.',
    footerText: 'Heartfelt Family Gratitude',
    gradientClass: 'from-[#081E15] via-[#0F392A] to-[#0E5A47]',
    motif: 'dua_hands',
  },
  {
    id: 'warm_family_smile',
    title: 'Warm Family Smile',
    arabicLine: 'تَبَسُّمُكَ فِي وَجْهِ أَخِيكَ صَدَقَةٌ',
    subtitle: 'Thinking of you with love — your smile is charity (Sunnah).',
    footerText: 'Sunnah Kindness · Saddam Family',
    gradientClass: 'from-[#0A251B] via-[#134632] to-[#166534]',
    motif: 'family_warmth',
  },
] as const;

const CARD_BY_ID = new Map<string, IslamicGreetingCardDef>(
  ISLAMIC_GREETING_CARDS.map((card) => [card.id, card])
);

const ISLAMIC_CARD_MARKER_REGEX =
  /^\[ISLAMIC_CARD:([a-z0-9_]+)\](?:\r?\n+([\s\S]*))?$/i;

export function getIslamicGreetingCardById(
  id: string | null | undefined
): IslamicGreetingCardDef | null {
  if (!id || typeof id !== 'string') return null;
  return CARD_BY_ID.get(id.trim().toLowerCase()) || null;
}

export function buildIslamicCardMarker(id: IslamicGreetingCardId): string {
  return `[ISLAMIC_CARD:${id}]`;
}

export interface ParsedIslamicCardMarker {
  isCard: boolean;
  card: IslamicGreetingCardDef | null;
  caption: string;
}

export function parseIslamicCardMarker(body: string): ParsedIslamicCardMarker {
  if (!body || typeof body !== 'string') {
    return { isCard: false, card: null, caption: body || '' };
  }
  const trimmed = body.trim();
  const match = ISLAMIC_CARD_MARKER_REGEX.exec(trimmed);
  if (!match) {
    return { isCard: false, card: null, caption: body };
  }

  const card = getIslamicGreetingCardById(match[1]);
  if (!card) {
    return { isCard: false, card: null, caption: body };
  }

  return {
    isCard: true,
    card,
    caption: (match[2] || '').trim(),
  };
}

export { IslamicGreetingCard };
