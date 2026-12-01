import type {
  CharacterCustomization,
  WeaponType,
} from '../core/types';
import type {
  ClientToServerMessage,
  PublicRoomSummary,
  RemoteInputPacket,
  RemoteMatchResultPayload,
  RemoteWorldSnapshot,
  RoomConfig,
  RoomState,
  ServerToClientMessage,
  TeamAssignment,
} from '../shared/protocol';

export interface MultiplayerClientHandlers {
  onConnectionChange?: (connected: boolean) => void;
  onWelcome?: (peerId: string, name: string, room: RoomState | null) => void;
  onRoomsList?: (rooms: PublicRoomSummary[]) => void;
  onRoomState?: (room: RoomState | null) => void;
  onMatchStarted?: (room: RoomState, seed: number) => void;
  onRemoteInput?: (peerId: string, input: RemoteInputPacket) => void;
  onWorldSnapshot?: (snapshot: RemoteWorldSnapshot) => void;
  onMatchEnded?: (result: RemoteMatchResultPayload) => void;
  onRematchStarted?: (room: RoomState, seed: number) => void;
  onPingUpdate?: (pingMs: number) => void;
  onError?: (message: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private peerId: string | null = null;
  // Kept strictly in JS memory per security guidelines (never localStorage/sessionStorage)
  private reconnectToken: string | null = null;
  private displayName = 'Sellsword';
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private manualDisconnect = false;
  private handlers: MultiplayerClientHandlers = {};

  public setHandlers(handlers: MultiplayerClientHandlers): void {
    this.handlers = handlers;
  }

  public getPeerId(): string | null {
    return this.peerId;
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public connect(name: string): Promise<string> {
    this.displayName = name.trim() || 'Sellsword';
    this.manualDisconnect = false;

    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.peerId) {
      this.send({ type: 'update_profile', name: this.displayName });
      return Promise.resolve(this.peerId);
    }

    return new Promise((resolve, reject) => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        this.handlers.onConnectionChange?.(true);
        this.send({
          type: 'auth_guest',
          name: this.displayName,
          reconnectToken: this.reconnectToken ?? undefined,
        });
        this.startPingLoop();
      };

      ws.onmessage = (ev) => {
        let msg: ServerToClientMessage | null = null;
        try {
          msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
        } catch {
          return;
        }
        if (!msg) return;

        if (msg.type === 'welcome') {
          this.peerId = msg.peerId;
          this.reconnectToken = msg.reconnectToken;
          this.displayName = msg.name;
          if (!settled) {
            settled = true;
            resolve(msg.peerId);
          }
          this.handlers.onWelcome?.(msg.peerId, msg.name, msg.room);
          if (msg.room) this.handlers.onRoomState?.(msg.room);
          return;
        }

        switch (msg.type) {
          case 'rooms_list':
            this.handlers.onRoomsList?.(msg.rooms);
            break;
          case 'room_state':
            this.handlers.onRoomState?.(msg.room);
            break;
          case 'room_left':
            this.handlers.onRoomState?.(null);
            break;
          case 'match_started':
            this.handlers.onMatchStarted?.(msg.room, msg.seed);
            break;
          case 'player_input':
            this.handlers.onRemoteInput?.(msg.peerId, msg.input);
            break;
          case 'world_snapshot':
            this.handlers.onWorldSnapshot?.(msg.snapshot);
            break;
          case 'match_ended':
            this.handlers.onMatchEnded?.(msg.result);
            break;
          case 'rematch_started':
            this.handlers.onRematchStarted?.(msg.room, msg.seed);
            break;
          case 'pong':
            this.handlers.onPingUpdate?.(Math.max(1, Date.now() - msg.clientTime));
            break;
          case 'error':
            this.handlers.onError?.(msg.message);
            break;
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error('Failed to connect to multiplayer server.'));
        }
      };

      ws.onclose = () => {
        this.stopPingLoop();
        this.handlers.onConnectionChange?.(false);
        if (!settled) {
          settled = true;
          reject(new Error('Multiplayer connection closed.'));
        }
        if (!this.manualDisconnect && this.reconnectToken) {
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            this.connect(this.displayName).catch(() => {});
          }, 2000);
        }
      };
    });
  }

  public disconnect(): void {
    this.manualDisconnect = true;
    this.stopPingLoop();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.peerId = null;
    this.reconnectToken = null;
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.send({ type: 'ping', clientTime: Date.now() });
    this.pingTimer = setInterval(() => {
      this.send({ type: 'ping', clientTime: Date.now() });
    }, 3000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public send(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public requestRoomList(): void {
    this.send({ type: 'list_rooms' });
  }

  public createRoom(
    config: Partial<RoomConfig>,
    loadout: { weapon: WeaponType; offhand: WeaponType | null; customization: CharacterCustomization },
  ): void {
    this.send({ type: 'create_room', config, loadout });
  }

  public joinRoom(
    code: string,
    asSpectator: boolean,
    loadout: { weapon: WeaponType; offhand: WeaponType | null; customization: CharacterCustomization },
  ): void {
    this.send({ type: 'join_room', code, asSpectator, loadout });
  }

  public leaveRoom(): void {
    this.send({ type: 'leave_room' });
  }

  public updateLoadout(
    weapon: WeaponType,
    offhand: WeaponType | null,
    customization: CharacterCustomization,
  ): void {
    this.send({ type: 'update_loadout', weapon, offhand, customization });
  }

  public updateRoomConfig(config: Partial<RoomConfig>): void {
    this.send({ type: 'update_room_config', config });
  }

  public switchTeam(team: TeamAssignment, targetPeerId?: string): void {
    this.send({ type: 'switch_team', team, targetPeerId });
  }

  public setReady(ready: boolean): void {
    this.send({ type: 'set_ready', ready });
  }

  public startMatch(): void {
    this.send({ type: 'start_match' });
  }

  public sendPlayerInput(input: RemoteInputPacket): void {
    this.send({ type: 'player_input', input });
  }

  public sendWorldSnapshot(snapshot: RemoteWorldSnapshot): void {
    this.send({ type: 'world_snapshot', snapshot });
  }

  public sendMatchEnded(result: RemoteMatchResultPayload): void {
    this.send({ type: 'match_ended', result });
  }

  public requestRematch(ready: boolean): void {
    this.send({ type: 'request_rematch', ready });
  }

  public returnToLobby(): void {
    this.send({ type: 'return_to_lobby' });
  }
}

export function buildInviteUrl(roomCode: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomCode);
  return url.toString();
}

export function getInviteCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    return code ? code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : null;
  } catch {
    return null;
  }
}
