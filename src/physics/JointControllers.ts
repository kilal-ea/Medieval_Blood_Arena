import * as THREE from 'three';
import type { RAPIER } from './RapierLoader';

const _currQuat = new THREE.Quaternion();
const _targetQuat = new THREE.Quaternion();
const _errQuat = new THREE.Quaternion();
const _pLocalQuat = new THREE.Quaternion();
const _pWorldQuat = new THREE.Quaternion();
const _invPWorldQuat = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _angVel = new THREE.Vector3();
const _localAngVel = new THREE.Vector3();
const _localDamp = new THREE.Vector3();
const _localSpring = new THREE.Vector3();
const _torque = new THREE.Vector3();
const _inertia = { x: 0.01, y: 0.01, z: 0.01 };

/**
 * Computes a dt-scaled world-space PD orientation torque impulse to drive a rigid body
 * toward a desired world quaternion without teleporting, framerate drift, or discrete damping ringing.
 *
 * Uses per-principal-axis angular damping clamping so slender weapons and limbs retain full
 * damping on high-inertia swing/bend axes while preventing discrete ringing on low-inertia roll axes.
 *
 * @param kp Continuous proportional stiffness (N*m / rad)
 * @param kd Continuous angular damping (N*m*s / rad)
 * @param maxTorque Continuous maximum torque (N*m)
 * @param dt Fixed physics substep duration (seconds)
 * @param scale Muscle authority multiplier (0..1+)
 * @param extraInertia Optional extra rotational inertia (kg*m^2) from rigidly attached weapon
 * @param stabilizeLowInertiaAxes Clamp spring stiffness on ultra-low-inertia roll axes (e.g. sword blades)
 */
export function applyOrientationPDTorque(
  body: RAPIER.RigidBody,
  targetQuat: THREE.Quaternion,
  kp: number,
  kd: number,
  maxTorque: number,
  dt: number,
  scale = 1,
  extraInertia = 0,
  stabilizeLowInertiaAxes = false,
): void {
  if (scale <= 0.001 || dt <= 1e-6) return;

  const r = body.rotation();
  _currQuat.set(r.x, r.y, r.z, r.w).normalize();
  _targetQuat.copy(targetQuat).normalize();

  // Shortest-arc error quaternion: err = target * inv(current)
  if (_currQuat.dot(_targetQuat) < 0) {
    _targetQuat.set(-_targetQuat.x, -_targetQuat.y, -_targetQuat.z, -_targetQuat.w);
  }
  _errQuat.copy(_currQuat).invert().premultiply(_targetQuat);

  const clampedW = THREE.MathUtils.clamp(_errQuat.w, -1, 1);
  const angle = 2 * Math.acos(clampedW);

  if (angle > 0.0005) {
    const s = Math.sqrt(Math.max(1e-8, 1 - clampedW * clampedW));
    _axis.set(_errQuat.x / s, _errQuat.y / s, _errQuat.z / s);
  } else {
    _axis.set(0, 0, 0);
  }

  const av = body.angvel();
  _angVel.set(av.x, av.y, av.z);

  // Per-principal-axis damping safeguard against reversing angular velocity on low-inertia axes
  body.principalInertia(_inertia);
  const pf = body.principalInertiaLocalFrame();
  _pLocalQuat.set(pf.x, pf.y, pf.z, pf.w);
  _pWorldQuat.copy(_currQuat).multiply(_pLocalQuat);
  _invPWorldQuat.copy(_pWorldQuat).invert();

  _localAngVel.copy(_angVel).applyQuaternion(_invPWorldQuat);

  const reqKp = kp * scale;
  const reqKd = kd * scale;
  const invDt072 = 0.72 / dt;
  const effIx = Math.max(0.0008, _inertia.x) + extraInertia;
  const effIy = Math.max(0.0008, _inertia.y) + extraInertia;
  const effIz = Math.max(0.0008, _inertia.z) + extraInertia;

  const kdX = Math.min(reqKd, effIx * invDt072);
  const kdY = Math.min(reqKd, effIy * invDt072);
  const kdZ = Math.min(reqKd, effIz * invDt072);

  if (stabilizeLowInertiaAxes) {
    const maxKpFactor = Math.min(2800, 0.82 / (dt * dt));
    const kpX = Math.min(reqKp, effIx * maxKpFactor);
    const kpY = Math.min(reqKp, effIy * maxKpFactor);
    const kpZ = Math.min(reqKp, effIz * maxKpFactor);

    _localSpring.copy(_axis).multiplyScalar(angle).applyQuaternion(_invPWorldQuat);
    _torque
      .set(
        kpX * _localSpring.x - kdX * _localAngVel.x,
        kpY * _localSpring.y - kdY * _localAngVel.y,
        kpZ * _localSpring.z - kdZ * _localAngVel.z,
      )
      .applyQuaternion(_pWorldQuat);
  } else {
    _localDamp
      .set(-kdX * _localAngVel.x, -kdY * _localAngVel.y, -kdZ * _localAngVel.z)
      .applyQuaternion(_pWorldQuat);

    _torque.copy(_axis).multiplyScalar(angle * reqKp).add(_localDamp);
  }

  const lenSq = _torque.lengthSq();
  const maxAllowed = maxTorque * scale;
  if (lenSq > maxAllowed * maxAllowed) {
    _torque.multiplyScalar(maxAllowed / Math.sqrt(lenSq));
  }

  body.applyTorqueImpulse(
    { x: _torque.x * dt, y: _torque.y * dt, z: _torque.z * dt },
    true,
  );
}

