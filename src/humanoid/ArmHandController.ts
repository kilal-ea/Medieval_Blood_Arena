import * as THREE from 'three';
import { RAPIER } from '../physics/RapierLoader';
import {
  applyInternalPositionSpring,
  applyOrientationPDTorque,
  softClampBodyAngularVelocity,
} from '../physics/JointControllers';
import { CONTROL_TUNING } from '../controls/ControlTuning';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { BodyPartId, HandPose, HandSide } from '../core/types';
import type { WeaponInstance } from '../weapons/WeaponInstance';

export interface ArmControlInput {
  aimYaw: number;
  aimPitch: number;
  /** Desired right weapon/hand horizontal cursor (-1..1) */
  swingX: number;
  /** Desired right weapon/hand vertical cursor (-1..1) */
  swingY: number;
  attackHeld: boolean;
  defendHeld: boolean;
  thrustActive: boolean;
  leftPunchActive: boolean;
  /** Optional direct weapon blade roll offset (rad, -PI..PI) */
  weaponRoll?: number;
  /** Optional direct weapon tip pitch offset (rad, -1..1) */
  weaponPitchOffset?: number;
  /** True when player is actively positioning/rotating right weapon/hand */
  weaponManipActive?: boolean;
  /** Instantaneous normalized right sweep speed (0..1+) for dynamic cut gain & edge-lead */
  swingSpeed?: number;
  /** Optional guard angle steer X (-1..1) */
  guardX?: number;
  /** Optional guard angle steer Y (-1..1) */
  guardY?: number;
  /** Independent unarmed left-hand horizontal cursor (-1..1) */
  leftSwingX?: number;
  /** Independent unarmed left-hand vertical cursor (-1..1) */
  leftSwingY?: number;
  /** Instantaneous normalized left-hand sweep speed (0..1+) */
  leftSwingSpeed?: number;
  /** Independent left-hand wrist roll offset (rad) */
  leftWeaponRoll?: number;
  /** Independent left-hand pitch offset (rad) */
  leftWeaponPitchOffset?: number;
  /** True when player is actively positioning/rotating left hand */
  leftManipActive?: boolean;
  /** True when left hand strike / thrust is held */
  leftThrustActive?: boolean;
  /** Visual pose override for left fingers/thumb */
  leftHandPose?: HandPose;
  /** Visual pose override for right fingers/thumb */
  rightHandPose?: HandPose;
  /** True when both unarmed hands are controlled simultaneously */
  dualHandActive?: boolean;
}

export interface GaitArmContext {
  walkPhase: number;
  strideBlend: number;
  moveSpeedRatio: number;
  idleBreath?: number;
  recoveryBrace?: number;
}

export interface ArmSegments {
  chest: RAPIER.RigidBody;
  upperArmL: RAPIER.RigidBody;
  forearmL: RAPIER.RigidBody;
  handL: RAPIER.RigidBody;
  upperArmR: RAPIER.RigidBody;
  forearmR: RAPIER.RigidBody;
  handR: RAPIER.RigidBody;
  fingersL?: THREE.Group;
  fingersR?: THREE.Group;
  thumbL?: THREE.Mesh;
  thumbR?: THREE.Mesh;
}

const _chestPos = new THREE.Vector3();
const _chestQuat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();
const _rawLocalPos = new THREE.Vector3();
const _rawLocalDir = new THREE.Vector3();
const _rawTargetPos = new THREE.Vector3();
const _clampedTargetPos = new THREE.Vector3();
const _shoulderPos = new THREE.Vector3();
const _elbowPos = new THREE.Vector3();
const _poleVec = new THREE.Vector3();
const _dVec = new THREE.Vector3();
const _dHat = new THREE.Vector3();
const _bendOut = new THREE.Vector3();
const _uHat = new THREE.Vector3();
const _vHat = new THREE.Vector3();
const _hingeAxis = new THREE.Vector3();
const _basisX = new THREE.Vector3();
const _basisY = new THREE.Vector3();
const _basisZ = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();

const _upperTargetQuat = new THREE.Quaternion();
const _foreTargetQuat = new THREE.Quaternion();
const _handTargetQuat = new THREE.Quaternion();
const _weaponWorldQuat = new THREE.Quaternion();
const _invLocalRot = new THREE.Quaternion();
const _weaponDir = new THREE.Vector3();
const _edgeBase = new THREE.Vector3();
const _upFlat = new THREE.Vector3();

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _wpPos = new THREE.Vector3();
const _handPos = new THREE.Vector3();
const _deltaTarget = new THREE.Vector3();
const _elbowRelChest = new THREE.Vector3();
const _handDiff = new THREE.Vector3();

// Saber/handshake ergonomic 30-degree diagonal melee grip basis in hand-local frame (+Y=wrist, -Y=knuckles, -Z=palm, +Z=back):
// Right hand (thumb=+X): blade +Y exits 30 deg between thumb (+X) and knuckles (-Y), edge +X exits forward (-0.866, -0.5, 0), flat +Z=+Z
const DEFAULT_MELEE_LOCAL_ROT_R = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(-0.8660254, -0.5, 0),
    new THREE.Vector3(0.5, -0.8660254, 0),
    new THREE.Vector3(0, 0, 1),
  ),
);
// Left hand mirror (thumb=-X): blade +Y exits 30 deg between left thumb (-X) and knuckles (-Y), edge +X exits (+0.866, -0.5, 0), flat +Z=-Z
const DEFAULT_MELEE_LOCAL_ROT_L = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0.8660254, -0.5, 0),
    new THREE.Vector3(-0.5, -0.8660254, 0),
    new THREE.Vector3(0, 0, -1),
  ),
);
// Left shield grip: shield +X points toward left wrist/elbow (+Y_hand), +Y points toward thumb (-X_hand), boss +Z points out back of hand (+Z_hand)
const DEFAULT_SHIELD_LOCAL_ROT_L = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 1),
  ),
);
const DEFAULT_SHIELD_LOCAL_ROT_R = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 0, 1),
  ),
);

// Fixed joint anchor offsets aligning grip handle directly inside the palm-finger pocket
const MELEE_HAND_ANCHOR = { x: 0, y: -0.032, z: -0.028 } as const;
const MELEE_WEAPON_ANCHOR = { x: 0, y: 0, z: 0 } as const;
const SHIELD_HAND_ANCHOR = { x: 0, y: -0.032, z: -0.026 } as const;
const SHIELD_WEAPON_ANCHOR = { x: 0, y: 0, z: -0.042 } as const;

const _shoulderLocal = new THREE.Vector3();
const _forearmDirWorld = new THREE.Vector3();
const _elbowWorldOut = new THREE.Vector3();
const _shoulderToHandHat = new THREE.Vector3();
const _qPoleTwist = new THREE.Quaternion();
const _qHandshakeOffset = new THREE.Quaternion();
const _foreNeutralQuat = new THREE.Quaternion();
const _qRel = new THREE.Quaternion();
const _qTwist = new THREE.Quaternion();
const _qTwistInv = new THREE.Quaternion();
const _qSwing = new THREE.Quaternion();
const _qSwingAxis = new THREE.Vector3();
const _anchorParentVec = new THREE.Vector3();
const _anchorChildVec = new THREE.Vector3();

function getWeaponExtraInertia(weapon: WeaponInstance | null): number {
  if (!weapon) return 0;
  const L = weapon.spec.length;
  const com = weapon.spec.comLocalY;
  return weapon.spec.mass * (com * com + (L * L) / 12);
}

