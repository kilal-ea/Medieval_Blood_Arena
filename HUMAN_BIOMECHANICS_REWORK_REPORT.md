# MEDIEVAL BLOOD ARENA — HUMAN BIOMECHANICS, NATURAL WEAPON GRIP, PHYSICAL ARM CONTROL & LOCOMOTION REWORK REPORT

## 1. Executive Summary
This iteration upgrades the biomechanical fidelity, weapon/shield grip geometry, anatomical arm coordination, rotational inertia stabilization, and combat spawn posture of the active-ragdoll swordsman in **Medieval Blood Arena** while strictly preserving the existing desktop mouse + mobile multitouch direct weapon manipulation system, weapon catalog, Free Training mode, and all game modes. All **26 / 26 automated physics verification tests** (`TEST A`–`TEST X` plus both core combat regressions), TypeScript validation (`npx tsc --noEmit`), and Vite production bundling (`npm run build`) pass cleanly.

---

## 2. Biomechanical & Physical Problems Identified Before This Rework
1. **Left/Right Hand Mesh Thumb Asymmetry**: `HumanoidMeshes.ts` placed thumbs at `+0.036` and ordered fingers `+0.023 -> -0.023` identically on both `handL` and `handR`, placing the left thumb on the medial/pinky edge rather than mirroring anatomical hands.
2. **Non-Orthonormal & Clipped Weapon/Shield Grip Offsets**:
   - Melee weapons were mounted straight out along `-Y` knuckles (`~90°` hammer-grip) rather than a natural `~30°` diagonal saber/handshake web between thumb and index knuckle.
   - `shield` was gripped near its front plate center rather than its rear leather/wood strap handle (`z = -0.042`), allowing the shield rim to clip through the left wrist/forearm.
3. **Downward T-Pose Spawn Posture Causing Frame-0 Floor Pinning**: Arms spawned hanging straight down in T-pose (`handR.y = 0.84 m`), causing long weapons (`longsword`, `tipLocalY = 0.96 m`) with forward-angled handshake grips to penetrate the arena floor (`y = -0.03 m`) on spawn and stall early sweeps.
4. **Low-Inertia Blade-Roll Ringing in Orientation PD**: `applyOrientationPDTorque` clamped per-principal-axis angular damping (`kd`) but left proportional stiffness (`kp`) unscaled on ultra-low-inertia axes (`longsword` roll axis `I = 0.0007 kg·m²`, `arming_sword` `0.0004 kg·m²`), triggering `±25–35 rad/s` roll ringing that saturated `softClampBodyAngularVelocity` and stalled overhead/behind-shoulder transitions (`TEST R`).
5. **Unbounded Wrist Twist / Behind-Spine Overreach**: Without swing-twist forearm limits (`constrainHandTargetToForearm`), humeral-assisted elbow rolling (`computeHumeralAssistAngle`), and rear spine corridor exclusion (`enforceTorsoClearance`), extreme sweeps could either twist the wrist near the `±π` seam or push the hand behind the center of the spine.

---

## 3. Root Causes Found in Code
- **`src/humanoid/HumanoidMeshes.ts`**: `case 'handL': case 'handR':` lacked a `sideSign` (`+1` right, `-1` left) mirror for thumb X placement, `thumb.rotation.z`, and index-to-pinky finger stagger.
- **`src/humanoid/ArmHandController.ts`**: Needed exact `Matrix4.makeBasis` local grip frames (`DEFAULT_MELEE_LOCAL_ROT_R/L`, `DEFAULT_SHIELD_LOCAL_ROT_L/R`), palm-pocket fixed-joint anchors (`MELEE_HAND_ANCHOR`, `SHIELD_WEAPON_ANCHOR`), behind-spine exclusion in `enforceTorsoClearance`, 2-pass humeral pole assist (`computeHumeralAssistAngle` + `applyShoulderRollToPole`), and swing-twist wrist bounds (`constrainHandTargetToForearm`) + explicit edge-lead clamp (`[-1.35, +1.35]`).
- **`src/humanoid/ActiveRagdoll.ts`**: Constructor initialized leg joint angles (`legPoseAngles`) without initializing combat-ready arm spawn quaternions (`armSpawnQuats`), and lacked subtle `weaponMass` counter-balance compensation.
- **`src/physics/JointControllers.ts`**: `applyOrientationPDTorque` projected damping into the principal inertia frame without stabilizing proportional stiffness `kp` on ultra-low-inertia roll axes (`stabilizeLowInertiaAxes`).
- **`src/controls/ControlTuning.ts`**: Needed updated ergonomic saber stance roll values (`-1.35 .. -1.48 rad`) and calibrated biomechanical bounds (`wristMaxFlexRad`, `forearmMaxTwistRad`, `shoulderRollCoupling`, `weaponInertiaFilterGain`, `maxBehindShoulderZ`).

