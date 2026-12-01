import React from 'react';
import { Eye, ChevronLeft, ChevronRight, Camera, Home } from 'lucide-react';
import type { SpectatorCameraMode, SpectatorState } from '../core/types';

interface SpectatorHUDProps {
  spectator: SpectatorState;
  onSetCameraMode: (mode: SpectatorCameraMode) => void;
  onCycleTarget: (dir: 1 | -1) => void;
  onSelectTarget: (id: string) => void;
  onExit: () => void;
}

const CAMERA_MODES: Array<{ id: SpectatorCameraMode; label: string }> = [
  { id: 'follow', label: 'Follow' },
  { id: 'free', label: 'Free Cam' },
  { id: 'cinematic', label: 'Cinematic' },
];

export const SpectatorHUD: React.FC<SpectatorHUDProps> = ({
  spectator,
  onSetCameraMode,
  onCycleTarget,
  onSelectTarget,
  onExit,
}) => {
  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-20 w-[94vw] max-w-2xl pointer-events-auto">
      <div className="bg-[#14110f]/95 border border-[#c89b3c] rounded-md px-3 py-2.5 shadow-2xl space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Spectator Target Switcher */}
          <div className="flex items-center gap-1.5">
            <span className="flex items-center gap-1 text-xs font-medieval font-bold text-[#e6c373] uppercase tracking-wider mr-1">
              <Eye className="w-4 h-4" />
              Spectating
            </span>

            <button
              type="button"
              onClick={() => onCycleTarget(-1)}
              className="min-w-11 min-h-11 flex items-center justify-center rounded border border-[#4a3b2c] bg-[#1c1613] hover:border-[#c89b3c] text-[#e7dec8] cursor-pointer"
              aria-label="Previous Fighter"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="px-2.5 py-1.5 rounded bg-[#0f0c0b] border border-[#3d3126] text-xs font-semibold text-[#f2e8d5] min-w-28 text-center truncate">
              {spectator.targetName ?? 'Arena View'}
            </div>

            <button
              type="button"
              onClick={() => onCycleTarget(1)}
              className="min-w-11 min-h-11 flex items-center justify-center rounded border border-[#4a3b2c] bg-[#1c1613] hover:border-[#c89b3c] text-[#e7dec8] cursor-pointer"
              aria-label="Next Fighter"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Camera Modes & Exit */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Camera className="w-3.5 h-3.5 text-[#c89b3c] hidden sm:inline" />
            {CAMERA_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSetCameraMode(m.id)}
                className={`min-h-11 px-2.5 rounded border text-xs font-medium cursor-pointer ${
                  spectator.cameraMode === m.id
                    ? 'bg-[#7f1d1d] border-[#c89b3c] text-[#f8efe0]'
                    : 'bg-[#1c1714] border-[#3d3126] text-[#cfc3ad] hover:border-[#7c5c2b]'
                }`}
              >
                {m.label}
              </button>
            ))}

            <button
              type="button"
              onClick={onExit}
              className="min-h-11 px-3 rounded border border-[#4a3b2c] hover:border-[#c89b3c] bg-[#1c1714] text-xs text-[#e7dec8] flex items-center gap-1 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 text-[#c89b3c]" />
              Leave
            </button>
          </div>
        </div>

        {/* Clickable Target Roster Pills */}
        {spectator.availableTargets.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {spectator.availableTargets.map((t) => {
              const active = t.id === spectator.targetFighterId;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTarget(t.id)}
                  className={`px-2.5 py-1 rounded border text-[11px] whitespace-nowrap cursor-pointer ${
                    active
                      ? 'border-[#c89b3c] bg-[#2a1f16] text-[#f2e8d5]'
                      : t.isAlive
                        ? 'border-[#3d3126] bg-[#110e0c] text-[#cfc3ad]'
                        : 'border-[#2a221c] bg-[#0d0b0a] text-[#6e6252] line-through'
                  }`}
                >
                  {t.name} ({t.isAlive ? `${t.healthPct}%` : 'KO'})
                </button>
              );
            })}
          </div>
        )}

        {spectator.cameraMode === 'free' && (
          <div className="text-[10px] text-[#a69882] text-center">
            Free Cam: Drag Mouse / Touch to Look · WASD / Joystick to Fly · Space / Q Height
          </div>
        )}
      </div>
    </div>
  );
};
