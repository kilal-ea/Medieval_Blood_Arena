# CONTROL REWORK REPORT — Medieval Blood Arena

## 1. Phase 1 Audit: Root Causes Identified

An architectural audit across `InputManager.ts`, `ControlTuning.ts`, `ArmHandController.ts`, `ActiveRagdoll.ts`, `ThirdPersonCamera.ts`, and `GameEngine.ts` identified six concrete causes behind stiff, inconsistent, and unnatural player controls:

1. **Discontinuous Stance-to-Manip Snap (`ArmHandController.ts`)**:
   Whenever `(swingX, swingY)` left the small `0.02` deadzone, `updateRightArm` jumped instantaneously from the weapon's raised combat stance (`dir.y ≈ 0.88–1.05`) down to a fixed manipulation baseline (`0.22 + sy * 0.65`), creating a visible vertical dip on tiny mouse movements.
2. **Wrist Angle Wrap Discontinuity (`ArmHandController.ts`)**:
   Dynamic edge-lead computed `atan2(-filteredSwingVelY, filteredSwingVelX)` and lerped scalar values linearly instead of wrapped shortest-path angle interpolation, causing sudden wrist flips across `±π`.
3. **Attack-Button Gating & Canned Auto-Swing Macros (`InputManager.ts`, `ArmHandController.ts`, `GameEngine.ts`)**:
   Full weapon drive stiffness (`485 N/m`) previously required holding `LMB` (`attackHeld`), while quick clicks triggered a hardcoded `0.36s` `autoSwingTimer` arc. Unbuttoned mouse motion defaulted to camera yaw rather than direct weapon manipulation.
4. **Camera-to-Body & Camera-to-Pitch Coupling (`GameEngine.ts`)**:
   `facingYaw` was coupled directly to `camRig.yaw` and `aimPitch` to `camRig.pitch - 0.18`, causing the fighter's torso and sword tip to swing uncontrollably whenever the player looked around.
5. **Shield Front Orientation & Redundant Guard Bindings (`ControlTuning.ts`, `GameEngine.ts`)**:
   - `shieldReady` and `shieldDefend` rolls (`-0.22` / `-0.14`) placed the heater shield's boss/cross (`+Z` local) facing backward (`-0.96` world forward) in chest-local basis coordinates; rotating `roll` to `Math.PI - 0.22` and `Math.PI - 0.14` oriented the front boss forward (`+0.96`).
   - Legacy `KeyQ` conflicted with offhand swap/drop (`leftHand`), leaving shield defense without clean single-purpose `Q` authority.
6. **Held-Weapon vs Dummy Collision Mask Omission (`ArenaBuilder.ts`) & Spherical Motor API Error (`ArenaBuilder.ts`, `TrainingDummy.ts`)**:
   - Training dummy `dummyGroups` lacked `ALL_HELD_WEAPONS_MASK`, allowing held weapons to pass through training dummies without registering Rapier contact events.
   - `SphericalImpulseJoint.configureMotorPosition(...)` is unsupported on Rapier3D spherical joints at runtime; replaced with continuous `applyOrientationPDTorque` spring restoration in fixed-timestep `updatePhysics`.

---

## 2. Control Architecture & Authority Mapping

