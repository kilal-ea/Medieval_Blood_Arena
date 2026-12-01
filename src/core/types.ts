export type GameModeId =
  | 'free_training'
  | 'training'
  | 'duel'
  | 'team_battle'
  | 'ffa'
  | 'king_of_arena'
  | 'tournament'
  | 'survival'
  | 'arena';

export type ArenaId =
  | 'medieval_castle'
  | 'wooden'
  | 'stone'
  | 'snow'
  | 'gladiator'
  | 'open_battlefield';

export type ScreenState =
  | 'title'
  | 'armory'
  | 'multiplayer'
  | 'lobby'
  | 'tournament'
  | 'playing'
  | 'paused'
  | 'result'
  | 'replay';

export type QualityPreset = 'low' | 'medium' | 'high';

export type WeaponType =
  | 'longsword'
  | 'arming_sword'
  | 'battle_axe'
  | 'mace'
  | 'war_hammer'
  | 'spear'
  | 'greatsword'
  | 'shield'
  | 'buckler'
  | 'heavy_shield'
  | 'dual_daggers'
  | 'flail'
  | 'halberd';

export type CharacterArchetypeId =
  | 'knight'
  | 'viking'
  | 'heavy_warrior'
  | 'duelist'
  | 'barbarian'
  | 'mercenary';

export type HelmetStyle =
  | 'none'
  | 'spangenhelm'
  | 'barbute'
  | 'sallet'
  | 'kettle'
  | 'viking_horned'
  | 'greathelm'
  | 'crown_circlet';

export type ArmorTier = 'light' | 'medium' | 'heavy' | 'brigandine' | 'fur_plate';
export type GauntletStyle = 'leather' | 'mail' | 'plate';
export type BootStyle = 'leather' | 'fur' | 'greaves';
export type HeraldryEmblem = 'none' | 'lion' | 'raven' | 'cross' | 'wolf' | 'crown' | 'sun';

export interface CharacterCustomization {
  archetype: CharacterArchetypeId;
  helmetStyle: HelmetStyle;
  armorTier: ArmorTier;
  gauntletStyle: GauntletStyle;
  bootStyle: BootStyle;
  primaryColor: string;
  secondaryColor: string;
  metalTint: string;
  heraldryEmblem: HeraldryEmblem;
}

export type HandSide = 'left' | 'right';

export type SurfaceMaterial = 'straw' | 'flesh' | 'armor' | 'shield' | 'wood' | 'metal' | 'stone';

export type HandPose = 'relaxed' | 'grip' | 'fist' | 'open';

export type BodyPartId =
  | 'pelvis'
  | 'abdomen'
  | 'chest'
  | 'neck'
  | 'head'
  | 'upperArmL'
  | 'forearmL'
  | 'handL'
  | 'upperArmR'
  | 'forearmR'
  | 'handR'
  | 'thighL'
  | 'lowerLegL'
  | 'footL'
  | 'thighR'
  | 'lowerLegR'
  | 'footR';

export type DummyHitZone = 'head' | 'torso' | 'left_arm' | 'right_arm';

export type CameraLookMode = 'hold_rmb' | 'toggle_c' | 'free_cursor';
export type MobileCameraMode = 'touch_pad' | 'toggle';
export type MobileLayoutMode = 'standard' | 'compact';

export type AiDifficulty = 'easy' | 'normal' | 'hard' | 'champion';

export type SpectatorCameraMode = 'follow' | 'free' | 'cinematic';
export type ReplaySpeed = 0.25 | 0.5 | 1 | 2 | 4;

export interface KeyBindings {
  moveForward: string;
  moveBackward: string;
  moveLeft: string;
  moveRight: string;
  dodge: string;
  jump: string;
  shieldGuard: string;
  cameraToggle: string;
  leftHand: string;
  rightHand: string;
  switchHand: string;
  dualHand: string;
  recover: string;
  pause: string;
}

export interface GameSettings {
  quality: QualityPreset;
  shadows: boolean;
  physicsSubsteps: 1 | 2;
  physicsHz: 60 | 90;
  reducedParticles: boolean;
  mouseSensitivity: number;
  weaponSensitivity: number;
  weaponSmoothing: number; // 0 (raw/crisp) .. 0.85 (very smooth)
  cameraSensitivity: number;
  cameraMode: CameraLookMode;
  mobileWeaponSensitivity: number;
  mobileJoystickSensitivity: number;
  mobileCameraMode: MobileCameraMode;
  mobileLayout: MobileLayoutMode;
  invertY: boolean;
  cameraDistance: number;
  cameraHeight: number;
  masterVolume: number;
  muted: boolean;
  showTelemetry: boolean;
  keyBindings: KeyBindings;
}