/**
 * Applies a dt-consistent exponential velocity-matching impulse to track target velocities
 * without overshoot across any physics timestep or substep configuration.
 *
 * @param accelRate Exponential tracking rate (1/s)
 * @param maxForce Continuous maximum force (N)
 * @param dt Fixed physics substep duration (seconds)
 */
export function applyLinearVelocityAssist(
  body: RAPIER.RigidBody,
  targetVx: number,
  targetVy: number | null,
  targetVz: number,
  accelRate: number,
  maxForce: number,
  dt: number,
): void {
  if (dt <= 1e-6 || maxForce <= 0.001) return;

  const lv = body.linvel();
  const mass = body.mass();
  // Exact discrete exponential relaxation factor bounded strictly in [0, 1)
  const alpha = 1 - Math.exp(-accelRate * dt);

  let ix = (targetVx - lv.x) * mass * alpha;
  let iy = targetVy !== null ? (targetVy - lv.y) * mass * alpha : 0;
  let iz = (targetVz - lv.z) * mass * alpha;

  const maxImpulse = maxForce * dt;
  const mag = Math.hypot(ix, iy, iz);
  if (mag > maxImpulse && mag > 1e-6) {
    const s = maxImpulse / mag;
    ix *= s;
    iy *= s;
    iz *= s;
  }

  body.applyImpulse({ x: ix, y: iy, z: iz }, true);
}

/**
 * Applies a Newton's 3rd Law internal spring-damper between a child segment (e.g. hand)
 * and its reaction torso segment (e.g. chest). Damping uses relative velocity so whole-body
 * locomotion does not experience arm drag, and equal-and-opposite impulse prevents idle drift.
 *
 * @param stiffness Continuous spring stiffness (N/m)
 * @param damping Continuous spring damping (N*s/m)
 * @param maxForce Continuous maximum force (N)
 * @param dt Fixed physics substep duration (seconds)
 * @param extraChildMass Optional held weapon mass (kg)
 */
export function applyInternalPositionSpring(
  childBody: RAPIER.RigidBody,
  reactionBody: RAPIER.RigidBody,
  targetPos: THREE.Vector3,
  stiffness: number,
  damping: number,
  maxForce: number,
  dt: number,
  extraChildMass = 0,
): void {
  if (dt <= 1e-6 || maxForce <= 0.001) return;

  const p = childBody.translation();
  const v = childBody.linvel();
  const rv = reactionBody.linvel();

  const relVx = v.x - rv.x;
  const relVy = v.y - rv.y;
  const relVz = v.z - rv.z;

  const m1 = childBody.mass() + extraChildMass;
  const m2 = reactionBody.mass();
  const reducedMass = (m1 * m2) / Math.max(0.01, m1 + m2);
  const safeDamping = Math.min(damping, (0.72 * reducedMass) / dt);

  let fx = (targetPos.x - p.x) * stiffness - relVx * safeDamping;
  let fy = (targetPos.y - p.y) * stiffness - relVy * safeDamping;
  let fz = (targetPos.z - p.z) * stiffness - relVz * safeDamping;

  const mag = Math.hypot(fx, fy, fz);
  if (mag > maxForce && mag > 1e-6) {
    const s = maxForce / mag;
    fx *= s;
    fy *= s;
    fz *= s;
  }

  const ix = fx * dt;
  const iy = fy * dt;
  const iz = fz * dt;

  childBody.applyImpulse({ x: ix, y: iy, z: iz }, true);
  reactionBody.applyImpulse({ x: -ix, y: -iy, z: -iz }, true);
}