function lerpAngleRad(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/**
 * Enforces strict body-relative anatomical bounds on chest-local hand targets:
 * 1. Caps rear extension and excludes behind-spine tunneling while preserving behind-shoulder Vom Tag prep.
 * 2. Prevents ribcage/abdomen ellipsoid intersection.
 * 3. Prevents head/neck intersection during overhead or cross-high arcs.
 * Note: chest-local +z = forward, -z = rear, +x = right.
 */
function enforceTorsoClearance(localPos: THREE.Vector3, sideSign: 1 | -1): void {
  const wp = CONTROL_TUNING.weapon;
  const maxRear = wp.maxBehindShoulderZ;
  if (localPos.z < -maxRear) {
    localPos.z = -maxRear;
  }
  if (localPos.z < -0.015) {
    const rearDepth = -0.015 - localPos.z;
    const minLateral = wp.minSpineRearLateralX + rearDepth * 0.48;
    if (sideSign > 0 && localPos.x < minLateral) {
      localPos.x = minLateral;
    } else if (sideSign < 0 && localPos.x > -minLateral) {
      localPos.x = -minLateral;
    }
  }

  // Head & neck cylinder clearance (y above sternum top)
  if (localPos.y > 0.20 && localPos.y < 0.62) {
    const minHeadR = wp.headClearanceRadius;
    const rXZ = Math.hypot(localPos.x, localPos.z);
    if (rXZ < minHeadR) {
      if (rXZ < 1e-4) {
        localPos.x = sideSign * minHeadR;
        localPos.z = 0.04;
      } else {
        const s = (minHeadR * 1.02) / rXZ;
        localPos.x *= s;
        localPos.z *= s;
      }
    }
  }

  // Ribcage / abdomen ellipsoid clearance
  if (localPos.y < -0.44 || localPos.y > 0.25) return;
  const rx = 0.24;
  const rz = 0.185;
  const nx = localPos.x / rx;
  const nz = localPos.z / rz;
  const radialSq = nx * nx + nz * nz;
  if (radialSq < 1.0) {
    if (radialSq < 1e-4) {
      localPos.x = sideSign * rx;
      localPos.z = 0.05;
      return;
    }
    const scale = 1.02 / Math.sqrt(radialSq);
    localPos.x = nx * scale * rx;
    localPos.z = nz * scale * rz;
    if (sideSign > 0 && localPos.x < 0.06 && localPos.z < 0.14) {
      localPos.x = Math.max(localPos.x, wp.minSpineRearLateralX);
    } else if (sideSign < 0 && localPos.x > -0.06 && localPos.z < 0.14) {
      localPos.x = Math.min(localPos.x, -wp.minSpineRearLateralX);
    }
  }
}

/**
 * Ensures the solved anatomical elbow never folds inside the chest/ribcage volume.
 * If the elbow projects inside the torso corridor, nudges the elbow pole laterally outward and re-solves.
 */
function solveTwoBoneArmIKWithTorsoClearance(
  shoulderWorld: THREE.Vector3,
  handWorld: THREE.Vector3,
  poleHintWorld: THREE.Vector3,
  fallbackHingeAxis: THREE.Vector3,
  sideSign: 1 | -1,
  outClampedHand: THREE.Vector3,
  outUpperQuat: THREE.Quaternion,
  outForeQuat: THREE.Quaternion,
): void {
  solveTwoBoneArmIK(
    shoulderWorld,
    handWorld,
    poleHintWorld,
    fallbackHingeAxis,
    outClampedHand,
    outUpperQuat,
    outForeQuat,
  );

  const wp = CONTROL_TUNING.weapon;
  _elbowRelChest.copy(_elbowWorldOut).sub(_chestPos);
  const elX = _elbowRelChest.dot(_right);
  const elY = _elbowRelChest.dot(_up);
  const elZ = _elbowRelChest.dot(_forward);

  if (elY >= -0.46 && elY <= 0.26) {
    const yBlend =
      THREE.MathUtils.smoothstep(elY, -0.46, -0.38) *
      THREE.MathUtils.smoothstep(0.26, 0.18, elY);
    const nx = elX / wp.elbowTorsoMinX;
    const nz = elZ / wp.elbowTorsoMinZ;
    const rSq = nx * nx + nz * nz;
    if (rSq < 1.0 && yBlend > 1e-3) {
      const deficit = (1.0 - Math.sqrt(Math.max(0, rSq))) * yBlend;
      const handRelZ = handWorld.clone().sub(_chestPos).dot(_forward);
      const fwdPushScale = THREE.MathUtils.smoothstep(handRelZ, 0.04, 0.2);
      poleHintWorld
        .addScaledVector(_right, sideSign * deficit * 2.2)
        .addScaledVector(_forward, deficit * 0.4 * fwdPushScale);
      solveTwoBoneArmIK(
        shoulderWorld,
        handWorld,
        poleHintWorld,
        fallbackHingeAxis,
        outClampedHand,
        outUpperQuat,
        outForeQuat,
      );
    }
  }
}

/**
 * Enforces minimum spacing between left and right hand targets so two-hand unarmed poses
 * never interpenetrate or cross straight through each other at the chest centerline.
 */
function enforceInterHandSpacing(
  localPosL: THREE.Vector3,
  localPosR: THREE.Vector3,
): void {
  const minSpacing = CONTROL_TUNING.weapon.minInterHandSpacing;

  // Keep unarmed left/right hands on non-colliding sides when near similar height/depth
  const dYZ = Math.hypot(localPosR.y - localPosL.y, localPosR.z - localPosL.z);
  if (dYZ < minSpacing * 1.15 && localPosR.x - localPosL.x < minSpacing * 0.9) {
    const midX = THREE.MathUtils.clamp((localPosL.x + localPosR.x) * 0.5, -0.06, 0.06);
    localPosL.x = Math.min(localPosL.x, midX - minSpacing * 0.48);
    localPosR.x = Math.max(localPosR.x, midX + minSpacing * 0.48);
    if (Math.abs(localPosR.y - localPosL.y) < 0.05) {
      localPosR.y += 0.02;
      localPosL.y -= 0.02;
    }
  }

  _handDiff.copy(localPosR).sub(localPosL);
  const dist = _handDiff.length();
  if (dist < minSpacing) {
    if (dist < 1e-4) {
      localPosL.x -= minSpacing * 0.52;
      localPosR.x += minSpacing * 0.52;
    } else {
      const push = (minSpacing - dist) * 0.54;
      _handDiff.divideScalar(dist);
      localPosL.addScaledVector(_handDiff, -push);
      localPosR.addScaledVector(_handDiff, push);
    }
  }
  enforceTorsoClearance(localPosL, -1);
  enforceTorsoClearance(localPosR, 1);
}

/**
 * Couples blade roll + humeral twist around the shoulder-to-hand axis into the elbow pole vector
 * with a unified anatomical clamp so shoulder rotation assists wrist pronation without elbow inversion.
 */
function applyUnifiedHumeralTwist(
  poleVec: THREE.Vector3,
  shoulderWorld: THREE.Vector3,
  handWorld: THREE.Vector3,
  totalHumeralTwistRad: number,
  sideSign: 1 | -1,
  handLocalFwd: number,
): void {
  _shoulderToHandHat.copy(handWorld).sub(shoulderWorld);
  const len = _shoulderToHandHat.length();
  if (len >= 1e-4 && Math.abs(totalHumeralTwistRad) > 1e-4) {
    _shoulderToHandHat.divideScalar(len);
    const clampedTwist = THREE.MathUtils.clamp(totalHumeralTwistRad, -0.4, 0.4);
    _qPoleTwist.setFromAxisAngle(_shoulderToHandHat, clampedTwist);
    poleVec.applyQuaternion(_qPoleTwist);
  }

  // Enforce strict chest-relative anatomical elbow hemisphere:
  // never invert superiorly above the chord or snap anteriorly when hand is behind mid-chest.
  let pSide = poleVec.dot(_right);
  let pUp = poleVec.dot(_up);
  let pFwd = poleVec.dot(_forward);

  if (sideSign > 0) {
    pSide = Math.max(0.14, pSide);
  } else {
    pSide = Math.min(-0.14, pSide);
  }
  pUp = Math.min(-0.18, pUp);
  const rearClampBlend = THREE.MathUtils.smoothstep(0.2 - handLocalFwd, 0, 0.2);
  const maxAllowedFwd = THREE.MathUtils.lerp(pFwd, -0.42, rearClampBlend);
  pFwd = Math.min(pFwd, maxAllowedFwd);

  poleVec
    .copy(_right)
    .multiplyScalar(pSide)
    .addScaledVector(_up, pUp)
    .addScaledVector(_forward, pFwd)
    .normalize();
}

/**
 * Computes chest-relative anatomical elbow pole direction across all 3D arm workspaces:
 * forward stance, cross-chest, low hip, overhead reach, and behind-shoulder Vom Tag prep.
 */
function computeBaseAnatomicalElbowPole(
  sideSign: 1 | -1,
  overheadFactor: number,
  rearBlend: number,
  crossBlend: number,
  outPole: THREE.Vector3,
): void {
  // Behind-shoulder prep keeps the elbow posterior/inferior with low lateral collinearity so
  // sweeping high <-> mid <-> low behind the shoulder never crosses a 180-degree pole singularity.
  const effectiveOverhead = overheadFactor * (1 - rearBlend * 0.9);
  const poleSide =
    sideSign *
    (THREE.MathUtils.lerp(0.76, 0.56, effectiveOverhead) - crossBlend * 0.28 - rearBlend * 0.42);
  const poleUp =
    THREE.MathUtils.lerp(-0.54 - crossBlend * 0.12, -0.34, effectiveOverhead) + rearBlend * 0.12;
  const poleFwd =
    THREE.MathUtils.lerp(-0.5 + crossBlend * 0.66, 0.58, effectiveOverhead) -
    rearBlend * 0.36 * (1 - effectiveOverhead);

  outPole
    .copy(_right)
    .multiplyScalar(poleSide)
    .addScaledVector(_up, poleUp)
    .addScaledVector(_forward, poleFwd)
    .normalize();
}

/**
 * Measures signed axial twist (pronation/supination around forearm +Y) between forearm handshake neutral
 * and desired hand orientation, and computes shoulder humeral pole rotation around shoulder->hand axis
 * so the upper arm & elbow assist large blade/wrist rotations naturally without hitting +-PI discontinuities.
 */
function computeHumeralAssistAngle(
  foreTargetQuat: THREE.Quaternion,
  sideSign: 1 | -1,
  handQuat: THREE.Quaternion,
  comfortTwistRad = 1.05,
  maxAssistRad = 0.55,
): number {
  _qHandshakeOffset.setFromAxisAngle(_up, sideSign * Math.PI * 0.5);
  _foreNeutralQuat.copy(foreTargetQuat).multiply(_qHandshakeOffset);

  _qRel.copy(_foreNeutralQuat).invert().multiply(handQuat);
  if (_qRel.w < 0) {
    _qRel.set(-_qRel.x, -_qRel.y, -_qRel.z, -_qRel.w);
  }
  const twistSq = _qRel.y * _qRel.y + _qRel.w * _qRel.w;
  if (twistSq <= 1e-8) return 0;
  const invNorm = 1 / Math.sqrt(twistSq);
  let twistAngle = 2 * Math.atan2(_qRel.y * invNorm, _qRel.w * invNorm);
  if (twistAngle > Math.PI) twistAngle -= Math.PI * 2;
  if (twistAngle < -Math.PI) twistAngle += Math.PI * 2;

  if (Math.abs(twistAngle) <= comfortTwistRad) return 0;
  const excess = twistAngle - THREE.MathUtils.clamp(twistAngle, -comfortTwistRad, comfortTwistRad);
  return THREE.MathUtils.clamp(excess * 0.82, -maxAssistRad, maxAssistRad);
}

/**
 * Enforces anatomical forearm pronation/supination twist and radiocarpal wrist flexion/deviation limits
 * relative to the forearm's neutral handshake frame, keeping weapon orientation physically bound to hand.
 */
function constrainHandTargetToForearm(
  foreTargetQuat: THREE.Quaternion,
  sideSign: 1 | -1,
  maxTwistRad: number,
  maxFlexRad: number,
  inOutHandQuat: THREE.Quaternion,
  outWeaponQuat: THREE.Quaternion,
  localRot: THREE.Quaternion,
): void {
  _qHandshakeOffset.setFromAxisAngle(_up, sideSign * Math.PI * 0.5);
  _foreNeutralQuat.copy(foreTargetQuat).multiply(_qHandshakeOffset);

  _qRel.copy(_foreNeutralQuat).invert().multiply(inOutHandQuat);
  if (_qRel.w < 0) {
    _qRel.set(-_qRel.x, -_qRel.y, -_qRel.z, -_qRel.w);
  }

  // Twist around forearm longitudinal axis (+Y) = pronation/supination
  const twistSq = _qRel.y * _qRel.y + _qRel.w * _qRel.w;
  if (twistSq > 1e-8) {
    const invNorm = 1 / Math.sqrt(twistSq);
    _qTwist.set(0, _qRel.y * invNorm, 0, _qRel.w * invNorm);
  } else {
    _qTwist.set(0, 0, 0, 1);
  }

  let twistAngle = 2 * Math.atan2(_qTwist.y, _qTwist.w);
  if (twistAngle > Math.PI) twistAngle -= Math.PI * 2;
  if (twistAngle < -Math.PI) twistAngle += Math.PI * 2;
  const clampedTwist = THREE.MathUtils.clamp(twistAngle, -maxTwistRad, maxTwistRad);

  _qTwistInv.copy(_qTwist).invert();
  _qSwing.copy(_qRel).multiply(_qTwistInv);
  if (_qSwing.w < 0) {
    _qSwing.set(-_qSwing.x, -_qSwing.y, -_qSwing.z, -_qSwing.w);
  }

  const swingHalfSinSq = _qSwing.x * _qSwing.x + _qSwing.y * _qSwing.y + _qSwing.z * _qSwing.z;
  const swingAngle = 2 * Math.atan2(Math.sqrt(swingHalfSinSq), Math.max(0, _qSwing.w));
  if (swingAngle > maxFlexRad && swingHalfSinSq > 1e-8) {
    _qSwingAxis
      .set(_qSwing.x, _qSwing.y, _qSwing.z)
      .divideScalar(Math.sqrt(swingHalfSinSq));
    _qSwing.setFromAxisAngle(_qSwingAxis, maxFlexRad);
  }

  _qTwist.setFromAxisAngle(_up, clampedTwist);
  _qRel.copy(_qSwing).multiply(_qTwist);

  inOutHandQuat.copy(_foreNeutralQuat).multiply(_qRel);
  outWeaponQuat.copy(inOutHandQuat).multiply(localRot);
}

/**
 * Solves analytical 2-bone arm IK (shoulder -> elbow -> wrist) with anatomical reach clamping
 * and builds orthonormal upper-arm and forearm orientations aligned with the elbow revolute hinge (+X).
 */
function solveTwoBoneArmIK(
  shoulderWorld: THREE.Vector3,
  handWorld: THREE.Vector3,
  poleHintWorld: THREE.Vector3,
  fallbackHingeAxis: THREE.Vector3,
  outClampedHand: THREE.Vector3,
  outUpperQuat: THREE.Quaternion,
  outForeQuat: THREE.Quaternion,
): void {
  const { minArmReach, maxArmReach, upperArmLength: l1, forearmLength: l2 } = CONTROL_TUNING.weapon;

  _dVec.copy(handWorld).sub(shoulderWorld);
  let d = _dVec.length();
  if (d < 1e-4) {
    _dHat.set(0, -1, 0);
    d = minArmReach;
  } else {
    _dHat.copy(_dVec).divideScalar(d);
    d = THREE.MathUtils.clamp(d, minArmReach, maxArmReach);
  }
  outClampedHand.copy(shoulderWorld).addScaledVector(_dHat, d);

  // Project elbow pole hint orthogonal to shoulder->hand vector
  _bendOut.copy(poleHintWorld).addScaledVector(_dHat, -poleHintWorld.dot(_dHat));
  if (_bendOut.lengthSq() < 1e-4) {
    _bendOut.copy(fallbackHingeAxis).cross(_dHat);
  }
  if (_bendOut.lengthSq() < 1e-4) {
    _bendOut.set(0, -1, 0);
  } else {
    _bendOut.normalize();
  }

  // Law of cosines for elbow position (maxArmReach < l1+l2 ensures healthy sinAlpha)
  const cosAlpha = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -0.96, 0.96);
  const sinAlpha = Math.sqrt(Math.max(0.01, 1 - cosAlpha * cosAlpha));
  _elbowPos
    .copy(shoulderWorld)
    .addScaledVector(_dHat, l1 * cosAlpha)
    .addScaledVector(_bendOut, l1 * sinAlpha);

  _uHat.copy(_elbowPos).sub(shoulderWorld).normalize();
  _vHat.copy(outClampedHand).sub(_elbowPos).normalize();
  _elbowWorldOut.copy(_elbowPos);
  _forearmDirWorld.copy(_vHat);

  // Joint revolute axis is X = cross(uHat, vHat) so positive hinge angle flexes forearm toward wrist
  _hingeAxis.crossVectors(_uHat, _vHat);
  if (_hingeAxis.lengthSq() < 1e-5) {
    _hingeAxis.copy(fallbackHingeAxis);
  } else {
    _hingeAxis.normalize();
  }

  // Upper arm basis: local -Y = uHat => local +Y = -uHat, local +X = hingeAxis
  _basisX.copy(_hingeAxis);
  _basisY.copy(_uHat).negate();
  _basisZ.crossVectors(_basisX, _basisY).normalize();
  _basisX.crossVectors(_basisY, _basisZ).normalize();
  _basisMat.makeBasis(_basisX, _basisY, _basisZ);
  outUpperQuat.setFromRotationMatrix(_basisMat);

  // Forearm basis: local -Y = vHat => local +Y = -vHat, local +X = hingeAxis
  _basisX.copy(_hingeAxis);
  _basisY.copy(_vHat).negate();
  _basisZ.crossVectors(_basisX, _basisY).normalize();
  _basisX.crossVectors(_basisY, _basisZ).normalize();
  _basisMat.makeBasis(_basisX, _basisY, _basisZ);
  outForeQuat.setFromRotationMatrix(_basisMat);
}

