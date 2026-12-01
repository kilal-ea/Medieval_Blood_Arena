import React from 'react';
import {
  Swords,
  Shield,
  Flame,
  Compass,
  Settings,
  Keyboard,
  Play,
  Target,
  Globe,
  Trophy,
  SlidersHorizontal,
  Film,
} from 'lucide-react';
import type { GameModeId } from '../core/types';

interface TitleScreenProps {
  hasLastReplay?: boolean;
  onStartMode: (mode: GameModeId) => void;
  onOpenArmory: () => void;
  onOpenMultiplayer: () => void;
  onOpenTournament: () => void;
  onWatchLastReplay: () => void;
  onOpenSettings: () => void;
  onOpenControls: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  hasLastReplay = false,
  onStartMode,
  onOpenArmory,
  onOpenMultiplayer,
  onOpenTournament,
  onWatchLastReplay,
  onOpenSettings,
  onOpenControls,
}) => {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none p-4 sm:p-8 bg-gradient-to-r from-[#0d0a08]/92 via-[#0d0a08]/58 to-transparent overflow-y-auto">
      {/* Top Left Title Lockup + Main Menu */}
      <div className="max-w-lg pointer-events-auto flex flex-col gap-3.5 my-auto">
        <div className="flex items-center gap-3">
          <svg
            width="48"
            height="48"
            viewBox="0 0 64 64"
            fill="none"
            className="shrink-0 drop-shadow"
            aria-hidden="true"
          >
            <path
              d="M32 4L56 14V32C56 46.5 45.2 56.8 32 60C18.8 56.8 8 46.5 8 32V14L32 4Z"
              fill="#1c1512"
              stroke="#c89b3c"
              strokeWidth="2.5"
            />
            <path d="M20 44L44 20M44 44L20 20" stroke="#e2d7be" strokeWidth="3" strokeLinecap="round" />
            <path d="M18 39L25 46M39 46L46 39" stroke="#c89b3c" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="32" cy="32" r="4" fill="#991b1b" stroke="#c89b3c" strokeWidth="1.5" />
          </svg>
          <div>
            <p className="text-[11px] uppercase tracking-[0.26em] text-[#c89b3c] font-semibold">
              Physics-Driven Combat Simulation
            </p>
            <h1 className="font-medieval text-2xl sm:text-4xl font-extrabold tracking-wide text-[#f2e8d5] leading-tight">
              Medieval Blood Arena
            </h1>
          </div>
        </div>

        <p className="text-xs sm:text-sm text-[#cfc3ad] leading-relaxed max-w-md">
          Torque-balanced active ragdoll warriors, 10 articulated medieval weapons, 6 arenas,
          online multiplayer rooms, tournaments, and combat replay.
        </p>

        {/* Primary Play CTA */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            onClick={() => onStartMode('duel')}
            className="min-h-12 group flex items-center justify-between px-4 py-3 rounded border border-[#c89b3c] bg-[#7f1d1d] hover:bg-[#991b1b] text-[#f8efe0] transition-colors cursor-pointer shadow-lg"
          >
            <span className="flex items-center gap-2.5 font-medieval text-base font-bold tracking-wider uppercase">
              <Play className="w-4 h-4 fill-current text-[#e7c675]" />
              Quick Duel
            </span>
            <span className="text-[11px] uppercase tracking-widest text-[#e7c675]">1v1</span>
          </button>

          <button
            onClick={onOpenArmory}
            className="min-h-12 flex items-center justify-between px-4 py-3 rounded border border-[#c89b3c] bg-[#2a1f16]/95 hover:bg-[#38291d] text-[#f8efe0] transition-colors cursor-pointer shadow-lg"
          >
            <span className="flex items-center gap-2.5 font-medieval text-base font-bold tracking-wider uppercase">
              <SlidersHorizontal className="w-4 h-4 text-[#e7c675]" />
              Skirmish &amp; Armory
            </span>
            <span className="text-[11px] uppercase tracking-widest text-[#c89b3c]">Custom</span>
          </button>
        </div>

        {/* Online Multiplayer & Tournament Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            onClick={onOpenMultiplayer}
            className="min-h-11 flex items-center justify-between px-3.5 py-2.5 rounded border border-[#5f7d99] bg-[#16202b]/95 hover:border-[#93c5fd] hover:bg-[#1e2c3b] text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Globe className="w-4 h-4 text-[#93c5fd] shrink-0" />
              <span>
                <div className="font-medieval text-sm font-bold text-[#f2e8d5]">Online Arena</div>
                <div className="text-[11px] text-[#a6b8cc]">Host, Join &amp; Spectate</div>
              </span>
            </span>
            <span className="text-[10px] uppercase tracking-wider text-[#93c5fd]">MP</span>
          </button>

          <button
            onClick={onOpenTournament}
            className="min-h-11 flex items-center justify-between px-3.5 py-2.5 rounded border border-[#7c5c2b] bg-[#1e1713]/95 hover:border-[#c89b3c] hover:bg-[#2a201a] text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Trophy className="w-4 h-4 text-[#e6c373] shrink-0" />
              <span>
                <div className="font-medieval text-sm font-bold text-[#f2e8d5]">Tournament</div>
                <div className="text-[11px] text-[#a69882]">8 &amp; 16 Player Bracket</div>
              </span>
            </span>
            <span className="text-[10px] uppercase tracking-wider text-[#c89b3c]">Cup</span>
          </button>
        </div>

        {/* Standalone Free Training Entry */}
        <button
          onClick={() => onStartMode('free_training')}
          className="min-h-11 flex items-center justify-between px-4 py-2.5 rounded border border-[#7c5c2b] bg-[#1e1713]/95 hover:border-[#c89b3c] hover:bg-[#271e19] text-left transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <Target className="w-4 h-4 text-[#e6c373] shrink-0" />
            <span>
              <div className="font-medieval text-sm font-bold text-[#f2e8d5]">Free Training</div>
              <div className="text-[11px] text-[#a69882]">Solo Practice Dummy · All Weapons</div>
            </span>
          </span>
          <span className="text-[11px] uppercase tracking-wider text-[#c89b3c]">Practice</span>
        </button>

        {/* Combat Modes Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button
            onClick={() => onStartMode('training')}
            className="min-h-11 flex items-center gap-2 px-3 py-2 rounded border border-[#4a3b2c] bg-[#171311]/95 hover:border-[#c89b3c] hover:bg-[#221c18] text-left transition-colors cursor-pointer"
          >
            <Compass className="w-4 h-4 text-[#c89b3c] shrink-0" />
            <div>
              <div className="font-medieval text-xs font-bold text-[#efe4cf]">Training Yard</div>
              <div className="text-[10px] text-[#a69882]">Sparring &amp; Racks</div>
            </div>
          </button>

          <button
            onClick={() => onStartMode('team_battle')}
            className="min-h-11 flex items-center gap-2 px-3 py-2 rounded border border-[#4a3b2c] bg-[#171311]/95 hover:border-[#c89b3c] hover:bg-[#221c18] text-left transition-colors cursor-pointer"
          >
            <Swords className="w-4 h-4 text-[#c89b3c] shrink-0" />
            <div>
              <div className="font-medieval text-xs font-bold text-[#efe4cf]">Team Battle</div>
              <div className="text-[10px] text-[#a69882]">Squad Melee</div>
            </div>
          </button>

          <button
            onClick={() => onStartMode('ffa')}
            className="min-h-11 flex items-center gap-2 px-3 py-2 rounded border border-[#4a3b2c] bg-[#171311]/95 hover:border-[#c89b3c] hover:bg-[#221c18] text-left transition-colors cursor-pointer"
          >
            <Shield className="w-4 h-4 text-[#dc2626] shrink-0" />
            <div>
              <div className="font-medieval text-xs font-bold text-[#efe4cf]">Free-For-All</div>
              <div className="text-[10px] text-[#a69882]">Up to 10 Warriors</div>
            </div>
          </button>

          <button
            onClick={() => onStartMode('king_of_arena')}
            className="min-h-11 flex items-center gap-2 px-3 py-2 rounded border border-[#4a3b2c] bg-[#171311]/95 hover:border-[#c89b3c] hover:bg-[#221c18] text-left transition-colors cursor-pointer"
          >
            <Trophy className="w-4 h-4 text-[#e6c373] shrink-0" />
            <div>
              <div className="font-medieval text-xs font-bold text-[#efe4cf]">King of Arena</div>
              <div className="text-[10px] text-[#a69882]">Zone Control</div>
            </div>
          </button>

          <button
            onClick={() => onStartMode('survival')}
            className="min-h-11 flex items-center gap-2 px-3 py-2 rounded border border-[#4a3b2c] bg-[#171311]/95 hover:border-[#c89b3c] hover:bg-[#221c18] text-left transition-colors cursor-pointer"
          >
            <Flame className="w-4 h-4 text-[#d97706] shrink-0" />
            <div>
              <div className="font-medieval text-xs font-bold text-[#efe4cf]">Survival</div>
              <div className="text-[10px] text-[#a69882]">Escalating Waves</div>
            </div>
          </button>

          <button
            onClick={() => onStartMode('arena')}
            className="min-h-11 flex items-center gap-2 px-3 py-2 rounded border border-[#4a3b2c] bg-[#171311]/95 hover:border-[#c89b3c] hover:bg-[#221c18] text-left transition-colors cursor-pointer"
          >
            <Shield className="w-4 h-4 text-[#b91c1c] shrink-0" />
            <div>
              <div className="font-medieval text-xs font-bold text-[#efe4cf]">Grand Melee</div>
              <div className="text-[10px] text-[#a69882]">Colosseum Brawl</div>
            </div>
          </button>
        </div>

        {/* Settings, Controls & Last Replay Row */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={onOpenSettings}
            className="min-h-11 flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded border border-[#3d3126] bg-[#14100e]/95 hover:border-[#c89b3c] text-xs uppercase tracking-wider font-semibold text-[#d9ccb4] transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-[#c89b3c]" />
            Settings
          </button>
          <button
            onClick={onOpenControls}
            className="min-h-11 flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded border border-[#3d3126] bg-[#14100e]/95 hover:border-[#c89b3c] text-xs uppercase tracking-wider font-semibold text-[#d9ccb4] transition-colors cursor-pointer"
          >
            <Keyboard className="w-3.5 h-3.5 text-[#c89b3c]" />
            Controls
          </button>
          {hasLastReplay && (
            <button
              onClick={onWatchLastReplay}
              className="min-h-11 flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded border border-[#7c5c2b] bg-[#1c1512]/95 hover:border-[#c89b3c] text-xs uppercase tracking-wider font-semibold text-[#e6c373] transition-colors cursor-pointer"
            >
              <Film className="w-3.5 h-3.5 text-[#e6c373]" />
              Replay
            </button>
          )}
        </div>
      </div>

      {/* Flat single-line control hint */}
      <div className="text-center text-[11px] sm:text-xs text-[#b5a790] tracking-wide pointer-events-none pt-2">
        WASD Move · Mouse Direct Weapon · Hold RMB Camera · Q Shield Guard · Shift Dodge · E/G Equip · R Reset · Tab Pause
      </div>
    </div>
  );
};
