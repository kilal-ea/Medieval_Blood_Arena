import * as THREE from 'three';
import type {
  AiDifficulty,
  ArenaId,
  CharacterArchetypeId,
  GameModeId,
  MatchLaunchConfig,
  QualityPreset,
  WeaponType,
} from '../core/types';
import type { AIConfig } from '../ai/FighterAI';
import {
  CHARACTER_ARCHETYPES,
  CHARACTER_ARCHETYPE_LIST,
  customizationToAppearance,
} from '../humanoid/CharacterCatalog';
import type { FighterAppearance } from '../humanoid/HumanoidMeshes';
import { WEAPON_CATALOG } from '../weapons/WeaponCatalog';
import { generateArenaSpawns, type ArenaKind } from '../environments/ArenaBuilder';

export interface OpponentLoadout {
  name: string;
  teamId?: number;
  archetype?: CharacterArchetypeId;
  rightWeapon: WeaponType;
  leftWeapon: WeaponType | null;
  maxHealth: number;
  moveSpeedMult?: number;
  staminaRegenMult?: number;
  balanceResist?: number;
  passive?: boolean;
  appearance: FighterAppearance;
  ai: AIConfig;
  spawnPos: THREE.Vector3;
}

export interface ModeRules {
  id: GameModeId;
  title: string;
  arenaKind: 'free_training' | 'training' | 'colosseum';
  getInitialOpponents: (quality: QualityPreset) => OpponentLoadout[];
  getSurvivalWaveOpponent: (wave: number) => OpponentLoadout;
}

export interface DifficultyScale {
  aggression: number;
  parrySkill: number;
  reactionSpeed: number;
  healthBonus: number;
}

export function getDifficultyScale(diff: AiDifficulty): DifficultyScale {
  switch (diff) {
    case 'easy':
      return { aggression: 0.42, parrySkill: 0.25, reactionSpeed: 0.45, healthBonus: -10 };
    case 'hard':
      return { aggression: 0.78, parrySkill: 0.68, reactionSpeed: 0.82, healthBonus: 12 };
    case 'champion':
      return { aggression: 0.9, parrySkill: 0.84, reactionSpeed: 0.95, healthBonus: 22 };
    case 'normal':
    default:
      return { aggression: 0.6, parrySkill: 0.48, reactionSpeed: 0.65, healthBonus: 0 };
  }
}

const OPPONENT_ARCHETYPES: Array<{
  name: string;
  archetype: CharacterArchetypeId;
  rightWeapon: WeaponType;
  leftWeapon: WeaponType | null;
  appearance: FighterAppearance;
}> = [
  {
    name: 'Militia Swordsman',
    archetype: 'mercenary',
    rightWeapon: 'arming_sword',
    leftWeapon: null,
    appearance: {
      tunicColor: 0x3b4d36,
      secondaryColor: 0x8f7e58,
      metalTint: 0x9aa2ab,
      armorTier: 'light',
      helmStyle: 'kettle',
      skinTone: 0xd4a483,
      hairColor: 0x4c301c,
      beardStyle: 'stubble',
    },
  },
  {
    name: 'Shield-Bearer',
    archetype: 'knight',
    rightWeapon: 'mace',
    leftWeapon: 'shield',
    appearance: {
      tunicColor: 0x263f63,
      secondaryColor: 0xb89c5e,
      metalTint: 0xb6bec7,
      armorTier: 'medium',
      helmStyle: 'spangenhelm',
      skinTone: 0xc89572,
      hairColor: 0x261a14,
      beardStyle: 'full',
    },
  },
  {
    name: 'Iron Vanguard',
    archetype: 'heavy_warrior',
    rightWeapon: 'longsword',
    leftWeapon: null,
    appearance: {
      tunicColor: 0x6b2020,
      secondaryColor: 0xc2b293,
      metalTint: 0xd0d6de,
      armorTier: 'heavy',
      helmStyle: 'barbute',
      skinTone: 0xd9ad8e,
      hairColor: 0x5c2b19,
      beardStyle: 'goatee',
    },
  },
  {
    name: 'Ravager Axeman',
    archetype: 'viking',
    rightWeapon: 'battle_axe',
    leftWeapon: null,
    appearance: {
      tunicColor: 0x4f3224,
      secondaryColor: 0x7e2824,
      metalTint: 0x8e959e,
      armorTier: 'medium',
      helmStyle: 'viking_horned',
      skinTone: 0xbc8662,
      hairColor: 0x6b3a20,
      beardStyle: 'full',
    },
  },
  {
    name: 'Arena Champion',
    archetype: 'knight',
    rightWeapon: 'longsword',
    leftWeapon: 'shield',
    appearance: {
      tunicColor: 0x5c1928,
      secondaryColor: 0xd1b369,
      metalTint: 0xe0d6b8,
      armorTier: 'heavy',
      helmStyle: 'sallet',
      skinTone: 0xcfa07e,
      hairColor: 0x1e1815,
      beardStyle: 'goatee',
    },
  },
];

