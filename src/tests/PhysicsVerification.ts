import * as THREE from 'three';
import { loadRapier, RAPIER } from '../physics/RapierLoader';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { ActiveRagdoll, type FighterControlIntent } from '../humanoid/ActiveRagdoll';
import { WeaponInstance } from '../weapons/WeaponInstance';
import { CombatSystem } from '../combat/CombatSystem';
import { ParticlePool } from '../combat/ParticlePool';
import { AudioEngine } from '../audio/AudioEngine';
import { EventBus } from '../core/EventBus';
import { InputManager } from '../controls/InputManager';
import { DEFAULT_SETTINGS } from '../controls/ControlTuning';
import { buildArena } from '../environments/ArenaBuilder';
import { createArticulatedTrainingDummy } from '../environments/TrainingDummy';
import type { ArenaTextureSet } from '../environments/ProceduralTextures';
import { createModeRules } from '../gameModes/GameModes';
import { BODY_PART_ORDER } from '../humanoid/AnatomySpec';
import type { DummyHitZone } from '../core/types';

export interface PhysicsTestCaseResult {
  name: string;
  passed: boolean;
  details: string;
  durationMs: number;
}

function makeIntent(moveX = 0, moveZ = 0, yaw = 0): FighterControlIntent {
  return {
    moveX,
    moveZ,
    facingYaw: yaw,
    jumpPressed: false,
    arm: {
      aimYaw: yaw,
      aimPitch: 0,
      swingX: 0,
      swingY: 0,
      attackHeld: false,
      defendHeld: false,
      thrustActive: false,
      leftPunchActive: false,
    },
  };
}

function createTestArenaFloor(physics: PhysicsWorld): void {
  const floorBody = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
  );
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setFriction(0.95).setRestitution(0.05),
    floorBody,
  );
}

function createTestFighter(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  yaw = 0,
  equipDefaultLoadout = false,
): { fighter: ActiveRagdoll; weapons: WeaponInstance[] } {
  const fighter = new ActiveRagdoll(physics, scene, {
    name: 'TestKnight',
    isPlayer: true,
    slotIndex: 0,
    spawnPos: new THREE.Vector3(0, 0, 0),
    facingYaw: yaw,
    appearance: { tunicColor: 0x7a1c1c, metalTint: 0xcccccc, armorTier: 'heavy' },
  });

  const weapons: WeaponInstance[] = [];
  if (equipDefaultLoadout) {
    const sword = new WeaponInstance(physics, scene, 'longsword', new THREE.Vector3(0.3, 1.0, 0));
    const shield = new WeaponInstance(physics, scene, 'shield', new THREE.Vector3(-0.3, 1.0, 0));
    fighter.armController.grabWeapon(physics, sword, 'right');
    fighter.armController.grabWeapon(physics, shield, 'left');
    weapons.push(sword, shield);
  }
  return { fighter, weapons };
}

function cameraRelativeToWorld(moveX: number, moveY: number, camYaw: number): { x: number; z: number } {
  const fwdX = -Math.sin(camYaw);
  const fwdZ = -Math.cos(camYaw);
  const rightX = Math.cos(camYaw);
  const rightZ = -Math.sin(camYaw);
  const wx = rightX * moveX + fwdX * moveY;
  const wz = rightZ * moveX + fwdZ * moveY;
  return { x: Math.abs(wx) < 1e-6 ? 0 : wx, z: Math.abs(wz) < 1e-6 ? 0 : wz };
}

function hasAnyNonFinite(fighter: ActiveRagdoll): boolean {
  for (const partId of BODY_PART_ORDER) {
    const p = fighter.bodies[partId].translation();
    const v = fighter.bodies[partId].linvel();
    const w = fighter.bodies[partId].angvel();
    if (
      !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z) ||
      !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z) ||
      !Number.isFinite(w.x) || !Number.isFinite(w.y) || !Number.isFinite(w.z)
    ) {
      return true;
    }
  }
  return false;
}

