import React from 'react';
import { Trophy, Skull, RotateCcw, Home, Film, Users } from 'lucide-react';
import type { MatchResult } from '../core/types';

interface MatchResultModalProps {
  result: MatchResult;
  rematchReady?: boolean;
  rematchReadyCount?: number;
  rematchTotalCount?: number;
  onWatchReplay?: () => void;
  onRematch?: () => void;
  onReturnToLobby?: () => void;
  onReturnToTournament?: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
}

export const MatchResultModal: React.FC<MatchResultModalProps> = ({
  result,
  rematchReady = false,
  rematchReadyCount = 0,
  rematchTotalCount = 0,
  onWatchReplay,
  onRematch,
  onReturnToLobby,
  onReturnToTournament,
  onRestart,
  onMainMenu,
}) => {
  const showRankings = Boolean(result.rankings && result.rankings.length > 2);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/82 p-3 sm:p-5">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-[#161210] border-2 border-[#c89b3c] rounded-md p-5 sm:p-6 shadow-2xl flex flex-col items-center text-center gap-4">
        <div
          className={`w-14 h-14 rounded-full flex items-center justify-center border-2 ${
            result.victory
              ? 'bg-[#2a2212] border-[#c89b3c] text-[#e6c373]'
              : 'bg-[#2d1313] border-[#991b1b] text-[#ef4444]'
          }`}
        >
          {result.victory ? <Trophy className="w-7 h-7" /> : <Skull className="w-7 h-7" />}
        </div>

        <div>
          <h2
            className={`font-medieval text-3xl font-extrabold tracking-wider ${
              result.victory ? 'text-[#e6c373]' : 'text-[#dc2626]'
            }`}
          >
            {result.victory ? 'VICTORY' : 'DEFEATED'}
          </h2>
          <p className="text-sm text-[#cfc3ad] mt-1">{result.reason}</p>
        </div>

        {(result.mode === 'team_battle' || result.mode === 'king_of_arena') &&
          result.teamAScore !== undefined &&
          result.teamBScore !== undefined && (
            <div className="w-full flex items-center justify-around py-2 px-4 rounded bg-[#110e0c] border border-[#3d3126] text-xs">
              <div>
                <span className="text-[#f87171] font-medieval font-bold">TEAM A</span>
                <div className="text-lg font-bold text-[#f2e8d5] tabular-nums">{result.teamAScore}</div>
              </div>
              <span className="text-[#7c5c2b] font-medieval">VS</span>
              <div>
                <span className="text-[#60a5fa] font-medieval font-bold">TEAM B</span>
                <div className="text-lg font-bold text-[#f2e8d5] tabular-nums">{result.teamBScore}</div>
              </div>
            </div>
          )}

        <div className="w-full grid grid-cols-2 gap-2.5 bg-[#110e0c] border border-[#3d3126] rounded p-3.5 text-xs">
          <div className="flex justify-between">
            <span className="text-[#9b8d77]">Score</span>
            <strong className="tabular-nums text-[#e6c373]">{result.score}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9b8d77]">Defeated</span>
            <strong className="tabular-nums text-[#efe4cf]">{result.kills}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9b8d77]">Damage</span>
            <strong className="tabular-nums text-[#efe4cf]">{result.damageDealt}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9b8d77]">Parries / Disarms</span>
            <strong className="tabular-nums text-[#efe4cf]">
              {result.parries} / {result.disarms}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9b8d77]">Duration</span>
            <strong className="tabular-nums text-[#efe4cf]">{result.durationSec}s</strong>
          </div>
          {result.mode === 'survival' && (
            <div className="flex justify-between">
              <span className="text-[#9b8d77]">Wave Reached</span>
              <strong className="tabular-nums text-[#e6c373]">{result.wave}</strong>
            </div>
          )}
        </div>

        {showRankings && result.rankings && (
          <div className="w-full bg-[#110e0c] border border-[#3d3126] rounded p-3 text-left text-xs max-h-44 overflow-y-auto space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-[#c89b3c] font-semibold mb-1">
              Standings
            </div>
            {result.rankings.map((r) => (
              <div
                key={r.id}
                className={`flex items-center justify-between px-2 py-1 rounded ${
                  r.isPlayer ? 'bg-[#2a1d17] text-[#e6c373] font-semibold' : 'text-[#cfc3ad]'
                }`}
              >
                <span className="truncate">
                  #{r.rank} {r.name}
                </span>
                <span className="tabular-nums text-[11px] shrink-0 ml-2">
                  {r.kills} K · {r.damageDealt} DMG
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="w-full flex flex-col gap-2 mt-1">
          {result.hasReplay && onWatchReplay && (
            <button
              type="button"
              onClick={onWatchReplay}
              className="w-full min-h-11 flex items-center justify-center gap-2 py-2.5 px-4 rounded bg-[#2a2118] hover:bg-[#3a2d20] border border-[#c89b3c] font-medieval font-bold text-sm text-[#e6c373] cursor-pointer"
            >
              <Film className="w-4 h-4" />
              Watch Combat Replay
            </button>
          )}

          {result.isMultiplayer ? (
            <div className="flex gap-2.5">
              {onRematch && (
                <button
                  type="button"
                  onClick={onRematch}
                  className={`flex-1 min-h-11 flex items-center justify-center gap-2 py-2.5 px-3 rounded border font-medieval font-bold text-sm cursor-pointer ${
                    rematchReady
                      ? 'bg-[#1f3619] border-[#84cc16] text-[#d9f99d]'
                      : 'bg-[#7f1d1d] hover:bg-[#991b1b] border-[#c89b3c] text-[#f8efe0]'
                  }`}
                >
                  <RotateCcw className="w-4 h-4" />
                  {rematchReady
                    ? `Rematch Ready (${rematchReadyCount}/${rematchTotalCount})`
                    : `Vote Rematch (${rematchReadyCount}/${rematchTotalCount})`}
                </button>
              )}
              {onReturnToLobby && (
                <button
                  type="button"
                  onClick={onReturnToLobby}
                  className="flex-1 min-h-11 flex items-center justify-center gap-2 py-2.5 px-3 rounded bg-[#211b17] hover:bg-[#2c241e] border border-[#4a3b2c] text-sm font-medium text-[#e7dec8] cursor-pointer"
                >
                  <Users className="w-4 h-4 text-[#c89b3c]" />
                  Lobby
                </button>
              )}
            </div>
          ) : result.tournamentMatchId && onReturnToTournament ? (
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onReturnToTournament}
                className="flex-1 min-h-11 flex items-center justify-center gap-2 py-2.5 px-4 rounded bg-[#7f1d1d] hover:bg-[#991b1b] border border-[#c89b3c] font-medieval font-bold text-[#f8efe0] cursor-pointer"
              >
                <Trophy className="w-4 h-4 text-[#e6c373]" />
                Return to Bracket
              </button>
              <button
                type="button"
                onClick={onMainMenu}
                className="min-h-11 flex items-center justify-center gap-2 py-2.5 px-4 rounded bg-[#211b17] hover:bg-[#2c241e] border border-[#4a3b2c] text-sm font-medium text-[#e7dec8] cursor-pointer"
              >
                <Home className="w-4 h-4" />
                Menu
              </button>
            </div>
          ) : (
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onRestart}
                className="flex-1 min-h-11 flex items-center justify-center gap-2 py-2.5 px-4 rounded bg-[#7f1d1d] hover:bg-[#991b1b] border border-[#c89b3c] font-medieval font-bold text-[#f8efe0] cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Fight Again
              </button>
              <button
                type="button"
                onClick={onMainMenu}
                className="flex-1 min-h-11 flex items-center justify-center gap-2 py-2.5 px-4 rounded bg-[#211b17] hover:bg-[#2c241e] border border-[#4a3b2c] text-sm font-medium text-[#e7dec8] cursor-pointer"
              >
                <Home className="w-4 h-4" />
                Main Menu
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