/**
 * Smoothly caps angular velocity above a physical safety ceiling without abrupt zeroing,
 * preventing energy runaway during rapid wrist flicks or high-mass weapon collisions.
 */
export function softClampBodyAngularVelocity(
  body: RAPIER.RigidBody,
  maxAngVel: number,
): void {
  const av = body.angvel();
  const magSq = av.x * av.x + av.y * av.y + av.z * av.z;
  if (magSq <= maxAngVel * maxAngVel) return;
  const mag = Math.sqrt(magSq);
  const scale = maxAngVel / mag;
  body.setAngvel({ x: av.x * scale, y: av.y * scale, z: av.z * scale }, true);
}

// ============================================================================
// Phase 1 Joint-Space Relative PD, Swing-Twist Limits & Command Buffer
// ============================================================================

export interface RelativeJointLimits {
  swingPitchMax: number;
  swingRollMax: number;
  twistMin: number;
  twistMax: number;
  limitKp: number;
  limitKd: number;
  muscleMaxOmega?: number;
}

const _parentQuat = new THREE.Quaternion();
const _childQuat = new THREE.Quaternion();
const _relQuat = new THREE.Quaternion();
const _targetRelQuat = new THREE.Quaternion();
const _swingQ = new THREE.Quaternion();
const _twistQ = new THREE.Quaternion();
const _parentAngVel = new THREE.Vector3();
const _childAngVel = new THREE.Vector3();
const _relAngVel = new THREE.Vector3();
const _localRelAngVel = new THREE.Vector3();
const _worldAxis = new THREE.Vector3();
const _localVec = new THREE.Vector3();
const _limitTorqueParent = new THREE.Vector3();
const _limitTorqueWorld = new THREE.Vector3();
const _ffTorque = new THREE.Vector3();
const _parentInertia = { x: 0.02, y: 0.02, z: 0.02 };
const _childInertia = { x: 0.01, y: 0.01, z: 0.01 };
const _pLocalFrameParent = new THREE.Quaternion();
const _pWorldFrameParent = new THREE.Quaternion();
const _pLocalFrameChild = new THREE.Quaternion();
const _pWorldFrameChild = new THREE.Quaternion();
const _anchorDiff = new THREE.Vector3();
const _gravForce = new THREE.Vector3();

const _LOCAL_Y_AXIS = new THREE.Vector3(0, 1, 0);

const _qCanonical = new THREE.Quaternion();

/**
 * Standard zero-allocation swing-twist decomposition of `q` around unit `twistAxis`.
 * Guarantees `q_canonical === outSwing * outTwist` with `outSwing.w >= 0` and `outTwist.w >= 0`.
 */
export function decomposeSwingTwist(
  q: THREE.Quaternion,
  twistAxis: THREE.Vector3,
  outSwing: THREE.Quaternion,
  outTwist: THREE.Quaternion,
): void {
  if (q.w < 0) {
    _qCanonical.set(-q.x, -q.y, -q.z, -q.w);
  } else {
    _qCanonical.copy(q);
  }
  const dot =
    _qCanonical.x * twistAxis.x +
    _qCanonical.y * twistAxis.y +
    _qCanonical.z * twistAxis.z;
  outTwist.set(twistAxis.x * dot, twistAxis.y * dot, twistAxis.z * dot, _qCanonical.w);
  const lenSq = outTwist.lengthSq();
  if (lenSq < 1e-10) {
    outTwist.set(0, 0, 0, 1);
  } else {
    const inv = 1 / Math.sqrt(lenSq);
    outTwist.set(outTwist.x * inv, outTwist.y * inv, outTwist.z * inv, outTwist.w * inv);
  }
  if (outTwist.w < 0) {
    outTwist.set(-outTwist.x, -outTwist.y, -outTwist.z, -outTwist.w);
  }
  // q = swing * twist => swing = q * conjugate(twist)
  _errQuat.copy(outTwist).conjugate();
  outSwing.copy(_qCanonical).multiply(_errQuat).normalize();
  if (outSwing.w < 0) {
    outSwing.set(-outSwing.x, -outSwing.y, -outSwing.z, -outSwing.w);
  }
}

/**
 * Measures signed twist angle around `twistAxis` from normalized `twistQuat` in [-PI, PI].
 */
