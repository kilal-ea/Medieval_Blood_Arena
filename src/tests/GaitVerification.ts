import * as THREE from 'three';
import { loadRapier, RAPIER } from '../physics/RapierLoader';
import { CollisionBit, makeCollisionGroups, PhysicsWorld } from '../physics/PhysicsWorld';
import { ActiveRagdoll, type FighterControlIntent, type RecoveryStage } from '../humanoid/ActiveRagdoll';
import { WeaponInstance } from '../weapons/WeaponInstance';
import { ANATOMY_SPECS, BODY_PART_ORDER } from '../humanoid/AnatomySpec';
import { CONTROL_TUNING } from '../controls/ControlTuning';
import { decomposeSwingTwist, getTwistAngleRad } from '../physics/JointControllers';

export interface GaitTestCaseResult {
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

function createFlatFloor(physics: PhysicsWorld): void {
  const floorBody = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
  );
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(60, 0.5, 60)
      .setFriction(0.95)
      .setRestitution(0.05)
      .setCollisionGroups(makeCollisionGroups(CollisionBit.ENVIRONMENT, 0xffff)),
    floorBody,
  );
}

function createFighter(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  armorTier: 'light' | 'medium' | 'heavy' = 'heavy',
  equipWeapons = false,
  spawnPos = new THREE.Vector3(0, 0, 0),
  yaw = 0,
): { fighter: ActiveRagdoll; weapons: WeaponInstance[] } {
  const fighter = new ActiveRagdoll(physics, scene, {
    name: `GaitTester_${armorTier}`,
    isPlayer: true,
    slotIndex: 0,
    spawnPos,
    facingYaw: yaw,
    appearance: {
      tunicColor: 0x7f1d1d,
      metalTint: 0xc2c9d2,
      armorTier,
      bootStyle: armorTier === 'heavy' ? 'greaves' : armorTier === 'medium' ? 'fur' : 'leather',
    },
  });
  const weapons: WeaponInstance[] = [];
  if (equipWeapons) {
    const sword = new WeaponInstance(physics, scene, 'longsword', new THREE.Vector3(0.3, 1.0, 0));
    const shield = new WeaponInstance(physics, scene, 'shield', new THREE.Vector3(-0.3, 1.0, 0));
    fighter.armController.grabWeapon(physics, sword, 'right');
    fighter.armController.grabWeapon(physics, shield, 'left');
    weapons.push(sword, shield);
  }
  return { fighter, weapons };
}

function pearsonCorr(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const va = a[i] - ma;
    const vb = b[i] - mb;
    num += va * vb;
    da += va * va;
    db += vb * vb;
  }
  const denom = Math.sqrt(da * db);
  return denom > 1e-8 ? num / denom : 0;
}

const _qP = new THREE.Quaternion();
const _qC = new THREE.Quaternion();
const _qRel = new THREE.Quaternion();
const _qSw = new THREE.Quaternion();
const _qTw = new THREE.Quaternion();
const _xAxis = new THREE.Vector3(1, 0, 0);
const _eul = new THREE.Euler(0, 0, 0, 'YXZ');

function measureHingeAngleX(parent: RAPIER.RigidBody, child: RAPIER.RigidBody): number {
  const pr = parent.rotation();
  const cr = child.rotation();
  _qP.set(pr.x, pr.y, pr.z, pr.w).normalize();
  _qC.set(cr.x, cr.y, cr.z, cr.w).normalize();
  _qRel.copy(_qP).invert().multiply(_qC).normalize();
  decomposeSwingTwist(_qRel, _xAxis, _qSw, _qTw);
  return getTwistAngleRad(_qTw, _xAxis);
}

function getBodyPitchYawRoll(body: RAPIER.RigidBody): { pitch: number; yaw: number; roll: number } {
  const r = body.rotation();
  _qP.set(r.x, r.y, r.z, r.w).normalize();
  _eul.setFromQuaternion(_qP, 'YXZ');
  return { pitch: _eul.x, yaw: _eul.y, roll: _eul.z };
}

