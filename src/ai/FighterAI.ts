import * as THREE from 'three';
import type { ActiveRagdoll, FighterControlIntent } from '../humanoid/ActiveRagdoll';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { WeaponInstance } from '../weapons/WeaponInstance';

export type AIState =
  | 'APPROACH'
  | 'CIRCLE'
  | 'WINDUP'
  | 'STRIKE'
  | 'THRUST'
  | 'BLOCK_PARRY'
  | 'DODGE'
  | 'RECOVER'
  | 'SEEK_WEAPON'
  | 'CAPTURE_ZONE';

export interface AIConfig {
  aggression: number; // 0.3 .. 1.0
  parrySkill: number; // 0.2 .. 0.95
  reactionSpeed: number; // 0.4 .. 1.0
  preferredRange: number;
}

export interface AIUpdateOptions {
  allFighters?: Iterable<ActiveRagdoll>;
  kotaTargetPos?: THREE.Vector3 | null;
  kotaZoneOwnerTeam?: number | null;
  kotaZoneRadius?: number;
  passive?: boolean;
}

const _selfPos = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _side = new THREE.Vector3();
const _wpPos = new THREE.Vector3();
const _otherPos = new THREE.Vector3();

export function findNearestEnemy(
  self: ActiveRagdoll,
  fighters: Iterable<ActiveRagdoll>,
): ActiveRagdoll | null {
  self.getPosition(_selfPos);
  let best: ActiveRagdoll | null = null;
  let bestDistSq = Infinity;
  for (const other of fighters) {
    if (other === self || other.isDead) continue;
    if (other.teamId === self.teamId) continue;
    other.getPosition(_otherPos);
    const dSq = _selfPos.distanceToSquared(_otherPos);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = other;
    }
  }
  return best;
}

export class FighterAI {
  public state: AIState = 'APPROACH';
  private stateTimer = 0;
  private decisionCooldown = 0;
  private circleDir = 1;
  private swingDir = 1;
  private swingPitch = 0;
  private facingYaw = 0;
  private targetWeapon: WeaponInstance | null = null;

  constructor(
    public readonly fighter: ActiveRagdoll,
    public readonly config: AIConfig,
  ) {
    this.circleDir = Math.random() > 0.5 ? 1 : -1;
    this.facingYaw = fighter.getFacingYaw();
  }

