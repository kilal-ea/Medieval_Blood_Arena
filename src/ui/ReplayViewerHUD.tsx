import React from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Film,
} from 'lucide-react';
import type {
  ReplayPlaybackState,
  ReplaySpeed,
  SpectatorCameraMode,
} from '../core/types';

interface ReplayViewerHUDProps {
  state: ReplayPlaybackState;
  onTogglePlay: () => void;
  onRestart: () => void;
  onSeek: (timeSec: number) => void;
  onSeekEvent: (eventId: string) => void;
  onSetSpeed: (speed: ReplaySpeed) => void;
  onSetCameraMode: (mode: SpectatorCameraMode) => void;
  onCycleTarget: (dir: 1 | -1) => void;
  onExit: () => void;
}

const SPEEDS: ReplaySpeed[] = [0.25, 0.5, 1, 2, 4];
const CAM_MODES: Array<{ id: SpectatorCameraMode; label: string }> = [
  { id: 'follow', label: 'Follow' },
  { id: 'free', label: 'Free' },
  { id: 'cinematic', label: 'Orbit' },
];

function formatSec(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return mins > 0 ? `${mins}:${rem}` : `${rem}s`;
}

export const ReplayViewerHUD: React.FC<ReplayViewerHUDProps> = ({
  state,
  onTogglePlay,
  onRestart,
  onSeek,
  onSeekEvent,
  onSetSpeed,
  onSetCameraMode,
  onCycleTarget,
  onExit,
}) => {
  const targetFighter =
    state.fighters.find((f) => f.id === state.targetFighterId) ?? state.fighters[0] ?? null;

  return (
    <div className="fixed inset-0 z-25 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pointer-events-auto">
        <div className="px-3.5 py-2 rounded bg-[#14110f]/92 border border-[#c89b3c] flex items-center gap-2.5">
          <Film className="w-4 h-4 text-[#c89b3c]" />
          <span className="font-medieval text-sm font-bold text-[#e6c373] uppercase tracking-wider">
            Combat Replay
          </span>
          <span className="text-xs text-[#cfc3ad] tabular-nums">
            {formatSec(state.currentTime)} / {formatSec(state.duration)}
          </span>
        </div>

        <button
          type="button"
          onClick={onExit}
          className="min-h-11 px-4 rounded bg-[#14110f]/95 border border-[#c89b3c] hover:bg-[#7f1d1d] text-xs font-semibold text-[#f8efe0] flex items-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Exit Replay
        </button>
      </div>

      {/* Bottom Playback Scrubber & Controls */}
      <div className="w-full max-w-4xl mx-auto bg-[#14110f]/95 border border-[#c89b3c] rounded-md p-3 sm:p-4 shadow-2xl space-y-3 pointer-events-auto">
        {/* Timeline Scrubber + Event Marker Pins */}
        <div className="space-y-1">
          <div className="relative h-6 flex items-center">
            <input
              type="range"
              min={0}
              max={Math.max(0.1, state.duration)}
              step={0.05}
              value={state.currentTime}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="w-full accent-[#c89b3c] cursor-pointer"
              aria-label="Replay Timeline"
            />
          </div>

          {state.events.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="text-[10px] uppercase tracking-wider text-[#9b8d77] shrink-0">
                Key Moments:
              </span>
              {state.events.slice(0, 18).map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onSeekEvent(ev.id)}
                  className="px-2 py-0.5 rounded border border-[#4a3b2c] hover:border-[#c89b3c] bg-[#1c1714] text-[10px] text-[#e7dec8] whitespace-nowrap cursor-pointer"
                  title={`${ev.label} (${ev.time.toFixed(1)}s)`}
                >
                  {ev.time.toFixed(1)}s · {ev.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Transport, Speed & Camera Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTogglePlay}
              className="min-w-11 min-h-11 px-3 rounded border border-[#c89b3c] bg-[#7f1d1d] hover:bg-[#991b1b] text-xs font-bold text-[#f8efe0] flex items-center gap-1.5 cursor-pointer"
            >
              {state.playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {state.playing ? 'Pause' : 'Play'}
            </button>

            <button
              type="button"
              onClick={onRestart}
              className="min-w-11 min-h-11 flex items-center justify-center rounded border border-[#4a3b2c] hover:border-[#c89b3c] bg-[#1c1714] text-[#e7dec8] cursor-pointer"
              aria-label="Restart Replay"
            >
              <RotateCcw className="w-4 h-4 text-[#c89b3c]" />
            </button>

            <div className="flex items-center rounded border border-[#3d3126] overflow-hidden ml-1">
              {SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onSetSpeed(spd)}
                  className={`min-h-11 px-2 text-xs tabular-nums cursor-pointer ${
                    state.speed === spd
                      ? 'bg-[#2a2118] text-[#e6c373] font-bold'
                      : 'bg-[#14110f] text-[#a69882] hover:text-[#e7dec8]'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onCycleTarget(-1)}
              className="min-w-11 min-h-11 flex items-center justify-center rounded border border-[#4a3b2c] bg-[#1c1714] hover:border-[#c89b3c] text-[#e7dec8] cursor-pointer"
              aria-label="Previous Fighter"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2.5 py-1.5 rounded bg-[#0e0c0b] border border-[#3d3126] text-xs text-[#f2e8d5] min-w-24 text-center truncate">
              {targetFighter ? targetFighter.name : 'Arena'}
            </span>
            <button
              type="button"
              onClick={() => onCycleTarget(1)}
              className="min-w-11 min-h-11 flex items-center justify-center rounded border border-[#4a3b2c] bg-[#1c1714] hover:border-[#c89b3c] text-[#e7dec8] cursor-pointer"
              aria-label="Next Fighter"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {CAM_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSetCameraMode(m.id)}
                className={`min-h-11 px-2.5 rounded border text-xs cursor-pointer ${
                  state.cameraMode === m.id
                    ? 'bg-[#2a2118] border-[#c89b3c] text-[#e6c373] font-semibold'
                    : 'bg-[#1c1714] border-[#3d3126] text-[#cfc3ad]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
