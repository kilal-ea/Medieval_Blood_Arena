# MEDIEVAL BLOOD ARENA — ADVANCED HUMAN-LIKE PHYSICAL ARM, WEAPON & LOCOMOTION REWORK REPORT

## 1. Executive Summary
This rework upgrades the active-ragdoll swordsman (`Shoulder -> UpperArm -> Elbow -> Forearm -> Wrist -> Hand -> Weapon` alongside `Chest / Abdomen / Pelvis / Thigh / LowerLeg / Foot`) to achieve coordinated, human-like physical swordsmanship and locomotion while preserving the existing desktop mouse + mobile multitouch direct manipulation scheme, Free Training mode, and all game modes. All **23 / 23 automated physics verification tests** (`TEST A`–`TEST U` plus two combat regressions), Vite production build (`npm run build`), and TypeScript validation (`npx tsc --noEmit`) pass cleanly.

---

## 2. Problems Identified in Previous Behavior
1. **Truncated 2D Front-Only Weapon Workspace**: Weapon hand targets were mapped into a shallow chest-front plane, making behind-the-shoulder/back holds, wide lateral hip guards, and true overhead (`Vom Tag`) positions either unreachable or clipped against the ribcage.
2. **Forced Weapon Auto-Snap-Back**: `weaponReturnRate` pulled `swingX/swingY` back toward neutral after idle pointer windows, preventing players from holding custom behind-back, lateral, or overhead stances while moving or positioning.
3. **Isotropic Minimum-Inertia Damping Collapse**: In `applyOrientationPDTorque`, clamping damping to the smallest principal inertia (`minInertia`) reduced effective angular damping on slender weapons and limbs along their high-inertia swing axes, causing oscillation, stalling behind the shoulder, or wrist ringing.
4. **Substep-Dependent Sweep Derivative**: Computing pointer sweep velocity via raw finite difference `/ dt` amplified velocity spikes under multi-substep (`90 Hz / 2 substeps`) configurations and dropped to zero on alternate `30 fps` frames.
5. **Thigh-Target Knee Whip & Heel-Impact Joint Stretching**: Computing `lowerLeg` world pitch directly from desired `thigh` target orientation caused the shin to whip downward into the floor before the physical hip rotated forward, producing momentary ankle joint separation (`maxWalkSep` up to `6.35–7.25 cm`) and foot-impact chatter.
6. **Training Dummy Upright Pendulum Sag**: In Free Training, the articulated dummy post PD spring (`kp: 185, maxTorque: 165`) fell below its gravitational overturning torque (`~310 Nm/rad`), causing heavy longsword hits to collapse the dummy onto the floor (`headY = 1.29 m`).

---

## 3. Root Causes Found in Code
- **`src/humanoid/ArmHandController.ts`**: Linear Cartesian offset mapping lacked a 3D spherical shoulder arc, scapular origin shifting, torso-clearance ellipsoid projection, lateral arc guard across deep behind-back sweeps, and anatomical forearm-wrist flexion guards.
- **`src/controls/ControlTuning.ts` & `src/controls/InputManager.ts`**: Non-zero `weaponReturnRate` auto-centered held poses; `weaponManipActive` throttled walking speed even when the pointer was idle holding a custom pose; `walkPelvisHeight` (`0.881 m`) and `verticalFeedforwardN` (`495 N`) allowed `~3 cm` gravity sag when carrying a `5 kg` sword-and-shield loadout.
- **`src/physics/JointControllers.ts`**: `applyOrientationPDTorque` clamped all three torque axes using isotropic `minInertia`, stripping swing-axis damping on long slender rigid bodies (`armingSword`, `longsword`, `battleAxe`).
- **`src/humanoid/ActiveRagdoll.ts`**: `shinLPitch = thighLPitch + kneeFlexL` fed target thigh pitch instead of the physical thigh frame into the knee actuator, while `footPitch` clamps used target shin pitch rather than actual shin pitch.
- **`src/environments/TrainingDummy.ts`**: Dummy post restoring torque needed to exceed inverted-pendulum gravity torque so strikes deflect realistically and rebound upright.

---

## 4. Files Inspected
- `src/controls/ControlTuning.ts`
- `src/controls/InputManager.ts`
- `src/controls/ControlTypes.ts`
- `src/humanoid/AnatomySpec.ts`
- `src/humanoid/ArmHandController.ts`
- `src/humanoid/ActiveRagdoll.ts`
- `src/physics/JointControllers.ts`
- `src/physics/PhysicsWorld.ts`
- `src/environments/TrainingDummy.ts`
- `src/tests/PhysicsVerification.ts`

