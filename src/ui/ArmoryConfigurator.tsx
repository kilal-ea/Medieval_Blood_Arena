import React from 'react';
import {
  X,
  Swords,
  Shield,
  Crown,
  Users,
  Sparkles,
  Play,
  Map as MapIcon,
} from 'lucide-react';
import type {
  AiDifficulty,
  ArenaId,
  CharacterArchetypeId,
  CharacterCustomization,
  GameModeId,
  MatchLaunchConfig,
  WeaponType,
} from '../core/types';
import { ARENA_LIST } from '../environments/ArenaBuilder';
import {
  ARMOR_TIER_OPTIONS,
  BOOT_OPTIONS,
  CHARACTER_ARCHETYPE_LIST,
  CHARACTER_ARCHETYPES,
  COLOR_SWATCHES,
  GAUNTLET_OPTIONS,
  HELMET_OPTIONS,
  HERALDRY_OPTIONS,
  METAL_TINT_SWATCHES,
} from '../humanoid/CharacterCatalog';
import {
  EXPANSION_OFFHAND_SHIELDS,
  EXPANSION_PRIMARY_WEAPONS,
  WEAPON_CATALOG,
} from '../weapons/WeaponCatalog';

interface ArmoryConfiguratorProps {
  config: MatchLaunchConfig;
  loadoutOnly?: boolean;
  onChange: (next: MatchLaunchConfig) => void;
  onStartMatch?: () => void;
  onSaveLoadout?: () => void;
  onClose: () => void;
}

const SKIRMISH_MODES: Array<{ id: GameModeId; label: string; subtitle: string }> = [
  { id: 'duel', label: 'Honor Duel', subtitle: '1v1 Arena' },
  { id: 'team_battle', label: 'Team Battle', subtitle: '1..5 vs 1..5' },
  { id: 'ffa', label: 'Free-For-All', subtitle: '2..10 Fighters' },
  { id: 'king_of_arena', label: 'King of the Arena', subtitle: 'Capture Zone' },
  { id: 'training', label: 'Training Yard', subtitle: 'Spar & Dummy' },
  { id: 'survival', label: 'Survival', subtitle: 'Endless Waves' },
  { id: 'arena', label: 'Grand Melee', subtitle: '2v3 Chaos' },
];

const DIFFICULTIES: Array<{ id: AiDifficulty; label: string }> = [
  { id: 'easy', label: 'Squire' },
  { id: 'normal', label: 'Veteran' },
  { id: 'hard', label: 'Master' },
  { id: 'champion', label: 'Champion' },
];

