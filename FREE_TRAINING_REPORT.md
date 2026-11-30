# FREE TRAINING REPORT — Medieval Blood Arena

## 1. Overview

Added a standalone **Free Training** mode (`'free_training'`) designed purely for practicing direct mouse/touch melee swings, weapon guards, shield blocks, dodges, and weapon swaps against an articulated wooden training dummy—with **zero enemy AI** and **zero win/loss interruptions**.

---

## 2. Implemented Architecture & Files

1. **Mode Registration & Rules (`src/core/types.ts`, `src/gameModes/GameModes.ts`)**:
   - Added `'free_training'` to `GameModeId`.
   - `createModeRules('free_training')` sets `title: 'Free Training'`, `arenaKind: 'free_training'`, and `getInitialOpponents: () => []` (guaranteed 0 opponents).
2. **Articulated Multi-Zone Wooden Training Dummy (`src/environments/TrainingDummy.ts`)**:
   - Built a grounded oak pedestal (`baseBody`) supporting a spring-restored 4-zone articulated dummy via Rapier3D spherical joints and `applyOrientationPDTorque` restoring forces:
     - `torso` (`26 kg` leather-wrapped oak barrel),
     - `head` (`5.5 kg` hardwood target with iron brow band),
     - `left_arm` (`4.0 kg` hinged spar),
     - `right_arm` (`4.0 kg` hinged spar).
   - Fixed a critical collision filtering bug where `dummyGroups` omitted `ALL_HELD_WEAPONS_MASK`, ensuring player-held weapons physically strike and deflect every dummy zone cleanly.
   - Replaced invalid `SphericalImpulseJoint.configureMotorPosition(...)` calls (which throw at runtime in Rapier3D JS/WASM) with fixed-timestep `applyOrientationPDTorque` upright & relative spring restoration across both `TrainingDummy.ts` and legacy `ArenaBuilder.ts` dummies.
   - Zone-weighted damage feedback (`head: 1.35x`, `torso: 1.0x`, `arms: 0.85x`), wood particle chips, wood thud audio, directional physics impulse, and brief per-zone emissive hit flash (`zoneMats[zone]`).
3. **Free Training Courtyard & Match Flow (`src/environments/ArenaBuilder.ts`, `src/core/GameEngine.ts`)**:
   - Unobstructed sunlit practice yard with a wooden palisade perimeter, weapon rack (`longsword`, `arming_sword`, `battle_axe`, `mace`, `shield`) to the left, and the articulated dummy centered straight ahead (`(0, 0, -1.8)`) facing the player (`(0, 0, 0.75)`).
   - Zero AI opponents spawned and match end conditions disabled in `evaluateGameModeRules`.
   - Live `TrainingStats` tracked and emitted in HUD snapshots (`hitsLanded`, `lastHitZone`, `lastHitDamage`, `lastImpactSpeed`, `peakImpactSpeed`, `sessionDurationSec`).
   - Full resource cleanup (`clearMatchEntities` + `ArticulatedTrainingDummy.dispose`) removes all interpolations, joints, colliders, rigid bodies, and cloned materials cleanly on Restart or Return to Menu.
4. **Minimal Practice UI (`src/ui/TitleScreen.tsx`, `src/ui/GameHUD.tsx`, `src/ui/TrainingDock.tsx`, `src/App.tsx`)**:
   - Prominent **Free Training** entry on the main menu alongside Training Yard, Honor Duel, Endless Survival, and Grand Melee Arena.
   - Clean, uncluttered Free Training HUD showing current weapons, stamina bar, concise control hint, Restart Training (`R`), Return to Menu, compact tabular dummy hit telemetry (Zone / Damage / Speed / Peak), and a bottom **Arsenal** switcher (`TrainingDock`) to test any melee weapon + optional shield immediately without restarting.

---

## 3. Verification Summary

- **`TEST Q` (Free Training Mode, Multi-Zone Articulated Dummy & Leak-Free Cleanup)**: **PASS**
  - Verified `getInitialOpponents('high').length === 0`.
  - Verified direct physics weapon sweeps struck articulated dummy targets (`hits=2, zones=[torso,right_arm], peakSpd=2.80m/s, dmg=18`), physically deflected and restored the dummy upright (`headY=1.57m`), and returned exact baseline body/collider counts (`zeroLeaks=true(0/0)`) across repeated build/spawn/dispose cycles.
- **Full Suite (`npx tsx src/tests/runPhysicsTests.ts`)**: **19 / 19 PASS**.
- **TypeScript & Production Bundle (`tsc --noEmit` + `npm run build`)**: **PASS** with 0 errors.
- **Testing Boundary**: Automated physics and lifecycle verification passed in Node; live browser rendering and manual playtesting in the Vite UI were not executed in this headless container.
