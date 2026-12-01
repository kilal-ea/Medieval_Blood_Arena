import type {
  ArmorTier,
  BootStyle,
  CharacterArchetypeId,
  CharacterCustomization,
  GauntletStyle,
  HelmetStyle,
  HeraldryEmblem,
  WeaponType,
} from '../core/types';
import type { BeardStyle, FighterAppearance, HelmStyle } from './HumanoidMeshes';

export interface CharacterArchetypeSpec {
  id: CharacterArchetypeId;
  label: string;
  title: string;
  description: string;
  maxHealth: number;
  moveSpeedMult: number;
  staminaRegenMult: number;
  balanceResist: number;
  defaultWeapon: WeaponType;
  defaultOffhand: WeaponType | null;
  defaultCustomization: CharacterCustomization;
  beardStyle: BeardStyle;
}

export const CHARACTER_ARCHETYPES: Record<CharacterArchetypeId, CharacterArchetypeSpec> = {
  knight: {
    id: 'knight',
    label: 'Knight',
    title: 'Sworn Paladin',
    description: 'Balanced plate vanguard with strong armor discipline and versatile swordsmanship.',
    maxHealth: 108,
    moveSpeedMult: 0.99,
    staminaRegenMult: 1.0,
    balanceResist: 1.05,
    defaultWeapon: 'longsword',
    defaultOffhand: 'shield',
    beardStyle: 'stubble',
    defaultCustomization: {
      archetype: 'knight',
      helmetStyle: 'barbute',
      armorTier: 'heavy',
      gauntletStyle: 'plate',
      bootStyle: 'greaves',
      primaryColor: '#7f1d1d',
      secondaryColor: '#c89b3c',
      metalTint: '#c2c9d2',
      heraldryEmblem: 'cross',
    },
  },
  viking: {
    id: 'viking',
    label: 'Viking',
    title: 'Norse Raider',
    description: 'Fierce shield-wall warrior built for aggressive axe blows and relentless pressure.',
    maxHealth: 104,
    moveSpeedMult: 1.02,
    staminaRegenMult: 1.05,
    balanceResist: 1.02,
    defaultWeapon: 'battle_axe',
    defaultOffhand: 'shield',
    beardStyle: 'full',
    defaultCustomization: {
      archetype: 'viking',
      helmetStyle: 'viking_horned',
      armorTier: 'fur_plate',
      gauntletStyle: 'mail',
      bootStyle: 'fur',
      primaryColor: '#1e3a5f',
      secondaryColor: '#7c5c2b',
      metalTint: '#949ca6',
      heraldryEmblem: 'raven',
    },
  },
  heavy_warrior: {
    id: 'heavy_warrior',
    label: 'Heavy Warrior',
    title: 'Iron Juggernaut',
    description: 'Towering frontline bastion with maximum vitality and high knockback resistance.',
    maxHealth: 120,
    moveSpeedMult: 0.93,
    staminaRegenMult: 0.94,
    balanceResist: 1.15,
    defaultWeapon: 'war_hammer',
    defaultOffhand: 'heavy_shield',
    beardStyle: 'stubble',
    defaultCustomization: {
      archetype: 'heavy_warrior',
      helmetStyle: 'greathelm',
      armorTier: 'heavy',
      gauntletStyle: 'plate',
      bootStyle: 'greaves',
      primaryColor: '#2d2926',
      secondaryColor: '#9b752f',
      metalTint: '#87909c',
      heraldryEmblem: 'lion',
    },
  },
  duelist: {
    id: 'duelist',
    label: 'Duelist',
    title: 'Court Blade',
    description: 'Agile skirmisher with rapid footwork, quick stamina recovery, and sharp precision.',
    maxHealth: 94,
    moveSpeedMult: 1.08,
    staminaRegenMult: 1.12,
    balanceResist: 0.95,
    defaultWeapon: 'dual_daggers',
    defaultOffhand: null,
    beardStyle: 'goatee',
    defaultCustomization: {
      archetype: 'duelist',
      helmetStyle: 'sallet',
      armorTier: 'light',
      gauntletStyle: 'leather',
      bootStyle: 'leather',
      primaryColor: '#1f4d3b',
      secondaryColor: '#d4af5a',
      metalTint: '#cfd6df',
      heraldryEmblem: 'sun',
    },
  },
  barbarian: {
    id: 'barbarian',
    label: 'Barbarian',
    title: 'Highland Berserker',
    description: 'Untamed wildlander trading heavy plate for raw mobility and ferocious momentum.',
    maxHealth: 110,
    moveSpeedMult: 1.04,
    staminaRegenMult: 1.08,
    balanceResist: 1.03,
    defaultWeapon: 'greatsword',
    defaultOffhand: null,
    beardStyle: 'full',
    defaultCustomization: {
      archetype: 'barbarian',
      helmetStyle: 'crown_circlet',
      armorTier: 'fur_plate',
      gauntletStyle: 'leather',
      bootStyle: 'fur',
      primaryColor: '#5c1f16',
      secondaryColor: '#4e3620',
      metalTint: '#7a7e84',
      heraldryEmblem: 'wolf',
    },
  },
  mercenary: {
    id: 'mercenary',
    label: 'Mercenary',
    title: 'Veteran Sellsword',
    description: 'Battle-hardened polearm specialist balancing brigandine protection and reach.',
    maxHealth: 102,
    moveSpeedMult: 1.01,
    staminaRegenMult: 1.03,
    balanceResist: 1.0,
    defaultWeapon: 'halberd',
    defaultOffhand: null,
    beardStyle: 'stubble',
    defaultCustomization: {
      archetype: 'mercenary',
      helmetStyle: 'kettle',
      armorTier: 'brigandine',
      gauntletStyle: 'mail',
      bootStyle: 'leather',
      primaryColor: '#4f3822',
      secondaryColor: '#8d2424',
      metalTint: '#a6aeb8',
      heraldryEmblem: 'crown',
    },
  },
};