export async function runGaitVerificationSuite(): Promise<GaitTestCaseResult[]> {
  const results: GaitTestCaseResult[] = [];
  await loadRapier();

  // G1 — Grounded Stance Foot Anti-Sliding
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createFlatFloor(physics);
    const { fighter, weapons } = createFighter(physics, scene, 'heavy', false);
    const intent = makeIntent(0, -1, 0);

    let maxStanceSlideL = 0;
    let maxStanceSlideR = 0;
    let anchorLX: number | null = null;
    let anchorLZ: number | null = null;
    let anchorRX: number | null = null;
    let anchorRZ: number | null = null;
    let stanceSamples = 0;

    for (let i = 0; i < 180; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), () => {});
      if (i < 45) continue;

      const fL = fighter.bodyState.footL;
      const pL = fighter.bodies.footL.translation();
      if ((fighter.footPhaseL === 'mid_stance' || fighter.footPhaseL === 'weight_acceptance') && fL.colliderContact) {
        if (anchorLX === null || anchorLZ === null) {
          anchorLX = pL.x;
          anchorLZ = pL.z;
        } else {
          maxStanceSlideL = Math.max(maxStanceSlideL, Math.hypot(pL.x - anchorLX, pL.z - anchorLZ));
        }
        stanceSamples++;
      } else {
        anchorLX = null;
        anchorLZ = null;
      }

      const fR = fighter.bodyState.footR;
      const pR = fighter.bodies.footR.translation();
      if ((fighter.footPhaseR === 'mid_stance' || fighter.footPhaseR === 'weight_acceptance') && fR.colliderContact) {
        if (anchorRX === null || anchorRZ === null) {
          anchorRX = pR.x;
          anchorRZ = pR.z;
        } else {
          maxStanceSlideR = Math.max(maxStanceSlideR, Math.hypot(pR.x - anchorRX, pR.z - anchorRZ));
        }
        stanceSamples++;
      } else {
        anchorRX = null;
        anchorRZ = null;
      }
    }

    const maxSlide = Math.max(maxStanceSlideL, maxStanceSlideR);
    const passed = !fighter.isKnockedDown && stanceSamples >= 20 && maxSlide < 0.035;
    results.push({
      name: 'G1 — Grounded Stance Foot Anti-Sliding',
      passed,
      details: `stanceSamples=${stanceSamples}, maxSlideL=${(maxStanceSlideL * 100).toFixed(2)}cm, maxSlideR=${(maxStanceSlideR * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // G2 — Swing Foot Ground Clearance
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createFlatFloor(physics);
    const { fighter } = createFighter(physics, scene, 'medium', false);
    const intent = makeIntent(0, -1, 0);

    let peakClearL = 0;
    let peakClearR = 0;
    for (let i = 0; i < 160; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), () => {});
      if (i < 25) continue;
      if (fighter.footPhaseL === 'swing') {
        peakClearL = Math.max(peakClearL, fighter.bodyState.footL.heightAboveGround);
      }
      if (fighter.footPhaseR === 'swing') {
        peakClearR = Math.max(peakClearR, fighter.bodyState.footR.heightAboveGround);
      }
    }

    const passed = !fighter.isKnockedDown && peakClearL >= 0.04 && peakClearR >= 0.04;
    results.push({
      name: 'G2 — Swing Foot Ground Clearance (>= 4.0cm)',
      passed,
      details: `peakClearL=${(peakClearL * 100).toFixed(2)}cm, peakClearR=${(peakClearR * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    physics.dispose();
  }

  // G3 — Speed-Coupled Stride Length & Step Frequency Scaling (Walk vs Run)
  {
    const t0 = performance.now();
    const measureSpeed = (moveMag: number) => {
      const scene = new THREE.Scene();
      const physics = new PhysicsWorld(60, 1);
      createFlatFloor(physics);
      const { fighter } = createFighter(physics, scene, 'light', false);
      const intent = makeIntent(0, -moveMag, 0);

      let prevSign = 0;
      let crossings = 0;
      let startZ = 0;
      for (let i = 0; i < 240; i++) {
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), () => {});
        if (i === 60) startZ = fighter.getPosition().z;
        if (i >= 60) {
          const dz = fighter.bodies.footL.translation().z - fighter.bodies.footR.translation().z;
          const sign = dz >= 0 ? 1 : -1;
          if (prevSign !== 0 && sign !== prevSign) crossings++;
          prevSign = sign;
        }
      }
      const dist = startZ - fighter.getPosition().z;
      const durationSec = 180 / 60;
      const speed = dist / durationSec;
      const stepFreq = crossings / 2 / durationSec;
      const strideLen = stepFreq > 0.1 ? speed / stepFreq : 0;
      fighter.dispose();
      physics.dispose();
      return { speed, stepFreq, strideLen, crossings };
    };

    const walk = measureSpeed(0.28);
    const run = measureSpeed(1.0);
    const passed =
      walk.crossings >= 4 &&
      run.crossings >= 6 &&
      run.speed > walk.speed * 1.45 &&
      run.stepFreq > walk.stepFreq &&
      run.strideLen > walk.strideLen;

    results.push({
      name: 'G3 — Speed-Coupled Stride Length & Step Frequency Scaling',
      passed,
      details: `walk=(${walk.speed.toFixed(2)}m/s, ${walk.stepFreq.toFixed(2)}Hz, ${walk.strideLen.toFixed(2)}m), run=(${run.speed.toFixed(2)}m/s, ${run.stepFreq.toFixed(2)}Hz, ${run.strideLen.toFixed(2)}m)`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // G4 — Natural Knee Flexion During Swing/Landing & Zero Hyperextension
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createFlatFloor(physics);
    const { fighter } = createFighter(physics, scene, 'heavy', false);
    const intent = makeIntent(0, -1, 0);

    let minKneeL = 0;
    let maxKneeL = -2;
    let minKneeR = 0;
    let maxKneeR = -2;
    for (let i = 0; i < 180; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), () => {});
      if (i < 30) continue;
      const kL = measureHingeAngleX(fighter.bodies.thighL, fighter.bodies.lowerLegL);
      const kR = measureHingeAngleX(fighter.bodies.thighR, fighter.bodies.lowerLegR);
      minKneeL = Math.min(minKneeL, kL);
      maxKneeL = Math.max(maxKneeL, kL);
      minKneeR = Math.min(minKneeR, kR);
      maxKneeR = Math.max(maxKneeR, kR);
    }

    const peakFlexL = -minKneeL;
    const peakFlexR = -minKneeR;
    const passed =
      peakFlexL > 0.50 &&
      peakFlexR > 0.50 &&
      maxKneeL <= 0.08 &&
      maxKneeR <= 0.08;
    results.push({
      name: 'G4 — Natural Swing Knee Flexion & Zero Hyperextension',
      passed,
      details: `flexL=${peakFlexL.toFixed(3)}rad, flexR=${peakFlexR.toFixed(3)}rad, maxExt=(${maxKneeL.toFixed(3)},${maxKneeR.toFixed(3)})rad`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    physics.dispose();
  }

  // G5 — Ankle Articulation Within Anatomical Limits
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createFlatFloor(physics);
    const { fighter } = createFighter(physics, scene, 'medium', false);
    const intent = makeIntent(0, -0.7, 0);

    let minAnk = 10;
    let maxAnk = -10;
    for (let i = 0; i < 180; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), () => {});
      if (i < 25) continue;
      const aL = measureHingeAngleX(fighter.bodies.lowerLegL, fighter.bodies.footL);
      const aR = measureHingeAngleX(fighter.bodies.lowerLegR, fighter.bodies.footR);
      minAnk = Math.min(minAnk, aL, aR);
      maxAnk = Math.max(maxAnk, aL, aR);
    }

    const span = maxAnk - minAnk;
    const passed = span > 0.14 && minAnk >= -0.70 && maxAnk <= 0.70;
    results.push({
      name: 'G5 — Ankle Articulation & Anatomical Limit Compliance',
      passed,
      details: `range=[${minAnk.toFixed(3)}..${maxAnk.toFixed(3)}]rad, span=${span.toFixed(3)}rad`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    physics.dispose();
  }

  // G6 — Contralateral Arm-Leg Correlation During Unarmed Locomotion
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createFlatFloor(physics);
    const { fighter } = createFighter(physics, scene, 'light', false);
    const intent = makeIntent(0, -1, 0);

    const footLFwd: number[] = [];
    const handRFwd: number[] = [];
    const handLFwd: number[] = [];

    for (let i = 0; i < 200; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, intent), () => {});
      if (i < 50) continue;
      const pZ = fighter.bodies.pelvis.translation().z;
      const cZ = fighter.bodies.chest.translation().z;
      // Forward = -Z
      footLFwd.push(pZ - fighter.bodies.footL.translation().z);
      handRFwd.push(cZ - fighter.bodies.handR.translation().z);
      handLFwd.push(cZ - fighter.bodies.handL.translation().z);
    }

    const corrContra = pearsonCorr(footLFwd, handRFwd);
    const corrIpsi = pearsonCorr(footLFwd, handLFwd);
    const passed = corrContra > 0.45 && corrIpsi < -0.45;
    results.push({
      name: 'G6 — Contralateral Arm-Leg Gait Swing Correlation',
      passed,
      details: `corr(footL,handR)=${corrContra.toFixed(3)}, corr(footL,handL)=${corrIpsi.toFixed(3)}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    physics.dispose();
  }

  // G7 — Pelvis/Chest Counter-Rotation, Pelvic Obliquity & Accel/Braking Pitch
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createFlatFloor(physics);
    const { fighter } = createFighter(physics, scene, 'medium', false);

    const walkIntent = makeIntent(0, -1, 0);
    const pelvisYaws: number[] = [];
    const chestYaws: number[] = [];
    let minPelvisRoll = 10;
    let maxPelvisRoll = -10;
    let accelChestPitchSum = 0;
    let accelCount = 0;

    for (let i = 0; i < 180; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, walkIntent), () => {});
      const pE = getBodyPitchYawRoll(fighter.bodies.pelvis);
      const cE = getBodyPitchYawRoll(fighter.bodies.chest);
      if (i >= 10 && i <= 35) {
        accelChestPitchSum += cE.pitch;
        accelCount++;
      }
      if (i >= 50) {
        pelvisYaws.push(pE.yaw);
        chestYaws.push(cE.yaw);
        minPelvisRoll = Math.min(minPelvisRoll, pE.roll);
        maxPelvisRoll = Math.max(maxPelvisRoll, pE.roll);
      }
    }

    // Release keys -> braking pitch during 'stopping'
    const stopIntent = makeIntent(0, 0, 0);
    let maxBrakingPitch = -10;
    for (let i = 0; i < 40; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, stopIntent), () => {});
      if (fighter.gaitState === 'stopping' || i < 18) {
        maxBrakingPitch = Math.max(maxBrakingPitch, getBodyPitchYawRoll(fighter.bodies.chest).pitch);
      }
    }

    const counterYawCorr = pearsonCorr(pelvisYaws, chestYaws);
    const rollSpan = maxPelvisRoll - minPelvisRoll;
    const accelMeanPitch = accelChestPitchSum / Math.max(1, accelCount);
    const passed =
      counterYawCorr < -0.3 &&
      rollSpan > 0.015 &&
      accelMeanPitch < -0.02 &&
      maxBrakingPitch > accelMeanPitch + 0.025;

    results.push({
      name: 'G7 — Pelvis/Chest Counter-Rotation, Obliquity & Accel/Braking Pitch',
      passed,
      details: `counterYawCorr=${counterYawCorr.toFixed(3)}, rollSpan=${rollSpan.toFixed(4)}rad, accelPitch=${accelMeanPitch.toFixed(3)}rad, brakePitch=${maxBrakingPitch.toFixed(3)}rad`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    physics.dispose();
  }

  // G8 — Continuous Idle Breathing & Lateral Weight-Shift Oscillation
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createFlatFloor(physics);
    const { fighter } = createFighter(physics, scene, 'light', false);
    const idle = makeIntent(0, 0, 0);

    let minChestPitch = 10;
    let maxChestPitch = -10;
    let minPelvisRoll = 10;
    let maxPelvisRoll = -10;
    let maxDrift = 0;

    for (let i = 0; i < 300; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idle), () => {});
      if (i < 45) continue;
      const p = fighter.getPosition();
      maxDrift = Math.max(maxDrift, Math.hypot(p.x, p.z));
      const cE = getBodyPitchYawRoll(fighter.bodies.chest);
      const pE = getBodyPitchYawRoll(fighter.bodies.pelvis);
      minChestPitch = Math.min(minChestPitch, cE.pitch);
      maxChestPitch = Math.max(maxChestPitch, cE.pitch);
      minPelvisRoll = Math.min(minPelvisRoll, pE.roll);
      maxPelvisRoll = Math.max(maxPelvisRoll, pE.roll);
    }

    const breathSpan = maxChestPitch - minChestPitch;
    const shiftSpan = maxPelvisRoll - minPelvisRoll;
    const passed =
      !fighter.isKnockedDown &&
      maxDrift < 0.06 &&
      breathSpan > 0.008 &&
      shiftSpan > 0.008;

    results.push({
      name: 'G8 — Continuous Idle Breathing & Weight-Shift Oscillation',
      passed,
      details: `breathSpan=${breathSpan.toFixed(4)}rad, shiftSpan=${shiftSpan.toFixed(4)}rad, maxDrift=${maxDrift.toFixed(4)}m`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    physics.dispose();
  }

  // G9 — Turning-With-Stepping (90° and 180° In-Place Turns)
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createFlatFloor(physics);
    const { fighter, weapons } = createFighter(physics, scene, 'heavy', true);

    let sawTurningState = false;
    let maxLiftL = 0;
    let maxLiftR = 0;
    let maxFricDiff = 0;

    // 90° turn
    const turn90 = makeIntent(0, 0, Math.PI * 0.5);
    for (let i = 0; i < 75; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, turn90), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      if (fighter.gaitState === 'turning') sawTurningState = true;
      maxLiftL = Math.max(maxLiftL, fighter.bodyState.footL.heightAboveGround);
      maxLiftR = Math.max(maxLiftR, fighter.bodyState.footR.heightAboveGround);
      maxFricDiff = Math.max(maxFricDiff, Math.abs(fighter.colliders.footL.friction() - fighter.colliders.footR.friction()));
    }
    const yawAfter90 = fighter.getFacingYaw();
    const err90 = Math.abs(Math.atan2(Math.sin(yawAfter90 - Math.PI * 0.5), Math.cos(yawAfter90 - Math.PI * 0.5)));

    // 180° turn
    const turn180 = makeIntent(0, 0, -Math.PI * 0.5);
    for (let i = 0; i < 95; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, turn180), (dt) => weapons.forEach((w) => w.updateKinematics(dt)));
      if (fighter.gaitState === 'turning') sawTurningState = true;
      maxLiftL = Math.max(maxLiftL, fighter.bodyState.footL.heightAboveGround);
      maxLiftR = Math.max(maxLiftR, fighter.bodyState.footR.heightAboveGround);
      maxFricDiff = Math.max(maxFricDiff, Math.abs(fighter.colliders.footL.friction() - fighter.colliders.footR.friction()));
    }
    const yawAfter180 = fighter.getFacingYaw();
    const err180 = Math.abs(Math.atan2(Math.sin(yawAfter180 - (-Math.PI * 0.5)), Math.cos(yawAfter180 - (-Math.PI * 0.5))));

    const passed =
      !fighter.isKnockedDown &&
      sawTurningState &&
      maxLiftL > 0.025 &&
      maxLiftR > 0.025 &&
      maxFricDiff > 0.05 &&
      err90 < 0.25 &&
      err180 < 0.25;

    results.push({
      name: 'G9 — Turning-With-Stepping (90° & 180° In-Place Turns)',
      passed,
      details: `turningState=${sawTurningState}, lift=(${(maxLiftL * 100).toFixed(1)},${(maxLiftR * 100).toFixed(1)})cm, fricDiff=${maxFricDiff.toFixed(2)}, err=(${err90.toFixed(3)},${err180.toFixed(3)})rad`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    weapons.forEach((w) => w.dispose(physics, scene));
    physics.dispose();
  }

  // G10 — Capture-Point Push Recovery Stepping & Severe Push Knockdown
  {
    const t0 = performance.now();
    // Part A: Moderate push -> staggering recovery step, stays upright
    const sc1 = new THREE.Scene();
    const pw1 = new PhysicsWorld(60, 1);
    createFlatFloor(pw1);
    const { fighter: f1 } = createFighter(pw1, sc1, 'heavy', false);
    const idle = makeIntent(0, 0, 0);
    for (let i = 0; i < 25; i++) pw1.step(1 / 60, (dt) => f1.updatePhysics(dt, idle), () => {});

    f1.applyDamage(12, 0.35, 'chest', new THREE.Vector3(38, 1.5, 0));
    let sawStagger = false;
    let peakCapStepDisp = 0;
    for (let i = 0; i < 150; i++) {
      pw1.step(1 / 60, (dt) => f1.updatePhysics(dt, idle), () => {});
      if (f1.gaitState === 'staggering') sawStagger = true;
      peakCapStepDisp = Math.max(peakCapStepDisp, Math.abs(f1.getPosition().x));
    }
    const stayedUprightMod = !f1.isKnockedDown && f1.getPosition().y > 0.80 && peakCapStepDisp > 0.12;
    f1.dispose();
    pw1.dispose();

    // Part B: Heavy blow -> physical knockdown
    const sc2 = new THREE.Scene();
    const pw2 = new PhysicsWorld(60, 1);
    createFlatFloor(pw2);
    const { fighter: f2 } = createFighter(pw2, sc2, 'heavy', false);
    for (let i = 0; i < 20; i++) pw2.step(1 / 60, (dt) => f2.updatePhysics(dt, idle), () => {});
    f2.applyDamage(24, 0.90, 'chest', new THREE.Vector3(55, 2.0, 0));
    for (let i = 0; i < 30; i++) pw2.step(1 / 60, (dt) => f2.updatePhysics(dt, idle), () => {});
    const severeKnockedDown = f2.isKnockedDown;
    f2.dispose();
    pw2.dispose();

    const passed = sawStagger && stayedUprightMod && severeKnockedDown;
    results.push({
      name: 'G10 — Capture-Point Recovery Stepping & Severe Push Knockdown',
      passed,
      details: `stagger=${sawStagger}, uprightMod=${stayedUprightMod}(disp=${peakCapStepDisp.toFixed(2)}m), severeKD=${severeKnockedDown}`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // G11 — Multi-Stage Physical Knockdown Get-Up (No Teleporting)
  {
    const t0 = performance.now();
    const scene = new THREE.Scene();
    const physics = new PhysicsWorld(60, 1);
    createFlatFloor(physics);
    const { fighter } = createFighter(physics, scene, 'heavy', false);

    fighter.applyDamage(20, 0.95, 'chest', new THREE.Vector3(26, 2, 0));
    const idle = makeIntent(0, 0, 0);
    const seenStages: RecoveryStage[] = [];
    let maxStepDeltaY = 0;
    let prevY = fighter.getPosition().y;

    for (let i = 0; i < 260; i++) {
      physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idle), () => {});
      const st = fighter.recoveryStage;
      if (seenStages[seenStages.length - 1] !== st) seenStages.push(st);
      const currY = fighter.getPosition().y;
      maxStepDeltaY = Math.max(maxStepDeltaY, Math.abs(currY - prevY));
      prevY = currY;
    }

    const sawDown = seenStages.includes('down');
    const sawMid =
      seenStages.includes('roll_orient') ||
      seenStages.includes('brace_crawl') ||
      seenStages.includes('foot_plant');
    const sawStand = seenStages.includes('stand_up');
    const endedRecovered = !fighter.isKnockedDown && fighter.recoveryStage === 'none' && fighter.getPosition().y > 0.78;

    const passed = sawDown && sawMid && sawStand && endedRecovered && maxStepDeltaY < 0.08;
    results.push({
      name: 'G11 — Multi-Stage Physical Knockdown Get-Up',
      passed,
      details: `stages=[${seenStages.join('->')}], finalY=${fighter.getPosition().y.toFixed(3)}m, maxStepDY=${maxStepDeltaY.toFixed(4)}m`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });

    fighter.dispose();
    physics.dispose();
  }

  // G12 — Ramp (12°) & 0.14m Step-Up Climbing via BodyState Terrain Sensing
  {
    const t0 = performance.now();
    const envGroups = makeCollisionGroups(CollisionBit.ENVIRONMENT, 0xffff);

    // Part A: 12° upward ramp along -Z starting at z = -1.2
    const sc1 = new THREE.Scene();
    const pw1 = new PhysicsWorld(60, 1);
    createFlatFloor(pw1);
    const slopeRad = THREE.MathUtils.degToRad(12);
    const rampBody = pw1.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(0, Math.sin(slopeRad) * 3.0 - 0.1, -1.2 - Math.cos(slopeRad) * 3.0)
        .setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slopeRad)),
    );
    pw1.world.createCollider(
      RAPIER.ColliderDesc.cuboid(3.0, 0.1, 3.0).setFriction(0.95).setCollisionGroups(envGroups),
      rampBody,
    );
    const { fighter: fRamp } = createFighter(pw1, sc1, 'medium', false);
    const walkFwd = makeIntent(0, -1, 0);
    let sawSlopedNormal = false;
    let peakRampY = 0;
    for (let i = 0; i < 160; i++) {
      pw1.step(1 / 60, (dt) => fRamp.updatePhysics(dt, walkFwd), () => {});
      if (fRamp.bodyState.footL.groundNormal.y < 0.99 || fRamp.bodyState.footR.groundNormal.y < 0.99) {
        sawSlopedNormal = true;
      }
      peakRampY = Math.max(peakRampY, fRamp.getPosition().y);
    }
    const rampOk = sawSlopedNormal && peakRampY > 1.15 && !fRamp.isKnockedDown;
    fRamp.dispose();
    pw1.dispose();

    // Part B: 0.14m step platform at z <= -1.2
    const sc2 = new THREE.Scene();
    const pw2 = new PhysicsWorld(60, 1);
    createFlatFloor(pw2);
    const stepBody = pw2.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0.07, -3.2),
    );
    pw2.world.createCollider(
      RAPIER.ColliderDesc.cuboid(4.0, 0.07, 2.0).setFriction(0.95).setCollisionGroups(envGroups),
      stepBody,
    );
    const { fighter: fStep } = createFighter(pw2, sc2, 'light', false);
    let maxGroundY = 0;
    for (let i = 0; i < 140; i++) {
      pw2.step(1 / 60, (dt) => fStep.updatePhysics(dt, walkFwd), () => {});
      maxGroundY = Math.max(maxGroundY, fStep.bodyState.footL.groundY, fStep.bodyState.footR.groundY);
    }
    const stepEndY = fStep.getPosition().y;
    const stepOk = maxGroundY > 0.12 && stepEndY > 0.96 && !fStep.isKnockedDown;
    fStep.dispose();
    pw2.dispose();

    const passed = rampOk && stepOk;
    results.push({
      name: 'G12 — Ramp (12°) & 0.14m Step-Up Terrain Climbing',
      passed,
      details: `ramp=(normalTilt:${sawSlopedNormal}, peakPelvisY:${peakRampY.toFixed(2)}m), step=(groundY:${maxGroundY.toFixed(2)}m, endPelvisY:${stepEndY.toFixed(2)}m)`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // G13 — Visual-Physics Parity & Joint Alignment Across Light/Medium/Heavy Variants
  {
    const t0 = performance.now();
    const tiers: Array<'light' | 'medium' | 'heavy'> = ['light', 'medium', 'heavy'];
    let maxVisPhysErr = 0;
    let maxJointAnchorErr = 0;
    let allStanding = true;

    const _pQ = new THREE.Quaternion();
    const _cQ = new THREE.Quaternion();
    const _vA = new THREE.Vector3();
    const _vB = new THREE.Vector3();

    for (const tier of tiers) {
      const scene = new THREE.Scene();
      const physics = new PhysicsWorld(60, 1);
      createFlatFloor(physics);
      const { fighter } = createFighter(physics, scene, tier, false);

      const idle = makeIntent(0, 0, 0);
      const walk = makeIntent(0, -1, 0);
      for (let i = 0; i < 60; i++) {
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, idle), () => {});
      }
      for (let i = 0; i < 60; i++) {
        physics.step(1 / 60, (dt) => fighter.updatePhysics(dt, walk), () => {});
      }

      if (fighter.isKnockedDown) allStanding = false;

      // Check visual mesh vs rigid body transform parity across all 17 segments
      for (const partId of BODY_PART_ORDER) {
        const bp = fighter.bodies[partId].translation();
        const mp = fighter.meshes[partId].position;
        maxVisPhysErr = Math.max(maxVisPhysErr, Math.hypot(bp.x - mp.x, bp.y - mp.y, bp.z - mp.z));
      }

      // Check continuous shoulder, hip, knee, ankle visual group alignment
      for (const jointPart of ['upperArmL', 'upperArmR', 'thighL', 'thighR', 'lowerLegL', 'lowerLegR', 'footL', 'footR'] as const) {
        const spec = ANATOMY_SPECS[jointPart];
        if (!spec.parent || !spec.anchorParent || !spec.anchorChild) continue;
        const pMesh = fighter.meshes[spec.parent];
        const cMesh = fighter.meshes[jointPart];
        _pQ.copy(pMesh.quaternion);
        _cQ.copy(cMesh.quaternion);
        _vA.set(...spec.anchorParent).applyQuaternion(_pQ).add(pMesh.position);
        _vB.set(...spec.anchorChild).applyQuaternion(_cQ).add(cMesh.position);
        maxJointAnchorErr = Math.max(maxJointAnchorErr, _vA.distanceTo(_vB));
      }

      fighter.dispose();
      physics.dispose();
    }

    const passed = allStanding && maxVisPhysErr < 0.025 && maxJointAnchorErr < 0.025;
    results.push({
      name: 'G13 — Visual-Physics Parity & Limb Joint Alignment (Light/Med/Heavy)',
      passed,
      details: `standing=${allStanding}, maxVisPhysErr=${(maxVisPhysErr * 100).toFixed(2)}cm, maxLimbJointErr=${(maxJointAnchorErr * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // G14 — Max Run Speed (~4.15 m/s) & 30/60/120fps + 90Hz/2sub Determinism
  {
    const t0 = performance.now();
    const configs: Array<{ label: string; frameDt: number; frames: number; hz: 60 | 90; sub: 1 | 2 }> = [
      { label: '30fps(60/1)', frameDt: 1 / 30, frames: 90, hz: 60, sub: 1 },
      { label: '60fps(60/1)', frameDt: 1 / 60, frames: 180, hz: 60, sub: 1 },
      { label: '120fps(60/1)', frameDt: 1 / 120, frames: 360, hz: 60, sub: 1 },
      { label: '60fps(90/2)', frameDt: 1 / 60, frames: 180, hz: 90, sub: 2 },
    ];

    const dists: number[] = [];
    const speeds: number[] = [];
    let maxSep = 0;
    let allOk = true;

    for (const cfg of configs) {
      const scene = new THREE.Scene();
      const physics = new PhysicsWorld(cfg.hz, cfg.sub);
      createFlatFloor(physics);
      const { fighter } = createFighter(physics, scene, 'heavy', false);
      const runIntent = makeIntent(0, -1, 0);

      for (let i = 0; i < cfg.frames; i++) {
        physics.step(cfg.frameDt, (dt) => fighter.updatePhysics(dt, runIntent), () => {});
        maxSep = Math.max(maxSep, fighter.getMaxJointSeparation());
      }
      const p = fighter.getPosition();
      const v = fighter.bodies.pelvis.linvel();
      const spd = Math.hypot(v.x, v.z);
      dists.push(-p.z);
      speeds.push(spd);
      if (fighter.isKnockedDown) allOk = false;

      fighter.dispose();
      physics.dispose();
    }

    const spread = Math.max(...dists) - Math.min(...dists);
    const meanSpeed = speeds.reduce((a, b) => a + b, 0) / speeds.length;
    const targetSpeed = CONTROL_TUNING.locomotion.runSpeed;
    const passed =
      allOk &&
      meanSpeed >= targetSpeed * 0.88 &&
      meanSpeed <= targetSpeed * 1.1 &&
      spread < 0.22 &&
      maxSep < 0.04;

    results.push({
      name: 'G14 — Max Run Speed (~4.15 m/s) & Multi-Rate Gait Determinism',
      passed,
      details: `meanEndSpd=${meanSpeed.toFixed(2)}m/s(target=${targetSpeed}), dists=[${dists.map((d) => d.toFixed(2)).join('/')}]m, spread=${spread.toFixed(3)}m, maxSep=${(maxSep * 100).toFixed(2)}cm`,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  return results;
}
