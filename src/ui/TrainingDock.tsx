import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Shield, Swords } from 'lucide-react';
import type { WeaponType } from '../core/types';
import {
  EXPANSION_OFFHAND_SHIELDS,
  EXPANSION_PRIMARY_WEAPONS,
  WEAPON_CATALOG,
} from '../weapons/WeaponCatalog';

interface TrainingDockProps {
  onEquipWeapons: (right: WeaponType | null, left: WeaponType | null) => void;
  sparringPaused: boolean;
  onToggleSparring: () => void;
  isFreeTraining?: boolean;
  currentRightWeapon?: WeaponType | null;
  currentLeftWeapon?: WeaponType | null;
}

export const TrainingDock: React.FC<TrainingDockProps> = ({
  onEquipWeapons,
  sparringPaused,
  onToggleSparring,
  isFreeTraining = false,
  currentRightWeapon = null,
  currentLeftWeapon = null,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const rightW = currentRightWeapon;
  const activeShield = EXPANSION_OFFHAND_SHIELDS.includes(currentLeftWeapon as WeaponType)
    ? (currentLeftWeapon as WeaponType)
    : null;

  const selectWeapon = (w: WeaponType) => {
    const spec = WEAPON_CATALOG[w];
    const nextLeft = spec.dualWieldPair ? spec.dualWieldPair : spec.twoHanded ? null : activeShield;
    onEquipWeapons(w, nextLeft);
  };

  const selectUnarmed = () => {
    onEquipWeapons(null, null);
  };

  const selectShield = (s: WeaponType | null) => {
    const spec = rightW ? WEAPON_CATALOG[rightW] : null;
    if (spec?.twoHanded || spec?.dualWieldPair) return;
    onEquipWeapons(rightW, s);
  };

  return (
    <div
      className={`fixed ${isFreeTraining ? 'bottom-3' : 'bottom-4'} left-1/2 -translate-x-1/2 z-20 flex flex-col items-center pointer-events-auto max-w-[96vw]`}
    >
      <button
        onClick={() => setCollapsed((c) => !c)}
        className="px-3 py-1 rounded-t bg-[#1a1512] border border-b-0 border-[#4a3b2c] text-[11px] text-[#c89b3c] flex items-center gap-1 cursor-pointer"
      >
        {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        {collapsed ? 'Arsenal' : 'Hide Arsenal'}
      </button>

      {!collapsed && (
        <div className="bg-[#14110f]/95 border border-[#4a3b2c] rounded px-2.5 py-2 flex flex-col gap-1.5 shadow-xl max-w-full">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <Swords className="w-3.5 h-3.5 text-[#c89b3c] shrink-0" />
            {EXPANSION_PRIMARY_WEAPONS.map((w) => (
              <button
                key={w}
                onClick={() => selectWeapon(w)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  rightW === w
                    ? 'bg-[#7f1d1d] border-[#c89b3c] text-[#f8efe0]'
                    : 'bg-[#1c1714] border-[#3d3126] text-[#cfc3ad] hover:border-[#c89b3c]'
                }`}
              >
                {WEAPON_CATALOG[w].label}
              </button>
            ))}

            <button
              onClick={selectUnarmed}
              className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                rightW === null && !activeShield
                  ? 'bg-[#7f1d1d] border-[#c89b3c] text-[#f8efe0]'
                  : 'bg-[#1c1714] border-[#3d3126] text-[#cfc3ad] hover:border-[#c89b3c]'
              }`}
            >
              Unarmed
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-[#261f18] pt-1.5">
            <Shield className="w-3 h-3 text-[#c89b3c]" />
            <button
              onClick={() => selectShield(null)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer ${
                !activeShield
                  ? 'bg-[#2a2118] border-[#c89b3c] text-[#f2e8d5]'
                  : 'bg-[#1c1714] border-[#3d3126] text-[#9b8d77]'
              }`}
            >
              No Shield
            </button>
            {EXPANSION_OFFHAND_SHIELDS.map((s) => (
              <button
                key={s}
                onClick={() => selectShield(activeShield === s ? null : s)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer ${
                  activeShield === s
                    ? 'bg-[#28364a] border-[#c89b3c] text-[#f2e8d5]'
                    : 'bg-[#1c1714] border-[#3d3126] text-[#cfc3ad]'
                }`}
              >
                {WEAPON_CATALOG[s].label}
              </button>
            ))}

            {!isFreeTraining && (
              <button
                onClick={onToggleSparring}
                className={`px-2.5 py-0.5 rounded text-[11px] font-medium border cursor-pointer whitespace-nowrap ml-1 ${
                  sparringPaused
                    ? 'bg-[#1c1714] border-[#3d3126] text-[#a69882]'
                    : 'bg-[#2c3e26] border-[#6b8e4e] text-[#eef5e6]'
                }`}
              >
                Partner: {sparringPaused ? 'Passive' : 'Active'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