  public update(
    dt: number,
    explicitTarget: ActiveRagdoll | null,
    allWeapons: WeaponInstance[],
    physics: PhysicsWorld,
    options?: AIUpdateOptions,
  ): FighterControlIntent {
    const intent: FighterControlIntent = {
      moveX: 0,
      moveZ: 0,
      facingYaw: this.facingYaw,
      jumpPressed: false,
      arm: {
        aimYaw: this.facingYaw,
        aimPitch: 0,
        swingX: 0,
        swingY: 0,
        attackHeld: false,
        defendHeld: false,
        thrustActive: false,
        leftPunchActive: false,
      },
    };

    if (this.fighter.isDead) return intent;

    if (this.fighter.isKnockedDown) {
      this.state = 'RECOVER';
      return intent;
    }

    const target =
      options?.allFighters
        ? findNearestEnemy(this.fighter, options.allFighters)
        : explicitTarget && !explicitTarget.isDead && explicitTarget.teamId !== this.fighter.teamId
          ? explicitTarget
          : null;

    this.fighter.getPosition(_selfPos);

    if (options?.passive) {
      if (target) {
        target.getPosition(_targetPos);
        _toTarget.copy(_targetPos).sub(_selfPos);
        _toTarget.y = 0;
        if (_toTarget.lengthSq() > 0.01) {
          _toTarget.normalize();
          this.facingYaw = Math.atan2(-_toTarget.x, -_toTarget.z);
          intent.facingYaw = this.facingYaw;
          intent.arm.aimYaw = this.facingYaw;
        }
      }
      this.state = 'CIRCLE';
      return intent;
    }

    // King of the Arena objective steering when zone is unowned / enemy-held and no enemy is close
    if (options?.kotaTargetPos) {
      const zonePos = options.kotaTargetPos;
      const zoneRadius = options.kotaZoneRadius ?? 4.2;
      const distToZone = Math.hypot(_selfPos.x - zonePos.x, _selfPos.z - zonePos.z);
      let enemyDist = Infinity;
      if (target) {
        target.getPosition(_targetPos);
        enemyDist = Math.hypot(_targetPos.x - _selfPos.x, _targetPos.z - _selfPos.z);
      }
      const needZone =
        options.kotaZoneOwnerTeam !== this.fighter.teamId &&
        distToZone > zoneRadius * 0.72 &&
        enemyDist > 3.6;

      if (needZone) {
        this.state = 'CAPTURE_ZONE';
        _toTarget.set(zonePos.x - _selfPos.x, 0, zonePos.z - _selfPos.z);
        if (_toTarget.lengthSq() > 0.01) {
          _toTarget.normalize();
          const desiredYaw = Math.atan2(-_toTarget.x, -_toTarget.z);
          let yawDiff = desiredYaw - this.facingYaw;
          while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
          while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
          this.facingYaw += yawDiff * Math.min(1, dt * 6);
          intent.facingYaw = this.facingYaw;
          intent.arm.aimYaw = this.facingYaw;
          intent.moveX = _toTarget.x * 0.92;
          intent.moveZ = _toTarget.z * 0.92;
        }
        return intent;
      }
    }

    if (!target || target.isDead) {
      this.state = 'CIRCLE';
      return intent;
    }

    target.getPosition(_targetPos);
    _toTarget.copy(_targetPos).sub(_selfPos);
    _toTarget.y = 0;
    const dist = _toTarget.length();
    if (dist > 0.01) {
      _toTarget.divideScalar(dist);
    } else {
      _toTarget.set(0, 0, -1);
    }

    // Smooth yaw facing toward target (-Z forward convention -> atan2(-x, -z))
    const desiredYaw = Math.atan2(-_toTarget.x, -_toTarget.z);
    let yawDiff = desiredYaw - this.facingYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.facingYaw += yawDiff * Math.min(1, dt * (5 + this.config.reactionSpeed * 4));
    intent.facingYaw = this.facingYaw;
    intent.arm.aimYaw = this.facingYaw;

    _side.set(-_toTarget.z, 0, _toTarget.x);

    this.stateTimer -= dt;
    this.decisionCooldown -= dt;

    const rightWep = this.fighter.armController.rightWeapon;
    const leftWep = this.fighter.armController.leftWeapon;
    const isUnarmed = !rightWep && !leftWep;
    const weaponPreferred = rightWep ? rightWep.spec.preferredAiRange : this.config.preferredRange;
    const effectiveRange = isUnarmed ? Math.min(this.config.preferredRange, 1.15) : weaponPreferred;

    if (isUnarmed) {
      intent.arm.rightHandPose = 'fist';
      intent.arm.leftHandPose = 'fist';
    }

    // 1. Disarmed check: seek nearest dropped weapon (if none exists, keep unarmed brawl)
    if (!rightWep) {
      const nearby = this.fighter.armController.findNearestGrabbableWeapon(
        allWeapons,
        'right',
        7.5,
      );
      if (nearby) {
        this.targetWeapon = nearby;
        this.state = 'SEEK_WEAPON';
      }
    }

    if (this.state === 'SEEK_WEAPON') {
      if (
        !this.targetWeapon ||
        this.targetWeapon.ownerId !== null ||
        this.fighter.armController.rightWeapon !== null
      ) {
        this.targetWeapon = null;
        this.state = 'APPROACH';
      } else {
        const wp = this.targetWeapon.body.translation();
        _wpPos.set(wp.x, wp.y, wp.z);
        const toW = _wpPos.sub(_selfPos);
        toW.y = 0;
        const wDist = toW.length();
        if (wDist < 1.35) {
          this.fighter.armController.grabWeapon(physics, this.targetWeapon, 'right');
          this.targetWeapon = null;
          this.state = 'APPROACH';
        } else {
          toW.normalize();
          intent.moveX = toW.x * 0.95;
          intent.moveZ = toW.z * 0.95;
          this.facingYaw = Math.atan2(-toW.x, -toW.z);
          intent.facingYaw = this.facingYaw;
          intent.arm.aimYaw = this.facingYaw;
        }
        return intent;
      }
    }

    // 2. React to incoming attacks from target
    const targetWeapon = target.armController.rightWeapon;
    const incomingThreat =
      dist < 2.85 &&
      targetWeapon !== null &&
      targetWeapon.sweetSpotVelocity.lengthSq() > 10;

    if (
      incomingThreat &&
      this.state !== 'BLOCK_PARRY' &&
      this.state !== 'DODGE' &&
      this.decisionCooldown <= 0
    ) {
      this.decisionCooldown = 0.45 - this.config.reactionSpeed * 0.2;
      const roll = Math.random();
      if (roll < this.config.parrySkill) {
        this.state = 'BLOCK_PARRY';
        this.stateTimer = 0.45 + Math.random() * 0.25;
      } else if (roll < this.config.parrySkill + 0.25) {
        this.state = 'DODGE';
        this.stateTimer = 0.35;
        this.circleDir = Math.random() > 0.5 ? 1 : -1;
      }
    }

    // 3. State Transitions & Physical Steering
    const preferThrust =
      rightWep?.type === 'spear' || rightWep?.type === 'halberd'
        ? 0.62
        : isUnarmed
          ? 0.45
          : 0.28;

    if (this.stateTimer <= 0) {
      if (dist > effectiveRange + 0.85) {
        this.state = 'APPROACH';
        this.stateTimer = 0.35;
      } else if (this.state === 'WINDUP' && dist < effectiveRange + 0.95) {
        this.state = Math.random() < preferThrust ? 'THRUST' : 'STRIKE';
        this.stateTimer = 0.34;
      } else if (dist <= effectiveRange + 0.5) {
        const roll = Math.random();
        if (roll < this.config.aggression * 0.72 && this.fighter.stamina > 20) {
          this.state = 'WINDUP';
          this.stateTimer = 0.26 + (1 - this.config.reactionSpeed) * 0.16;
          this.swingDir = Math.random() > 0.5 ? 1 : -1;
          this.swingPitch = (Math.random() - 0.35) * 0.65;
        } else if (roll < 0.88) {
          this.state = 'CIRCLE';
          this.stateTimer = 0.45 + Math.random() * 0.45;
          if (Math.random() < 0.35) this.circleDir *= -1;
        } else {
          this.state = 'BLOCK_PARRY';
          this.stateTimer = 0.4;
        }
      } else {
        this.state = 'APPROACH';
        this.stateTimer = 0.3;
      }
    }

    const dualWield =
      leftWep !== null && !leftWep.spec.isShield && !rightWep?.spec.twoHanded;

    switch (this.state) {
      case 'APPROACH': {
        intent.moveX = _toTarget.x * 0.9 + _side.x * this.circleDir * 0.22;
        intent.moveZ = _toTarget.z * 0.9 + _side.z * this.circleDir * 0.22;
        break;
      }
      case 'CIRCLE': {
        const distErr = dist - effectiveRange;
        const radial = THREE.MathUtils.clamp(distErr * 0.8, -0.5, 0.7);
        intent.moveX = _toTarget.x * radial + _side.x * this.circleDir * 0.75;
        intent.moveZ = _toTarget.z * radial + _side.z * this.circleDir * 0.75;
        break;
      }
      case 'WINDUP': {
        intent.moveX = _toTarget.x * 0.25 + _side.x * this.circleDir * 0.35;
        intent.moveZ = _toTarget.z * 0.25 + _side.z * this.circleDir * 0.35;
        if ((isUnarmed || dualWield) && this.swingDir < 0) {
          intent.arm.leftManipActive = true;
          intent.arm.leftSwingX = -0.68;
          intent.arm.leftSwingY = 0.25 + this.swingPitch * 0.25;
        } else {
          intent.arm.attackHeld = true;
          intent.arm.swingX = -this.swingDir * 0.88;
          intent.arm.swingY = 0.45 + this.swingPitch * 0.3;
        }
        break;
      }
      case 'STRIKE': {
        const progress = 1 - Math.max(0, this.stateTimer / 0.34);
        intent.moveX = _toTarget.x * 0.65;
        intent.moveZ = _toTarget.z * 0.65;
        if ((isUnarmed || dualWield) && this.swingDir < 0) {
          intent.arm.leftManipActive = true;
          intent.arm.leftPunchActive = true;
          intent.arm.leftThrustActive = true;
          intent.arm.leftSwingSpeed = 1.45;
          intent.arm.leftSwingX = THREE.MathUtils.lerp(-0.68, 0.32, progress);
          intent.arm.leftSwingY = THREE.MathUtils.lerp(0.25, 0.15 + this.swingPitch * 0.3, progress);
        } else {
          intent.arm.attackHeld = true;
          intent.arm.swingSpeed = 1.45;
          intent.arm.swingX = THREE.MathUtils.lerp(-this.swingDir * 0.85, this.swingDir * 0.98, progress);
          intent.arm.swingY = THREE.MathUtils.lerp(0.45, -0.35 + this.swingPitch, progress);
        }
        break;
      }
      case 'THRUST': {
        intent.moveX = _toTarget.x * 0.85;
        intent.moveZ = _toTarget.z * 0.85;
        if ((isUnarmed || dualWield) && this.swingDir < 0) {
          intent.arm.leftPunchActive = true;
          intent.arm.leftThrustActive = true;
          intent.arm.leftManipActive = true;
          intent.arm.leftSwingSpeed = 1.5;
        } else {
          intent.arm.thrustActive = true;
        }
        break;
      }
      case 'BLOCK_PARRY': {
        intent.moveX = -_toTarget.x * 0.35 + _side.x * this.circleDir * 0.3;
        intent.moveZ = -_toTarget.z * 0.35 + _side.z * this.circleDir * 0.3;
        intent.arm.defendHeld = true;
        break;
      }
      case 'DODGE': {
        intent.moveX = -_toTarget.x * 0.6 + _side.x * this.circleDir * 0.85;
        intent.moveZ = -_toTarget.z * 0.6 + _side.z * this.circleDir * 0.85;
        intent.arm.defendHeld = true;
        break;
      }
      default:
        break;
    }

    return intent;
  }
}