export function getTwistAngleRad(twistQuat: THREE.Quaternion, twistAxis: THREE.Vector3): number {
  const dot = twistQuat.x * twistAxis.x + twistQuat.y * twistAxis.y + twistQuat.z * twistAxis.z;
  const w = twistQuat.w;
  const ang = 2 * Math.atan2(dot, w);
  if (ang > Math.PI) return ang - Math.PI * 2;
  if (ang < -Math.PI) return ang + Math.PI * 2;
  return ang;
}

/**
 * Computes gravity feed-forward torque `r x (m * g)` about a joint anchor world position
 * to counter gravity sag on suspended limbs and weapons without inflating PD stiffness.
 */
export function computeGravityFeedforwardTorque(
  anchorWorldPos: THREE.Vector3,
  childBody: RAPIER.RigidBody,
  downstreamMassKg: number,
  gravityAccel = 9.81,
  outTorque: THREE.Vector3 = _ffTorque,
): THREE.Vector3 {
  const cp = childBody.worldCom();
  _anchorDiff.set(cp.x - anchorWorldPos.x, cp.y - anchorWorldPos.y, cp.z - anchorWorldPos.z);
  // Required upward support force is +downstreamMassKg * g; torque = r x (+m*g)
  _gravForce.set(0, downstreamMassKg * gravityAccel, 0);
  outTorque.crossVectors(_anchorDiff, _gravForce);
  return outTorque;
}

/**
 * Applies a Newton's 3rd Law relative joint-space PD torque between `parentBody` and `childBody`.
 * Positive torque acts on `childBody` and exact equal-and-opposite `-torque` reacts on `parentBody`,
 * preventing world-frame artificial stability and decoupling limb posture from torso lean.
 */