| Action | Desktop Binding | Controller Responsibility |
| :--- | :--- | :--- |
| Move (Forward / Back / Strafe) | `W` `S` `A` `D` | `InputManager` -> camera-relative world vector -> `ActiveRagdoll` pelvis/torso/leg gait controller |
| Direct Weapon Sweep & Aim | **Mouse Move** (always active unless Free-Look active) | `InputManager.rawSwingX/Y` + `instantSwingSpeed` -> `ArmHandController` chest-local continuous `smoothstep` + 2-bone IK |
| Extend Reach / Thrust | **Hold `LMB`** (optional, no auto-swing) | Sets `thrustActive = true` smoothly extending arm forward along current blade line |
| Blade Edge / Roll Adjust | **Scroll Wheel** or **`MMB` Drag** | Adjusts `weaponRoll` & `weaponPitchOffset` directly; `MMB` click resets roll to `0` |
| Camera Orbit / Look Around | **Hold `RMB`** (default) or **Toggle `C`** | `InputManager.freeLookActive` routes pointer deltas strictly to `ThirdPersonCamera.addInputDelta`, freezing weapon pose and body yaw |
| Shield Guard | **Hold `Q`** | `ArmHandController.updateLeftArm` raises upright shield cleanly in front of chest (`stiffness 355 N/m`) and returns smoothly to `shieldReady` on release |
| Dodge | **`Left Shift`** | `ActiveRagdoll` applies physics-only multi-body impulse burst (`pelvis`, `abdomen`, `chest`, `thighL/R`) with temporary slip friction (`dodgeCooldown: 0.72s`) |
| Contextual Equip / Swap | **`E`** | Grabs nearest loose weapon into dominant hand, or swaps with ground weapon if already armed |
| Offhand Grab / Drop | **`G`** | Grabs nearest offhand weapon/shield or releases held offhand item |
| Reset Training / Recover Weapon | **`R`** | Resets Free Training / Training Yard cleanly or grabs nearest dropped weapon |

---

## 3. Physics & Smoothing Improvements Implemented

- **Continuous Stance-to-Manipulation Blending (`src/humanoid/ArmHandController.ts`)**:
  Replaced the deadzone step-jump with `smoothstep(offsetActivity, 0.0, 0.24)` interpolating normalized stance direction vectors and chest-local hand coordinates smoothly, plus `lerpAngleRad` for all wrist/blade roll transitions.
- **Velocity-Emergent Dynamic Force Scaling (`src/humanoid/ArmHandController.ts`, `src/controls/ControlTuning.ts`)**:
  Weapon drive stiffness (`345 -> 510 N/m`) and max hand speed (`7.6 -> 11.8 m/s`) scale smoothly from `sweepSpeed` measured directly off pointer/touch motion—no button-triggered attacks or canned swing macros remain (`autoSwingTimer` removed).
- **Decoupled Body Facing & Turning (`src/core/GameEngine.ts`, `src/humanoid/ActiveRagdoll.ts`)**:
  `playerBodyYaw` holds steady during `freeLookActive` (`RMB`/`C`), smoothly realigns when moving or aiming normally, keeps root pelvis squared toward `facingYaw` during strafes, and moves subtle strafe twist to the upper spine.
- **Persistent Tunable Control Settings (`src/controls/ControlTuning.ts`, `src/ui/SettingsModal.tsx`, `src/ui/ControlsModal.tsx`)**:
  Added configurable Desktop Weapon Sensitivity, Weapon Smoothing (`0–0.85`), Camera Sensitivity, Camera Look Mode (`Hold RMB` / `Toggle C` / `Free Cursor`), Invert Y, Mobile sensitivities/camera/layout modes, and updated `Q`/`Shift`/`C`/`E`/`G`/`R` key rebinding persisted under `medieval_blood_arena_settings_v1` (with automatic migration from legacy `KeyQ -> KeyG`).

---

## 4. Verification Summary

- **Automated Simulation Suite (`npx tsx src/tests/runPhysicsTests.ts`)**: **19 / 19 PASS**, including:
  - `TEST A`–`TEST M` & both combat/weapon regressions (verifying idle stability, camera-relative locomotion, 16-joint anchor integrity, 30/60/120fps determinism, 90°/180° turning, 2-bone IK, gait state machine, and upright forward-facing combat shield orientation `faceFwd = 0.96`).
  - `TEST N`: Direct mouse sweep **without `attackHeld`** achieved `maxStepTipJump = 0.009m` (continuous blending) and `peakDirectSweepSpeed = 4.12 m/s`.
  - `TEST O`: Camera deltas left weapon target unchanged (`weaponKept = true`), `Q` guard raised shield (`guardFaceFwd = 0.94`, retained cleanly on release), and physical `Shift` dodge covered `1.57 m` (`maxStepX = 0.062 m`, upright, non-teleporting).
- **Build & Typecheck (`npm run build` / `tsc --noEmit`)**: Succeeded with 0 errors.
- **Testing Boundary**: Automated physics/control integration tests verify solver and input pipeline behavior in Node; interactive desktop mouse/pointer-lock playtesting inside a live browser was not executed in this headless container.