---

## 4. Files Inspected
- `src/humanoid/HumanoidMeshes.ts`
- `src/humanoid/ActiveRagdoll.ts`
- `src/humanoid/ArmHandController.ts`
- `src/humanoid/AnatomySpec.ts`
- `src/physics/JointControllers.ts`
- `src/physics/PhysicsWorld.ts`
- `src/weapons/WeaponCatalog.ts`
- `src/weapons/WeaponFactory.ts`
- `src/weapons/WeaponInstance.ts`
- `src/controls/ControlTuning.ts`
- `src/combat/CombatSystem.ts`
- `src/tests/PhysicsVerification.ts`

---

## 5. Files Modified
- `src/humanoid/HumanoidMeshes.ts`
- `src/controls/ControlTuning.ts`
- `src/humanoid/ActiveRagdoll.ts`
- `src/humanoid/ArmHandController.ts`
- `src/physics/JointControllers.ts`
- `src/tests/PhysicsVerification.ts`
- `HUMAN_BIOMECHANICS_REWORK_REPORT.md` (added)

---

## 6. Anatomical Hand/Thumb Parity & Weapon/Shield Grip Geometry
- **Mirrored Hand Anatomy (`src/humanoid/HumanoidMeshes.ts`)**: Applied `sideSign = partId === 'handR' ? 1 : -1` so `handR` places its thumb at `+0.036` and `handL` places its thumb at `-0.036`, with fingers staggered anatomically from index (`sideSign * +0.023`) to pinky (`sideSign * -0.0235`) curling toward the palm (`-Z`).
- **Ergonomic 30° Diagonal Saber Grip (`src/humanoid/ArmHandController.ts`)**:
  - `DEFAULT_MELEE_LOCAL_ROT_R`: Weapon `+Y` blade axis exits at `(0.5, -0.8660254, 0)` (30° diagonal between thumb `+X` and knuckles `-Y`), cutting edge `+X` exits forward `(-0.8660254, -0.5, 0)` (aligning battle axe blade, longsword/arming sword edge, and mace striker forward), flat `+Z = +Z`.
  - `DEFAULT_MELEE_LOCAL_ROT_L`: Exact mirror for left-hand offhand weapons/punches.
  - `MELEE_HAND_ANCHOR = { x: 0, y: -0.032, z: -0.028 }` and `MELEE_WEAPON_ANCHOR = { x: 0, y: 0, z: 0 }`: Seats weapon handle cleanly inside the curved palm-and-finger pocket (`maxHandleErr = 0.00 cm` in `TEST V`).
- **Rear-Handle Shield Mount**:
  - `DEFAULT_SHIELD_LOCAL_ROT_L` / `_R` orient shield `+X` along wrist/forearm, `+Y` thumb-up, and `+Z` boss facing outward away from the back of the hand.
  - `SHIELD_HAND_ANCHOR = { x: 0, y: -0.032, z: -0.026 }`, `SHIELD_WEAPON_ANCHOR = { x: 0, y: 0, z: -0.042 }` (matching `WeaponFactory.ts` rear grip bar at `z = -0.045`), keeping shield mass cleanly forward (`+1.6 cm` center clearance, `0.00 cm` handle error, `shieldFwd = 0.96`).

---

## 7. Frame-0 Combat-Ready Arm Spawn Posture
- Added `armSpawnQuats` in `src/humanoid/ActiveRagdoll.ts` constructor (`upperArmR/L` flexed forward/outward, `forearmR/L` flexed `~1.15–1.18 rad`, `handR/L` rolled `±π/2` into handshake guard) paired with exact initial joint placement in `ArmHandController.grabWeapon` (`snapInterpolation`).
- Eliminated frame-0 longsword floor penetration (`TEST A` idle drift `0.0111 m`, `TEST Q` dummy hits `5`, `dmg = 48`).

---

## 8. Coordinated Shoulder -> UpperArm -> Elbow -> Forearm -> Wrist -> Weapon Chain
1. **Behind-Spine Exclusion & *Vom Tag* Rear Shoulder Workspace (`enforceTorsoClearance`)**:
   - Caps rear hand excursion (`maxBehindShoulderZ = 0.145 m`) and pushes rear-plane hands (`localPos.z < -0.015`) outside the lateral shoulder flank (`sideSign * localPos.x >= 0.21 + (-0.015 - localPos.z) * 0.48`), preventing behind-spine tunneling (`spineTunnel = false` in `TEST W`, `maxRearZ = +0.08 m`) while allowing natural behind-shoulder blade prep across all 4 weapons (`TEST R`: `4weapons = true`, `behindZ = +0.72 m`).