---

## 5. Files Modified
- `src/controls/ControlTuning.ts`
- `src/controls/InputManager.ts`
- `src/humanoid/ArmHandController.ts`
- `src/physics/JointControllers.ts`
- `src/humanoid/ActiveRagdoll.ts`
- `src/environments/TrainingDummy.ts`
- `src/tests/PhysicsVerification.ts`
- `HUMAN_MOTION_REWORK_REPORT.md` (added)

---

## 6. Priority Layer Hierarchy Implemented
1. **Layer 1 — Direct Player Manipulation** (`manipBlend` driven by desktop/mobile pointer activity and active thrust/drag).
2. **Layer 2 — Physical Weapon, Grip & Torso-Clearance Constraints** (torso ellipsoid clearance, shoulder-arc anti-tunneling guard, anatomical elbow/wrist stops, `minArmReach = 0.23 m` to `maxArmReach = 0.545 m`).
3. **Layer 3 — Combat Reactions, Stagger & Physical Collisions** (hit impulses, balance/stamina scaling, knockdown recovery, weapon-body collision).
4. **Layer 4 — Natural Resting / Walking Arm Behavior** (subtle idle/walking arm sway on the sword arm scaled by `(1 - manipBlend) * gait.strideBlend`, and counter-stride + swing counterbalance on the shield/off-hand arm).

---

## 7. Shoulder, Upper-Arm & Scapular Coordination
- Added dynamic chest-local scapular shoulder shifting (`_shoulderLocal`) that elevates, protracts forward on thrust/cross-body reaches, and retracts backward during behind-the-shoulder/back holds.
- Added a smooth 3D spherical workspace (`azim` from `-0.72 rad` cross-left to `+2.48 rad` behind the right shoulder/back; vertical elevation `sy` spanning `-0.31 m` low hip to `+0.52 m` chest-local overhead).
- Added a lateral shoulder arc guard when `filteredLocalDirR.dot(_rawLocalDir) < -0.55` so sweeping between front and behind-the-back arcs cleanly around the shoulder rather than cutting straight through the chest.

---

## 8. Elbow Flexion / Extension & Anatomical Folding
- Computed region-aware smooth elbow pole vectors (`_poleVec`) that flare naturally outward/downward in front/lateral holds, tuck smoothly behind the ribcage for behind-the-back holds, and elevate beneath the weapon during overhead `Vom Tag` guards.
- Constrained `minArmReach` to `0.23 m` and `maxArmReach` to `0.545 m` so the 2-bone IK solver operates cleanly inside `AnatomySpec`'s `[-0.08, 2.35] rad` elbow hinge limits.

---

## 9. Forearm Rotation, Wrist Orientation & Weapon Inertia
- Upgraded `applyOrientationPDTorque` in `src/physics/JointControllers.ts` to clamp angular velocity damping (`kd`) per **principal inertia axis** using `body.principalInertia()` and `body.principalInertiaLocalFrame()`. High-inertia swing axes on swords/axes/maces receive full designed damping (`~2.5–3.0`) while thin axial roll axes remain stably clamped (`0.72 * I / dt`).
- Added an anatomical forearm-to-wrist flexion guard (`forearmDot >= -0.22`) preventing unnatural wrist hyper-folding while keeping edge alignment and roll control smooth (`handRotFilterHz = 34 Hz`, dynamic wrist torque up to `58 Nm` scaled smoothly from `40 Nm`).
- Replaced substep-sensitive `dSwing / dt` with exponential impulse-invariant sweep velocity filtering (`velDecay = Math.exp(-16 * dt); vel = vel * velDecay + dSwing * 16`).

---

## 10. Whole-Body Coordination & Balance Compensation
- Updated `ActiveRagdoll.updateBalanceController` with continuous weapon-reactive chest yaw coil/follow-through (`weaponFollowYaw` bounded to `[-0.34, +0.28] rad` within `maxSpineTwistRad = 0.44 rad`), overhead/thrust/low chest pitch compensation (`weaponPitchComp`), and lateral counter-roll (`weaponCounterRoll`).
- Added pelvic lateral weight-transfer roll (`pelvisWalkRoll`) and counter-rotating upper-torso yaw (`gaitCounterYaw`) during locomotion.

---

