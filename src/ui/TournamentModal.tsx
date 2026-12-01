import React from 'react';
import { Trophy, Swords, RotateCcw, X, Play } from 'lucide-react';
import type { AiDifficulty, ArenaId } from '../core/types';
import { ARENA_LIST } from '../environments/ArenaBuilder';
import {
  getNextPlayerMatch,
  getTournamentOpponent,
  type TournamentBracket,
  type TournamentSize,
} from '../gameModes/TournamentManager';

interface TournamentModalProps {
  bracket: TournamentBracket | null;
  selectedSize: TournamentSize;
  selectedArena: ArenaId;
  selectedDifficulty: AiDifficulty;
  onSelectSize: (size: TournamentSize) => void;
  onSelectArena: (arena: ArenaId) => void;
  onSelectDifficulty: (diff: AiDifficulty) => void;
  onCreateBracket: () => void;
  onPlayNextMatch: () => void;
  onClose: () => void;
}

export const TournamentModal: React.FC<TournamentModalProps> = ({
  bracket,
  selectedSize,
  selectedArena,
  selectedDifficulty,
  onSelectSize,
  onSelectArena,
  onSelectDifficulty,
  onCreateBracket,
  onPlayNextMatch,
  onClose,
}) => {
  const nextMatch = bracket ? getNextPlayerMatch(bracket) : null;
  const nextOpp = bracket && nextMatch ? getTournamentOpponent(bracket, nextMatch) : null;
  const champion = bracket?.championId ? bracket.fighters[bracket.championId] : null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/84 p-3 sm:p-5">
      <div className="w-full max-w-5xl max-h-[92vh] bg-[#15110f] border-2 border-[#c89b3c] rounded-md shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-[#3d3126] bg-[#1b1512]">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-[#c89b3c]" />
            <div>
              <h2 className="font-medieval text-lg sm:text-xl font-bold text-[#f2e8d5]">
                Grand Championship Tournament
              </h2>
              <p className="text-[11px] text-[#a69882]">
                Single-elimination bracket — advance through every round to claim the crown
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-11 min-h-11 flex items-center justify-center rounded border border-[#3d3126] hover:border-[#c89b3c] text-[#d9ccb4] cursor-pointer"
            aria-label="Close Tournament"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Setup / Status Bar */}
        <div className="px-4 sm:px-6 py-3 border-b border-[#2d241c] bg-[#110e0c] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex rounded overflow-hidden border border-[#4a3b2c]">
              <button
                type="button"
                onClick={() => onSelectSize(8)}
                className={`min-h-11 px-3 cursor-pointer font-semibold ${
                  selectedSize === 8
                    ? 'bg-[#7f1d1d] text-[#f8efe0]'
                    : 'bg-[#171311] text-[#a69882]'
                }`}
              >
                8 Fighters
              </button>
              <button
                type="button"
                onClick={() => onSelectSize(16)}
                className={`min-h-11 px-3 cursor-pointer font-semibold ${
                  selectedSize === 16
                    ? 'bg-[#7f1d1d] text-[#f8efe0]'
                    : 'bg-[#171311] text-[#a69882]'
                }`}
              >
                16 Fighters
              </button>
            </div>

            <select
              value={selectedArena}
              onChange={(e) => onSelectArena(e.target.value as ArenaId)}
              className="min-h-11 px-2.5 rounded bg-[#171311] border border-[#4a3b2c] text-[#f2e8d5]"
            >
              {ARENA_LIST.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>

            <select
              value={selectedDifficulty}
              onChange={(e) => onSelectDifficulty(e.target.value as AiDifficulty)}
              className="min-h-11 px-2.5 rounded bg-[#171311] border border-[#4a3b2c] text-[#f2e8d5]"
            >
              <option value="easy">Squire AI</option>
              <option value="normal">Veteran AI</option>
              <option value="hard">Master AI</option>
              <option value="champion">Champion AI</option>
            </select>
          </div>

          <button
            type="button"
            onClick={onCreateBracket}
            className="min-h-11 px-4 rounded border border-[#c89b3c] bg-[#2a2118] hover:bg-[#3a2d20] text-xs font-semibold text-[#e6c373] flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {bracket ? 'Start New Bracket' : 'Generate Bracket'}
          </button>
        </div>

        {/* Bracket Body */}
        <div className="flex-1 overflow-auto p-4 sm:p-6">
          {!bracket ? (
            <div className="py-12 text-center space-y-3">
              <Swords className="w-10 h-10 text-[#c89b3c] mx-auto" />
              <div className="font-medieval text-lg text-[#f2e8d5]">
                Ready to seed an {selectedSize}-fighter single-elimination tournament
              </div>
              <p className="text-xs text-[#a69882] max-w-md mx-auto">
                Your current Armory archetype, customization, and weapons will represent you in the bracket.
              </p>
              <button
                type="button"
                onClick={onCreateBracket}
                className="min-h-11 px-6 rounded border border-[#c89b3c] bg-[#7f1d1d] hover:bg-[#991b1b] font-medieval font-bold text-sm text-[#f8efe0] cursor-pointer"
              >
                Seed Tournament Bracket
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {champion && (
                <div className="p-3.5 rounded border border-[#c89b3c] bg-[#2a2114] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Trophy className="w-6 h-6 text-[#e6c373]" />
                    <div>
                      <div className="font-medieval text-sm font-bold text-[#e6c373]">
                        Tournament Champion: {champion.name}
                      </div>
                      <div className="text-[11px] text-[#d9ccb4]">
                        {champion.isPlayer
                          ? 'You conquered the entire bracket!'
                          : 'A rival champion claimed the crown. Generate a new bracket for revenge.'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {bracket.playerEliminated && !champion && (
                <div className="p-3 rounded border border-[#991b1b] bg-[#2b1414] text-xs text-[#fca5a5]">
                  You were eliminated from this bracket. Generate a new bracket to enter again.
                </div>
              )}

              <div className="flex gap-4 overflow-x-auto pb-2">
                {bracket.rounds.map((roundNodes, rIdx) => (
                  <div key={`round_${rIdx}`} className="min-w-56 flex-1 space-y-2.5">
                    <div className="font-medieval text-xs font-bold uppercase tracking-wider text-[#c89b3c] border-b border-[#3d3126] pb-1">
                      {bracket.roundNames[rIdx] ?? `Round ${rIdx + 1}`}
                    </div>

                    <div className="space-y-2.5">
                      {roundNodes.map((node) => {
                        const fA = node.fighterAId ? bracket.fighters[node.fighterAId] : null;
                        const fB = node.fighterBId ? bracket.fighters[node.fighterBId] : null;
                        const isPlayerBout =
                          node.status === 'ready' &&
                          (node.fighterAId === 't_player' || node.fighterBId === 't_player');
                        return (
                          <div
                            key={node.id}
                            className={`rounded border p-2.5 text-xs space-y-1 ${
                              isPlayerBout
                                ? 'border-[#c89b3c] bg-[#291b17]'
                                : 'border-[#3d3126] bg-[#110e0c]'
                            }`}
                          >
                            <div
                              className={`flex items-center justify-between px-1.5 py-1 rounded ${
                                node.winnerId && node.winnerId === node.fighterAId
                                  ? 'bg-[#1d321c] text-[#bef264] font-semibold'
                                  : fA?.isPlayer
                                    ? 'text-[#e6c373] font-semibold'
                                    : 'text-[#d9ccb4]'
                              }`}
                            >
                              <span className="truncate">{fA ? fA.name : 'TBD'}</span>
                              {fA && <span className="text-[10px] text-[#9b8d77]">#{fA.seed}</span>}
                            </div>

                            <div
                              className={`flex items-center justify-between px-1.5 py-1 rounded ${
                                node.winnerId && node.winnerId === node.fighterBId
                                  ? 'bg-[#1d321c] text-[#bef264] font-semibold'
                                  : fB?.isPlayer
                                    ? 'text-[#e6c373] font-semibold'
                                    : 'text-[#d9ccb4]'
                              }`}
                            >
                              <span className="truncate">{fB ? fB.name : 'TBD'}</span>
                              {fB && <span className="text-[10px] text-[#9b8d77]">#{fB.seed}</span>}
                            </div>

                            {node.summaryScore && (
                              <div className="text-[10px] text-[#9b8d77] text-right pt-0.5">
                                {node.summaryScore}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-[#3d3126] bg-[#1b1512]">
          <div className="text-xs text-[#cfc3ad]">
            {nextMatch && nextOpp ? (
              <span>
                Next Bout:{' '}
                <strong className="text-[#e6c373]">
                  {bracket?.roundNames[nextMatch.roundIndex]} vs {nextOpp.name}
                </strong>
              </span>
            ) : (
              <span>Seed a bracket or review completed rounds</span>
            )}
          </div>

          {nextMatch && (
            <button
              type="button"
              onClick={onPlayNextMatch}
              className="min-h-11 px-6 rounded border border-[#c89b3c] bg-[#7f1d1d] hover:bg-[#991b1b] font-medieval font-bold text-sm text-[#f8efe0] flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current text-[#e6c373]" />
              Fight Next Bout
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