2. **2-Pass Humeral-Elbow Assist (`computeHumeralAssistAngle` & `applyShoulderRollToPole`)**:
   - Shares axial roll into the upper-arm elbow pole (`shoulderRollCoupling = 0.32`) and adds Pass-2 humeral pole assist (`comfortTwistRad = 1.05`, `maxAssistRad = 0.55`) when pronation/supination demand climbs, keeping the forearm aligned naturally without crossing the `±π` seam.
3. **Anatomical Forearm-to-Wrist Swing-Twist Guard (`constrainHandTargetToForearm`)**:
   - Decomposes target hand rotation relative to the forearm's neutral handshake frame (`_foreTargetQuat * RotateY(sideSign * π/2)`), bounding forearm twist to `forearmMaxTwistRad = 1.62 rad` and radiocarpal wrist flexion/deviation to `wristMaxFlexRad = 1.60 rad`.

---

## 9. Weapon Inertia, Low-Inertia Roll Stabilization & Clash Recovery
- **Principal-Axis Spring Stabilization (`src/physics/JointControllers.ts`)**: Added `stabilizeLowInertiaAxes` in `applyOrientationPDTorque` (`maxKpFactor = min(2800, 0.82 / dt²)`), preventing discrete ringing on ultra-low-inertia sword blade roll axes (`0.0004–0.0007 kg·m²`) while leaving high-inertia swing axes (`0.073–0.229 kg·m²`) at 100% authority (`handShare = 0.30` with `0.30 * extraInertia` damping + `weapon` share `1.08`).
- **Balanced Input Inertia Filtering (`weaponInertiaFilterGain = 0.14`)**: Adds subtle heavy-weapon smoothness on top of true Rapier mass & rotational inertia (`1.15 kg` arming sword vs `2.35 kg` battle axe) without introducing sluggish pointer lag.
- **Collision Deflection & Balance Compensation**: `ActiveRagdoll.updateBalanceController` scales torso upright stiffness slightly with carried weapon mass (`massComp <= 1.28`), and `TEST X` confirms physical shield-clash deflection (`clashes = 5`, `deflectAv = 10.09 rad/s`), retained grip (`grip = true`), and smooth post-clash guard recovery (`recUp = 0.70`, `clashJoint = 0.19 cm`).

---

## 10. Automated Physics Verification Results (`npx tsx src/tests/runPhysicsTests.ts`)
All **26 / 26** tests pass:

