import React, { useEffect, useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import type { KeyBindings } from '../core/types';
import { DEFAULT_KEY_BINDINGS } from '../controls/InputManager';

interface ControlsModalProps {
  bindings: KeyBindings;
  onChange: (next: KeyBindings) => void;
  onClose: () => void;
}

const BIND_LABELS: Array<{ key: keyof KeyBindings; label: string }> = [
  { key: 'moveForward', label: 'Move Forward' },
  { key: 'moveBackward', label: 'Move Backward' },
  { key: 'moveLeft', label: 'Strafe Left' },
  { key: 'moveRight', label: 'Strafe Right' },
  { key: 'shieldGuard', label: 'Shield Guard / Unarmed Guard (Hold)' },
  { key: 'dodge', label: 'Physical Dodge' },
  { key: 'cameraToggle', label: 'Toggle Camera Look (Toggle C mode)' },
  { key: 'rightHand', label: 'Drop / Grab Right-Hand Weapon' },
  { key: 'leftHand', label: 'Drop / Grab Left-Hand Shield' },
  { key: 'switchHand', label: 'Switch Active Hand (Unarmed)' },
  { key: 'dualHand', label: 'Dual-Hand Sync (Hold, Unarmed)' },
  { key: 'jump', label: 'Jump / Lunge' },
  { key: 'recover', label: 'Recover Weapon / Reset Training' },
  { key: 'pause', label: 'Pause Menu' },
];

function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  return code;
}

export const ControlsModal: React.FC<ControlsModalProps> = ({
  bindings,
  onChange,
  onClose,
}) => {
  const [listeningKey, setListeningKey] = useState<keyof KeyBindings | null>(null);

  useEffect(() => {
    if (!listeningKey) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onChange({ ...bindings, [listeningKey]: e.code });
      setListeningKey(null);
    };
    window.addEventListener('keydown', handler, { capture: true });
    return () => window.removeEventListener('keydown', handler, { capture: true });
  }, [listeningKey, bindings, onChange]);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[#161210] border-2 border-[#7c5c2b] rounded-md p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#382d23] pb-3 mb-4">
          <h2 className="font-medieval text-xl font-bold text-[#f2e8d5] tracking-wider">
            Combat Controls
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-[#2a211b] text-[#b8aa93] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-[#110e0c] border border-[#382d23] rounded p-3 mb-4 text-xs text-[#cfc3ad] space-y-1.5">
          <div>
            <strong className="text-[#e6c373]">Direct Weapon Control:</strong> Move mouse freely to
            swing, raise, lower, and position your weapon directly; Scroll Wheel or Middle Mouse
            rotates blade edge; Hold <strong>Left Mouse</strong> to thrust or extend reach forward.
          </div>
          <div>
            <strong className="text-[#e6c373]">Penetration &amp; Extraction:</strong> High-speed
            blade thrusts and cuts can embed into straw dummies, bodies, and wood; pull back along
            the blade axis to physically extract an embedded weapon.
          </div>
          <div>
            <strong className="text-[#e6c373]">Unarmed Dual-Hand Combat:</strong> When both hands
            are empty, press <strong>F</strong> to switch between Left and Right hand control, hold{' '}
            <strong>X</strong> to drive both hands together, and swing/thrust with the mouse.
          </div>
          <div>
            <strong className="text-[#e6c373]">Camera Look:</strong> Hold{' '}
            <strong>Right Mouse</strong> (or toggle <strong>C</strong> in Settings) to orbit the
            camera independently without disturbing your guard or hand pose.
          </div>
          <div>
            <strong className="text-[#e6c373]">Shield Guard &amp; Dodge:</strong> Hold{' '}
            <strong>Q</strong> to raise your shield or two-hand guard; press <strong>Shift</strong>{' '}
            to dodge physically in your movement direction.
          </div>
          <div>
            <strong className="text-[#e6c373]">Mobile Touch:</strong> Left analog joystick moves;
            drag the right zone for your weapon/right hand (and the left pad when unarmed for your
            left hand simultaneously); hold <strong>GUARD</strong> to block; top strip orbits camera.
          </div>
        </div>

        <div className="flex flex-col gap-2 mb-4">
          {BIND_LABELS.map(({ key, label }) => {
            const isListening = listeningKey === key;
            return (
              <div
                key={key}
                className="flex items-center justify-between bg-[#1c1714] border border-[#382d23] rounded px-3 py-2 text-xs"
              >
                <span className="text-[#e7dec8]">{label}</span>
                <button
                  onClick={() => setListeningKey(key)}
                  className={`min-w-24 px-2.5 py-1 rounded border font-mono font-semibold cursor-pointer ${
                    isListening
                      ? 'bg-[#7f1d1d] border-[#c89b3c] text-[#f8efe0]'
                      : 'bg-[#120f0d] border-[#4a3b2c] text-[#e6c373] hover:border-[#c89b3c]'
                  }`}
                >
                  {isListening ? 'Press Key...' : formatKeyCode(bindings[key])}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex justify-between items-center">
          <button
            onClick={() => onChange({ ...DEFAULT_KEY_BINDINGS })}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#211b17] hover:bg-[#2c241e] border border-[#4a3b2c] text-xs text-[#cfc3ad] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#c89b3c]" />
            Reset Defaults
          </button>

          <button
            onClick={onClose}
            className="px-5 py-2 rounded bg-[#7f1d1d] hover:bg-[#991b1b] border border-[#c89b3c] text-xs font-medieval font-bold text-[#f8efe0] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