## 11. Behind-the-Back, Lateral, Overhead & Low Positions
- Verified across **4 weapons** (`armingSword`, `longsword`, `battleAxe`, `mace`) in `TEST R`:
  - Behind-shoulder/back Z reach: `+0.71 m` behind chest.
  - Low-back clearance coordinates: `(0.22, 0.26)`.
  - Wide lateral hip reach: `+0.47 m`.
  - Overhead `Vom Tag` lift: `+0.67 m`.
  - Forward thrust/extension reach: `-1.29 m`.
  - Minimum torso clearance maintained (`0.20 m >= 0.16 m` threshold) with `maxJointErr = 0.17 cm`.

---

## 12. Physically Driven Attack Movements & Follow-Through
- Direct mouse/touch sweeps produce responsive angular weapon acceleration, realistic chest coil follow-through, and clean recovery back to combat-ready stance (`TEST S`: `chestYawSpan = 0.42 rad`, `upperArmRot = 1.69 rad`, `cutPeak = 5.97 m/s`, `overPitchLift = 0.190 rad`, `recUp = 0.67`, `jointErr = 0.01 cm`), without canned animations or attack buttons.

---

## 13. Locomotion & Natural Walking Upgrade
- Coordinated knee flexion with a blended actual-and-target thigh frame (`_qB.slerpQuaternions(_actualThighQuat, _thighTargetQuat, 0.38)` rotated by `kneeFlex` around local `+X`), eliminated downward shin whip ahead of hip rotation, bounded `footLPitch/RPitch` relative to actual shin pitch, and tuned `walkPelvisHeight` (`0.892 m`) + `verticalFeedforwardN` (`540 N`) and swing/stance friction transitions.
- Result in `TEST G`: **`maxWalkSep` dropped to `0.08 cm`** (from `6.35–7.25 cm`), with `maxIdleSep = 0.19 cm` across all 16 anatomical joints.

---

## 14. Yielding Arm Sway & Walking While Holding Custom Positions
- Disabled forced swing auto-center (`weaponReturnRate = 0` in `ControlTuning.ts` + conditional check in `InputManager.ts`) and scoped `weaponManipActive` to active pointer/mobile/thrust motion so players can walk at full speed while holding custom poses.
- Verified in `TEST T`: custom poses stay persistent without snapping back (`noSnap = true`, `poseDrift = 0.027 m`), walking covers `6.83 m`, resting right-arm sway (`10.0 cm`) yields cleanly to active control (`1.7 cm`), off-hand arm swings naturally (`16.9 cm`), and walking slashes reach `8.85 m/s` without losing balance.

---

## 15. Collision, Joint Stability & Training Dummy Fixes
- Added torso ellipsoid clearance (`rx = 0.235 m`, `rz = 0.175 m`) on chest-local hand targets (`_rawLocalPos` and `filteredLocalPosR`) preventing arm/weapon clipping into the ribcage.
- Upgraded `TrainingDummy.ts` restoring PD torque to `(kp: 320, kd: 22, maxTorque: 340)` above its `~310 Nm/rad` gravity torque (`TEST Q`: `hits = 2`, `zones = [right_arm, torso]`, `dmg = 16`, `headY = 1.53 m`, `zeroLeaks = true(0/0)`).

---

## 16. Frame-Rate & Substep Determinism
- Tested across `30 fps (60 Hz / 1 sub)`, `60 fps (60 Hz / 1 sub)`, `120 fps (60 Hz / 1 sub)`, and `60 fps (90 Hz / 2 substeps)` in both `TEST H` (`spread = 0.082 m` locomotion) and `TEST U` (`tipSpread = 0.073 m`, max joint error `0.0–0.2 cm` across extended 3D sword poses).

---