export const CHARACTER_ARCHETYPE_LIST: CharacterArchetypeSpec[] = [
  CHARACTER_ARCHETYPES.knight,
  CHARACTER_ARCHETYPES.viking,
  CHARACTER_ARCHETYPES.heavy_warrior,
  CHARACTER_ARCHETYPES.duelist,
  CHARACTER_ARCHETYPES.barbarian,
  CHARACTER_ARCHETYPES.mercenary,
];

export const HELMET_OPTIONS: Array<{ id: HelmetStyle; label: string }> = [
  { id: 'barbute', label: 'Barbute' },
  { id: 'spangenhelm', label: 'Spangenhelm' },
  { id: 'sallet', label: 'Gothic Sallet' },
  { id: 'kettle', label: 'Kettle Hat' },
  { id: 'viking_horned', label: 'Horned Helm' },
  { id: 'greathelm', label: 'Greathelm' },
  { id: 'crown_circlet', label: 'War Circlet' },
  { id: 'none', label: 'Unhelmeted' },
];

export const ARMOR_TIER_OPTIONS: Array<{ id: ArmorTier; label: string }> = [
  { id: 'light', label: 'Light Gambeson' },
  { id: 'medium', label: 'Mail Hauberk' },
  { id: 'brigandine', label: 'Brigandine' },
  { id: 'fur_plate', label: 'Fur & Iron' },
  { id: 'heavy', label: 'Full Plate' },
];

export const GAUNTLET_OPTIONS: Array<{ id: GauntletStyle; label: string }> = [
  { id: 'leather', label: 'Leather Wraps' },
  { id: 'mail', label: 'Chain Gauntlets' },
  { id: 'plate', label: 'Steel Gauntlets' },
];

export const BOOT_OPTIONS: Array<{ id: BootStyle; label: string }> = [
  { id: 'leather', label: 'Leather Boots' },
  { id: 'fur', label: 'Fur-Lined Boots' },
  { id: 'greaves', label: 'Iron Greaves' },
];

export const HERALDRY_OPTIONS: Array<{ id: HeraldryEmblem; label: string }> = [
  { id: 'cross', label: 'Templar Cross' },
  { id: 'lion', label: 'Lion Crest' },
  { id: 'raven', label: 'Raven Crest' },
  { id: 'wolf', label: 'Wolf Fang' },
  { id: 'crown', label: 'Sovereign Crown' },
  { id: 'sun', label: 'Sunburst' },
  { id: 'none', label: 'None' },
];

export const COLOR_SWATCHES = [
  '#7f1d1d',
  '#1e3a5f',
  '#1f4d3b',
  '#5c1f16',
  '#4f3822',
  '#4c1d52',
  '#2d2926',
  '#c89b3c',
  '#8c7a5b',
  '#d4d4d8',
];

export const METAL_TINT_SWATCHES = [
  { id: '#c2c9d2', label: 'Bright Steel' },
  { id: '#949ca6', label: 'Tempered Iron' },
  { id: '#596069', label: 'Blackened Steel' },
  { id: '#b39558', label: 'Gilded Bronze' },
];

export function parseHexColor(hex: string | undefined, fallback: number): number {
  if (!hex || typeof hex !== 'string') return fallback;
  const normalized = hex.trim().replace('#', '');
  const parsed = Number.parseInt(normalized, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function getDefaultCustomization(archetype: CharacterArchetypeId = 'knight'): CharacterCustomization {
  return { ...CHARACTER_ARCHETYPES[archetype].defaultCustomization };
}

export function customizationToAppearance(
  custom: CharacterCustomization,
  overridePrimaryHex?: number,
): FighterAppearance {
  const arch = CHARACTER_ARCHETYPES[custom.archetype] ?? CHARACTER_ARCHETYPES.knight;
  const armorTierMapped: 'light' | 'medium' | 'heavy' =
    custom.armorTier === 'heavy'
      ? 'heavy'
      : custom.armorTier === 'light'
        ? 'light'
        : 'medium';

  const helmMapped: HelmStyle =
    custom.helmetStyle === 'none' || custom.helmetStyle === 'crown_circlet'
      ? 'open'
      : custom.helmetStyle;

  return {
    tunicColor: overridePrimaryHex ?? parseHexColor(custom.primaryColor, 0x7f1d1d),
    secondaryColor: parseHexColor(custom.secondaryColor, 0xc89b3c),
    metalTint: parseHexColor(custom.metalTint, 0xb8c0c8),
    armorTier: armorTierMapped,
    armorStyle: custom.armorTier,
    helmStyle: helmMapped,
    gauntletStyle: custom.gauntletStyle,
    bootStyle: custom.bootStyle,
    heraldryEmblem: custom.heraldryEmblem,
    beardStyle: arch.beardStyle,
  };
}