/**
 * Builds exact desired hand orientation quaternion from world weapon pointing direction + blade roll
 * using handWorldQuat = weaponWorldQuat * inv(localRot).
 */
function buildHandTargetFromWeaponDir(
  weaponDir: THREE.Vector3,
  edgeRollRad: number,
  localRot: THREE.Quaternion,
  outHandQuat: THREE.Quaternion,
  outWeaponQuat?: THREE.Quaternion,
): void {
  _weaponDir.copy(weaponDir).normalize();
  _edgeBase.crossVectors(_weaponDir, _up);
  if (_edgeBase.lengthSq() < 1e-4) {
    _edgeBase.set(1, 0, 0);
  } else {
    _edgeBase.normalize();
  }
  _upFlat.crossVectors(_edgeBase, _weaponDir).normalize();

  const c = Math.cos(edgeRollRad);
  const s = Math.sin(edgeRollRad);
  // Weapon +X = rolled edge axis, Weapon +Y = blade tip axis, Weapon +Z = blade flat (X x Y)
  _basisX.copy(_edgeBase).multiplyScalar(c).addScaledVector(_upFlat, s).normalize();
  _basisY.copy(_weaponDir);
  _basisZ.crossVectors(_basisX, _basisY).normalize();
  _basisMat.makeBasis(_basisX, _basisY, _basisZ);
  _weaponWorldQuat.setFromRotationMatrix(_basisMat);
  if (outWeaponQuat) {
    outWeaponQuat.copy(_weaponWorldQuat);
  }

  _invLocalRot.copy(localRot).invert();
  outHandQuat.copy(_weaponWorldQuat).multiply(_invLocalRot);
}

function resolveHandPoseCurl(pose: HandPose): number {
  switch (pose) {
    case 'fist':
      return 1.68;
    case 'grip':
      return 1.25;
    case 'open':
      return 0.06;
    case 'relaxed':
    default:
      return 0.28;
  }
}

export class ArmHandController {
  public leftWeapon: WeaponInstance | null = null;
  public rightWeapon: WeaponInstance | null = null;
  public leftGripStrength = 100;
  public rightGripStrength = 100;

  private leftLocalRot = new THREE.Quaternion().copy(DEFAULT_SHIELD_LOCAL_ROT_L);
  private rightLocalRot = new THREE.Quaternion().copy(DEFAULT_MELEE_LOCAL_ROT_R);

  private fingerCurlL = 0;
  private fingerCurlR = 0;

  public readonly preStepHandVelL = new THREE.Vector3();
  public readonly preStepHandVelR = new THREE.Vector3();

  // Chest-local frame-rate-independent filtered arm target state
  // (x = right offset, y = up offset, z = forward offset from chest)
  private hasFilterR = false;
  private hasFilterL = false;
  private filteredLocalPosR = new THREE.Vector3();
  private filteredLocalPosL = new THREE.Vector3();
  private filteredLocalDirR = new THREE.Vector3(0, 0.35, 1);
  private filteredLocalDirL = new THREE.Vector3(0, 0.25, 1);
  private filteredEdgeRollR = -1.35;
  private filteredEdgeRollL = 0.15;
  private hasPoleFilterR = false;
  private hasPoleFilterL = false;
  private filteredPoleLocalR = new THREE.Vector3(0.76, -0.54, -0.5).normalize();
  private filteredPoleLocalL = new THREE.Vector3(-0.76, -0.54, -0.5).normalize();

  private prevRawSwingX = 0;
  private prevRawSwingY = 0;
  private filteredSwingVelX = 0;
  private filteredSwingVelY = 0;
  private filteredDynamicR = 0;

  private prevRawLeftSwingX = 0;
  private prevRawLeftSwingY = 0;
  private filteredLeftSwingVelX = 0;
  private filteredLeftSwingVelY = 0;
  private filteredDynamicL = 0;

  constructor(
    public readonly fighterId: string,
    public readonly fighterCollisionBit: number,
    private readonly segments: ArmSegments,
  ) {}

  public grabWeapon(physics: PhysicsWorld, weapon: WeaponInstance, side: HandSide): boolean {
    if (weapon.ownerId !== null) return false;
    const existing = side === 'left' ? this.leftWeapon : this.rightWeapon;
    if (existing) return false;

    const handBody = side === 'left' ? this.segments.handL : this.segments.handR;
    const hp = handBody.translation();
    const hr = handBody.rotation();

    const handQuat = new THREE.Quaternion(hr.x, hr.y, hr.z, hr.w);
    const localRot = new THREE.Quaternion();
    if (weapon.spec.isShield) {
      localRot.copy(side === 'left' ? DEFAULT_SHIELD_LOCAL_ROT_L : DEFAULT_SHIELD_LOCAL_ROT_R);
    } else {
      localRot.copy(side === 'left' ? DEFAULT_MELEE_LOCAL_ROT_L : DEFAULT_MELEE_LOCAL_ROT_R);
    }
    const weaponWorldQuat = handQuat.clone().multiply(localRot);

    const anchorParent = weapon.spec.isShield ? SHIELD_HAND_ANCHOR : MELEE_HAND_ANCHOR;
    const anchorChild = weapon.spec.isShield ? SHIELD_WEAPON_ANCHOR : MELEE_WEAPON_ANCHOR;
    _anchorParentVec.set(anchorParent.x, anchorParent.y, anchorParent.z).applyQuaternion(handQuat);
    _anchorChildVec.set(anchorChild.x, anchorChild.y, anchorChild.z).applyQuaternion(weaponWorldQuat);

    weapon.body.setTranslation(
      {
        x: hp.x + _anchorParentVec.x - _anchorChildVec.x,
        y: hp.y + _anchorParentVec.y - _anchorChildVec.y,
        z: hp.z + _anchorParentVec.z - _anchorChildVec.z,
      },
      true,
    );
    weapon.body.setRotation(
      { x: weaponWorldQuat.x, y: weaponWorldQuat.y, z: weaponWorldQuat.z, w: weaponWorldQuat.w },
      true,
    );
    weapon.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    weapon.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    physics.snapInterpolation(weapon.body);

    const jointData = RAPIER.JointData.fixed(
      { x: anchorParent.x, y: anchorParent.y, z: anchorParent.z },
      { x: localRot.x, y: localRot.y, z: localRot.z, w: localRot.w },
      { x: anchorChild.x, y: anchorChild.y, z: anchorChild.z },
      { x: 0, y: 0, z: 0, w: 1 },
    );
    const joint = physics.world.createImpulseJoint(jointData, handBody, weapon.body, true);
    joint.setContactsEnabled(false);

    weapon.setHeldBy(physics, this.fighterId, this.fighterCollisionBit, side, joint);
    if (side === 'left') {
      this.leftWeapon = weapon;
      this.leftGripStrength = 100;
      this.leftLocalRot.copy(localRot);
    } else {
      this.rightWeapon = weapon;
      this.rightGripStrength = 100;
      this.rightLocalRot.copy(localRot);
    }
    return true;
  }

  public releaseWeapon(
    physics: PhysicsWorld,
    side: HandSide,
    throwImpulse?: THREE.Vector3,
  ): WeaponInstance | null {
    const weapon = side === 'left' ? this.leftWeapon : this.rightWeapon;
    if (!weapon) return null;

    weapon.release(physics, throwImpulse);
    if (side === 'left') {
      this.leftWeapon = null;
      this.leftGripStrength = 0;
    } else {
      this.rightWeapon = null;
      this.rightGripStrength = 0;
    }
    return weapon;
  }