export interface FighterHudState {
  id: string;
  name: string;
  teamId: number; // 0 = team A / solo, 1 = team B, 2+ = FFA fighters
  archetype?: CharacterArchetypeId;
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  balance: number; // 0-100
  isKnockedDown: boolean;
  isDead: boolean;
  kills?: number;
  rightWeapon: WeaponType | null;
  leftWeapon: WeaponType | null;
  rightGripStrength: number;
  leftGripStrength: number;
}

export interface TrainingStats {
  totalHits: number;
  lastZone: DummyHitZone | null;
  lastImpactSpeed: number;
  lastDamage: number;
  headHits: number;
  torsoHits: number;
  armHits: number;
  sessionDurationSec: number;
}

export interface SpectatorTargetSummary {
  id: string;
  name: string;
  teamId: number;
  isAlive: boolean;
  healthPct: number;
}

export interface SpectatorState {
  active: boolean;
  cameraMode: SpectatorCameraMode;
  targetFighterId: string | null;
  targetName: string | null;
  availableTargets: SpectatorTargetSummary[];
}

export interface ReplayEventMarker {
  id: string;
  time: number;
  type: CombatEvent['type'] | 'round_end';
  label: string;
  position: { x: number; y: number; z: number };
}

export interface ReplayPlaybackState {
  active: boolean;
  playing: boolean;
  currentTime: number;
  duration: number;
  speed: ReplaySpeed;
  cameraMode: SpectatorCameraMode;
  targetFighterId: string | null;
  events: ReplayEventMarker[];
  fighters: Array<{ id: string; name: string; teamId: number }>;
}

export interface MatchLaunchConfig {
  mode: GameModeId;
  arena: ArenaId;
  aiDifficulty: AiDifficulty;
  trainingPassive?: boolean;
  teamASize: number;
  teamBSize: number;
  ffaCount: number;
  kotaScoreLimit: number;
  kotaDurationSec: number;
  playerName: string;
  playerCustomization: CharacterCustomization;
  playerWeapon: WeaponType;
  playerOffhand: WeaponType | null;
  tournamentMatchId?: string;
}

export interface MatchHudSnapshot {
  mode: GameModeId;
  arena?: ArenaId;
  wave: number;
  score: number;
  kills: number;
  elapsedTime: number;
  statusText: string | null;
  player: FighterHudState;
  opponents: FighterHudState[];
  allFighters?: FighterHudState[];
  teamAScore?: number;
  teamBScore?: number;
  teamAAlive?: number;
  teamBAlive?: number;
  ffaAliveCount?: number;
  ffaTotalCount?: number;
  kotaZoneOwnerTeam?: number | null;
  kotaContested?: boolean;
  kotaScores?: Record<number, number>;
  kotaTargetScore?: number;
  kotaTimeRemainingSec?: number;
  spectator?: SpectatorState | null;
  nearbyWeapon: WeaponType | null;
  freeLookActive?: boolean;
  pointerLocked?: boolean;
  activeUnarmedHand?: HandSide;
  dualHandActive?: boolean;
  embeddedWeaponCount?: number;
  trainingStats?: TrainingStats | null;
  isMultiplayer?: boolean;
  networkPingMs?: number | null;
  fps: number;
  physicsMs: number;
  bodyCount: number;
}

export interface FighterMatchRanking {
  id: string;
  name: string;
  teamId: number;
  rank: number;
  kills: number;
  damageDealt: number;
  alive: boolean;
  survivalTimeSec: number;
  isPlayer: boolean;
}

export interface MatchResult {
  victory: boolean;
  mode: GameModeId;
  arena?: ArenaId;
  reason: string;
  score: number;
  kills: number;
  wave: number;
  damageDealt: number;
  disarms: number;
  parries: number;
  durationSec: number;
  teamAScore?: number;
  teamBScore?: number;
  winnerTeamId?: number | null;
  rankings?: FighterMatchRanking[];
  hasReplay?: boolean;
  isMultiplayer?: boolean;
  tournamentMatchId?: string;
}

export interface CombatEvent {
  type: 'hit' | 'parry' | 'shield_block' | 'disarm' | 'knockdown' | 'death';
  damage: number;
  impactSpeed: number;
  attackerId: string;
  defenderId: string;
  weaponType: WeaponType;
  position: { x: number; y: number; z: number };
}

export interface ColliderMetadata {
  kind: 'environment' | 'body' | 'weapon' | 'shield' | 'dummy';
  fighterId?: string;
  bodyPart?: BodyPartId;
  weaponId?: string;
  weaponType?: WeaponType;
  isBladeEdge?: boolean;
  isBladeTip?: boolean;
  armorRating?: number;
  damageMultiplier?: number;
  dummyZone?: DummyHitZone;
  material?: SurfaceMaterial;
  penetrable?: boolean;
}