const EXPANSION_BOT_ROSTER: Array<{
  name: string;
  archetype: CharacterArchetypeId;
  weapon: WeaponType;
  offhand: WeaponType | null;
}> = [
  { name: 'Sir Aldric', archetype: 'knight', weapon: 'longsword', offhand: 'shield' },
  { name: 'Ragnar Stormaxe', archetype: 'viking', weapon: 'battle_axe', offhand: 'buckler' },
  { name: 'Gareth the Wall', archetype: 'heavy_warrior', weapon: 'war_hammer', offhand: 'heavy_shield' },
  { name: 'Vespera Vale', archetype: 'duelist', weapon: 'dual_daggers', offhand: null },
  { name: 'Torvald Wildblade', archetype: 'barbarian', weapon: 'greatsword', offhand: null },
  { name: 'Kaelen Pike', archetype: 'mercenary', weapon: 'halberd', offhand: null },
  { name: 'Ulf Ironchain', archetype: 'heavy_warrior', weapon: 'flail', offhand: 'buckler' },
  { name: 'Brynja Spearwind', archetype: 'viking', weapon: 'spear', offhand: null },
  { name: 'Corvus Steel', archetype: 'knight', weapon: 'arming_sword', offhand: 'heavy_shield' },
  { name: 'Drogan Cleaver', archetype: 'barbarian', weapon: 'battle_axe', offhand: null },
];

export function createBotLoadout(
  index: number,
  teamId: number,
  spawnPos: THREE.Vector3,
  difficulty: AiDifficulty,
  teamTintOverride?: number,
): OpponentLoadout {
  const entry = EXPANSION_BOT_ROSTER[index % EXPANSION_BOT_ROSTER.length];
  const arch = CHARACTER_ARCHETYPES[entry.archetype] ?? CHARACTER_ARCHETYPE_LIST[index % CHARACTER_ARCHETYPE_LIST.length];
  const diff = getDifficultyScale(difficulty);
  const wSpec = WEAPON_CATALOG[entry.weapon];
  const appearance = customizationToAppearance(arch.defaultCustomization, teamTintOverride);

  return {
    name: index >= EXPANSION_BOT_ROSTER.length ? `${entry.name} ${index + 1}` : entry.name,
    teamId,
    archetype: arch.id,
    rightWeapon: entry.weapon,
    leftWeapon: entry.offhand,
    maxHealth: Math.max(70, arch.maxHealth + diff.healthBonus),
    moveSpeedMult: arch.moveSpeedMult,
    staminaRegenMult: arch.staminaRegenMult,
    balanceResist: arch.balanceResist,
    appearance,
    ai: {
      aggression: Math.min(0.96, diff.aggression + ((index % 3) - 1) * 0.04),
      parrySkill: Math.min(0.92, diff.parrySkill + ((index % 2) === 0 ? 0.03 : -0.02)),
      reactionSpeed: Math.min(0.98, diff.reactionSpeed),
      preferredRange: wSpec.preferredAiRange,
    },
    spawnPos,
  };
}

export interface MatchRosterPlan {
  arenaKind: ArenaKind;
  playerTeamId: number;
  playerSpawn: THREE.Vector3;
  playerYaw: number;
  opponents: OpponentLoadout[];
}