  public applyGripImpact(physics: PhysicsWorld, side: HandSide, impactForce: number): boolean {
    const weapon = side === 'left' ? this.leftWeapon : this.rightWeapon;
    if (!weapon) return false;

    const drain = (impactForce / weapon.spec.gripBreakThreshold) * 55;
    if (side === 'left') {
      this.leftGripStrength = Math.max(0, this.leftGripStrength - drain);
      if (this.leftGripStrength <= 5) {
        this.releaseWeapon(
          physics,
          'left',
          new THREE.Vector3((Math.random() - 0.5) * 2, 2.2, (Math.random() - 0.5) * 2),
        );
        return true;
      }
    } else {
      this.rightGripStrength = Math.max(0, this.rightGripStrength - drain);
      if (this.rightGripStrength <= 5) {
        this.releaseWeapon(
          physics,
          'right',
          new THREE.Vector3((Math.random() - 0.5) * 2, 2.2, (Math.random() - 0.5) * 2),
        );
        return true;
      }
    }
    return false;
  }

  public findNearestGrabbableWeapon(
    weapons: WeaponInstance[],
    side: HandSide,
    maxDist = 1.65,
  ): WeaponInstance | null {
    const handBody = side === 'left' ? this.segments.handL : this.segments.handR;
    const hp = handBody.translation();
    _handPos.set(hp.x, hp.y, hp.z);

    let best: WeaponInstance | null = null;
    let bestScore = Infinity;

    for (const w of weapons) {
      if (w.ownerId !== null) continue;
      const wp = w.body.translation();
      _wpPos.set(wp.x, wp.y, wp.z);
      const dist = _wpPos.distanceTo(_handPos);
      if (dist > maxDist) continue;
      const mismatchPenalty =
        side === 'right'
          ? w.spec.isShield
            ? 0.42
            : 0
          : !w.spec.isShield
            ? 0.35
            : 0;
      const score = dist + mismatchPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = w;
      }
    }
    return best;
  }

  public update(
    dt: number,
    input: ArmControlInput,
    muscleScale: number,
    staminaRatio: number,
    gait?: GaitArmContext,
  ): void {
    if (this.leftWeapon) {
      this.leftGripStrength = Math.min(
        100,
        this.leftGripStrength + dt * 28 * (0.4 + 0.6 * staminaRatio),
      );
    }
    if (this.rightWeapon) {
      this.rightGripStrength = Math.min(
        100,
        this.rightGripStrength + dt * 28 * (0.4 + 0.6 * staminaRatio),
      );
    }

    const poseL: HandPose = this.leftWeapon
      ? 'grip'
      : input.leftHandPose ??
        (input.leftPunchActive ||
        input.leftThrustActive ||
        input.leftManipActive ||
        input.defendHeld ||
        input.dualHandActive
          ? 'fist'
          : 'relaxed');
    const poseR: HandPose = this.rightWeapon
      ? 'grip'
      : input.rightHandPose ??
        (input.thrustActive ||
        input.weaponManipActive ||
        input.attackHeld ||
        input.defendHeld ||
        input.dualHandActive
          ? 'fist'
          : 'relaxed');

    const targetCurlL = resolveHandPoseCurl(poseL);
    const targetCurlR = resolveHandPoseCurl(poseR);
    const curlAlpha = Math.min(1, dt * 15);
    this.fingerCurlL = THREE.MathUtils.lerp(this.fingerCurlL, targetCurlL, curlAlpha);
    this.fingerCurlR = THREE.MathUtils.lerp(this.fingerCurlR, targetCurlR, curlAlpha);
    if (this.segments.fingersL) this.segments.fingersL.rotation.x = this.fingerCurlL;
    if (this.segments.fingersR) this.segments.fingersR.rotation.x = this.fingerCurlR;

    const thumbZ = (pose: HandPose, sideSign: 1 | -1) =>
      pose === 'fist'
        ? -sideSign * 0.14
        : pose === 'grip'
          ? sideSign * 0.2
          : pose === 'open'
            ? sideSign * 0.64
            : sideSign * 0.45;
    const thumbX = (pose: HandPose) =>
      pose === 'fist' ? 0.56 : pose === 'grip' ? 0.34 : pose === 'open' ? -0.06 : 0.1;

    if (this.segments.thumbL) {
      this.segments.thumbL.rotation.z = THREE.MathUtils.lerp(
        this.segments.thumbL.rotation.z,
        thumbZ(poseL, -1),
        curlAlpha,
      );
      this.segments.thumbL.rotation.x = THREE.MathUtils.lerp(
        this.segments.thumbL.rotation.x,
        thumbX(poseL),
        curlAlpha,
      );
    }
    if (this.segments.thumbR) {
      this.segments.thumbR.rotation.z = THREE.MathUtils.lerp(
        this.segments.thumbR.rotation.z,
        thumbZ(poseR, 1),
        curlAlpha,
      );
      this.segments.thumbR.rotation.x = THREE.MathUtils.lerp(
        this.segments.thumbR.rotation.x,
        thumbX(poseR),
        curlAlpha,
      );
    }

    if (muscleScale <= 0.05) {
      this.hasFilterR = false;
      this.hasFilterL = false;
      this.hasPoleFilterR = false;
      this.hasPoleFilterL = false;
      this.preStepHandVelL.set(0, 0, 0);
      this.preStepHandVelR.set(0, 0, 0);
      return;
    }

    const cp = this.segments.chest.translation();
    const cr = this.segments.chest.rotation();
    _chestPos.set(cp.x, cp.y, cp.z);
    _chestQuat.set(cr.x, cr.y, cr.z, cr.w);

    _forward.set(0, 0, -1).applyQuaternion(_chestQuat);
    const chestYaw = Math.atan2(-_forward.x, -_forward.z);
    let aimYawDelta = input.aimYaw - chestYaw;
    while (aimYawDelta > Math.PI) aimYawDelta -= Math.PI * 2;
    while (aimYawDelta < -Math.PI) aimYawDelta += Math.PI * 2;
    const clampedAimYaw = chestYaw + THREE.MathUtils.clamp(aimYawDelta, -0.85, 0.85);

    _yawQuat.setFromAxisAngle(_up, clampedAimYaw);
    _forward.set(0, 0, -1).applyQuaternion(_yawQuat);
    _right.set(1, 0, 0).applyQuaternion(_yawQuat);

    const strength = muscleScale * (0.58 + 0.42 * staminaRatio);
    this.updateRightArm(dt, input, strength, gait);
    this.updateLeftArm(dt, input, strength, gait);

    // Physical inter-hand clearance guard between unarmed fists so fast cross sweeps never clip
    if (!this.rightWeapon && !this.leftWeapon) {
      const pL = this.segments.handL.translation();
      const pR = this.segments.handR.translation();
      const dx = pR.x - pL.x;
      const dy = pR.y - pL.y;
      const dz = pR.z - pL.z;
      const d = Math.hypot(dx, dy, dz);
      const minPhysDist = 0.175;
      if (d < minPhysDist && d > 1e-5) {
        const vL = this.segments.handL.linvel();
        const vR = this.segments.handR.linvel();
        const nx = dx / d;
        const ny = dy / d;
        const nz = dz / d;
        const closingVel = Math.max(0, -((vR.x - vL.x) * nx + (vR.y - vL.y) * ny + (vR.z - vL.z) * nz));
        const pushImpulse = ((minPhysDist - d) * 85 + closingVel * 1.45) * dt * 1.8;
        const imp = Math.min(1.4, pushImpulse);
        this.segments.handR.applyImpulse({ x: nx * imp, y: ny * imp, z: nz * imp }, true);
        this.segments.handL.applyImpulse({ x: -nx * imp, y: -ny * imp, z: -nz * imp }, true);
      }
    }

    // Record incoming hand linear velocity right before physics.world.step() collision solver runs
    const lvL = this.segments.handL.linvel();
    this.preStepHandVelL.set(lvL.x, lvL.y, lvL.z);
    const lvR = this.segments.handR.linvel();
    this.preStepHandVelR.set(lvR.x, lvR.y, lvR.z);
  }

  private updateRightArm(
    dt: number,
    input: ArmControlInput,
    strength: number,
    gait?: GaitArmContext,
  ): void {
    const wp = CONTROL_TUNING.weapon;
    const isUnarmedR = this.rightWeapon === null;
    const weaponMass = this.rightWeapon ? this.rightWeapon.spec.mass : 0;
    const extraInertia = getWeaponExtraInertia(this.rightWeapon);
    const forceScale = strength * (0.92 + Math.min(0.65, weaponMass * 0.24));

    const sx = THREE.MathUtils.clamp(input.swingX, -1, 1);
    const sy = THREE.MathUtils.clamp(input.swingY, -1, 1);

    // Frame-rate and substep-invariant pointer/touch sweep velocity estimation
    const dSwingX = sx - this.prevRawSwingX;
    const dSwingY = sy - this.prevRawSwingY;
    this.prevRawSwingX = sx;
    this.prevRawSwingY = sy;

    const velDecay = Math.exp(-16 * dt);
    this.filteredSwingVelX = this.filteredSwingVelX * velDecay + dSwingX * 16;
    this.filteredSwingVelY = this.filteredSwingVelY * velDecay + dSwingY * 16;

    const measuredSweep = Math.hypot(this.filteredSwingVelX, this.filteredSwingVelY) * 0.34;
    const sweepSpeed = Math.min(2.2, Math.max(input.swingSpeed ?? 0, measuredSweep));
    const rawDynamic = input.thrustActive
      ? 0.94
      : THREE.MathUtils.clamp(sweepSpeed * 0.7 + (input.attackHeld ? 0.42 : 0), 0, 1);
    const dynAlpha = 1 - Math.exp(-(rawDynamic > this.filteredDynamicR ? 18 : 14) * dt);
    this.filteredDynamicR = THREE.MathUtils.lerp(this.filteredDynamicR, rawDynamic, dynAlpha);
    const dynamicIntensity = this.filteredDynamicR;

    const pitchOffset = input.weaponPitchOffset ?? 0;
    const manualRoll = input.weaponRoll ?? 0;

    // 1. Weapon-specific combat-ready stance baseline
    const hasShield = Boolean(this.leftWeapon?.spec.isShield);
    const weaponType = this.rightWeapon?.type;
    const stance =
      weaponType === 'longsword'
        ? wp.combatStances.longsword
        : weaponType === 'greatsword'
          ? wp.combatStances.greatsword
          : weaponType === 'spear'
            ? wp.combatStances.spear
            : weaponType === 'halberd'
              ? wp.combatStances.halberd
              : weaponType === 'war_hammer'
                ? wp.combatStances.warHammer
                : weaponType === 'flail'
                  ? wp.combatStances.flail
                  : weaponType === 'dual_daggers'
                    ? wp.combatStances.dualDaggers
                    : weaponType === 'arming_sword'
                      ? hasShield
                        ? wp.combatStances.armingSwordWithShield
                        : wp.combatStances.armingSwordSolo
                      : weaponType === 'battle_axe'
                        ? wp.combatStances.battleAxe
                        : weaponType === 'mace'
                          ? wp.combatStances.mace
                          : wp.combatStances.unarmedRight;

    const stancePosX = stance.pos[0];
    const stancePosY = stance.pos[1] + input.aimPitch * 0.14;
    const stancePosZ = stance.pos[2];
    const stanceDirX = stance.dir[0];
    const stanceDirY = Math.max(0.25, stance.dir[1] + input.aimPitch * 0.35);
    const stanceDirZ = stance.dir[2];

    let edgeRoll: number = stance.roll;

    // Continuous spherical workspace factors (used for both target pose, scapular shoulder, and elbow pole)
    const offsetActivity =
      Math.hypot(sx, sy) +
      Math.abs(manualRoll) * 0.28 +
      Math.abs(pitchOffset) * 0.55 +
      (input.attackHeld ? 0.35 : 0);
    const manipBlend = THREE.MathUtils.smoothstep(offsetActivity, 0.0, 0.2);

    const azim =
      sx >= 0
        ? 0.64 * sx + 1.38 * THREE.MathUtils.smoothstep(sx, 0.35, 1.0)
        : sx * 0.72;

    if (input.thrustActive) {
      // Smooth reach extension forward converging cleanly onto aim centerline (sword thrust or straight punch)
      _rawLocalPos.set(
        (isUnarmedR ? 0.11 : 0.1) + sx * 0.18,
        (isUnarmedR ? 0.09 : 0.05) + sy * 0.16 + (input.aimPitch + pitchOffset) * 0.24,
        isUnarmedR ? 0.52 : 0.5,
      );
      _rawLocalDir.set(
        (isUnarmedR ? -0.05 : -0.1) + sx * 0.34,
        0.12 + sy * 0.38 + input.aimPitch * 0.55 + pitchOffset * 0.5,
        1,
      );
      edgeRoll = (isUnarmedR ? -Math.PI * 0.5 : -1.28) + manualRoll * 0.45;
    } else if (input.defendHeld && !hasShield) {
      // Blade parry ward or unarmed high boxer's right guard
      const gx = input.guardX ?? sx * 0.45;
      const gy = input.guardY ?? sy * 0.45;
      if (isUnarmedR) {
        _rawLocalPos.set(0.1 + gx * 0.18, 0.16 + gy * 0.14, 0.36);
        _rawLocalDir.set(-0.22 + gx * 0.25, 0.88 + gy * 0.18, 0.42);
      } else {
        _rawLocalPos.set(0.03 + gx * 0.22, 0.15 + gy * 0.18, 0.38);
        _rawLocalDir.set(-0.42 + gx * 0.3, 0.86 + gy * 0.2, 0.36);
      }
      edgeRoll = -1.25 + manualRoll * 0.4;
    } else {
      // Continuous 3D shoulder workspace: front, cross-left, low hip, lateral, behind-shoulder prep, overhead
      const rawOverhead = THREE.MathUtils.smoothstep(sy, 0.32, 1.0);
      const rawLow = THREE.MathUtils.smoothstep(-sy, 0.28, 1.0);
      const rawRear = THREE.MathUtils.smoothstep(azim, 0.95, 1.95);

      const horizReach =
        THREE.MathUtils.lerp(0.42 + dynamicIntensity * 0.04, 0.32, rawRear) *
        (1 - rawOverhead * 0.38);
      const pivotX =
        THREE.MathUtils.lerp(0.14, 0.06, Math.max(0, -sx)) * (1 - rawRear * 0.15);
      const pivotZ = THREE.MathUtils.lerp(0.02, -0.005, rawRear);

      const manipPosX = pivotX + Math.sin(azim) * horizReach;
      const manipPosY =
        0.05 + sy * 0.36 + rawOverhead * 0.11 + rawRear * 0.04 + (input.aimPitch + pitchOffset) * 0.22;
      const manipPosZ = pivotZ + Math.cos(azim) * horizReach;

      // Natural weapon pointing direction: allows behind-shoulder blade angle while hand remains lateral-rear of shoulder
      const dirYaw = azim >= 0 ? azim * 0.96 + rawRear * 0.44 : azim * 0.78;
      const vertPitch =
        sy * 0.82 +
        0.36 * (1 - rawLow * 0.85) +
        input.aimPitch * 0.45 +
        pitchOffset * 0.78;
      const clampedElev = THREE.MathUtils.clamp(vertPitch, -1.05, 1.28);
      const horizScale = Math.cos(clampedElev * 0.78);

      let manipDirX = Math.sin(dirYaw) * horizScale;
      let manipDirY = Math.sin(clampedElev * 0.88);
      let manipDirZ = Math.cos(dirYaw) * horizScale;
      if (rawOverhead > 0.01) {
        manipDirZ = THREE.MathUtils.lerp(manipDirZ, -0.42 + sx * 0.12, rawOverhead * 0.65);
        manipDirY = THREE.MathUtils.lerp(manipDirY, 0.84, rawOverhead * 0.45);
      }

      const manipDirLen = Math.max(1e-4, Math.hypot(manipDirX, manipDirY, manipDirZ));
      const sDirLen = Math.hypot(stanceDirX, stanceDirY, stanceDirZ);

      // Subtle contralateral walking arm sway (right arm swings forward when left leg advances)
      // plus subtle idle breathing; yields strictly to player manipulation input
      let walkSwayY = (gait?.idleBreath ?? 0) * 0.005 * (1 - manipBlend);
      let walkSwayZ = 0;
      let walkPitchSway = (gait?.idleBreath ?? 0) * 0.014 * (1 - manipBlend);
      if (gait && gait.strideBlend > 0.02 && !input.defendHeld) {
        const walkYield = (1 - manipBlend) * gait.strideBlend;
        const contraR = Math.sin(gait.walkPhase);
        walkSwayZ = contraR * (0.056 + 0.022 * gait.moveSpeedRatio) * walkYield;
        walkSwayY += -Math.abs(contraR) * 0.015 * walkYield;
        walkPitchSway += contraR * 0.065 * walkYield;
      }

      const braceR = (gait?.recoveryBrace ?? 0) * (1 - manipBlend);
      _rawLocalPos.set(
        THREE.MathUtils.lerp(stancePosX, manipPosX, manipBlend) + braceR * 0.05,
        THREE.MathUtils.lerp(stancePosY, manipPosY, manipBlend) + walkSwayY - braceR * 0.24,
        THREE.MathUtils.lerp(stancePosZ, manipPosZ, manipBlend) + walkSwayZ + braceR * 0.06,
      );
      enforceTorsoClearance(_rawLocalPos, 1);

      _rawLocalDir.set(
        THREE.MathUtils.lerp(stanceDirX / sDirLen, manipDirX / manipDirLen, manipBlend),
        THREE.MathUtils.lerp(
          stanceDirY / sDirLen,
          manipDirY / manipDirLen,
          manipBlend,
        ) + walkPitchSway,
        THREE.MathUtils.lerp(stanceDirZ / sDirLen, manipDirZ / manipDirLen, manipBlend),
      );

      const baseManipRoll = stance.roll + manualRoll - sx * 0.22 + rawRear * 0.24;
      const blendedBaseRoll = lerpAngleRad(stance.roll, baseManipRoll, manipBlend);
      if (sweepSpeed > 0.38) {
        const autoLeadRoll = Math.atan2(this.filteredSwingVelY, this.filteredSwingVelX);
        let leadDelta = autoLeadRoll - blendedBaseRoll;
        while (leadDelta > Math.PI) leadDelta -= Math.PI * 2;
        while (leadDelta < -Math.PI) leadDelta += Math.PI * 2;
        leadDelta = THREE.MathUtils.clamp(leadDelta, -1.35, 1.35);
        const leadBlend =
          THREE.MathUtils.smoothstep(sweepSpeed, 0.38, 1.35) * wp.swingEdgeLeadBlend;
        edgeRoll = blendedBaseRoll + leadDelta * leadBlend;
      } else {
        edgeRoll = blendedBaseRoll;
      }
    }

    // 2. Smooth in CHEST-LOCAL space with weapon inertia responsiveness & torso/spine clearance
    const inertiaScale = 1 / (1 + extraInertia * wp.weaponInertiaFilterGain);
    const swingSpeedMult = this.rightWeapon?.spec.swingSpeedMult ?? 1.0;
    const maxTargetSpeed =
      THREE.MathUtils.lerp(wp.maxHandSpeedNormal, wp.maxHandSpeedDynamic, dynamicIntensity) *
      (0.84 + 0.16 * inertiaScale) *
      (0.85 + 0.15 * swingSpeedMult);
    const posAlpha = 1 - Math.exp(-wp.handPosFilterHz * (0.78 + 0.22 * inertiaScale) * swingSpeedMult * dt);
    const rotAlpha = 1 - Math.exp(-wp.handRotFilterHz * (0.68 + 0.32 * inertiaScale) * swingSpeedMult * dt);

    if (!this.hasFilterR) {
      this.filteredLocalPosR.copy(_rawLocalPos);
      this.filteredLocalDirR.copy(_rawLocalDir).normalize();
      this.filteredEdgeRollR = edgeRoll;
      this.hasFilterR = true;
    } else {
      _deltaTarget.copy(_rawLocalPos).sub(this.filteredLocalPosR).multiplyScalar(posAlpha);
      const maxStep = maxTargetSpeed * dt;
      const stepLen = _deltaTarget.length();
      if (stepLen > maxStep && stepLen > 1e-6) {
        _deltaTarget.multiplyScalar(maxStep / stepLen);
      }
      this.filteredLocalPosR.add(_deltaTarget);
      enforceTorsoClearance(this.filteredLocalPosR, 1);
      if (this.hasFilterL && !this.rightWeapon && !this.leftWeapon) {
        enforceInterHandSpacing(this.filteredLocalPosL, this.filteredLocalPosR);
      }

      _rawLocalDir.normalize();
      if (this.filteredLocalDirR.dot(_rawLocalDir) < -0.55) {
        this.filteredLocalDirR.x += 0.25 * rotAlpha;
      }
      this.filteredLocalDirR.lerp(_rawLocalDir, rotAlpha);
      if (this.filteredLocalDirR.lengthSq() < 1e-4) {
        this.filteredLocalDirR.set(1, 0.2, 0).normalize();
      } else {
        this.filteredLocalDirR.normalize();
      }
      this.filteredEdgeRollR = lerpAngleRad(this.filteredEdgeRollR, edgeRoll, rotAlpha);
    }

    // 3. Dynamic scapular shoulder & region-aware 2-bone IK driven from ACTUAL filtered hand position
    // so elbow pole never flips ahead of a swinging hand into an anti-parallel singularity.
    const medialFwdGate =
      THREE.MathUtils.smoothstep(0.36, 0.14, this.filteredLocalPosR.x) *
      THREE.MathUtils.smoothstep(this.filteredLocalPosR.z, 0.08, 0.28);
    const overheadFactor = THREE.MathUtils.smoothstep(this.filteredLocalPosR.y, 0.18, 0.44) * medialFwdGate;
    const lowFactor = THREE.MathUtils.smoothstep(-this.filteredLocalPosR.y, 0.08, 0.34);
    const rearBlend = THREE.MathUtils.smoothstep(0.16 - this.filteredLocalPosR.z, 0, 0.28);
    const crossBlend = THREE.MathUtils.smoothstep(-this.filteredLocalPosR.x, -0.02, 0.24);

    _shoulderLocal.set(
      0.21 + rearBlend * 0.014 - crossBlend * 0.016,
      0.11 + overheadFactor * 0.026 - lowFactor * 0.012,
      crossBlend * 0.022 - rearBlend * 0.022,
    );
    _shoulderPos.copy(_shoulderLocal).applyQuaternion(_chestQuat).add(_chestPos);

    _rawTargetPos
      .copy(_chestPos)
      .addScaledVector(_right, this.filteredLocalPosR.x)
      .addScaledVector(_up, this.filteredLocalPosR.y)
      .addScaledVector(_forward, this.filteredLocalPosR.z);

    const poleAlphaR = 1 - Math.exp(-22 * dt);
    const savePrevPoleR = this.hasPoleFilterR;
    const prevPoleX = this.filteredPoleLocalR.x;
    const prevPoleY = this.filteredPoleLocalR.y;
    const prevPoleZ = this.filteredPoleLocalR.z;
    const applyPoleFilterR = (commit: boolean) => {
      const lx = _poleVec.dot(_right);
      const ly = _poleVec.dot(_up);
      const lz = _poleVec.dot(_forward);
      if (!savePrevPoleR) {
        _deltaTarget.set(lx, ly, lz).normalize();
      } else {
        _deltaTarget.set(prevPoleX, prevPoleY, prevPoleZ);
        _clampedTargetPos.set(lx, ly, lz);
        _deltaTarget.lerp(_clampedTargetPos, poleAlphaR).normalize();
      }
      if (commit) {
        this.filteredPoleLocalR.copy(_deltaTarget);
        this.hasPoleFilterR = true;
      }
      _poleVec
        .copy(_right)
        .multiplyScalar(_deltaTarget.x)
        .addScaledVector(_up, _deltaTarget.y)
        .addScaledVector(_forward, _deltaTarget.z)
        .normalize();
    };

    computeBaseAnatomicalElbowPole(1, overheadFactor, rearBlend, crossBlend, _poleVec);
    const rollTwistR = (this.filteredEdgeRollR - stance.roll) * wp.shoulderRollCoupling;
    applyUnifiedHumeralTwist(
      _poleVec,
      _shoulderPos,
      _rawTargetPos,
      rollTwistR,
      1,
      this.filteredLocalPosR.z,
    );
    applyPoleFilterR(false);

    solveTwoBoneArmIKWithTorsoClearance(
      _shoulderPos,
      _rawTargetPos,
      _poleVec,
      _right,
      1,
      _clampedTargetPos,
      _upperTargetQuat,
      _foreTargetQuat,
    );

    _weaponDir
      .set(0, 0, 0)
      .addScaledVector(_right, this.filteredLocalDirR.x)
      .addScaledVector(_up, this.filteredLocalDirR.y)
      .addScaledVector(_forward, this.filteredLocalDirR.z)
      .normalize();

    const localRot = this.rightWeapon ? this.rightLocalRot : DEFAULT_MELEE_LOCAL_ROT_R;
    buildHandTargetFromWeaponDir(
      _weaponDir,
      this.filteredEdgeRollR,
      localRot,
      _handTargetQuat,
      _weaponWorldQuat,
    );

    const humeralAssist = computeHumeralAssistAngle(_foreTargetQuat, 1, _handTargetQuat);
    if (Math.abs(humeralAssist) > 0.01) {
      computeBaseAnatomicalElbowPole(1, overheadFactor, rearBlend, crossBlend, _poleVec);
      applyUnifiedHumeralTwist(
        _poleVec,
        _shoulderPos,
        _rawTargetPos,
        rollTwistR - humeralAssist,
        1,
        this.filteredLocalPosR.z,
      );
      applyPoleFilterR(true);
      solveTwoBoneArmIKWithTorsoClearance(
        _shoulderPos,
        _rawTargetPos,
        _poleVec,
        _right,
        1,
        _clampedTargetPos,
        _upperTargetQuat,
        _foreTargetQuat,
      );
    } else {
      this.filteredPoleLocalR.copy(_deltaTarget);
      this.hasPoleFilterR = true;
    }

    constrainHandTargetToForearm(
      _foreTargetQuat,
      1,
      wp.forearmMaxTwistRad,
      wp.wristMaxFlexRad,
      _handTargetQuat,
      _weaponWorldQuat,
      localRot,
    );

    // 4. Anatomically balanced torque/force gains across Shoulder -> Elbow -> Wrist -> Weapon
    const comLocalY = this.rightWeapon ? this.rightWeapon.spec.comLocalY : 0;
    const massRotScale = 1 + Math.min(0.68, weaponMass * 0.24 + comLocalY * 0.35);
    const holdPosBoost = (1 - dynamicIntensity) * weaponMass * 18;

    const embeddedRelaxScale =
      this.rightWeapon?.isEmbedded && !input.weaponManipActive && !input.thrustActive ? 0.08 : 1;

    const handStiffness =
      (THREE.MathUtils.lerp(wp.handPosStiffnessBase, wp.handPosStiffnessDynamic, dynamicIntensity) +
        holdPosBoost) *
      embeddedRelaxScale;
    const handDamping = THREE.MathUtils.lerp(
      wp.handPosDampingBase,
      wp.handPosDampingDynamic,
      dynamicIntensity,
    );
    const handMaxForce =
      (THREE.MathUtils.lerp(wp.handPosMaxForceBase, wp.handPosMaxForceDynamic, dynamicIntensity) +
        holdPosBoost * 0.45) *
      (embeddedRelaxScale < 1 ? 0.12 : 1);

    const wristKp = THREE.MathUtils.lerp(
      wp.handRotStiffnessBase * massRotScale,
      wp.wristDynamicStiffness * (1 + Math.min(0.3, weaponMass * 0.12)),
      dynamicIntensity,
    );
    const wristKd = THREE.MathUtils.lerp(
      wp.handRotDampingBase,
      wp.wristDynamicDamping,
      dynamicIntensity,
    );
    const wristMaxTorque = THREE.MathUtils.lerp(
      wp.handRotMaxTorqueBase * massRotScale,
      wp.wristDynamicMaxTorque * (1 + Math.min(0.35, weaponMass * 0.14)),
      dynamicIntensity,
    );

    applyInternalPositionSpring(
      this.segments.handR,
      this.segments.chest,
      _clampedTargetPos,
      handStiffness * forceScale,
      handDamping * forceScale,
      handMaxForce * forceScale,
      dt,
      weaponMass,
    );

    const handShare = this.rightWeapon ? 0.3 : 1.0;
    applyOrientationPDTorque(
      this.segments.handR,
      _handTargetQuat,
      wristKp * handShare,
      wristKd,
      wristMaxTorque * handShare,
      dt,
      forceScale,
      this.rightWeapon ? extraInertia * 0.3 : extraInertia,
      !this.rightWeapon,
    );

    if (this.rightWeapon) {
      const gripAuthority =
        forceScale * THREE.MathUtils.clamp(this.rightGripStrength / 100, 0.25, 1);
      applyOrientationPDTorque(
        this.rightWeapon.body,
        _weaponWorldQuat,
        wristKp * 1.08,
        wristKd * 1.12,
        wristMaxTorque * 1.08,
        dt,
        gripAuthority,
        0,
        true,
      );
    }

    const ikBoost = 1 + dynamicIntensity * 0.24 + rearBlend * 0.1 + overheadFactor * 0.1;
    applyOrientationPDTorque(
      this.segments.upperArmR,
      _upperTargetQuat,
      wp.shoulderIkKp * ikBoost,
      wp.shoulderIkKd,
      wp.shoulderIkMaxTorque * Math.min(1.22, ikBoost),
      dt,
      forceScale,
    );

    applyOrientationPDTorque(
      this.segments.forearmR,
      _foreTargetQuat,
      wp.elbowIkKp * ikBoost,
      wp.elbowIkKd,
      wp.elbowIkMaxTorque * Math.min(1.2, ikBoost),
      dt,
      forceScale,
    );

    softClampBodyAngularVelocity(this.segments.handR, wp.maxWeaponAngVel);
    if (this.rightWeapon) {
      softClampBodyAngularVelocity(this.rightWeapon.body, wp.maxWeaponAngVel);
    }
  }

  private updateLeftArm(
    dt: number,
    input: ArmControlInput,
    strength: number,
    gait?: GaitArmContext,
  ): void {
    const wp = CONTROL_TUNING.weapon;
    const hasShield = this.leftWeapon?.spec.isShield ?? false;
    const hasOffhandWeapon = this.leftWeapon !== null && !hasShield;
    const weaponMass = this.leftWeapon ? this.leftWeapon.spec.mass : 0;
    const extraInertia = getWeaponExtraInertia(this.leftWeapon);
    const forceScale = strength * (hasShield ? 1.25 : 0.95);

    const lx = THREE.MathUtils.clamp(input.leftSwingX ?? 0, -1, 1);
    const ly = THREE.MathUtils.clamp(input.leftSwingY ?? 0, -1, 1);
    const lRoll = input.leftWeaponRoll ?? 0;
    const lPitch = input.leftWeaponPitchOffset ?? 0;

    const dLeftX = lx - this.prevRawLeftSwingX;
    const dLeftY = ly - this.prevRawLeftSwingY;
    this.prevRawLeftSwingX = lx;
    this.prevRawLeftSwingY = ly;

    const velDecay = Math.exp(-16 * dt);
    this.filteredLeftSwingVelX = this.filteredLeftSwingVelX * velDecay + dLeftX * 16;
    this.filteredLeftSwingVelY = this.filteredLeftSwingVelY * velDecay + dLeftY * 16;

    const measuredLeftSweep = Math.hypot(this.filteredLeftSwingVelX, this.filteredLeftSwingVelY) * 0.34;
    const leftSweepSpeed = Math.min(2.2, Math.max(input.leftSwingSpeed ?? 0, measuredLeftSweep));

    const gx = input.guardX ?? 0;
    const gy = input.guardY ?? 0;
    const leftOffsetActivity =
      Math.hypot(lx, ly) +
      Math.abs(lRoll) * 0.28 +
      Math.abs(lPitch) * 0.55 +
      (input.leftManipActive || input.dualHandActive ? 0.3 : 0);
    const leftManipBlend =
      !hasShield && !hasOffhandWeapon ? THREE.MathUtils.smoothstep(leftOffsetActivity, 0.0, 0.2) : 0;
    const isUnarmedLeftFree =
      !hasShield &&
      !hasOffhandWeapon &&
      (leftManipBlend > 0.01 || Boolean(input.leftThrustActive) || Boolean(input.leftPunchActive));

    const leftThrust = Boolean(input.leftThrustActive || input.leftPunchActive);
    const rawDynamicL = leftThrust
      ? 0.94
      : isUnarmedLeftFree
        ? THREE.MathUtils.clamp(leftSweepSpeed * 0.72, 0, 1)
        : 0;
    const dynAlphaL = 1 - Math.exp(-(rawDynamicL > this.filteredDynamicL ? 18 : 14) * dt);
    this.filteredDynamicL = THREE.MathUtils.lerp(this.filteredDynamicL, rawDynamicL, dynAlphaL);
    const dynamicIntensityL = this.filteredDynamicL;

    let edgeRoll: number = wp.combatStances.offhandReady.roll;
    let rearBlendL = 0;
    let overheadFactorL = 0;
    let lowFactorL = 0;
    let crossBlendL = 0;

    const contraL = gait ? -Math.sin(gait.walkPhase) : 0; // Left arm swings forward when right leg advances
    const strideZ =
      gait && gait.strideBlend > 0.02
        ? contraL * (hasShield ? 0.022 : 0.098 + 0.026 * gait.moveSpeedRatio) * gait.strideBlend
        : 0;
    const strideY =
      (gait?.idleBreath ?? 0) * 0.005 +
      (gait && gait.strideBlend > 0.02
        ? -Math.abs(Math.cos(gait.walkPhase)) * (hasShield ? 0.01 : 0.022) * gait.strideBlend
        : 0);
    const swingCounterZ = !hasShield && !isUnarmedLeftFree ? -THREE.MathUtils.clamp(input.swingX, -1, 1) * 0.095 : 0;

    if (leftThrust && !hasShield) {
      _rawLocalPos.set(
        -0.14 + lx * 0.16,
        0.08 + ly * 0.16 + (input.aimPitch + lPitch) * 0.22,
        0.52,
      );
      _rawLocalDir.set(
        lx * 0.28,
        0.14 + ly * 0.34 + lPitch * 0.45,
        1,
      );
      edgeRoll = -Math.PI * 0.5 + lRoll * 0.45;
    } else if (input.defendHeld) {
      if (hasShield) {
        const sd = wp.combatStances.shieldDefend;
        _rawLocalPos.set(sd.pos[0] + gx * 0.18, sd.pos[1] + gy * 0.14, sd.pos[2]);
        _rawLocalDir.set(sd.dir[0] - gx * 0.18, sd.dir[1] + gy * 0.18, sd.dir[2]);
        edgeRoll = sd.roll - gx * 0.36;
      } else {
        // Unarmed left-hand high temple guard
        const guardLX = gx !== 0 ? gx : lx * 0.35;
        const guardLY = gy !== 0 ? gy : ly * 0.35;
        _rawLocalPos.set(-0.11 + guardLX * 0.18, 0.15 + guardLY * 0.14, 0.36);
        _rawLocalDir.set(0.26 + guardLX * 0.25, 0.86 + guardLY * 0.18, 0.42);
        edgeRoll = -1.25 + lRoll * 0.4;
      }
    } else if (hasShield) {
      const sr =
        this.leftWeapon?.type === 'buckler'
          ? wp.combatStances.bucklerReady
          : this.leftWeapon?.type === 'heavy_shield'
            ? wp.combatStances.heavyShieldReady
            : wp.combatStances.shieldReady;
      _rawLocalPos.set(
        sr.pos[0],
        sr.pos[1] + input.aimPitch * 0.08 + strideY,
        sr.pos[2] + strideZ,
      );
      _rawLocalDir.set(sr.dir[0], sr.dir[1] + input.aimPitch * 0.15, sr.dir[2]);
      edgeRoll = sr.roll;
    } else if (hasOffhandWeapon) {
      const oh = wp.combatStances.offhandReady;
      const counterSwayX = -THREE.MathUtils.clamp(input.swingX, -1, 1) * 0.18;
      const counterSwayY = THREE.MathUtils.clamp(input.swingY, -1, 1) * 0.14;
      const lungeZ = input.thrustActive ? 0.14 : input.attackHeld ? 0.08 : 0;
      _rawLocalPos.set(
        oh.pos[0] + counterSwayX * 0.65,
        oh.pos[1] + input.aimPitch * 0.12 + strideY + counterSwayY,
        oh.pos[2] + strideZ + swingCounterZ * 0.7 + lungeZ,
      );
      _rawLocalDir.set(0.18 + counterSwayX * 0.9, 0.72 + counterSwayY, 0.92);
      edgeRoll = oh.roll + counterSwayX * 0.5;
    } else if (
      CONTROL_TUNING.features.twoHandedGrip &&
      this.rightWeapon?.spec.twoHanded &&
      this.rightWeapon.spec.secondGripLocalY !== undefined &&
      !leftManipBlend &&
      !input.defendHeld &&
      !this.rightWeapon.isEmbedded
    ) {
      // Coordinated two-handed grip: left hand smoothly tracks the secondary grip anchor along the shaft/hilt
      const wpPos = this.rightWeapon.body.translation();
      const wpQuat = this.rightWeapon.body.rotation();
      _wpPos.set(0, this.rightWeapon.spec.secondGripLocalY, 0);
      _weaponWorldQuat.set(wpQuat.x, wpQuat.y, wpQuat.z, wpQuat.w);
      _handDiff.set(wpPos.x, wpPos.y, wpPos.z);
      _wpPos.applyQuaternion(_weaponWorldQuat).add(_handDiff);
      _deltaTarget.copy(_wpPos).sub(_chestPos);
      _rawLocalPos.set(
        _deltaTarget.dot(_right),
        _deltaTarget.dot(_up),
        _deltaTarget.dot(_forward),
      );
      _weaponDir.set(0, 1, 0).applyQuaternion(_weaponWorldQuat);
      _rawLocalDir.set(
        _weaponDir.dot(_right),
        _weaponDir.dot(_up),
        _weaponDir.dot(_forward),
      );
      edgeRoll = wp.combatStances.offhandReady.roll;
    } else if (leftManipBlend > 0.01) {
      // Symmetrical independent left-arm 3D shoulder spherical workspace (sideSign = -1)
      // Negative lx moves left hand outward/rear behind left shoulder; positive lx crosses toward chest.
      const azimL =
        lx <= 0
          ? 0.64 * lx - 1.38 * THREE.MathUtils.smoothstep(-lx, 0.35, 1.0)
          : lx * 0.72;

      const rawOverheadL = THREE.MathUtils.smoothstep(ly, 0.32, 1.0);
      const rawLowL = THREE.MathUtils.smoothstep(-ly, 0.28, 1.0);
      const rawRearL = THREE.MathUtils.smoothstep(-azimL, 0.95, 1.95);

      const horizReachL =
        THREE.MathUtils.lerp(0.41 + dynamicIntensityL * 0.04, 0.32, rawRearL) *
        (1 - rawOverheadL * 0.38);
      const pivotXL =
        THREE.MathUtils.lerp(-0.14, -0.06, Math.max(0, lx)) * (1 - rawRearL * 0.15);
      const pivotZL = THREE.MathUtils.lerp(0.02, -0.005, rawRearL);

      const manipPosXL = pivotXL + Math.sin(azimL) * horizReachL;
      const manipPosYL =
        0.05 + ly * 0.36 + rawOverheadL * 0.11 + rawRearL * 0.04 + (input.aimPitch + lPitch) * 0.22;
      const manipPosZL = pivotZL + Math.cos(azimL) * horizReachL;

      const dirYawL = azimL <= 0 ? azimL * 0.96 - rawRearL * 0.44 : azimL * 0.78;
      const vertPitchL =
        ly * 0.82 + 0.34 * (1 - rawLowL * 0.85) + input.aimPitch * 0.45 + lPitch * 0.78;
      const clampedElevL = THREE.MathUtils.clamp(vertPitchL, -1.05, 1.28);
      const horizScaleL = Math.cos(clampedElevL * 0.78);

      let manipDirXL = Math.sin(dirYawL) * horizScaleL;
      let manipDirYL = Math.sin(clampedElevL * 0.88);
      let manipDirZL = Math.cos(dirYawL) * horizScaleL;
      if (rawOverheadL > 0.01) {
        manipDirZL = THREE.MathUtils.lerp(manipDirZL, -0.4 + lx * 0.12, rawOverheadL * 0.65);
        manipDirYL = THREE.MathUtils.lerp(manipDirYL, 0.84, rawOverheadL * 0.45);
      }

      const oh = wp.combatStances.offhandReady;
      const sLenL = Math.hypot(oh.dir[0], oh.dir[1], oh.dir[2]);
      const mLenL = Math.max(1e-4, Math.hypot(manipDirXL, manipDirYL, manipDirZL));

      _rawLocalPos.set(
        THREE.MathUtils.lerp(oh.pos[0], manipPosXL, leftManipBlend),
        THREE.MathUtils.lerp(oh.pos[1] + input.aimPitch * 0.12, manipPosYL, leftManipBlend),
        THREE.MathUtils.lerp(oh.pos[2], manipPosZL, leftManipBlend),
      );
      _rawLocalDir.set(
        THREE.MathUtils.lerp(oh.dir[0] / sLenL, manipDirXL / mLenL, leftManipBlend),
        THREE.MathUtils.lerp(oh.dir[1] / sLenL, manipDirYL / mLenL, leftManipBlend),
        THREE.MathUtils.lerp(oh.dir[2] / sLenL, manipDirZL / mLenL, leftManipBlend),
      );
      edgeRoll = lerpAngleRad(oh.roll, oh.roll + lRoll + lx * 0.22 - rawRearL * 0.24, leftManipBlend);
    } else {
      // Neutral offhand stance + contralateral walking gait arm sway + recovery brace
      const oh = wp.combatStances.offhandReady;
      const braceL = gait?.recoveryBrace ?? 0;
      _rawLocalPos.set(
        oh.pos[0] - Math.abs(strideZ) * 0.15 - braceL * 0.05,
        oh.pos[1] + input.aimPitch * 0.12 + strideY - braceL * 0.24,
        oh.pos[2] + strideZ + swingCounterZ + braceL * 0.06,
      );
      _rawLocalDir.set(oh.dir[0], oh.dir[1] - strideZ * 0.9 - braceL * 0.45, oh.dir[2]);
      edgeRoll = oh.roll;
    }

    enforceTorsoClearance(_rawLocalPos, -1);

    const posHzL = isUnarmedLeftFree
      ? THREE.MathUtils.lerp(wp.handPosFilterHz * 0.92, wp.handPosFilterHz * 1.05, dynamicIntensityL)
      : input.defendHeld
        ? 24
        : 18;
    const rotHzL = isUnarmedLeftFree ? wp.handRotFilterHz : input.defendHeld ? 22 : 16;
    const posAlpha = 1 - Math.exp(-posHzL * dt);
    const rotAlpha = 1 - Math.exp(-rotHzL * dt);

    if (!this.hasFilterL) {
      this.filteredLocalPosL.copy(_rawLocalPos);
      this.filteredLocalDirL.copy(_rawLocalDir).normalize();
      this.filteredEdgeRollL = edgeRoll;
      this.hasFilterL = true;
    } else if (isUnarmedLeftFree) {
      const maxTargetSpeedL = THREE.MathUtils.lerp(
        wp.maxHandSpeedNormal,
        wp.maxHandSpeedDynamic,
        dynamicIntensityL,
      );
      _deltaTarget.copy(_rawLocalPos).sub(this.filteredLocalPosL).multiplyScalar(posAlpha);
      const maxStepL = maxTargetSpeedL * dt;
      const stepLenL = _deltaTarget.length();
      if (stepLenL > maxStepL && stepLenL > 1e-6) {
        _deltaTarget.multiplyScalar(maxStepL / stepLenL);
      }
      this.filteredLocalPosL.add(_deltaTarget);
      enforceTorsoClearance(this.filteredLocalPosL, -1);
      if (this.hasFilterR && !this.rightWeapon && !this.leftWeapon) {
        enforceInterHandSpacing(this.filteredLocalPosL, this.filteredLocalPosR);
      }
      _rawLocalDir.normalize();
      if (this.filteredLocalDirL.dot(_rawLocalDir) < -0.55) {
        this.filteredLocalDirL.x -= 0.25 * rotAlpha;
      }
      this.filteredLocalDirL.lerp(_rawLocalDir, rotAlpha);
      if (this.filteredLocalDirL.lengthSq() < 1e-4) {
        this.filteredLocalDirL.set(-1, 0.2, 0).normalize();
      } else {
        this.filteredLocalDirL.normalize();
      }
      this.filteredEdgeRollL = lerpAngleRad(this.filteredEdgeRollL, edgeRoll, rotAlpha);
    } else {
      this.filteredLocalPosL.lerp(_rawLocalPos, posAlpha);
      enforceTorsoClearance(this.filteredLocalPosL, -1);
      this.filteredLocalDirL.lerp(_rawLocalDir, rotAlpha).normalize();
      this.filteredEdgeRollL = lerpAngleRad(this.filteredEdgeRollL, edgeRoll, rotAlpha);
    }

    const medialFwdGateL =
      THREE.MathUtils.smoothstep(0.36, 0.14, -this.filteredLocalPosL.x) *
      THREE.MathUtils.smoothstep(this.filteredLocalPosL.z, 0.08, 0.28);
    overheadFactorL = THREE.MathUtils.smoothstep(this.filteredLocalPosL.y, 0.18, 0.44) * medialFwdGateL;
    lowFactorL = THREE.MathUtils.smoothstep(-this.filteredLocalPosL.y, 0.08, 0.34);
    rearBlendL = THREE.MathUtils.smoothstep(0.16 - this.filteredLocalPosL.z, 0, 0.28);
    crossBlendL = THREE.MathUtils.smoothstep(this.filteredLocalPosL.x, -0.02, 0.24);

    _shoulderLocal.set(
      -0.21 - rearBlendL * 0.014 + crossBlendL * 0.016,
      0.11 + overheadFactorL * 0.026 - lowFactorL * 0.012,
      crossBlendL * 0.022 - rearBlendL * 0.022,
    );
    _shoulderPos.copy(_shoulderLocal).applyQuaternion(_chestQuat).add(_chestPos);

    _rawTargetPos
      .copy(_chestPos)
      .addScaledVector(_right, this.filteredLocalPosL.x)
      .addScaledVector(_up, this.filteredLocalPosL.y)
      .addScaledVector(_forward, this.filteredLocalPosL.z);

    const poleAlphaL = 1 - Math.exp(-22 * dt);
    const savePrevPoleL = this.hasPoleFilterL;
    const prevPoleLX = this.filteredPoleLocalL.x;
    const prevPoleLY = this.filteredPoleLocalL.y;
    const prevPoleLZ = this.filteredPoleLocalL.z;
    const applyPoleFilterL = (commit: boolean) => {
      const lx = _poleVec.dot(_right);
      const ly = _poleVec.dot(_up);
      const lz = _poleVec.dot(_forward);
      if (!savePrevPoleL) {
        _deltaTarget.set(lx, ly, lz).normalize();
      } else {
        _deltaTarget.set(prevPoleLX, prevPoleLY, prevPoleLZ);
        _clampedTargetPos.set(lx, ly, lz);
        _deltaTarget.lerp(_clampedTargetPos, poleAlphaL).normalize();
      }
      if (commit) {
        this.filteredPoleLocalL.copy(_deltaTarget);
        this.hasPoleFilterL = true;
      }
      _poleVec
        .copy(_right)
        .multiplyScalar(_deltaTarget.x)
        .addScaledVector(_up, _deltaTarget.y)
        .addScaledVector(_forward, _deltaTarget.z)
        .normalize();
    };

    computeBaseAnatomicalElbowPole(-1, overheadFactorL, rearBlendL, crossBlendL, _poleVec);
    const rollTwistL = isUnarmedLeftFree
      ? (this.filteredEdgeRollL - wp.combatStances.offhandReady.roll) * wp.shoulderRollCoupling
      : 0;
    applyUnifiedHumeralTwist(
      _poleVec,
      _shoulderPos,
      _rawTargetPos,
      rollTwistL,
      -1,
      this.filteredLocalPosL.z,
    );
    applyPoleFilterL(false);

    solveTwoBoneArmIKWithTorsoClearance(
      _shoulderPos,
      _rawTargetPos,
      _poleVec,
      _right,
      -1,
      _clampedTargetPos,
      _upperTargetQuat,
      _foreTargetQuat,
    );

    _weaponDir
      .set(0, 0, 0)
      .addScaledVector(_right, this.filteredLocalDirL.x)
      .addScaledVector(_up, this.filteredLocalDirL.y)
      .addScaledVector(_forward, this.filteredLocalDirL.z)
      .normalize();

    const localRotL = leftThrust
      ? DEFAULT_MELEE_LOCAL_ROT_L
      : this.leftWeapon
        ? this.leftLocalRot
        : DEFAULT_MELEE_LOCAL_ROT_L;
    buildHandTargetFromWeaponDir(
      _weaponDir,
      this.filteredEdgeRollL,
      localRotL,
      _handTargetQuat,
      _weaponWorldQuat,
    );

    if (isUnarmedLeftFree) {
      const humeralAssistL = computeHumeralAssistAngle(_foreTargetQuat, -1, _handTargetQuat);
      if (Math.abs(humeralAssistL) > 0.01) {
        computeBaseAnatomicalElbowPole(-1, overheadFactorL, rearBlendL, crossBlendL, _poleVec);
        applyUnifiedHumeralTwist(
          _poleVec,
          _shoulderPos,
          _rawTargetPos,
          rollTwistL - humeralAssistL,
          -1,
          this.filteredLocalPosL.z,
        );
        applyPoleFilterL(true);
        solveTwoBoneArmIKWithTorsoClearance(
          _shoulderPos,
          _rawTargetPos,
          _poleVec,
          _right,
          -1,
          _clampedTargetPos,
          _upperTargetQuat,
          _foreTargetQuat,
        );
      } else {
        this.filteredPoleLocalL.copy(_deltaTarget);
        this.hasPoleFilterL = true;
      }
    } else {
      this.filteredPoleLocalL.copy(_deltaTarget);
      this.hasPoleFilterL = true;
    }

    constrainHandTargetToForearm(
      _foreTargetQuat,
      -1,
      wp.forearmMaxTwistRad,
      hasShield ? 1.42 : wp.wristMaxFlexRad,
      _handTargetQuat,
      _weaponWorldQuat,
      localRotL,
    );

    const stiffness = leftThrust
      ? wp.handPosStiffnessDynamic
      : input.defendHeld
        ? 355
        : isUnarmedLeftFree
          ? THREE.MathUtils.lerp(wp.handPosStiffnessBase * 0.92, wp.handPosStiffnessDynamic, dynamicIntensityL)
          : hasShield
            ? 255
            : 195;
    const damping = leftThrust
      ? wp.handPosDampingDynamic
      : input.defendHeld
        ? 25
        : isUnarmedLeftFree
          ? THREE.MathUtils.lerp(wp.handPosDampingBase, wp.handPosDampingDynamic, dynamicIntensityL)
          : hasShield
            ? 20
            : 16;
    const maxForce = leftThrust
      ? wp.handPosMaxForceDynamic
      : input.defendHeld
        ? 142
        : isUnarmedLeftFree
          ? THREE.MathUtils.lerp(wp.handPosMaxForceBase * 0.92, wp.handPosMaxForceDynamic, dynamicIntensityL)
          : hasShield
            ? 108
            : 78;

    applyInternalPositionSpring(
      this.segments.handL,
      this.segments.chest,
      _clampedTargetPos,
      stiffness * forceScale,
      damping * forceScale,
      maxForce * forceScale,
      dt,
      weaponMass,
    );

    const leftHandShare = this.leftWeapon && !leftThrust ? 0.2 : 1.0;
    const wristKpL = input.defendHeld
      ? 48
      : isUnarmedLeftFree
        ? THREE.MathUtils.lerp(wp.handRotStiffnessBase, wp.wristDynamicStiffness, dynamicIntensityL)
        : hasShield
          ? 40
          : 25;
    const wristKdL = input.defendHeld
      ? 2.8
      : isUnarmedLeftFree
        ? THREE.MathUtils.lerp(wp.handRotDampingBase, wp.wristDynamicDamping, dynamicIntensityL)
        : hasShield
          ? 2.5
          : 1.7;
    const wristMaxL = input.defendHeld
      ? 48
      : isUnarmedLeftFree
        ? THREE.MathUtils.lerp(wp.handRotMaxTorqueBase, wp.wristDynamicMaxTorque, dynamicIntensityL)
        : hasShield
          ? 42
          : 25;

    applyOrientationPDTorque(
      this.segments.handL,
      _handTargetQuat,
      wristKpL * leftHandShare,
      wristKdL,
      wristMaxL * leftHandShare,
      dt,
      forceScale,
      this.leftWeapon ? extraInertia * 0.25 : extraInertia,
      !this.leftWeapon,
    );

    if (this.leftWeapon && !leftThrust) {
      const gripAuthorityL = forceScale * THREE.MathUtils.clamp(this.leftGripStrength / 100, 0.25, 1);
      applyOrientationPDTorque(
        this.leftWeapon.body,
        _weaponWorldQuat,
        wristKpL * 1.02,
        wristKdL * 1.12,
        wristMaxL * 1.02,
        dt,
        gripAuthorityL,
        0,
        true,
      );
    }

    const ikBoostL = isUnarmedLeftFree
      ? 1 + dynamicIntensityL * 0.24 + rearBlendL * 0.1 + overheadFactorL * 0.1
      : 0.88;
    applyOrientationPDTorque(
      this.segments.upperArmL,
      _upperTargetQuat,
      wp.shoulderIkKp * ikBoostL,
      wp.shoulderIkKd,
      wp.shoulderIkMaxTorque * Math.min(1.2, ikBoostL),
      dt,
      forceScale,
    );

    applyOrientationPDTorque(
      this.segments.forearmL,
      _foreTargetQuat,
      wp.elbowIkKp * (isUnarmedLeftFree ? ikBoostL : 0.85),
      wp.elbowIkKd,
      wp.elbowIkMaxTorque * Math.min(1.2, isUnarmedLeftFree ? ikBoostL : 0.88),
      dt,
      forceScale,
    );

    softClampBodyAngularVelocity(this.segments.handL, wp.maxWeaponAngVel);
    if (this.leftWeapon) {
      softClampBodyAngularVelocity(this.leftWeapon.body, wp.maxWeaponAngVel);
    }
  }

  public dispose(physics: PhysicsWorld): void {
    this.releaseWeapon(physics, 'left');
    this.releaseWeapon(physics, 'right');
  }
}

export function extractArmSegments(
  bodies: Record<BodyPartId, RAPIER.RigidBody>,
  fingersL?: THREE.Group,
  fingersR?: THREE.Group,
  thumbL?: THREE.Mesh,
  thumbR?: THREE.Mesh,
): ArmSegments {
  return {
    chest: bodies.chest,
    upperArmL: bodies.upperArmL,
    forearmL: bodies.forearmL,
    handL: bodies.handL,
    upperArmR: bodies.upperArmR,
    forearmR: bodies.forearmR,
    handR: bodies.handR,
    fingersL,
    fingersR,
    thumbL,
    thumbR,
  };
}
