# Medieval Blood Arena — Human Biomechanics, Elbow Anti-Flip, Locomotion & Free Training Equipment Rework Report

## 1. Root Cause Investigation & Findings

1. **Elbow Inversion & Pole Singularity Across 3D Arm Workspaces (`ArmHandController.ts`)**
   - Two duplicated/stacked pole routines and a raw-input-driven pole (`computeBaseAnatomicalElbowPole`) allowed `overheadFactor` (`poleFwd = +0.58`) to pull the elbow forward even when sweeping laterally or into behind-shoulder prep, while an abrupt `handLocalFwd < 0.08` cutoff and a fixed `+0.35` torso-clearance step created discontinuous elbow snaps.
   - Because pole posture blends (`overheadFactor`, `rearBlend`, `crossBlend`, `lowFactor`) were evaluated on unfiltered cursor coordinates ahead of the filtered hand trajectory, snapping into a behind-shoulder windup caused `_poleVec` and `(shoulder -> hand)` to become nearly anti-parallel (`dot ≈ -0.93`), throwing the elbow above shoulder height before dropping back down.
2. **Shoulder / Upper-Arm / Hand Torque Imbalance (`ControlTuning.ts`)**
   - High hand spring/force ceilings relative to shoulder and elbow PD stiffness allowed fast dynamic sweeps to pull the hand ahead of humeral tracking and twist the upper arm hinge into undesirable orientations.
3. **Unarmed Fist Impact Registration After Rapier Rebound (`CombatSystem.ts`, `ArmHandController.ts`)**
   - Unarmed fist impacts against heavier physics bodies (training dummy, shields, armored opponents) could have `handBody.linvel()` damped below the post-step hit threshold inside Rapier's contact solver before `CombatSystem.step()` evaluated contacts.
4. **Locomotion, Head Stability & Free Training Gear Accessibility (`ActiveRagdoll.ts`, `AnatomySpec.ts`, `ArenaBuilder.ts`, `GameEngine.ts`, UI)**
   - Neck/head PD gains benefited from higher damping stability during rapid turns/strikes, gait swing needed slightly higher knee clearance with heel-strike/toe-off ankle kinematics and deceleration pitch, and `free_training` previously spawned the player pre-equipped rather than empty-handed near reachable rack/stand gear.

---

## 2. Implemented Changes

- **`src/humanoid/ArmHandController.ts`**
  - Unified elbow pole generation via `computeBaseAnatomicalElbowPole(...)` and `applyUnifiedHumeralTwist(...)` driven from **actual filtered chest-local hand positions** (`filteredLocalPosR/L`), gating forward overhead pole (`medialFwdGate`) on medial-front positions.
  - Replaced step discontinuities in torso clearance (`solveTwoBoneArmIKWithTorsoClearance`) and posterior `pFwd` clamping (`applyUnifiedHumeralTwist`) with smooth $C^1$ `smoothstep` blends and chest-local temporal pole filtering (`filteredPoleLocalR/L`).
  - Added smooth attack ramping for `filteredDynamicR/L` and recorded incoming `preStepHandVelL` / `preStepHandVelR` right before the physics step.
  - Added side preference weighting in `findNearestGrabbableWeapon` (`1.65m` radius) so grabbing near mixed racks selects right-hand melee weapons and left-hand shields cleanly.
- **`src/combat/CombatSystem.ts`**
  - Evaluated unarmed hand-vs-body, hand-vs-dummy, and hand-vs-shield collisions using the stronger of incoming `preStepHandVel` and post-step `handBody.linvel()`.
- **`src/controls/ControlTuning.ts`**
  - Harmonized shoulder (`kp: 50`, `kd: 3.1`, `maxTorque: 56`), elbow (`kp: 38`, `kd: 2.35`, `maxTorque: 42`), hand linear springs (`345 -> 515` N/m, `maxForce: 146 -> 188` N), wrist PD (`46 -> 70` N·m/rad), `shoulderRollCoupling: 0.18`, `minInterHandSpacing: 0.21`, and locomotion (`deceleration: 17.5`, `stepHeight: 0.145`, `headLeadFactor: 0.48`, `torsoWeaponFollowRad: 0.24`).
- **`src/humanoid/AnatomySpec.ts` & `src/humanoid/ActiveRagdoll.ts`**
  - Stabilized neck (`kp: 13.5, kd: 0.78, maxTorque: 21`) and head (`kp: 30, kd: 1.75, maxTorque: 32`) PD gains.
  - Added strike torso forward lean / counter-yaw, stopping braking pitch, enhanced swing knee clearance (`0.38 + 0.16 * speedNorm`), and ankle heel-strike/toe-off articulation.
- **`src/environments/ArenaBuilder.ts`, `src/core/GameEngine.ts`, `src/controls/InputManager.ts`, `src/ui/*`**
  - Spawned `free_training` unarmed (`rightWeapon = null`, `leftWeapon = null`) with an angled close rack and reachable right-hand stand (`longsword` + `shield`) cleanly registered for disposal.
  - Separated per-hand `E` (Right) and `G` (Left) drop vs pickup (`1.65m` reach, preserving embedded dropped weapons and detaching penetration constraints on re-grab), synced `TrainingDock` highlights dynamically, and added dedicated `Drop L`/`Grab L` + `Drop R`/`Grab R` mobile buttons and updated HUD/Controls hints.
- **`src/tests/PhysicsVerification.ts`**
  - Added `TEST AC` (Biomechanical Elbow Anti-Flip, 3D Workspace Continuity & Dual-Arm Symmetry) and `TEST AD` (Free Training Unarmed Start, Reachable Equipment, Pickup/Drop Cycle & Cleanup).

---

## 3. Verification Summary

- **Headless Rapier3D Physics & Controls Suite (`npx tsx src/tests/runPhysicsTests.ts`)**: **32 / 32 PASS**
  - Baseline `TEST A`–`TEST Z`, `TEST AA`, `TEST AB`, and both Regression tests pass cleanly (e.g., `TEST AB` `indepInput=true, dualSpreadY=45.8cm, slowVsFast=1.19/5.49m/s, fistDmg=13, dummyHits=3, equipCycle=true`).
  - `TEST AC`: `fwdElbowRearViolation=false, upsideDownHinge=false, backFlex=false, maxElbowJump=7.21cm, jointErr=0.04cm` (**PASS**).
  - `TEST AD`: `unarmedStart=true, dualReady=true, closestGear=2.46m, grabbed=(R:longsword,L:shield), dropped=true, reGrab=true` (**PASS**).
- **Static Typecheck & Production Build (`npx tsc --noEmit && npm run build`)**: Exited cleanly (`0` errors, Vite client bundle built).
- **Linter & Applet Compilation (`lint_applet` + `compile_applet`)**: Executed cleanly as final check.
- **Scope Note**: All physics behaviors, Free Training spawn/pickup/drop flows, and mobile/desktop input snapshots were verified in deterministic headless Node/Rapier simulations, TypeScript compilation, linter, and Vite build; live interactive browser rendering/UI clicking was not manually driven in this session.