export function applyRelativeJointPD(
  parentBody: RAPIER.RigidBody,
  childBody: RAPIER.RigidBody,
  targetRelQuat: THREE.Quaternion,
  kp: number,
  kd: number,
  maxTorque: number,
  dt: number,
  scale = 1,
  extraChildInertia = 0,
  limits?: RelativeJointLimits,
  feedforwardTorque?: THREE.Vector3,
): void {
  if (scale <= 0.001 || dt <= 1e-6) return;

  const pr = parentBody.rotation();
  const cr = childBody.rotation();
  _parentQuat.set(pr.x, pr.y, pr.z, pr.w).normalize();
  _childQuat.set(cr.x, cr.y, cr.z, cr.w).normalize();

  // Current relative orientation: q_rel = inv(q_parent) * q_child
  _invPWorldQuat.copy(_parentQuat).invert();
  _relQuat.copy(_invPWorldQuat).multiply(_childQuat).normalize();
  _targetRelQuat.copy(targetRelQuat).normalize();

  if (_relQuat.dot(_targetRelQuat) < 0) {
    _targetRelQuat.set(
      -_targetRelQuat.x,
      -_targetRelQuat.y,
      -_targetRelQuat.z,
      -_targetRelQuat.w,
    );
  }

  // World target quaternion: q_target_world = q_parent * targetRelQuat
  _targetQuat.copy(_parentQuat).multiply(_targetRelQuat).normalize();
  if (_childQuat.dot(_targetQuat) < 0) {
    _targetQuat.set(-_targetQuat.x, -_targetQuat.y, -_targetQuat.z, -_targetQuat.w);
  }

  // Shortest-arc error in world frame: err = targetWorld * inv(childWorld)
  _errQuat.copy(_childQuat).invert().premultiply(_targetQuat);
  const clampedW = THREE.MathUtils.clamp(_errQuat.w, -1, 1);
  const angle = 2 * Math.acos(clampedW);
  if (angle > 0.0004) {
    const s = Math.sqrt(Math.max(1e-8, 1 - clampedW * clampedW));
    _axis.set(_errQuat.x / s, _errQuat.y / s, _errQuat.z / s);
  } else {
    _axis.set(0, 0, 0);
  }

  const pav = parentBody.angvel();
  const cav = childBody.angvel();
  _parentAngVel.set(pav.x, pav.y, pav.z);
  _childAngVel.set(cav.x, cav.y, cav.z);
  _relAngVel.copy(_childAngVel).sub(_parentAngVel);

  // Compute per-axis reduced inertia (Ic * Ip) / (Ic + Ip) across parent and child
  childBody.principalInertia(_childInertia);
  parentBody.principalInertia(_parentInertia);
  const cpf = childBody.principalInertiaLocalFrame();
  _pLocalFrameChild.set(cpf.x, cpf.y, cpf.z, cpf.w);
  _pWorldFrameChild.copy(_childQuat).multiply(_pLocalFrameChild);
  _pLocalFrameParent.copy(_pWorldFrameChild).invert();

  const childIx = Math.max(0.0005, _childInertia.x) + extraChildInertia;
  const childIy = Math.max(0.0005, _childInertia.y) + extraChildInertia;
  const childIz = Math.max(0.0005, _childInertia.z) + extraChildInertia;
  const parentIx = Math.max(0.0005, _parentInertia.x);
  const parentIy = Math.max(0.0005, _parentInertia.y);
  const parentIz = Math.max(0.0005, _parentInertia.z);
  const effIx = (childIx * parentIx) / (childIx + parentIx);
  const effIy = (childIy * parentIy) / (childIy + parentIy);
  const effIz = (childIz * parentIz) / (childIz + parentIz);

  const invDt115 = 1.15 / dt;
  const reqKp = kp * scale;
  const reqKd = kd * scale;

  const kdX = Math.min(reqKd, effIx * invDt115);
  const kdY = Math.min(reqKd, effIy * invDt115);
  const kdZ = Math.min(reqKd, effIz * invDt115);

  // Use a timestep-consistent ceiling (>= 60Hz reference) so higher substeps don't alter effective stiffness
  const kpStableDt = Math.max(dt, 1 / 60);
  const maxKpFactor = 1.25 / (kpStableDt * kpStableDt);
  const kpX = Math.min(reqKp, effIx * maxKpFactor);
  const kpY = Math.min(reqKp, effIy * maxKpFactor);
  const kpZ = Math.min(reqKp, effIz * maxKpFactor);

  _localSpring.copy(_axis).multiplyScalar(angle).applyQuaternion(_pLocalFrameParent);
  _localAngVel.copy(_relAngVel).applyQuaternion(_pLocalFrameParent);
  _torque
    .set(
      kpX * _localSpring.x - kdX * _localAngVel.x,
      kpY * _localSpring.y - kdY * _localAngVel.y,
      kpZ * _localSpring.z - kdZ * _localAngVel.z,
    )
    .applyQuaternion(_pWorldFrameChild);

  if (feedforwardTorque) {
    _torque.add(feedforwardTorque);
  }

  // Optional swing-twist anatomical soft limit wall (bounded for discrete stability)
  if (limits) {
    decomposeSwingTwist(_relQuat, _LOCAL_Y_AXIS, _swingQ, _twistQ);
    _limitTorqueParent.set(0, 0, 0);

    const safeLimKpY = Math.min(limits.limitKp, effIy * maxKpFactor);
    const safeLimKdY = Math.min(limits.limitKd, effIy * invDt115);
    const safeLimKpXZ = Math.min(limits.limitKp, Math.min(effIx, effIz) * maxKpFactor);
    const safeLimKdXZ = Math.min(limits.limitKd, Math.min(effIx, effIz) * invDt115);

    const twistAng = getTwistAngleRad(_twistQ, _LOCAL_Y_AXIS);
    _localVec.copy(_relAngVel).applyQuaternion(_invPWorldQuat);
    if (twistAng > limits.twistMax) {
      const pen = twistAng - limits.twistMax;
      _limitTorqueParent.y -= safeLimKpY * pen + safeLimKdY * Math.max(0, _localVec.y);
    } else if (twistAng < limits.twistMin) {
      const pen = twistAng - limits.twistMin;
      _limitTorqueParent.y -= safeLimKpY * pen + safeLimKdY * Math.min(0, _localVec.y);
    }

    const swW = THREE.MathUtils.clamp(_swingQ.w, -1, 1);
    const swAng = 2 * Math.acos(swW);
    if (swAng > 0.002) {
      const invS = 1 / Math.sqrt(Math.max(1e-8, 1 - swW * swW));
      const rx = _swingQ.x * invS * swAng;
      const rz = _swingQ.z * invS * swAng;
      const a = Math.max(0.05, limits.swingPitchMax);
      const b = Math.max(0.05, limits.swingRollMax);
      const ellip = Math.hypot(rx / a, rz / b);
      if (ellip > 1.0) {
        const excess = ellip - 1.0;
        const gradX = rx / (a * a * ellip);
        const gradZ = rz / (b * b * ellip);
        const gradLen = Math.max(1e-6, Math.hypot(gradX, gradZ));
        const nx = gradX / gradLen;
        const nz = gradZ / gradLen;
        const penRad = excess * Math.min(a, b);
        const velOut = _localVec.x * nx + _localVec.z * nz;
        const wallMag = safeLimKpXZ * penRad + safeLimKdXZ * Math.max(0, velOut);
        _limitTorqueParent.x -= wallMag * nx;
        _limitTorqueParent.z -= wallMag * nz;
      }
    }

    if (_limitTorqueParent.lengthSq() > 1e-8) {
      _limitTorqueWorld.copy(_limitTorqueParent).applyQuaternion(_parentQuat);
      _torque.add(_limitTorqueWorld);
    }
  }

  // Muscle torque-velocity curve + torque cap
  let cap = maxTorque * scale;
  if (limits?.muscleMaxOmega && limits.muscleMaxOmega > 0.1) {
    const tMagSq = _torque.lengthSq();
    if (tMagSq > 1e-8) {
      const invT = 1 / Math.sqrt(tMagSq);
      const dirVel =
        (_torque.x * _relAngVel.x + _torque.y * _relAngVel.y + _torque.z * _relAngVel.z) * invT;
      if (dirVel > 0) {
        const velFactor = Math.max(0.15, 1 - dirVel / limits.muscleMaxOmega);
        cap *= velFactor;
      }
    }
  }

  const lenSq = _torque.lengthSq();
  if (lenSq > cap * cap && lenSq > 1e-10) {
    _torque.multiplyScalar(cap / Math.sqrt(lenSq));
  }

  const ix = _torque.x * dt;
  const iy = _torque.y * dt;
  const iz = _torque.z * dt;
  childBody.applyTorqueImpulse({ x: ix, y: iy, z: iz }, true);
  parentBody.applyTorqueImpulse({ x: -ix, y: -iy, z: -iz }, true);
}