export function buildMatchRoster(
  config: MatchLaunchConfig,
  quality: QualityPreset,
): MatchRosterPlan {
  const mode = config.mode;
  const arenaKind: ArenaKind =
    mode === 'free_training'
      ? 'free_training'
      : mode === 'training' && config.arena === 'wooden'
        ? 'training'
        : (config.arena as ArenaId);

  if (mode === 'free_training') {
    return {
      arenaKind: 'free_training',
      playerTeamId: 0,
      playerSpawn: new THREE.Vector3(0, 0, 0.75),
      playerYaw: 0,
      opponents: [],
    };
  }

  if (mode === 'training') {
    const diff = getDifficultyScale(config.aiDifficulty);
    const bot = createBotLoadout(
      0,
      1,
      new THREE.Vector3(0, 0, -4.5),
      config.aiDifficulty,
    );
    bot.name = 'Sparring Squire';
    bot.passive = Boolean(config.trainingPassive);
    bot.ai.aggression = diff.aggression;
    return {
      arenaKind: config.arena === 'wooden' ? 'training' : config.arena,
      playerTeamId: 0,
      playerSpawn: new THREE.Vector3(0, 0, 4.2),
      playerYaw: 0,
      opponents: [bot],
    };
  }

  if (mode === 'duel' || mode === 'tournament') {
    const spawns = generateArenaSpawns(config.arena, 'duel', 1, 1, 2);
    const playerSp = spawns[0];
    const oppSp = spawns[1];
    const opp = createBotLoadout(0, 1, oppSp.pos, config.aiDifficulty);
    return {
      arenaKind,
      playerTeamId: 0,
      playerSpawn: playerSp.pos,
      playerYaw: playerSp.yaw,
      opponents: [opp],
    };
  }

  if (mode === 'team_battle' || mode === 'king_of_arena') {
    const teamA = Math.max(1, Math.min(5, config.teamASize));
    const teamB = Math.max(1, Math.min(5, config.teamBSize));
    const spawns = generateArenaSpawns(config.arena, mode, teamA, teamB, 2);
    const playerSp = spawns[0];
    const opponents: OpponentLoadout[] = [];
    for (let i = 1; i < spawns.length; i++) {
      const sp = spawns[i];
      const teamTint = sp.teamId === 0 ? 0x7f1d1d : 0x1e3a5f;
      opponents.push(createBotLoadout(i, sp.teamId, sp.pos, config.aiDifficulty, teamTint));
    }
    return {
      arenaKind,
      playerTeamId: 0,
      playerSpawn: playerSp.pos,
      playerYaw: playerSp.yaw,
      opponents,
    };
  }

  if (mode === 'ffa') {
    const ffaCount = Math.max(2, Math.min(10, config.ffaCount));
    const spawns = generateArenaSpawns(config.arena, 'ffa', 1, 1, ffaCount);
    const playerSp = spawns[0];
    const opponents: OpponentLoadout[] = [];
    for (let i = 1; i < spawns.length; i++) {
      const sp = spawns[i];
      opponents.push(createBotLoadout(i, sp.teamId, sp.pos, config.aiDifficulty));
    }
    return {
      arenaKind,
      playerTeamId: playerSp.teamId,
      playerSpawn: playerSp.pos,
      playerYaw: playerSp.yaw,
      opponents,
    };
  }

  // Fallback for survival / legacy arena
  const rules = createModeRules(mode);
  const opps = rules.getInitialOpponents(quality);
  return {
    arenaKind: config.arena ?? rules.arenaKind,
    playerTeamId: 0,
    playerSpawn: new THREE.Vector3(0, 0, 4.2),
    playerYaw: 0,
    opponents: opps,
  };
}

export function getModeTitle(mode: GameModeId): string {
  switch (mode) {
    case 'free_training':
      return 'Free Training';
    case 'training':
      return 'Training Yard';
    case 'duel':
      return 'Honor Duel';
    case 'team_battle':
      return 'Team Battle';
    case 'ffa':
      return 'Free-For-All';
    case 'king_of_arena':
      return 'King of the Arena';
    case 'tournament':
      return 'Grand Tournament';
    case 'survival':
      return 'Endless Survival';
    case 'arena':
    default:
      return 'Grand Melee Arena';
  }
}

