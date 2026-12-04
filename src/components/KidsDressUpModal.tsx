import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  Eraser,
  Flower2,
  Hand,
  Paintbrush,
  RotateCcw,
  Shirt,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';

interface KidsDressUpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type CharacterKind = 'gudiya' | 'gudda';
type StudioMode = 'dressup' | 'mehndi';
type WardrobeTab = 'tops' | 'bottoms' | 'headwear' | 'grooming' | 'toys';

type PatternId =
  | 'plain'
  | 'stripes'
  | 'star'
  | 'dots'
  | 'floral'
  | 'checkered'
  | 'heart'
  | 'crescent';

type TopShapeId =
  | 'tshirt'
  | 'frock'
  | 'apron'
  | 'shirt'
  | 'kurta'
  | 'hoodie'
  | 'jacket'
  | 'waistcoat'
  | 'sweater'
  | 'uniform'
  | 'jersey';

type BottomShapeId =
  | 'pants'
  | 'jeans'
  | 'pyjama'
  | 'long_skirt'
  | 'pleated_skirt'
  | 'shorts'
  | 'salwar'
  | 'dungaree';

type HeadwearShapeId =
  | 'round_glasses'
  | 'star_glasses'
  | 'heart_glasses'
  | 'aviator_glasses'
  | 'cateye_glasses'
  | 'square_glasses'
  | 'crown'
  | 'tiara'
  | 'cap'
  | 'beanie'
  | 'hairbow'
  | 'butterfly_clips';

type GroomingShapeId =
  | 'comb'
  | 'mirror'
  | 'hairbrush'
  | 'toothbrush'
  | 'bubble_wand'
  | 'attar'
  | 'lotion'
  | 'towel'
  | 'bandage'
  | 'hairband';

type ToyShapeId =
  | 'pen'
  | 'book'
  | 'rose'
  | 'sunflower'
  | 'bouquet'
  | 'balloon'
  | 'heart_balloon'
  | 'teddy'
  | 'bunny'
  | 'kitten'
  | 'bird'
  | 'butterfly'
  | 'football'
  | 'cricket_bat'
  | 'toy_car'
  | 'toy_train'
  | 'airplane'
  | 'rocket'
  | 'umbrella'
  | 'ice_cream'
  | 'cupcake'
  | 'tea_cup'
  | 'juice_box'
  | 'apple'
  | 'mango'
  | 'school_bag'
  | 'camera'
  | 'pinwheel'
  | 'lantern'
  | 'star_wand'
  | 'gift_box'
  | 'trophy';

type MehndiTool = 'brush' | 'mandala' | 'paisley' | 'crescent' | 'bindu';
type MehndiZoomTarget = 'both' | 'left' | 'right';
type DropTargetZone = 'character' | 'head' | 'hands';

interface ColorSwatch {
  id: string;
  label: string;
  hex: string;
  dark: string;
  accent: string;
  swatchCss?: string;
}

interface CatalogItem {
  key: string;
  category: WardrobeTab;
  shape: string;
  pattern: PatternId;
  label: string;
}

interface EquippedOutfitPiece {
  shape: string;
  pattern: PatternId;
  colorId: string;
}

interface PlacedPropItem {
  key: string;
  category: 'headwear' | 'grooming' | 'toys';
  shape: string;
  pattern: PatternId;
  label: string;
  colorId: string;
  x: number;
  y: number;
}

interface Point2D {
  x: number;
  y: number;
}

interface MehndiStrokeAction {
  type: 'stroke';
  points: Point2D[];
  color: string;
  width: number;
}

interface MehndiStampAction {
  type: 'stamp';
  stamp: Exclude<MehndiTool, 'brush'>;
  x: number;
  y: number;
  color: string;
  scale: number;
}

type MehndiAction = MehndiStrokeAction | MehndiStampAction;

interface TrayDragState {
  item: CatalogItem;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  pointerId: number;
  isDragging: boolean;
  overTarget: DropTargetZone | null;
}

const SVG_WIDTH = 360;
const SVG_HEIGHT = 480;
const CANVAS_SCALE = 3;

const UNIVERSAL_COLORS: ColorSwatch[] = [
  { id: 'white', label: 'White', hex: '#FFFFFF', dark: '#94A3B8', accent: '#E2E8F0' },
  { id: 'cream', label: 'Cream', hex: '#FFF8E7', dark: '#C8B488', accent: '#FDE68A' },
  { id: 'ivory', label: 'Ivory', hex: '#F5F0E1', dark: '#B4A789', accent: '#E7DEC8' },
  { id: 'lemon', label: 'Lemon Yellow', hex: '#FEF08A', dark: '#CA8A04', accent: '#FFFFFF' },
  { id: 'sunflower', label: 'Sunflower', hex: '#FACC15', dark: '#A16207', accent: '#FEF9C3' },
  { id: 'peach', label: 'Peach', hex: '#FDBA74', dark: '#C2410C', accent: '#FFF7ED' },
  { id: 'apricot', label: 'Apricot', hex: '#FB923C', dark: '#9A3412', accent: '#FFEDD5' },
  { id: 'orange', label: 'Vibrant Orange', hex: '#F97316', dark: '#9A3412', accent: '#FEF3C7' },
  { id: 'tangerine', label: 'Tangerine', hex: '#EA580C', dark: '#7C2D12', accent: '#FDE68A' },
  { id: 'coral', label: 'Coral', hex: '#FB7185', dark: '#BE123C', accent: '#FFE4E6' },
  { id: 'crimson', label: 'Crimson Red', hex: '#DC2626', dark: '#7F1D1D', accent: '#FEE2E2' },
  { id: 'rose', label: 'Rose', hex: '#F43F5E', dark: '#9F1239', accent: '#FFE4E6' },
  { id: 'hot_pink', label: 'Hot Pink', hex: '#EC4899', dark: '#9D174D', accent: '#FCE7F3' },
  { id: 'baby_pink', label: 'Baby Pink', hex: '#F9A8D4', dark: '#BE185D', accent: '#FFF1F2' },
  { id: 'magenta', label: 'Magenta', hex: '#D946EF', dark: '#86198F', accent: '#FAE8FF' },
  { id: 'lavender', label: 'Lavender', hex: '#C4B5FD', dark: '#6D28D9', accent: '#F5F3FF' },
  { id: 'lilac', label: 'Lilac', hex: '#A78BFA', dark: '#5B21B6', accent: '#EDE9FE' },
  { id: 'violet', label: 'Violet', hex: '#8B5CF6', dark: '#4C1D95', accent: '#DDD6FE' },
  { id: 'royal_purple', label: 'Royal Purple', hex: '#7C3AED', dark: '#3B0764', accent: '#FDE68A' },
  { id: 'indigo', label: 'Indigo', hex: '#4F46E5', dark: '#312E81', accent: '#E0E7FF' },
  { id: 'navy', label: 'Navy Blue', hex: '#1E3A8A', dark: '#0F172A', accent: '#DBEAFE' },
  { id: 'cobalt', label: 'Cobalt', hex: '#2563EB', dark: '#1E40AF', accent: '#EFF6FF' },
  { id: 'sky_blue', label: 'Sky Blue', hex: '#38BDF8', dark: '#0369A1', accent: '#E0F2FE' },
  { id: 'cyan', label: 'Cyan', hex: '#06B6D4', dark: '#0E7490', accent: '#CFFAFE' },
  { id: 'turquoise', label: 'Turquoise', hex: '#2DD4BF', dark: '#0F766E', accent: '#CCFBF1' },
  { id: 'teal', label: 'Teal', hex: '#14B8A6', dark: '#115E59', accent: '#F0FDFA' },
  { id: 'mint', label: 'Mint Green', hex: '#6EE7B7', dark: '#047857', accent: '#ECFDF5' },
  { id: 'emerald', label: 'Emerald', hex: '#16A34A', dark: '#14532D', accent: '#DCFCE7' },
  { id: 'forest', label: 'Forest Green', hex: '#15803D', dark: '#052E16', accent: '#FDE68A' },
  { id: 'lime', label: 'Lime', hex: '#84CC16', dark: '#3F6212', accent: '#ECFCCB' },
  { id: 'olive', label: 'Olive', hex: '#65A30D', dark: '#365314', accent: '#FEF9C3' },
  { id: 'sand', label: 'Sand', hex: '#E7D3B0', dark: '#927447', accent: '#FFFBEB' },
  { id: 'camel', label: 'Camel', hex: '#D9A05B', dark: '#854D0E', accent: '#FEF3C7' },
  { id: 'chocolate', label: 'Chocolate Brown', hex: '#78350F', dark: '#451A03', accent: '#FDE68A' },
  { id: 'silver', label: 'Silver Grey', hex: '#CBD5E1', dark: '#475569', accent: '#F8FAFC' },
  { id: 'charcoal', label: 'Charcoal', hex: '#475569', dark: '#1E293B', accent: '#E2E8F0' },
  { id: 'black', label: 'Jet Black', hex: '#1E293B', dark: '#090D16', accent: '#FDE68A' },
  { id: 'gold', label: 'Gold', hex: '#F59E0B', dark: '#92400E', accent: '#FEF3C7' },
  { id: 'rose_gold', label: 'Rose Gold', hex: '#E09F87', dark: '#9D5038', accent: '#FFF1F2' },
  {
    id: 'rainbow',
    label: 'Rainbow Gradient',
    hex: 'rainbow',
    dark: '#4C1D95',
    accent: '#FFFFFF',
    swatchCss:
      'linear-gradient(135deg, #F43F5E 0%, #F59E0B 28%, #10B981 55%, #3B82F6 80%, #8B5CF6 100%)',
  },
];

const PATTERN_META: Record<PatternId, { tag: string }> = {
  plain: { tag: '' },
  stripes: { tag: 'Striped' },
  star: { tag: 'Star' },
  dots: { tag: 'Dots' },
  floral: { tag: 'Floral' },
  checkered: { tag: 'Checks' },
  heart: { tag: 'Heart' },
  crescent: { tag: 'Moon' },
};

const ALL_PATTERNS: PatternId[] = [
  'plain',
  'stripes',
  'star',
  'dots',
  'floral',
  'checkered',
  'heart',
  'crescent',
];

const BOTTOM_PATTERNS: PatternId[] = [
  'plain',
  'stripes',
  'dots',
  'floral',
  'checkered',
  'star',
  'heart',
];

const HEADWEAR_PATTERNS: PatternId[] = [
  'plain',
  'star',
  'dots',
  'stripes',
  'floral',
  'heart',
];

const GROOMING_PATTERNS: PatternId[] = ['plain', 'dots', 'star', 'heart'];
const TOY_PATTERNS: PatternId[] = ['plain', 'stripes', 'star'];

const TOP_BASE_SHAPES: Array<{ shape: TopShapeId; label: string }> = [
  { shape: 'tshirt', label: 'T-Shirt' },
  { shape: 'frock', label: 'Frock' },
  { shape: 'apron', label: 'Apron' },
  { shape: 'shirt', label: 'Shirt' },
  { shape: 'kurta', label: 'Kurta' },
  { shape: 'hoodie', label: 'Hoodie' },
  { shape: 'jacket', label: 'Jacket' },
  { shape: 'waistcoat', label: 'Waistcoat' },
  { shape: 'sweater', label: 'Sweater' },
  { shape: 'uniform', label: 'Uniform' },
  { shape: 'jersey', label: 'Jersey' },
];

const BOTTOM_BASE_SHAPES: Array<{ shape: BottomShapeId; label: string }> = [
  { shape: 'pants', label: 'Pants' },
  { shape: 'jeans', label: 'Jeans' },
  { shape: 'pyjama', label: 'Pyjama' },
  { shape: 'long_skirt', label: 'Long Skirt' },
  { shape: 'pleated_skirt', label: 'Pleat Skirt' },
  { shape: 'shorts', label: 'Shorts' },
  { shape: 'salwar', label: 'Salwar' },
  { shape: 'dungaree', label: 'Dungaree' },
];

const HEADWEAR_BASE_SHAPES: Array<{ shape: HeadwearShapeId; label: string }> = [
  { shape: 'round_glasses', label: 'Round Shades' },
  { shape: 'star_glasses', label: 'Star Shades' },
  { shape: 'heart_glasses', label: 'Heart Shades' },
  { shape: 'aviator_glasses', label: 'Aviator' },
  { shape: 'cateye_glasses', label: 'Cat-Eye' },
  { shape: 'square_glasses', label: 'Square' },
  { shape: 'crown', label: 'Royal Taj' },
  { shape: 'tiara', label: 'Flower Tiara' },
  { shape: 'cap', label: 'Cap' },
  { shape: 'beanie', label: 'Beanie' },
  { shape: 'hairbow', label: 'Hair Bow' },
  { shape: 'butterfly_clips', label: 'Titli Clips' },
];

const GROOMING_BASE_SHAPES: Array<{ shape: GroomingShapeId; label: string }> = [
  { shape: 'comb', label: 'Kanghi' },
  { shape: 'mirror', label: 'Mirror' },
  { shape: 'hairbrush', label: 'Hair Brush' },
  { shape: 'toothbrush', label: 'Toothbrush' },
  { shape: 'bubble_wand', label: 'Bubbles' },
  { shape: 'attar', label: 'Attar' },
  { shape: 'lotion', label: 'Lotion' },
  { shape: 'towel', label: 'Towel' },
  { shape: 'bandage', label: 'Bandage' },
  { shape: 'hairband', label: 'Hairband' },
];

const TOY_BASE_SHAPES: Array<{ shape: ToyShapeId; label: string }> = [
  { shape: 'pen', label: 'Kalam' },
  { shape: 'book', label: 'Book' },
  { shape: 'rose', label: 'Rose' },
  { shape: 'sunflower', label: 'Sunflower' },
  { shape: 'bouquet', label: 'Bouquet' },
  { shape: 'balloon', label: 'Balloon' },
  { shape: 'heart_balloon', label: 'Heart Balloon' },
  { shape: 'teddy', label: 'Teddy Bear' },
  { shape: 'bunny', label: 'Bunny' },
  { shape: 'kitten', label: 'Kitten' },
  { shape: 'bird', label: 'Little Bird' },
  { shape: 'butterfly', label: 'Titli' },
  { shape: 'football', label: 'Football' },
  { shape: 'cricket_bat', label: 'Cricket Bat' },
  { shape: 'toy_car', label: 'Toy Car' },
  { shape: 'toy_train', label: 'Toy Train' },
  { shape: 'airplane', label: 'Airplane' },
  { shape: 'rocket', label: 'Rocket' },
  { shape: 'umbrella', label: 'Chhata' },
  { shape: 'ice_cream', label: 'Ice Cream' },
  { shape: 'cupcake', label: 'Cupcake' },
  { shape: 'tea_cup', label: 'Tea Cup' },
  { shape: 'juice_box', label: 'Juice Box' },
  { shape: 'apple', label: 'Apple' },
  { shape: 'mango', label: 'Mango' },
  { shape: 'school_bag', label: 'School Bag' },
  { shape: 'camera', label: 'Camera' },
  { shape: 'pinwheel', label: 'Charkhi' },
  { shape: 'lantern', label: 'Fanoos' },
  { shape: 'star_wand', label: 'Star Wand' },
  { shape: 'gift_box', label: 'Gift Box' },
  { shape: 'trophy', label: 'Trophy' },
];