/**
 * Applies a pure 1-DOF relative hinge PD torque along `localHingeAxis` between `parentBody`
 * and `childBody`, eliminating off-axis torque fights with Rapier revolute joints.
 */
export function applyRevoluteHingePD(
  parentBody: RAPIER.RigidBody,
  childBody: RAPIER.RigidBody,
  localHingeAxis: THREE.Vector3,
  targetAngleRad: number,
  kp: number,
  kd: number,
  maxTorque: number,
  dt: number,
  minAngleRad = -Math.PI,
  maxAngleRad = Math.PI,
  scale = 1,
  muscleMaxOmega = 24,
  feedforwardTorqueScalar = 0,
): number {
  if (dt <= 1e-6) return 0;

  const pr = parentBody.rotation();
  const cr = childBody.rotation();
  _parentQuat.set(pr.x, pr.y, pr.z, pr.w).normalize();
  _childQuat.set(cr.x, cr.y, cr.z, cr.w).normalize();
  _invPWorldQuat.copy(_parentQuat).invert();
  _relQuat.copy(_invPWorldQuat).multiply(_childQuat).normalize();

  decomposeSwingTwist(_relQuat, localHingeAxis, _swingQ, _twistQ);
  const currentAngle = getTwistAngleRad(_twistQ, localHingeAxis);
  if (scale <= 0.001) return currentAngle;

  _worldAxis.copy(localHingeAxis).applyQuaternion(_parentQuat).normalize();
  const pav = parentBody.angvel();
  const cav = childBody.angvel();
  const omegaRel =
    (cav.x - pav.x) * _worldAxis.x +
    (cav.y - pav.y) * _worldAxis.y +
    (cav.z - pav.z) * _worldAxis.z;

  childBody.principalInertia(_childInertia);
  parentBody.principalInertia(_parentInertia);
  const cpf = childBody.principalInertiaLocalFrame();
  _pLocalFrameChild.set(cpf.x, cpf.y, cpf.z, cpf.w);
  _pWorldFrameChild.copy(_childQuat).multiply(_pLocalFrameChild);
  _pLocalFrameParent.copy(_pWorldFrameChild).invert();
  _localVec.copy(_worldAxis).applyQuaternion(_pLocalFrameParent);
  const ic = Math.max(
    0.001,
    _childInertia.x * _localVec.x * _localVec.x +
      _childInertia.y * _localVec.y * _localVec.y +
      _childInertia.z * _localVec.z * _localVec.z,
  );

  const ppf = parentBody.principalInertiaLocalFrame();
  _pLocalFrameParent.set(ppf.x, ppf.y, ppf.z, ppf.w);
  _pWorldFrameParent.copy(_parentQuat).multiply(_pLocalFrameParent);
  _pLocalFrameParent.copy(_pWorldFrameParent).invert();
  _localVec.copy(_worldAxis).applyQuaternion(_pLocalFrameParent);
  const ip = Math.max(
    0.005,
    _parentInertia.x * _localVec.x * _localVec.x +
      _parentInertia.y * _localVec.y * _localVec.y +
      _parentInertia.z * _localVec.z * _localVec.z,
  );
  const effI = (ic * ip) / (ic + ip);

  const safeKd = Math.min(kd * scale, (0.72 * effI) / dt);
  const safeKp = Math.min(kp * scale, (0.82 * effI) / (dt * dt));

  const clampedTarget = THREE.MathUtils.clamp(targetAngleRad, minAngleRad, maxAngleRad);
  let tau = safeKp * (clampedTarget - currentAngle) - safeKd * omegaRel + feedforwardTorqueScalar;

  // Soft anatomical hinge limit wall (bounded by effI/dt for discrete stability)
  const safeLimKp = Math.min(110, (0.82 * effI) / (dt * dt));
  const safeLimKd = Math.min(4.5, (0.72 * effI) / dt);
  if (currentAngle > maxAngleRad) {
    tau -= safeLimKp * (currentAngle - maxAngleRad) + safeLimKd * Math.max(0, omegaRel);
  } else if (currentAngle < minAngleRad) {
    tau -= safeLimKp * (currentAngle - minAngleRad) + safeLimKd * Math.min(0, omegaRel);
  }

  let cap = maxTorque * scale;
  if (muscleMaxOmega > 0.1) {
    const dirVel = tau >= 0 ? omegaRel : -omegaRel;
    if (dirVel > 0) {
      cap *= Math.max(0.15, 1 - dirVel / muscleMaxOmega);
    }
  }
  tau = THREE.MathUtils.clamp(tau, -cap, cap);

  const imp = tau * dt;
  const ix = _worldAxis.x * imp;
  const iy = _worldAxis.y * imp;
  const iz = _worldAxis.z * imp;
  childBody.applyTorqueImpulse({ x: ix, y: iy, z: iz }, true);
  parentBody.applyTorqueImpulse({ x: -ix, y: -iy, z: -iz }, true);

  return currentAngle;
}