export async function runPhysicsVerificationSuite(): Promise<PhysicsTestCaseResult[]> {
  const results: PhysicsTestCaseResult[] = [];
  await loadRapier();

  // TEST A — Idle Stability (30 seconds = 1800 steps with default longsword + shield equipped)
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);

    const intent = makeIntent(0, 0, 0);
    let maxHorizDrift = 0;
    let maxYawDrift = 0;

    for (let i = 0; i < 1800; i++) {
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, intent),
        (dt) => weapons.forEach((w) => w.updateKinematics(dt)),
      );
      const p = fighter.getPosition();
      const d = Math.hypot(p.x, p.z);
      if (d > maxHorizDrift) maxHorizDrift = d;
      const yawErr = Math.abs(fighter.getFacingYaw());
      if (yawErr > maxYawDrift) maxYawDrift = yawErr;
    }

    const finalPos = fighter.getPosition();
    const finalVel = fighter.bodies.pelvis.linvel();
    const finalSpeed = Math.hypot(finalVel.x, finalVel.z);
    const nonFinite = hasAnyNonFinite(fighter);
    const upright = finalPos.y > 0.82 && finalPos.y < 1.02 && !fighter.isKnockedDown;
    const passed =
      !nonFinite &&
      upright &&
      maxHorizDrift < 0.08 &&
      maxYawDrift < 0.08 &&
      finalSpeed < 0.05;

    results.push({
      name: 'TEST A — Idle Stability (30s / 1800 steps, sword+shield)',
      passed,
      details: `maxDrift=${maxHorizDrift.toFixed(4)}m, maxYawErr=${maxYawDrift.toFixed(4)}rad, finalPelvisY=${finalPos.y.toFixed(3)}m, finalSpeed=${finalSpeed.toFixed(4)}m/s, knockedDown=${fighter.isKnockedDown}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // TEST B — Movement (hold W for 3s)
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);

    const intent = makeIntent(0, -1, 0); // Forward (-Z) at yaw=0
    for (let i = 0; i < 180; i++) {
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, intent),
        (dt) => weapons.forEach((w) => w.updateKinematics(dt)),
      );
    }

    const pos = fighter.getPosition();
    const forwardDist = -pos.z;
    const lateralError = Math.abs(pos.x);
    const upright = pos.y > 0.8 && pos.y < 1.02 && !fighter.isKnockedDown;
    const passed = !hasAnyNonFinite(fighter) && upright && forwardDist > 7.5 && lateralError < 0.35;

    results.push({
      name: 'TEST B — Forward Movement (hold W for 3.0s)',
      passed,
      details: `forwardDist=${forwardDist.toFixed(3)}m, lateralErr=${lateralError.toFixed(3)}m, pelvisY=${pos.y.toFixed(3)}m, knockedDown=${fighter.isKnockedDown}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // TEST C — Stop (walk 2s then release all keys and measure deceleration & post-stop drift)
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);

    const walkIntent = makeIntent(0, -1, 0);
    for (let i = 0; i < 120; i++) {
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, walkIntent),
        (dt) => weapons.forEach((w) => w.updateKinematics(dt)),
      );
    }

    const stopIntent = makeIntent(0, 0, 0);
    let speedAfter1s = 0;
    let posAt1_5s = new THREE.Vector3();
    for (let i = 0; i < 150; i++) {
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, stopIntent),
        (dt) => weapons.forEach((w) => w.updateKinematics(dt)),
      );
      if (i === 59) {
        const v = fighter.bodies.pelvis.linvel();
        speedAfter1s = Math.hypot(v.x, v.z);
      }
      if (i === 89) {
        fighter.getPosition(posAt1_5s);
      }
    }

    const finalPos = fighter.getPosition();
    const finalVel = fighter.bodies.pelvis.linvel();
    const finalSpeed = Math.hypot(finalVel.x, finalVel.z);
    const lateDrift = Math.hypot(finalPos.x - posAt1_5s.x, finalPos.z - posAt1_5s.z);
    const passed =
      !fighter.isKnockedDown &&
      speedAfter1s < 0.08 &&
      finalSpeed < 0.025 &&
      lateDrift < 0.025;

    results.push({
      name: 'TEST C — Stop & Deceleration (release all keys after walk)',
      passed,
      details: `speed@1s=${speedAfter1s.toFixed(4)}m/s, finalSpeed=${finalSpeed.toFixed(4)}m/s, lateDrift(1.5-2.5s)=${lateDrift.toFixed(4)}m`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // TEST D — Direction Changes (W/S/A/D + Diagonal relative to rotated Camera Yaw)
  {
    const t0 = performance.now();
    const camYaw = Math.PI / 3; // 60 deg rotated camera
    const cases: Array<{ label: string; ix: number; iy: number }> = [
      { label: 'W', ix: 0, iy: 1 },
      { label: 'S', ix: 0, iy: -1 },
      { label: 'A', ix: -1, iy: 0 },
      { label: 'D', ix: 1, iy: 0 },
      { label: 'W+D', ix: Math.SQRT1_2, iy: Math.SQRT1_2 },
    ];

    const summary: string[] = [];
    let allOk = true;

    for (const c of cases) {
      const scene = new THREE.Scene();
      const physics = new PhysicsWorld(60, 1);
      createTestArenaFloor(physics);
      const { fighter, weapons } = createTestFighter(physics, scene, camYaw, false);

      const worldDir = cameraRelativeToWorld(c.ix, c.iy, camYaw);
      const intent = makeIntent(worldDir.x, worldDir.z, camYaw);
      for (let i = 0; i < 90; i++) {
        physics.step(
          1 / 60,
          (dt) => fighter.updatePhysics(dt, intent),
          () => {},
        );
      }

      const pos = fighter.getPosition();
      const disp = Math.hypot(pos.x, pos.z);
      const dot = disp > 0.01 ? (pos.x * worldDir.x + pos.z * worldDir.z) / disp : 0;
      const angleErrDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(dot, -1, 1)));
      const ok = disp > 3.0 && angleErrDeg < 10 && !fighter.isKnockedDown;
      if (!ok) allOk = false;
      summary.push(`${c.label}:dist=${disp.toFixed(2)}m/err=${angleErrDeg.toFixed(1)}°`);

      fighter.dispose();
      weapons.forEach((w) => w.dispose(physics, scene));
      physics.dispose();
    }

    results.push({
      name: 'TEST D — Camera-Relative Direction Changes (W/S/A/D/Diag @ yaw=60°)',
      passed: allOk,
      details: summary.join(', '),
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // TEST E — External Impact (moderate chest impulse -> stagger & controlled recovery)
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);

    const idleIntent = makeIntent(0, 0, 0);
    // Settle briefly for 20 steps
    for (let i = 0; i < 20; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idleIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }

    fighter.applyDamage(15, 0.42, 'chest', new THREE.Vector3(36, 2.0, 0));
    let peakX = 0;
    for (let i = 0; i < 180; i++) {
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, idleIntent),
        (dt) => weapons.forEach((w) => w.updateKinematics(dt)),
      );
      peakX = Math.max(peakX, Math.abs(fighter.getPosition().x));
    }

    const pos = fighter.getPosition();
    const vel = fighter.bodies.pelvis.linvel();
    const postSpeed = Math.hypot(vel.x, vel.z);
    const passed = peakX > 0.15 && !fighter.isKnockedDown && pos.y > 0.8 && postSpeed < 0.08;

    results.push({
      name: 'TEST E — External Impact & Controlled Stagger Recovery',
      passed,
      details: `peakDispX=${peakX.toFixed(3)}m, postPelvisY=${pos.y.toFixed(3)}m, postSpeed=${postSpeed.toFixed(4)}m/s, knockedDown=${fighter.isKnockedDown}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // TEST F — Standing Recovery from Knocked-Down / Tilted Posture (no teleportation)
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter } = createTestFighter(physics, scene, 0, false);

    fighter.applyDamage(20, 0.95, 'chest', new THREE.Vector3(24, 2, 0));
    const knocked = fighter.isKnockedDown;

    const idleIntent = makeIntent(0, 0, 0);
    let maxSingleStepJumpY = 0;
    let prevY = fighter.getPosition().y;
    for (let i = 0; i < 240; i++) {
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, idleIntent),
        () => {},
      );
      const currY = fighter.getPosition().y;
      maxSingleStepJumpY = Math.max(maxSingleStepJumpY, Math.abs(currY - prevY));
      prevY = currY;
    }

    const pos = fighter.getPosition();
    const passed =
      knocked &&
      !fighter.isKnockedDown &&
      pos.y > 0.78 &&
      maxSingleStepJumpY < 0.12 &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST F — Physical Knockdown Recovery (no teleporting)',
      passed,
      details: `knockedOnImpact=${knocked}, postPelvisY=${pos.y.toFixed(3)}m, isKnockedDown=${fighter.isKnockedDown}, maxStepDeltaY=${maxSingleStepJumpY.toFixed(4)}m`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    physics.dispose();
  }

  // TEST G — Joint Stability (all 16 joints anchor separation during idle + movement)
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);

    let maxIdleJointErr = 0;
    let maxWalkJointErr = 0;
    const idleIntent = makeIntent(0, 0, 0);
    const walkIntent = makeIntent(0, -1, 0);

    for (let i = 0; i < 120; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idleIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      maxIdleJointErr = Math.max(maxIdleJointErr, fighter.getMaxJointSeparation());
    }
    for (let i = 0; i < 120; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, walkIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      maxWalkJointErr = Math.max(maxWalkJointErr, fighter.getMaxJointSeparation());
    }

    const passed =
      fighter.joints.length === 16 &&
      Object.keys(fighter.bodies).length === 17 &&
      maxIdleJointErr < 0.03 &&
      maxWalkJointErr < 0.045;

    results.push({
      name: 'TEST G — Joint Anchor Stability (16 joints idle & walking)',
      passed,
      details: `segments=${Object.keys(fighter.bodies).length}, joints=${fighter.joints.length}, maxIdleSep=${(maxIdleJointErr * 100).toFixed(2)}cm, maxWalkSep=${(maxWalkJointErr * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // TEST H — Frame Rate & Substep Independence (30fps vs 60fps vs 120fps + 90Hz/2sub)
  {
    const t0 = performance.now();
    const configs: Array<{ label: string; frameDt: number; frames: number; hz: 60 | 90; sub: 1 | 2 }> = [
      { label: '30fps(60Hz/1s)', frameDt: 1 / 30, frames: 60, hz: 60, sub: 1 },
      { label: '60fps(60Hz/1s)', frameDt: 1 / 60, frames: 120, hz: 60, sub: 1 },
      { label: '120fps(60Hz/1s)', frameDt: 1 / 120, frames: 240, hz: 60, sub: 1 },
      { label: '60fps(90Hz/2s)', frameDt: 1 / 60, frames: 120, hz: 90, sub: 2 },
    ];

    const distances: number[] = [];
    const detailsArr: string[] = [];
    let allStanding = true;

    for (const cfg of configs) {
      const scene = new THREE.Scene();
      const physics = new PhysicsWorld(cfg.hz, cfg.sub);
      createTestArenaFloor(physics);
      const { fighter, weapons } = createTestFighter(physics, scene, 0, true);
      const walkIntent = makeIntent(0, -1, 0);

      for (let i = 0; i < cfg.frames; i++) {
        physics.step(
          cfg.frameDt,
          (dt) => fighter.updatePhysics(dt, walkIntent),
          (dt) => weapons.forEach((w) => w.updateKinematics(dt)),
        );
      }

      const pos = fighter.getPosition();
      const dist = -pos.z;
      distances.push(dist);
      detailsArr.push(`${cfg.label}:${dist.toFixed(2)}m`);
      if (fighter.isKnockedDown || pos.y < 0.78) allStanding = false;

      fighter.dispose();
      weapons.forEach((w) => w.dispose(physics, scene));
      physics.dispose();
    }

    const minD = Math.min(...distances);
    const maxD = Math.max(...distances);
    const spread = maxD - minD;
    const passed = allStanding && minD > 4.0 && spread < 0.45;

    results.push({
      name: 'TEST H — Frame Rate & Substep Independence (30/60/120fps + 90Hz/2sub)',
      passed,
      details: `${detailsArr.join(', ')} (spread=${spread.toFixed(3)}m)`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // TEST I — Mobile Virtual Joystick Normalization, Deadzone, & Release Zeroing
  {
    const t0 = performance.now();
    const input = new InputManager();
    input.setEnabled(true);

    input.setMobileJoystick(0.02, -0.01); // inside deadzone
    const deadSnap = input.consumeSnapshot(1 / 60);

    input.setMobileJoystick(1.4, 1.4); // clamped diagonal
    const diagSnap = input.consumeSnapshot(1 / 60);
    const diagMag = Math.hypot(diagSnap.moveX, diagSnap.moveY);

    input.setMobileJoystick(0, 1); // forward
    const fwdSnap = input.consumeSnapshot(1 / 60);

    input.setMobileJoystick(0, 0); // release
    const relSnap = input.consumeSnapshot(1 / 60);

    // Also drive fighter with mobile forward then release
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter } = createTestFighter(physics, scene, 0, false);

    input.setMobileJoystick(0, 1);
    for (let i = 0; i < 60; i++) {
      const s = input.consumeSnapshot(1 / 60);
      const w = cameraRelativeToWorld(s.moveX, s.moveY, 0);
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, makeIntent(w.x, w.z, 0)), () => {});
    }
    const afterWalkZ = fighter.getPosition().z;

    input.setMobileJoystick(0, 0);
    for (let i = 0; i < 90; i++) {
      const s = input.consumeSnapshot(1 / 60);
      const w = cameraRelativeToWorld(s.moveX, s.moveY, 0);
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, makeIntent(w.x, w.z, 0)), () => {});
    }
    const finalV = fighter.bodies.pelvis.linvel();
    const stopSpeed = Math.hypot(finalV.x, finalV.z);

    const passed =
      deadSnap.moveX === 0 &&
      deadSnap.moveY === 0 &&
      Math.abs(diagMag - 1) < 0.001 &&
      fwdSnap.moveX === 0 &&
      fwdSnap.moveY === 1 &&
      relSnap.moveX === 0 &&
      relSnap.moveY === 0 &&
      afterWalkZ < -1.5 &&
      stopSpeed < 0.04;

    results.push({
      name: 'TEST I — Mobile Virtual Joystick & Release Zeroing',
      passed,
      details: `dead=(${deadSnap.moveX},${deadSnap.moveY}), diagMag=${diagMag.toFixed(3)}, release=(${relSnap.moveX},${relSnap.moveY}), walkZ=${afterWalkZ.toFixed(2)}m, stopSpeed=${stopSpeed.toFixed(4)}m/s`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    physics.dispose();
    input.dispose();
  }

  // Regression Test: Weapon gripping, realistic arm swing kinematics, and disarming
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);

    const fighter = new ActiveRagdoll(physics, scene, {
      name: 'GripTest',
      isPlayer: true,
      slotIndex: 0,
      spawnPos: new THREE.Vector3(0, 0, 0),
      facingYaw: 0,
      appearance: { tunicColor: 0x7a1c1c, metalTint: 0xcccccc, armorTier: 'heavy' },
    });
    const sword = new WeaponInstance(physics, scene, 'longsword', new THREE.Vector3(0.3, 1.0, 0));
    const grabbed = fighter.armController.grabWeapon(physics, sword, 'right');

    const swingIntent = makeIntent(0, 0, 0);
    swingIntent.arm.attackHeld = true;

    let maxTipSpeed = 0;
    for (let i = 0; i < 60; i++) {
      swingIntent.arm.swingX = Math.sin((i / 30) * Math.PI) * 0.95;
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, swingIntent),
        (dt) => {
          sword.updateKinematics(dt);
          maxTipSpeed = Math.max(maxTipSpeed, sword.sweetSpotVelocity.length());
        },
      );
    }

    const disarmed = fighter.armController.applyGripImpact(physics, 'right', 95);
    const passed = grabbed && maxTipSpeed > 3.0 && maxTipSpeed < 24.0 && disarmed && sword.ownerId === null;

    results.push({
      name: 'Regression — Weapon Grip, Realistic Swing Velocity & Disarm',
      passed,
      details: `grabbed=${grabbed}, peakBladeSpeed=${maxTipSpeed.toFixed(2)}m/s, disarmed=${disarmed}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    sword.dispose(physics, scene);
    physics.dispose();
  }

  // Regression Test: Physics-based collision combat damage
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    const eventBus = new EventBus();
    const particles = new ParticlePool(scene);
    const audio = new AudioEngine();
    const combat = new CombatSystem(physics, eventBus, particles, audio);

    createTestArenaFloor(physics);

    const attacker = new ActiveRagdoll(physics, scene, {
      name: 'Attacker',
      isPlayer: true,
      slotIndex: 0,
      spawnPos: new THREE.Vector3(0, 0, 0.82),
      facingYaw: 0,
      appearance: { tunicColor: 0x7a1c1c, metalTint: 0xcccccc, armorTier: 'heavy' },
    });
    const defender = new ActiveRagdoll(physics, scene, {
      name: 'Defender',
      isPlayer: false,
      slotIndex: 1,
      spawnPos: new THREE.Vector3(0, 0, -0.18),
      facingYaw: Math.PI,
      appearance: { tunicColor: 0x243b5e, metalTint: 0xcccccc, armorTier: 'light' },
    });

    const axe = new WeaponInstance(physics, scene, 'battle_axe', new THREE.Vector3(0.25, 1.2, 0.7));
    attacker.armController.grabWeapon(physics, axe, 'right');

    const fighters = new Map([[attacker.id, attacker], [defender.id, defender]]);
    const weapons = new Map([[axe.id, axe]]);

    let hitCount = 0;
    eventBus.on('combatEvent', (ev) => {
      if (ev.type === 'hit') hitCount++;
    });

    const swingIntent = makeIntent(0, 0, 0);
    swingIntent.arm.attackHeld = true;
    const idleOpp = makeIntent(0, 0, Math.PI);

    for (let i = 0; i < 60; i++) {
      swingIntent.arm.swingX = -Math.cos((i / 35) * Math.PI) * 0.95;
      physics.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, swingIntent);
          defender.updatePhysics(dt, idleOpp);
        },
        (dt) => {
          axe.updateKinematics(dt);
          combat.step(dt, fighters, weapons, []);
        },
      );
    }

    const damageDealt = defender.maxHealth - defender.health;
    const passed = hitCount > 0 && damageDealt > 0;
    results.push({
      name: 'Regression — Weapon-vs-Body Collision Damage Pipeline',
      passed,
      details: `hitsDetected=${hitCount}, defenderDamage=${damageDealt}, defenderHealth=${defender.health}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    attacker.dispose();
    defender.dispose();
    axe.dispose(physics, scene);
    particles.dispose();
    eventBus.clear();
    physics.dispose();
  }

  // TEST J — Smooth Acceleration, Strafe/Backward & 90°/180° Body Rotation
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);

    // 1. Gradual start (check first 3 steps don't instantaneously jump to full run speed)
    const walkFwd = makeIntent(0, -1, 0);
    for (let i = 0; i < 4; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, walkFwd), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }
    const earlySpeed = Math.hypot(fighter.bodies.pelvis.linvel().x, fighter.bodies.pelvis.linvel().z);

    // 2. Smooth 90° and 180° rotation while walking + strafing/backward
    let maxStepYawDelta = 0;
    let prevYaw = fighter.getFacingYaw();
    const turn90 = makeIntent(0.6, -0.8, Math.PI * 0.5);
    for (let i = 0; i < 60; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, turn90), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      const y = fighter.getFacingYaw();
      let dy = y - prevYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      maxStepYawDelta = Math.max(maxStepYawDelta, Math.abs(dy));
      prevYaw = y;
    }
    const yawAfter90 = fighter.getFacingYaw();

    const turn180 = makeIntent(0, 1, -Math.PI * 0.5); // 180 deg turn + backward move
    for (let i = 0; i < 90; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, turn180), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      const y = fighter.getFacingYaw();
      let dy = y - prevYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      maxStepYawDelta = Math.max(maxStepYawDelta, Math.abs(dy));
      prevYaw = y;
    }
    const yawAfter180 = fighter.getFacingYaw();
    const maxJointErr = fighter.getMaxJointSeparation();

    const yaw90Err = Math.abs(Math.atan2(Math.sin(yawAfter90 - Math.PI * 0.5), Math.cos(yawAfter90 - Math.PI * 0.5)));
    const yaw180Err = Math.abs(Math.atan2(Math.sin(yawAfter180 - (-Math.PI * 0.5)), Math.cos(yawAfter180 - (-Math.PI * 0.5))));

    const passed =
      !fighter.isKnockedDown &&
      earlySpeed > 0.15 &&
      earlySpeed < 1.9 &&
      maxStepYawDelta < 0.28 &&
      yaw90Err < 0.25 &&
      yaw180Err < 0.25 &&
      maxJointErr < 0.035;

    results.push({
      name: 'TEST J — Smooth Acceleration, Strafe & 90°/180° Turning',
      passed,
      details: `earlySpeed=${earlySpeed.toFixed(2)}m/s, maxStepYaw=${maxStepYawDelta.toFixed(3)}rad, yaw90Err=${yaw90Err.toFixed(3)}rad, yaw180Err=${yaw180Err.toFixed(3)}rad, jointErr=${(maxJointErr * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // TEST K — Direct Weapon Direction, Wrist Roll Rotation & 2-Bone Arm IK
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);
    const sword = weapons[0];

    const manipIntent = makeIntent(0, 0, 0);
    manipIntent.arm.weaponManipActive = true;

    // Sweep left -> right and low -> high while rotating wrist blade roll
    manipIntent.arm.swingX = -0.85;
    manipIntent.arm.swingY = -0.55;
    manipIntent.arm.weaponRoll = -1.0;
    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, manipIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }
    const leftLowTip = sword.tipWorld.clone();
    const leftEdge = sword.edgeWorldDir.clone();

    manipIntent.arm.swingX = 0.85;
    manipIntent.arm.swingY = 0.75;
    manipIntent.arm.weaponRoll = 1.1;
    manipIntent.arm.weaponPitchOffset = 0.35;
    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, manipIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }
    const rightHighTip = sword.tipWorld.clone();
    const rightEdge = sword.edgeWorldDir.clone();

    const horizSpan = rightHighTip.x - leftLowTip.x;
    const vertSpan = rightHighTip.y - leftLowTip.y;
    const edgeAngleChanged = leftEdge.angleTo(rightEdge);
    const jointErr = fighter.getMaxJointSeparation();

    const passed =
      !fighter.isKnockedDown &&
      horizSpan > 0.65 &&
      vertSpan > 0.55 &&
      edgeAngleChanged > 0.85 &&
      jointErr < 0.035 &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST K — Direct Weapon Direction, Wrist Roll & 2-Bone Arm IK',
      passed,
      details: `horizSpan=${horizSpan.toFixed(2)}m, vertSpan=${vertSpan.toFixed(2)}m, edgeRot=${edgeAngleChanged.toFixed(2)}rad, jointErr=${(jointErr * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // TEST L — Gait Transitions, Chest-Local No-Lag Arm Tracking & Visual Variants
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);

    const idleIntent = makeIntent(0, 0, 0);
    for (let i = 0; i < 30; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idleIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }
    const idleState = fighter.gaitState;

    // 1. Full-speed run forward -> verify idle -> starting -> running
    const runIntent = makeIntent(0, -1, 0);
    let sawStarting = false;
    let sawRunning = false;
    for (let i = 0; i < 60; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, runIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      if (fighter.gaitState === 'starting') sawStarting = true;
      if (fighter.gaitState === 'running') sawRunning = true;
    }

    // 2. Precision walk with active weapon manipulation -> verify walking + zero chest-local hand lag
    const runArmIntent = makeIntent(0, -1, 0);
    runArmIntent.arm.weaponManipActive = true;
    runArmIntent.arm.swingX = 0.25;
    runArmIntent.arm.swingY = 0.15;

    let sawWalking = false;
    let minHandAheadChest = Infinity;
    for (let i = 0; i < 60; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, runArmIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      if (fighter.gaitState === 'walking') sawWalking = true;
      if (i > 15) {
        const chestP = fighter.bodies.chest.translation();
        const handP = fighter.bodies.handR.translation();
        const fwd = fighter.getForwardDir();
        const ahead = (handP.x - chestP.x) * fwd.x + (handP.z - chestP.z) * fwd.z;
        minHandAheadChest = Math.min(minHandAheadChest, ahead);
      }
    }

    let sawStopping = false;
    for (let i = 0; i < 90; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idleIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      if (fighter.gaitState === 'stopping') sawStopping = true;
    }
    const settledState = fighter.gaitState;

    // Verify all 5 helm/face/armor variants instantiate cleanly in Node & browser paths
    const styles: Array<{
      helmStyle: 'barbute' | 'spangenhelm' | 'kettle' | 'sallet' | 'open';
      beardStyle: 'none' | 'stubble' | 'goatee' | 'full';
      armorTier: 'light' | 'medium' | 'heavy';
    }> = [
      { helmStyle: 'barbute', beardStyle: 'goatee', armorTier: 'heavy' },
      { helmStyle: 'spangenhelm', beardStyle: 'full', armorTier: 'medium' },
      { helmStyle: 'kettle', beardStyle: 'stubble', armorTier: 'light' },
      { helmStyle: 'sallet', beardStyle: 'none', armorTier: 'heavy' },
      { helmStyle: 'open', beardStyle: 'full', armorTier: 'medium' },
    ];
    let minHeadMeshes = Infinity;
    for (let idx = 0; idx < styles.length; idx++) {
      const f = new ActiveRagdoll(physics, scene, {
        name: `Variant_${idx}`,
        isPlayer: false,
        slotIndex: 1,
        spawnPos: new THREE.Vector3(3 + idx * 1.5, 0, 0),
        facingYaw: 0,
        appearance: {
          tunicColor: 0x5c1928,
          metalTint: 0xd0d6de,
          ...styles[idx],
        },
      });
      minHeadMeshes = Math.min(minHeadMeshes, f.meshes.head.children.length);
      f.dispose();
    }

    const passed =
      idleState === 'idle' &&
      sawStarting &&
      sawRunning &&
      sawWalking &&
      sawStopping &&
      settledState === 'idle' &&
      minHandAheadChest > 0.25 &&
      minHeadMeshes >= 15 &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST L — Gait State Transitions, No-Lag Chest-Local Arm & Visual Variants',
      passed,
      details: `states=(${idleState}->starting:${sawStarting}->running:${sawRunning}->walking:${sawWalking}->stopping:${sawStopping}->${settledState}), minHandAhead=${minHandAheadChest.toFixed(2)}m, minHeadParts=${minHeadMeshes}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // TEST M — Aggressive Combat-Ready Stance, Weapon-Specific Guards & Upright Shield Orientation
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);

    const idleIntent = makeIntent(0, 0, 0);

    // 1. Arming sword + shield default ready stance
    const { fighter: knight } = createTestFighter(physics, scene, 0, false);
    const armingSword = new WeaponInstance(physics, scene, 'arming_sword', new THREE.Vector3(0.3, 1.0, 0));
    const shield = new WeaponInstance(physics, scene, 'shield', new THREE.Vector3(-0.3, 1.0, 0));
    knight.armController.grabWeapon(physics, armingSword, 'right');
    knight.armController.grabWeapon(physics, shield, 'left');

    for (let i = 0; i < 90; i++) {
      physics.step(
        1 / 60,
        (dt) => knight.updatePhysics(dt, idleIntent),
        (dt) => {
          armingSword.updateKinematics(dt);
          shield.updateKinematics(dt);
        },
      );
    }

    const pelvisP = knight.bodies.pelvis.translation();
    const footLP = knight.bodies.footL.translation();
    const footRP = knight.bodies.footR.translation();
    const handRP = knight.bodies.handR.translation();
    const shieldP = shield.body.translation();
    const shieldR = shield.body.rotation();
    const shieldNormalWorld = new THREE.Vector3(0, 0, 1).applyQuaternion(
      new THREE.Quaternion(shieldR.x, shieldR.y, shieldR.z, shieldR.w),
    );
    const swordRaisedDeltaY = armingSword.tipWorld.y - handRP.y;
    const swordUpDot = armingSword.thrustAxisWorld.y;
    const swordFwdDot = -armingSword.thrustAxisWorld.z;
    const shieldAbovePelvis = shieldP.y - pelvisP.y;
    const shieldUpDot = shield.thrustAxisWorld.y;
    const shieldFwdFaceDot = -shieldNormalWorld.z;
    const kneeStaggerZ = footRP.z - footLP.z; // + when lead left foot is ahead (-Z) of rear right foot (+Z)
    const knightChestLocalHandR = new THREE.Vector3(handRP.x, handRP.y, handRP.z)
      .sub(new THREE.Vector3(knight.bodies.chest.translation().x, knight.bodies.chest.translation().y, knight.bodies.chest.translation().z));

    // 2. Smooth transitions: combat stance -> walk -> attack -> defend -> release back to combat stance
    const walkIntent = makeIntent(0, -1, 0);
    for (let i = 0; i < 36; i++) {
      physics.step(1 / 60, (dt) => knight.updatePhysics(dt, walkIntent), (dt) => {
        armingSword.updateKinematics(dt);
        shield.updateKinematics(dt);
      });
    }
    const atkIntent = makeIntent(0, 0, 0);
    atkIntent.arm.attackHeld = true;
    atkIntent.arm.swingX = -0.5;
    atkIntent.arm.swingY = 0.2;
    for (let i = 0; i < 24; i++) {
      physics.step(1 / 60, (dt) => knight.updatePhysics(dt, atkIntent), (dt) => {
        armingSword.updateKinematics(dt);
        shield.updateKinematics(dt);
      });
    }
    const defIntent = makeIntent(0, 0, 0);
    defIntent.arm.defendHeld = true;
    for (let i = 0; i < 24; i++) {
      physics.step(1 / 60, (dt) => knight.updatePhysics(dt, defIntent), (dt) => {
        armingSword.updateKinematics(dt);
        shield.updateKinematics(dt);
      });
    }
    const defShieldFwd = -new THREE.Vector3(0, 0, 1)
      .applyQuaternion(new THREE.Quaternion(shield.body.rotation().x, shield.body.rotation().y, shield.body.rotation().z, shield.body.rotation().w))
      .z;
    for (let i = 0; i < 75; i++) {
      physics.step(1 / 60, (dt) => knight.updatePhysics(dt, idleIntent), (dt) => {
        armingSword.updateKinematics(dt);
        shield.updateKinematics(dt);
      });
    }
    const recoveredTipDeltaY = armingSword.tipWorld.y - knight.bodies.handR.translation().y;
    const knightJointErr = knight.getMaxJointSeparation();

    // 3. Weapon-specific guard differences across longsword, battle_axe, and mace
    const measureWeaponGuard = (wType: 'longsword' | 'battle_axe' | 'mace', spawnX: number) => {
      const f = new ActiveRagdoll(physics, scene, {
        name: `Guard_${wType}`,
        isPlayer: false,
        slotIndex: 1,
        spawnPos: new THREE.Vector3(spawnX, 0, 0),
        facingYaw: 0,
        appearance: { tunicColor: 0x5c1928, metalTint: 0xd0d6de, armorTier: 'medium' },
      });
      const w = new WeaponInstance(physics, scene, wType, new THREE.Vector3(spawnX + 0.3, 1.0, 0));
      f.armController.grabWeapon(physics, w, 'right');
      for (let i = 0; i < 90; i++) {
        physics.step(1 / 60, (dt) => f.updatePhysics(dt, idleIntent), (dt) => w.updateKinematics(dt));
      }
      const h = f.bodies.handR.translation();
      const c = f.bodies.chest.translation();
      const res = {
        tipDeltaY: w.tipWorld.y - h.y,
        upDot: w.thrustAxisWorld.y,
        fwdDot: -w.thrustAxisWorld.z,
        handLocal: new THREE.Vector3(h.x - c.x, h.y - c.y, h.z - c.z),
        jointErr: f.getMaxJointSeparation(),
        fallen: f.isKnockedDown,
      };
      f.dispose();
      w.dispose(physics, scene);
      return res;
    };

    const longswordGuard = measureWeaponGuard('longsword', 3.0);
    const axeGuard = measureWeaponGuard('battle_axe', 6.0);
    const maceGuard = measureWeaponGuard('mace', 9.0);

    const longswordVsSwordDiff = longswordGuard.handLocal.distanceTo(knightChestLocalHandR);
    const axeVsLongswordDiff = Math.abs(axeGuard.upDot - longswordGuard.upDot) + axeGuard.handLocal.distanceTo(longswordGuard.handLocal);

    const passed =
      !knight.isKnockedDown &&
      !longswordGuard.fallen &&
      !axeGuard.fallen &&
      !maceGuard.fallen &&
      pelvisP.y > 0.84 &&
      pelvisP.y < 0.905 &&
      kneeStaggerZ > 0.04 &&
      swordRaisedDeltaY > 0.14 &&
      swordUpDot > 0.35 &&
      swordFwdDot > 0.25 &&
      shieldAbovePelvis > 0.34 &&
      shieldUpDot > 0.72 &&
      shieldFwdFaceDot > 0.55 &&
      defShieldFwd > 0.65 &&
      recoveredTipDeltaY > 0.14 &&
      longswordGuard.tipDeltaY > 0.18 &&
      longswordGuard.upDot > 0.35 &&
      axeGuard.tipDeltaY > 0.18 &&
      axeGuard.upDot > 0.35 &&
      maceGuard.tipDeltaY > 0.14 &&
      maceGuard.upDot > 0.35 &&
      longswordVsSwordDiff > 0.04 &&
      axeVsLongswordDiff > 0.04 &&
      knightJointErr < 0.035 &&
      longswordGuard.jointErr < 0.035 &&
      axeGuard.jointErr < 0.035 &&
      maceGuard.jointErr < 0.035 &&
      !hasAnyNonFinite(knight);

    results.push({
      name: 'TEST M — Aggressive Combat-Ready Stance, Weapon Guards & Upright Shield',
      passed,
      details: `pelvisY=${pelvisP.y.toFixed(3)}m, footStagger=${kneeStaggerZ.toFixed(3)}m, sword(dY=${swordRaisedDeltaY.toFixed(2)}, up=${swordUpDot.toFixed(2)}, fwd=${swordFwdDot.toFixed(2)}), shield(abovePelvis=${shieldAbovePelvis.toFixed(2)}, up=${shieldUpDot.toFixed(2)}, faceFwd=${shieldFwdFaceDot.toFixed(2)}), longUp=${longswordGuard.upDot.toFixed(2)}, axeUp=${axeGuard.upDot.toFixed(2)}, maceUp=${maceGuard.upDot.toFixed(2)}, poseDiff=${longswordVsSwordDiff.toFixed(2)}m`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    knight.dispose();
    armingSword.dispose(physics, scene);
    shield.dispose(physics, scene);
    physics.dispose();
  }

  // TEST N — Direct Mouse Weapon Manipulation, Continuous Blending & No Auto-Swing
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);

    const input = new InputManager();
    input.setEnabled(true);
    input.updateSettings({ ...DEFAULT_SETTINGS, weaponSmoothing: 0.25 });

    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);
    const sword = weapons[0];

    // Settle into default combat stance first
    const idleIntent = makeIntent(0, 0, 0);
    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idleIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }

    // Slow progressive cursor movement: must blend continuously with zero sudden vertical snap
    let maxSingleStepTipJump = 0;
    let prevTipY = sword.tipWorld.y;
    const rampValues = [0.02, 0.05, 0.1, 0.2, 0.35, 0.55, 0.75];
    for (const sx of rampValues) {
      const slowIntent = makeIntent(0, 0, 0);
      slowIntent.arm.weaponManipActive = true;
      slowIntent.arm.attackHeld = false;
      slowIntent.arm.swingX = sx;
      slowIntent.arm.swingY = 0.12;
      for (let i = 0; i < 6; i++) {
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, slowIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
        const dy = Math.abs(sword.tipWorld.y - prevTipY);
        maxSingleStepTipJump = Math.max(maxSingleStepTipJump, dy);
        prevTipY = sword.tipWorld.y;
      }
    }

    // Fast cursor slash WITHOUT attackHeld: peak physical blade speed must emerge directly from sweep
    let peakDirectSweepSpeed = 0;
    for (let i = 0; i < 28; i++) {
      const fastIntent = makeIntent(0, 0, 0);
      fastIntent.arm.weaponManipActive = true;
      fastIntent.arm.attackHeld = false;
      fastIntent.arm.swingX = Math.cos((i / 27) * Math.PI) * 0.9;
      fastIntent.arm.swingY = 0.15 - Math.sin((i / 27) * Math.PI) * 0.25;
      fastIntent.arm.swingSpeed = 1.6;
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, fastIntent),
        (dt) => {
          weapons.forEach((w) => w.updateKinematics(dt));
          peakDirectSweepSpeed = Math.max(peakDirectSweepSpeed, sword.sweetSpotVelocity.length());
        },
      );
    }

    const jointErr = fighter.getMaxJointSeparation();
    const passed =
      !fighter.isKnockedDown &&
      maxSingleStepTipJump < 0.14 &&
      peakDirectSweepSpeed > 3.6 &&
      jointErr < 0.035 &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST N — Direct Mouse Weapon Manipulation, Continuous Blending & No Auto-Swing',
      passed,
      details: `maxStepTipJump=${maxSingleStepTipJump.toFixed(3)}m, peakDirectSweepSpeed=${peakDirectSweepSpeed.toFixed(2)}m/s, jointErr=${(jointErr * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    input.dispose();
    physics.dispose();
  }

  // TEST O — Camera/Weapon Separation, Q Shield Guard & Physical Shift Dodge
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);

    const input = new InputManager();
    input.setEnabled(true);
    input.updateSettings({ ...DEFAULT_SETTINGS, cameraMode: 'hold_rmb' });

    // 1. Verify InputManager separates free-look camera orbit from weapon pose
    input.addTouchWeaponDelta(95, -30);
    // Let weapon smoothing filter settle at target pose before testing pure camera delta
    let preLookSnap = input.consumeSnapshot(1 / 60);
    for (let i = 0; i < 15; i++) {
      preLookSnap = input.consumeSnapshot(1 / 60);
    }
    input.addTouchCameraDelta(120, 45);
    const postCamSnap = input.consumeSnapshot(1 / 60);
    const camMoved = Math.abs(postCamSnap.yawDelta) > 0.05 && Math.abs(postCamSnap.pitchDelta) > 0.02;
    const weaponUnchangedDuringCam =
      Math.abs(postCamSnap.swingX - preLookSnap.swingX) < 0.015 &&
      Math.abs(postCamSnap.swingY - preLookSnap.swingY) < 0.015;

    // 2. Verify Q Shield Guard raises upright shield and releases smoothly without dropping
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);
    const shield = weapons[1];
    const idleIntent = makeIntent(0, 0, 0);
    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idleIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }

    const guardIntent = makeIntent(0, 0, 0);
    guardIntent.arm.defendHeld = true;
    for (let i = 0; i < 35; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, guardIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }
    const guardShieldP = shield.body.translation();
    const guardPelvisP = fighter.bodies.pelvis.translation();
    const guardShieldR = shield.body.rotation();
    const guardShieldFwd = -new THREE.Vector3(0, 0, 1)
      .applyQuaternion(new THREE.Quaternion(guardShieldR.x, guardShieldR.y, guardShieldR.z, guardShieldR.w))
      .z;

    for (let i = 0; i < 50; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idleIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }
    const releasedShieldHeld = fighter.armController.leftWeapon !== null;

    // 3. Verify Physical Shift Dodge impulse moves fighter sideways cleanly without teleporting
    const startX = fighter.getPosition().x;
    let maxStepDispX = 0;
    let prevX = startX;
    for (let i = 0; i < 28; i++) {
      const dodgeIntent = makeIntent(1, 0, 0);
      dodgeIntent.dodgePressed = i === 0;
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, dodgeIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      const cx = fighter.getPosition().x;
      maxStepDispX = Math.max(maxStepDispX, Math.abs(cx - prevX));
      prevX = cx;
    }
    const dodgeDist = fighter.getPosition().x - startX;

    const passed =
      camMoved &&
      weaponUnchangedDuringCam &&
      guardShieldP.y - guardPelvisP.y > 0.36 &&
      Math.abs(guardShieldP.x - guardPelvisP.x) < 0.18 &&
      guardShieldFwd > 0.7 &&
      releasedShieldHeld &&
      dodgeDist > 0.45 &&
      maxStepDispX < 0.14 &&
      fighter.stamina < 95 &&
      !fighter.isKnockedDown &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST O — Camera/Weapon Separation, Q Shield Guard & Physical Shift Dodge',
      passed,
      details: `camMoved=${camMoved}, weaponKept=${weaponUnchangedDuringCam}, guardFaceFwd=${guardShieldFwd.toFixed(2)}, shieldHeld=${releasedShieldHeld}, dodgeDist=${dodgeDist.toFixed(2)}m, maxStepX=${maxStepDispX.toFixed(3)}m`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    input.dispose();
    physics.dispose();
  }

  // TEST P — Mobile Multitouch Controls Integration (Simultaneous Joystick, Weapon Zone, Cam & Guard/Dodge)
  {
    const t0 = performance.now();
    const input = new InputManager();
    input.setEnabled(true);
    input.updateSettings({
      ...DEFAULT_SETTINGS,
      mobileWeaponSensitivity: 1.35,
      mobileJoystickSensitivity: 1.0,
    });

    // Simultaneous left thumb stick + right weapon touch drag + guard hold + one-shot dodge/equip/reset
    input.setMobileJoystick(0.75, 0.75);
    input.setMobileWeaponActive(true);
    input.addTouchWeaponDelta(110, -55);
    input.setMobileDefend(true);
    input.triggerMobileDodge();
    input.triggerMobileInteract();
    input.triggerMobileRecover();
    const snap1 = input.consumeSnapshot(1 / 60);

    // Camera strip drag must orbit camera without altering swingX/Y
    input.addTouchCameraDelta(95, -30);
    const snap2 = input.consumeSnapshot(1 / 60);

    // Release joystick, weapon touch, and guard
    input.setMobileJoystick(0, 0);
    input.setMobileWeaponActive(false);
    input.setMobileDefend(false);
    const snap3 = input.consumeSnapshot(1 / 60);

    const passed =
      Math.hypot(snap1.moveX, snap1.moveY) > 0.9 &&
      snap1.weaponManipActive &&
      snap1.swingX > 0.3 &&
      snap1.swingY > 0.15 &&
      snap1.swingSpeed > 0.2 &&
      snap1.defendHeld &&
      snap1.dodgeJustPressed &&
      snap1.rightHandJustPressed &&
      snap1.recoverJustPressed &&
      Math.abs(snap2.yawDelta) > 0.05 &&
      Math.abs(snap2.pitchDelta) > 0.01 &&
      !snap2.dodgeJustPressed &&
      snap3.moveX === 0 &&
      snap3.moveY === 0 &&
      !snap3.defendHeld;

    results.push({
      name: 'TEST P — Mobile Multitouch Controls API (Joystick + Weapon Drag + Cam Strip + Actions)',
      passed,
      details: `moveMag=${Math.hypot(snap1.moveX, snap1.moveY).toFixed(2)}, swing=(${snap1.swingX.toFixed(2)},${snap1.swingY.toFixed(2)}), spd=${snap1.swingSpeed.toFixed(2)}, camYaw=${snap2.yawDelta.toFixed(3)}, relMove=(${snap3.moveX},${snap3.moveY})`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    input.dispose();
  }

  // TEST Q — Free Training Mode, Multi-Zone Articulated Dummy & Leak-Free Cleanup
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    const eventBus = new EventBus();
    const particles = new ParticlePool(scene);
    const audio = new AudioEngine();
    const combat = new CombatSystem(physics, eventBus, particles, audio);

    const rules = createModeRules('free_training');
    const zeroEnemies = rules.getInitialOpponents('high').length === 0;

    const hitZones = new Set<DummyHitZone>();
    let totalDummyHits = 0;
    let peakDummyImpactSpeed = 0;
    let totalDummyDamage = 0;

    const stubTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    const stubTextures = {
      stoneColor: stubTex,
      sandColor: stubTex,
      woodColor: stubTex,
      grassColor: stubTex,
    } as unknown as ArenaTextureSet;

    const arena = buildArena(
      'free_training',
      physics,
      scene,
      stubTextures,
      undefined,
      (ev) => {
        totalDummyHits++;
        hitZones.add(ev.zone);
        peakDummyImpactSpeed = Math.max(peakDummyImpactSpeed, ev.impactSpeed);
        totalDummyDamage += ev.damage;
      },
    );

    const fighter = new ActiveRagdoll(physics, scene, {
      name: 'FreeTrainKnight',
      isPlayer: true,
      slotIndex: 0,
      spawnPos: new THREE.Vector3(0, 0, -0.78),
      facingYaw: 0,
      appearance: { tunicColor: 0x7a1c1c, metalTint: 0xcccccc, armorTier: 'heavy' },
    });
    const sword = new WeaponInstance(physics, scene, 'longsword', new THREE.Vector3(0.3, 1.0, -0.78));
    fighter.armController.grabWeapon(physics, sword, 'right');

    const fighters = new Map([[fighter.id, fighter]]);
    const weapons = new Map([[sword.id, sword]]);
    const headTarget = arena.dummies.find((d) => d.zone === 'head')!;
    const headBody = headTarget.body as RAPIER.RigidBody;
    const startHeadY = headBody.translation().y;

    // Sweep across torso & head directly with sword (no AI, no attack button)
    for (let i = 0; i < 80; i++) {
      const intent = makeIntent(0, 0, 0);
      intent.arm.weaponManipActive = true;
      intent.arm.swingX = Math.cos((i / 22) * Math.PI) * 0.92;
      intent.arm.swingY = i < 40 ? 0.05 : 0.78;
      intent.arm.swingSpeed = 1.6;
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, intent);
          arena.updatePhysics?.(dt);
        },
        (dt) => {
          sword.updateKinematics(dt);
          arena.update?.(dt);
          combat.step(dt, fighters, weapons, arena.dummies);
        },
      );
    }

    const postHeadY = headBody.translation().y;
    const fighterFiniteOk = !hasAnyNonFinite(fighter);

    // Cleanup Cycle 1 -> record baseline -> Create & Cleanup Cycle 2 to verify zero leaks
    fighter.dispose();
    sword.dispose(physics, scene);
    arena.dispose();

    const baselineBodies = physics.world.bodies.len();
    const baselineColliders = physics.world.colliders.len();

    const arena2 = buildArena('free_training', physics, scene, stubTextures);
    const fighter2 = new ActiveRagdoll(physics, scene, {
      name: 'FreeTrainKnight2',
      isPlayer: true,
      slotIndex: 0,
      spawnPos: new THREE.Vector3(0, 0, 0.75),
      facingYaw: 0,
      appearance: { tunicColor: 0x7a1c1c, metalTint: 0xcccccc, armorTier: 'heavy' },
    });
    fighter2.dispose();
    arena2.dispose();

    const afterResetBodies = physics.world.bodies.len();
    const afterResetColliders = physics.world.colliders.len();
    const zeroLeaks =
      afterResetBodies === baselineBodies && afterResetColliders === baselineColliders;

    const passed =
      rules.arenaKind === 'free_training' &&
      zeroEnemies &&
      arena.dummies.length === 4 &&
      totalDummyHits > 0 &&
      hitZones.size >= 1 &&
      peakDummyImpactSpeed > 1.8 &&
      totalDummyDamage > 0 &&
      Math.abs(postHeadY - startHeadY) < 0.35 &&
      postHeadY > 1.35 &&
      zeroLeaks &&
      fighterFiniteOk;

    results.push({
      name: 'TEST Q — Free Training Mode, Multi-Zone Articulated Dummy & Leak-Free Cleanup',
      passed,
      details: `zeroAI=${zeroEnemies}, hits=${totalDummyHits}, zones=[${Array.from(hitZones).join(',')}], peakSpd=${peakDummyImpactSpeed.toFixed(2)}m/s, dmg=${totalDummyDamage}, headY=${postHeadY.toFixed(2)}m, zeroLeaks=${zeroLeaks}(${afterResetBodies}/${afterResetColliders})`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    stubTex.dispose();
    particles.dispose();
    eventBus.clear();
    physics.dispose();
  }

  // TEST R — Expanded 3D Weapon Workspace (Behind Back, Lateral, Overhead, Low) & Multi-Weapon Transitions
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);

    const weaponTypes: Array<'longsword' | 'arming_sword' | 'battle_axe' | 'mace'> = [
      'longsword',
      'arming_sword',
      'battle_axe',
      'mace',
    ];

    let allWeaponsOk = true;
    let maxJointErrAll = 0;
    let minTorsoClearance = Infinity;
    let longswordReport = '';

    for (let wIdx = 0; wIdx < weaponTypes.length; wIdx++) {
      const wType = weaponTypes[wIdx];
      const { fighter } = createTestFighter(physics, scene, 0, false);
      const weapon = new WeaponInstance(physics, scene, wType, new THREE.Vector3(0.3, 1.0, 0));
      fighter.armController.grabWeapon(physics, weapon, 'right');

      const settle = makeIntent(0, 0, 0);
      for (let i = 0; i < 30; i++) {
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, settle), (dt) => weapon.updateKinematics(dt));
      }

      const measureTargetPose = (sx: number, sy: number, steps = 42) => {
        const intent = makeIntent(0, 0, 0);
        intent.arm.weaponManipActive = true;
        intent.arm.swingX = sx;
        intent.arm.swingY = sy;
        for (let i = 0; i < steps; i++) {
          physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), (dt) => weapon.updateKinematics(dt));
          maxJointErrAll = Math.max(maxJointErrAll, fighter.getMaxJointSeparation());
          const cp = fighter.bodies.chest.translation();
          const hp = fighter.bodies.handR.translation();
          const dy = hp.y - cp.y;
          if (dy > -0.35 && dy < 0.22) {
            minTorsoClearance = Math.min(minTorsoClearance, Math.hypot(hp.x - cp.x, hp.z - cp.z));
          }
        }
        const cp = fighter.bodies.chest.translation();
        const hp = fighter.bodies.handR.translation();
        const headP = fighter.bodies.head.translation();
        return {
          handLocalX: hp.x - cp.x,
          handLocalY: hp.y - cp.y,
          handLocalZ: hp.z - cp.z,
          tipLocalX: weapon.tipWorld.x - cp.x,
          tipLocalY: weapon.tipWorld.y - cp.y,
          tipLocalZ: weapon.tipWorld.z - cp.z,
          tipAboveHead: weapon.tipWorld.y - headP.y,
        };
      };

      // Key poses: behind shoulder, behind lower back, beside hip, overhead, low hip, forward chest
      const behindShoulder = measureTargetPose(0.95, 0.45);
      const behindLowBack = measureTargetPose(0.98, -0.35);
      const besideHip = measureTargetPose(0.72, -0.58);
      const overhead = measureTargetPose(0.15, 0.95);
      const lowHip = measureTargetPose(-0.12, -0.85);
      const forwardChest = measureTargetPose(0.0, 0.1);

      // Continuous multi-region sweep: behind shoulder -> overhead -> cross-left -> beside hip -> forward
      const waypoints: Array<[number, number]> = [
        [0.95, 0.45],
        [0.45, 0.92],
        [0.05, 0.95],
        [-0.78, 0.25],
        [-0.55, -0.65],
        [0.72, -0.58],
        [0.0, 0.1],
      ];
      for (let w = 0; w < waypoints.length - 1; w++) {
        const [x0, y0] = waypoints[w];
        const [x1, y1] = waypoints[w + 1];
        for (let s = 0; s < 14; s++) {
          const u = s / 13;
          const sw = makeIntent(0, 0, 0);
          sw.arm.weaponManipActive = true;
          sw.arm.swingX = THREE.MathUtils.lerp(x0, x1, u);
          sw.arm.swingY = THREE.MathUtils.lerp(y0, y1, u);
          sw.arm.swingSpeed = 0.9;
          physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, sw), (dt) => weapon.updateKinematics(dt));
          maxJointErrAll = Math.max(maxJointErrAll, fighter.getMaxJointSeparation());
          const cp = fighter.bodies.chest.translation();
          const hp = fighter.bodies.handR.translation();
          const dy = hp.y - cp.y;
          if (dy > -0.35 && dy < 0.22) {
            minTorsoClearance = Math.min(minTorsoClearance, Math.hypot(hp.x - cp.x, hp.z - cp.z));
          }
        }
      }

      const gripKept = fighter.armController.rightWeapon === weapon;
      const posesOk =
        behindShoulder.tipLocalZ > 0.05 &&
        behindLowBack.handLocalZ > 0.0 &&
        behindLowBack.handLocalX > 0.14 &&
        besideHip.handLocalX > 0.24 &&
        besideHip.handLocalY < -0.08 &&
        overhead.tipAboveHead > 0.15 &&
        overhead.handLocalY > 0.22 &&
        lowHip.handLocalY < -0.1 &&
        lowHip.handLocalZ < -0.15 &&
        forwardChest.tipLocalZ < -0.3 &&
        gripKept &&
        !fighter.isKnockedDown &&
        !hasAnyNonFinite(fighter);

      if (!posesOk) allWeaponsOk = false;
      if (wType === 'longsword') {
        longswordReport = `behindZ=+${behindShoulder.tipLocalZ.toFixed(2)}m, lowBack=(${behindLowBack.handLocalX.toFixed(2)},${behindLowBack.handLocalZ.toFixed(2)}), sideHipX=${besideHip.handLocalX.toFixed(2)}m, overHead=+${overhead.tipAboveHead.toFixed(2)}m, fwdZ=${forwardChest.tipLocalZ.toFixed(2)}m`;
      }

      fighter.dispose();
      weapon.dispose(physics, scene);
    }

    const passed = allWeaponsOk && maxJointErrAll < 0.038 && minTorsoClearance > 0.16;

    results.push({
      name: 'TEST R — Expanded 3D Weapon Workspace (Behind Back, Lateral, Overhead, Low) & Multi-Weapon',
      passed,
      details: `4weapons=${allWeaponsOk}, ${longswordReport}, minTorsoClear=${minTorsoClearance.toFixed(2)}m, maxJointErr=${(maxJointErrAll * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    physics.dispose();
  }

  // TEST S — Whole-Arm Kinematic Coordination (Shoulder/Elbow/Wrist), Torso Coil & Recovery
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);
    const sword = weapons[0];

    const getBodyFwd = (b: RAPIER.RigidBody) => {
      const r = b.rotation();
      return new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
    };
    const getBodyAxisY = (b: RAPIER.RigidBody) => {
      const r = b.rotation();
      return new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
    };

    // 1. Coiled behind-shoulder windup
    const coilIntent = makeIntent(0, 0, 0);
    coilIntent.arm.weaponManipActive = true;
    coilIntent.arm.swingX = 0.92;
    coilIntent.arm.swingY = 0.35;
    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, coilIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }
    const coilChestFwd = getBodyFwd(fighter.bodies.chest);
    const coilUpperDir = getBodyAxisY(fighter.bodies.upperArmR);

    // 2. Fast cross-body cut (swingX +0.92 -> -0.85)
    let peakCutBladeSpeed = 0;
    for (let i = 0; i < 24; i++) {
      const u = i / 23;
      const cutIntent = makeIntent(0, 0, 0);
      cutIntent.arm.weaponManipActive = true;
      cutIntent.arm.swingX = THREE.MathUtils.lerp(0.92, -0.85, u);
      cutIntent.arm.swingY = THREE.MathUtils.lerp(0.35, -0.32, u);
      cutIntent.arm.swingSpeed = 1.75;
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, cutIntent),
        (dt) => {
          weapons.forEach((w) => w.updateKinematics(dt));
          peakCutBladeSpeed = Math.max(peakCutBladeSpeed, sword.sweetSpotVelocity.length());
        },
      );
    }
    for (let i = 0; i < 15; i++) {
      const followIntent = makeIntent(0, 0, 0);
      followIntent.arm.weaponManipActive = true;
      followIntent.arm.swingX = -0.85;
      followIntent.arm.swingY = -0.32;
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, followIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }
    const followChestFwd = getBodyFwd(fighter.bodies.chest);
    const followUpperDir = getBodyAxisY(fighter.bodies.upperArmR);
    const followChestUp = getBodyAxisY(fighter.bodies.chest);

    // 3. Overhead chest pitch lift vs low posture
    const overIntent = makeIntent(0, 0, 0);
    overIntent.arm.weaponManipActive = true;
    overIntent.arm.swingX = 0.08;
    overIntent.arm.swingY = 0.96;
    for (let i = 0; i < 40; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, overIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }
    const overChestUp = getBodyAxisY(fighter.bodies.chest);

    // 4. Smooth return to ready guard (swing=0,0)
    const readyIntent = makeIntent(0, 0, 0);
    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, readyIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
    }

    const chestYawSpan = coilChestFwd.x - followChestFwd.x; // + when coil turns right (+X) and follow turns left (-X)
    const upperArmTravel = coilUpperDir.angleTo(followUpperDir);
    const overheadPitchLift = overChestUp.z - followChestUp.z; // chest leans less forward / lifts up (+Z) overhead
    const recoveredTipUp = sword.thrustAxisWorld.y;
    const jointErr = fighter.getMaxJointSeparation();

    const passed =
      !fighter.isKnockedDown &&
      chestYawSpan > 0.2 &&
      upperArmTravel > 0.55 &&
      peakCutBladeSpeed > 4.2 &&
      overheadPitchLift > 0.04 &&
      recoveredTipUp > 0.35 &&
      jointErr < 0.038 &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST S — Whole-Arm Coordination (Shoulder/Elbow/Wrist), Torso Coil & Recovery',
      passed,
      details: `chestYawSpan=${chestYawSpan.toFixed(2)}, upperArmRot=${upperArmTravel.toFixed(2)}rad, cutPeak=${peakCutBladeSpeed.toFixed(2)}m/s, overPitchLift=${overheadPitchLift.toFixed(3)}, recUp=${recoveredTipUp.toFixed(2)}, jointErr=${(jointErr * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // TEST T — Walking with Persistent Custom Poses, Yielding Gait Arm Sway & Walk+Attack Stability
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);

    // T1: InputManager persistence (zero forced snap-back) + full walk speed when holding behind-shoulder pose
    const input = new InputManager();
    input.setEnabled(true);
    input.updateSettings(DEFAULT_SETTINGS);
    input.addTouchWeaponDelta(320, -140);
    let setSnap = input.consumeSnapshot(1 / 60);
    for (let i = 0; i < 20; i++) {
      setSnap = input.consumeSnapshot(1 / 60);
    }
    const heldSx = setSnap.swingX;
    const heldSy = setSnap.swingY;

    const { fighter, weapons } = createTestFighter(physics, scene, 0, true);
    const sword = weapons[0];

    let snapAfterIdleWalk = setSnap;
    const heldHandLocalStart = new THREE.Vector3();
    const heldHandLocalEnd = new THREE.Vector3();
    for (let i = 0; i < 120; i++) {
      snapAfterIdleWalk = input.consumeSnapshot(1 / 60);
      const walkIntent = makeIntent(0, -1, 0);
      walkIntent.arm.swingX = snapAfterIdleWalk.swingX;
      walkIntent.arm.swingY = snapAfterIdleWalk.swingY;
      walkIntent.arm.weaponManipActive = snapAfterIdleWalk.weaponManipActive;
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, walkIntent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      if (i === 30) {
        const cp = fighter.bodies.chest.translation();
        const hp = fighter.bodies.handR.translation();
        heldHandLocalStart.set(hp.x - cp.x, hp.y - cp.y, hp.z - cp.z);
      }
      if (i === 119) {
        const cp = fighter.bodies.chest.translation();
        const hp = fighter.bodies.handR.translation();
        heldHandLocalEnd.set(hp.x - cp.x, hp.y - cp.y, hp.z - cp.z);
      }
    }

    const walkDistHeldPose = -fighter.getPosition().z;
    const poseKeptNoSnapBack =
      Math.abs(snapAfterIdleWalk.swingX - heldSx) < 0.01 &&
      Math.abs(snapAfterIdleWalk.swingY - heldSy) < 0.01 &&
      !snapAfterIdleWalk.weaponManipActive;
    const poseDriftDuringWalk = heldHandLocalStart.distanceTo(heldHandLocalEnd);

    // T3: Simultaneous walking + fast slash (run immediately on fighter while upright and walking)
    const startAttackWalkZ = fighter.getPosition().z;
    let walkSlashPeakSpeed = 0;
    for (let i = 0; i < 36; i++) {
      const u = i / 35;
      const combo = makeIntent(0, -1, 0);
      combo.arm.weaponManipActive = true;
      combo.arm.swingX = THREE.MathUtils.lerp(0.9, -0.85, u);
      combo.arm.swingY = THREE.MathUtils.lerp(0.3, -0.25, u);
      combo.arm.swingSpeed = 1.65;
      physics.step(
        1 / 60,
        (dt) => fighter.updatePhysics(dt, combo),
        (dt) => {
          weapons.forEach((w) => w.updateKinematics(dt));
          walkSlashPeakSpeed = Math.max(walkSlashPeakSpeed, sword.sweetSpotVelocity.length());
        },
      );
    }
    const walkSlashProgress = startAttackWalkZ - fighter.getPosition().z;
    const fighterJointErr = fighter.getMaxJointSeparation();

    // T2: Yielding walking arm sway (neutral walk shows cyclic sway; active manipulation suppresses right sway)
    const { fighter: swayF } = createTestFighter(physics, scene, 0, false);
    let minNeutralRZ = Infinity;
    let maxNeutralRZ = -Infinity;
    let minNeutralLZ = Infinity;
    let maxNeutralLZ = -Infinity;
    const neutralWalk = makeIntent(0, -1, 0);
    for (let i = 0; i < 90; i++) {
      physics.step(1 / 60, (dt) => swayF.updatePhysics(dt, neutralWalk), () => {});
      if (i > 35) {
        const cp = swayF.bodies.chest.translation();
        const rDz = swayF.bodies.handR.translation().z - cp.z;
        const lDz = swayF.bodies.handL.translation().z - cp.z;
        minNeutralRZ = Math.min(minNeutralRZ, rDz);
        maxNeutralRZ = Math.max(maxNeutralRZ, rDz);
        minNeutralLZ = Math.min(minNeutralLZ, lDz);
        maxNeutralLZ = Math.max(maxNeutralLZ, lDz);
      }
    }
    const neutralRightSway = maxNeutralRZ - minNeutralRZ;
    const neutralLeftSway = maxNeutralLZ - minNeutralLZ;

    let minManipRZ = Infinity;
    let maxManipRZ = -Infinity;
    const manipWalk = makeIntent(0, -1, 0);
    manipWalk.arm.weaponManipActive = true;
    manipWalk.arm.swingX = 0.88;
    manipWalk.arm.swingY = 0.35;
    for (let i = 0; i < 75; i++) {
      physics.step(1 / 60, (dt) => swayF.updatePhysics(dt, manipWalk), () => {});
      if (i > 35) {
        const cp = swayF.bodies.chest.translation();
        const rDz = swayF.bodies.handR.translation().z - cp.z;
        minManipRZ = Math.min(minManipRZ, rDz);
        maxManipRZ = Math.max(maxManipRZ, rDz);
      }
    }
    const manipRightSway = maxManipRZ - minManipRZ;
    const jointErr = Math.max(fighterJointErr, swayF.getMaxJointSeparation());

    const passed =
      heldSx > 0.5 &&
      poseKeptNoSnapBack &&
      walkDistHeldPose > 4.2 &&
      poseDriftDuringWalk < 0.14 &&
      neutralRightSway > 0.025 &&
      neutralLeftSway > 0.05 &&
      manipRightSway < neutralRightSway * 0.7 &&
      walkSlashPeakSpeed > 4.0 &&
      walkSlashProgress > 0.8 &&
      !fighter.isKnockedDown &&
      !swayF.isKnockedDown &&
      jointErr < 0.045 &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST T — Persistent Pose Walking, Yielding Gait Arm Sway & Walk+Slash Stability',
      passed,
      details: `noSnap=${poseKeptNoSnapBack}, walkDist=${walkDistHeldPose.toFixed(2)}m, poseDrift=${poseDriftDuringWalk.toFixed(3)}m, swayR=${(neutralRightSway * 100).toFixed(1)}cm->${(manipRightSway * 100).toFixed(1)}cm, swayL=${(neutralLeftSway * 100).toFixed(1)}cm, walkSlash=${walkSlashPeakSpeed.toFixed(2)}m/s`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    swayF.dispose();
    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    input.dispose();
    physics.dispose();
  }

  // TEST U — Multi-Framerate (30/60/120fps) & Substep (90Hz/2sub) Extended-Pose Determinism
  {
    const t0 = performance.now();
    const configs = [
      { label: '30fps(60Hz/1s)', frameDt: 1 / 30, frames: 60, hz: 60, subs: 1 },
      { label: '60fps(60Hz/1s)', frameDt: 1 / 60, frames: 120, hz: 60, subs: 1 },
      { label: '120fps(60Hz/1s)', frameDt: 1 / 120, frames: 240, hz: 60, subs: 1 },
      { label: '60fps(90Hz/2s)', frameDt: 1 / 60, frames: 120, hz: 90, subs: 2 },
    ] as const;

    const tipPositions: THREE.Vector3[] = [];
    const summaries: string[] = [];
    let allOk = true;

    for (const cfg of configs) {
      const scene = new THREE.Scene();
      const physics = new PhysicsWorld(cfg.hz, cfg.subs);
      createTestArenaFloor(physics);
      const { fighter, weapons } = createTestFighter(physics, scene, 0, true);
      const sword = weapons[0];

      let maxJoint = 0;
      for (let i = 0; i < cfg.frames; i++) {
        const elapsed = (i + 1) * cfg.frameDt; // 0..2.0s identical physical timeline
        const intent = makeIntent(0, 0, 0);
        intent.arm.weaponManipActive = true;
        if (elapsed < 0.55) {
          const u = elapsed / 0.55;
          intent.arm.swingX = THREE.MathUtils.lerp(0.0, 0.92, u);
          intent.arm.swingY = THREE.MathUtils.lerp(0.0, 0.45, u);
        } else if (elapsed < 1.05) {
          const u = (elapsed - 0.55) / 0.5;
          intent.arm.swingX = THREE.MathUtils.lerp(0.92, 0.1, u);
          intent.arm.swingY = THREE.MathUtils.lerp(0.45, 0.95, u);
        } else if (elapsed < 1.55) {
          const u = (elapsed - 1.05) / 0.5;
          intent.arm.swingX = THREE.MathUtils.lerp(0.1, -0.65, u);
          intent.arm.swingY = THREE.MathUtils.lerp(0.95, -0.45, u);
        } else {
          intent.arm.swingX = -0.65;
          intent.arm.swingY = -0.45;
        }
        physics.step(cfg.frameDt, (dt) => fighter.updatePhysics(dt, intent), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
        maxJoint = Math.max(maxJoint, fighter.getMaxJointSeparation());
      }

      const tip = sword.tipWorld.clone();
      tipPositions.push(tip);
      const gripOk = fighter.armController.rightWeapon === sword;
      if (fighter.isKnockedDown || !gripOk || maxJoint >= 0.04 || hasAnyNonFinite(fighter)) {
        allOk = false;
      }
      summaries.push(`${cfg.label}:tip=(${tip.x.toFixed(2)},${tip.y.toFixed(2)},${tip.z.toFixed(2)})/j=${(maxJoint * 100).toFixed(1)}cm`);

      fighter.dispose();
      weapons.forEach((w) => w.dispose(physics, scene));
      physics.dispose();
    }

    let maxTipSpread = 0;
    for (let i = 0; i < tipPositions.length; i++) {
      for (let j = i + 1; j < tipPositions.length; j++) {
        maxTipSpread = Math.max(maxTipSpread, tipPositions[i].distanceTo(tipPositions[j]));
      }
    }

    const passed = allOk && maxTipSpread < 0.18;

    results.push({
      name: 'TEST U — Extended-Pose Frame Rate & Substep Determinism (30/60/120fps + 90Hz/2sub)',
      passed,
      details: `${summaries.join(', ')} | tipSpread=${maxTipSpread.toFixed(3)}m`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // TEST V — Anatomical Hand/Thumb Parity, Handle-in-Palm Grip, Edge Alignment & Shield Rear Handle
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);

    const weaponTypes: Array<'longsword' | 'arming_sword' | 'battle_axe' | 'mace'> = [
      'longsword',
      'arming_sword',
      'battle_axe',
      'mace',
    ];

    let allOk = true;
    let maxHandleErr = 0;
    let maxShieldErr = 0;
    let minSaberDot = 1;
    let minEdgeFwd = 1;
    let minShieldNormalDot = 1;
    let shieldFaceFwd = 0;
    let handMeshParityOk = true;
    let fingerCurlVal = 0;

    for (const wType of weaponTypes) {
      const { fighter } = createTestFighter(physics, scene, 0, false);
      const weapon = new WeaponInstance(physics, scene, wType, new THREE.Vector3(0.3, 1.0, 0));
      const shield = new WeaponInstance(physics, scene, 'shield', new THREE.Vector3(-0.3, 1.0, 0));
      fighter.armController.grabWeapon(physics, weapon, 'right');
      fighter.armController.grabWeapon(physics, shield, 'left');

      // Verify anatomical thumb parity on procedural hand meshes (thumbL on -X, thumbR on +X)
      const getThumbLocalX = (meshGroup: THREE.Group) => {
        for (const child of meshGroup.children) {
          if (child instanceof THREE.Mesh && child.geometry instanceof THREE.CapsuleGeometry) {
            return child.position.x;
          }
        }
        return 0;
      };
      const thumbLX = getThumbLocalX(fighter.meshes.handL);
      const thumbRX = getThumbLocalX(fighter.meshes.handR);
      if (!(thumbLX < -0.02 && thumbRX > 0.02)) {
        handMeshParityOk = false;
      }

      const settle = makeIntent(0, 0, 0);
      for (let i = 0; i < 36; i++) {
        physics.step(
          1 / 60,
          (dt) => fighter.updatePhysics(dt, settle),
          (dt) => {
            weapon.updateKinematics(dt);
            shield.updateKinematics(dt);
          },
        );
      }

      const hpR = fighter.bodies.handR.translation();
      const hrR = fighter.bodies.handR.rotation();
      const qHandR = new THREE.Quaternion(hrR.x, hrR.y, hrR.z, hrR.w);
      const palmPocketR = new THREE.Vector3(0, -0.032, -0.028)
        .applyQuaternion(qHandR)
        .add(new THREE.Vector3(hpR.x, hpR.y, hpR.z));
      const wp = weapon.body.translation();
      const wr = weapon.body.rotation();
      const qWpn = new THREE.Quaternion(wr.x, wr.y, wr.z, wr.w);
      const handleWorld = new THREE.Vector3(wp.x, wp.y, wp.z);
      const handleErr = palmPocketR.distanceTo(handleWorld);
      maxHandleErr = Math.max(maxHandleErr, handleErr);

      // Blade +Y inside handR frame must align with 30 deg diagonal saber grip (0.5, -0.866, 0)
      const bladeInHand = new THREE.Vector3(0, 1, 0)
        .applyQuaternion(qWpn)
        .applyQuaternion(qHandR.clone().invert());
      const saberDot = bladeInHand.dot(new THREE.Vector3(0.5, -0.8660254, 0));
      minSaberDot = Math.min(minSaberDot, saberDot);

      // Cutting edge (weapon +X) must point forward into combat threat line (-Z world)
      const edgeFwd = weapon.edgeWorldDir.dot(new THREE.Vector3(0, 0, -1));
      minEdgeFwd = Math.min(minEdgeFwd, edgeFwd);

      // Shield rear handle (0, 0, -0.042) must sit inside left palm pocket while shield front sits forward
      const hpL = fighter.bodies.handL.translation();
      const hrL = fighter.bodies.handL.rotation();
      const qHandL = new THREE.Quaternion(hrL.x, hrL.y, hrL.z, hrL.w);
      const palmPocketL = new THREE.Vector3(0, -0.032, -0.026)
        .applyQuaternion(qHandL)
        .add(new THREE.Vector3(hpL.x, hpL.y, hpL.z));
      const sp = shield.body.translation();
      const sr = shield.body.rotation();
      const qSh = new THREE.Quaternion(sr.x, sr.y, sr.z, sr.w);
      const shieldHandleWorld = new THREE.Vector3(0, 0, -0.042)
        .applyQuaternion(qSh)
        .add(new THREE.Vector3(sp.x, sp.y, sp.z));
      maxShieldErr = Math.max(maxShieldErr, palmPocketL.distanceTo(shieldHandleWorld));

      const shieldNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(qSh);
      const handToShieldCenter = new THREE.Vector3(sp.x - hpL.x, sp.y - hpL.y, sp.z - hpL.z);
      minShieldNormalDot = Math.min(minShieldNormalDot, handToShieldCenter.dot(shieldNormal));
      shieldFaceFwd = shieldNormal.dot(new THREE.Vector3(0, 0, -1));

      const fingersGroup = fighter.meshes.handR.children.find(
        (c): c is THREE.Group => c instanceof THREE.Group,
      );
      if (fingersGroup) {
        fingerCurlVal = fingersGroup.rotation.x;
      }

      if (
        handleErr > 0.03 ||
        saberDot < 0.96 ||
        edgeFwd < 0.35 ||
        maxShieldErr > 0.03 ||
        minShieldNormalDot < 0.01 ||
        shieldFaceFwd < 0.7 ||
        fingerCurlVal < 0.8
      ) {
        allOk = false;
      }

      fighter.dispose();
      weapon.dispose(physics, scene);
      shield.dispose(physics, scene);
    }

    const passed = allOk && handMeshParityOk;
    results.push({
      name: 'TEST V — Anatomical Hand/Thumb Parity, Handle-in-Palm Grip, Edge Alignment & Shield Rear Handle',
      passed,
      details: `parity=${handMeshParityOk}, maxHandleErr=${(maxHandleErr * 100).toFixed(2)}cm, maxShieldErr=${(maxShieldErr * 100).toFixed(2)}cm, minSaberDot=${minSaberDot.toFixed(3)}, minEdgeFwd=${minEdgeFwd.toFixed(2)}, shieldClear=+${(minShieldNormalDot * 100).toFixed(1)}cm, shieldFwd=${shieldFaceFwd.toFixed(2)}, curl=${fingerCurlVal.toFixed(2)}rad`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    physics.dispose();
  }

  // TEST W — Biomechanical Arm Joint Limits, Behind-Spine Exclusion & Humeral-Elbow-Wrist Coordination
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);

    const { fighter } = createTestFighter(physics, scene, 0, false);
    const sword = new WeaponInstance(physics, scene, 'longsword', new THREE.Vector3(0.3, 1.0, 0));
    fighter.armController.grabWeapon(physics, sword, 'right');

    const settle = makeIntent(0, 0, 0);
    for (let i = 0; i < 30; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, settle), (dt) => sword.updateKinematics(dt));
    }

    let minElbowAngle = Infinity;
    let maxElbowAngle = -Infinity;
    let maxWristSwing = 0;
    let maxForeTwist = 0;
    let maxJointErr = 0;
    let spineTunnelViolation = false;
    let maxRearZ = -Infinity;
    let behindShoulderTipZ = -Infinity;

    const measureStep = () => {
      maxJointErr = Math.max(maxJointErr, fighter.getMaxJointSeparation());
      const cp = fighter.bodies.chest.translation();
      const cr = fighter.bodies.chest.rotation();
      const qChestInv = new THREE.Quaternion(cr.x, cr.y, cr.z, cr.w).invert();
      const hp = fighter.bodies.handR.translation();
      // Chest-local position (+X = right, +Y = up, +Z = rear)
      const handChestLocal = new THREE.Vector3(hp.x - cp.x, hp.y - cp.y, hp.z - cp.z).applyQuaternion(qChestInv);
      maxRearZ = Math.max(maxRearZ, handChestLocal.z);
      if (handChestLocal.z > 0.03 && handChestLocal.x < 0.17) {
        spineTunnelViolation = true;
      }

      // Physical elbow flexion angle between upperArm down (-Y) and forearm down (-Y)
      const ur = fighter.bodies.upperArmR.rotation();
      const fr = fighter.bodies.forearmR.rotation();
      const hr = fighter.bodies.handR.rotation();
      const qU = new THREE.Quaternion(ur.x, ur.y, ur.z, ur.w);
      const qF = new THREE.Quaternion(fr.x, fr.y, fr.z, fr.w);
      const qH = new THREE.Quaternion(hr.x, hr.y, hr.z, hr.w);
      const uDown = new THREE.Vector3(0, -1, 0).applyQuaternion(qU);
      const fDown = new THREE.Vector3(0, -1, 0).applyQuaternion(qF);
      const elbowAng = Math.acos(THREE.MathUtils.clamp(uDown.dot(fDown), -1, 1));
      minElbowAngle = Math.min(minElbowAngle, elbowAng);
      maxElbowAngle = Math.max(maxElbowAngle, elbowAng);

      // Physical wrist swing-twist decomposition relative to forearm handshake frame
      const qNeut = qF.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5));
      const qRel = qNeut.clone().invert().multiply(qH);
      if (qRel.w < 0) qRel.set(-qRel.x, -qRel.y, -qRel.z, -qRel.w);
      const tNorm = Math.hypot(qRel.y, qRel.w);
      if (tNorm > 1e-6) {
        let twist = 2 * Math.atan2(qRel.y / tNorm, qRel.w / tNorm);
        if (twist > Math.PI) twist -= Math.PI * 2;
        if (twist < -Math.PI) twist += Math.PI * 2;
        maxForeTwist = Math.max(maxForeTwist, Math.abs(twist));
        const qSwing = qRel.clone().multiply(new THREE.Quaternion(0, qRel.y / tNorm, 0, qRel.w / tNorm).invert());
        if (qSwing.w < 0) qSwing.set(-qSwing.x, -qSwing.y, -qSwing.z, -qSwing.w);
        const swing = 2 * Math.atan2(Math.hypot(qSwing.x, qSwing.y, qSwing.z), Math.max(0, qSwing.w));
        maxWristSwing = Math.max(maxWristSwing, swing);
      }
    };

    const extremeTargets: Array<[number, number, number, number]> = [
      [0.95, 0.45, 0, 0], // Vom Tag behind-shoulder prep
      [1.0, -0.45, 0, 0], // Extreme behind-low-back attempt (must stay outside spine corridor)
      [1.0, 0.95, 0.8, 0.4],
      [-1.0, 0.95, -0.8, -0.4],
      [-1.0, -0.95, 0, -0.5],
      [0.0, 0.15, 2.0, 0.2],
      [0.0, 0.15, -2.0, -0.2],
    ];

    const rollEdges: THREE.Vector3[] = [];
    let curSx = 0;
    let curSy = 0;
    let curRoll = 0;
    let curPitch = 0;
    let settledMaxSwing = 0;
    let settledMaxTwist = 0;

    for (let tIdx = 0; tIdx < extremeTargets.length; tIdx++) {
      const [sx, sy, roll, pitch] = extremeTargets[tIdx];
      // Continuous cursor sweep (18 frames) followed by 42-frame settle
      const rampSteps = 18;
      for (let s = 1; s <= rampSteps; s++) {
        const u = s / rampSteps;
        const intent = makeIntent(0, 0, 0);
        intent.arm.weaponManipActive = true;
        intent.arm.swingX = THREE.MathUtils.lerp(curSx, sx, u);
        intent.arm.swingY = THREE.MathUtils.lerp(curSy, sy, u);
        intent.arm.weaponRoll = THREE.MathUtils.lerp(curRoll, roll, u);
        intent.arm.weaponPitchOffset = THREE.MathUtils.lerp(curPitch, pitch, u);
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), (dt) => sword.updateKinematics(dt));
        measureStep();
      }
      curSx = sx;
      curSy = sy;
      curRoll = roll;
      curPitch = pitch;

      for (let i = 0; i < 42; i++) {
        const intent = makeIntent(0, 0, 0);
        intent.arm.weaponManipActive = true;
        intent.arm.swingX = sx;
        intent.arm.swingY = sy;
        intent.arm.weaponRoll = roll;
        intent.arm.weaponPitchOffset = pitch;
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), (dt) => sword.updateKinematics(dt));
        maxWristSwing = 0;
        maxForeTwist = 0;
        measureStep();
        if (i >= 34) {
          settledMaxSwing = Math.max(settledMaxSwing, maxWristSwing);
          settledMaxTwist = Math.max(settledMaxTwist, maxForeTwist);
        }
      }
      if (tIdx === 0) {
        behindShoulderTipZ = sword.tipWorld.z - fighter.bodies.chest.translation().z;
      }
      if (tIdx >= 5) {
        rollEdges.push(sword.edgeWorldDir.clone());
      }
    }

    const rollSpan = rollEdges.length === 2 ? Math.acos(THREE.MathUtils.clamp(rollEdges[0].dot(rollEdges[1]), -1, 1)) : 0;
    const passed =
      !spineTunnelViolation &&
      maxRearZ < 0.2 &&
      behindShoulderTipZ > 0.15 &&
      minElbowAngle >= 0.05 &&
      maxElbowAngle <= 2.65 &&
      settledMaxSwing <= 1.8 &&
      settledMaxTwist <= 1.92 &&
      rollSpan > 1.2 &&
      maxJointErr < 0.035 &&
      !fighter.isKnockedDown &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST W — Biomechanical Arm Limits, Behind-Spine Exclusion & Humeral-Elbow-Wrist Coordination',
      passed,
      details: `spineTunnel=${spineTunnelViolation}, maxRearZ=+${maxRearZ.toFixed(2)}m, prepTipZ=+${behindShoulderTipZ.toFixed(2)}m, elbow=[${minElbowAngle.toFixed(2)}..${maxElbowAngle.toFixed(2)}]rad, settledSwing=${settledMaxSwing.toFixed(2)}rad, settledTwist=${settledMaxTwist.toFixed(2)}rad, rollSpan=${rollSpan.toFixed(2)}rad, jointErr=${(maxJointErr * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    sword.dispose(physics, scene);
    physics.dispose();
  }

  // TEST X — Dynamic Weapon/Shield Clash Deflection, Recovery & Walk+Pose Determinism
  {
    const t0 = performance.now();

    // Part 1: Physical blade-vs-shield clash impulse, grip retention & smooth post-clash recovery
    const scene1 = new THREE.Scene();
    const physics1 = new PhysicsWorld(60, 1);
    const eventBus = new EventBus();
    const particles = new ParticlePool(scene1);
    const audio = new AudioEngine();
    const combat = new CombatSystem(physics1, eventBus, particles, audio);
    createTestArenaFloor(physics1);

    const attacker = new ActiveRagdoll(physics1, scene1, {
      name: 'Attacker',
      isPlayer: true,
      slotIndex: 0,
      spawnPos: new THREE.Vector3(0, 0, 0.85),
      facingYaw: 0,
      appearance: { tunicColor: 0x7a1c1c, metalTint: 0xcccccc, armorTier: 'heavy' },
    });
    const defender = new ActiveRagdoll(physics1, scene1, {
      name: 'Defender',
      isPlayer: false,
      slotIndex: 1,
      spawnPos: new THREE.Vector3(0, 0, -0.22),
      facingYaw: Math.PI,
      appearance: { tunicColor: 0x243b5e, metalTint: 0xcccccc, armorTier: 'heavy' },
    });

    const sword = new WeaponInstance(physics1, scene1, 'longsword', new THREE.Vector3(0.3, 1.0, 0.85));
    const shield = new WeaponInstance(physics1, scene1, 'shield', new THREE.Vector3(-0.3, 1.0, -0.22));
    attacker.armController.grabWeapon(physics1, sword, 'right');
    defender.armController.grabWeapon(physics1, shield, 'left');

    const fighters = new Map([[attacker.id, attacker], [defender.id, defender]]);
    const weapons = new Map([[sword.id, sword], [shield.id, shield]]);

    let clashCount = 0;
    eventBus.on('combatEvent', (ev) => {
      if (ev.type === 'shield_block' || ev.type === 'parry') clashCount++;
    });

    const defGuardIntent = makeIntent(0, 0, Math.PI);
    defGuardIntent.arm.defendHeld = true;

    // Wind up slightly right then cut forcefully across into defender's raised shield
    for (let i = 0; i < 20; i++) {
      const wind = makeIntent(0, 0, 0);
      wind.arm.weaponManipActive = true;
      wind.arm.swingX = 0.82;
      wind.arm.swingY = 0.25;
      physics1.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, wind);
          defender.updatePhysics(dt, defGuardIntent);
        },
        (dt) => {
          sword.updateKinematics(dt);
          shield.updateKinematics(dt);
          combat.step(dt, fighters, weapons, []);
        },
      );
    }

    let peakDeflectAngVel = 0;
    let maxJointClash = 0;
    for (let i = 0; i < 28; i++) {
      const u = i / 27;
      const slash = makeIntent(0, 0, 0);
      slash.arm.attackHeld = true;
      slash.arm.weaponManipActive = true;
      slash.arm.swingX = THREE.MathUtils.lerp(0.82, -0.65, u);
      slash.arm.swingY = THREE.MathUtils.lerp(0.25, 0.05, u);
      slash.arm.swingSpeed = 1.6;
      const preAv = sword.body.angvel();
      const preMag = Math.hypot(preAv.x, preAv.y, preAv.z);
      physics1.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, slash);
          defender.updatePhysics(dt, defGuardIntent);
        },
        (dt) => {
          sword.updateKinematics(dt);
          shield.updateKinematics(dt);
          combat.step(dt, fighters, weapons, []);
        },
      );
      const postAv = sword.body.angvel();
      const postMag = Math.hypot(postAv.x, postAv.y, postAv.z);
      peakDeflectAngVel = Math.max(peakDeflectAngVel, Math.abs(postMag - preMag));
      maxJointClash = Math.max(maxJointClash, attacker.getMaxJointSeparation(), defender.getMaxJointSeparation());
    }

    // Recover smoothly back to neutral forward guard without snapping
    for (let i = 0; i < 45; i++) {
      const rec = makeIntent(0, 0, 0);
      physics1.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, rec);
          defender.updatePhysics(dt, defGuardIntent);
        },
        (dt) => {
          sword.updateKinematics(dt);
          shield.updateKinematics(dt);
          combat.step(dt, fighters, weapons, []);
        },
      );
    }
    const gripRetained = attacker.armController.rightWeapon === sword && defender.armController.leftWeapon === shield;
    const recDirY = new THREE.Vector3(0, 1, 0)
      .applyQuaternion(new THREE.Quaternion(sword.body.rotation().x, sword.body.rotation().y, sword.body.rotation().z, sword.body.rotation().w))
      .y;

    attacker.dispose();
    defender.dispose();
    sword.dispose(physics1, scene1);
    shield.dispose(physics1, scene1);
    particles.dispose();
    physics1.dispose();

    // Part 2: Walk while holding behind-shoulder prep pose across 60fps vs 120fps vs 90Hz/2sub
    const cfgs = [
      { frameDt: 1 / 60, frames: 90, hz: 60, subs: 1 },
      { frameDt: 1 / 120, frames: 180, hz: 60, subs: 1 },
      { frameDt: 1 / 60, frames: 90, hz: 90, subs: 2 },
    ] as const;

    const walkDists: number[] = [];
    const tipLocalOffsets: THREE.Vector3[] = [];
    let walkOk = true;
    for (const cfg of cfgs) {
      const sc = new THREE.Scene();
      const pw = new PhysicsWorld(cfg.hz, cfg.subs);
      createTestArenaFloor(pw);
      const { fighter, weapons: ws } = createTestFighter(pw, sc, 0, true);
      const wp = ws[0];
      const startZ = fighter.getPosition().z;

      for (let i = 0; i < cfg.frames; i++) {
        const intent = makeIntent(0, -1, 0);
        intent.arm.weaponManipActive = true;
        intent.arm.swingX = 0.72;
        intent.arm.swingY = 0.52;
        pw.step(cfg.frameDt, (dt) => fighter.updatePhysics(dt, intent), (dt) => ws.forEach((w) => w.updateKinematics(dt)));
        if (fighter.getMaxJointSeparation() > 0.035) walkOk = false;
      }

      const endPos = fighter.getPosition();
      walkDists.push(startZ - endPos.z);
      const cp = fighter.bodies.chest.translation();
      tipLocalOffsets.push(new THREE.Vector3(wp.tipWorld.x - cp.x, wp.tipWorld.y - cp.y, wp.tipWorld.z - cp.z));
      if (fighter.isKnockedDown || fighter.armController.rightWeapon !== wp || hasAnyNonFinite(fighter)) {
        walkOk = false;
      }

      fighter.dispose();
      ws.forEach((w) => w.dispose(pw, sc));
      pw.dispose();
    }

    const walkSpread = Math.max(...walkDists) - Math.min(...walkDists);
    let tipLocalSpread = 0;
    for (let i = 0; i < tipLocalOffsets.length; i++) {
      for (let j = i + 1; j < tipLocalOffsets.length; j++) {
        tipLocalSpread = Math.max(tipLocalSpread, tipLocalOffsets[i].distanceTo(tipLocalOffsets[j]));
      }
    }

    const passed =
      clashCount > 0 &&
      peakDeflectAngVel > 1.0 &&
      gripRetained &&
      recDirY > 0.35 &&
      maxJointClash < 0.04 &&
      walkOk &&
      Math.min(...walkDists) > 2.5 &&
      walkSpread < 0.16 &&
      tipLocalSpread < 0.16;

    results.push({
      name: 'TEST X — Dynamic Weapon/Shield Clash Deflection, Recovery & Walk+Pose Determinism',
      passed,
      details: `clashes=${clashCount}, deflectAv=${peakDeflectAngVel.toFixed(2)}rad/s, grip=${gripRetained}, recUp=${recDirY.toFixed(2)}, clashJoint=${(maxJointClash * 100).toFixed(2)}cm, walkDist=${walkDists.map((d) => d.toFixed(2)).join('/')}m, walkSpread=${walkSpread.toFixed(3)}m, tipSpread=${tipLocalSpread.toFixed(3)}m`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // TEST Y — Strict Anatomical Arm Limits (Left & Right Symmetry), Spine/Head Clearance & Inter-Hand Spacing
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter } = createTestFighter(physics, scene, 0, false);

    const settle = makeIntent(0, 0, 0);
    for (let i = 0; i < 24; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, settle), () => {});
    }

    let spineViolationL = false;
    let spineViolationR = false;
    let headClip = false;
    let minInterHand = Infinity;
    let minElbowL = Infinity;
    let maxElbowL = -Infinity;
    let minElbowR = Infinity;
    let maxElbowR = -Infinity;
    let maxRearZL = -Infinity;
    let maxRearZR = -Infinity;
    let maxJointErr = 0;

    const measureDualArm = () => {
      maxJointErr = Math.max(maxJointErr, fighter.getMaxJointSeparation());
      const cp = fighter.bodies.chest.translation();
      const cr = fighter.bodies.chest.rotation();
      const qChestInv = new THREE.Quaternion(cr.x, cr.y, cr.z, cr.w).invert();
      const hpR = fighter.bodies.handR.translation();
      const hpL = fighter.bodies.handL.translation();
      const headP = fighter.bodies.head.translation();

      const rLocal = new THREE.Vector3(hpR.x - cp.x, hpR.y - cp.y, hpR.z - cp.z).applyQuaternion(qChestInv);
      const lLocal = new THREE.Vector3(hpL.x - cp.x, hpL.y - cp.y, hpL.z - cp.z).applyQuaternion(qChestInv);
      maxRearZR = Math.max(maxRearZR, rLocal.z);
      maxRearZL = Math.max(maxRearZL, lLocal.z);
      if (rLocal.z > 0.04 && rLocal.x < 0.165) spineViolationR = true;
      if (lLocal.z > 0.04 && lLocal.x > -0.165) spineViolationL = true;

      const dHeadR = Math.hypot(hpR.x - headP.x, hpR.y - headP.y, hpR.z - headP.z);
      const dHeadL = Math.hypot(hpL.x - headP.x, hpL.y - headP.y, hpL.z - headP.z);
      if (dHeadR < 0.12 || dHeadL < 0.12) headClip = true;

      minInterHand = Math.min(
        minInterHand,
        Math.hypot(hpR.x - hpL.x, hpR.y - hpL.y, hpR.z - hpL.z),
      );

      const getElbowAng = (uBody: RAPIER.RigidBody, fBody: RAPIER.RigidBody) => {
        const ur = uBody.rotation();
        const fr = fBody.rotation();
        const uDown = new THREE.Vector3(0, -1, 0).applyQuaternion(new THREE.Quaternion(ur.x, ur.y, ur.z, ur.w));
        const fDown = new THREE.Vector3(0, -1, 0).applyQuaternion(new THREE.Quaternion(fr.x, fr.y, fr.z, fr.w));
        return Math.acos(THREE.MathUtils.clamp(uDown.dot(fDown), -1, 1));
      };
      const angR = getElbowAng(fighter.bodies.upperArmR, fighter.bodies.forearmR);
      const angL = getElbowAng(fighter.bodies.upperArmL, fighter.bodies.forearmL);
      minElbowR = Math.min(minElbowR, angR);
      maxElbowR = Math.max(maxElbowR, angR);
      minElbowL = Math.min(minElbowL, angL);
      maxElbowL = Math.max(maxElbowL, angL);
    };

    const dualExtremes: Array<[number, number, number, number]> = [
      [1.0, -0.45, -1.0, -0.45], // Both behind lower back
      [1.0, 0.45, -1.0, 0.45],   // Both behind shoulders
      [0.0, 1.0, 0.0, 1.0],      // Overhead near head
      [-1.0, 0.05, 1.0, 0.05],   // Extreme cross-chest & hand crossing
      [-0.85, -0.75, 0.85, -0.75], // Low cross
    ];

    for (const [rx, ry, lx, ly] of dualExtremes) {
      for (let i = 0; i < 42; i++) {
        const intent = makeIntent(0, 0, 0);
        intent.arm.weaponManipActive = true;
        intent.arm.swingX = rx;
        intent.arm.swingY = ry;
        intent.arm.leftManipActive = true;
        intent.arm.leftSwingX = lx;
        intent.arm.leftSwingY = ly;
        intent.arm.rightHandPose = 'fist';
        intent.arm.leftHandPose = 'fist';
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), () => {});
        measureDualArm();
      }
    }

    // Verify natural behind-shoulder preparation with sword remains possible
    const sword = new WeaponInstance(physics, scene, 'longsword', new THREE.Vector3(0.3, 1.0, 0));
    fighter.armController.grabWeapon(physics, sword, 'right');
    for (let i = 0; i < 40; i++) {
      const prep = makeIntent(0, 0, 0);
      prep.arm.weaponManipActive = true;
      prep.arm.swingX = 0.95;
      prep.arm.swingY = 0.45;
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, prep), (dt) => sword.updateKinematics(dt));
    }
    const prepTipZ = sword.tipWorld.z - fighter.bodies.chest.translation().z;

    const passed =
      !spineViolationL &&
      !spineViolationR &&
      !headClip &&
      maxRearZL < 0.22 &&
      maxRearZR < 0.22 &&
      minInterHand >= 0.09 &&
      minElbowL >= 0.04 &&
      maxElbowL <= 2.7 &&
      minElbowR >= 0.04 &&
      maxElbowR <= 2.7 &&
      prepTipZ > 0.1 &&
      maxJointErr < 0.038 &&
      !fighter.isKnockedDown &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST Y — Strict Anatomical Arm Limits (Left & Right), Spine/Head Clearance & Inter-Hand Spacing',
      passed,
      details: `spineViol=(L:${spineViolationL},R:${spineViolationR}), headClip=${headClip}, maxRearZ=(L:${maxRearZL.toFixed(2)},R:${maxRearZR.toFixed(2)})m, minInterHand=${(minInterHand * 100).toFixed(1)}cm, prepTipZ=+${prepTipZ.toFixed(2)}m, jointErr=${(maxJointErr * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    sword.dispose(physics, scene);
    fighter.dispose();
    physics.dispose();
  }

  // TEST Z — Humanoid Mesh Alignment, Hand Pose Curl & Authentic Straw Training Dummy Recovery
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter } = createTestFighter(physics, scene, 0, false);

    const getCurl = () => {
      const fg = fighter.meshes.handR.children.find((c): c is THREE.Group => c instanceof THREE.Group);
      return fg ? fg.rotation.x : 0;
    };

    const runPose = (pose: 'open' | 'relaxed' | 'fist') => {
      const intent = makeIntent(0, 0, 0);
      intent.arm.rightHandPose = pose;
      intent.arm.leftHandPose = pose;
      for (let i = 0; i < 20; i++) {
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), () => {});
      }
      return getCurl();
    };

    const openCurl = runPose('open');
    const relaxedCurl = runPose('relaxed');
    const fistCurl = runPose('fist');

    // Verify visual-physics alignment on key parts
    let maxVisPhysErr = 0;
    for (const partId of ['chest', 'head', 'upperArmL', 'handL', 'upperArmR', 'handR', 'footL', 'footR'] as const) {
      const bp = fighter.bodies[partId].translation();
      const mp = fighter.meshes[partId].position;
      maxVisPhysErr = Math.max(maxVisPhysErr, Math.hypot(bp.x - mp.x, bp.y - mp.y, bp.z - mp.z));
    }
    const headDetailOk = fighter.meshes.head.children.length >= 15;

    // Straw Training Dummy stability, lean & smooth upright recovery
    const matWood = new THREE.MeshStandardMaterial({ color: 0x6f4e37 });
    const matIron = new THREE.MeshStandardMaterial({ color: 0x888888 });
    let dummyHits = 0;
    const dummy = createArticulatedTrainingDummy(
      new THREE.Vector3(0, 0, -1.8),
      physics,
      scene,
      matWood,
      matWood,
      matIron,
      () => {
        dummyHits++;
      },
    );

    let allStrawMeta = true;
    for (const t of dummy.targets) {
      const meta = physics.getColliderMeta(t.colliderHandle);
      if (meta?.material !== 'straw' || meta?.penetrable !== true) {
        allStrawMeta = false;
      }
    }

    for (let i = 0; i < 60; i++) {
      physics.step(1 / 60, (dt) => dummy.updatePhysics(dt), () => dummy.update(1 / 60));
    }
    const idleHeadY = dummy.headBody.translation().y;
    const restHeadZ = dummy.headBody.translation().z;

    // Heavy lateral/rear push on straw dummy torso
    dummy.torsoBody.applyImpulse({ x: 0, y: 0, z: -13 }, true);
    let maxLeanDisplacement = 0;
    for (let i = 0; i < 24; i++) {
      physics.step(1 / 60, (dt) => dummy.updatePhysics(dt), () => dummy.update(1 / 60));
      maxLeanDisplacement = Math.max(maxLeanDisplacement, Math.abs(dummy.headBody.translation().z - restHeadZ));
    }

    // Gradual upright recovery over 3 seconds
    for (let i = 0; i < 180; i++) {
      physics.step(1 / 60, (dt) => dummy.updatePhysics(dt), () => dummy.update(1 / 60));
    }
    const recoveredHeadY = dummy.headBody.translation().y;
    const recoveredErrZ = Math.abs(dummy.headBody.translation().z - restHeadZ);

    const passed =
      headDetailOk &&
      maxVisPhysErr < 0.025 &&
      openCurl < relaxedCurl &&
      relaxedCurl < fistCurl &&
      allStrawMeta &&
      idleHeadY > 1.45 &&
      maxLeanDisplacement > 0.08 &&
      recoveredHeadY > 1.45 &&
      recoveredErrZ < 0.14;

    results.push({
      name: 'TEST Z — Humanoid Visual Alignment, Hand Pose Curl & Straw Dummy Stability/Recovery',
      passed,
      details: `headChildren=${fighter.meshes.head.children.length}, visErr=${(maxVisPhysErr * 100).toFixed(2)}cm, curl=(${openCurl.toFixed(2)}<${relaxedCurl.toFixed(2)}<${fistCurl.toFixed(2)}), strawMeta=${allStrawMeta}, idleY=${idleHeadY.toFixed(2)}m, lean=${(maxLeanDisplacement * 100).toFixed(1)}cm, recY=${recoveredHeadY.toFixed(2)}m, recErrZ=${(recoveredErrZ * 100).toFixed(1)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    dummy.dispose();
    matWood.dispose();
    matIron.dispose();
    fighter.dispose();
    physics.dispose();
  }

  // TEST AA — Physical Weapon Penetration, Blunt Exclusion, Embedded Drop & Axial Extraction
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    const eventBus = new EventBus();
    const particles = new ParticlePool(scene);
    const audio = new AudioEngine();
    const combat = new CombatSystem(physics, eventBus, particles, audio);
    createTestArenaFloor(physics);

    const matWood = new THREE.MeshStandardMaterial({ color: 0x6f4e37 });
    const matIron = new THREE.MeshStandardMaterial({ color: 0x888888 });
    let dummyHits = 0;
    const dummy = createArticulatedTrainingDummy(
      new THREE.Vector3(0, 0, -1.25),
      physics,
      scene,
      matWood,
      matWood,
      matIron,
      () => {
        dummyHits++;
      },
    );

    const fighter = new ActiveRagdoll(physics, scene, {
      name: 'PenTester',
      isPlayer: true,
      slotIndex: 0,
      spawnPos: new THREE.Vector3(0, 0, 0.05),
      facingYaw: 0,
      appearance: { tunicColor: 0x7a1c1c, metalTint: 0xcccccc, armorTier: 'heavy' },
    });

    // 1. Blunt mace strike must NOT embed
    const mace = new WeaponInstance(physics, scene, 'mace', new THREE.Vector3(0.3, 1.1, 0.05));
    fighter.armController.grabWeapon(physics, mace, 'right');
    const weapons = new Map<string, WeaponInstance>([[mace.id, mace]]);
    const fighters = new Map<string, ActiveRagdoll>([[fighter.id, fighter]]);

    for (let i = 0; i < 34; i++) {
      const th = makeIntent(0, -0.45, 0);
      th.arm.thrustActive = i >= 6;
      th.arm.weaponManipActive = true;
      th.arm.swingX = -0.14;
      th.arm.swingSpeed = 1.65;
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, th);
          dummy.updatePhysics(dt);
        },
        (dt) => {
          mace.updateKinematics(dt);
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
    }
    const maceDidNotEmbed = !mace.isEmbedded && combat.penetration.getActiveCount() === 0;

    // 2. Settle at clean melee thrust distance (~1.62m from dummy torso) in combat-ready stance, then thrust chest-high into straw
    fighter.armController.releaseWeapon(physics, 'right');
    weapons.delete(mace.id);
    mace.dispose(physics, scene);

    for (let i = 0; i < 28; i++) {
      const fPos = fighter.getPosition();
      const dtPos = dummy.torsoBody.translation();
      const dx = dtPos.x - fPos.x;
      const dz = dtPos.z - fPos.z;
      const dist = Math.hypot(dx, dz);
      const yawTo = Math.atan2(-dx, -dz);
      const inv = 1 / Math.max(0.01, dist);
      const scale = dist < 1.56 ? -0.58 : dist > 1.7 ? 0.58 : 0;
      const align = makeIntent(dx * inv * scale, dz * inv * scale, yawTo);
      align.arm.aimYaw = yawTo;
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, align);
          dummy.updatePhysics(dt);
        },
        (dt) => {
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
    }

    const fp = fighter.getPosition();
    const sword = new WeaponInstance(
      physics,
      scene,
      'longsword',
      new THREE.Vector3(fp.x + 0.25, 1.1, fp.z - 0.1),
    );
    fighter.armController.grabWeapon(physics, sword, 'right');
    weapons.set(sword.id, sword);

    for (let i = 0; i < 12; i++) {
      const ready = makeIntent(0, 0, 0);
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, ready);
          dummy.updatePhysics(dt);
        },
        (dt) => {
          sword.updateKinematics(dt);
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
    }

    let embeddedObserved = false;
    let embeddedMat = '';
    for (let i = 0; i < 65; i++) {
      const fPos = fighter.getPosition();
      const dtPos = dummy.torsoBody.translation();
      const dx = dtPos.x - fPos.x;
      const dz = dtPos.z - fPos.z;
      const dist = Math.max(0.01, Math.hypot(dx, dz));
      const yawTo = Math.atan2(-dx, -dz);
      const th = makeIntent((dx / dist) * 0.78, (dz / dist) * 0.78, yawTo);
      th.arm.aimYaw = yawTo;
      th.arm.thrustActive = true;
      th.arm.weaponManipActive = true;
      th.arm.swingX = 0.0;
      th.arm.swingY = -0.32;
      th.arm.swingSpeed = 1.95;
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, th);
          dummy.updatePhysics(dt);
        },
        (dt) => {
          sword.updateKinematics(dt);
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
      if (sword.isEmbedded) {
        embeddedObserved = true;
        embeddedMat = sword.embeddedMaterial ?? '';
        break;
      }
    }

    // Hold slightly to verify embedded joint stays valid
    for (let i = 0; i < 12; i++) {
      const hold = makeIntent(0, 0, 0);
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, hold);
          dummy.updatePhysics(dt);
        },
        (dt) => {
          sword.updateKinematics(dt);
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
    }
    const remainedEmbeddedBeforePull = sword.isEmbedded && combat.penetration.getActiveCount() === 1;

    // 3. Axial extraction: step back smoothly along entry line while pulling sword arm back
    let extractedCleanly = false;
    for (let i = 0; i < 75; i++) {
      const pull = makeIntent(0, 0.82, 0);
      pull.arm.weaponManipActive = true;
      pull.arm.swingX = 0.0;
      pull.arm.swingY = -0.3;
      pull.arm.swingSpeed = 1.4;
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, pull);
          dummy.updatePhysics(dt);
        },
        (dt) => {
          sword.updateKinematics(dt);
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
      if (!sword.isEmbedded && combat.penetration.getActiveCount() === 0) {
        extractedCleanly = true;
        break;
      }
    }
    const stillHeldAfterExtract = fighter.armController.rightWeapon === sword;

    // 4. Stabilize at clean thrust distance, re-thrust into straw torso, and drop while embedded
    for (let i = 0; i < 30; i++) {
      const fPos = fighter.getPosition();
      const dtPos = dummy.torsoBody.translation();
      const dx = dtPos.x - fPos.x;
      const dz = dtPos.z - fPos.z;
      const dist = Math.hypot(dx, dz);
      const yawTo = Math.atan2(-dx, -dz);
      const inv = 1 / Math.max(0.01, dist);
      const dirScale = dist < 1.56 ? -0.58 : dist > 1.7 ? 0.58 : 0;
      const align = makeIntent(dx * inv * dirScale, dz * inv * dirScale, yawTo);
      align.arm.aimYaw = yawTo;
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, align);
          dummy.updatePhysics(dt);
        },
        (dt) => {
          sword.updateKinematics(dt);
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
    }
    for (let i = 0; i < 65; i++) {
      const fPos = fighter.getPosition();
      const dtPos = dummy.torsoBody.translation();
      const dx = dtPos.x - fPos.x;
      const dz = dtPos.z - fPos.z;
      const dist = Math.max(0.01, Math.hypot(dx, dz));
      const yawTo = Math.atan2(-dx, -dz);
      const th = makeIntent((dx / dist) * 0.78, (dz / dist) * 0.78, yawTo);
      th.arm.aimYaw = yawTo;
      th.arm.thrustActive = true;
      th.arm.weaponManipActive = true;
      th.arm.swingX = 0.0;
      th.arm.swingY = -0.32;
      th.arm.swingSpeed = 1.95;
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, th);
          dummy.updatePhysics(dt);
        },
        (dt) => {
          sword.updateKinematics(dt);
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
      if (sword.isEmbedded) break;
    }
    const embeddedBeforeDrop = sword.isEmbedded;
    fighter.armController.releaseWeapon(physics, 'right');
    for (let i = 0; i < 18; i++) {
      physics.step(
        1 / 60,
        (dt) => {
          fighter.updatePhysics(dt, makeIntent(0, 0, 0));
          dummy.updatePhysics(dt);
        },
        (dt) => {
          sword.updateKinematics(dt);
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
    }
    const stayedEmbeddedDropped = sword.ownerId === null && sword.isEmbedded;

    combat.penetration.clearAll();
    const clearedCount = combat.penetration.getActiveCount();
    const passed =
      maceDidNotEmbed &&
      embeddedObserved &&
      embeddedMat === 'straw' &&
      remainedEmbeddedBeforePull &&
      extractedCleanly &&
      stillHeldAfterExtract &&
      embeddedBeforeDrop &&
      stayedEmbeddedDropped &&
      clearedCount === 0 &&
      dummyHits > 0 &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST AA — Physical Weapon Penetration, Blunt Exclusion, Embedded Drop & Axial Extraction',
      passed,
      details: `maceBlocked=${maceDidNotEmbed}, embedded=${embeddedObserved}(${embeddedMat}), held=${remainedEmbeddedBeforePull}, extracted=${extractedCleanly}, keptGrip=${stillHeldAfterExtract}, droppedEmbedded=${stayedEmbeddedDropped}, hits=${dummyHits}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    sword.dispose(physics, scene);
    dummy.dispose();
    matWood.dispose();
    matIron.dispose();
    fighter.dispose();
    particles.dispose();
    eventBus.clear();
    physics.dispose();
  }

  // TEST AB — Independent Dual-Hand Unarmed Control, Speed-Scaled Fist Impulse & Dummy/Fighter Combat
  {
    const t0 = performance.now();

    // 1. InputManager independent left & right touch channels when unarmed
    const input = new InputManager();
    input.setEnabled(true);
    input.updateSettings(DEFAULT_SETTINGS);
    input.setUnarmedMode(true);
    input.setMobileLeftHandActive(true);
    input.addTouchLeftHandDelta(-260, -110);
    input.setMobileWeaponActive(true);
    input.addTouchWeaponDelta(260, 110);

    let snap = input.consumeSnapshot(1 / 60);
    for (let i = 0; i < 14; i++) {
      snap = input.consumeSnapshot(1 / 60);
    }
    const independentInputOk =
      snap.leftSwingX < -0.35 &&
      snap.leftSwingY > 0.25 &&
      snap.swingX > 0.35 &&
      snap.swingY < -0.25;

    // 2. Physical dual-hand movement, speed-dependent punch impact & unarmed combat vs defender + dummy
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    const eventBus = new EventBus();
    const particles = new ParticlePool(scene);
    const audio = new AudioEngine();
    const combat = new CombatSystem(physics, eventBus, particles, audio);
    createTestArenaFloor(physics);

    const attacker = new ActiveRagdoll(physics, scene, {
      name: 'Brawler',
      isPlayer: true,
      slotIndex: 0,
      spawnPos: new THREE.Vector3(0, 0, 0.12),
      facingYaw: 0,
      appearance: { tunicColor: 0x7a1c1c, metalTint: 0xcccccc, armorTier: 'light' },
    });
    const defender = new ActiveRagdoll(physics, scene, {
      name: 'Opponent',
      isPlayer: false,
      slotIndex: 1,
      spawnPos: new THREE.Vector3(0, 0, -0.78),
      facingYaw: Math.PI,
      appearance: { tunicColor: 0x243b5e, metalTint: 0xcccccc, armorTier: 'light' },
    });

    const matWood = new THREE.MeshStandardMaterial({ color: 0x6f4e37 });
    const matIron = new THREE.MeshStandardMaterial({ color: 0x888888 });
    let dummyHits = 0;
    const dummy = createArticulatedTrainingDummy(
      new THREE.Vector3(0.7, 0, -0.85),
      physics,
      scene,
      matWood,
      matWood,
      matIron,
      () => {
        dummyHits++;
      },
    );

    const fighters = new Map<string, ActiveRagdoll>([
      [attacker.id, attacker],
      [defender.id, defender],
    ]);
    const weapons = new Map<string, WeaponInstance>();

    // Simultaneous different dual-hand poses check
    for (let i = 0; i < 30; i++) {
      const dualPose = makeIntent(0, 0, 0);
      dualPose.arm.weaponManipActive = true;
      dualPose.arm.swingX = 0.7;
      dualPose.arm.swingY = 0.65;
      dualPose.arm.leftManipActive = true;
      dualPose.arm.leftSwingX = -0.6;
      dualPose.arm.leftSwingY = -0.4;
      dualPose.arm.rightHandPose = 'fist';
      dualPose.arm.leftHandPose = 'fist';
      physics.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, dualPose);
          defender.updatePhysics(dt, makeIntent(0, 0, Math.PI));
          dummy.updatePhysics(dt);
        },
        (dt) => {
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
    }
    const rHandY = attacker.bodies.handR.translation().y;
    const lHandY = attacker.bodies.handL.translation().y;
    const dualHeightSpread = rHandY - lHandY;

    // Settle into gentle guard before measuring slow left hand drift vs fast left thrust punch peak speed
    for (let i = 0; i < 24; i++) {
      const settleSlow = makeIntent(0, 0, 0);
      settleSlow.arm.leftManipActive = true;
      settleSlow.arm.leftSwingX = -0.58;
      settleSlow.arm.leftSwingY = 0.12;
      settleSlow.arm.leftSwingSpeed = 0.1;
      settleSlow.arm.leftHandPose = 'fist';
      physics.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, settleSlow);
          defender.updatePhysics(dt, makeIntent(0, 0, Math.PI));
          dummy.updatePhysics(dt);
        },
        () => {},
      );
    }

    let slowPeakVel = 0;
    for (let i = 0; i < 16; i++) {
      const slow = makeIntent(0, 0, 0);
      slow.arm.leftManipActive = true;
      slow.arm.leftSwingX = THREE.MathUtils.lerp(-0.58, -0.35, i / 15);
      slow.arm.leftSwingY = 0.12;
      slow.arm.leftSwingSpeed = 0.12;
      slow.arm.leftHandPose = 'fist';
      physics.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, slow);
          defender.updatePhysics(dt, makeIntent(0, 0, Math.PI));
          dummy.updatePhysics(dt);
        },
        () => {},
      );
      const hv = attacker.bodies.handL.linvel();
      slowPeakVel = Math.max(slowPeakVel, Math.hypot(hv.x, hv.y, hv.z));
    }

    // Pull fists back slightly to boxer's guard windup, then throw fast alternating straight punches into defender
    for (let i = 0; i < 16; i++) {
      const wind = makeIntent(0, 0, 0);
      wind.arm.weaponManipActive = true;
      wind.arm.swingX = 0.78;
      wind.arm.swingY = 0.04;
      wind.arm.leftManipActive = true;
      wind.arm.leftSwingX = -0.78;
      wind.arm.leftSwingY = 0.04;
      wind.arm.rightHandPose = 'fist';
      wind.arm.leftHandPose = 'fist';
      physics.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, wind);
          defender.updatePhysics(dt, makeIntent(0, 0, Math.PI));
          dummy.updatePhysics(dt);
        },
        () => {},
      );
    }

    const defHpStart = defender.health;
    let fastPeakVel = 0;
    for (let i = 0; i < 42; i++) {
      const punch = makeIntent(0, -0.55, 0);
      punch.arm.weaponManipActive = true;
      punch.arm.thrustActive = i >= 16;
      punch.arm.swingX = i >= 16 ? -0.05 : 0.78;
      punch.arm.swingY = 0.2;
      punch.arm.swingSpeed = 1.85;
      punch.arm.leftManipActive = true;
      punch.arm.leftPunchActive = i < 24;
      punch.arm.leftThrustActive = i < 24;
      punch.arm.leftSwingX = i < 24 ? 0.06 : -0.45;
      punch.arm.leftSwingY = 0.22;
      punch.arm.leftSwingSpeed = 1.85;
      punch.arm.rightHandPose = 'fist';
      punch.arm.leftHandPose = 'fist';
      physics.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, punch);
          defender.updatePhysics(dt, makeIntent(0, 0, Math.PI));
          dummy.updatePhysics(dt);
        },
        (dt) => {
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
      const hv = attacker.bodies.handL.linvel();
      fastPeakVel = Math.max(fastPeakVel, Math.hypot(hv.x, hv.y, hv.z));
    }
    const dealtUnarmedDamage = defHpStart - defender.health;

    // Walk into punch range of straw dummy first, then throw fast right straight punch
    for (let i = 0; i < 52; i++) {
      const apNow = attacker.getPosition();
      const dxD = 0.7 - apNow.x;
      const dzD = -0.85 - apNow.z;
      const distD = Math.hypot(dxD, dzD);
      const yawToDummy = Math.atan2(-dxD, -dzD);
      const lenD = Math.max(0.01, distD);
      const inRange = distD < 0.72 || i >= 26;
      const moveFactor = distD > 0.56 ? 0.85 : 0.15;
      const dummyPunch = makeIntent((dxD / lenD) * moveFactor, (dzD / lenD) * moveFactor, yawToDummy);
      dummyPunch.arm.aimYaw = yawToDummy;
      dummyPunch.arm.weaponManipActive = true;
      dummyPunch.arm.thrustActive = inRange;
      dummyPunch.arm.swingX = inRange ? 0.0 : 0.72;
      dummyPunch.arm.swingY = 0.14;
      dummyPunch.arm.swingSpeed = 1.95;
      dummyPunch.arm.rightHandPose = 'fist';
      physics.step(
        1 / 60,
        (dt) => {
          attacker.updatePhysics(dt, dummyPunch);
          dummy.updatePhysics(dt);
        },
        (dt) => {
          dummy.update(dt);
          combat.step(dt, fighters, weapons, dummy.targets);
        },
      );
    }

    // Equipment transition check: grab longsword then release cleanly
    const sw = new WeaponInstance(physics, scene, 'longsword', new THREE.Vector3(0.3, 1.0, 0));
    attacker.armController.grabWeapon(physics, sw, 'right');
    const armedOk = attacker.armController.rightWeapon === sw;
    attacker.armController.releaseWeapon(physics, 'right');
    const backToUnarmedOk = attacker.armController.rightWeapon === null && attacker.armController.leftWeapon === null;

    const passed =
      independentInputOk &&
      dualHeightSpread > 0.18 &&
      fastPeakVel > slowPeakVel * 1.8 &&
      dealtUnarmedDamage > 0 &&
      dummyHits > 0 &&
      armedOk &&
      backToUnarmedOk &&
      attacker.getMaxJointSeparation() < 0.04 &&
      !hasAnyNonFinite(attacker);

    results.push({
      name: 'TEST AB — Independent Dual-Hand Unarmed Control, Fist Velocity Scaling & Combat Transitions',
      passed,
      details: `indepInput=${independentInputOk}, dualSpreadY=${(dualHeightSpread * 100).toFixed(1)}cm, slowVsFast=${slowPeakVel.toFixed(2)}/${fastPeakVel.toFixed(2)}m/s, fistDmg=${dealtUnarmedDamage}, dummyHits=${dummyHits}, equipCycle=${armedOk && backToUnarmedOk}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    sw.dispose(physics, scene);
    dummy.dispose();
    matWood.dispose();
    matIron.dispose();
    attacker.dispose();
    defender.dispose();
    particles.dispose();
    eventBus.clear();
    input.dispose();
    physics.dispose();
  }

  // TEST AC — Biomechanical Elbow Anti-Flip, Continuous 3D Workspace & Left/Right Symmetry
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createTestArenaFloor(physics);
    const { fighter } = createTestFighter(physics, scene, 0, false);

    let forwardElbowRearHandViolation = false;
    let upsideDownHingeViolation = false;
    let backwardFlexViolation = false;
    let maxElbowJump = 0;
    let maxJointErr = 0;
    const prevElbowL = new THREE.Vector3();
    const prevElbowR = new THREE.Vector3();
    let hasPrevElbows = false;

    const inspectElbows = () => {
      maxJointErr = Math.max(maxJointErr, fighter.getMaxJointSeparation());
      const cp = fighter.bodies.chest.translation();
      const cr = fighter.bodies.chest.rotation();
      const qChestInv = new THREE.Quaternion(cr.x, cr.y, cr.z, cr.w).invert();

      const checkSide = (side: 'L' | 'R') => {
        const uBody = side === 'R' ? fighter.bodies.upperArmR : fighter.bodies.upperArmL;
        const fBody = side === 'R' ? fighter.bodies.forearmR : fighter.bodies.forearmL;
        const hBody = side === 'R' ? fighter.bodies.handR : fighter.bodies.handL;
        const ur = uBody.rotation();
        const fr = fBody.rotation();
        const up = uBody.translation();
        const hp = hBody.translation();

        const qU = new THREE.Quaternion(ur.x, ur.y, ur.z, ur.w);
        const qF = new THREE.Quaternion(fr.x, fr.y, fr.z, fr.w);
        const elbowWorld = new THREE.Vector3(0, -0.15, 0).applyQuaternion(qU).add(new THREE.Vector3(up.x, up.y, up.z));
        const elbowLocal = elbowWorld.clone().sub(new THREE.Vector3(cp.x, cp.y, cp.z)).applyQuaternion(qChestInv);
        const handLocal = new THREE.Vector3(hp.x - cp.x, hp.y - cp.y, hp.z - cp.z).applyQuaternion(qChestInv);

        // Chest-local: -Z = forward, +Z = rear
        const handFwd = -handLocal.z;
        const elbowFwd = -elbowLocal.z;
        if (handFwd < 0.04 && elbowFwd > Math.max(0.08, handFwd + 0.14)) {
          forwardElbowRearHandViolation = true;
        }

        // Upper-arm local hinge axis (+X) projected into chest space must stay consistently oriented
        const uXChest = new THREE.Vector3(1, 0, 0).applyQuaternion(qU).applyQuaternion(qChestInv);
        if (side === 'R' && uXChest.y < -0.25) upsideDownHingeViolation = true;
        if (side === 'L' && uXChest.y > 0.25) upsideDownHingeViolation = true;

        // Physical elbow flexion angle must stay strictly within [12°, 150°] (never backward hyperextension)
        const uDown = new THREE.Vector3(0, -1, 0).applyQuaternion(qU);
        const fDown = new THREE.Vector3(0, -1, 0).applyQuaternion(qF);
        const flexRad = Math.acos(THREE.MathUtils.clamp(uDown.dot(fDown), -1, 1));
        if (flexRad < 0.15 || flexRad > 2.65) {
          backwardFlexViolation = true;
        }

        return elbowLocal;
      };

      const eR = checkSide('R');
      const eL = checkSide('L');
      if (hasPrevElbows) {
        maxElbowJump = Math.max(maxElbowJump, eR.distanceTo(prevElbowR), eL.distanceTo(prevElbowL));
      }
      prevElbowR.copy(eR);
      prevElbowL.copy(eL);
      hasPrevElbows = true;
    };

    // Sweep continuous 3D transitions across overhead <-> behind-shoulder <-> cross-chest <-> wrist rolls (unarmed, dual hands)
    const waypoints: Array<[number, number, number]> = [
      [0, 0, 0],
      [0, 1.0, 0],
      [0.95, 0.45, 0],
      [1.0, 0.0, 0],
      [1.0, -0.45, 0],
      [-0.9, 0.15, 0],
      [-0.9, 0.85, 0],
      [0, 0.15, -2.0],
      [0, 0.15, 2.0],
      [0, 0, 0],
    ];
    for (let w = 0; w < waypoints.length - 1; w++) {
      const [x0, y0, r0] = waypoints[w];
      const [x1, y1, r1] = waypoints[w + 1];
      const steps = Math.max(
        24,
        Math.ceil(Math.hypot(x1 - x0, y1 - y0, (r1 - r0) * 0.35) * 22),
      );
      for (let s = 1; s <= steps; s++) {
        const u = s / steps;
        const sx = THREE.MathUtils.lerp(x0, x1, u);
        const sy = THREE.MathUtils.lerp(y0, y1, u);
        const rl = THREE.MathUtils.lerp(r0, r1, u);
        const intent = makeIntent(0, 0, 0);
        intent.arm.weaponManipActive = true;
        intent.arm.swingX = sx;
        intent.arm.swingY = sy;
        intent.arm.weaponRoll = rl;
        intent.arm.leftManipActive = true;
        intent.arm.leftSwingX = -sx;
        intent.arm.leftSwingY = sy;
        intent.arm.leftWeaponRoll = -rl;
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), () => {});
        inspectElbows();
      }
    }

    // Repeat with longsword armed: continuous draw to behind-shoulder prep -> diagonal slash while walking
    const sword = new WeaponInstance(physics, scene, 'longsword', new THREE.Vector3(0.3, 1.0, 0));
    fighter.armController.grabWeapon(physics, sword, 'right');
    hasPrevElbows = false;
    for (let i = 0; i < 24; i++) {
      const u = (i + 1) / 24;
      const intent = makeIntent(0, -0.3, 0);
      intent.arm.weaponManipActive = true;
      intent.arm.swingX = u * 0.95;
      intent.arm.swingY = u * 0.55;
      intent.arm.weaponRoll = u * 0.8;
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), (dt) => sword.updateKinematics(dt));
      inspectElbows();
    }
    for (let i = 0; i < 60; i++) {
      const u = i / 59;
      const intent = makeIntent(0, -0.65, 0);
      intent.arm.weaponManipActive = true;
      intent.arm.swingX = THREE.MathUtils.lerp(0.95, -0.8, u);
      intent.arm.swingY = THREE.MathUtils.lerp(0.55, 0.15, u);
      intent.arm.weaponRoll = THREE.MathUtils.lerp(0.8, -0.8, u);
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), (dt) => sword.updateKinematics(dt));
      inspectElbows();
    }

    const passed =
      !forwardElbowRearHandViolation &&
      !upsideDownHingeViolation &&
      !backwardFlexViolation &&
      maxElbowJump < 0.08 &&
      maxJointErr < 0.03 &&
      !fighter.isKnockedDown &&
      !hasAnyNonFinite(fighter);

    results.push({
      name: 'TEST AC — Biomechanical Elbow Anti-Flip, 3D Workspace Continuity & Dual-Arm Symmetry',
      passed,
      details: `fwdElbowRearViolation=${forwardElbowRearHandViolation}, upsideDownHinge=${upsideDownHingeViolation}, backFlex=${backwardFlexViolation}, maxElbowJump=${(maxElbowJump * 100).toFixed(2)}cm, jointErr=${(maxJointErr * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    sword.dispose(physics, scene);
    fighter.dispose();
    physics.dispose();
  }

  // TEST AD — Free Training Unarmed Start, Reachable Equipment, Physical Approach-Pickup-Drop & Penetration Cleanup
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    const eventBus = new EventBus();
    const particles = new ParticlePool(scene);
    const audio = new AudioEngine();
    const combat = new CombatSystem(physics, eventBus, particles, audio);
    const input = new InputManager();
    input.setEnabled(true);
    input.updateSettings(DEFAULT_SETTINGS);

    const stubTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    const stubTextures = {
      stoneColor: stubTex,
      sandColor: stubTex,
      woodColor: stubTex,
      grassColor: stubTex,
    } as unknown as ArenaTextureSet;

    const arena = buildArena('free_training', physics, scene, stubTextures);
    const playerSpawn = new THREE.Vector3(0, 0, 0.75);
    const weapons = new Map<string, WeaponInstance>();
    let closestEquipmentDist = Infinity;
    let hasFreeTrainShield = false;
    let hasFreeTrainMelee = false;
    for (const r of arena.rackSpawns) {
      const w = new WeaponInstance(physics, scene, r.type, r.pos, r.quat);
      weapons.set(w.id, w);
      closestEquipmentDist = Math.min(closestEquipmentDist, r.pos.distanceTo(playerSpawn));
      if (w.spec.isShield) hasFreeTrainShield = true;
      else hasFreeTrainMelee = true;
    }

    const player = new ActiveRagdoll(physics, scene, {
      name: 'Trainee',
      isPlayer: true,
      slotIndex: 0,
      spawnPos: playerSpawn,
      facingYaw: 0,
      appearance: { tunicColor: 0x7a1c1c, metalTint: 0xcccccc, armorTier: 'heavy' },
    });
    const fighters = new Map([[player.id, player]]);

    // Free training spawns completely unarmed & InputManager starts in unarmed dual-hand mode
    const startsUnarmed =
      player.armController.rightWeapon === null && player.armController.leftWeapon === null;
    input.setUnarmedMode(startsUnarmed);
    input.setMobileLeftHandActive(true);
    input.addTouchLeftHandDelta(-140, 0);
    const unarmedSnap = input.consumeSnapshot(1 / 60);
    const unarmedDualWorks = unarmedSnap.leftManipActive && !player.armController.leftWeapon;

    // Walk toward the nearby right practice bench (2.25, 0, -0.5) where spare longsword & shield rest
    for (let i = 0; i < 65; i++) {
      const p = player.getPosition();
      const dx = 2.05 - p.x;
      const dz = -0.5 - p.z;
      const dist = Math.hypot(dx, dz);
      const yaw = Math.atan2(-dx, -dz);
      const walk = makeIntent(dist > 0.45 ? dx / Math.max(0.01, dist) : 0, dist > 0.45 ? dz / Math.max(0.01, dist) : 0, yaw);
      walk.arm.aimYaw = yaw;
      physics.step(
        1 / 60,
        (dt) => {
          player.updatePhysics(dt, walk);
          arena.updatePhysics?.(dt);
        },
        (dt) => {
          for (const w of weapons.values()) w.updateKinematics(dt);
          arena.update?.(dt);
          combat.step(dt, fighters, weapons, arena.dummies);
        },
      );
      if (dist <= 0.75) break;
    }

    // Physically grab nearest right weapon (sword) and left weapon (shield)
    const allW = Array.from(weapons.values());
    const pickedR = player.armController.findNearestGrabbableWeapon(allW, 'right', 1.65);
    const grabbedROk = pickedR ? player.armController.grabWeapon(physics, pickedR, 'right') : false;
    const pickedL = player.armController.findNearestGrabbableWeapon(allW, 'left', 1.65);
    const grabbedLOk = pickedL ? player.armController.grabWeapon(physics, pickedL, 'left') : false;

    const heldTypesOk =
      pickedR !== null && !pickedR.spec.isShield && pickedL !== null && pickedL.spec.isShield;

    for (let i = 0; i < 20; i++) {
      const hold = makeIntent(0, 0, 0);
      physics.step(
        1 / 60,
        (dt) => {
          player.updatePhysics(dt, hold);
          arena.updatePhysics?.(dt);
        },
        (dt) => {
          for (const w of weapons.values()) w.updateKinematics(dt);
          arena.update?.(dt);
        },
      );
    }

    // Physically drop both items back into arena -> verify zero held joints, items remain unowned in world
    const fwd = player.getForwardDir();
    player.armController.releaseWeapon(physics, 'right', fwd.clone().multiplyScalar(1.3));
    player.armController.releaseWeapon(physics, 'left', fwd.clone().multiplyScalar(1.2));
    for (let i = 0; i < 20; i++) {
      physics.step(
        1 / 60,
        (dt) => player.updatePhysics(dt, makeIntent(0, 0, 0)),
        (dt) => {
          for (const w of weapons.values()) w.updateKinematics(dt);
        },
      );
    }

    const droppedCleanly =
      player.armController.rightWeapon === null &&
      player.armController.leftWeapon === null &&
      pickedR !== null &&
      pickedR.ownerId === null &&
      pickedL !== null &&
      pickedL.ownerId === null;

    // Re-pick sword -> confirm clean pickup after drop + penetration clear
    const reGrabbedOk = pickedR
      ? (() => {
          combat.penetration.clearForWeapon(pickedR.id);
          return player.armController.grabWeapon(physics, pickedR, 'right');
        })()
      : false;

    const passed =
      startsUnarmed &&
      unarmedDualWorks &&
      hasFreeTrainMelee &&
      hasFreeTrainShield &&
      closestEquipmentDist < 3.0 &&
      grabbedROk &&
      grabbedLOk &&
      heldTypesOk &&
      droppedCleanly &&
      reGrabbedOk &&
      player.getMaxJointSeparation() < 0.04 &&
      !hasAnyNonFinite(player);

    results.push({
      name: 'TEST AD — Free Training Unarmed Start, Reachable Equipment, Pickup/Drop Cycle & Cleanup',
      passed,
      details: `unarmedStart=${startsUnarmed}, dualReady=${unarmedDualWorks}, closestGear=${closestEquipmentDist.toFixed(2)}m, grabbed=(R:${pickedR?.type ?? 'none'},L:${pickedL?.type ?? 'none'}), dropped=${droppedCleanly}, reGrab=${reGrabbedOk}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    player.dispose();
    for (const w of weapons.values()) w.dispose(physics, scene);
    arena.dispose();
    stubTex.dispose();
    particles.dispose();
    eventBus.clear();
    input.dispose();
    physics.dispose();
  }

  return results;
}



