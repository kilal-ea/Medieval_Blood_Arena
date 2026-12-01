import React, { useRef, useState } from 'react';
import { Shield, Swords, Eye, RotateCcw, ArrowUp } from 'lucide-react';
import type { GameSettings } from '../core/types';
import type { InputManager } from '../controls/InputManager';

interface MobileControlsProps {
  input: InputManager;
  settings: GameSettings;
  isFreeTraining?: boolean;
  isUnarmed?: boolean;
  isSpectator?: boolean;
  hasRightWeapon?: boolean;
  hasLeftWeapon?: boolean;
}

export const MobileControls: React.FC<MobileControlsProps> = ({
  input,
  settings,
  isFreeTraining = false,
  isUnarmed = false,
  isSpectator = false,
  hasRightWeapon = false,
  hasLeftWeapon = false,
}) => {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [weaponActive, setWeaponActive] = useState(false);
  const [leftHandActive, setLeftHandActive] = useState(false);
  const [guardActive, setGuardActive] = useState(false);
  const [cameraToggleMode, setCameraToggleMode] = useState(false);

  const joyOrigin = useRef<{ x: number; y: number } | null>(null);
  const joyTouchId = useRef<number | null>(null);

  const weaponLast = useRef<{ x: number; y: number } | null>(null);
  const weaponTouchId = useRef<number | null>(null);

  const leftHandLast = useRef<{ x: number; y: number } | null>(null);
  const leftHandTouchId = useRef<number | null>(null);

  const camLast = useRef<{ x: number; y: number } | null>(null);
  const camTouchId = useRef<number | null>(null);

  const guardTouchId = useRef<number | null>(null);

  const isCompact = settings.mobileLayout === 'compact';
  const maxRadius = isCompact ? 36 : 42;

  // --- Left Virtual Analog Joystick ---
  const onJoyStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (joyTouchId.current !== null) return;
    const t = e.changedTouches[0];
    joyTouchId.current = t.identifier;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    joyOrigin.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  };

  const onJoyMove = (e: React.TouchEvent) => {
    if (!joyOrigin.current || joyTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === joyTouchId.current) {
        const dx = t.clientX - joyOrigin.current.x;
        const dy = t.clientY - joyOrigin.current.y;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(maxRadius, dist);
        const ang = Math.atan2(dy, dx);
        const kx = Math.cos(ang) * clamped;
        const ky = Math.sin(ang) * clamped;
        setKnob({ x: kx, y: ky });
        input.setMobileJoystick(kx / maxRadius, -ky / maxRadius);
        break;
      }
    }
  };

  const onJoyEnd = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === joyTouchId.current || joyTouchId.current === null) {
        joyTouchId.current = null;
        joyOrigin.current = null;
        setKnob({ x: 0, y: 0 });
        input.setMobileJoystick(0, 0);
        return;
      }
    }
  };

  // --- Dedicated Left-Hand Unarmed Manipulation Zone (Multitouch-safe, above joystick) ---
  const onLeftHandStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (leftHandTouchId.current !== null) return;
    const t = e.changedTouches[0];
    leftHandTouchId.current = t.identifier;
    leftHandLast.current = { x: t.clientX, y: t.clientY };
    setLeftHandActive(true);
    input.setMobileLeftHandActive(true);
  };

  const onLeftHandMove = (e: React.TouchEvent) => {
    if (!leftHandLast.current || leftHandTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === leftHandTouchId.current) {
        const dx = t.clientX - leftHandLast.current.x;
        const dy = t.clientY - leftHandLast.current.y;
        leftHandLast.current = { x: t.clientX, y: t.clientY };
        input.addTouchLeftHandDelta(dx, dy);
        break;
      }
    }
  };

  const onLeftHandEnd = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === leftHandTouchId.current || leftHandTouchId.current === null) {
        leftHandTouchId.current = null;
        leftHandLast.current = null;
        setLeftHandActive(false);
        input.setMobileLeftHandActive(false);
        return;
      }
    }
  };

  // --- Dedicated Right-Side Direct Weapon / Right-Hand Touch Zone (or toggled Camera Look) ---
  const onRightZoneStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (weaponTouchId.current !== null) return;
    const t = e.changedTouches[0];
    weaponTouchId.current = t.identifier;
    weaponLast.current = { x: t.clientX, y: t.clientY };
    if (!cameraToggleMode) {
      setWeaponActive(true);
      input.setMobileWeaponActive(true);
    }
  };

  const onRightZoneMove = (e: React.TouchEvent) => {
    if (!weaponLast.current || weaponTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === weaponTouchId.current) {
        const dx = t.clientX - weaponLast.current.x;
        const dy = t.clientY - weaponLast.current.y;
        weaponLast.current = { x: t.clientX, y: t.clientY };
        if (cameraToggleMode) {
          input.addTouchCameraDelta(dx, dy);
        } else {
          input.addTouchWeaponDelta(dx, dy);
        }
        break;
      }
    }
  };

  const onRightZoneEnd = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === weaponTouchId.current || weaponTouchId.current === null) {
        weaponTouchId.current = null;
        weaponLast.current = null;
        setWeaponActive(false);
        input.setMobileWeaponActive(false);
        return;
      }
    }
  };

  // --- Dedicated Separated Camera Orbit Strip ---
  const onCamStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (camTouchId.current !== null) return;
    const t = e.changedTouches[0];
    camTouchId.current = t.identifier;
    camLast.current = { x: t.clientX, y: t.clientY };
  };

  const onCamMove = (e: React.TouchEvent) => {
    if (!camLast.current || camTouchId.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === camTouchId.current) {
        const dx = t.clientX - camLast.current.x;
        const dy = t.clientY - camLast.current.y;
        camLast.current = { x: t.clientX, y: t.clientY };
        input.addTouchCameraDelta(dx, dy);
        break;
      }
    }
  };

  const onCamEnd = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === camTouchId.current || camTouchId.current === null) {
        camTouchId.current = null;
        camLast.current = null;
        return;
      }
    }
  };

  // --- Dedicated Hold Shield Guard Button (Multitouch Safe) ---
  const onGuardStart = (e: React.TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (guardTouchId.current !== null) return;
    guardTouchId.current = e.changedTouches[0].identifier;
    setGuardActive(true);
    input.setMobileDefend(true);
  };

  const onGuardEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === guardTouchId.current || guardTouchId.current === null) {
        guardTouchId.current = null;
        setGuardActive(false);
        input.setMobileDefend(false);
        return;
      }
    }
  };

  if (isSpectator) {
    return (
      <div className="fixed inset-0 z-12 pointer-events-none select-none touch-none">
        <div
          className="absolute right-4 top-20 bottom-36 w-[55%] rounded-md border border-[#4a3b2c]/40 bg-[#14110f]/10 flex items-end justify-end p-2.5 pointer-events-auto touch-none"
          onTouchStart={onCamStart}
          onTouchMove={onCamMove}
          onTouchEnd={onCamEnd}
          onTouchCancel={onCamEnd}
        >
          <span className="flex items-center gap-1 text-[10px] uppercase tracking-widest text-[#d4c5ab]/70 pointer-events-none">
            <Eye className="w-3 h-3 text-[#c89b3c]" />
            Orbit / Look
          </span>
        </div>

        <div
          className="absolute left-4 bottom-32 w-24 h-24 rounded-full border-2 border-[#c89b3c]/60 bg-[#14110f]/75 flex items-center justify-center pointer-events-auto touch-none"
          onTouchStart={onJoyStart}
          onTouchMove={onJoyMove}
          onTouchEnd={onJoyEnd}
          onTouchCancel={onJoyEnd}
        >
          <div
            className="w-10 h-10 rounded-full bg-[#c89b3c]/90 border border-[#f2e8d5]"
            style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-15 pointer-events-none select-none touch-none">
      {/* Dedicated Top-Right Camera Orbit Strip (never overlaps Hand/Weapon Touch Zones) */}
      {settings.mobileCameraMode !== 'toggle' && (
        <div
          className="absolute right-4 top-24 w-44 sm:w-56 h-12 rounded border border-[#4a3b2c]/70 bg-[#14110f]/55 flex items-center justify-center gap-1.5 text-[10px] uppercase tracking-wider text-[#b8aa93] pointer-events-auto touch-none"
          onTouchStart={onCamStart}
          onTouchMove={onCamMove}
          onTouchEnd={onCamEnd}
          onTouchCancel={onCamEnd}
        >
          <Eye className="w-3.5 h-3.5 text-[#c89b3c]" />
          <span>Drag Camera</span>
        </div>
      )}

      {/* Independent Left-Hand Touch Pad (Unarmed Dual-Hand Mode Only) */}
      {isUnarmed && (
        <div
          className={`absolute left-3 top-36 bottom-34 w-[38%] rounded-md border transition-colors pointer-events-auto touch-none flex items-end justify-start p-2.5 ${
            leftHandActive
              ? 'border-[#e6c373]/85 bg-[#2a1f12]/25'
              : 'border-[#5a4632]/50 bg-[#14110f]/15'
          }`}
          onTouchStart={onLeftHandStart}
          onTouchMove={onLeftHandMove}
          onTouchEnd={onLeftHandEnd}
          onTouchCancel={onLeftHandEnd}
        >
          <span className="flex items-center gap-1 text-[10px] uppercase tracking-widest text-[#e6c373]/85 pointer-events-none">
            <Swords className="w-3 h-3 text-[#e6c373]" />
            L Hand
          </span>
        </div>
      )}

      {/* Large Dedicated Right-Side Direct Weapon / Right-Hand Manipulation Touch Zone */}
      <div
        className={`absolute right-3 top-38 bottom-32 ${isUnarmed ? 'w-[42%]' : 'w-[45%]'} rounded-md border transition-colors pointer-events-auto touch-none flex items-end justify-end p-2.5 ${
          cameraToggleMode
            ? 'border-[#5a7d9a]/50 bg-[#131b24]/15'
            : weaponActive
              ? 'border-[#c89b3c]/75 bg-[#2a1a12]/20'
              : 'border-[#4a3b2c]/40 bg-transparent'
        }`}
        onTouchStart={onRightZoneStart}
        onTouchMove={onRightZoneMove}
        onTouchEnd={onRightZoneEnd}
        onTouchCancel={onRightZoneEnd}
      >
        <span className="flex items-center gap-1 text-[10px] uppercase tracking-widest text-[#d4c5ab]/75 pointer-events-none">
          {cameraToggleMode ? <Eye className="w-3 h-3" /> : <Swords className="w-3 h-3 text-[#c89b3c]" />}
          {cameraToggleMode ? 'Camera Look' : isUnarmed ? 'R Hand' : 'Drag Weapon'}
        </span>
      </div>

      {/* Left Virtual Analog Movement Joystick */}
      <div
        className={`absolute left-4 bottom-5 ${isCompact ? 'w-24 h-24' : 'w-28 h-28'} rounded-full border-2 border-[#c89b3c]/65 bg-[#14110f]/75 flex items-center justify-center pointer-events-auto touch-none`}
        onTouchStart={onJoyStart}
        onTouchMove={onJoyMove}
        onTouchEnd={onJoyEnd}
        onTouchCancel={onJoyEnd}
      >
        <div
          className={`${isCompact ? 'w-10 h-10' : 'w-11 h-11'} rounded-full bg-[#c89b3c]/90 border border-[#f2e8d5]`}
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>

      {/* Lower-Right Reachable Guard, Dodge, Equip & Utility Cluster (>= 44px touch targets) */}
      <div className="absolute right-4 bottom-5 flex items-end gap-2.5 pointer-events-auto touch-none">
        <div className="flex flex-col items-end gap-2">
          <div className="flex gap-2">
            {settings.mobileCameraMode === 'toggle' && (
              <button
                type="button"
                onTouchStart={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCameraToggleMode((v) => !v);
                }}
                className={`min-h-11 px-3 rounded border text-xs font-semibold flex items-center gap-1 touch-none ${
                  cameraToggleMode
                    ? 'bg-[#28364a] border-[#7aa0c4] text-[#eef4fa]'
                    : 'bg-[#1b1613]/90 border-[#4a3b2c] text-[#e7dec8]'
                }`}
              >
                <Eye className="w-4 h-4" />
                Cam
              </button>
            )}

            <button
              type="button"
              onTouchStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
                input.triggerMobileOffhandInteract();
              }}
              className="min-h-11 px-2.5 rounded bg-[#1b1613]/90 border border-[#4a3b2c] text-xs font-semibold text-[#e7dec8] touch-none"
            >
              {hasLeftWeapon ? 'Drop L' : 'Grab L'}
            </button>

            <button
              type="button"
              onTouchStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
                input.triggerMobileInteract();
              }}
              className="min-h-11 px-2.5 rounded bg-[#1b1613]/90 border border-[#4a3b2c] text-xs font-semibold text-[#e7dec8] touch-none"
            >
              {hasRightWeapon ? 'Drop R' : 'Grab R'}
            </button>

            <button
              type="button"
              onTouchStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
                input.triggerMobileDodge();
              }}
              className="min-h-11 px-3.5 rounded bg-[#231b16]/95 border border-[#c89b3c]/70 text-xs font-semibold text-[#f2e8d5] touch-none"
            >
              Dodge
            </button>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onTouchStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
                input.triggerMobileRecover();
              }}
              className="min-w-11 min-h-11 px-2.5 rounded bg-[#1b1613]/90 border border-[#4a3b2c] text-xs font-semibold text-[#d4c5ab] flex items-center gap-1 touch-none"
              aria-label={isFreeTraining ? 'Reset Training' : 'Recover Weapon'}
            >
              {isFreeTraining ? <RotateCcw className="w-4 h-4 text-[#c89b3c]" /> : <ArrowUp className="w-4 h-4 text-[#c89b3c]" />}
              <span>{isFreeTraining ? 'Reset' : 'Recover'}</span>
            </button>
          </div>
        </div>

        {/* Dedicated Hold Shield Guard Button */}
        <button
          type="button"
          onTouchStart={onGuardStart}
          onTouchEnd={onGuardEnd}
          onTouchCancel={onGuardEnd}
          className={`${isCompact ? 'w-16 h-16' : 'w-18 h-18'} rounded-full border-2 flex flex-col items-center justify-center text-[11px] font-bold touch-none transition-colors ${
            guardActive
              ? 'bg-[#2c4666] border-[#a8ccf0] text-[#ffffff]'
              : 'bg-[#1c2838]/92 border-[#6e92b5] text-[#e6eff8]'
          }`}
        >
          <Shield className="w-5 h-5 mb-0.5" />
          GUARD
        </button>
      </div>
    </div>
  );
};
