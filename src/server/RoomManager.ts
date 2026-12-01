import { randomBytes, randomUUID } from 'node:crypto';
import type {
  AiDifficulty,
  ArenaId,
  ArmorTier,
  BootStyle,
  CharacterArchetypeId,
  CharacterCustomization,
  GauntletStyle,
  HelmetStyle,
  HeraldryEmblem,
  WeaponType,
} from '../core/types.js';
import {
  ARMOR_TIER_OPTIONS,
  BOOT_OPTIONS,
  CHARACTER_ARCHETYPES,
  GAUNTLET_OPTIONS,
  HELMET_OPTIONS,
  HERALDRY_OPTIONS,
  getDefaultCustomization,
} from '../humanoid/CharacterCatalog.ts';
import {
  VALID_ARENA_IDS,
  VALID_MULTIPLAYER_MODES,
  VALID_WEAPON_TYPES,
  clampInt,
  normalizeRoomCode,
  sanitizeDisplayName,
} from '../shared/protocol.ts';
import type {
  ClientToServerMessage,
  MultiplayerModeId,
  PublicRoomSummary,
  RemoteInputPacket,
  RemoteMatchResultPayload,
  RemoteWorldSnapshot,
  RoomConfig,
  RoomParticipant,
  RoomState,
  ServerToClientMessage,
  TeamAssignment,
} from '../shared/protocol.js';

export interface PeerTransport {
  send: (msg: ServerToClientMessage) => void;
}

interface PeerSession {
  peerId: string;
  reconnectToken: string;
  name: string;
  roomCode: string | null;
  connected: boolean;
  transport: PeerTransport | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface InternalRoom {
  code: string;
  status: 'lobby' | 'in_match' | 'results';
  hostPeerId: string;
  config: RoomConfig;
  participants: Map<string, RoomParticipant>;
  matchSeed: number;
  matchStartedAt: number | null;
}

const DEFAULT_ROOM_CONFIG: RoomConfig = {
  mode: 'duel',
  arena: 'gladiator',
  isPublic: true,
  teamASize: 1,
  teamBSize: 1,
  ffaMaxPlayers: 6,
  allowTeamSwitching: true,
  fillWithAi: true,
  aiDifficulty: 'normal',
  kotaScoreLimit: 100,
  kotaDurationSec: 120,
};

const VALID_DIFFICULTIES: readonly AiDifficulty[] = ['easy', 'normal', 'hard', 'champion'];
const VALID_ARCHETYPES = Object.keys(CHARACTER_ARCHETYPES) as CharacterArchetypeId[];
const VALID_HELMETS = HELMET_OPTIONS.map((o) => o.id) as HelmetStyle[];
const VALID_ARMOR_TIERS = ARMOR_TIER_OPTIONS.map((o) => o.id) as ArmorTier[];
const VALID_GAUNTLETS = GAUNTLET_OPTIONS.map((o) => o.id) as GauntletStyle[];
const VALID_BOOTS = BOOT_OPTIONS.map((o) => o.id) as BootStyle[];
const VALID_HERALDRY = HERALDRY_OPTIONS.map((o) => o.id) as HeraldryEmblem[];

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

function sanitizeWeapon(raw: unknown, fallback: WeaponType): WeaponType {
  if (typeof raw === 'string' && (VALID_WEAPON_TYPES as readonly string[]).includes(raw)) {
    return raw as WeaponType;
  }
  return fallback;
}

function sanitizeOffhand(raw: unknown): WeaponType | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'string' && (VALID_WEAPON_TYPES as readonly string[]).includes(raw)) {
    return raw as WeaponType;
  }
  return null;
}