export function createModeRules(mode: GameModeId): ModeRules {
  return {
    id: mode,
    title: getModeTitle(mode),
    arenaKind:
      mode === 'free_training'
        ? 'free_training'
        : mode === 'training'
          ? 'training'
          : 'colosseum',

    getInitialOpponents(quality: QualityPreset): OpponentLoadout[] {
      if (mode === 'free_training') {
        return [];
      }
      if (mode === 'training') {
        return [
          {
            name: 'Sparring Squire',
            teamId: 1,
            rightWeapon: 'arming_sword',
            leftWeapon: 'shield',
            maxHealth: 100,
            appearance: {
              tunicColor: 0x2c4b66,
              secondaryColor: 0xc4b082,
              metalTint: 0xb0b8c0,
              armorTier: 'medium',
              helmStyle: 'kettle',
              skinTone: 0xd6a888,
              hairColor: 0x57361f,
              beardStyle: 'stubble',
            },
            ai: {
              aggression: 0.42,
              parrySkill: 0.4,
              reactionSpeed: 0.5,
              preferredRange: 1.75,
            },
            spawnPos: new THREE.Vector3(0, 0, -4.5),
          },
        ];
      }

      if (mode === 'duel') {
        return [
          {
            name: 'Sir Aldric of Ashbourne',
            teamId: 1,
            rightWeapon: 'longsword',
            leftWeapon: 'shield',
            maxHealth: 120,
            appearance: {
              tunicColor: 0x6e1f24,
              secondaryColor: 0xc9a959,
              metalTint: 0xcfd5dc,
              armorTier: 'heavy',
              helmStyle: 'barbute',
              skinTone: 0xcf9b78,
              hairColor: 0x2d1e15,
              beardStyle: 'goatee',
            },
            ai: {
              aggression: 0.72,
              parrySkill: 0.65,
              reactionSpeed: 0.75,
              preferredRange: 1.8,
            },
            spawnPos: new THREE.Vector3(0, 0, -5.2),
          },
        ];
      }

      if (mode === 'survival') {
        return [this.getSurvivalWaveOpponent(1)];
      }

      if (mode === 'team_battle' || mode === 'king_of_arena') {
        const spawns = generateArenaSpawns('gladiator', mode, 3, 3, 2);
        return spawns.slice(1).map((sp, i) => createBotLoadout(i + 1, sp.teamId, sp.pos, 'normal'));
      }

      if (mode === 'ffa') {
        const spawns = generateArenaSpawns('gladiator', 'ffa', 1, 1, 6);
        return spawns.slice(1).map((sp, i) => createBotLoadout(i + 1, sp.teamId, sp.pos, 'normal'));
      }

      // Grand Melee Arena: 2 opponents on Low, 3 opponents on Medium/High
      const count = quality === 'low' ? 2 : 3;
      const spawns = [
        new THREE.Vector3(-3.2, 0, -5.5),
        new THREE.Vector3(3.2, 0, -5.5),
        new THREE.Vector3(0, 0, -8.2),
      ];
      const list: OpponentLoadout[] = [];
      for (let i = 0; i < count; i++) {
        const arch = OPPONENT_ARCHETYPES[(i + 1) % OPPONENT_ARCHETYPES.length];
        list.push({
          name: arch.name,
          teamId: 1,
          archetype: arch.archetype,
          rightWeapon: arch.rightWeapon,
          leftWeapon: arch.leftWeapon,
          maxHealth: 95 + i * 15,
          appearance: { ...arch.appearance },
          ai: {
            aggression: 0.58 + i * 0.08,
            parrySkill: 0.45 + i * 0.08,
            reactionSpeed: 0.65,
            preferredRange: 1.8,
          },
          spawnPos: spawns[i],
        });
      }
      return list;
    },

    getSurvivalWaveOpponent(wave: number): OpponentLoadout {
      const arch = OPPONENT_ARCHETYPES[(wave - 1) % OPPONENT_ARCHETYPES.length];
      const scale = Math.min(1, (wave - 1) * 0.12);
      return {
        name: `${arch.name} (Wave ${wave})`,
        teamId: 1,
        archetype: arch.archetype,
        rightWeapon: arch.rightWeapon,
        leftWeapon: arch.leftWeapon,
        maxHealth: Math.round(90 + (wave - 1) * 18),
        appearance: { ...arch.appearance },
        ai: {
          aggression: Math.min(0.95, 0.48 + scale * 0.45),
          parrySkill: Math.min(0.88, 0.35 + scale * 0.5),
          reactionSpeed: Math.min(0.98, 0.5 + scale * 0.45),
          preferredRange: arch.rightWeapon === 'longsword' ? 1.9 : 1.65,
        },
        spawnPos: new THREE.Vector3((Math.random() - 0.5) * 4, 0, -6.0),
      };
    },
  };
}