export const ArmoryConfigurator: React.FC<ArmoryConfiguratorProps> = ({
  config,
  loadoutOnly = false,
  onChange,
  onStartMatch,
  onSaveLoadout,
  onClose,
}) => {
  const custom = config.playerCustomization;
  const weaponSpec = WEAPON_CATALOG[config.playerWeapon];
  const offhandLocked = Boolean(weaponSpec.twoHanded || weaponSpec.dualWieldPair);

  const updateCustom = (patch: Partial<CharacterCustomization>) => {
    onChange({
      ...config,
      playerCustomization: {
        ...custom,
        ...patch,
      },
    });
  };

  const selectArchetype = (archId: CharacterArchetypeId) => {
    const spec = CHARACTER_ARCHETYPES[archId];
    onChange({
      ...config,
      playerCustomization: { ...spec.defaultCustomization },
      playerWeapon: spec.defaultWeapon,
      playerOffhand: spec.defaultOffhand,
    });
  };

  const selectPrimaryWeapon = (w: WeaponType) => {
    const spec = WEAPON_CATALOG[w];
    const nextOffhand =
      spec.twoHanded || spec.dualWieldPair ? null : config.playerOffhand;
    onChange({
      ...config,
      playerWeapon: w,
      playerOffhand: nextOffhand,
    });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/82 p-3 sm:p-5">
      <div className="w-full max-w-5xl max-h-[92vh] bg-[#15110f] border-2 border-[#c89b3c] rounded-md shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-[#3d3126] bg-[#1b1512]">
          <div className="flex items-center gap-2.5">
            <Swords className="w-5 h-5 text-[#c89b3c]" />
            <div>
              <h2 className="font-medieval text-lg sm:text-xl font-bold text-[#f2e8d5] tracking-wide">
                {loadoutOnly ? 'Warrior Armory & Loadout' : 'Skirmish Setup & Armory'}
              </h2>
              <p className="text-[11px] text-[#a69882]">
                Customize your warrior, arsenal, battlefield, and combat rules
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-11 min-h-11 flex items-center justify-center rounded border border-[#3d3126] hover:border-[#c89b3c] text-[#d9ccb4] cursor-pointer"
            aria-label="Close Armory"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* Fighter Identity & Archetype */}
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Crown className="w-4 h-4 text-[#c89b3c]" />
                <h3 className="font-medieval text-sm font-bold uppercase tracking-wider text-[#e6c373]">
                  1. Fighter Archetype &amp; Name
                </h3>
              </div>
              <input
                type="text"
                maxLength={20}
                value={config.playerName}
                onChange={(e) => onChange({ ...config, playerName: e.target.value })}
                placeholder="Fighter Name"
                className="w-full sm:w-56 px-3 py-2 rounded bg-[#0f0c0b] border border-[#4a3b2c] focus:border-[#c89b3c] outline-none text-sm text-[#f2e8d5]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {CHARACTER_ARCHETYPE_LIST.map((arch) => {
                const selected = custom.archetype === arch.id;
                return (
                  <button
                    key={arch.id}
                    type="button"
                    onClick={() => selectArchetype(arch.id)}
                    className={`min-h-11 text-left p-3 rounded border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#2a1d17] border-[#c89b3c] shadow-inner'
                        : 'bg-[#110e0c] border-[#3d3126] hover:border-[#7c5c2b]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medieval text-sm font-bold text-[#f2e8d5]">
                        {arch.label}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-[#c89b3c]">
                        {arch.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#a69882] mt-1 line-clamp-2">
                      {arch.description}
                    </p>
                    <div className="flex gap-3 mt-2 text-[10px] text-[#cfc3ad] tabular-nums">
                      <span>HP {arch.maxHealth}</span>
                      <span>Spd {Math.round(arch.moveSpeedMult * 100)}%</span>
                      <span>Poise {Math.round(arch.balanceResist * 100)}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Modular Armor & Colors */}
          <section className="space-y-3 border-t border-[#2d241c] pt-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#c89b3c]" />
              <h3 className="font-medieval text-sm font-bold uppercase tracking-wider text-[#e6c373]">
                2. Armor, Helmet &amp; Heraldry
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="flex flex-col gap-1">
                <span className="text-[#a69882] uppercase tracking-wider text-[10px]">Helmet</span>
                <select
                  value={custom.helmetStyle}
                  onChange={(e) =>
                    updateCustom({ helmetStyle: e.target.value as CharacterCustomization['helmetStyle'] })
                  }
                  className="min-h-11 px-2.5 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5]"
                >
                  {HELMET_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[#a69882] uppercase tracking-wider text-[10px]">Armor Tier</span>
                <select
                  value={custom.armorTier}
                  onChange={(e) =>
                    updateCustom({ armorTier: e.target.value as CharacterCustomization['armorTier'] })
                  }
                  className="min-h-11 px-2.5 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5]"
                >
                  {ARMOR_TIER_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[#a69882] uppercase tracking-wider text-[10px]">Gauntlets</span>
                <select
                  value={custom.gauntletStyle}
                  onChange={(e) =>
                    updateCustom({
                      gauntletStyle: e.target.value as CharacterCustomization['gauntletStyle'],
                    })
                  }
                  className="min-h-11 px-2.5 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5]"
                >
                  {GAUNTLET_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[#a69882] uppercase tracking-wider text-[10px]">Boots &amp; Emblem</span>
                <div className="flex gap-2">
                  <select
                    value={custom.bootStyle}
                    onChange={(e) =>
                      updateCustom({ bootStyle: e.target.value as CharacterCustomization['bootStyle'] })
                    }
                    className="flex-1 min-h-11 px-2 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5]"
                  >
                    {BOOT_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={custom.heraldryEmblem}
                    onChange={(e) =>
                      updateCustom({
                        heraldryEmblem: e.target.value as CharacterCustomization['heraldryEmblem'],
                      })
                    }
                    className="flex-1 min-h-11 px-2 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5]"
                  >
                    {HERALDRY_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#a69882] mb-1.5">
                  Primary Surcoat Color
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {COLOR_SWATCHES.map((hex) => (
                    <button
                      key={`pri_${hex}`}
                      type="button"
                      onClick={() => updateCustom({ primaryColor: hex })}
                      className={`w-8 h-8 rounded border-2 cursor-pointer ${
                        custom.primaryColor === hex ? 'border-[#f2e8d5] scale-105' : 'border-[#3d3126]'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Primary color ${hex}`}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#a69882] mb-1.5">
                  Trim &amp; Accent Color
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {COLOR_SWATCHES.map((hex) => (
                    <button
                      key={`sec_${hex}`}
                      type="button"
                      onClick={() => updateCustom({ secondaryColor: hex })}
                      className={`w-8 h-8 rounded border-2 cursor-pointer ${
                        custom.secondaryColor === hex ? 'border-[#f2e8d5] scale-105' : 'border-[#3d3126]'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Trim color ${hex}`}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#a69882] mb-1.5">
                  Armor Metal Tint
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {METAL_TINT_SWATCHES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => updateCustom({ metalTint: m.id })}
                      className={`px-2.5 py-1.5 rounded border text-[11px] flex items-center gap-1.5 cursor-pointer ${
                        custom.metalTint === m.id
                          ? 'border-[#c89b3c] bg-[#2a2118] text-[#f2e8d5]'
                          : 'border-[#3d3126] bg-[#110e0c] text-[#a69882]'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-black/40"
                        style={{ backgroundColor: m.id }}
                      />
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* 10-Weapon System & Offhand Shields */}
          <section className="space-y-3 border-t border-[#2d241c] pt-4">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#c89b3c]" />
              <h3 className="font-medieval text-sm font-bold uppercase tracking-wider text-[#e6c373]">
                3. Primary Weapon &amp; Offhand Shield
              </h3>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {EXPANSION_PRIMARY_WEAPONS.map((wType) => {
                const spec = WEAPON_CATALOG[wType];
                const selected = config.playerWeapon === wType;
                const badge = spec.twoHanded
                  ? '2-Hand'
                  : spec.dualWieldPair
                    ? 'Dual'
                    : spec.hasChainPhysics
                      ? 'Chain'
                      : '1-Hand';
                return (
                  <button
                    key={wType}
                    type="button"
                    onClick={() => selectPrimaryWeapon(wType)}
                    className={`min-h-11 p-2.5 rounded border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#5c1616] border-[#c89b3c] text-[#f8efe0]'
                        : 'bg-[#110e0c] border-[#3d3126] text-[#cfc3ad] hover:border-[#7c5c2b]'
                    }`}
                  >
                    <div className="font-semibold text-xs truncate">{spec.label}</div>
                    <div className="flex items-center justify-between text-[10px] text-[#b8aa93] mt-1">
                      <span>DMG {spec.baseDamage}</span>
                      <span className="text-[#e6c373]">{badge}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-[#a69882] mr-1">Offhand:</span>
              <button
                type="button"
                disabled={offhandLocked}
                onClick={() => onChange({ ...config, playerOffhand: null })}
                className={`min-h-11 px-3 rounded border text-xs font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  !config.playerOffhand
                    ? 'bg-[#2a2118] border-[#c89b3c] text-[#f2e8d5]'
                    : 'bg-[#110e0c] border-[#3d3126] text-[#a69882]'
                }`}
              >
                None
              </button>
              {EXPANSION_OFFHAND_SHIELDS.map((sType) => {
                const spec = WEAPON_CATALOG[sType];
                const selected = config.playerOffhand === sType;
                return (
                  <button
                    key={sType}
                    type="button"
                    disabled={offhandLocked}
                    onClick={() => onChange({ ...config, playerOffhand: sType })}
                    className={`min-h-11 px-3 rounded border text-xs font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      selected
                        ? 'bg-[#25364a] border-[#c89b3c] text-[#f2e8d5]'
                        : 'bg-[#110e0c] border-[#3d3126] text-[#cfc3ad] hover:border-[#7c5c2b]'
                    }`}
                  >
                    {spec.label}
                  </button>
                );
              })}
              {offhandLocked && (
                <span className="text-[11px] text-[#c89b3c]">
                  ({weaponSpec.label} occupies both hands)
                </span>
              )}
            </div>
          </section>

          {/* Arena & Match Rules (Hidden when editing multiplayer loadout only) */}
          {!loadoutOnly && (
            <>
              <section className="space-y-3 border-t border-[#2d241c] pt-4">
                <div className="flex items-center gap-2">
                  <MapIcon className="w-4 h-4 text-[#c89b3c]" />
                  <h3 className="font-medieval text-sm font-bold uppercase tracking-wider text-[#e6c373]">
                    4. Arena &amp; Game Mode
                  </h3>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                  {ARENA_LIST.map((arena) => {
                    const selected = config.arena === arena.id;
                    return (
                      <button
                        key={arena.id}
                        type="button"
                        onClick={() => onChange({ ...config, arena: arena.id as ArenaId })}
                        className={`min-h-11 p-2.5 rounded border text-left cursor-pointer ${
                          selected
                            ? 'bg-[#2a2118] border-[#c89b3c] text-[#f2e8d5]'
                            : 'bg-[#110e0c] border-[#3d3126] text-[#cfc3ad] hover:border-[#7c5c2b]'
                        }`}
                      >
                        <div className="font-medieval text-xs font-bold truncate">{arena.label}</div>
                        <div className="text-[10px] text-[#9b8d77] mt-0.5 line-clamp-2">
                          {arena.description}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  {SKIRMISH_MODES.map((m) => {
                    const selected = config.mode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChange({ ...config, mode: m.id })}
                        className={`min-h-11 px-3 py-2 rounded border text-left cursor-pointer ${
                          selected
                            ? 'bg-[#5c1616] border-[#c89b3c] text-[#f8efe0]'
                            : 'bg-[#110e0c] border-[#3d3126] text-[#cfc3ad] hover:border-[#7c5c2b]'
                        }`}
                      >
                        <div className="font-medieval text-xs font-bold">{m.label}</div>
                        <div className="text-[10px] text-[#b8aa93]">{m.subtitle}</div>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="space-y-3 border-t border-[#2d241c] pt-4">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#c89b3c]" />
                  <h3 className="font-medieval text-sm font-bold uppercase tracking-wider text-[#e6c373]">
                    5. Combatants &amp; AI Tuning
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#a69882]">AI Skill:</span>
                    {DIFFICULTIES.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => onChange({ ...config, aiDifficulty: d.id })}
                        className={`min-h-11 px-3 rounded border cursor-pointer ${
                          config.aiDifficulty === d.id
                            ? 'bg-[#2a2118] border-[#c89b3c] text-[#f2e8d5]'
                            : 'bg-[#110e0c] border-[#3d3126] text-[#9b8d77]'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>

                  {(config.mode === 'team_battle' || config.mode === 'king_of_arena') && (
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2">
                        <span className="text-[#e7dec8]">Team A (1-5):</span>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={config.teamASize}
                          onChange={(e) =>
                            onChange({
                              ...config,
                              teamASize: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                            })
                          }
                          className="w-16 min-h-11 px-2 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5] text-center"
                        />
                      </label>
                      <label className="flex items-center gap-2">
                        <span className="text-[#e7dec8]">Team B (1-5):</span>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={config.teamBSize}
                          onChange={(e) =>
                            onChange({
                              ...config,
                              teamBSize: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                            })
                          }
                          className="w-16 min-h-11 px-2 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5] text-center"
                        />
                      </label>
                    </div>
                  )}

                  {config.mode === 'ffa' && (
                    <label className="flex items-center gap-2">
                      <span className="text-[#e7dec8]">Total Fighters (2-10):</span>
                      <input
                        type="number"
                        min={2}
                        max={10}
                        value={config.ffaCount}
                        onChange={(e) =>
                          onChange({
                            ...config,
                            ffaCount: Math.max(2, Math.min(10, Number(e.target.value) || 6)),
                          })
                        }
                        className="w-16 min-h-11 px-2 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5] text-center"
                      />
                    </label>
                  )}

                  {config.mode === 'king_of_arena' && (
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2">
                        <span className="text-[#e7dec8]">Capture Target:</span>
                        <input
                          type="number"
                          min={40}
                          max={300}
                          step={10}
                          value={config.kotaScoreLimit}
                          onChange={(e) =>
                            onChange({
                              ...config,
                              kotaScoreLimit: Math.max(40, Math.min(300, Number(e.target.value) || 100)),
                            })
                          }
                          className="w-20 min-h-11 px-2 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5] text-center"
                        />
                      </label>
                      <label className="flex items-center gap-2">
                        <span className="text-[#e7dec8]">Timer (sec):</span>
                        <input
                          type="number"
                          min={60}
                          max={300}
                          step={15}
                          value={config.kotaDurationSec}
                          onChange={(e) =>
                            onChange({
                              ...config,
                              kotaDurationSec: Math.max(60, Math.min(300, Number(e.target.value) || 120)),
                            })
                          }
                          className="w-20 min-h-11 px-2 rounded bg-[#0f0c0b] border border-[#4a3b2c] text-[#f2e8d5] text-center"
                        />
                      </label>
                    </div>
                  )}

                  {config.mode === 'training' && (
                    <label className="flex items-center gap-2 cursor-pointer min-h-11 px-2">
                      <input
                        type="checkbox"
                        checked={Boolean(config.trainingPassive)}
                        onChange={(e) => onChange({ ...config, trainingPassive: e.target.checked })}
                        className="accent-[#c89b3c] w-4 h-4"
                      />
                      <span className="text-[#e7dec8]">Start Sparring Partner Passive</span>
                    </label>
                  )}
                </div>
              </section>
            </>
          )}
        </div>

        {/* Footer CTA */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-[#3d3126] bg-[#1b1512]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 rounded border border-[#4a3b2c] bg-[#14110f] hover:border-[#c89b3c] text-xs font-semibold text-[#d9ccb4] cursor-pointer"
          >
            Cancel
          </button>

          {loadoutOnly ? (
            <button
              type="button"
              onClick={() => {
                onSaveLoadout?.();
                onClose();
              }}
              className="min-h-11 px-6 rounded border border-[#c89b3c] bg-[#7f1d1d] hover:bg-[#991b1b] font-medieval font-bold text-sm text-[#f8efe0] cursor-pointer"
            >
              Save Loadout
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartMatch}
              className="min-h-11 px-6 rounded border border-[#c89b3c] bg-[#7f1d1d] hover:bg-[#991b1b] font-medieval font-bold text-sm text-[#f8efe0] flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current text-[#e6c373]" />
              Enter Arena
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