// ============================================================================
// Pre-Allocated JointCommandBuffer (Zero Hot-Loop Allocations)
// ============================================================================

export type JointCommandMode = 'none' | 'relative_pd' | 'hinge' | 'world_pd';

export interface JointCommand {
  active: boolean;
  mode: JointCommandMode;
  parentBody: RAPIER.RigidBody | null;
  childBody: RAPIER.RigidBody | null;
  targetQuat: THREE.Quaternion;
  targetAngle: number;
  hingeAxis: THREE.Vector3;
  hingeMin: number;
  hingeMax: number;
  kp: number;
  kd: number;
  maxTorque: number;
  scale: number;
  extraChildInertia: number;
  stabilizeLowInertiaAxes: boolean;
  limits?: RelativeJointLimits;
  feedforwardTorque: THREE.Vector3;
  hasFeedforwardTorque: boolean;
  feedforwardScalar: number;
  measuredAngle: number;
}

export class JointCommandBuffer {
  private readonly commands: JointCommand[] = [];
  private readonly byKey = new Map<string, JointCommand>();

  constructor(jointKeys: readonly string[]) {
    for (const key of jointKeys) {
      const cmd: JointCommand = {
        active: false,
        mode: 'none',
        parentBody: null,
        childBody: null,
        targetQuat: new THREE.Quaternion(),
        targetAngle: 0,
        hingeAxis: new THREE.Vector3(1, 0, 0),
        hingeMin: -Math.PI,
        hingeMax: Math.PI,
        kp: 0,
        kd: 0,
        maxTorque: 0,
        scale: 1,
        extraChildInertia: 0,
        stabilizeLowInertiaAxes: false,
        limits: undefined,
        feedforwardTorque: new THREE.Vector3(),
        hasFeedforwardTorque: false,
        feedforwardScalar: 0,
        measuredAngle: 0,
      };
      this.commands.push(cmd);
      this.byKey.set(key, cmd);
    }
  }

  clear(): void {
    for (let i = 0; i < this.commands.length; i++) {
      const cmd = this.commands[i];
      cmd.active = false;
      cmd.mode = 'none';
      cmd.hasFeedforwardTorque = false;
      cmd.feedforwardScalar = 0;
      cmd.extraChildInertia = 0;
      cmd.stabilizeLowInertiaAxes = false;
      cmd.limits = undefined;
    }
  }

