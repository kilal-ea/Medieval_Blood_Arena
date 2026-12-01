import React from 'react';
import { Volume2, VolumeX, Pause, RotateCcw, Home, Wifi } from 'lucide-react';
import type { DummyHitZone, MatchHudSnapshot, WeaponType } from '../core/types';
import { WEAPON_CATALOG } from '../weapons/WeaponCatalog';

interface GameHUDProps {
  hud: MatchHudSnapshot;
  muted: boolean;
  showTelemetry: boolean;
  isTouchDevice?: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onResetTraining: () => void;
  onMainMenu: () => void;
}

function weaponLabel(type: WeaponType | null): string {
  return type ? WEAPON_CATALOG[type].label : 'Empty Hand';
}

function zoneLabel(zone: DummyHitZone | null): string {
  if (!zone) return '—';
  if (zone === 'head') return 'Head';
  if (zone === 'torso') return 'Torso';
  if (zone === 'left_arm') return 'Left Arm';
  return 'Right Arm';
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  muted,
  showTelemetry,
  isTouchDevice = false,
  onToggleMute,
  onPause,
  onResetTraining,
  onMainMenu,
}) => {
  const { player, opponents } = hud;
  const isFreeTraining = hud.mode === 'free_training';
  const isSpectating = Boolean(hud.spectator?.active);
  const isUnarmed = !player.leftWeapon && !player.rightWeapon;
  const handModeLabel = hud.dualHandActive
    ? 'DUAL'
    : hud.activeUnarmedHand === 'left'
      ? 'L HAND'
      : 'R HAND';
  const hpPct = Math.max(0, Math.min(100, (player.health / player.maxHealth) * 100));
  const stamPct = Math.max(0, Math.min(100, (player.stamina / player.maxStamina) * 100));

  if (isFreeTraining) {
    const stats = hud.trainingStats;
    return (
      <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="w-60 sm:w-72 bg-[#14110f]/90 border border-[#4a3b2c] rounded px-3 py-2.5">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-medieval font-bold text-[#e6c373] tracking-wider uppercase">
                Free Training
              </span>
              <span className="tabular-nums text-[11px] text-[#b8aa93]">
                Stamina {player.stamina}%
              </span>
            </div>
            <div className="h-1.5 bg-[#262018] rounded-sm overflow-hidden mb-2">
              <div
                className="h-full bg-[#c89b3c] transition-[width] duration-75"
                style={{ width: `${stamPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#b8aa93] border-t border-[#2f261e] pt-1.5">
              <span className="truncate">
                R: <strong className="text-[#efe4cf]">{weaponLabel(player.rightWeapon)}</strong>
              </span>
              <span className="truncate ml-2">
                L: <strong className="text-[#efe4cf]">{weaponLabel(player.leftWeapon)}</strong>
              </span>
            </div>

            {isUnarmed && (
              <div className="mt-1 text-[10px] text-[#e6c373] font-semibold tracking-wide">
                Unarmed Control: {handModeLabel}
              </div>
            )}

            {!isTouchDevice && (
              <div className="mt-1.5 pt-1.5 border-t border-[#261f18] text-[10px] text-[#9b8d77] leading-snug">
                {isUnarmed
                  ? 'Mouse: Strike · F: Switch Hand · Hold X: Dual Hands · E/G: Grab Gear · Q: Guard · R: Reset'
                  : 'Mouse Move: Swing · E/G: Drop R/L · Hold Q: Guard · Hold RMB: Camera · Shift: Dodge · R: Reset'}
              </div>
            )}
          </div>

          <div className="hidden sm:flex flex-col items-center">
            <div className="bg-[#14110f]/90 border border-[#4a3b2c] rounded px-4 py-1.5 flex items-center gap-3 text-xs">
              <span className="font-medieval font-bold uppercase tracking-wider text-[#c89b3c]">
                Free Training
              </span>
              <span className="text-[#4a3b2c]">|</span>
              <span className="text-[#b8aa93] tabular-nums">
                {stats ? `${stats.sessionDurationSec}s` : '0s'}
              </span>
              {hud.freeLookActive && (
                <>
                  <span className="text-[#4a3b2c]">|</span>
                  <span className="text-[#7aa0c4] font-semibold">Camera Orbit</span>
                </>
              )}
            </div>
            {hud.statusText && (
              <div className="mt-2 px-3 py-1 rounded bg-[#1a1411]/95 border border-[#7c5c2b] text-xs font-medieval text-[#f2e8d5] tracking-wide">
                {hud.statusText}
              </div>
            )}
          </div>

          <div className="flex flex-col items-end gap-2">
            <div className="flex items-center gap-1.5 pointer-events-auto">
              <button
                onClick={onResetTraining}
                title="Restart Training (R)"
                className="px-2.5 py-1.5 rounded bg-[#14110f]/90 border border-[#4a3b2c] hover:border-[#c89b3c] text-xs text-[#e7dec8] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#c89b3c]" />
                <span className="hidden sm:inline">Restart</span>
              </button>
              <button
                onClick={onMainMenu}
                title="Return to Menu"
                className="px-2.5 py-1.5 rounded bg-[#14110f]/90 border border-[#4a3b2c] hover:border-[#c89b3c] text-xs text-[#e7dec8] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Home className="w-3.5 h-3.5 text-[#c89b3c]" />
                <span className="hidden sm:inline">Menu</span>
              </button>
              <button
                onClick={onToggleMute}
                title={muted ? 'Unmute Audio' : 'Mute Audio'}
                className="p-1.5 rounded bg-[#14110f]/90 border border-[#4a3b2c] hover:border-[#c89b3c] text-[#e7dec8] cursor-pointer"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-[#dc2626]" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[#c89b3c]" />
                )}
              </button>
              <button
                onClick={onPause}
                title="Pause (Tab)"
                className="p-1.5 rounded bg-[#14110f]/90 border border-[#4a3b2c] hover:border-[#c89b3c] text-[#e7dec8] cursor-pointer"
              >
                <Pause className="w-4 h-4 text-[#e7dec8]" />
              </button>
            </div>

            {stats && (
              <div className="w-48 sm:w-56 bg-[#14110f]/90 border border-[#4a3b2c] rounded px-3 py-2 text-[11px] tabular-nums">
                <div className="flex justify-between text-[#b8aa93] mb-1">
                  <span>Dummy Hits</span>
                  <strong className="text-[#e6c373]">{stats.totalHits}</strong>
                </div>
                <div className="flex justify-between text-[#b8aa93] mb-1">
                  <span>Last Region</span>
                  <strong className="text-[#efe4cf]">{zoneLabel(stats.lastZone)}</strong>
                </div>
                <div className="flex justify-between text-[#b8aa93] mb-1">
                  <span>Impact Speed</span>
                  <strong className="text-[#efe4cf]">{stats.lastImpactSpeed.toFixed(1)} m/s</strong>
                </div>
                <div className="flex justify-between text-[10px] text-[#9b8d77] border-t border-[#2f261e] pt-1">
                  <span>H {stats.headHits}</span>
                  <span>T {stats.torsoHits}</span>
                  <span>A {stats.armHits}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col items-center justify-center">
          <div className="w-1.5 h-1.5 rounded-full bg-[#e7dec8]/60" />
          {hud.nearbyWeapon && !player.isDead && (!player.rightWeapon || !player.leftWeapon) && (
            <div className="mt-4 px-3 py-1 rounded bg-[#14110f]/95 border border-[#c89b3c] text-[11px] text-[#f2e8d5]">
              Press{' '}
              {!player.rightWeapon && (
                <>
                  <strong>E</strong> (Right)
                </>
              )}
              {!player.rightWeapon && !player.leftWeapon ? ' or ' : ''}
              {!player.leftWeapon && (
                <>
                  <strong>G</strong> (Left)
                </>
              )}{' '}
              to pick up{' '}
              <span className="text-[#e6c373] font-semibold">
                {WEAPON_CATALOG[hud.nearbyWeapon].label}
              </span>
            </div>
          )}
        </div>

        <div className="flex justify-between items-end">
          {showTelemetry ? (
            <div className="bg-[#14110f]/90 border border-[#3d3126] rounded px-2.5 py-1 text-[10px] text-[#a69882] tabular-nums">
              {hud.fps} FPS · Physics {hud.physicsMs}ms · Bodies {hud.bodyCount}
            </div>
          ) : (
            <div />
          )}
        </div>
      </div>
    );
  }

  const isTeamMode = hud.mode === 'team_battle' || hud.mode === 'king_of_arena' || hud.mode === 'arena';
  const isFfa = hud.mode === 'ffa';
  const isKota = hud.mode === 'king_of_arena';
  const compactRoster = opponents.length > 3;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
      {/* Top Row: Player Status (Left) | Match/Team/KotA (Center) | Opponents & Actions (Right) */}
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        {/* Player Vitals Cluster (hidden if spectating) */}
        {!isSpectating ? (
          <div className="w-48 sm:w-64 bg-[#14110f]/90 border border-[#4a3b2c] rounded px-3 py-2.5">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-medieval font-bold text-[#efe4cf] tracking-wide truncate">
                {player.name.toUpperCase()}
              </span>
              <span className="tabular-nums font-semibold text-[#e6c373] shrink-0 ml-1">
                {player.health}/{player.maxHealth} HP
              </span>
            </div>
            <div className="h-2.5 bg-[#2a1d1a] rounded-sm overflow-hidden mb-1.5 border border-[#3d2924]">
              <div
                className="h-full bg-[#991b1b] transition-[width] duration-100"
                style={{ width: `${hpPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#b8aa93] mb-0.5">
              <span>Stamina</span>
              <span className="tabular-nums">{player.stamina}%</span>
            </div>
            <div className="h-1.5 bg-[#262018] rounded-sm overflow-hidden mb-2">
              <div
                className="h-full bg-[#c89b3c] transition-[width] duration-75"
                style={{ width: `${stamPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#b8aa93] border-t border-[#2f261e] pt-1.5">
              <span className="truncate">
                L: <strong className="text-[#e7dec8]">{weaponLabel(player.leftWeapon)}</strong>
              </span>
              <span className="truncate ml-2">
                R: <strong className="text-[#e7dec8]">{weaponLabel(player.rightWeapon)}</strong>
              </span>
            </div>
            {isUnarmed && (
              <div className="text-[10px] text-[#e6c373] font-semibold mt-0.5">
                Active Hand: {handModeLabel} {!isTouchDevice ? '(F Switch · X Dual)' : ''}
              </div>
            )}
            <div className="flex items-center justify-between text-[10px] text-[#9b8d77] mt-0.5 tabular-nums">
              <span>Balance: {player.balance}%</span>
              <span>Grip: {player.rightGripStrength}%</span>
            </div>
          </div>
        ) : (
          <div className="bg-[#14110f]/90 border border-[#c89b3c] rounded px-3 py-2 text-xs text-[#e6c373] font-medieval font-bold uppercase tracking-wider">
            Spectator Mode
          </div>
        )}

        {/* Center Mode / Team / KotA / Ping Display */}
        <div className="hidden sm:flex flex-col items-center gap-1.5">
          <div className="bg-[#14110f]/90 border border-[#4a3b2c] rounded px-4 py-1.5 flex items-center gap-3 text-xs">
            <span className="font-medieval font-bold uppercase tracking-wider text-[#c89b3c]">
              {hud.mode.replace(/_/g, ' ')}
            </span>

            {hud.mode === 'survival' && (
              <span className="tabular-nums text-[#efe4cf] font-semibold">Wave {hud.wave}</span>
            )}

            {isTeamMode && !isKota && (
              <span className="tabular-nums text-[#efe4cf] font-semibold">
                <span className="text-[#f87171]">A:{hud.teamAAlive ?? 0}</span>
                {' vs '}
                <span className="text-[#60a5fa]">B:{hud.teamBAlive ?? 0}</span>
              </span>
            )}

            {isFfa && (
              <span className="tabular-nums text-[#efe4cf] font-semibold">
                Alive {hud.ffaAliveCount ?? 0}/{hud.ffaTotalCount ?? 0}
              </span>
            )}

            {isKota && (
              <span className="tabular-nums font-semibold">
                <span className="text-[#f87171]">A {hud.teamAScore ?? 0}</span>
                {' / '}
                <span className="text-[#60a5fa]">B {hud.teamBScore ?? 0}</span>
                <span className="text-[#9b8d77] ml-1.5">/{hud.kotaTargetScore ?? 100}</span>
              </span>
            )}

            {!isKota && (
              <span className="tabular-nums text-[#efe4cf]">
                Kills <strong className="text-[#e6c373]">{hud.kills}</strong>
              </span>
            )}

            <span className="tabular-nums text-[#a69882]">
              {isKota && hud.kotaTimeRemainingSec !== undefined
                ? `${hud.kotaTimeRemainingSec}s`
                : `${Math.floor(hud.elapsedTime)}s`}
            </span>

            {hud.isMultiplayer && hud.networkPingMs !== null && hud.networkPingMs !== undefined && (
              <span className="flex items-center gap-1 text-[#84cc16] tabular-nums">
                <Wifi className="w-3 h-3" />
                {hud.networkPingMs}ms
              </span>
            )}
          </div>

          {isKota && (
            <div
              className={`px-3 py-0.5 rounded border text-[11px] font-semibold uppercase tracking-wider ${
                hud.kotaContested
                  ? 'bg-[#3b2912]/90 border-[#d97706] text-[#fcd34d]'
                  : hud.kotaZoneOwnerTeam === 0
                    ? 'bg-[#3b1515]/90 border-[#dc2626] text-[#fca5a5]'
                    : hud.kotaZoneOwnerTeam === 1
                      ? 'bg-[#15263d]/90 border-[#3b82f6] text-[#93c5fd]'
                      : 'bg-[#14110f]/90 border-[#4a3b2c] text-[#a69882]'
              }`}
            >
              {hud.kotaContested
                ? 'Zone Contested'
                : hud.kotaZoneOwnerTeam === 0
                  ? 'Team A Holding Ring'
                  : hud.kotaZoneOwnerTeam === 1
                    ? 'Team B Holding Ring'
                    : 'Center Ring Neutral'}
            </div>
          )}

          {hud.statusText && (
            <div className="px-3 py-1 rounded bg-[#1a1411]/95 border border-[#7c5c2b] text-xs font-medieval text-[#f2e8d5] tracking-wide">
              {hud.statusText}
            </div>
          )}
        </div>

        {/* Right: Opponents & Quick Action Buttons */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5 pointer-events-auto">
            {hud.mode === 'training' && (
              <button
                onClick={onResetTraining}
                title="Reset Training (R)"
                className="px-2.5 py-1.5 rounded bg-[#14110f]/90 border border-[#4a3b2c] hover:border-[#c89b3c] text-xs text-[#e7dec8] flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#c89b3c]" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )}
            <button
              onClick={onToggleMute}
              title={muted ? 'Unmute Audio' : 'Mute Audio'}
              className="p-1.5 rounded bg-[#14110f]/90 border border-[#4a3b2c] hover:border-[#c89b3c] text-[#e7dec8] cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-[#dc2626]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#c89b3c]" />
              )}
            </button>
            <button
              onClick={onPause}
              title="Pause (Tab)"
              className="p-1.5 rounded bg-[#14110f]/90 border border-[#4a3b2c] hover:border-[#c89b3c] text-[#e7dec8] cursor-pointer"
            >
              <Pause className="w-4 h-4 text-[#e7dec8]" />
            </button>
          </div>

          {/* Opponent Health Bars (compact scrollable when >3 fighters) */}
          <div
            className={`flex flex-col gap-1 w-44 sm:w-56 ${
              compactRoster ? 'max-h-40 overflow-y-auto pr-0.5' : ''
            }`}
          >
            {opponents.slice(0, isTouchDevice ? 4 : 9).map((opp) => {
              const ohp = Math.max(0, Math.min(100, (opp.health / opp.maxHealth) * 100));
              const isTeamA = opp.teamId === 0;
              return (
                <div
                  key={opp.id}
                  className="bg-[#14110f]/90 border border-[#4a3b2c] rounded px-2 py-1"
                >
                  <div className="flex items-center justify-between text-[10px] mb-0.5">
                    <span className="font-medieval font-semibold text-[#e7dec8] truncate">
                      {isTeamMode ? (isTeamA ? '[A] ' : '[B] ') : ''}
                      {opp.name}
                    </span>
                    <span className="tabular-nums text-[#cf665b] font-semibold ml-1 shrink-0">
                      {opp.isDead ? 'KO' : `${opp.health}`}
                    </span>
                  </div>
                  <div className="h-1.5 bg-[#2a1d1a] rounded-sm overflow-hidden">
                    <div
                      className={`h-full transition-[width] duration-100 ${
                        isTeamMode && isTeamA ? 'bg-[#3b82f6]' : 'bg-[#b91c1c]'
                      }`}
                      style={{ width: `${ohp}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Subtle Center Crosshair & Contextual Weapon Pickup Prompt (hidden while spectating) */}
      {!isSpectating ? (
        <div className="flex flex-col items-center justify-center">
          <div className="w-1.5 h-1.5 rounded-full bg-[#e7dec8]/60" />
          {hud.nearbyWeapon && !player.isDead && (!player.rightWeapon || !player.leftWeapon) && (
            <div className="mt-4 px-3 py-1 rounded bg-[#14110f]/95 border border-[#c89b3c] text-[11px] text-[#f2e8d5]">
              Press{' '}
              {!player.rightWeapon && (
                <>
                  <strong>E</strong> (Right)
                </>
              )}
              {!player.rightWeapon && !player.leftWeapon ? ' or ' : ''}
              {!player.leftWeapon && (
                <>
                  <strong>G</strong> (Left)
                </>
              )}{' '}
              to pick up{' '}
              <span className="text-[#e6c373] font-semibold">
                {WEAPON_CATALOG[hud.nearbyWeapon].label}
              </span>
            </div>
          )}
          {player.isKnockedDown && !player.isDead && (
            <div className="mt-2 px-3 py-1 rounded bg-[#7f1d1d]/90 border border-[#c89b3c] text-xs font-medieval text-[#f8efe0]">
              KNOCKED DOWN — Recovering balance...
            </div>
          )}
        </div>
      ) : (
        <div />
      )}

      {/* Bottom Telemetry (only when toggled on in Settings) */}
      <div className="flex justify-between items-end">
        {showTelemetry ? (
          <div className="bg-[#14110f]/90 border border-[#3d3126] rounded px-2.5 py-1 text-[10px] text-[#a69882] tabular-nums">
            {hud.fps} FPS · Physics {hud.physicsMs}ms · Bodies {hud.bodyCount}
          </div>
        ) : (
          <div />
        )}
      </div>
    </div>
  );
};