## 17. Automated Physics Verification Results (`npx tsx src/tests/runPhysicsTests.ts`)
- **Total**: **23 / 23 PASS**
  - `TEST A` (30s idle stability): `maxDrift=0.0195m`, `maxYawErr=0.0174rad`, `finalPelvisY=0.877m`, `finalSpeed=0.0188m/s`, `knockedDown=false`
  - `TEST B` (Forward W walk 3.0s): `forwardDist=10.687m`, `lateralErr=0.003m`, `pelvisY=0.863m`, `knockedDown=false`
  - `TEST C` (Stop & deceleration): `speed@1s=0.0644m/s`, `finalSpeed=0.0059m/s`, `lateDrift=0.0023m`
  - `TEST D` (Camera-relative W/S/A/D/Diag @ 60°): `W/S/A/D/W+D` errors `0.0°–0.3°`
  - `TEST E` (Impact & stagger recovery): `peakDispX=0.183m`, `postPelvisY=0.866m`, `postSpeed=0.0146m/s`, `knockedDown=false`
  - `TEST F` (Knockdown recovery): `knockedOnImpact=true`, `postPelvisY=0.899m`, `isKnockedDown=false`, `maxStepDeltaY=0.0574m`
  - `TEST G` (16-joint anchor stability): `maxIdleSep=0.19cm`, `maxWalkSep=0.08cm`
  - `TEST H` (Locomotion framerate/substep independence): `spread=0.082m`
  - `TEST I` (Mobile virtual joystick & release zeroing): `walkZ=-2.97m`, `stopSpeed=0.0042m/s`
  - `Regression` (Grip, swing & disarm): `grabbed=true`, `peakBladeSpeed=8.11m/s`, `disarmed=true`
  - `Regression` (Weapon-vs-body damage): `hitsDetected=2`, `defenderDamage=11`, `defenderHealth=89`
  - `TEST J` (Accel, strafe & 90°/180° turns): `yaw90Err=0.113rad`, `yaw180Err=0.035rad`, `jointErr=0.01cm`
  - `TEST K` (Direct weapon dir, wrist roll & 2-bone IK): `horizSpan=1.21m`, `vertSpan=1.75m`, `edgeRot=2.77rad`, `jointErr=0.01cm`
  - `TEST L` (Gait state transitions & visual variants): `minHandAhead=0.43m`, `minHeadParts=25`
  - `TEST M` (Combat-ready stance & upright shield): `pelvisY=0.889m`, `footStagger=0.191m`, `shieldFaceFwd=0.96`, `poseDiff=0.07m`
  - `TEST N` (Direct mouse manipulation & no auto-swing): `maxStepTipJump=0.017m`, `peakDirectSweepSpeed=6.99m/s`, `jointErr=0.01cm`
  - `TEST O` (Cam/weapon split, Q guard, Shift dodge): `guardFaceFwd=0.94`, `dodgeDist=1.58m`, `maxStepX=0.061m`
  - `TEST P` (Mobile multitouch controls API): `moveMag=1.00`, `swing=(0.38,0.19)`, `spd=0.79`
  - `TEST Q` (Free Training mode & dummy): `zeroAI=true`, `hits=2`, `dmg=16`, `headY=1.53m`, `zeroLeaks=true(0/0)`
  - `TEST R` (Expanded 3D workspace & 4 weapons): `4weapons=true`, `behindZ=+0.71m`, `sideHipX=0.47m`, `overHead=+0.67m`, `fwdZ=-1.29m`, `minTorsoClear=0.20m`, `maxJointErr=0.17cm`
  - `TEST S` (Whole-arm coordination, torso coil & recovery): `chestYawSpan=0.42`, `upperArmRot=1.69rad`, `cutPeak=5.97m/s`, `jointErr=0.01cm`
  - `TEST T` (Persistent pose walking & yielding arm sway): `noSnap=true`, `walkDist=6.83m`, `poseDrift=0.027m`, `swayR=10.0cm->1.7cm`, `swayL=16.9cm`, `walkSlash=8.85m/s`
  - `TEST U` (Extended-pose framerate/substep determinism): `tipSpread=0.073m`, `maxJoint=0.0–0.2cm`

---

## 18. Build & Lint Verification
- `compile_applet` (`npm run build`) and `lint_applet` (`npm run lint` / `tsc --noEmit`) verified after final code changes.

---

## 19. Honest Verification Scope Note
All 23 physics tests, TypeScript checks, and production compilation ran in a **headless Node/Linux environment**. Live interactive mouse-drag, pointer-lock, and physical mobile touchscreen playtesting in a graphical browser viewport were **not** manually executed in this container.

---

## 20. Known Remaining Limitations & Future Polish Opportunities
- **Two-Handed Longsword Grip Coupling**: Longswords currently use dominant-hand physical manipulation with an independent off-hand shield/balance controller rather than a secondary left-hand pommel constraint when wielding two-handed weapons solo.
- **Uneven Arena Terrain Step Adaptation**: Locomotion stance heights are tuned for flat arena floors; adding multi-height obstacle traversal would benefit from foot-raycast terrain height probing.
- **In-Browser Tactile Feel Tuning**: Sensitivity curves (`weaponSensitivity`, `weaponSmoothing`, mobile drag scaling) should be validated interactively with real mouse and touchscreen hardware.