  setRelativePD(
    key: string,
    parentBody: RAPIER.RigidBody,
    childBody: RAPIER.RigidBody,
    targetRelQuat: THREE.Quaternion,
    kp: number,
    kd: number,
    maxTorque: number,
    scale = 1,
    limits?: RelativeJointLimits,
    extraChildInertia = 0,
    feedforwardTorque?: THREE.Vector3,
  ): void {
    const cmd = this.byKey.get(key);
    if (!cmd) return;
    cmd.active = true;
    cmd.mode = 'relative_pd';
    cmd.parentBody = parentBody;
    cmd.childBody = childBody;
    cmd.targetQuat.copy(targetRelQuat);
    cmd.kp = kp;
    cmd.kd = kd;
    cmd.maxTorque = maxTorque;
    cmd.scale = scale;
    cmd.limits = limits;
    cmd.extraChildInertia = extraChildInertia;
    if (feedforwardTorque) {
      cmd.feedforwardTorque.copy(feedforwardTorque);
      cmd.hasFeedforwardTorque = true;
    } else {
      cmd.hasFeedforwardTorque = false;
    }
  }

  setRevoluteHinge(
    key: string,
    parentBody: RAPIER.RigidBody,
    childBody: RAPIER.RigidBody,
    hingeAxis: THREE.Vector3,
    targetAngleRad: number,
    kp: number,
    kd: number,
    maxTorque: number,
    minAngleRad: number,
    maxAngleRad: number,
    scale = 1,
    feedforwardScalar = 0,
  ): void {
    const cmd = this.byKey.get(key);
    if (!cmd) return;
    cmd.active = true;
    cmd.mode = 'hinge';
    cmd.parentBody = parentBody;
    cmd.childBody = childBody;
    cmd.hingeAxis.copy(hingeAxis);
    cmd.targetAngle = targetAngleRad;
    cmd.kp = kp;
    cmd.kd = kd;
    cmd.maxTorque = maxTorque;
    cmd.hingeMin = minAngleRad;
    cmd.hingeMax = maxAngleRad;
    cmd.scale = scale;
    cmd.feedforwardScalar = feedforwardScalar;
  }

  setWorldPD(
    key: string,
    body: RAPIER.RigidBody,
    targetWorldQuat: THREE.Quaternion,
    kp: number,
    kd: number,
    maxTorque: number,
    scale = 1,
    extraInertia = 0,
    stabilizeLowInertiaAxes = false,
  ): void {
    const cmd = this.byKey.get(key);
    if (!cmd) return;
    cmd.active = true;
    cmd.mode = 'world_pd';
    cmd.parentBody = null;
    cmd.childBody = body;
    cmd.targetQuat.copy(targetWorldQuat);
    cmd.kp = kp;
    cmd.kd = kd;
    cmd.maxTorque = maxTorque;
    cmd.scale = scale;
    cmd.extraChildInertia = extraInertia;
    cmd.stabilizeLowInertiaAxes = stabilizeLowInertiaAxes;
  }

  getMeasuredAngle(key: string): number {
    return this.byKey.get(key)?.measuredAngle ?? 0;
  }

  flush(dt: number): void {
    for (let i = 0; i < this.commands.length; i++) {
      const cmd = this.commands[i];
      if (!cmd.active || !cmd.childBody) continue;
      if (cmd.mode === 'relative_pd' && cmd.parentBody) {
        applyRelativeJointPD(
          cmd.parentBody,
          cmd.childBody,
          cmd.targetQuat,
          cmd.kp,
          cmd.kd,
          cmd.maxTorque,
          dt,
          cmd.scale,
          cmd.extraChildInertia,
          cmd.limits,
          cmd.hasFeedforwardTorque ? cmd.feedforwardTorque : undefined,
        );
      } else if (cmd.mode === 'hinge' && cmd.parentBody) {
        cmd.measuredAngle = applyRevoluteHingePD(
          cmd.parentBody,
          cmd.childBody,
          cmd.hingeAxis,
          cmd.targetAngle,
          cmd.kp,
          cmd.kd,
          cmd.maxTorque,
          dt,
          cmd.hingeMin,
          cmd.hingeMax,
          cmd.scale,
          24,
          cmd.feedforwardScalar,
        );
      } else if (cmd.mode === 'world_pd') {
        applyOrientationPDTorque(
          cmd.childBody,
          cmd.targetQuat,
          cmd.kp,
          cmd.kd,
          cmd.maxTorque,
          dt,
          cmd.scale,
          cmd.extraChildInertia,
          cmd.stabilizeLowInertiaAxes,
        );
      }
      cmd.active = false;
    }
  }
}