function buildCatalog<T extends string>(
  category: WardrobeTab,
  shapes: Array<{ shape: T; label: string }>,
  patterns: PatternId[]
): CatalogItem[] {
  const items: CatalogItem[] = [];
  for (const s of shapes) {
    for (const p of patterns) {
      const tag = PATTERN_META[p].tag;
      items.push({
        key: `${category}:${s.shape}:${p}`,
        category,
        shape: s.shape,
        pattern: p,
        label: tag ? `${tag} ${s.label}` : s.label,
      });
    }
  }
  return items;
}

const TOP_CATALOG = buildCatalog('tops', TOP_BASE_SHAPES, ALL_PATTERNS); // 88 items
const BOTTOM_CATALOG = buildCatalog('bottoms', BOTTOM_BASE_SHAPES, BOTTOM_PATTERNS); // 56 items
const HEADWEAR_CATALOG = buildCatalog('headwear', HEADWEAR_BASE_SHAPES, HEADWEAR_PATTERNS); // 72 items
const GROOMING_CATALOG = buildCatalog('grooming', GROOMING_BASE_SHAPES, GROOMING_PATTERNS); // 40 items
const TOY_CATALOG = buildCatalog('toys', TOY_BASE_SHAPES, TOY_PATTERNS); // 96 items

const CATALOG_BY_TAB: Record<WardrobeTab, CatalogItem[]> = {
  tops: TOP_CATALOG,
  bottoms: BOTTOM_CATALOG,
  headwear: HEADWEAR_CATALOG,
  grooming: GROOMING_CATALOG,
  toys: TOY_CATALOG,
};

const MEHNDI_COLORS: Array<{ id: string; label: string; hex: string }> = [
  { id: 'classic', label: 'Classic Henna', hex: '#6B2410' },
  { id: 'deep', label: 'Deep Maroon', hex: '#4A1508' },
  { id: 'terracotta', label: 'Warm Mehndi', hex: '#8C3216' },
];

const MEHNDI_BRUSH_SIZES: Array<{ id: string; label: string; size: number }> = [
  { id: 'fine', label: 'Fine', size: 2.2 },
  { id: 'medium', label: 'Medium', size: 3.8 },
  { id: 'dot', label: 'Thick', size: 6.2 },
];

const MEHNDI_STAMP_OPTIONS: Array<{ id: MehndiTool; label: string }> = [
  { id: 'brush', label: 'Brush' },
  { id: 'mandala', label: 'Flower' },
  { id: 'paisley', label: 'Paisley' },
  { id: 'crescent', label: 'Crescent' },
  { id: 'bindu', label: 'Bindu Dots' },
];

const PENTATONIC_NOTES = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99];

function getSwatch(colorId: string): ColorSwatch {
  return (
    UNIVERSAL_COLORS.find((c) => c.id === colorId) || UNIVERSAL_COLORS[12]
  );
}

function getFillValue(colorId: string, gradScope: 'stage' | 'thumb' | 'ghost'): string {
  const sw = getSwatch(colorId);
  if (sw.id === 'rainbow') {
    return `url(#rainbowGrad_${gradScope})`;
  }
  return sw.hex;
}

function getSmartAnchor(
  category: 'headwear' | 'grooming' | 'toys',
  shape: string
): Point2D {
  if (category === 'headwear') {
    if (
      shape === 'round_glasses' ||
      shape === 'star_glasses' ||
      shape === 'heart_glasses' ||
      shape === 'aviator_glasses' ||
      shape === 'cateye_glasses' ||
      shape === 'square_glasses'
    ) {
      return { x: 180, y: 103 };
    }
    if (shape === 'crown' || shape === 'tiara' || shape === 'cap' || shape === 'beanie') {
      return { x: 180, y: 54 };
    }
    if (shape === 'hairbow') return { x: 144, y: 66 };
    return { x: 218, y: 68 };
  }

  if (category === 'grooming') {
    if (shape === 'hairband') return { x: 180, y: 62 };
    if (shape === 'mirror' || shape === 'lotion' || shape === 'towel') {
      return { x: 72, y: 274 };
    }
    return { x: 290, y: 272 };
  }

  // Toys
  if (shape === 'balloon' || shape === 'heart_balloon') return { x: 64, y: 184 };
  if (shape === 'butterfly' || shape === 'bird') return { x: 248, y: 126 };
  if (shape === 'umbrella') return { x: 288, y: 224 };
  if (shape === 'school_bag') return { x: 180, y: 228 };
  if (
    shape === 'teddy' ||
    shape === 'bunny' ||
    shape === 'kitten' ||
    shape === 'book' ||
    shape === 'football' ||
    shape === 'toy_car' ||
    shape === 'toy_train'
  ) {
    return { x: 72, y: 276 };
  }
  return { x: 290, y: 272 };
}

function applyHandsAndForearmsClip(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(126, 200);
  ctx.lineTo(54, 238);
  ctx.quadraticCurveTo(22, 268, 30, 314);
  ctx.quadraticCurveTo(44, 344, 92, 336);
  ctx.quadraticCurveTo(122, 316, 138, 250);
  ctx.closePath();

  ctx.moveTo(234, 200);
  ctx.lineTo(306, 238);
  ctx.quadraticCurveTo(338, 268, 330, 314);
  ctx.quadraticCurveTo(316, 344, 268, 336);
  ctx.quadraticCurveTo(238, 316, 222, 250);
  ctx.closePath();

  ctx.clip();
}

