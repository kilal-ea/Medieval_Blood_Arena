export type GameModeId = 'free_training' | 'training' | 'duel' | 'survival' | 'arena';

export type ScreenState = 'title' | 'playing' | 'paused' | 'result';

export type QualityPreset = 'low' | 'medium' | 'high';

export type WeaponType = 'longsword' | 'arming_sword' | 'battle_axe' | 'mace' | 'shield';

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
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  balance: number; // 0-100
  isKnockedDown: boolean;
  isDead: boolean;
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

export interface MatchHudSnapshot {
  mode: GameModeId;
  wave: number;
  score: number;
  kills: number;
  elapsedTime: number;
  statusText: string | null;
  player: FighterHudState;
  opponents: FighterHudState[];
  nearbyWeapon: WeaponType | null;
  freeLookActive?: boolean;
  pointerLocked?: boolean;
  activeUnarmedHand?: HandSide;
  dualHandActive?: boolean;
  embeddedWeaponCount?: number;
  trainingStats?: TrainingStats | null;
  fps: number;
  physicsMs: number;
  bodyCount: number;
}

export interface MatchResult {
  victory: boolean;
  mode: GameModeId;
  reason: string;
  score: number;
  kills: number;
  wave: number;
  damageDealt: number;
  disarms: number;
  parries: number;
  durationSec: number;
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