function sanitizeCustomization(raw: unknown): CharacterCustomization {
  const def = getDefaultCustomization('knight');
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  const archetype = VALID_ARCHETYPES.includes(obj.archetype as CharacterArchetypeId)
    ? (obj.archetype as CharacterArchetypeId)
    : def.archetype;
  return {
    archetype,
    helmetStyle: VALID_HELMETS.includes(obj.helmetStyle as HelmetStyle)
      ? (obj.helmetStyle as HelmetStyle)
      : def.helmetStyle,
    armorTier: VALID_ARMOR_TIERS.includes(obj.armorTier as ArmorTier)
      ? (obj.armorTier as ArmorTier)
      : def.armorTier,
    gauntletStyle: VALID_GAUNTLETS.includes(obj.gauntletStyle as GauntletStyle)
      ? (obj.gauntletStyle as GauntletStyle)
      : def.gauntletStyle,
    bootStyle: VALID_BOOTS.includes(obj.bootStyle as BootStyle)
      ? (obj.bootStyle as BootStyle)
      : def.bootStyle,
    primaryColor: sanitizeHexColor(obj.primaryColor, def.primaryColor),
    secondaryColor: sanitizeHexColor(obj.secondaryColor, def.secondaryColor),
    metalTint: sanitizeHexColor(obj.metalTint, def.metalTint),
    heraldryEmblem: VALID_HERALDRY.includes(obj.heraldryEmblem as HeraldryEmblem)
      ? (obj.heraldryEmblem as HeraldryEmblem)
      : def.heraldryEmblem,
  };
}

function sanitizeRoomConfig(partial: Partial<RoomConfig> | undefined, base: RoomConfig): RoomConfig {
  const p = partial ?? {};
  const mode: MultiplayerModeId = VALID_MULTIPLAYER_MODES.includes(p.mode as MultiplayerModeId)
    ? (p.mode as MultiplayerModeId)
    : base.mode;
  const arena: ArenaId = VALID_ARENA_IDS.includes(p.arena as ArenaId)
    ? (p.arena as ArenaId)
    : base.arena;
  const aiDifficulty: AiDifficulty = VALID_DIFFICULTIES.includes(p.aiDifficulty as AiDifficulty)
    ? (p.aiDifficulty as AiDifficulty)
    : base.aiDifficulty;

  let teamASize = clampInt(p.teamASize, 1, 5, base.teamASize);
  let teamBSize = clampInt(p.teamBSize, 1, 5, base.teamBSize);
  let ffaMaxPlayers = clampInt(p.ffaMaxPlayers, 2, 10, base.ffaMaxPlayers);

  if (mode === 'duel' || mode === 'tournament') {
    teamASize = 1;
    teamBSize = 1;
  }
  if (teamASize + teamBSize > 10) {
    teamBSize = Math.max(1, 10 - teamASize);
  }

  return {
    mode,
    arena,
    isPublic: typeof p.isPublic === 'boolean' ? p.isPublic : base.isPublic,
    teamASize,
    teamBSize,
    ffaMaxPlayers,
    allowTeamSwitching:
      typeof p.allowTeamSwitching === 'boolean' ? p.allowTeamSwitching : base.allowTeamSwitching,
    fillWithAi: typeof p.fillWithAi === 'boolean' ? p.fillWithAi : base.fillWithAi,
    aiDifficulty,
    kotaScoreLimit: clampInt(p.kotaScoreLimit, 40, 300, base.kotaScoreLimit),
    kotaDurationSec: clampInt(p.kotaDurationSec, 45, 360, base.kotaDurationSec),
  };
}

