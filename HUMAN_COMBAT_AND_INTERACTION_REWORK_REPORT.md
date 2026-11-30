# Medieval Blood Arena — Human Combat, Anatomy, Dummy, Penetration & Dual-Hand Unarmed Rework Report

## 1. Executive Summary

This iteration completed the multi-phase physical combat, anatomical realism, straw dummy, physical weapon penetration/extraction, and independent dual-hand unarmed combat rework in the existing **Medieval Blood Arena** React + TypeScript + Three.js + Rapier3D active-ragdoll codebase, while preserving all direct weapon manipulation mechanics, Free Training mode, desktop/mobile controls, and AI compatibility.

All **30/30** verification tests (`TEST A` through `TEST AB` plus 2 core combat regressions), `tsc --noEmit`, `lint_applet`, `compile_applet`, and `npm run build` pass after the final code edit.

---

## 2. Root Causes Identified & Resolved

1. **Symmetrical Rear Pull Chest Asymmetry & Cross-Hand Clipping**:
   - **Cause**: Upper-torso coil yaw (`weaponFollowYaw` in `ActiveRagdoll.ts`) originally tracked only the right arm's horizontal swing (`sx`), causing symmetrical dual-hand rear pulls to twist the chest unevenly toward the right shoulder. Additionally, inter-hand spacing only adjusted left-vs-right position when separated strictly in XYZ without resolving XZ/YZ lateral crossings or physical hand-body impulse collisions during high-speed cross sweeps.
   - **Fix**: Balanced `coilX` across left and right arms when dual-hand or left-hand manipulation is active, tightened `maxBehindShoulderZ = 0.125`, refined `minInterHandSpacing = 0.19` with non-crossing lateral separation and slight vertical stagger, and added a physical hand-to-hand clearance impulse guard in `ArmHandController.update()` (`minPhysDist = 0.175`) when fighting unarmed.
2. **Rapier Prismatic Penetration Joint Orientation Snap**:
   - **Cause**: `RAPIER.JointData.prismatic(anchor1, anchor2, axis)` defaults both `frame1` and `frame2` to identity quaternions unless `setFrameX1` and `setFrameX2` are applied on the created `PrismaticImpulseJoint`. Without explicit frame alignment, embedding a horizontal sword thrust into an upright dummy torso violently snapped the blade 90° upright, exploding wound depth (`+0.083m -> -0.402m`) and falsely extracting or breaking grip.
   - **Fix**: `PenetrationSystem.createEmbed()` now computes `_qWorldFrame.setFromUnitVectors(_xAxis, _entryWorld)` and applies `setFrameX1(qTargetInv * qWorldFrame)` and `setFrameX2(qWeaponInv * qWorldFrame)`, preserving exact entry orientation (`0.00000 rad` drift) while constraining travel strictly along the wound channel `[-0.018, maxDepth]`. Added post-impact inelastic velocity absorption, viscous wound damping (`7.5 * resistance`), outward axial pull accumulation for held weapons, and dropped-embedded persistence (`ownerId === null && isEmbedded`).
3. **Straight Thrust Shoulder-Offset Misses & Embedded Idle Yank**:
   - **Cause**: Right-handed thrusts extended parallel at `x = +0.15` without inward convergence onto the forward centerline, and releasing manipulation while embedded allowed the idle combat stance to yank blades back out of straw targets.
   - **Fix**: Aligned forward thrusts smoothly toward the aim centerline (`_rawLocalPos.x = 0.10..0.11`, `_rawLocalDir.x = -0.10..-0.05` at `sx = 0`) and reduced passive arm return stiffness (`0.08` stiffness / `0.12` force scale) when the held weapon is embedded and no manipulation/thrust input is active.
4. **Dummy Anchor Stability Under Heavy Slashes & Penetrations**:
   - **Fix**: Calibrated straw training dummy rigid-body masses (`torsoCol: 19 kg`, `headCol: 4.2 kg`, `armCol: 3.1 kg`) and upright PD springs (`torsoBody: kp=900, kd=62, max=940`; `headBody: kp=94, kd=6.6, max=90`; `arms: kp=64, kd=4.8, max=60`) so heavy cuts trigger realistic directional recoil (`~8.3cm` lean) and upright recovery (`1.66m`) without toppling or drifting across the arena floor.