| Test | Description | Result | Key Metrics |
| :--- | :--- | :--- | :--- |
| `TEST A` | Idle Stability (30s / 1800 steps) | PASS | `maxDrift=0.0111m`, `maxYawErr=0.0172rad`, `finalPelvisY=0.877m`, `finalSpeed=0.0164m/s` |
| `TEST B` | Forward Movement (3.0s W) | PASS | `forwardDist=10.689m`, `lateralErr=0.002m`, `pelvisY=0.863m` |
| `TEST C` | Stop & Deceleration | PASS | `speed@1s=0.0620m/s`, `finalSpeed=0.0060m/s`, `lateDrift=0.0023m` |
| `TEST D` | Camera-Relative Directions @ 60° | PASS | W/S/A/D/Diag angular error `0.0°–0.3°`, dist `4.85–4.92m` |
| `TEST E` | External Impact & Stagger Recovery | PASS | `peakDispX=0.183m`, `postPelvisY=0.872m`, `postSpeed=0.0136m/s` |
| `TEST F` | Physical Knockdown Recovery | PASS | `knockedOnImpact=true`, `postPelvisY=0.872m`, `maxStepDeltaY=0.0565m` |
| `TEST G` | Joint Anchor Stability (16 joints) | PASS | `maxIdleSep=0.04cm`, `maxWalkSep=0.08cm` |
| `TEST H` | Frame Rate & Substep Independence | PASS | 30/60/120fps `6.81m`, 90Hz/2sub `6.73m` (`spread=0.083m`) |
| `TEST I` | Mobile Virtual Joystick & Release | PASS | `dead=(0,0)`, `diagMag=1.000`, `walkZ=-2.97m`, `stopSpeed=0.0042m/s` |
| `Regression` | Weapon Grip, Swing Velocity & Disarm | PASS | `grabbed=true`, `peakBladeSpeed=12.33m/s`, `disarmed=true` |
| `Regression` | Weapon-vs-Body Collision Damage | PASS | `hitsDetected=2`, `defenderDamage=15`, `defenderHealth=85` |
| `TEST J` | Smooth Accel, Strafe & 90°/180° Turning | PASS | `earlySpeed=0.33m/s`, `maxStepYaw=0.159rad`, `yaw180Err=0.036rad` |
| `TEST K` | Direct Weapon Dir, Wrist Roll & 2-Bone IK | PASS | `horizSpan=1.84m`, `vertSpan=1.29m`, `edgeRot=1.42rad`, `jointErr=0.01cm` |
| `TEST L` | Gait Transitions & Visual Variants | PASS | `minHandAhead=0.46m`, `minHeadParts=25`, smooth state machine |
| `TEST M` | Aggressive Stance & Upright Shield | PASS | `sword(up=0.66,fwd=0.72)`, `shield(up=0.95,faceFwd=0.96)`, `axeUp=0.75`, `maceUp=0.73` |
| `TEST N` | Direct Mouse Weapon Manipulation | PASS | `maxStepTipJump=0.027m`, `peakDirectSweepSpeed=9.36m/s`, `jointErr=0.01cm` |
| `TEST O` | Camera/Weapon Separation, Q Guard, Shift Dodge | PASS | `camMoved=true`, `guardFaceFwd=0.94`, `dodgeDist=1.58m` |
| `TEST P` | Mobile Multitouch Controls API | PASS | `moveMag=1.00`, `swing=(0.38,0.19)`, `camYaw=-0.358` |
| `TEST Q` | Free Training Dummy & Cleanup | PASS | `zeroAI=true`, `hits=5`, `zones=[right_arm,torso]`, `dmg=48`, `zeroLeaks=true(0/0)` |
| `TEST R` | 3D Workspace & Multi-Weapon Transitions | PASS | `4weapons=true`, `behindZ=+0.72m`, `overHead=+1.13m`, `minTorsoClear=0.37m`, `maxJointErr=0.14cm` |
| `TEST S` | Whole-Arm Coordination & Torso Coil | PASS | `chestYawSpan=0.47`, `upperArmRot=1.24rad`, `cutPeak=7.79m/s`, `recUp=0.70` |
| `TEST T` | Persistent Pose Walking & Yielding Sway | PASS | `noSnap=true`, `walkDist=6.83m`, `poseDrift=0.034m`, `walkSlash=12.99m/s` |
| `TEST U` | Extended-Pose Framerate/Substep Determinism | PASS | `tipSpread=0.018m`, `j=0.0cm` across 30/60/120fps + 90Hz/2sub |
| `TEST V` | **New**: Anatomical Grip, Thumb Parity & Shield Handle | PASS | `parity=true`, `maxHandleErr=0.00cm`, `maxShieldErr=0.00cm`, `minSaberDot=1.000`, `minEdgeFwd=0.69`, `shieldClear=+1.6cm`, `curl=1.15rad` |
| `TEST W` | **New**: Arm Joint Limits & Behind-Spine Exclusion | PASS | `spineTunnel=false`, `maxRearZ=+0.08m`, `prepTipZ=+0.67m`, `elbow=[0.40..2.46]rad`, `settledSwing=1.68rad`, `settledTwist=1.83rad`, `rollSpan=2.85rad`, `jointErr=0.14cm` |
| `TEST X` | **New**: Clash Deflection, Recovery & Walk+Pose | PASS | `clashes=5`, `deflectAv=10.09rad/s`, `grip=true`, `recUp=0.70`, `clashJoint=0.19cm`, `walkDist=3.05/3.05/3.00m`, `walkSpread=0.047m`, `tipSpread=0.010m` |

---

## 11. Build, TypeScript & Verification Honesty Statement
- **TypeScript (`npm run lint` / `tsc --noEmit`)**: Passed cleanly with zero errors.
- **Production Bundle (`npm run build` / `compile_applet`)**: Succeeded cleanly.
- **Physics Suite (`npx tsx src/tests/runPhysicsTests.ts`)**: Executed in headless Node.js with real Rapier3D WASM and Three.js scene objects (**26 / 26 PASS**).
- **Important Honesty Note**: Live interactive browser gameplay using a physical mouse, keyboard, or touchscreen in a WebGL window was **not** performed in this headless container; all runtime behavior claims above are verified via deterministic headless Rapier3D/Three.js simulations and static compilation checks rather than manual live browser playtesting.