function drawHennaStampOnCanvas(
  ctx: CanvasRenderingContext2D,
  stamp: Exclude<MehndiTool, 'brush'>,
  x: number,
  y: number,
  color: string,
  scale = 1
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stamp === 'mandala') {
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      ctx.save();
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, -5.2);
      ctx.quadraticCurveTo(4.2, -11, 0, -14.5);
      ctx.quadraticCurveTo(-4.2, -11, 0, -5.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -17.2, 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (stamp === 'paisley') {
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.bezierCurveTo(11, -13, 13, 4, 2, 13);
    ctx.bezierCurveTo(-9, 17, -14, 4, -7, -6);
    ctx.bezierCurveTo(-3, -11, -2, -14, 0, -15);
    ctx.stroke();
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(-1, 2, 4.5, 0, Math.PI * 1.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-1, 2, 1.7, 0, Math.PI * 2);
    ctx.fill();
    for (const pt of [
      { x: 7, y: -12 },
      { x: 11, y: -6 },
      { x: 12, y: 1 },
      { x: 9, y: 8 },
    ]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.25, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (stamp === 'crescent') {
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0.35 * Math.PI, 1.65 * Math.PI, false);
    ctx.arc(3.5, 0, 7.6, 1.55 * Math.PI, 0.45 * Math.PI, true);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(7.5, -5.5);
    ctx.lineTo(8.8, -2);
    ctx.lineTo(12.2, -0.7);
    ctx.lineTo(8.8, 0.6);
    ctx.lineTo(7.5, 4);
    ctx.lineTo(6.2, 0.6);
    ctx.lineTo(2.8, -0.7);
    ctx.lineTo(6.2, -2);
    ctx.closePath();
    ctx.fill();
  } else if (stamp === 'bindu') {
    ctx.beginPath();
    ctx.arc(0, 0, 3.1, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * 7.8, Math.sin(angle) * 7.8, 1.85, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawStrokeOnCanvas(
  ctx: CanvasRenderingContext2D,
  stroke: MehndiStrokeAction
): void {
  if (stroke.points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineWidth = stroke.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.points.length === 1) {
    const p = stroke.points[0];
    ctx.beginPath();
    ctx.arc(p.x, p.y, stroke.width / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
  for (let i = 1; i < stroke.points.length - 1; i++) {
    const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
    const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
    ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, midX, midY);
  }
  const last = stroke.points[stroke.points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

/* Lightweight Pattern Accent Renderer (works at any center/size without pattern-ID bloat) */
const PatternOverlay: React.FC<{
  pattern: PatternId;
  cx: number;
  cy: number;
  spreadX: number;
  spreadY: number;
  accent: string;
}> = ({ pattern, cx, cy, spreadX, spreadY, accent }) => {
  if (pattern === 'plain') return null;

  if (pattern === 'stripes') {
    return (
      <g opacity="0.6" stroke={accent} strokeWidth="2.2" strokeLinecap="round">
        <line x1={cx - spreadX} y1={cy - spreadY * 0.5} x2={cx + spreadX} y2={cy - spreadY * 0.5} />
        <line x1={cx - spreadX} y1={cy} x2={cx + spreadX} y2={cy} />
        <line x1={cx - spreadX} y1={cy + spreadY * 0.5} x2={cx + spreadX} y2={cy + spreadY * 0.5} />
      </g>
    );
  }

  if (pattern === 'checkered') {
    return (
      <g opacity="0.45" stroke={accent} strokeWidth="1.6">
        <line x1={cx - spreadX * 0.5} y1={cy - spreadY} x2={cx - spreadX * 0.5} y2={cy + spreadY} />
        <line x1={cx + spreadX * 0.5} y1={cy - spreadY} x2={cx + spreadX * 0.5} y2={cy + spreadY} />
        <line x1={cx - spreadX} y1={cy - spreadY * 0.35} x2={cx + spreadX} y2={cy - spreadY * 0.35} />
        <line x1={cx - spreadX} y1={cy + spreadY * 0.35} x2={cx + spreadX} y2={cy + spreadY * 0.35} />
      </g>
    );
  }

  if (pattern === 'dots') {
    return (
      <g opacity="0.75" fill={accent}>
        <circle cx={cx - spreadX * 0.55} cy={cy - spreadY * 0.4} r="3" />
        <circle cx={cx + spreadX * 0.55} cy={cy - spreadY * 0.4} r="3" />
        <circle cx={cx} cy={cy} r="3.4" />
        <circle cx={cx - spreadX * 0.55} cy={cy + spreadY * 0.45} r="3" />
        <circle cx={cx + spreadX * 0.55} cy={cy + spreadY * 0.45} r="3" />
      </g>
    );
  }

  if (pattern === 'star') {
    const rOuter = Math.min(spreadX, spreadY) * 0.52;
    const rInner = rOuter * 0.44;
    const pts = Array.from({ length: 10 }, (_, i) => {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? rOuter : rInner;
      return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
    }).join(' ');
    return <polygon points={pts} fill={accent} opacity="0.9" />;
  }

  if (pattern === 'heart') {
    const s = Math.min(spreadX, spreadY) * 0.42;
    return (
      <path
        d={`M ${cx} ${cy + s} C ${cx - s * 1.5} ${cy - s * 0.1}, ${cx - s * 0.8} ${cy - s * 1.3}, ${cx} ${cy - s * 0.45} C ${cx + s * 0.8} ${cy - s * 1.3}, ${cx + s * 1.5} ${cy - s * 0.1}, ${cx} ${cy + s} Z`}
        fill={accent}
        opacity="0.9"
      />
    );
  }

  if (pattern === 'floral') {
    const pr = Math.min(spreadX, spreadY) * 0.25;
    const dist = pr * 1.55;
    return (
      <g opacity="0.9">
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <circle
            key={deg}
            cx={cx + Math.cos((deg * Math.PI) / 180) * dist}
            cy={cy + Math.sin((deg * Math.PI) / 180) * dist}
            r={pr}
            fill={accent}
          />
        ))}
        <circle cx={cx} cy={cy} r={pr * 0.9} fill="#FBBF24" />
      </g>
    );
  }

  // crescent
  const r = Math.min(spreadX, spreadY) * 0.46;
  return (
    <g opacity="0.9" fill={accent}>
      <circle cx={cx} cy={cy} r={r} />
      <circle cx={cx + r * 0.42} cy={cy - r * 0.12} r={r * 0.8} fill="#000000" fillOpacity="0.16" />
      <circle cx={cx + r * 0.9} cy={cy - r * 0.4} r={r * 0.22} />
    </g>
  );
};

/* Renders ANY Headwear, Grooming, or Toy Prop centered around (0, 0) */
const PropVectorArtwork: React.FC<{
  category: 'headwear' | 'grooming' | 'toys';
  shape: string;
  pattern: PatternId;
  fill: string;
  dark: string;
  accent: string;
}> = ({ category, shape, pattern, fill, dark, accent }) => {
  // HEADWEAR & CHASHMA
  if (category === 'headwear') {
    if (shape === 'round_glasses') {
      return (
        <g>
          <circle cx="-14" cy="0" r="10.5" fill="#E0F2FE" fillOpacity="0.48" stroke={fill} strokeWidth="3.2" />
          <circle cx="14" cy="0" r="10.5" fill="#E0F2FE" fillOpacity="0.48" stroke={fill} strokeWidth="3.2" />
          <path d="M-3.5 0 Q0 -4 3.5 0" fill="none" stroke={dark} strokeWidth="2.5" />
          <PatternOverlay pattern={pattern} cx={-14} cy={-8} spreadX={4} spreadY={4} accent={accent} />
        </g>
      );
    }
    if (shape === 'star_glasses') {
      return (
        <g>
          <polygon
            points="-15,-12 -11,-4 -3,-4 -9,2 -7,10 -15,5 -23,10 -21,2 -27,-4 -19,-4"
            fill={fill}
            fillOpacity="0.82"
            stroke={dark}
            strokeWidth="1.6"
          />
          <polygon
            points="15,-12 19,-4 27,-4 21,2 23,10 15,5 7,10 9,2 3,-4 11,-4"
            fill={fill}
            fillOpacity="0.82"
            stroke={dark}
            strokeWidth="1.6"
          />
          <line x1="-4" y1="-2" x2="4" y2="-2" stroke={dark} strokeWidth="2.2" />
        </g>
      );
    }
    if (shape === 'heart_glasses') {
      return (
        <g>
          <path
            d="M-15 10 C-26 2 -25 -10 -15 -4 C-5 -10 -4 2 -15 10 Z"
            fill={fill}
            fillOpacity="0.78"
            stroke={dark}
            strokeWidth="1.8"
          />
          <path
            d="M15 10 C4 2 5 -10 15 -4 C25 -10 26 2 15 10 Z"
            fill={fill}
            fillOpacity="0.78"
            stroke={dark}
            strokeWidth="1.8"
          />
          <line x1="-5" y1="-3" x2="5" y2="-3" stroke={dark} strokeWidth="2" />
        </g>
      );
    }
    if (shape === 'aviator_glasses') {
      return (
        <g>
          <path
            d="M-25 -7 H-4 Q-3 9 -14 10 Q-26 9 -25 -7 Z"
            fill={fill}
            fillOpacity="0.72"
            stroke={dark}
            strokeWidth="2.2"
          />
          <path
            d="M4 -7 H25 Q26 9 14 10 Q3 9 4 -7 Z"
            fill={fill}
            fillOpacity="0.72"
            stroke={dark}
            strokeWidth="2.2"
          />
          <line x1="-24" y1="-7" x2="24" y2="-7" stroke={dark} strokeWidth="2.2" />
        </g>
      );
    }
    if (shape === 'cateye_glasses') {
      return (
        <g>
          <path
            d="M-27 -9 L-5 -4 Q-6 9 -16 8 Q-25 7 -27 -9 Z"
            fill="#FAFBF9"
            fillOpacity="0.45"
            stroke={fill}
            strokeWidth="2.8"
          />
          <path
            d="M27 -9 L5 -4 Q6 9 16 8 Q25 7 27 -9 Z"
            fill="#FAFBF9"
            fillOpacity="0.45"
            stroke={fill}
            strokeWidth="2.8"
          />
          <line x1="-5" y1="-3" x2="5" y2="-3" stroke={dark} strokeWidth="2.2" />
        </g>
      );
    }
    if (shape === 'square_glasses') {
      return (
        <g>
          <rect x="-25" y="-9" width="20" height="17" rx="4" fill="#E0F2FE" fillOpacity="0.4" stroke={fill} strokeWidth="3" />
          <rect x="5" y="-9" width="20" height="17" rx="4" fill="#E0F2FE" fillOpacity="0.4" stroke={fill} strokeWidth="3" />
          <line x1="-5" y1="-1" x2="5" y2="-1" stroke={dark} strokeWidth="2.4" />
        </g>
      );
    }
    if (shape === 'crown') {
      return (
        <g>
          <path
            d="M-23 11 L-25 -10 L-11 0 L0 -16 L11 0 L25 -10 L23 11 Z"
            fill={fill}
            stroke={dark}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="0" cy="2" r="3.2" fill="#EC4899" />
          <circle cx="-12" cy="4" r="2.2" fill="#0EA5E9" />
          <circle cx="12" cy="4" r="2.2" fill="#10B981" />
        </g>
      );
    }
    if (shape === 'tiara') {
      return (
        <g>
          <path d="M-24 8 Q0 -12 24 8" fill="none" stroke={fill} strokeWidth="3" strokeLinecap="round" />
          <circle cx="-12" cy="0" r="4.5" fill={fill} stroke={dark} strokeWidth="1.2" />
          <circle cx="0" cy="-4" r="5.5" fill={accent} stroke={dark} strokeWidth="1.2" />
          <circle cx="12" cy="0" r="4.5" fill={fill} stroke={dark} strokeWidth="1.2" />
          <circle cx="0" cy="-4" r="2" fill="#FBBF24" />
        </g>
      );
    }
    if (shape === 'cap') {
      return (
        <g>
          <path d="M-28 8 A28 24 0 0 1 28 8 Z" fill={fill} stroke={dark} strokeWidth="1.6" />
          <path d="M-28 8 Q10 15 36 10 Q14 2 -28 8 Z" fill={accent} stroke={dark} strokeWidth="1.3" />
          <PatternOverlay pattern={pattern} cx={0} cy={-3} spreadX={12} spreadY={8} accent={accent} />
        </g>
      );
    }
    if (shape === 'beanie') {
      return (
        <g>
          <circle cx="0" cy="-19" r="6" fill={accent} stroke={dark} strokeWidth="1.4" />
          <path d="M-27 8 A27 24 0 0 1 27 8 Z" fill={fill} stroke={dark} strokeWidth="1.6" />
          <rect x="-29" y="2" width="58" height="10" rx="5" fill={accent} stroke={dark} strokeWidth="1.4" />
          <PatternOverlay pattern={pattern} cx={0} cy={-6} spreadX={12} spreadY={6} accent={accent} />
        </g>
      );
    }
    if (shape === 'hairbow') {
      return (
        <g>
          <path d="M0 0 L-16 -10 Q-20 0 -16 10 Z" fill={fill} stroke={dark} strokeWidth="1.5" />
          <path d="M0 0 L16 -10 Q20 0 16 10 Z" fill={fill} stroke={dark} strokeWidth="1.5" />
          <circle cx="0" cy="0" r="4.5" fill={accent} stroke={dark} strokeWidth="1.2" />
        </g>
      );
    }
    // butterfly_clips
    return (
      <g>
        <ellipse cx="-9" cy="-5" rx="9" ry="7" fill={fill} stroke={dark} strokeWidth="1.3" />
        <ellipse cx="9" cy="-5" rx="9" ry="7" fill={fill} stroke={dark} strokeWidth="1.3" />
        <ellipse cx="-7" cy="5" rx="6" ry="5" fill={accent} stroke={dark} strokeWidth="1.2" />
        <ellipse cx="7" cy="5" rx="6" ry="5" fill={accent} stroke={dark} strokeWidth="1.2" />
        <rect x="-2" y="-8" width="4" height="16" rx="2" fill="#1F2937" />
      </g>
    );
  }

  // GROOMING & CARE
  if (category === 'grooming') {
    if (shape === 'comb') {
      return (
        <g transform="rotate(-24)">
          <rect x="-20" y="-8" width="40" height="8" rx="4" fill={fill} stroke={dark} strokeWidth="1.5" />
          {[-15, -10, -5, 0, 5, 10, 15].map((tx) => (
            <rect key={tx} x={tx - 1.2} y="0" width="2.4" height="12" rx="1" fill={fill} stroke={dark} strokeWidth="0.9" />
          ))}
        </g>
      );
    }
    if (shape === 'mirror') {
      return (
        <g>
          <rect x="-3.5" y="6" width="7" height="18" rx="3.5" fill={fill} stroke={dark} strokeWidth="1.5" />
          <ellipse cx="0" cy="-6" rx="14" ry="16" fill={fill} stroke={dark} strokeWidth="1.8" />
          <ellipse cx="0" cy="-6" rx="10" ry="12" fill="#E0F2FE" />
          <line x1="-5" y1="-12" x2="3" y2="-3" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      );
    }
    if (shape === 'hairbrush') {
      return (
        <g transform="rotate(-18)">
          <rect x="-3" y="4" width="6" height="19" rx="3" fill={fill} stroke={dark} strokeWidth="1.4" />
          <ellipse cx="0" cy="-7" rx="12" ry="14" fill={fill} stroke={dark} strokeWidth="1.6" />
          <ellipse cx="0" cy="-7" rx="8" ry="10" fill={accent} />
          <PatternOverlay pattern="dots" cx={0} cy={-7} spreadX={5} spreadY={6} accent={dark} />
        </g>
      );
    }
    if (shape === 'toothbrush') {
      return (
        <g transform="rotate(-30)">
          <rect x="-3" y="-12" width="6" height="34" rx="3" fill={fill} stroke={dark} strokeWidth="1.4" />
          <rect x="-9" y="-20" width="8" height="11" rx="2" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
          <line x1="-7" y1="-17" x2="-3" y2="-17" stroke={accent} strokeWidth="1.5" />
          <line x1="-7" y1="-13" x2="-3" y2="-13" stroke={accent} strokeWidth="1.5" />
        </g>
      );
    }
    if (shape === 'bubble_wand') {
      return (
        <g>
          <line x1="0" y1="0" x2="0" y2="22" stroke={fill} strokeWidth="4" strokeLinecap="round" />
          <circle cx="0" cy="-6" r="8" fill="none" stroke={fill} strokeWidth="3" />
          <circle cx="-12" cy="-16" r="4.5" fill="#BAE6FD" fillOpacity="0.7" stroke="#38BDF8" strokeWidth="1.2" />
          <circle cx="12" cy="-18" r="3.5" fill="#FBCFE8" fillOpacity="0.7" stroke="#F472B6" strokeWidth="1.2" />
        </g>
      );
    }
    if (shape === 'attar') {
      return (
        <g>
          <rect x="-11" y="-4" width="22" height="22" rx="6" fill={fill} stroke={dark} strokeWidth="1.6" />
          <rect x="-5" y="-12" width="10" height="8" rx="2" fill="#FDE68A" stroke="#B45309" strokeWidth="1.2" />
          <circle cx="0" cy="-16" r="4.5" fill="#FBBF24" stroke="#B45309" strokeWidth="1.2" />
          <PatternOverlay pattern={pattern} cx={0} cy={7} spreadX={7} spreadY={6} accent={accent} />
        </g>
      );
    }
    if (shape === 'lotion') {
      return (
        <g>
          <rect x="-11" y="-6" width="22" height="26" rx="6" fill={fill} stroke={dark} strokeWidth="1.5" />
          <rect x="-4" y="-13" width="8" height="7" rx="1.5" fill="#FFFFFF" stroke={dark} strokeWidth="1.2" />
          <path d="M-2 -13 V-18 H8" fill="none" stroke={dark} strokeWidth="2.5" strokeLinecap="round" />
          <PatternOverlay pattern={pattern} cx={0} cy={7} spreadX={7} spreadY={7} accent={accent} />
        </g>
      );
    }
    if (shape === 'towel') {
      return (
        <g>
          <rect x="-15" y="-15" width="30" height="30" rx="5" fill={fill} stroke={dark} strokeWidth="1.6" />
          <line x1="-14" y1="8" x2="14" y2="8" stroke={accent} strokeWidth="3.5" />
          <PatternOverlay pattern={pattern} cx={0} cy={-3} spreadX={8} spreadY={6} accent={accent} />
        </g>
      );
    }
    if (shape === 'bandage') {
      return (
        <g transform="rotate(-24)">
          <rect x="-18" y="-8" width="36" height="16" rx="8" fill={fill} stroke={dark} strokeWidth="1.5" />
          <rect x="-7" y="-7" width="14" height="14" rx="2" fill="#FFFFFF" stroke={dark} strokeWidth="1" />
          <path d="M0 -4 V4 M-4 0 H4" stroke="#EF4444" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      );
    }
    // hairband
    return (
      <g>
        <path d="M-24 10 A24 22 0 0 1 24 10" fill="none" stroke={fill} strokeWidth="6" strokeLinecap="round" />
        <circle cx="0" cy="-12" r="5" fill={accent} stroke={dark} strokeWidth="1.3" />
      </g>
    );
  }

  // TOYS & PLAY PROPS
  switch (shape) {
    case 'pen':
      return (
        <g transform="rotate(-32)">
          <rect x="-3.8" y="-20" width="7.6" height="30" rx="2" fill={fill} stroke={dark} strokeWidth="1.3" />
          <polygon points="-3.8,10 3.8,10 0,20" fill="#FDE68A" stroke="#B45309" strokeWidth="1.1" />
          <circle cx="0" cy="19" r="1.4" fill="#1F2937" />
          <rect x="-4.5" y="-22" width="9" height="5" rx="1.5" fill={accent} />
        </g>
      );
    case 'book':
      return (
        <g>
          <rect x="-16" y="-15" width="32" height="30" rx="4" fill={fill} stroke={dark} strokeWidth="1.5" />
          <rect x="-12" y="-12" width="24" height="24" rx="2" fill="#FAFBF9" />
          <line x1="0" y1="-12" x2="0" y2="12" stroke="#CBD5E1" strokeWidth="1.4" />
          <PatternOverlay pattern={pattern} cx={-6} cy={0} spreadX={3} spreadY={6} accent={dark} />
        </g>
      );
    case 'rose':
      return (
        <g>
          <path d="M0 -3 L0 22" stroke="#16A34A" strokeWidth="3.2" strokeLinecap="round" />
          <ellipse cx="-6" cy="10" rx="6" ry="3" transform="rotate(-25 -6 10)" fill="#22C55E" />
          <circle cx="0" cy="-8" r="11" fill={fill} stroke={dark} strokeWidth="1.4" />
          <path d="M-5 -8 Q0 -14 5 -8 Q0 -2 -5 -8" fill="none" stroke={accent} strokeWidth="1.6" />
        </g>
      );
    case 'sunflower':
      return (
        <g>
          <path d="M0 -3 L0 22" stroke="#16A34A" strokeWidth="3.2" strokeLinecap="round" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <ellipse
              key={deg}
              cx={Math.cos((deg * Math.PI) / 180) * 10}
              cy={-8 + Math.sin((deg * Math.PI) / 180) * 10}
              rx="4.2"
              ry="4.2"
              fill={fill === '#FFFFFF' ? '#FACC15' : fill}
            />
          ))}
          <circle cx="0" cy="-8" r="6" fill="#78350F" />
        </g>
      );
    case 'bouquet':
      return (
        <g>
          <polygon points="-11,2 11,2 0,22" fill={fill} stroke={dark} strokeWidth="1.4" />
          <circle cx="-7" cy="-5" r="6.5" fill="#F43F5E" />
          <circle cx="7" cy="-5" r="6.5" fill="#A78BFA" />
          <circle cx="0" cy="-11" r="7" fill="#FACC15" />
          <circle cx="0" cy="-11" r="2.5" fill="#FFFFFF" />
        </g>
      );
    case 'balloon':
      return (
        <g>
          <path d="M0 22 Q-5 38 4 54" fill="none" stroke="#94A3B8" strokeWidth="1.6" strokeLinecap="round" />
          <ellipse cx="0" cy="0" rx="18" ry="22" fill={fill} stroke={dark} strokeWidth="1.5" />
          <ellipse cx="-6" cy="-7" rx="4" ry="7" transform="rotate(-20 -6 -7)" fill="#FFFFFF" opacity="0.55" />
          <PatternOverlay pattern={pattern} cx={2} cy={4} spreadX={7} spreadY={7} accent={accent} />
          <polygon points="-4,21 4,21 0,26" fill={dark} />
        </g>
      );
    case 'heart_balloon':
      return (
        <g>
          <path d="M0 19 Q-5 35 4 50" fill="none" stroke="#94A3B8" strokeWidth="1.6" strokeLinecap="round" />
          <path
            d="M0 20 C-22 6 -22 -16 -9 -16 C-3 -16 0 -10 0 -10 C0 -10 3 -16 9 -16 C22 -16 22 6 0 20 Z"
            fill={fill}
            stroke={dark}
            strokeWidth="1.6"
          />
          <PatternOverlay pattern={pattern} cx={0} cy={-1} spreadX={6} spreadY={5} accent={accent} />
        </g>
      );
    case 'teddy':
      return (
        <g>
          <circle cx="-11" cy="-14" r="6" fill={fill} stroke={dark} strokeWidth="1.4" />
          <circle cx="11" cy="-14" r="6" fill={fill} stroke={dark} strokeWidth="1.4" />
          <ellipse cx="0" cy="8" rx="13" ry="14" fill={fill} stroke={dark} strokeWidth="1.5" />
          <circle cx="0" cy="-7" r="12" fill={fill} stroke={dark} strokeWidth="1.5" />
          <ellipse cx="0" cy="-4" rx="5.5" ry="4" fill={accent} />
          <circle cx="-4.5" cy="-9" r="1.7" fill="#1F2937" />
          <circle cx="4.5" cy="-9" r="1.7" fill="#1F2937" />
          <circle cx="0" cy="-5" r="1.8" fill="#1F2937" />
        </g>
      );
    case 'bunny':
      return (
        <g>
          <ellipse cx="-6" cy="-19" rx="4.2" ry="11" fill={fill} stroke={dark} strokeWidth="1.4" />
          <ellipse cx="6" cy="-19" rx="4.2" ry="11" fill={fill} stroke={dark} strokeWidth="1.4" />
          <ellipse cx="0" cy="8" rx="11" ry="13" fill={fill} stroke={dark} strokeWidth="1.4" />
          <circle cx="0" cy="-6" r="11" fill={fill} stroke={dark} strokeWidth="1.4" />
          <circle cx="-4" cy="-8" r="1.7" fill="#1F2937" />
          <circle cx="4" cy="-8" r="1.7" fill="#1F2937" />
          <circle cx="0" cy="-4.5" r="1.6" fill="#EC4899" />
        </g>
      );
    case 'kitten':
      return (
        <g>
          <polygon points="-11,-11 -13,-22 -3,-15" fill={fill} stroke={dark} strokeWidth="1.3" />
          <polygon points="11,-11 13,-22 3,-15" fill={fill} stroke={dark} strokeWidth="1.3" />
          <ellipse cx="0" cy="9" rx="11" ry="12" fill={fill} stroke={dark} strokeWidth="1.4" />
          <circle cx="0" cy="-5" r="11" fill={fill} stroke={dark} strokeWidth="1.4" />
          <circle cx="-4" cy="-7" r="1.7" fill="#1F2937" />
          <circle cx="4" cy="-7" r="1.7" fill="#1F2937" />
          <path d="M-9 -3 H-15 M-9 0 H-15 M9 -3 H15 M9 0 H15" stroke={dark} strokeWidth="1.2" />
        </g>
      );
    case 'bird':
      return (
        <g>
          <ellipse cx="0" cy="2" rx="14" ry="11" fill={fill} stroke={dark} strokeWidth="1.5" />
          <circle cx="9" cy="-6" r="7.5" fill={fill} stroke={dark} strokeWidth="1.5" />
          <polygon points="16,-7 22,-4 16,-1" fill="#F59E0B" />
          <ellipse cx="-3" cy="2" rx="8" ry="5" fill={accent} />
          <circle cx="11" cy="-7.5" r="1.6" fill="#1F2937" />
        </g>
      );
    case 'butterfly':
      return (
        <g>
          <ellipse cx="-10" cy="-6" rx="10" ry="8" fill={fill} stroke={dark} strokeWidth="1.3" />
          <ellipse cx="10" cy="-6" rx="10" ry="8" fill={fill} stroke={dark} strokeWidth="1.3" />
          <ellipse cx="-8" cy="6" rx="7" ry="6" fill={accent} stroke={dark} strokeWidth="1.2" />
          <ellipse cx="8" cy="6" rx="7" ry="6" fill={accent} stroke={dark} strokeWidth="1.2" />
          <rect x="-2" y="-10" width="4" height="20" rx="2" fill="#1F2937" />
          <path d="M-1 -10 Q-6 -18 -9 -16 M1 -10 Q6 -18 9 -16" fill="none" stroke="#1F2937" strokeWidth="1.2" />
        </g>
      );
    case 'football':
      return (
        <g>
          <circle cx="0" cy="0" r="16" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.8" />
          <polygon points="0,-6 6,-2 4,5 -4,5 -6,-2" fill={fill} />
          <path d="M0 -6 V-16 M6 -2 L15 -5 M4 5 L10 13 M-4 5 L-10 13 M-6 -2 L-15 -5" stroke="#1E293B" strokeWidth="1.4" />
        </g>
      );
    case 'cricket_bat':
      return (
        <g transform="rotate(-24)">
          <rect x="-2.5" y="-22" width="5" height="14" rx="2" fill={dark} />
          <rect x="-6.5" y="-8" width="13" height="28" rx="3" fill={fill} stroke={dark} strokeWidth="1.5" />
          <circle cx="11" cy="14" r="5" fill="#DC2626" stroke="#7F1D1D" strokeWidth="1.2" />
        </g>
      );
    case 'toy_car':
      return (
        <g>
          <path d="M-19 5 L-14 -7 H8 L16 2 L20 5 V12 H-19 Z" fill={fill} stroke={dark} strokeWidth="1.5" />
          <rect x="-11" y="-5" width="16" height="6" rx="2" fill="#E0F2FE" />
          <circle cx="-11" cy="12" r="5" fill="#1E293B" />
          <circle cx="11" cy="12" r="5" fill="#1E293B" />
          <circle cx="-11" cy="12" r="2" fill="#CBD5E1" />
          <circle cx="11" cy="12" r="2" fill="#CBD5E1" />
        </g>
      );
    case 'toy_train':
      return (
        <g>
          <rect x="-18" y="-3" width="34" height="14" rx="3" fill={fill} stroke={dark} strokeWidth="1.5" />
          <rect x="-18" y="-12" width="14" height="10" rx="2" fill={accent} stroke={dark} strokeWidth="1.3" />
          <rect x="6" y="-11" width="5" height="8" fill={dark} />
          <circle cx="-11" cy="12" r="4.5" fill="#1E293B" />
          <circle cx="1" cy="12" r="4.5" fill="#1E293B" />
          <circle cx="11" cy="12" r="4.5" fill="#1E293B" />
        </g>
      );
    case 'airplane':
      return (
        <g transform="rotate(-15)">
          <ellipse cx="0" cy="0" rx="20" ry="6.5" fill={fill} stroke={dark} strokeWidth="1.5" />
          <polygon points="-4,-5 6,-17 11,-17 4,-5" fill={accent} stroke={dark} strokeWidth="1.2" />
          <polygon points="-4,5 6,17 11,17 4,5" fill={accent} stroke={dark} strokeWidth="1.2" />
          <polygon points="-18,-3 -22,-11 -14,-11 -12,-3" fill={dark} />
        </g>
      );
    case 'rocket':
      return (
        <g transform="rotate(-12)">
          <polygon points="-6,14 6,14 0,24" fill="#F97316" />
          <path d="M0 -20 Q12 -6 8 14 H-8 Q-12 -6 0 -20 Z" fill={fill} stroke={dark} strokeWidth="1.5" />
          <circle cx="0" cy="-3" r="4.5" fill="#E0F2FE" stroke={dark} strokeWidth="1.3" />
          <polygon points="-8,6 -15,15 -7,14" fill={accent} stroke={dark} strokeWidth="1.2" />
          <polygon points="8,6 15,15 7,14" fill={accent} stroke={dark} strokeWidth="1.2" />
        </g>
      );
    case 'umbrella':
      return (
        <g>
          <path d="M0 -18 V16 Q0 22 -6 21" fill="none" stroke={dark} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M-22 0 A22 18 0 0 1 22 0 Q11 -4 0 0 Q-11 -4 -22 0 Z" fill={fill} stroke={dark} strokeWidth="1.5" />
          <PatternOverlay pattern={pattern} cx={0} cy={-8} spreadX={8} spreadY={4} accent={accent} />
        </g>
      );
    case 'ice_cream':
      return (
        <g>
          <polygon points="-10,0 10,0 0,23" fill="#F59E0B" stroke="#92400E" strokeWidth="1.4" />
          <circle cx="0" cy="-5" r="11" fill={fill} stroke={dark} strokeWidth="1.4" />
          <circle cx="0" cy="-17" r="3.5" fill="#DC2626" />
        </g>
      );
    case 'cupcake':
      return (
        <g>
          <polygon points="-13,3 13,3 10,19 -10,19" fill="#D97706" stroke="#78350F" strokeWidth="1.4" />
          <path d="M-15 4 Q-14 -12 0 -12 Q14 -12 15 4 Z" fill={fill} stroke={dark} strokeWidth="1.4" />
          <circle cx="0" cy="-14" r="3.5" fill="#EF4444" />
        </g>
      );
    case 'tea_cup':
      return (
        <g>
          <path d="M-13 -4 H13 V9 A11 10 0 0 1 -13 9 Z" fill={fill} stroke={dark} strokeWidth="1.5" />
          <path d="M13 -1 C19 -1 19 8 13 8" fill="none" stroke={dark} strokeWidth="2.4" />
          <ellipse cx="0" cy="18" rx="16" ry="3.5" fill={accent} stroke={dark} strokeWidth="1.2" />
        </g>
      );
    case 'juice_box':
      return (
        <g>
          <path d="M4 -11 V-19 L11 -22" fill="none" stroke="#F43F5E" strokeWidth="2.4" strokeLinecap="round" />
          <rect x="-11" y="-11" width="22" height="29" rx="3" fill={fill} stroke={dark} strokeWidth="1.5" />
          <PatternOverlay pattern={pattern} cx={0} cy={4} spreadX={6} spreadY={6} accent={accent} />
        </g>
      );
    case 'apple':
      return (
        <g>
          <path d="M0 -13 V-20" stroke="#78350F" strokeWidth="2.5" strokeLinecap="round" />
          <ellipse cx="5" cy="-17" rx="5" ry="2.8" transform="rotate(-25 5 -17)" fill="#16A34A" />
          <path d="M0 -11 C-16 -14 -18 14 0 16 C18 14 16 -14 0 -11 Z" fill={fill} stroke={dark} strokeWidth="1.5" />
        </g>
      );
    case 'mango':
      return (
        <g>
          <path d="M-2 -14 V-20" stroke="#78350F" strokeWidth="2.2" />
          <ellipse cx="4" cy="-17" rx="5" ry="2.5" fill="#16A34A" />
          <path d="M0 -14 C14 -12 16 6 2 16 C-8 20 -15 8 -10 -4 C-7 -12 -3 -14 0 -14 Z" fill={fill} stroke={dark} strokeWidth="1.5" />
        </g>
      );
    case 'school_bag':
      return (
        <g>
          <path d="M-8 -15 A8 7 0 0 1 8 -15" fill="none" stroke={dark} strokeWidth="2.8" />
          <rect x="-16" y="-13" width="32" height="32" rx="7" fill={fill} stroke={dark} strokeWidth="1.6" />
          <rect x="-11" y="2" width="22" height="12" rx="4" fill={accent} stroke={dark} strokeWidth="1.2" />
          <PatternOverlay pattern={pattern} cx={0} cy={-5} spreadX={7} spreadY={4} accent={accent} />
        </g>
      );
    case 'camera':
      return (
        <g>
          <rect x="-8" y="-15" width="16" height="5" rx="2" fill={dark} />
          <rect x="-18" y="-10" width="36" height="24" rx="5" fill={fill} stroke={dark} strokeWidth="1.5" />
          <circle cx="0" cy="2" r="8" fill="#1E293B" stroke={accent} strokeWidth="2.2" />
          <circle cx="0" cy="2" r="3.5" fill="#38BDF8" />
        </g>
      );
    case 'pinwheel':
      return (
        <g>
          <line x1="0" y1="0" x2="0" y2="23" stroke="#78350F" strokeWidth="2.6" strokeLinecap="round" />
          <polygon points="0,0 -14,-10 0,-16" fill={fill} stroke={dark} strokeWidth="1.2" />
          <polygon points="0,0 10,-14 16,0" fill={accent} stroke={dark} strokeWidth="1.2" />
          <polygon points="0,0 14,10 0,16" fill={fill} stroke={dark} strokeWidth="1.2" />
          <polygon points="0,0 -10,14 -16,0" fill={accent} stroke={dark} strokeWidth="1.2" />
          <circle cx="0" cy="0" r="3.2" fill="#FBBF24" />
        </g>
      );
    case 'lantern':
      return (
        <g>
          <line x1="0" y1="-21" x2="0" y2="-13" stroke={dark} strokeWidth="2" />
          <polygon points="-8,-13 8,-13 13,0 8,14 -8,14 -13,0" fill={fill} stroke={dark} strokeWidth="1.5" />
          <circle cx="0" cy="0" r="5" fill="#FEF08A" />
          <rect x="-6" y="14" width="12" height="5" rx="2" fill={dark} />
        </g>
      );
    case 'star_wand':
      return (
        <g transform="rotate(-20)">
          <line x1="0" y1="-4" x2="0" y2="23" stroke={dark} strokeWidth="3" strokeLinecap="round" />
          <polygon
            points="0,-20 4,-11 14,-11 6,-5 9,5 0,-1 -9,5 -6,-5 -14,-11 -4,-11"
            fill={fill}
            stroke={dark}
            strokeWidth="1.4"
          />
        </g>
      );
    case 'gift_box':
      return (
        <g>
          <rect x="-14" y="-8" width="28" height="24" rx="3" fill={fill} stroke={dark} strokeWidth="1.5" />
          <rect x="-16" y="-13" width="32" height="7" rx="2" fill={fill} stroke={dark} strokeWidth="1.5" />
          <rect x="-3" y="-13" width="6" height="29" fill={accent} />
          <circle cx="-4" cy="-16" r="4" fill={accent} />
          <circle cx="4" cy="-16" r="4" fill={accent} />
        </g>
      );
    default:
      // trophy
      return (
        <g>
          <path d="M-12 -14 H12 L9 3 Q0 10 -9 3 Z" fill={fill} stroke={dark} strokeWidth="1.5" />
          <path d="M-12 -11 C-19 -11 -19 0 -11 0 M12 -11 C19 -11 19 0 11 0" fill="none" stroke={dark} strokeWidth="2" />
          <rect x="-3" y="7" width="6" height="8" fill={dark} />
          <rect x="-10" y="15" width="20" height="5" rx="2" fill={dark} />
        </g>
      );
  }
};

/* Crisp Miniature 64x64 Thumbnail Renderer */
const WardrobeItemThumbnailSvg: React.FC<{
  item: CatalogItem;
  colorId: string;
  className?: string;
}> = memo(({ item, colorId, className = 'w-10 h-10' }) => {
  const sw = getSwatch(colorId);
  const fill = getFillValue(colorId, 'thumb');

  return (
    <svg
      viewBox="0 0 64 64"
      className={`${className} shrink-0 pointer-events-none`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="rainbowGrad_thumb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F43F5E" />
          <stop offset="28%" stopColor="#F59E0B" />
          <stop offset="55%" stopColor="#10B981" />
          <stop offset="80%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>

      {item.category === 'tops' && (
        <g>
          {(item.shape === 'tshirt' || item.shape === 'uniform' || item.shape === 'jersey') && (
            <path
              d="M18 14 L8 24 L15 31 L20 26 V50 H44 V26 L49 31 L56 24 L46 14 Q32 20 18 14 Z"
              fill={fill}
              stroke={sw.dark}
              strokeWidth="2"
              strokeLinejoin="round"
            />
          )}
          {item.shape === 'frock' && (
            <path
              d="M21 12 Q32 17 43 12 L48 22 L43 24 L42 30 L52 52 Q32 57 12 52 L22 30 L21 24 L16 22 Z"
              fill={fill}
              stroke={sw.dark}
              strokeWidth="2"
              strokeLinejoin="round"
            />
          )}
          {item.shape === 'apron' && (
            <g>
              <path d="M23 14 A9 9 0 0 1 41 14" fill="none" stroke={sw.dark} strokeWidth="2.2" />
              <path d="M22 15 H42 L44 28 L49 52 H15 L20 28 Z" fill={fill} stroke={sw.dark} strokeWidth="2" strokeLinejoin="round" />
              <rect x="24" y="34" width="16" height="10" rx="3" fill={sw.accent} stroke={sw.dark} strokeWidth="1.2" />
            </g>
          )}
          {(item.shape === 'shirt' || item.shape === 'jacket') && (
            <g>
              <path
                d="M18 14 L7 25 L14 32 L20 26 V50 H44 V26 L50 32 L57 25 L46 14 H18 Z"
                fill={fill}
                stroke={sw.dark}
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <line x1="32" y1="16" x2="32" y2="50" stroke={sw.dark} strokeWidth="1.6" />
            </g>
          )}
          {item.shape === 'kurta' && (
            <g>
              <path
                d="M19 12 H45 L55 24 L48 30 L44 25 L47 52 Q32 55 17 52 L20 25 L16 30 L9 24 Z"
                fill={fill}
                stroke={sw.dark}
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <rect x="29" y="12" width="6" height="18" rx="2" fill="#FDE68A" stroke="#B45309" strokeWidth="1.1" />
            </g>
          )}
          {(item.shape === 'hoodie' || item.shape === 'sweater') && (
            <g>
              <path
                d="M18 15 L7 26 L13 33 L20 27 V50 H44 V27 L51 33 L57 26 L46 15 Z"
                fill={fill}
                stroke={sw.dark}
                strokeWidth="2"
                strokeLinejoin="round"
              />
              {item.shape === 'hoodie' && (
                <path d="M22 15 Q32 6 42 15 Q32 22 22 15 Z" fill={sw.dark} opacity="0.25" />
              )}
              <rect x="20" y="45" width="24" height="5" rx="2" fill={sw.dark} opacity="0.45" />
            </g>
          )}
          {item.shape === 'waistcoat' && (
            <g>
              <rect x="20" y="15" width="24" height="34" rx="3" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
              <path d="M20 14 H29 L32 27 L35 14 H44 V50 H20 Z" fill={fill} stroke={sw.dark} strokeWidth="2" />
            </g>
          )}
          <PatternOverlay pattern={item.pattern} cx={32} cy={34} spreadX={8} spreadY={8} accent={sw.accent} />
        </g>
      )}

      {item.category === 'bottoms' && (
        <g>
          {(item.shape === 'pants' || item.shape === 'jeans' || item.shape === 'pyjama' || item.shape === 'salwar') && (
            <path
              d="M18 12 H46 L44 52 H34 L32 28 L30 52 H20 Z"
              fill={fill}
              stroke={sw.dark}
              strokeWidth="2"
              strokeLinejoin="round"
            />
          )}
          {item.shape === 'shorts' && (
            <path
              d="M18 14 H46 L48 38 H35 L32 26 L29 38 H16 Z"
              fill={fill}
              stroke={sw.dark}
              strokeWidth="2"
              strokeLinejoin="round"
            />
          )}
          {(item.shape === 'long_skirt' || item.shape === 'pleated_skirt') && (
            <path
              d="M21 12 H43 L52 52 Q32 56 12 52 Z"
              fill={fill}
              stroke={sw.dark}
              strokeWidth="2"
              strokeLinejoin="round"
            />
          )}
          {item.shape === 'dungaree' && (
            <g>
              <rect x="22" y="11" width="4" height="10" fill={fill} stroke={sw.dark} strokeWidth="1.4" />
              <rect x="38" y="11" width="4" height="10" fill={fill} stroke={sw.dark} strokeWidth="1.4" />
              <path
                d="M21 19 H43 L46 52 H34 L32 33 L30 52 H18 Z"
                fill={fill}
                stroke={sw.dark}
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </g>
          )}
          <PatternOverlay pattern={item.pattern} cx={32} cy={32} spreadX={7} spreadY={7} accent={sw.accent} />
        </g>
      )}

      {(item.category === 'headwear' ||
        item.category === 'grooming' ||
        item.category === 'toys') && (
        <g transform="translate(32, 32) scale(0.95)">
          <PropVectorArtwork
            category={item.category}
            shape={item.shape}
            pattern={item.pattern}
            fill={fill}
            dark={sw.dark}
            accent={sw.accent}
          />
        </g>
      )}
    </svg>
  );
});

export const KidsDressUpModal: React.FC<KidsDressUpModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [character, setCharacter] = useState<CharacterKind>('gudiya');
  const [studioMode, setStudioMode] = useState<StudioMode>('dressup');
  const [wardrobeTab, setWardrobeTab] = useState<WardrobeTab>('tops');

  // Per-category active color IDs from the 40-color Universal Palette
  const [colorByTab, setColorByTab] = useState<Record<WardrobeTab, string>>({
    tops: 'hot_pink',
    bottoms: 'sky_blue',
    headwear: 'gold',
    grooming: 'turquoise',
    toys: 'coral',
  });

  const [equippedTop, setEquippedTop] = useState<EquippedOutfitPiece>({
    shape: 'frock',
    pattern: 'floral',
    colorId: 'hot_pink',
  });
  const [equippedBottom, setEquippedBottom] = useState<EquippedOutfitPiece>({
    shape: 'pyjama',
    pattern: 'plain',
    colorId: 'sky_blue',
  });
  const [placedProps, setPlacedProps] = useState<PlacedPropItem[]>([
    {
      key: 'headwear:hairbow:plain',
      category: 'headwear',
      shape: 'hairbow',
      pattern: 'plain',
      label: 'Hair Bow',
      colorId: 'hot_pink',
      x: 144,
      y: 66,
    },
    {
      key: 'toys:butterfly:plain',
      category: 'toys',
      shape: 'butterfly',
      pattern: 'plain',
      label: 'Titli',
      colorId: 'lilac',
      x: 248,
      y: 126,
    },
  ]);

  const [activeDragPropKey, setActiveDragPropKey] = useState<string | null>(null);
  const [isOverRemoveZone, setIsOverRemoveZone] = useState<boolean>(false);
  const [trayDrag, setTrayDrag] = useState<TrayDragState | null>(null);
  const [snapPulse, setSnapPulse] = useState<boolean>(false);

  // Mehndi drawing states
  const [mehndiTool, setMehndiTool] = useState<MehndiTool>('brush');
  const [mehndiColor, setMehndiColor] = useState<string>('#6B2410');
  const [mehndiBrushSize, setMehndiBrushSize] = useState<number>(3.8);
  const [mehndiZoom, setMehndiZoom] = useState<MehndiZoomTarget>('both');
  const [mehndiActionCount, setMehndiActionCount] = useState<number>(0);

  const [isMuted, setIsMuted] = useState<boolean>(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const footerDockRef = useRef<HTMLElement | null>(null);
  const mehndiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mehndiActionsRef = useRef<MehndiAction[]>([]);
  const activeStrokeRef = useRef<MehndiStrokeAction | null>(null);
  const activeDrawPointerIdRef = useRef<number | null>(null);
  const trayDragRef = useRef<TrayDragState | null>(null);
  const snapPulseTimerRef = useRef<number | null>(null);
  const dragPropMetaRef = useRef<{
    key: string;
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const noteStepRef = useRef<number>(0);
  const isMutedRef = useRef<boolean>(isMuted);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  useBackHandler(isOpen, handleClose, 28);

  const closeAudioContext = useCallback(() => {
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) closeAudioContext();
    return () => {
      closeAudioContext();
    };
  }, [isOpen, closeAudioContext]);

  const playChime = useCallback(
    (kind: 'equip' | 'stamp' | 'pop' | 'undo' = 'equip') => {
      if (isMutedRef.current || typeof window === 'undefined') return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      try {
        let ctx = audioCtxRef.current;
        if (!ctx || ctx.state === 'closed') {
          ctx = new AudioCtx();
          audioCtxRef.current = ctx;
        }
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => undefined);
        }

        const now = ctx.currentTime;
        const baseNote =
          kind === 'undo'
            ? 293.66
            : PENTATONIC_NOTES[noteStepRef.current % PENTATONIC_NOTES.length];
        noteStepRef.current += 1;

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2200, now);
        filter.connect(ctx.destination);

        const osc = ctx.createOscillator();
        const harmonic = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = kind === 'stamp' ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(baseNote, now);
        if (kind === 'pop') {
          osc.frequency.exponentialRampToValueAtTime(baseNote * 1.25, now + 0.08);
        } else if (kind === 'undo') {
          osc.frequency.exponentialRampToValueAtTime(220, now + 0.14);
        }

        harmonic.type = 'sine';
        harmonic.frequency.setValueAtTime(baseNote * 2, now);
        const harmonicGain = ctx.createGain();
        harmonicGain.gain.setValueAtTime(0.18, now);

        const duration = kind === 'stamp' ? 0.36 : 0.24;
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.14, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

        osc.connect(gain);
        harmonic.connect(harmonicGain);
        harmonicGain.connect(gain);
        gain.connect(filter);

        osc.start(now);
        harmonic.start(now);
        osc.stop(now + duration + 0.02);
        harmonic.stop(now + duration + 0.02);
      } catch {
        // Ignore audio errors
      }
    },
    []
  );

  const triggerSnapPulse = useCallback(() => {
    if (snapPulseTimerRef.current !== null) {
      window.clearTimeout(snapPulseTimerRef.current);
    }
    setSnapPulse(true);
    snapPulseTimerRef.current = window.setTimeout(() => {
      snapPulseTimerRef.current = null;
      setSnapPulse(false);
    }, 220);
  }, []);

  useEffect(() => {
    return () => {
      if (snapPulseTimerRef.current !== null) {
        window.clearTimeout(snapPulseTimerRef.current);
      }
    };
  }, []);

  const redrawMehndiCanvas = useCallback(() => {
    const canvas = mehndiCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const targetW = SVG_WIDTH * CANVAS_SCALE;
    const targetH = SVG_HEIGHT * CANVAS_SCALE;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.scale(CANVAS_SCALE, CANVAS_SCALE);

    applyHandsAndForearmsClip(ctx);

    for (const action of mehndiActionsRef.current) {
      if (action.type === 'stroke') {
        drawStrokeOnCanvas(ctx, action);
      } else {
        drawHennaStampOnCanvas(
          ctx,
          action.stamp,
          action.x,
          action.y,
          action.color,
          action.scale
        );
      }
    }

    if (activeStrokeRef.current) {
      drawStrokeOnCanvas(ctx, activeStrokeRef.current);
    }

    ctx.restore();
  }, []);

  useEffect(() => {
    if (isOpen) redrawMehndiCanvas();
  }, [isOpen, studioMode, character, redrawMehndiCanvas]);

  const toStagePoint = useCallback(
    (clientX: number, clientY: number): Point2D | null => {
      const refEl = svgRef.current || mehndiCanvasRef.current;
      if (!refEl) return null;
      const rect = refEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const x = ((clientX - rect.left) / rect.width) * SVG_WIDTH;
      const y = ((clientY - rect.top) / rect.height) * SVG_HEIGHT;
      return {
        x: Math.max(12, Math.min(SVG_WIDTH - 12, x)),
        y: Math.max(12, Math.min(SVG_HEIGHT - 12, y)),
      };
    },
    []
  );

  const checkIsOverRemoveZone = useCallback((clientY: number): boolean => {
    const dockEl = footerDockRef.current;
    if (dockEl) {
      const dockRect = dockEl.getBoundingClientRect();
      if (clientY >= dockRect.top - 16) return true;
    }
    const svgEl = svgRef.current;
    if (svgEl) {
      const rect = svgEl.getBoundingClientRect();
      if (clientY >= rect.bottom - 14) return true;
    }
    return false;
  }, []);

  // Dragging already-placed props on the SVG stage (+ Drag-Down-to-Remove)
  const handlePropPointerDown = useCallback(
    (prop: PlacedPropItem, e: React.PointerEvent<SVGGElement>) => {
      if (studioMode !== 'dressup') return;
      e.stopPropagation();
      const pt = toStagePoint(e.clientX, e.clientY);
      if (!pt) return;
      dragPropMetaRef.current = {
        key: prop.key,
        pointerId: e.pointerId,
        offsetX: pt.x - prop.x,
        offsetY: pt.y - prop.y,
      };
      setActiveDragPropKey(prop.key);
      setIsOverRemoveZone(checkIsOverRemoveZone(e.clientY));
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      playChime('pop');
    },
    [studioMode, toStagePoint, checkIsOverRemoveZone, playChime]
  );

  const handlePropPointerMove = useCallback(
    (e: React.PointerEvent<SVGGElement>) => {
      const meta = dragPropMetaRef.current;
      if (!meta || meta.pointerId !== e.pointerId) return;
      const pt = toStagePoint(e.clientX, e.clientY);
      if (!pt) return;
      const overRemove = checkIsOverRemoveZone(e.clientY);
      setIsOverRemoveZone(overRemove);
      const nextX = Math.max(22, Math.min(SVG_WIDTH - 22, pt.x - meta.offsetX));
      const nextY = Math.max(22, Math.min(SVG_HEIGHT - 12, pt.y - meta.offsetY));
      setPlacedProps((prev) =>
        prev.map((p) =>
          p.key === meta.key ? { ...p, x: nextX, y: nextY } : p
        )
      );
    },
    [toStagePoint, checkIsOverRemoveZone]
  );

  const handlePropPointerUp = useCallback(
    (e: React.PointerEvent<SVGGElement>) => {
      const meta = dragPropMetaRef.current;
      if (!meta || meta.pointerId !== e.pointerId) return;
      dragPropMetaRef.current = null;
      const shouldRemove = checkIsOverRemoveZone(e.clientY);
      setActiveDragPropKey(null);
      setIsOverRemoveZone(false);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      if (shouldRemove) {
        setPlacedProps((prev) => prev.filter((p) => p.key !== meta.key));
        playChime('undo');
      }
    },
    [checkIsOverRemoveZone, playChime]
  );

  // Equip or toggle an item from the shelf
  const applyCatalogItemToCharacter = useCallback(
    (item: CatalogItem, dropSvgPoint?: Point2D) => {
      const tabColorId = colorByTab[item.category];
      if (item.category === 'tops') {
        setEquippedTop({
          shape: item.shape,
          pattern: item.pattern,
          colorId: tabColorId,
        });
        triggerSnapPulse();
        playChime('equip');
        return;
      }

      if (item.category === 'bottoms') {
        setEquippedBottom({
          shape: item.shape,
          pattern: item.pattern,
          colorId: tabColorId,
        });
        triggerSnapPulse();
        playChime('equip');
        return;
      }

      const propCat = item.category;
      const smartAnchor = getSmartAnchor(propCat, item.shape);

      let targetPos = smartAnchor;
      if (dropSvgPoint) {
        const nearAnchor =
          Math.hypot(
            dropSvgPoint.x - smartAnchor.x,
            dropSvgPoint.y - smartAnchor.y
          ) < 34;
        if (nearAnchor) {
          targetPos = smartAnchor;
        } else if (propCat === 'toys' || propCat === 'grooming') {
          const leftPalm = { x: 76, y: 280 };
          const rightPalm = { x: 284, y: 280 };
          const dLeft = Math.hypot(
            dropSvgPoint.x - leftPalm.x,
            dropSvgPoint.y - leftPalm.y
          );
          const dRight = Math.hypot(
            dropSvgPoint.x - rightPalm.x,
            dropSvgPoint.y - rightPalm.y
          );
          if (dLeft < 36 || dRight < 36) {
            const palm = dLeft <= dRight ? leftPalm : rightPalm;
            targetPos =
              item.shape === 'balloon' || item.shape === 'heart_balloon'
                ? { x: palm.x - 6, y: Math.max(44, palm.y - 92) }
                : { x: palm.x, y: palm.y - 6 };
          } else {
            targetPos = dropSvgPoint;
          }
        } else {
          targetPos = dropSvgPoint;
        }
      }

      setPlacedProps((prev) => {
        const existingIdx = prev.findIndex((p) => p.key === item.key);
        // Single-tap on an active prop toggles it off!
        if (!dropSvgPoint && existingIdx >= 0) {
          return prev.filter((p) => p.key !== item.key);
        }
        if (existingIdx >= 0) {
          return prev.map((p) =>
            p.key === item.key
              ? { ...p, x: targetPos.x, y: targetPos.y, colorId: tabColorId }
              : p
          );
        }
        return [
          ...prev,
          {
            key: item.key,
            category: propCat,
            shape: item.shape,
            pattern: item.pattern,
            label: item.label,
            colorId: tabColorId,
            x: targetPos.x,
            y: targetPos.y,
          },
        ];
      });

      triggerSnapPulse();
      playChime('equip');
    },
    [colorByTab, triggerSnapPulse, playChime]
  );

  const evaluateTrayDrop = useCallback(
    (
      category: WardrobeTab,
      clientX: number,
      clientY: number
    ): {
      overTarget: DropTargetZone | null;
      svgPoint: Point2D;
    } => {
      const svgEl = svgRef.current;
      if (!svgEl) {
        return { overTarget: null, svgPoint: { x: 180, y: 240 } };
      }
      const rect = svgEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return { overTarget: null, svgPoint: { x: 180, y: 240 } };
      }
      const dockTop = footerDockRef.current?.getBoundingClientRect().top ?? rect.bottom;
      const pad = 24;
      const insideCharacter =
        clientX >= rect.left - pad &&
        clientX <= rect.right + pad &&
        clientY >= rect.top - pad &&
        clientY < dockTop - 8;

      const svgPoint: Point2D = {
        x: Math.max(
          24,
          Math.min(SVG_WIDTH - 24, ((clientX - rect.left) / rect.width) * SVG_WIDTH)
        ),
        y: Math.max(
          24,
          Math.min(SVG_HEIGHT - 24, ((clientY - rect.top) / rect.height) * SVG_HEIGHT)
        ),
      };

      if (!insideCharacter) {
        return { overTarget: null, svgPoint };
      }

      const overTarget: DropTargetZone =
        category === 'headwear'
          ? 'head'
          : category === 'grooming' || category === 'toys'
            ? 'hands'
            : 'character';

      return { overTarget, svgPoint };
    },
    []
  );

  // Window-level listeners when dragging UP from horizontal shelf so scroll never interferes
  useEffect(() => {
    if (!trayDrag?.isDragging) return;

    const handleWinMove = (e: PointerEvent) => {
      const cur = trayDragRef.current;
      if (!cur || cur.pointerId !== e.pointerId) return;
      e.preventDefault();
      const hit = evaluateTrayDrop(cur.item.category, e.clientX, e.clientY);
      const next: TrayDragState = {
        ...cur,
        clientX: e.clientX,
        clientY: e.clientY,
        overTarget: hit.overTarget,
      };
      trayDragRef.current = next;
      setTrayDrag(next);
    };

    const handleWinUp = (e: PointerEvent) => {
      const cur = trayDragRef.current;
      if (!cur || cur.pointerId !== e.pointerId) return;
      trayDragRef.current = null;
      setTrayDrag(null);
      const hit = evaluateTrayDrop(cur.item.category, e.clientX, e.clientY);
      if (hit.overTarget) {
        applyCatalogItemToCharacter(cur.item, hit.svgPoint);
      }
    };

    const handleWinCancel = (e: PointerEvent) => {
      const cur = trayDragRef.current;
      if (!cur || cur.pointerId !== e.pointerId) return;
      trayDragRef.current = null;
      setTrayDrag(null);
    };

    window.addEventListener('pointermove', handleWinMove, { passive: false });
    window.addEventListener('pointerup', handleWinUp);
    window.addEventListener('pointercancel', handleWinCancel);
    return () => {
      window.removeEventListener('pointermove', handleWinMove);
      window.removeEventListener('pointerup', handleWinUp);
      window.removeEventListener('pointercancel', handleWinCancel);
    };
  }, [trayDrag?.isDragging, evaluateTrayDrop, applyCatalogItemToCharacter]);

  const handleShelfCardPointerDown = useCallback(
    (item: CatalogItem, e: React.PointerEvent<HTMLButtonElement>) => {
      if (studioMode !== 'dressup') return;
      const next: TrayDragState = {
        item,
        startX: e.clientX,
        startY: e.clientY,
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
        isDragging: false,
        overTarget: null,
      };
      trayDragRef.current = next;
    },
    [studioMode]
  );

  const handleShelfCardPointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const cur = trayDragRef.current;
      if (!cur || cur.pointerId !== e.pointerId || cur.isDragging) return;
      const dx = e.clientX - cur.startX;
      const dy = e.clientY - cur.startY;
      // Upward pull toward character (or mouse drag >= 8px) activates drag ghost
      const upwardPull = dy < -10 && Math.abs(dy) >= Math.abs(dx) * 0.85;
      const mouseDrag = e.pointerType === 'mouse' && Math.hypot(dx, dy) >= 8;

      if (upwardPull || mouseDrag) {
        const hit = evaluateTrayDrop(cur.item.category, e.clientX, e.clientY);
        const activated: TrayDragState = {
          ...cur,
          clientX: e.clientX,
          clientY: e.clientY,
          isDragging: true,
          overTarget: hit.overTarget,
        };
        trayDragRef.current = activated;
        setTrayDrag(activated);
      } else if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        // Horizontal shelf swipe: yield cleanly to native scroll
        trayDragRef.current = null;
      }
    },
    [evaluateTrayDrop]
  );

  const handleShelfCardPointerUp = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const cur = trayDragRef.current;
      if (!cur || cur.pointerId !== e.pointerId || cur.isDragging) return;
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      trayDragRef.current = null;
      if (dist < 10) {
        applyCatalogItemToCharacter(cur.item);
      }
    },
    [applyCatalogItemToCharacter]
  );

  const handleShelfCardPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const cur = trayDragRef.current;
      if (!cur || cur.pointerId !== e.pointerId || cur.isDragging) return;
      trayDragRef.current = null;
    },
    []
  );

  // Palette selection updates active tab's color AND live character piece/props
  const handleSelectColorSwatch = useCallback(
    (colorId: string) => {
      setColorByTab((prev) => ({
        ...prev,
        [wardrobeTab]: colorId,
      }));
      if (wardrobeTab === 'tops') {
        setEquippedTop((prev) => ({ ...prev, colorId }));
      } else if (wardrobeTab === 'bottoms') {
        setEquippedBottom((prev) => ({ ...prev, colorId }));
      } else {
        setPlacedProps((prev) =>
          prev.map((p) =>
            p.category === wardrobeTab ? { ...p, colorId } : p
          )
        );
      }
      playChime('pop');
    },
    [wardrobeTab, playChime]
  );

  // Mehndi Handlers
  const handleMehndiPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (studioMode !== 'mehndi') return;
      const pt = toStagePoint(e.clientX, e.clientY);
      if (!pt) return;

      if (mehndiTool === 'brush') {
        activeDrawPointerIdRef.current = e.pointerId;
        activeStrokeRef.current = {
          type: 'stroke',
          points: [pt],
          color: mehndiColor,
          width: mehndiBrushSize,
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        redrawMehndiCanvas();
        playChime('pop');
      } else {
        mehndiActionsRef.current.push({
          type: 'stamp',
          stamp: mehndiTool,
          x: pt.x,
          y: pt.y,
          color: mehndiColor,
          scale: 0.9,
        });
        setMehndiActionCount(mehndiActionsRef.current.length);
        redrawMehndiCanvas();
        playChime('stamp');
      }
    },
    [
      studioMode,
      toStagePoint,
      mehndiTool,
      mehndiColor,
      mehndiBrushSize,
      redrawMehndiCanvas,
      playChime,
    ]
  );

  const handleMehndiPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (
        studioMode !== 'mehndi' ||
        activeDrawPointerIdRef.current !== e.pointerId ||
        !activeStrokeRef.current
      ) {
        return;
      }
      const pt = toStagePoint(e.clientX, e.clientY);
      if (!pt) return;
      const pts = activeStrokeRef.current.points;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.2) {
        pts.push(pt);
        redrawMehndiCanvas();
      }
    },
    [studioMode, toStagePoint, redrawMehndiCanvas]
  );

  const finishActiveStroke = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (
        activeDrawPointerIdRef.current !== e.pointerId ||
        !activeStrokeRef.current
      ) {
        return;
      }
      mehndiActionsRef.current.push(activeStrokeRef.current);
      activeStrokeRef.current = null;
      activeDrawPointerIdRef.current = null;
      setMehndiActionCount(mehndiActionsRef.current.length);
      redrawMehndiCanvas();
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    },
    [redrawMehndiCanvas]
  );

  const handleUndoMehndi = useCallback(() => {
    if (mehndiActionsRef.current.length === 0) return;
    mehndiActionsRef.current.pop();
    setMehndiActionCount(mehndiActionsRef.current.length);
    redrawMehndiCanvas();
    playChime('undo');
  }, [redrawMehndiCanvas, playChime]);

  const handleClearMehndi = useCallback(() => {
    mehndiActionsRef.current = [];
    activeStrokeRef.current = null;
    setMehndiActionCount(0);
    redrawMehndiCanvas();
    playChime('undo');
  }, [redrawMehndiCanvas, playChime]);

  const handleSelectCharacter = useCallback(
    (next: CharacterKind) => {
      setCharacter(next);
      if (next === 'gudda') {
        setEquippedTop((prev) =>
          prev.shape === 'frock' ? { ...prev, shape: 'kurta' } : prev
        );
        setEquippedBottom((prev) =>
          prev.shape === 'long_skirt' || prev.shape === 'pleated_skirt'
            ? { ...prev, shape: 'pyjama' }
            : prev
        );
      } else {
        setEquippedTop((prev) =>
          prev.shape === 'shirt' ? { ...prev, shape: 'frock' } : prev
        );
      }
      playChime('equip');
    },
    [playChime]
  );

  const handleResetAll = useCallback(() => {
    setCharacter('gudiya');
    setColorByTab({
      tops: 'hot_pink',
      bottoms: 'sky_blue',
      headwear: 'gold',
      grooming: 'turquoise',
      toys: 'coral',
    });
    setEquippedTop({ shape: 'frock', pattern: 'floral', colorId: 'hot_pink' });
    setEquippedBottom({ shape: 'pyjama', pattern: 'plain', colorId: 'sky_blue' });
    setPlacedProps([
      {
        key: 'headwear:hairbow:plain',
        category: 'headwear',
        shape: 'hairbow',
        pattern: 'plain',
        label: 'Hair Bow',
        colorId: 'hot_pink',
        x: 144,
        y: 66,
      },
      {
        key: 'toys:butterfly:plain',
        category: 'toys',
        shape: 'butterfly',
        pattern: 'plain',
        label: 'Titli',
        colorId: 'lilac',
        x: 248,
        y: 126,
      },
    ]);
    mehndiActionsRef.current = [];
    activeStrokeRef.current = null;
    setMehndiActionCount(0);
    redrawMehndiCanvas();
    playChime('undo');
  }, [redrawMehndiCanvas, playChime]);

  const topSwatch = useMemo(() => getSwatch(equippedTop.colorId), [equippedTop.colorId]);
  const bottomSwatch = useMemo(
    () => getSwatch(equippedBottom.colorId),
    [equippedBottom.colorId]
  );
  const topFill = useMemo(
    () => getFillValue(equippedTop.colorId, 'stage'),
    [equippedTop.colorId]
  );
  const bottomFill = useMemo(
    () => getFillValue(equippedBottom.colorId, 'stage'),
    [equippedBottom.colorId]
  );

  const activeShelfColorId = colorByTab[wardrobeTab];
  const activeCatalog = CATALOG_BY_TAB[wardrobeTab];
  const equippedPropKeySet = useMemo(
    () => new Set(placedProps.map((p) => p.key)),
    [placedProps]
  );

  const stageTransformStyle = useMemo<React.CSSProperties>(() => {
    if (studioMode !== 'mehndi') {
      return { transform: 'scale(1) translate(0%, 0%)', transformOrigin: '50% 56%' };
    }
    if (mehndiZoom === 'left') {
      return { transform: 'scale(2.1) translate(25%, -4%)', transformOrigin: '50% 58%' };
    }
    if (mehndiZoom === 'right') {
      return { transform: 'scale(2.1) translate(-25%, -4%)', transformOrigin: '50% 58%' };
    }
    return { transform: 'scale(1.48) translate(0%, -4%)', transformOrigin: '50% 58%' };
  }, [studioMode, mehndiZoom]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Kids Dress-Up & Mehndi Studio"
      className="fixed inset-0 z-[70] bg-[#FAFBF9] flex flex-col overflow-hidden select-none"
    >
      {/* Top Action Header */}
      <header className="px-3 sm:px-5 pb-2 pt-safe-header bg-white border-b border-[#E2EBE4] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleClose}
            className="min-h-[44px] px-3 sm:px-4 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-xs active:scale-95 transition-all shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Exit / Bahar Niklein</span>
          </button>

          <div className="hidden xs:flex flex-col min-w-0 pl-1">
            <h1 className="font-serif text-sm sm:text-base font-semibold text-[#0F2419] truncate">
              Kids Dress-Up &amp; Mehndi
            </h1>
            <p className="text-[11px] text-[#4A6355] truncate">
              340+ Styles · 40 Colors · Finger Mehndi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsMuted((v) => !v)}
            aria-label={isMuted ? 'Unmute studio sounds' : 'Mute studio sounds'}
            className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              isMuted
                ? 'border-[#E2EBE4] bg-[#F2F6F3] text-[#4A6355]'
                : 'border-[#15803D]/25 bg-[#F2F6F3] text-[#14532D]'
            }`}
          >
            {isMuted ? (
              <VolumeX className="w-4 h-4 shrink-0" />
            ) : (
              <Volume2 className="w-4 h-4 shrink-0" />
            )}
            <span className="hidden sm:inline">{isMuted ? 'Muted' : 'Sound'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetAll}
            className="min-h-[44px] px-3 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-4 h-4 text-[#15803D] shrink-0" />
            <span className="hidden sm:inline">Reset All</span>
          </button>
        </div>
      </header>

      {/* Character & Studio Mode Bar */}
      <div className="px-3 sm:px-5 py-1.5 bg-[#F2F6F3] border-b border-[#E2EBE4] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="inline-flex rounded-xl bg-white border border-[#E2EBE4] p-1 gap-1">
          <button
            type="button"
            onClick={() => handleSelectCharacter('gudiya')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
              character === 'gudiya'
                ? 'bg-[#EC4899] text-white shadow-2xs'
                : 'text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            Gudiya (Girl)
          </button>
          <button
            type="button"
            onClick={() => handleSelectCharacter('gudda')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
              character === 'gudda'
                ? 'bg-[#0EA5E9] text-white shadow-2xs'
                : 'text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            Gudda (Boy)
          </button>
        </div>

        <div className="inline-flex rounded-xl bg-white border border-[#E2EBE4] p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setStudioMode('dressup');
              playChime('equip');
            }}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              studioMode === 'dressup'
                ? 'bg-[#15803D] text-white shadow-2xs'
                : 'text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            <Shirt className="w-3.5 h-3.5 shrink-0" />
            <span>Dress-Up</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setStudioMode('mehndi');
              playChime('stamp');
            }}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              studioMode === 'mehndi'
                ? 'bg-[#7C2D12] text-white shadow-2xs'
                : 'text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            <Hand className="w-3.5 h-3.5 shrink-0" />
            <span>Mehndi</span>
          </button>
        </div>
      </div>

      {/* Main Character Stage */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-gradient-to-b from-[#EEF5F0] via-[#FAFBF9] to-[#E6F0EA] p-1.5 sm:p-3">
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 pointer-events-none px-3 py-1 rounded-full bg-white/90 border border-[#E2EBE4] shadow-2xs text-[11px] font-medium text-[#14532D] whitespace-nowrap">
          {trayDrag?.isDragging
            ? trayDrag.overTarget
              ? `Drop onto ${character === 'gudiya' ? 'Gudiya' : 'Gudda'}!`
              : 'Drag up onto the character!'
            : activeDragPropKey
              ? isOverRemoveZone
                ? 'Release below to remove item!'
                : 'Move freely · Drag down to shelf to remove'
              : studioMode === 'dressup'
                ? 'Swipe shelf · Drag up or tap · Drag props down to remove'
                : mehndiTool === 'brush'
                  ? 'Draw henna with your finger on the hands!'
                  : 'Tap hands to place a Mehndi stamp!'}
        </div>

        {studioMode === 'mehndi' && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1 rounded-xl bg-white/95 border border-[#E2EBE4] shadow-sm p-1">
            {(
              [
                { id: 'both', label: 'Both Hands' },
                { id: 'left', label: 'Left Hand' },
                { id: 'right', label: 'Right Hand' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMehndiZoom(opt.id)}
                className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  mehndiZoom === opt.id
                    ? 'bg-[#7C2D12] text-white'
                    : 'text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Aspect-Locked Stage Frame */}
        <div
          style={stageTransformStyle}
          className={`relative h-full max-h-[520px] aspect-[3/4] max-w-full transition-transform duration-200 ease-out ${
            snapPulse ? 'scale-[1.035]' : ''
          }`}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="w-full h-full drop-shadow-sm touch-none"
            aria-label={character === 'gudiya' ? 'Gudiya character' : 'Gudda character'}
          >
            <defs>
              <linearGradient id="stageArchGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#E6F2EB" stopOpacity="0.85" />
              </linearGradient>
              <linearGradient id="skinGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FAD2B4" />
                <stop offset="100%" stopColor="#EEBA94" />
              </linearGradient>
              <linearGradient id="rainbowGrad_stage" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#F43F5E" />
                <stop offset="28%" stopColor="#F59E0B" />
                <stop offset="55%" stopColor="#10B981" />
                <stop offset="80%" stopColor="#3B82F6" />
                <stop offset="100%" stopColor="#8B5CF6" />
              </linearGradient>
            </defs>

            {/* Studio Arch & Floor */}
            <path
              d="M46 446 V176 A134 134 0 0 1 314 176 V446 Z"
              fill="url(#stageArchGrad)"
              stroke="#D5E5DA"
              strokeWidth="2.5"
            />
            <ellipse cx="180" cy="446" rx="74" ry="12" fill="#B7CEC0" opacity="0.45" />

            {/* Back Hair for Gudiya */}
            {character === 'gudiya' && (
              <g>
                <path d="M132 104 Q118 142 128 176 Q142 182 148 164 L152 125 Z" fill="#2C1D1A" />
                <path d="M228 104 Q242 142 232 176 Q218 182 212 164 L208 125 Z" fill="#2C1D1A" />
                <circle cx="132" cy="140" r="5" fill="#F472B6" />
                <circle cx="228" cy="140" r="5" fill="#F472B6" />
              </g>
            )}

            {/* Arms & Open Palms */}
            <g>
              <path d="M134 174 Q102 218 82 268" stroke="url(#skinGrad)" strokeWidth="20" strokeLinecap="round" fill="none" />
              <g transform="translate(76, 282) rotate(-18)">
                <ellipse cx="0" cy="4" rx="15" ry="18" fill="#F5C39D" />
                <rect x="-15" y="-18" width="6" height="17" rx="3" fill="#F5C39D" />
                <rect x="-7" y="-23" width="6" height="21" rx="3" fill="#F5C39D" />
                <rect x="1" y="-24" width="6" height="21" rx="3" fill="#F5C39D" />
                <rect x="9" y="-19" width="6" height="17" rx="3" fill="#F5C39D" />
                <rect x="12" y="-4" width="13" height="6" rx="3" transform="rotate(28 12 -4)" fill="#F5C39D" />
              </g>

              <path d="M226 174 Q258 218 278 268" stroke="url(#skinGrad)" strokeWidth="20" strokeLinecap="round" fill="none" />
              <g transform="translate(284, 282) rotate(18)">
                <ellipse cx="0" cy="4" rx="15" ry="18" fill="#F5C39D" />
                <rect x="-15" y="-19" width="6" height="17" rx="3" fill="#F5C39D" />
                <rect x="-7" y="-24" width="6" height="21" rx="3" fill="#F5C39D" />
                <rect x="1" y="-23" width="6" height="21" rx="3" fill="#F5C39D" />
                <rect x="9" y="-18" width="6" height="17" rx="3" fill="#F5C39D" />
                <rect x="-25" y="-4" width="13" height="6" rx="3" transform="rotate(-28 -12 -4)" fill="#F5C39D" />
              </g>

              {studioMode === 'mehndi' && (
                <g opacity="0.55">
                  <ellipse cx="78" cy="275" rx="34" ry="42" transform="rotate(-18 78 275)" fill="none" stroke="#8C3216" strokeWidth="1.6" strokeDasharray="4 4" />
                  <ellipse cx="282" cy="275" rx="34" ry="42" transform="rotate(18 282 275)" fill="none" stroke="#8C3216" strokeWidth="1.6" strokeDasharray="4 4" />
                </g>
              )}
            </g>

            {/* Legs & Shoes */}
            <g>
              <rect x="148" y="286" width="24" height="132" rx="10" fill="#F3BF99" />
              <rect x="188" y="286" width="24" height="132" rx="10" fill="#F3BF99" />
              <path d="M142 422 Q160 412 174 422 L175 438 Q156 443 136 436 Z" fill={character === 'gudiya' ? '#BE185D' : '#1E3A8A'} />
              <path d="M186 422 Q200 412 218 422 L224 436 Q204 443 185 438 Z" fill={character === 'gudiya' ? '#BE185D' : '#1E3A8A'} />
            </g>

            {/* Neck & Base Torso */}
            <rect x="169" y="142" width="22" height="26" rx="10" fill="#EEBA94" />
            <rect x="136" y="164" width="88" height="114" rx="22" fill="#E5EFE8" />

            {/* BOTTOMS LAYER */}
            {(equippedBottom.shape === 'pants' ||
              equippedBottom.shape === 'jeans' ||
              equippedBottom.shape === 'pyjama' ||
              equippedBottom.shape === 'salwar') && (
              <g>
                <path
                  d={
                    equippedBottom.shape === 'salwar'
                      ? 'M133 264 H227 L232 374 L216 422 H186 L180 318 L174 422 H144 L128 374 Z'
                      : 'M137 264 H223 L219 422 H186 L180 318 L174 422 H141 Z'
                  }
                  fill={bottomFill}
                  stroke={bottomSwatch.dark}
                  strokeWidth="1.6"
                />
                <rect x="137" y="264" width="86" height="12" rx="4" fill={bottomSwatch.dark} />
                {equippedBottom.shape === 'jeans' && (
                  <g>
                    <path d="M142 280 Q154 292 162 278" fill="none" stroke="#FDE68A" strokeWidth="1.4" />
                    <path d="M218 280 Q206 292 198 278" fill="none" stroke="#FDE68A" strokeWidth="1.4" />
                  </g>
                )}
                <PatternOverlay pattern={equippedBottom.pattern} cx={157} cy={355} spreadX={11} spreadY={34} accent={bottomSwatch.accent} />
                <PatternOverlay pattern={equippedBottom.pattern} cx={203} cy={355} spreadX={11} spreadY={34} accent={bottomSwatch.accent} />
              </g>
            )}

            {equippedBottom.shape === 'shorts' && (
              <g>
                <path
                  d="M137 264 H223 L227 354 H185 L180 315 L175 354 H133 Z"
                  fill={bottomFill}
                  stroke={bottomSwatch.dark}
                  strokeWidth="1.6"
                />
                <rect x="137" y="264" width="86" height="11" rx="4" fill={bottomSwatch.dark} />
                <PatternOverlay pattern={equippedBottom.pattern} cx={156} cy={318} spreadX={12} spreadY={18} accent={bottomSwatch.accent} />
                <PatternOverlay pattern={equippedBottom.pattern} cx={204} cy={318} spreadX={12} spreadY={18} accent={bottomSwatch.accent} />
              </g>
            )}

            {(equippedBottom.shape === 'long_skirt' || equippedBottom.shape === 'pleated_skirt') && (
              <g>
                <rect x="148" y="340" width="22" height="80" rx="8" fill="#FAFBF9" stroke="#D1DBD4" strokeWidth="1.2" />
                <rect x="190" y="340" width="22" height="80" rx="8" fill="#FAFBF9" stroke="#D1DBD4" strokeWidth="1.2" />
                <path
                  d={
                    equippedBottom.shape === 'long_skirt'
                      ? 'M138 264 H222 L254 412 Q180 426 106 412 Z'
                      : 'M138 264 H222 L248 378 Q180 390 112 378 Z'
                  }
                  fill={bottomFill}
                  stroke={bottomSwatch.dark}
                  strokeWidth="1.6"
                />
                {equippedBottom.shape === 'pleated_skirt' && (
                  <g stroke={bottomSwatch.dark} strokeWidth="1.2" opacity="0.55">
                    <line x1="156" y1="274" x2="140" y2="380" />
                    <line x1="180" y1="274" x2="180" y2="383" />
                    <line x1="204" y1="274" x2="220" y2="380" />
                  </g>
                )}
                <PatternOverlay pattern={equippedBottom.pattern} cx={180} cy={340} spreadX={34} spreadY={26} accent={bottomSwatch.accent} />
              </g>
            )}

            {equippedBottom.shape === 'dungaree' && (
              <g>
                <path d="M137 264 H223 L219 422 H186 L180 318 L174 422 H141 Z" fill={bottomFill} stroke={bottomSwatch.dark} strokeWidth="1.6" />
                <rect x="145" y="196" width="70" height="72" rx="8" fill={bottomFill} stroke={bottomSwatch.dark} strokeWidth="1.5" />
                <rect x="148" y="164" width="12" height="36" rx="4" fill={bottomFill} stroke={bottomSwatch.dark} strokeWidth="1.3" />
                <rect x="200" y="164" width="12" height="36" rx="4" fill={bottomFill} stroke={bottomSwatch.dark} strokeWidth="1.3" />
                <circle cx="154" cy="202" r="3" fill="#FDE68A" />
                <circle cx="206" cy="202" r="3" fill="#FDE68A" />
                <PatternOverlay pattern={equippedBottom.pattern} cx={180} cy={236} spreadX={20} spreadY={18} accent={bottomSwatch.accent} />
              </g>
            )}

            {/* TOPS & APRONS LAYER */}
            {(equippedTop.shape === 'tshirt' ||
              equippedTop.shape === 'uniform' ||
              equippedTop.shape === 'jersey') && (
              <g>
                <path d="M138 164 L106 196 L124 214 L144 196 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.4" />
                <path d="M222 164 L254 196 L236 214 L216 196 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.4" />
                <path d="M138 164 Q180 176 222 164 L225 276 Q180 282 135 276 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                {equippedTop.shape === 'uniform' && (
                  <g>
                    <polygon points="164,162 180,178 158,172" fill="#FFFFFF" stroke={topSwatch.dark} strokeWidth="1.1" />
                    <polygon points="196,162 180,178 202,172" fill="#FFFFFF" stroke={topSwatch.dark} strokeWidth="1.1" />
                    <polygon points="177,178 183,178 185,222 180,229 175,222" fill="#DC2626" />
                  </g>
                )}
                {equippedTop.shape === 'jersey' && (
                  <text x="180" y="232" textAnchor="middle" fill={topSwatch.accent} fontSize="26" fontWeight="bold" fontFamily="sans-serif">
                    7
                  </text>
                )}
                <PatternOverlay pattern={equippedTop.pattern} cx={180} cy={220} spreadX={28} spreadY={30} accent={topSwatch.accent} />
              </g>
            )}

            {equippedTop.shape === 'frock' && (
              <g>
                <path d="M138 164 Q108 184 110 212 L132 214 L144 192 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                <path d="M222 164 Q252 184 250 212 L228 214 L216 192 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                <path d="M140 164 Q180 174 220 164 L224 236 L262 346 Q180 364 98 346 L136 236 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.6" />
                <rect x="135" y="232" width="90" height="10" rx="4" fill={topSwatch.accent} stroke={topSwatch.dark} strokeWidth="1.2" />
                <PatternOverlay pattern={equippedTop.pattern} cx={180} cy={292} spreadX={42} spreadY={26} accent={topSwatch.accent} />
              </g>
            )}

            {equippedTop.shape === 'apron' && (
              <g>
                {/* Modest white tee under apron */}
                <path d="M138 164 L106 196 L124 214 L144 196 V276 H216 V196 L236 214 L254 196 L222 164 Z" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
                {/* Kitchen/Art Apron */}
                <path d="M156 164 Q180 142 204 164" fill="none" stroke={topSwatch.dark} strokeWidth="3.5" />
                <path d="M148 176 H212 L216 232 L236 332 Q180 342 124 332 L144 232 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.6" />
                <rect x="158" y="254" width="44" height="32" rx="6" fill={topSwatch.accent} stroke={topSwatch.dark} strokeWidth="1.2" />
                <PatternOverlay pattern={equippedTop.pattern} cx={180} cy={214} spreadX={22} spreadY={20} accent={topSwatch.accent} />
              </g>
            )}

            {(equippedTop.shape === 'shirt' || equippedTop.shape === 'jacket') && (
              <g>
                <path d="M138 164 L100 206 L118 222 L144 196 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                <path d="M222 164 L260 206 L242 222 L216 196 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                <path d="M138 164 H222 L226 276 H134 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                <line x1="180" y1="176" x2="180" y2="275" stroke={topSwatch.dark} strokeWidth="1.8" />
                {[192, 212, 232, 252].map((by) => (
                  <circle key={by} cx="180" cy={by} r="2.3" fill={topSwatch.accent} />
                ))}
                <PatternOverlay pattern={equippedTop.pattern} cx={158} cy={220} spreadX={12} spreadY={28} accent={topSwatch.accent} />
                <PatternOverlay pattern={equippedTop.pattern} cx={202} cy={220} spreadX={12} spreadY={28} accent={topSwatch.accent} />
              </g>
            )}

            {equippedTop.shape === 'kurta' && (
              <g>
                <path d="M138 164 L96 212 L116 226 L144 196 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                <path d="M222 164 L264 212 L244 226 L216 196 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                <path d="M138 164 H222 L236 330 Q180 338 124 330 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.6" />
                <rect x="173" y="164" width="14" height="58" rx="4" fill="#FDE68A" stroke="#B45309" strokeWidth="1.2" />
                <line x1="128" y1="318" x2="232" y2="318" stroke="#FDE68A" strokeWidth="3" />
                <PatternOverlay pattern={equippedTop.pattern} cx={180} cy={262} spreadX={32} spreadY={24} accent={topSwatch.accent} />
              </g>
            )}

            {(equippedTop.shape === 'hoodie' || equippedTop.shape === 'sweater') && (
              <g>
                <path d="M138 164 L96 210 L114 224 L144 196 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                <path d="M222 164 L264 210 L246 224 L216 196 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.5" />
                <path d="M136 164 H224 L228 276 H132 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.6" />
                {equippedTop.shape === 'hoodie' && (
                  <path d="M150 164 Q180 144 210 164 Q180 184 150 164 Z" fill={topSwatch.dark} opacity="0.3" />
                )}
                <rect x="132" y="264" width="96" height="12" rx="4" fill={topSwatch.dark} opacity="0.45" />
                <PatternOverlay pattern={equippedTop.pattern} cx={180} cy={220} spreadX={28} spreadY={28} accent={topSwatch.accent} />
              </g>
            )}

            {equippedTop.shape === 'waistcoat' && (
              <g>
                <path d="M138 164 L100 206 L118 222 L144 196 V276 H216 V196 L242 222 L260 206 L222 164 Z" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
                <path d="M138 164 H168 L180 208 L192 164 H222 L224 274 H136 Z" fill={topFill} stroke={topSwatch.dark} strokeWidth="1.6" />
                <line x1="180" y1="208" x2="180" y2="274" stroke={topSwatch.dark} strokeWidth="1.5" />
                <PatternOverlay pattern={equippedTop.pattern} cx={158} cy={236} spreadX={12} spreadY={18} accent={topSwatch.accent} />
                <PatternOverlay pattern={equippedTop.pattern} cx={202} cy={236} spreadX={12} spreadY={18} accent={topSwatch.accent} />
              </g>
            )}

            {/* HEAD & FACE */}
            <g>
              <circle cx="139" cy="108" r="8" fill="#EEBA94" />
              <circle cx="221" cy="108" r="8" fill="#EEBA94" />
              <ellipse cx="180" cy="106" rx="40" ry="44" fill="url(#skinGrad)" />
              <ellipse cx="155" cy="116" rx="7" ry="4" fill="#F4A59F" opacity="0.65" />
              <ellipse cx="205" cy="116" rx="7" ry="4" fill="#F4A59F" opacity="0.65" />
              <circle cx="164" cy="103" r="4.6" fill="#1F2937" />
              <circle cx="196" cy="103" r="4.6" fill="#1F2937" />
              <circle cx="165.6" cy="101.4" r="1.6" fill="#FFFFFF" />
              <circle cx="197.6" cy="101.4" r="1.6" fill="#FFFFFF" />
              <path d="M156 93 Q164 89 172 93" fill="none" stroke="#3B251E" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M188 93 Q196 89 204 93" fill="none" stroke="#3B251E" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M178 109 Q180 113 182 109" fill="none" stroke="#C98963" strokeWidth="1.6" strokeLinecap="round" />
              <path d="M167 123 Q180 135 193 123" fill="none" stroke="#9A3412" strokeWidth="2.4" strokeLinecap="round" />

              {character === 'gudiya' ? (
                <path d="M138 102 Q140 58 180 58 Q220 58 222 102 Q204 78 180 84 Q156 78 138 102 Z" fill="#2C1D1A" />
              ) : (
                <path d="M139 98 Q140 57 180 57 Q220 57 221 98 Q206 76 184 78 Q158 72 139 98 Z" fill="#2C1D1A" />
              )}
            </g>

            {/* ALL PLACED & DRAGGABLE PROPS (Headwear, Grooming, Toys) */}
            {placedProps.map((prop) => {
              const sw = getSwatch(prop.colorId);
              const propFill = getFillValue(prop.colorId, 'stage');
              const isDraggingThis = activeDragPropKey === prop.key;
              return (
                <g
                  key={prop.key}
                  transform={`translate(${prop.x}, ${prop.y})`}
                  onPointerDown={(e) => handlePropPointerDown(prop, e)}
                  onPointerMove={handlePropPointerMove}
                  onPointerUp={handlePropPointerUp}
                  onPointerCancel={handlePropPointerUp}
                  opacity={isDraggingThis && isOverRemoveZone ? 0.55 : 1}
                  className={
                    studioMode === 'dressup'
                      ? 'cursor-grab active:cursor-grabbing'
                      : 'pointer-events-none'
                  }
                >
                  {isDraggingThis && (
                    <circle
                      cx="0"
                      cy="0"
                      r="27"
                      fill="none"
                      stroke={isOverRemoveZone ? '#DC2626' : '#15803D'}
                      strokeWidth="2"
                      strokeDasharray="4 4"
                    />
                  )}
                  <PropVectorArtwork
                    category={prop.category}
                    shape={prop.shape}
                    pattern={prop.pattern}
                    fill={propFill}
                    dark={sw.dark}
                    accent={sw.accent}
                  />
                </g>
              );
            })}

            {/* Drop-Zone Target Highlights During Drag-From-Shelf */}
            {trayDrag?.isDragging && trayDrag.overTarget === 'character' && (
              <rect
                x="110"
                y="156"
                width="140"
                height="276"
                rx="32"
                fill="#15803D"
                fillOpacity="0.08"
                stroke="#15803D"
                strokeWidth="2.5"
                strokeDasharray="7 5"
                className="pointer-events-none"
              />
            )}
            {trayDrag?.isDragging && trayDrag.overTarget === 'head' && (
              <ellipse
                cx="180"
                cy="100"
                rx="66"
                ry="68"
                fill="#EC4899"
                fillOpacity="0.08"
                stroke="#15803D"
                strokeWidth="2.5"
                strokeDasharray="6 5"
                className="pointer-events-none"
              />
            )}
            {trayDrag?.isDragging && trayDrag.overTarget === 'hands' && (
              <g className="pointer-events-none">
                <circle cx="76" cy="280" r="36" fill="#15803D" fillOpacity="0.1" stroke="#15803D" strokeWidth="2.5" strokeDasharray="6 4" />
                <circle cx="284" cy="280" r="36" fill="#15803D" fillOpacity="0.1" stroke="#15803D" strokeWidth="2.5" strokeDasharray="6 4" />
              </g>
            )}
          </svg>

          {/* Aligned Finger Mehndi Canvas */}
          <canvas
            ref={mehndiCanvasRef}
            onPointerDown={handleMehndiPointerDown}
            onPointerMove={handleMehndiPointerMove}
            onPointerUp={finishActiveStroke}
            onPointerCancel={finishActiveStroke}
            className={`absolute inset-0 w-full h-full touch-none ${
              studioMode === 'mehndi'
                ? 'pointer-events-auto cursor-crosshair'
                : 'pointer-events-none'
            }`}
          />
        </div>
      </div>

      {/* Bottom Interactive Dock (5 Swipeable Categories + 40-Color Strip + Drag-Down-to-Remove Zone) */}
      <footer
        ref={footerDockRef}
        className="relative bg-white border-t border-[#E2EBE4] px-2.5 sm:px-5 py-2 space-y-2 shrink-0"
      >
        {/* Drag-Down-to-Remove Overlay When Dragging Placed Prop */}
        {activeDragPropKey && (
          <div
            className={`absolute inset-0 z-30 flex items-center justify-center gap-2 rounded-t-2xl border-t-2 transition-colors pointer-events-none ${
              isOverRemoveZone
                ? 'bg-red-600/92 border-red-700 text-white'
                : 'bg-red-50/88 border-red-300 text-red-800'
            }`}
          >
            <Trash2 className="w-5 h-5 shrink-0" />
            <span className="text-sm font-bold">
              {isOverRemoveZone
                ? 'Release to Remove Item!'
                : 'Drop below to remove'}
            </span>
          </div>
        )}

        {studioMode === 'dressup' ? (
          <>
            {/* 5 Category Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'tops', label: 'Tops & Aprons' },
                  { id: 'bottoms', label: 'Bottoms' },
                  { id: 'headwear', label: 'Chashma & Headwear' },
                  { id: 'grooming', label: 'Grooming & Care' },
                  { id: 'toys', label: 'Toys & Props' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setWardrobeTab(tab.id);
                    playChime('pop');
                  }}
                  className={`min-h-[36px] px-3 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors ${
                    wardrobeTab === tab.id
                      ? 'bg-[#15803D] text-white'
                      : 'bg-[#F2F6F3] text-[#4A6355] hover:text-[#0F2419]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* 40-Color Universal Swatch Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-[#4A6355] shrink-0 pr-1">
                40 Colors:
              </span>
              {UNIVERSAL_COLORS.map((sw) => {
                const selected = activeShelfColorId === sw.id;
                return (
                  <button
                    key={sw.id}
                    type="button"
                    title={sw.label}
                    aria-label={`Select color ${sw.label}`}
                    onClick={() => handleSelectColorSwatch(sw.id)}
                    style={{
                      background: sw.swatchCss || sw.hex,
                    }}
                    className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full border-2 shrink-0 transition-transform ${
                      selected
                        ? 'border-[#0F2419] scale-115 ring-2 ring-[#15803D]/50'
                        : 'border-[#E2EBE4] shadow-2xs'
                    }`}
                  />
                );
              })}
            </div>

            {/* Horizontally Swipeable Visual SVG Thumbnail Shelf */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 touch-pan-x">
              {activeCatalog.map((item) => {
                const isActive =
                  item.category === 'tops'
                    ? equippedTop.shape === item.shape &&
                      equippedTop.pattern === item.pattern
                    : item.category === 'bottoms'
                      ? equippedBottom.shape === item.shape &&
                        equippedBottom.pattern === item.pattern
                      : equippedPropKeySet.has(item.key);

                return (
                  <button
                    key={item.key}
                    type="button"
                    onPointerDown={(e) => handleShelfCardPointerDown(item, e)}
                    onPointerMove={handleShelfCardPointerMove}
                    onPointerUp={handleShelfCardPointerUp}
                    onPointerCancel={handleShelfCardPointerCancel}
                    className={`min-w-[68px] min-h-[68px] w-[72px] px-1.5 py-1.5 rounded-2xl border-2 flex flex-col items-center justify-center gap-0.5 shrink-0 touch-pan-x select-none cursor-grab active:cursor-grabbing transition-colors ${
                      isActive
                        ? 'border-[#15803D] bg-[#E7F3EB] text-[#14532D] shadow-xs'
                        : 'border-[#E2EBE4] bg-[#FAFBF9] text-[#0F2419] hover:bg-[#F2F6F3]'
                    }`}
                  >
                    <WardrobeItemThumbnailSvg
                      item={item}
                      colorId={activeShelfColorId}
                      className="w-10 h-10"
                    />
                    <span className="text-[9.5px] font-semibold leading-tight text-center w-full truncate">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          /* Mehndi Tool Controls */
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 overflow-x-auto pb-0.5">
              <div className="flex items-center gap-1.5">
                {MEHNDI_STAMP_OPTIONS.map((tool) => {
                  const active = mehndiTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        setMehndiTool(tool.id);
                        playChime('pop');
                      }}
                      className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                        active
                          ? 'border-[#7C2D12] bg-[#7C2D12] text-white'
                          : 'border-[#E2EBE4] bg-[#FAFBF9] text-[#0F2419] hover:bg-[#F2F6F3]'
                      }`}
                    >
                      {tool.id === 'brush' ? (
                        <Paintbrush className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Flower2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{tool.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={mehndiActionCount === 0}
                  onClick={handleUndoMehndi}
                  className="min-h-[38px] px-2.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] disabled:opacity-45 text-xs font-semibold text-[#0F2419] flex items-center gap-1"
                >
                  <Undo2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  disabled={mehndiActionCount === 0}
                  onClick={handleClearMehndi}
                  className="min-h-[38px] px-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-45 text-xs font-semibold text-red-700 flex items-center gap-1"
                >
                  <Eraser className="w-3.5 h-3.5 shrink-0" />
                  <span>Clear Hands</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-[#4A6355]">
                  Henna Shade:
                </span>
                {MEHNDI_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={c.label}
                    onClick={() => setMehndiColor(c.hex)}
                    style={{ backgroundColor: c.hex }}
                    className={`w-7 h-7 rounded-full border-2 transition-transform ${
                      mehndiColor === c.hex
                        ? 'border-[#0F2419] scale-110 ring-2 ring-[#7C2D12]/35'
                        : 'border-white shadow-xs'
                    }`}
                  />
                ))}
              </div>

              {mehndiTool === 'brush' && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-[#4A6355]">
                    Tip:
                  </span>
                  {MEHNDI_BRUSH_SIZES.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setMehndiBrushSize(b.size)}
                      className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                        mehndiBrushSize === b.size
                          ? 'border-[#7C2D12] bg-[#FEF2E8] text-[#6B2410]'
                          : 'border-[#E2EBE4] bg-white text-[#4A6355]'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </footer>

      {/* Floating SVG Drag Ghost Following Finger */}
      {trayDrag?.isDragging && (
        <div
          style={{
            left: trayDrag.clientX,
            top: trayDrag.clientY,
          }}
          className={`fixed z-[95] pointer-events-none -translate-x-1/2 -translate-y-1/2 rounded-2xl p-2 shadow-xl transition-transform duration-75 ${
            trayDrag.overTarget
              ? 'bg-[#E7F3EB]/95 border-2 border-[#15803D] scale-115'
              : 'bg-white/95 border-2 border-[#D4E2D7] scale-105'
          }`}
        >
          <WardrobeItemThumbnailSvg
            item={trayDrag.item}
            colorId={activeShelfColorId}
            className="w-16 h-16"
          />
        </div>
      )}
    </div>
  );
};