---

## 3. Implemented Changes by Phase

### Phase 1 — Strict Anatomical Arm Limits & Clearance
- **Files**: `src/controls/ControlTuning.ts`, `src/humanoid/ArmHandController.ts`, `src/humanoid/ActiveRagdoll.ts`
- Enforced symmetric anatomical rear bounds (`maxBehindShoulderZ: 0.125`), spine rear lateral clearance (`minSpineRearLateralX: 0.21`), head cylinder clearance (`headClearanceRadius: 0.155`), and dual-arm torso clearance for both left (`sideSign = -1`) and right (`sideSign = +1`) arms.
- Enforced inter-hand target spacing (`minInterHandSpacing: 0.19`) in both `updateRightArm` and `updateLeftArm` plus physical unarmed inter-hand impulse separation (`minPhysDist = 0.175`).
- Balanced `ActiveRagdoll` chest coil (`weaponFollowYaw` and `idleChestTurn` `dualBalanceScale`) when dual/left unarmed manipulation is active.

### Phase 2 — Humanoid Anatomy, Proportions & Multi-Pose Hands
- **Files**: `src/humanoid/HumanoidMeshes.ts`, `src/humanoid/ArmHandController.ts`
- Sculpted `LatheGeometry` and `ExtrudeGeometry` anatomical profiles for cranium, tapered mandible/jaw, sternocleidomastoid neck, torso, pelvis, tapered upper arms/forearms, thighs/calves, boot vamps, articulated palms, segmented fingers (`fingersPivot`), and thumb meshes (`thumbMesh`).
- Implemented continuous animated finger/thumb curl interpolation across `'open'`, `'relaxed'`, `'grip'`, and `'fist'` hand poses driven automatically by weapon state and combat actions (`TEST Z`: `curl = 0.06 < 0.28 < 1.68 rad`).

### Phase 3 — Medieval Straw Training Dummy
- **Files**: `src/environments/TrainingDummy.ts`, `src/environments/ProceduralTextures.ts`
- Built an articulated straw-sheaf medieval training dummy (`straw` collider metadata on torso, head, and arms) mounted on a fixed cross-timber medieval pedestal base (`baseCol` with `wood` metadata) and spring-restored oak spine post.
- Features procedural woven straw and twisted hemp rope textures, frayed straw skirt and crown tufts, per-zone hit flash feedback, directional hit reactions, and rock-solid upright recovery.

### Phase 4 — Physical Weapon Penetration & Axial Extraction
- **Files**: `src/combat/PenetrationSystem.ts`, `src/weapons/WeaponCatalog.ts`, `src/weapons/WeaponInstance.ts`, `src/combat/CombatSystem.ts`
- Material-scaled penetration thresholds across `straw`, `flesh`, `wood`, and `armor`, while cleanly excluding `shield`, `metal`, `stone`, and blunt weapons (`mace` and `shield` have `canThrust: false, canCut: false`).
- Safe post-drain queue processing (`queueCandidate` inside Rapier contact force drain, `createEmbed` & `postStep` outside the event drain lock).
- Arbitrary-angle `PrismaticImpulseJoint` via `setFrameX1` / `setFrameX2`, initial depth embedding (`min(maxDepth * 0.65, 0.11)`), wound-axis damping, outward axial extraction while keeping grip, embedded-weapon drop persistence (`ownerId === null && isEmbedded`), particle/audio feedback, and clean `reEmbedCooldown = 0.22s`.

