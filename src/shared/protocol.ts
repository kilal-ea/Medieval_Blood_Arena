import type {
  AiDifficulty,
  ArenaId,
  CharacterCustomization,
  GameModeId,
  HandSide,
  WeaponType,
} from '../core/types';

export type MultiplayerModeId = 'duel' | 'team_battle' | 'ffa' | 'king_of_arena' | 'tournament';

export type RoomStatus = 'lobby' | 'in_match' | 'results';

export type TeamAssignment = 0 | 1 | -1; // 0 = Team A (or FFA slot), 1 = Team B, -1 = Spectator

export interface RoomConfig {
  mode: MultiplayerModeId;
  arena: ArenaId;
  isPublic: boolean;
  teamASize: number; // 1..5
  teamBSize: number; // 1..5
  ffaMaxPlayers: number; // 2..10
  allowTeamSwitching: boolean;
  fillWithAi: boolean;
  aiDifficulty: AiDifficulty;
  kotaScoreLimit: number;
  kotaDurationSec: number;
}

export interface RoomParticipant {
  peerId: string;
  name: string;
  isHost: boolean;
  isReady: boolean;
  connected: boolean;
  team: TeamAssignment;
  isSpectator: boolean;
  weapon: WeaponType;
  offhand: WeaponType | null;
  customization: CharacterCustomization;
  rematchReady: boolean;
}

export interface PublicRoomSummary {
  code: string;
  hostName: string;
  mode: MultiplayerModeId;
  arena: ArenaId;
  playerCount: number;
  maxPlayers: number;
  status: RoomStatus;
}

export interface RoomState {
  code: string;
  status: RoomStatus;
  hostPeerId: string;
  config: RoomConfig;
  participants: RoomParticipant[];
  matchSeed: number;
  matchStartedAt: number | null;
}

export interface RemoteInputPacket {
  peerId: string;
  seq: number;
  moveX: number;
  moveY: number;
  aimYaw: number;
  aimPitch: number;
  swingX: number;
  swingY: number;
  swingSpeed: number;
  weaponRoll: number;
  weaponPitchOffset: number;
  defendHeld: boolean;
  thrustActive: boolean;
  dodgeJustPressed: boolean;
  jumpJustPressed: boolean;
  leftSwingX?: number;
  leftSwingY?: number;
  leftThrustActive?: boolean;
  dualHandActive?: boolean;
  activeUnarmedHand?: HandSide;
}

export interface RemoteFighterTransform {
  id: string;
  peerId?: string;
  name: string;
  teamId: number;
  health: number;
  maxHealth: number;
  stamina: number;
  balance: number;
  isDead: boolean;
  isKnockedDown: boolean;
  kills: number;
  rightWeapon: WeaponType | null;
  leftWeapon: WeaponType | null;
  segments: Array<[number, number, number, number, number, number, number]>; // px,py,pz, qx,qy,qz,qw
}

export interface RemoteWorldSnapshot {
  tick: number;
  elapsedTime: number;
  teamAScore: number;
  teamBScore: number;
  kotaOwnerTeam: number | null;
  kotaContested: boolean;
  kotaScores: Record<number, number>;
  statusText: string | null;
  fighters: RemoteFighterTransform[];
  weapons: Array<{
    id: string;
    type: WeaponType;
    p: [number, number, number];
    q: [number, number, number, number];
    ownerId: string | null;
  }>;
}

export interface RemoteMatchResultPayload {
  winnerTeamId: number | null;
  winnerPeerId: string | null;
  reason: string;
  teamAScore: number;
  teamBScore: number;
  durationSec: number;
  rankings: Array<{
    id: string;
    name: string;
    teamId: number;
    rank: number;
    kills: number;
    damageDealt: number;
    alive: boolean;
    survivalTimeSec: number;
  }>;
}

export type ClientToServerMessage =
  | {
      type: 'auth_guest';
      name: string;
      reconnectToken?: string;
    }
  | {
      type: 'create_room';
      config?: Partial<RoomConfig>;
      loadout?: {
        weapon: WeaponType;
        offhand: WeaponType | null;
        customization: CharacterCustomization;
      };
    }
  | {
      type: 'join_room';
      code: string;
      asSpectator?: boolean;
      loadout?: {
        weapon: WeaponType;
        offhand: WeaponType | null;
        customization: CharacterCustomization;
      };
    }
  | { type: 'leave_room' }
  | { type: 'list_rooms' }
  | { type: 'update_profile'; name: string }
  | {
      type: 'update_loadout';
      weapon: WeaponType;
      offhand: WeaponType | null;
      customization: CharacterCustomization;
    }
  | { type: 'update_room_config'; config: Partial<RoomConfig> }
  | { type: 'switch_team'; team: TeamAssignment; targetPeerId?: string }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'start_match' }
  | { type: 'player_input'; input: RemoteInputPacket }
  | { type: 'world_snapshot'; snapshot: RemoteWorldSnapshot }
  | { type: 'match_ended'; result: RemoteMatchResultPayload }
  | { type: 'request_rematch'; ready: boolean }
  | { type: 'return_to_lobby' }
  | { type: 'ping'; clientTime: number };

export type ServerToClientMessage =
  | {
      type: 'welcome';
      peerId: string;
      reconnectToken: string;
      name: string;
      room: RoomState | null;
    }
  | { type: 'room_state'; room: RoomState }
  | { type: 'room_left' }
  | { type: 'rooms_list'; rooms: PublicRoomSummary[] }
  | { type: 'match_started'; room: RoomState; seed: number }
  | { type: 'player_input'; peerId: string; input: RemoteInputPacket }
  | { type: 'world_snapshot'; snapshot: RemoteWorldSnapshot }
  | { type: 'match_ended'; result: RemoteMatchResultPayload }
  | { type: 'rematch_started'; room: RoomState; seed: number }
  | { type: 'pong'; clientTime: number; serverTime: number }
  | { type: 'error'; code: string; message: string };

export const VALID_ARENA_IDS: readonly ArenaId[] = [
  'medieval_castle',
  'wooden',
  'stone',
  'snow',
  'gladiator',
  'open_battlefield',
];

export const VALID_MULTIPLAYER_MODES: readonly MultiplayerModeId[] = [
  'duel',
  'team_battle',
  'ffa',
  'king_of_arena',
  'tournament',
];

export const VALID_GAME_MODES: readonly GameModeId[] = [
  'free_training',
  'training',
  'duel',
  'team_battle',
  'ffa',
  'king_of_arena',
  'tournament',
  'survival',
  'arena',
];

export const VALID_WEAPON_TYPES: readonly WeaponType[] = [
  'longsword',
  'arming_sword',
  'battle_axe',
  'mace',
  'war_hammer',
  'spear',
  'greatsword',
  'shield',
  'buckler',
  'heavy_shield',
  'dual_daggers',
  'flail',
  'halberd',
];

export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Sellsword';
  const cleaned = raw.replace(/[^\w\s-]/g, '').trim().slice(0, 20);
  return cleaned.length >= 2 ? cleaned : 'Sellsword';
}

export function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}
