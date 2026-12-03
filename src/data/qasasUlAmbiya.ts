import { QASAS_STORIES_PART_1 } from './qasasUlAmbiyaPart1';
import { QASAS_STORIES_PART_2 } from './qasasUlAmbiyaPart2';

export interface ProphetStory {
  id: string;
  order: number;
  prophetName: string;
  arabicTitle: string;
  eraTag: string;
  quranRef: string;
  readTimeMin: number;
  titleHi: string;
  titleHinglish: string;
  paragraphsHi: string[];
  paragraphsHinglish: string[];
  sabaqHi: string;
  sabaqHinglish: string;
  keywords: string[];
}

export function estimateStoryReadMinutes(
  story: Pick<ProphetStory, 'paragraphsHinglish' | 'sabaqHinglish'>
): number {
  const combined = [...story.paragraphsHinglish, story.sabaqHinglish].join(' ');
  const wordCount = combined
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  // Reflective elder-friendly reading & 1x TTS narration pace (~100 words/min)
  return Math.max(8, Math.min(18, Math.round(wordCount / 100)));
}

const RAW_STORIES: ProphetStory[] = [
  ...QASAS_STORIES_PART_1,
  ...QASAS_STORIES_PART_2,
];

export const QASAS_UL_AMBIYA_STORIES: ProphetStory[] = RAW_STORIES.map(
  (story) => ({
    ...story,
    readTimeMin: estimateStoryReadMinutes(story),
  })
);