### Phase 5 & Phase 6 — Dual-Hand Unarmed Combat & AI Compatibility
- **Files**: `src/controls/InputManager.ts`, `src/game/GameEngine.ts`, `src/ui/MobileControls.tsx`, `src/ui/ControlsModal.tsx`, `src/ui/GameHUD.tsx`, `src/ui/TrainingDock.tsx`, `src/ai/FighterAI.ts`
- **Desktop Unarmed Controls**:
  - Automatic `'relaxed'` -> `'fist'` hand closing during active unarmed offense/guard.
  - `F` (`switchHand`): toggle active single-hand control between Left Hand and Right Hand when unarmed.
  - Hold `X` (`dualHand`): drive Left and Right hands simultaneously (symmetric dual punches/guards).
  - `Q` (`shieldGuard`): raise high boxer's dual-hand guard when unarmed.
  - Left Mouse (`thrustActive` / `leftThrustActive`): straight jab/cross punches with velocity-scaled fist damage (`CombatSystem`: `1.65 m/s` vs body, `1.55 m/s` vs dummy, `1.85 m/s` vs shield).
  - Seamless transition back to weapon stance upon picking up or spawning weapons (`E` / `G` / Training Dock).
- **Mobile Unarmed Controls**:
  - Dedicated simultaneous multitouch Left Hand pad + Right Hand pad when unarmed, alongside left analog movement joystick, camera strip, and Guard/Dodge/Jump buttons.
- **AI Compatibility (`FighterAI.ts`)**:
  - When disarmed with no reachable weapon nearby, AI closes to unarmed range (`<= 1.15m`), closes both hands to `'fist'`, alternates left and right strikes/jabs, and guards dynamically (`BLOCK_PARRY`).

---

## 4. Verification Summary

*Note: Physics simulation was verified headlessly via Node/Rapier (`tsx`), alongside TypeScript static type-checking, linting, and Vite production bundling. Interactive manual browser playtesting was not executed in this environment.*

### Physics Test Suite (`npx tsx src/tests/runPhysicsTests.ts`) — **30 / 30 PASSED**
- **`TEST A`–`TEST X` + 2 Core Regressions (26/26 PASSED)**:
  - No regressions across locomotion (`TEST A` maxDrift `0.0111m`, `TEST B` forward `10.689m`, `TEST D` 0.0°–0.3° directional accuracy, `TEST H` 30/60/120fps spread `0.083m`), combat stances (`TEST M`), direct mouse/touch weapon workspace (`TEST N`–`TEST R`), whole-arm coordination (`TEST S`–`TEST U`), hand/handle/edge parity (`TEST V`), biomechanical spine/elbow limits (`TEST W`), and weapon/shield clashes (`TEST X`).
  - `TEST Q` Free Training Dummy stability confirmed (`hits=4`, `dmg=40`, `headY=1.66m`, `zeroLeaks=true`).
- **`TEST Y` — Strict Anatomical Arm Limits (L & R), Spine/Head Clearance & Inter-Hand Spacing (PASS)**:
  - `spineViol=(L:false,R:false), headClip=false, maxRearZ=(L:0.20,R:0.20)m, minInterHand=9.2cm, prepTipZ=+0.68m, jointErr=0.20cm`
- **`TEST Z` — Humanoid Visual Alignment, Hand Pose Curl & Straw Dummy Stability/Recovery (PASS)**:
  - `headChildren=26, visErr=0.06cm, curl=(0.06<0.28<1.68), strawMeta=true, idleY=1.66m, lean=8.3cm, recY=1.66m, recErrZ=0.2cm`
- **`TEST AA` — Physical Weapon Penetration, Blunt Exclusion, Embedded Drop & Axial Extraction (PASS)**:
  - `maceBlocked=true, embedded=true(straw), held=true, extracted=true, keptGrip=true, droppedEmbedded=true, hits=3`
- **`TEST AB` — Independent Dual-Hand Unarmed Control, Fist Velocity Scaling & Combat Transitions (PASS)**:
  - `indepInput=true, dualSpreadY=42.5cm, slowVsFast=1.13/7.05m/s, fistDmg=12, dummyHits=2, equipCycle=true`

### Build & Static Analysis
- `npx tsc --noEmit`: Passed (0 errors).
- `npm run build` (`vite build`): Passed (`✓ built in 1.99s`).
- `compile_applet` & `lint_applet`: Verified clean.
