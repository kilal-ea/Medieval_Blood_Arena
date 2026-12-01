import React, { useEffect, useState } from 'react';
import { Globe, Plus, RefreshCw, LogIn, X, Lock, Unlock, Users, Eye } from 'lucide-react';
import type { ArenaId } from '../core/types';
import { ARENA_LIST } from '../environments/ArenaBuilder';
import type { MultiplayerModeId, PublicRoomSummary, RoomConfig } from '../shared/protocol';

interface MultiplayerModalProps {
  guestName: string;
  connected: boolean;
  connecting: boolean;
  rooms: PublicRoomSummary[];
  initialJoinCode?: string | null;
  errorMessage: string | null;
  onChangeGuestName: (name: string) => void;
  onConnect: () => void;
  onRefreshRooms: () => void;
  onCreateRoom: (config: Partial<RoomConfig>) => void;
  onJoinRoom: (code: string, asSpectator: boolean) => void;
  onClose: () => void;
}

const MP_MODES: Array<{ id: MultiplayerModeId; label: string }> = [
  { id: 'duel', label: 'Honor Duel (1v1)' },
  { id: 'team_battle', label: 'Team Battle (1..5v1..5)' },
  { id: 'ffa', label: 'Free-For-All (2..10)' },
  { id: 'king_of_arena', label: 'King of the Arena' },
];

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  guestName,
  connected,
  connecting,
  rooms,
  initialJoinCode = null,
  errorMessage,
  onChangeGuestName,
  onConnect,
  onRefreshRooms,
  onCreateRoom,
  onJoinRoom,
  onClose,
}) => {
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');
  const [joinAsSpectator, setJoinAsSpectator] = useState(false);

  const [mode, setMode] = useState<MultiplayerModeId>('team_battle');
  const [arena, setArena] = useState<ArenaId>('medieval_castle');
  const [isPublic, setIsPublic] = useState(true);
  const [teamASize, setTeamASize] = useState(3);
  const [teamBSize, setTeamBSize] = useState(3);
  const [ffaMaxPlayers, setFfaMaxPlayers] = useState(6);
  const [fillWithAi, setFillWithAi] = useState(true);
  const [allowTeamSwitching, setAllowTeamSwitching] = useState(true);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(initialJoinCode);
    }
  }, [initialJoinCode]);

  const handleCreate = () => {
    onCreateRoom({
      mode,
      arena,
      isPublic,
      teamASize: mode === 'duel' ? 1 : teamASize,
      teamBSize: mode === 'duel' ? 1 : teamBSize,
      ffaMaxPlayers,
      fillWithAi,
      allowTeamSwitching,
    });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/82 p-3 sm:p-5">
      <div className="w-full max-w-4xl max-h-[92vh] bg-[#15110f] border-2 border-[#c89b3c] rounded-md shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-[#3d3126] bg-[#1b1512]">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-[#c89b3c]" />
            <div>
              <h2 className="font-medieval text-lg sm:text-xl font-bold text-[#f2e8d5]">
                Online Arena Multiplayer
              </h2>
              <p className="text-[11px] text-[#a69882]">
                No registration required — choose a warrior name and join or host a room
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-11 min-h-11 flex items-center justify-center rounded border border-[#3d3126] hover:border-[#c89b3c] text-[#d9ccb4] cursor-pointer"
            aria-label="Close Multiplayer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {errorMessage && (
            <div className="px-3.5 py-2.5 rounded border border-[#dc2626] bg-[#361414] text-xs text-[#fca5a5]">
              {errorMessage}
            </div>
          )}

          {/* Guest Nickname & Connection Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-3.5 rounded border border-[#3d3126] bg-[#110e0c]">
            <div className="flex-1 flex flex-col gap-1">
              <label className="text-[10px] uppercase tracking-wider text-[#a69882]">
                Guest Nickname
              </label>
              <input
                type="text"
                maxLength={20}
                value={guestName}
                onChange={(e) => onChangeGuestName(e.target.value)}
                placeholder="Enter warrior name..."
                className="min-h-11 px-3 rounded bg-[#0c0a09] border border-[#4a3b2c] focus:border-[#c89b3c] outline-none text-sm text-[#f2e8d5]"
              />
            </div>

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={onConnect}
                disabled={connecting}
                className="min-h-11 px-4 rounded border border-[#c89b3c] bg-[#2a2118] hover:bg-[#382b1e] text-xs font-semibold text-[#e6c373] cursor-pointer disabled:opacity-50"
              >
                {connecting ? 'Connecting...' : connected ? 'Update Name' : 'Connect Server'}
              </button>
              <span
                className={`min-h-11 px-3 rounded border text-xs flex items-center ${
                  connected
                    ? 'border-[#4d7c3f] bg-[#1b2b18] text-[#a7e097]'
                    : 'border-[#4a3b2c] bg-[#14110f] text-[#9b8d77]'
                }`}
              >
                {connected ? 'Online' : 'Offline'}
              </span>
            </div>
          </div>

          {/* Two-Column Split: Join Room (Left) & Create Room (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Join by Code & Public Browser */}
            <div className="p-4 rounded border border-[#3d3126] bg-[#110e0c] space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-medieval text-sm font-bold uppercase tracking-wider text-[#e6c373]">
                  Join Existing Room
                </h3>
                <button
                  type="button"
                  onClick={onRefreshRooms}
                  className="min-h-11 px-3 rounded border border-[#3d3126] hover:border-[#c89b3c] text-xs text-[#cfc3ad] flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#c89b3c]" />
                  Refresh
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={8}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Room Code (e.g. ABC123)"
                  className="flex-1 min-h-11 px-3 rounded bg-[#0c0a09] border border-[#4a3b2c] focus:border-[#c89b3c] outline-none text-sm tracking-widest uppercase text-[#f2e8d5]"
                />
                <button
                  type="button"
                  disabled={!joinCode.trim()}
                  onClick={() => onJoinRoom(joinCode.trim(), joinAsSpectator)}
                  className="min-h-11 px-4 rounded border border-[#c89b3c] bg-[#7f1d1d] hover:bg-[#991b1b] text-xs font-bold text-[#f8efe0] flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <LogIn className="w-4 h-4" />
                  Join
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#cfc3ad] cursor-pointer">
                <input
                  type="checkbox"
                  checked={joinAsSpectator}
                  onChange={(e) => setJoinAsSpectator(e.target.checked)}
                  className="accent-[#c89b3c] w-4 h-4"
                />
                <Eye className="w-3.5 h-3.5 text-[#c89b3c]" />
                <span>Join as non-combatant Spectator</span>
              </label>

              <div className="border-t border-[#261f18] pt-3">
                <div className="text-[11px] uppercase tracking-wider text-[#9b8d77] mb-2">
                  Public Rooms ({rooms.length})
                </div>
                {rooms.length === 0 ? (
                  <div className="text-xs text-[#7c6f5d] py-6 text-center border border-dashed border-[#2d241c] rounded">
                    No public rooms open yet. Create one on the right!
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {rooms.map((r) => (
                      <div
                        key={r.code}
                        className="flex items-center justify-between gap-2 p-2.5 rounded border border-[#2f261e] bg-[#181310]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medieval text-xs font-bold text-[#e6c373] tracking-widest">
                              {r.code}
                            </span>
                            <span className="text-xs text-[#f2e8d5] truncate">{r.hostName}</span>
                          </div>
                          <div className="text-[11px] text-[#9b8d77] flex items-center gap-2 mt-0.5">
                            <span>{r.mode.replace(/_/g, ' ')}</span>
                            <span>·</span>
                            <span>{r.arena.replace(/_/g, ' ')}</span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {r.playerCount}/{r.maxPlayers}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onJoinRoom(r.code, joinAsSpectator)}
                          className="min-h-11 px-3 rounded border border-[#c89b3c] bg-[#2a2118] hover:bg-[#3a2d20] text-xs font-semibold text-[#f2e8d5] cursor-pointer shrink-0"
                        >
                          {r.status === 'in_match' ? 'Spectate' : 'Join'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Create Room */}
            <div className="p-4 rounded border border-[#3d3126] bg-[#110e0c] space-y-3">
              <h3 className="font-medieval text-sm font-bold uppercase tracking-wider text-[#e6c373]">
                Host New Room
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label className="flex flex-col gap-1">
                  <span className="text-[#a69882] text-[10px] uppercase tracking-wider">Mode</span>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as MultiplayerModeId)}
                    className="min-h-11 px-2.5 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5]"
                  >
                    {MP_MODES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[#a69882] text-[10px] uppercase tracking-wider">Arena</span>
                  <select
                    value={arena}
                    onChange={(e) => setArena(e.target.value as ArenaId)}
                    className="min-h-11 px-2.5 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5]"
                  >
                    {ARENA_LIST.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {(mode === 'team_battle' || mode === 'king_of_arena') && (
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <label className="flex flex-col gap-1">
                    <span className="text-[#a69882] text-[10px] uppercase tracking-wider">
                      Team A Cap (1-5)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={teamASize}
                      onChange={(e) =>
                        setTeamASize(Math.max(1, Math.min(5, Number(e.target.value) || 1)))
                      }
                      className="min-h-11 px-2.5 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[#a69882] text-[10px] uppercase tracking-wider">
                      Team B Cap (1-5)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={teamBSize}
                      onChange={(e) =>
                        setTeamBSize(Math.max(1, Math.min(5, Number(e.target.value) || 1)))
                      }
                      className="min-h-11 px-2.5 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5]"
                    />
                  </label>
                </div>
              )}

              {mode === 'ffa' && (
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[#a69882] text-[10px] uppercase tracking-wider">
                    Max FFA Fighters (2-10)
                  </span>
                  <input
                    type="number"
                    min={2}
                    max={10}
                    value={ffaMaxPlayers}
                    onChange={(e) =>
                      setFfaMaxPlayers(Math.max(2, Math.min(10, Number(e.target.value) || 6)))
                    }
                    className="min-h-11 px-2.5 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5]"
                  />
                </label>
              )}

              <div className="space-y-2 pt-1 text-xs text-[#cfc3ad]">
                <button
                  type="button"
                  onClick={() => setIsPublic((v) => !v)}
                  className="w-full min-h-11 px-3 rounded border border-[#3d3126] bg-[#181310] flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    {isPublic ? (
                      <Unlock className="w-4 h-4 text-[#84cc16]" />
                    ) : (
                      <Lock className="w-4 h-4 text-[#e6c373]" />
                    )}
                    {isPublic ? 'Public Room (Listed in Browser)' : 'Private Room (Invite Code Only)'}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-[#c89b3c]">
                    {isPublic ? 'Public' : 'Private'}
                  </span>
                </button>

                <label className="flex items-center gap-2 cursor-pointer py-1">
                  <input
                    type="checkbox"
                    checked={fillWithAi}
                    onChange={(e) => setFillWithAi(e.target.checked)}
                    className="accent-[#c89b3c] w-4 h-4"
                  />
                  <Users className="w-3.5 h-3.5 text-[#c89b3c]" />
                  <span>Backfill empty team slots with AI fighters</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer py-1">
                  <input
                    type="checkbox"
                    checked={allowTeamSwitching}
                    onChange={(e) => setAllowTeamSwitching(e.target.checked)}
                    className="accent-[#c89b3c] w-4 h-4"
                  />
                  <span>Allow players to switch teams freely in lobby</span>
                </label>
              </div>

              <button
                type="button"
                onClick={handleCreate}
                className="w-full min-h-12 mt-2 px-4 rounded border border-[#c89b3c] bg-[#7f1d1d] hover:bg-[#991b1b] font-medieval font-bold text-sm text-[#f8efe0] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-[#e6c373]" />
                Create &amp; Enter Lobby
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