function generateRoomCode(existing: Map<string, InternalRoom>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 24; attempt++) {
    let code = '';
    const bytes = randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += chars[bytes[i] % chars.length];
    }
    if (!existing.has(code)) return code;
  }
  return `AR${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export class RoomManager {
  private sessions = new Map<string, PeerSession>();
  private tokenToPeerId = new Map<string, string>();
  private rooms = new Map<string, InternalRoom>();
  private readonly disconnectGraceMs: number;

  constructor(disconnectGraceMs = 20000) {
    this.disconnectGraceMs = disconnectGraceMs;
  }

  public getMaxPlayersForConfig(config: RoomConfig): number {
    if (config.mode === 'duel' || config.mode === 'tournament') return 2;
    if (config.mode === 'ffa') return clampInt(config.ffaMaxPlayers, 2, 10, 6);
    return Math.min(10, clampInt(config.teamASize, 1, 5, 1) + clampInt(config.teamBSize, 1, 5, 1));
  }

  public getPublicRoomSummaries(): PublicRoomSummary[] {
    const out: PublicRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (!room.config.isPublic) continue;
      const host = room.participants.get(room.hostPeerId);
      const activePlayers = Array.from(room.participants.values()).filter((p) => !p.isSpectator).length;
      out.push({
        code: room.code,
        hostName: host?.name ?? 'Host',
        mode: room.config.mode,
        arena: room.config.arena,
        playerCount: activePlayers,
        maxPlayers: this.getMaxPlayersForConfig(room.config),
        status: room.status,
      });
    }
    return out;
  }

  public authenticateGuest(
    transport: PeerTransport,
    name: unknown,
    reconnectToken?: unknown,
  ): string {
    const cleanName = sanitizeDisplayName(name);
    if (typeof reconnectToken === 'string' && reconnectToken.length >= 16) {
      const existingPeerId = this.tokenToPeerId.get(reconnectToken);
      if (existingPeerId) {
        const existing = this.sessions.get(existingPeerId);
        if (existing) {
          if (existing.disconnectTimer) {
            clearTimeout(existing.disconnectTimer);
            existing.disconnectTimer = null;
          }
          existing.connected = true;
          existing.transport = transport;
          if (typeof name === 'string' && name.trim().length >= 2) {
            existing.name = cleanName;
          }
          const room = existing.roomCode ? this.rooms.get(existing.roomCode) ?? null : null;
          if (room) {
            const p = room.participants.get(existing.peerId);
            if (p) {
              p.connected = true;
              p.name = existing.name;
            }
            this.broadcastRoomState(room);
          }
          transport.send({
            type: 'welcome',
            peerId: existing.peerId,
            reconnectToken: existing.reconnectToken,
            name: existing.name,
            room: room ? this.toRoomState(room) : null,
          });
          return existing.peerId;
        }
      }
    }

    const peerId = `peer_${randomUUID().slice(0, 8)}`;
    const token = randomBytes(24).toString('hex');
    const session: PeerSession = {
      peerId,
      reconnectToken: token,
      name: cleanName,
      roomCode: null,
      connected: true,
      transport,
      disconnectTimer: null,
    };
    this.sessions.set(peerId, session);
    this.tokenToPeerId.set(token, peerId);

    transport.send({
      type: 'welcome',
      peerId,
      reconnectToken: token,
      name: cleanName,
      room: null,
    });
    return peerId;
  }

  public handleDisconnect(peerId: string): void {
    const session = this.sessions.get(peerId);
    if (!session) return;
    session.connected = false;
    session.transport = null;

    const room = session.roomCode ? this.rooms.get(session.roomCode) ?? null : null;
    if (room) {
      const part = room.participants.get(peerId);
      if (part) {
        part.connected = false;
      }
      if (room.hostPeerId === peerId) {
        this.migrateHostIfPossible(room, peerId);
      }
      this.broadcastRoomState(room);
    }

    if (session.disconnectTimer) {
      clearTimeout(session.disconnectTimer);
    }
    session.disconnectTimer = setTimeout(() => {
      this.evictExpiredPeer(peerId);
    }, this.disconnectGraceMs);
  }

  private evictExpiredPeer(peerId: string): void {
    const session = this.sessions.get(peerId);
    if (!session || session.connected) return;
    if (session.roomCode) {
      this.removePeerFromRoom(session, session.roomCode);
    }
    this.tokenToPeerId.delete(session.reconnectToken);
    this.sessions.delete(peerId);
  }

  public handleMessage(peerId: string, msg: ClientToServerMessage): void {
    const session = this.sessions.get(peerId);
    if (!session) return;

    switch (msg.type) {
      case 'ping': {
        session.transport?.send({
          type: 'pong',
          clientTime: typeof msg.clientTime === 'number' ? msg.clientTime : Date.now(),
          serverTime: Date.now(),
        });
        break;
      }
      case 'list_rooms': {
        session.transport?.send({
          type: 'rooms_list',
          rooms: this.getPublicRoomSummaries(),
        });
        break;
      }
      case 'update_profile': {
        session.name = sanitizeDisplayName(msg.name);
        if (session.roomCode) {
          const room = this.rooms.get(session.roomCode);
          const part = room?.participants.get(peerId);
          if (room && part) {
            part.name = session.name;
            this.broadcastRoomState(room);
          }
        }
        break;
      }
      case 'create_room': {
        if (session.roomCode) {
          this.removePeerFromRoom(session, session.roomCode);
        }
        const config = sanitizeRoomConfig(msg.config, DEFAULT_ROOM_CONFIG);
        const code = generateRoomCode(this.rooms);
        const participant: RoomParticipant = {
          peerId,
          name: session.name,
          isHost: true,
          isReady: true,
          connected: true,
          team: 0,
          isSpectator: false,
          weapon: sanitizeWeapon(msg.loadout?.weapon, 'longsword'),
          offhand: sanitizeOffhand(msg.loadout?.offhand ?? 'shield'),
          customization: sanitizeCustomization(msg.loadout?.customization),
          rematchReady: false,
        };
        const room: InternalRoom = {
          code,
          status: 'lobby',
          hostPeerId: peerId,
          config,
          participants: new Map([[peerId, participant]]),
          matchSeed: Math.floor(Math.random() * 1_000_000),
          matchStartedAt: null,
        };
        this.rooms.set(code, room);
        session.roomCode = code;
        this.broadcastRoomState(room);
        break;
      }
      case 'join_room': {
        const code = normalizeRoomCode(msg.code);
        const room = this.rooms.get(code);
        if (!room) {
          this.sendError(session, 'ROOM_NOT_FOUND', `Arena room "${code}" was not found.`);
          return;
        }
        if (session.roomCode && session.roomCode !== code) {
          this.removePeerFromRoom(session, session.roomCode);
        }

        const existingPart = room.participants.get(peerId);
        if (existingPart) {
          existingPart.connected = true;
          session.roomCode = code;
          this.broadcastRoomState(room);
          return;
        }

        const asSpectator = Boolean(msg.asSpectator) || room.status === 'in_match';
        const activeCount = Array.from(room.participants.values()).filter((p) => !p.isSpectator).length;
        const maxActive = this.getMaxPlayersForConfig(room.config);

        if (!asSpectator && activeCount >= maxActive) {
          this.sendError(session, 'ROOM_FULL', `Room ${code} is full (${activeCount}/${maxActive} fighters).`);
          return;
        }

        const team = asSpectator ? -1 : this.pickBalancedTeam(room);
        const participant: RoomParticipant = {
          peerId,
          name: session.name,
          isHost: false,
          isReady: false,
          connected: true,
          team,
          isSpectator: asSpectator,
          weapon: sanitizeWeapon(msg.loadout?.weapon, 'longsword'),
          offhand: sanitizeOffhand(msg.loadout?.offhand ?? 'shield'),
          customization: sanitizeCustomization(msg.loadout?.customization),
          rematchReady: false,
        };
        room.participants.set(peerId, participant);
        session.roomCode = code;
        this.broadcastRoomState(room);
        break;
      }
      case 'leave_room': {
        if (session.roomCode) {
          this.removePeerFromRoom(session, session.roomCode);
          session.transport?.send({ type: 'room_left' });
        }
        break;
      }
      case 'update_loadout': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        const part = room?.participants.get(peerId);
        if (!room || !part) return;
        part.weapon = sanitizeWeapon(msg.weapon, part.weapon);
        part.offhand = sanitizeOffhand(msg.offhand);
        part.customization = sanitizeCustomization(msg.customization);
        this.broadcastRoomState(room);
        break;
      }
      case 'update_room_config': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        if (!room) return;
        if (room.hostPeerId !== peerId) {
          this.sendError(session, 'NOT_HOST', 'Only the room host can change arena settings.');
          return;
        }
        if (room.status === 'in_match') return;
        room.config = sanitizeRoomConfig(msg.config, room.config);
        this.rebalanceTeamsAfterConfigChange(room);
        this.broadcastRoomState(room);
        break;
      }
      case 'switch_team': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        if (!room || room.status === 'in_match') return;

        const targetId = msg.targetPeerId && room.hostPeerId === peerId ? msg.targetPeerId : peerId;
        const target = room.participants.get(targetId);
        if (!target) return;

        if (targetId === peerId && room.hostPeerId !== peerId && !room.config.allowTeamSwitching) {
          this.sendError(session, 'TEAM_LOCKED', 'Host has restricted team switching.');
          return;
        }

        const requestedTeam: TeamAssignment =
          msg.team === 0 || msg.team === 1 || msg.team === -1 ? msg.team : target.team;

        if (requestedTeam === -1) {
          target.team = -1;
          target.isSpectator = true;
          target.isReady = true;
        } else {
          if (room.config.mode === 'ffa') {
            const activeCount = Array.from(room.participants.values()).filter(
              (p) => !p.isSpectator && p.peerId !== target.peerId,
            ).length;
            if (activeCount >= this.getMaxPlayersForConfig(room.config)) {
              this.sendError(session, 'ROOM_FULL', 'FFA fighter slots are full.');
              return;
            }
            target.team = 0;
            target.isSpectator = false;
          } else {
            const cap = requestedTeam === 0 ? room.config.teamASize : room.config.teamBSize;
            const currentOnTeam = Array.from(room.participants.values()).filter(
              (p) => !p.isSpectator && p.team === requestedTeam && p.peerId !== target.peerId,
            ).length;
            if (currentOnTeam >= cap) {
              this.sendError(
                session,
                'TEAM_FULL',
                `Team ${requestedTeam === 0 ? 'A' : 'B'} is already full (${cap}/${cap}).`,
              );
              return;
            }
            target.team = requestedTeam;
            target.isSpectator = false;
          }
        }
        this.broadcastRoomState(room);
        break;
      }
      case 'set_ready': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        const part = room?.participants.get(peerId);
        if (!room || !part || room.status !== 'lobby') return;
        part.isReady = Boolean(msg.ready);
        this.broadcastRoomState(room);
        break;
      }
      case 'start_match': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        if (!room) return;
        if (room.hostPeerId !== peerId) {
          this.sendError(session, 'NOT_HOST', 'Only the room host can start the match.');
          return;
        }
        const activePlayers = Array.from(room.participants.values()).filter((p) => !p.isSpectator);
        if (activePlayers.length === 0) {
          this.sendError(session, 'NO_FIGHTERS', 'At least one active fighter is required.');
          return;
        }
        if (!room.config.fillWithAi && activePlayers.length < 2) {
          this.sendError(session, 'NEED_OPPONENT', 'Need at least 2 players or enable AI backfill.');
          return;
        }

        room.status = 'in_match';
        room.matchSeed = Math.floor(Math.random() * 1_000_000);
        room.matchStartedAt = Date.now();
        for (const p of room.participants.values()) {
          p.rematchReady = false;
        }
        const state = this.toRoomState(room);
        this.broadcastToRoom(room, { type: 'match_started', room: state, seed: room.matchSeed });
        break;
      }
      case 'player_input': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        if (!room || room.status !== 'in_match') return;
        if (room.hostPeerId === peerId) return; // host doesn't relay to self

        const pkt: RemoteInputPacket = {
          ...msg.input,
          peerId, // enforce server-authenticated peerId
        };
        const hostSession = this.sessions.get(room.hostPeerId);
        hostSession?.transport?.send({
          type: 'player_input',
          peerId,
          input: pkt,
        });
        break;
      }
      case 'world_snapshot': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        if (!room || room.status !== 'in_match') return;
        if (room.hostPeerId !== peerId) return; // strictly host-authoritative

        const snapshot: RemoteWorldSnapshot = msg.snapshot;
        for (const p of room.participants.values()) {
          if (p.peerId === peerId) continue;
          const s = this.sessions.get(p.peerId);
          s?.transport?.send({ type: 'world_snapshot', snapshot });
        }
        break;
      }
      case 'match_ended': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        if (!room || room.hostPeerId !== peerId) return;
        room.status = 'results';
        const result: RemoteMatchResultPayload = msg.result;
        for (const p of room.participants.values()) {
          p.rematchReady = false;
        }
        for (const p of room.participants.values()) {
          if (p.peerId === peerId) continue;
          this.sessions.get(p.peerId)?.transport?.send({ type: 'match_ended', result });
        }
        this.broadcastRoomState(room);
        break;
      }
      case 'request_rematch': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        const part = room?.participants.get(peerId);
        if (!room || !part) return;
        part.rematchReady = Boolean(msg.ready);
        this.broadcastRoomState(room);

        const connectedActive = Array.from(room.participants.values()).filter(
          (p) => p.connected && !p.isSpectator,
        );
        const allReady =
          connectedActive.length > 0 && connectedActive.every((p) => p.rematchReady);

        if (allReady) {
          room.status = 'in_match';
          room.matchSeed = Math.floor(Math.random() * 1_000_000);
          room.matchStartedAt = Date.now();
          for (const p of room.participants.values()) {
            p.rematchReady = false;
          }
          const state = this.toRoomState(room);
          this.broadcastToRoom(room, { type: 'rematch_started', room: state, seed: room.matchSeed });
        }
        break;
      }
      case 'return_to_lobby': {
        if (!session.roomCode) return;
        const room = this.rooms.get(session.roomCode);
        if (!room || room.hostPeerId !== peerId) return;
        room.status = 'lobby';
        room.matchStartedAt = null;
        for (const p of room.participants.values()) {
          p.rematchReady = false;
          if (!p.isHost && !p.isSpectator) p.isReady = false;
        }
        this.broadcastRoomState(room);
        break;
      }
    }
  }

  private pickBalancedTeam(room: InternalRoom): TeamAssignment {
    if (room.config.mode === 'ffa') return 0;
    const countA = Array.from(room.participants.values()).filter(
      (p) => !p.isSpectator && p.team === 0,
    ).length;
    const countB = Array.from(room.participants.values()).filter(
      (p) => !p.isSpectator && p.team === 1,
    ).length;
    if (countB < room.config.teamBSize && (countB < countA || countA >= room.config.teamASize)) {
      return 1;
    }
    if (countA < room.config.teamASize) return 0;
    if (countB < room.config.teamBSize) return 1;
    return -1;
  }

  private rebalanceTeamsAfterConfigChange(room: InternalRoom): void {
    const capA = room.config.teamASize;
    const capB = room.config.teamBSize;
    const maxTotal = this.getMaxPlayersForConfig(room.config);
    let countA = 0;
    let countB = 0;
    let countTotal = 0;

    for (const p of room.participants.values()) {
      if (p.isSpectator) continue;
      if (countTotal >= maxTotal) {
        p.isSpectator = true;
        p.team = -1;
        continue;
      }
      if (room.config.mode === 'ffa') {
        p.team = 0;
        countTotal++;
      } else {
        if (p.team === 0 && countA < capA) {
          countA++;
          countTotal++;
        } else if (p.team === 1 && countB < capB) {
          countB++;
          countTotal++;
        } else if (countB < capB) {
          p.team = 1;
          countB++;
          countTotal++;
        } else if (countA < capA) {
          p.team = 0;
          countA++;
          countTotal++;
        } else {
          p.team = -1;
          p.isSpectator = true;
        }
      }
    }
  }

  private migrateHostIfPossible(room: InternalRoom, leavingPeerId: string): void {
    const candidates = Array.from(room.participants.values()).filter(
      (p) => p.peerId !== leavingPeerId && p.connected,
    );
    const nextHost =
      candidates.find((p) => !p.isSpectator) ??
      candidates[0] ??
      Array.from(room.participants.values()).find((p) => p.peerId !== leavingPeerId);

    if (!nextHost) return;
    for (const p of room.participants.values()) {
      p.isHost = p.peerId === nextHost.peerId;
    }
    room.hostPeerId = nextHost.peerId;
  }

  private removePeerFromRoom(session: PeerSession, code: string): void {
    const room = this.rooms.get(code);
    session.roomCode = null;
    if (!room) return;

    room.participants.delete(session.peerId);
    if (room.participants.size === 0) {
      this.rooms.delete(code);
      return;
    }

    if (room.hostPeerId === session.peerId) {
      this.migrateHostIfPossible(room, session.peerId);
    }
    this.broadcastRoomState(room);
  }

  private toRoomState(room: InternalRoom): RoomState {
    return {
      code: room.code,
      status: room.status,
      hostPeerId: room.hostPeerId,
      config: { ...room.config },
      participants: Array.from(room.participants.values()).map((p) => ({
        ...p,
        customization: { ...p.customization },
      })),
      matchSeed: room.matchSeed,
      matchStartedAt: room.matchStartedAt,
    };
  }

  private broadcastRoomState(room: InternalRoom): void {
    this.broadcastToRoom(room, { type: 'room_state', room: this.toRoomState(room) });
  }

  private broadcastToRoom(room: InternalRoom, msg: ServerToClientMessage): void {
    for (const p of room.participants.values()) {
      const s = this.sessions.get(p.peerId);
      s?.transport?.send(msg);
    }
  }

  private sendError(session: PeerSession, code: string, message: string): void {
    session.transport?.send({ type: 'error', code, message });
  }

  public dispose(): void {
    for (const s of this.sessions.values()) {
      if (s.disconnectTimer) clearTimeout(s.disconnectTimer);
    }
    this.sessions.clear();
    this.tokenToPeerId.clear();
    this.rooms.clear();
  }
}
