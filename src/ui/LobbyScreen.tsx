import React, { useState } from 'react';
import {
  Copy,
  Check,
  Share2,
  Crown,
  Swords,
  Eye,
  LogOut,
  Play,
  Wifi,
  Shield,
} from 'lucide-react';
import type { ArenaId } from '../core/types';
import { ARENA_LIST } from '../environments/ArenaBuilder';
import { buildInviteUrl } from '../network/MultiplayerClient';
import type {
  MultiplayerModeId,
  RoomConfig,
  RoomParticipant,
  RoomState,
  TeamAssignment,
} from '../shared/protocol';
import { WEAPON_CATALOG } from '../weapons/WeaponCatalog';

interface LobbyScreenProps {
  room: RoomState;
  localPeerId: string;
  pingMs: number | null;
  errorMessage: string | null;
  onUpdateConfig: (patch: Partial<RoomConfig>) => void;
  onSwitchTeam: (team: TeamAssignment, targetPeerId?: string) => void;
  onToggleReady: (ready: boolean) => void;
  onOpenLoadout: () => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  room,
  localPeerId,
  pingMs,
  errorMessage,
  onUpdateConfig,
  onSwitchTeam,
  onToggleReady,
  onOpenLoadout,
  onStartMatch,
  onLeaveRoom,
}) => {
  const [copied, setCopied] = useState(false);

  const localParticipant = room.participants.find((p) => p.peerId === localPeerId) ?? null;
  const isHost = room.hostPeerId === localPeerId;
  const isFfa = room.config.mode === 'ffa';

  const teamAParticipants = room.participants.filter((p) => !p.isSpectator && p.team === 0);
  const teamBParticipants = room.participants.filter((p) => !p.isSpectator && p.team === 1);
  const ffaParticipants = room.participants.filter((p) => !p.isSpectator && p.team !== -1);
  const spectators = room.participants.filter((p) => p.isSpectator || p.team === -1);

  const activeFighters = room.participants.filter((p) => !p.isSpectator && p.team !== -1);
  const allReady = activeFighters.every((p) => p.isHost || p.isReady);

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(buildInviteUrl(room.code));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored in sandboxed iframe
    }
  };

  const handleShareInvite = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Medieval Blood Arena Match',
          text: `Join my Medieval Blood Arena room (${room.code})`,
          url: buildInviteUrl(room.code),
        });
        return;
      } catch {
        // User canceled share
      }
    }
    await handleCopyInvite();
  };

  const renderParticipantCard = (p: RoomParticipant) => {
    const isMe = p.peerId === localPeerId;
    const weaponLabel = WEAPON_CATALOG[p.weapon]?.label ?? p.weapon;
    const offhandLabel = p.offhand ? WEAPON_CATALOG[p.offhand]?.label : null;
    return (
      <div
        key={p.peerId}
        className={`p-2.5 rounded border flex items-center justify-between gap-2 ${
          isMe ? 'border-[#c89b3c] bg-[#241b15]' : 'border-[#3d3126] bg-[#14100e]'
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {p.isHost && <Crown className="w-3.5 h-3.5 text-[#e6c373] shrink-0" />}
            <span className="font-semibold text-xs text-[#f2e8d5] truncate">
              {p.name} {isMe ? '(You)' : ''}
            </span>
            {!p.connected && (
              <span className="text-[10px] text-[#ef4444]">(Reconnecting)</span>
            )}
          </div>
          <div className="text-[11px] text-[#a69882] truncate mt-0.5">
            {p.customization.archetype.replace('_', ' ')} · {weaponLabel}
            {offhandLabel ? ` + ${offhandLabel}` : ''}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ${
              p.isSpectator
                ? 'bg-[#262626] text-[#a3a3a3]'
                : p.isHost || p.isReady
                  ? 'bg-[#1d361d] text-[#86efac]'
                  : 'bg-[#2d2118] text-[#e6c373]'
            }`}
          >
            {p.isSpectator ? 'Spec' : p.isHost ? 'Host' : p.isReady ? 'Ready' : 'Waiting'}
          </span>

          {isHost && !isFfa && !p.isSpectator && (
            <button
              type="button"
              onClick={() => onSwitchTeam(p.team === 0 ? 1 : 0, p.peerId)}
              className="min-h-11 px-2 rounded border border-[#4a3b2c] hover:border-[#c89b3c] text-[10px] text-[#cfc3ad] cursor-pointer"
              title="Move player to other team"
            >
              Swap
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/82 p-3 sm:p-5">
      <div className="w-full max-w-5xl max-h-[94vh] bg-[#15110f] border-2 border-[#c89b3c] rounded-md shadow-2xl flex flex-col overflow-hidden">
        {/* Top Lobby Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#3d3126] bg-[#1b1512]">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="font-medieval text-lg sm:text-xl font-bold text-[#f2e8d5]">
                Room
              </span>
              <span className="px-2.5 py-0.5 rounded bg-[#2a1d17] border border-[#c89b3c] font-medieval text-base font-extrabold tracking-widest text-[#e6c373]">
                {room.code}
              </span>
              {pingMs !== null && (
                <span className="flex items-center gap-1 text-xs text-[#a69882] tabular-nums">
                  <Wifi className="w-3.5 h-3.5 text-[#84cc16]" />
                  {pingMs}ms
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#a69882] mt-0.5">
              {room.config.mode.replace(/_/g, ' ').toUpperCase()} ·{' '}
              {room.config.arena.replace(/_/g, ' ').toUpperCase()}
              {room.config.isPublic ? ' · Public' : ' · Private'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyInvite}
              className="min-h-11 px-3 rounded border border-[#4a3b2c] hover:border-[#c89b3c] bg-[#14110f] text-xs text-[#e7dec8] flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-[#84cc16]" /> : <Copy className="w-4 h-4 text-[#c89b3c]" />}
              {copied ? 'Link Copied' : 'Copy Invite Link'}
            </button>

            <button
              type="button"
              onClick={handleShareInvite}
              className="min-h-11 px-3 rounded border border-[#4a3b2c] hover:border-[#c89b3c] bg-[#14110f] text-xs text-[#e7dec8] flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-[#c89b3c]" />
              Share
            </button>

            <button
              type="button"
              onClick={onLeaveRoom}
              className="min-h-11 px-3 rounded border border-[#7f1d1d] bg-[#2a1313] hover:bg-[#421919] text-xs text-[#fca5a5] flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Leave
            </button>
          </div>
        </div>

        {/* Scrollable Lobby Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {errorMessage && (
            <div className="px-3.5 py-2 rounded border border-[#dc2626] bg-[#361414] text-xs text-[#fca5a5]">
              {errorMessage}
            </div>
          )}

          {/* Host Match Configuration Strip */}
          {isHost && (
            <div className="p-3.5 rounded border border-[#3d3126] bg-[#110e0c] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-[#a69882]">Mode</span>
                <select
                  value={room.config.mode}
                  onChange={(e) => onUpdateConfig({ mode: e.target.value as MultiplayerModeId })}
                  className="min-h-11 px-2 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5]"
                >
                  <option value="duel">Honor Duel (1v1)</option>
                  <option value="team_battle">Team Battle</option>
                  <option value="ffa">Free-For-All</option>
                  <option value="king_of_arena">King of the Arena</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-[#a69882]">Arena</span>
                <select
                  value={room.config.arena}
                  onChange={(e) => onUpdateConfig({ arena: e.target.value as ArenaId })}
                  className="min-h-11 px-2 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5]"
                >
                  {ARENA_LIST.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>

              {isFfa ? (
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase tracking-wider text-[#a69882]">
                    Max Fighters (2-10)
                  </span>
                  <input
                    type="number"
                    min={2}
                    max={10}
                    value={room.config.ffaMaxPlayers}
                    onChange={(e) =>
                      onUpdateConfig({
                        ffaMaxPlayers: Math.max(2, Math.min(10, Number(e.target.value) || 6)),
                      })
                    }
                    className="min-h-11 px-2 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5]"
                  />
                </label>
              ) : (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-[#a69882]">
                      Team A Cap (1-5)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      disabled={room.config.mode === 'duel'}
                      value={room.config.teamASize}
                      onChange={(e) =>
                        onUpdateConfig({
                          teamASize: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                        })
                      }
                      className="min-h-11 px-2 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5] disabled:opacity-50"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-[#a69882]">
                      Team B Cap (1-5)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      disabled={room.config.mode === 'duel'}
                      value={room.config.teamBSize}
                      onChange={(e) =>
                        onUpdateConfig({
                          teamBSize: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                        })
                      }
                      className="min-h-11 px-2 rounded bg-[#0c0a09] border border-[#4a3b2c] text-[#f2e8d5] disabled:opacity-50"
                    />
                  </label>
                </>
              )}

              <div className="flex flex-col justify-center gap-1.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={room.config.fillWithAi}
                    onChange={(e) => onUpdateConfig({ fillWithAi: e.target.checked })}
                    className="accent-[#c89b3c] w-4 h-4"
                  />
                  <span className="text-[#cfc3ad]">AI Backfill</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={room.config.allowTeamSwitching}
                    onChange={(e) => onUpdateConfig({ allowTeamSwitching: e.target.checked })}
                    className="accent-[#c89b3c] w-4 h-4"
                  />
                  <span className="text-[#cfc3ad]">Team Switch Open</span>
                </label>
              </div>
            </div>
          )}

          {/* Teams / FFA Roster */}
          {isFfa ? (
            <div className="p-4 rounded border border-[#3d3126] bg-[#110e0c] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-medieval text-sm font-bold text-[#e6c373] uppercase tracking-wider">
                  FFA Combatants ({ffaParticipants.length} / {room.config.ffaMaxPlayers})
                </h3>
                {localParticipant?.isSpectator && (
                  <button
                    type="button"
                    onClick={() => onSwitchTeam(0)}
                    className="min-h-11 px-3 rounded border border-[#c89b3c] bg-[#2a2118] text-xs text-[#f2e8d5] cursor-pointer"
                  >
                    Enter Arena Slot
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ffaParticipants.map(renderParticipantCard)}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Team A */}
              <div className="p-4 rounded border border-[#6e2424] bg-[#150f0f] space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-medieval text-sm font-bold text-[#f8b4b4] uppercase tracking-wider flex items-center gap-1.5">
                    <Shield className="w-4 h-4 text-[#dc2626]" />
                    Team A — Crimson ({teamAParticipants.length}/{room.config.teamASize})
                  </h3>
                  {(room.config.allowTeamSwitching || isHost) &&
                    (localParticipant?.team !== 0 || localParticipant?.isSpectator) && (
                      <button
                        type="button"
                        onClick={() => onSwitchTeam(0)}
                        className="min-h-11 px-3 rounded border border-[#c89b3c] bg-[#2b1717] text-xs text-[#f8efe0] cursor-pointer"
                      >
                        Join Team A
                      </button>
                    )}
                </div>
                <div className="space-y-2">
                  {teamAParticipants.map(renderParticipantCard)}
                  {teamAParticipants.length === 0 && (
                    <div className="text-xs text-[#7c6f5d] py-3 text-center border border-dashed border-[#3d2626] rounded">
                      No human players on Team A
                    </div>
                  )}
                </div>
              </div>

              {/* Team B */}
              <div className="p-4 rounded border border-[#284466] bg-[#0f1318] space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-medieval text-sm font-bold text-[#93c5fd] uppercase tracking-wider flex items-center gap-1.5">
                    <Shield className="w-4 h-4 text-[#3b82f6]" />
                    Team B — Azure ({teamBParticipants.length}/{room.config.teamBSize})
                  </h3>
                  {(room.config.allowTeamSwitching || isHost) &&
                    (localParticipant?.team !== 1 || localParticipant?.isSpectator) && (
                      <button
                        type="button"
                        onClick={() => onSwitchTeam(1)}
                        className="min-h-11 px-3 rounded border border-[#c89b3c] bg-[#182433] text-xs text-[#f8efe0] cursor-pointer"
                      >
                        Join Team B
                      </button>
                    )}
                </div>
                <div className="space-y-2">
                  {teamBParticipants.map(renderParticipantCard)}
                  {teamBParticipants.length === 0 && (
                    <div className="text-xs text-[#7c6f5d] py-3 text-center border border-dashed border-[#243245] rounded">
                      No human players on Team B
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Spectators Row */}
          <div className="p-3.5 rounded border border-[#3d3126] bg-[#110e0c] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="flex items-center gap-1.5 text-[#a69882] font-semibold">
                <Eye className="w-4 h-4 text-[#c89b3c]" />
                Spectators ({spectators.length}):
              </span>
              {spectators.length === 0 ? (
                <span className="text-[#7c6f5d]">None</span>
              ) : (
                spectators.map((s) => (
                  <span
                    key={s.peerId}
                    className="px-2 py-0.5 rounded bg-[#1d1815] border border-[#3d3126] text-[#d9ccb4]"
                  >
                    {s.name}
                  </span>
                ))
              )}
            </div>

            {!localParticipant?.isSpectator && (
              <button
                type="button"
                onClick={() => onSwitchTeam(-1)}
                className="min-h-11 px-3 rounded border border-[#4a3b2c] hover:border-[#c89b3c] text-xs text-[#cfc3ad] cursor-pointer"
              >
                Move to Spectators
              </button>
            )}
          </div>
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-[#3d3126] bg-[#1b1512]">
          <button
            type="button"
            onClick={onOpenLoadout}
            className="min-h-11 px-4 rounded border border-[#4a3b2c] hover:border-[#c89b3c] bg-[#14110f] text-xs font-semibold text-[#e7dec8] flex items-center gap-2 cursor-pointer"
          >
            <Swords className="w-4 h-4 text-[#c89b3c]" />
            Edit Fighter &amp; Weapons
          </button>

          <div className="flex items-center gap-3">
            {!isHost && localParticipant && !localParticipant.isSpectator && (
              <button
                type="button"
                onClick={() => onToggleReady(!localParticipant.isReady)}
                className={`min-h-11 px-5 rounded border font-medieval font-bold text-sm cursor-pointer ${
                  localParticipant.isReady
                    ? 'border-[#84cc16] bg-[#1f3619] text-[#d9f99d]'
                    : 'border-[#c89b3c] bg-[#2a2118] text-[#f2e8d5]'
                }`}
              >
                {localParticipant.isReady ? 'Ready ✓' : 'Mark Ready'}
              </button>
            )}

            {isHost ? (
              <button
                type="button"
                onClick={onStartMatch}
                className="min-h-11 px-6 rounded border border-[#c89b3c] bg-[#7f1d1d] hover:bg-[#991b1b] font-medieval font-bold text-sm text-[#f8efe0] flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current text-[#e6c373]" />
                {allReady ? 'Start Match' : 'Force Start Match'}
              </button>
            ) : (
              <span className="text-xs text-[#a69882]">Waiting for host to start...</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
