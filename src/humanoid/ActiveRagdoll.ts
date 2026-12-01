import * as THREE from 'three';
import { RAPIER } from '../physics/RapierLoader';
import {
  applyLinearVelocityAssist,
  applyOrientationPDTorque,
  computeGravityFeedforwardTorque,
  JointCommandBuffer,
} from '../physics/JointControllers';
import {
  ALL_FIGHTERS_MASK,
  ALL_HELD_WEAPONS_MASK,
  CollisionBit,
  getFighterCollisionConfig,
  makeCollisionGroups,
  type PhysicsWorld,
} from '../physics/PhysicsWorld';
import { CONTROL_TUNING } from '../controls/ControlTuning';
import type { BodyPartId, CharacterArchetypeId, FighterHudState } from '../core/types';
import { ANATOMY_SPECS, BODY_PART_ORDER, JOINT_LIMIT_SPECS } from './AnatomySpec';
import { BodyState } from './BodyState';
import { FighterDiagnostics } from '../debug/Diagnostics';
import { createSegmentMesh, type FighterAppearance } from './HumanoidMeshes';
import {
  ArmHandController,
  extractArmSegments,
  type ArmControlInput,
} from './ArmHandController';

export type LocomotionGaitState =
  | 'idle'
  | 'starting'
  | 'walking'
  | 'running'
  | 'stopping'
  | 'turning'
  | 'staggering'
  | 'recovering';

export interface FighterControlIntent {
  moveX: number; // -1..1 in world XZ or camera-relative converted before passing
  moveZ: number; // -1..1
  facingYaw: number;
  jumpPressed: boolean;
  dodgePressed?: boolean;
  arm: ArmControlInput;
}

const _quat = new THREE.Quaternion();
const _pelvisTarget = new THREE.Quaternion();
const _abdomenTarget = new THREE.Quaternion();
const _chestTarget = new THREE.Quaternion();
const _neckTarget = new THREE.Quaternion();
const _headTarget = new THREE.Quaternion();
const _relTargetQuat = new THREE.Quaternion();
const _invTargetQuat = new THREE.Quaternion();
const _thighLQuat = new THREE.Quaternion();
const _shinLQuat = new THREE.Quaternion();
const _thighRQuat = new THREE.Quaternion();
const _shinRQuat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _up = new THREE.Vector3(0, 1, 0);
const _bodyUp = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _pelvisPos = new THREE.Vector3();
const _anchorA = new THREE.Vector3();
const _anchorB = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _kneeQuat = new THREE.Quaternion();
const _rightAxis = new THREE.Vector3(1, 0, 0);
const _lumbarAnchor = new THREE.Vector3();
const _thoracicAnchor = new THREE.Vector3();
const _ffLumbar = new THREE.Vector3();
const _ffThoracic = new THREE.Vector3();

function wrapAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export const RAGDOLL_TUNING = CONTROL_TUNING.locomotion;

let nextFighterUid = 1;

export class ActiveRagdoll {
  public readonly id: string;
  public readonly name: string;
  public readonly isPlayer: boolean;
  public readonly teamId: number;
  public readonly archetype: CharacterArchetypeId;
  public readonly appearance: FighterAppearance;
  public readonly collisionBit: number;
  public readonly useContactHooks: boolean;
  public readonly moveSpeedMult: number;
  public readonly staminaRegenMult: number;
  public readonly balanceResist: number;

  public readonly bodies = {} as Record<BodyPartId, RAPIER.RigidBody>;
  public readonly colliders = {} as Record<BodyPartId, RAPIER.Collider>;
  public readonly meshes = {} as Record<BodyPartId, THREE.Group>;
  public readonly joints: RAPIER.ImpulseJoint[] = [];
  public readonly armController: ArmHandController;
  public readonly bodyState = new BodyState();
  public readonly jointCommands = new JointCommandBuffer(BODY_PART_ORDER);
  public readonly diagnostics = new FighterDiagnostics();

  public health = 100;
  public maxHealth = 100;
  public stamina = 100;
  public maxStamina = 100;
  public balance = 1;
  public isKnockedDown = false;
  public isDead = false;
  public staggerTimer = 0;
  public gaitState: LocomotionGaitState = 'idle';
  public damageDealt = 0;
  public kills = 0;
  public survivalTimeSec = 0;
  public killedBy: string | null = null;

  private knockdownTimer = 0;
  private recoveryProgress = 0;
  private walkPhase = 0;
  private strideBlend = 0;
  private jumpCooldown = 0;
  private dodgeCooldown = 0;
  private dodgeTimer = 0;
  private hitFlashTimer = 0;
  private currentFootFrictionL: number = RAGDOLL_TUNING.footFrictionIdle;
  private currentFootFrictionR: number = RAGDOLL_TUNING.footFrictionIdle;
  private currentSlipL = false;
  private currentSlipR = false;
  private stanceAnchorX: number | null = null;
  private stanceAnchorZ: number | null = null;
  private smoothedYaw = 0;
  private smoothedChestYawLead = 0;
  private currVelX = 0;
  private currVelZ = 0;
  private smoothedMoveMag = 0;
  private flashMaterials: THREE.MeshStandardMaterial[] = [];

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly scene: THREE.Scene,
    options: {
      name: string;
      isPlayer: boolean;
      slotIndex: number; // 0..5 distinct bitmasks; 6+ shared bit + PhysicsHooks
      spawnPos: THREE.Vector3;
      facingYaw: number;
      appearance: FighterAppearance;
      maxHealth?: number;
      teamId?: number;
      archetype?: CharacterArchetypeId;
      moveSpeedMult?: number;
      staminaRegenMult?: number;
      balanceResist?: number;
    },
  ) {
    this.id = `ftr_${nextFighterUid++}`;
    this.name = options.name;
    this.isPlayer = options.isPlayer;
    this.teamId = options.teamId ?? (options.isPlayer ? 0 : 1);
    this.archetype = options.archetype ?? 'knight';
    this.appearance = options.appearance;
    this.moveSpeedMult = options.moveSpeedMult ?? 1.0;
    this.staminaRegenMult = options.staminaRegenMult ?? 1.0;
    this.balanceResist = options.balanceResist ?? 1.0;
    this.maxHealth = options.maxHealth ?? 100;
    this.health = this.maxHealth;
    this.smoothedYaw = wrapAngleRad(options.facingYaw);

    const colCfg = getFighterCollisionConfig(options.slotIndex);
    this.collisionBit = colCfg.collisionBit;
    this.useContactHooks = colCfg.useContactHooks;
    const filterMask =
      CollisionBit.ENVIRONMENT |
      CollisionBit.WEAPON |
      ALL_HELD_WEAPONS_MASK |
      CollisionBit.DUMMY |
      (colCfg.useContactHooks ? ALL_FIGHTERS_MASK : ALL_FIGHTERS_MASK & ~this.collisionBit);
    const groups = makeCollisionGroups(this.collisionBit, filterMask);

    const yawQuat = new THREE.Quaternion().setFromAxisAngle(_up, options.facingYaw);
    const spawnEuler = new THREE.Euler();
    const spawnLocalQuat = new THREE.Quaternion();
    const spawnWorldQuat = new THREE.Quaternion();
    const spawnParentQuat = new THREE.Quaternion();
    const spawnParentAnchor = new THREE.Vector3();
    const spawnChildAnchor = new THREE.Vector3();
    const spawnPos = new THREE.Vector3();

    const legPoseAngles: Partial<Record<BodyPartId, [number, number, number]>> = {
      thighL: [0.23, 0.06, -0.02],
      lowerLegL: [-0.11, 0.06, -0.01],
      footL: [0, 0.06, 0],
      thighR: [-0.04, -0.14, 0.02],
      lowerLegR: [-0.33, -0.14, 0.01],
      footR: [0, -0.14, 0],
    };

    const armSpawnQuats: Partial<Record<BodyPartId, THREE.Quaternion>> = {};
    {
      const qUpperR = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.32, 0, 0.22));
      const qForeR = qUpperR.clone().multiply(new THREE.Quaternion().setFromAxisAngle(_rightAxis, 1.15));
      const qHandR = qForeR.clone().multiply(new THREE.Quaternion().setFromAxisAngle(_up, Math.PI * 0.5));
      armSpawnQuats.upperArmR = qUpperR;
      armSpawnQuats.forearmR = qForeR;
      armSpawnQuats.handR = qHandR;

      const qUpperL = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, 0, -0.2));
      const qForeL = qUpperL.clone().multiply(new THREE.Quaternion().setFromAxisAngle(_rightAxis, 1.18));
      const qHandL = qForeL.clone().multiply(new THREE.Quaternion().setFromAxisAngle(_up, -Math.PI * 0.5));
      armSpawnQuats.upperArmL = qUpperL;
      armSpawnQuats.forearmL = qForeL;
      armSpawnQuats.handL = qHandL;
    }

    let fingersL: THREE.Group | undefined;
    let fingersR: THREE.Group | undefined;
    let thumbL: THREE.Mesh | undefined;
    let thumbR: THREE.Mesh | undefined;

    // 1. Create all 17 rigid bodies, colliders, and Three.js composite meshes in an exact combat-ready stance
    for (const partId of BODY_PART_ORDER) {
      const spec = ANATOMY_SPECS[partId];
      const poseAng = legPoseAngles[partId];
      const armPoseQ = armSpawnQuats[partId];
      if (poseAng) {
        spawnEuler.set(poseAng[0], poseAng[1], poseAng[2]);
        spawnLocalQuat.setFromEuler(spawnEuler);
        spawnWorldQuat.copy(yawQuat).multiply(spawnLocalQuat);
      } else if (armPoseQ) {
        spawnWorldQuat.copy(yawQuat).multiply(armPoseQ);
      } else {
        spawnWorldQuat.copy(yawQuat);
      }

      if (spec.parent && spec.anchorParent && spec.anchorChild && this.bodies[spec.parent]) {
        const parentBody = this.bodies[spec.parent];
        const pp = parentBody.translation();
        const pr = parentBody.rotation();
        spawnParentQuat.set(pr.x, pr.y, pr.z, pr.w);
        spawnParentAnchor.set(...spec.anchorParent).applyQuaternion(spawnParentQuat);
        spawnChildAnchor.set(...spec.anchorChild).applyQuaternion(spawnWorldQuat);
        spawnPos.set(
          pp.x + spawnParentAnchor.x - spawnChildAnchor.x,
          pp.y + spawnParentAnchor.y - spawnChildAnchor.y,
          pp.z + spawnParentAnchor.z - spawnChildAnchor.z,
        );
      } else {
        const pelvisYOffset = partId === 'pelvis' ? -0.02 : 0;
        spawnPos
          .set(spec.initialOffset[0], spec.initialOffset[1] + pelvisYOffset, spec.initialOffset[2])
          .applyQuaternion(yawQuat)
          .add(options.spawnPos);
      }

      const wx = spawnPos.x;
      const wy = spawnPos.y;
      const wz = spawnPos.z;

      const rbDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(wx, wy, wz)
        .setRotation({
          x: spawnWorldQuat.x,
          y: spawnWorldQuat.y,
          z: spawnWorldQuat.z,
          w: spawnWorldQuat.w,
        })
        .setLinearDamping(0.35)
        .setAngularDamping(1.1);
      const body = physics.world.createRigidBody(rbDesc);

      let colDesc: RAPIER.ColliderDesc;
      if (spec.shape === 'box') {
        colDesc = RAPIER.ColliderDesc.cuboid(spec.dims[0], spec.dims[1], spec.dims[2]);
      } else if (spec.shape === 'capsule') {
        colDesc = RAPIER.ColliderDesc.capsule(spec.dims[0], spec.dims[1]);
      } else {
        colDesc = RAPIER.ColliderDesc.ball(spec.dims[0]);
      }

      const isFoot = partId === 'footL' || partId === 'footR';
      colDesc
        .setMass(spec.mass)
        .setFriction(isFoot ? RAGDOLL_TUNING.footFrictionIdle : 0.45)
        .setRestitution(0.02)
        .setCollisionGroups(groups)
        .setActiveEvents(
          RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS,
        )
        .setContactForceEventThreshold(6);
      if (this.useContactHooks) {
        colDesc.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
      }

      const collider = physics.world.createCollider(colDesc, body);
      physics.registerColliderMeta(collider.handle, {
        kind: 'body',
        fighterId: this.id,
        bodyPart: partId,
        armorRating: spec.armorRating,
        damageMultiplier: spec.damageMultiplier,
        material: spec.armorRating > 0.4 ? 'armor' : 'flesh',
        penetrable: true,
      });

      const segVisual = createSegmentMesh(partId, options.appearance);
      segVisual.group.position.set(wx, wy, wz);
      segVisual.group.quaternion.copy(spawnWorldQuat);
      scene.add(segVisual.group);
      this.flashMaterials.push(...segVisual.flashMaterials);

      if (partId === 'handL') {
        fingersL = segVisual.fingersPivot;
        thumbL = segVisual.thumbMesh;
      }
      if (partId === 'handR') {
        fingersR = segVisual.fingersPivot;
        thumbR = segVisual.thumbMesh;
      }

      this.bodies[partId] = body;
      this.colliders[partId] = collider;
      this.meshes[partId] = segVisual.group;
      physics.registerInterpolated(body, segVisual.group);
    }

    // 2. Connect all 16 anatomical impulse joints
    for (const partId of BODY_PART_ORDER) {
      const spec = ANATOMY_SPECS[partId];
      if (!spec.parent || !spec.anchorParent || !spec.anchorChild) continue;
      const parentBody = this.bodies[spec.parent];
      const childBody = this.bodies[partId];

      const a1 = { x: spec.anchorParent[0], y: spec.anchorParent[1], z: spec.anchorParent[2] };
      const a2 = { x: spec.anchorChild[0], y: spec.anchorChild[1], z: spec.anchorChild[2] };

      let jData: RAPIER.JointData;
      if (spec.jointType === 'revolute' && spec.hingeAxis) {
        jData = RAPIER.JointData.revolute(a1, a2, {
          x: spec.hingeAxis[0],
          y: spec.hingeAxis[1],
          z: spec.hingeAxis[2],
        });
        if (spec.limits) {
          jData.limitsEnabled = true;
          jData.limits = [spec.limits[0], spec.limits[1]];
        }
      } else {
        jData = RAPIER.JointData.spherical(a1, a2);
      }

      const joint = physics.world.createImpulseJoint(jData, parentBody, childBody, true);
      joint.setContactsEnabled(false);
      this.joints.push(joint);
    }

    this.armController = new ArmHandController(
      this.id,
      this.collisionBit,
      extractArmSegments(this.bodies, fingersL, fingersR, thumbL, thumbR),
    );
  }

  public getPosition(out = new THREE.Vector3()): THREE.Vector3 {
    const p = this.bodies.pelvis.translation();
    return out.set(p.x, p.y, p.z);
  }

  public getHeadPosition(out = new THREE.Vector3()): THREE.Vector3 {
    const p = this.bodies.head.translation();
    return out.set(p.x, p.y, p.z);
  }

  public getForwardDir(out = new THREE.Vector3()): THREE.Vector3 {
    const r = this.bodies.chest.rotation();
    _quat.set(r.x, r.y, r.z, r.w);
    return out.set(0, 0, -1).applyQuaternion(_quat).setY(0).normalize();
  }

  public getFacingYaw(): number {
    const r = this.bodies.pelvis.rotation();
    _quat.set(r.x, r.y, r.z, r.w);
    _forward.set(0, 0, -1).applyQuaternion(_quat);
    return Math.atan2(-_forward.x, -_forward.z);
  }

  /**
   * Measures maximum world-space joint anchor separation error across all 16 anatomical joints.
   */
  public getMaxJointSeparation(): number {
    let maxErr = 0;
    for (const partId of BODY_PART_ORDER) {
      const spec = ANATOMY_SPECS[partId];
      if (!spec.parent || !spec.anchorParent || !spec.anchorChild) continue;
      const pBody = this.bodies[spec.parent];
      const cBody = this.bodies[partId];
      const pp = pBody.translation();
      const pr = pBody.rotation();
      const cp = cBody.translation();
      const cr = cBody.rotation();

      _qA.set(pr.x, pr.y, pr.z, pr.w);
      _qB.set(cr.x, cr.y, cr.z, cr.w);
      _anchorA.set(spec.anchorParent[0], spec.anchorParent[1], spec.anchorParent[2]).applyQuaternion(_qA);
      _anchorA.x += pp.x;
      _anchorA.y += pp.y;
      _anchorA.z += pp.z;

      _anchorB.set(spec.anchorChild[0], spec.anchorChild[1], spec.anchorChild[2]).applyQuaternion(_qB);
      _anchorB.x += cp.x;
      _anchorB.y += cp.y;
      _anchorB.z += cp.z;

      const err = _anchorA.distanceTo(_anchorB);
      if (err > maxErr) maxErr = err;
    }
    return maxErr;
  }

  public applyDamage(
    amount: number,
    balanceShock: number,
    partId: BodyPartId,
    impulseVec?: THREE.Vector3,
  ): void {
    if (this.isDead) return;

    this.health = Math.max(0, this.health - amount);
    this.balance = Math.max(0, this.balance - balanceShock);
    this.hitFlashTimer = 0.14;

    if (balanceShock >= 0.25) {
      this.staggerTimer = Math.max(this.staggerTimer, 0.55);
      this.stanceAnchorX = null;
      this.stanceAnchorZ = null;
      this.setFootFriction(RAGDOLL_TUNING.footFrictionStagger, true);
    }

    if (impulseVec) {
      const targetBody = this.bodies[partId] ?? this.bodies.chest;
      targetBody.applyImpulse({ x: impulseVec.x, y: impulseVec.y, z: impulseVec.z }, true);
      if (Math.hypot(impulseVec.x, impulseVec.z) > 6) {
        this.stanceAnchorX = null;
        this.stanceAnchorZ = null;
      }
    }

    if (this.balance <= 0.16 && !this.isKnockedDown) {
      this.isKnockedDown = true;
      this.knockdownTimer = 1.65;
      this.recoveryProgress = 0;
    }

    if (this.health <= 0) {
      this.die();
    }
  }

  public die(): void {
    if (this.isDead) return;
    this.isDead = true;
    this.isKnockedDown = true;
    this.balance = 0;
    this.setFootFriction(RAGDOLL_TUNING.footFrictionRagdoll);
    for (const partId of BODY_PART_ORDER) {
      this.bodies[partId].setAngularDamping(0.45);
      this.bodies[partId].setLinearDamping(0.25);
    }
    this.armController.releaseWeapon(
      this.physics,
      'right',
      new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.6, (Math.random() - 0.5) * 1.2),
    );
    this.armController.releaseWeapon(
      this.physics,
      'left',
      new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.6, (Math.random() - 0.5) * 1.2),
    );
  }

  public updateVisualFlash(dt: number): void {
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      const flash = this.hitFlashTimer > 0 ? 0.55 : 0;
      for (const m of this.flashMaterials) {
        m.emissive.setRGB(flash, flash * 0.08, flash * 0.08);
      }
    }
  }

  private setFootFriction(friction: number, slipLow = false): void {
    this.setFootFrictionPerFoot(friction, slipLow, friction, slipLow);
  }

  private setFootFrictionPerFoot(
    leftFriction: number,
    leftSlip: boolean,
    rightFriction: number,
    rightSlip: boolean,
  ): void {
    if (
      Math.abs(this.currentFootFrictionL - leftFriction) >= 0.01 ||
      this.currentSlipL !== leftSlip
    ) {
      this.currentFootFrictionL = leftFriction;
      this.currentSlipL = leftSlip;
      this.colliders.footL.setFriction(leftFriction);
      this.colliders.footL.setFrictionCombineRule(
        leftSlip ? RAPIER.CoefficientCombineRule.Min : RAPIER.CoefficientCombineRule.Average,
      );
    }
    if (
      Math.abs(this.currentFootFrictionR - rightFriction) >= 0.01 ||
      this.currentSlipR !== rightSlip
    ) {
      this.currentFootFrictionR = rightFriction;
      this.currentSlipR = rightSlip;
      this.colliders.footR.setFriction(rightFriction);
      this.colliders.footR.setFrictionCombineRule(
        rightSlip ? RAPIER.CoefficientCombineRule.Min : RAPIER.CoefficientCombineRule.Average,
      );
    }
  }

  public updatePhysics(dt: number, intent: FighterControlIntent): void {
    if (this.isDead) return;
    this.survivalTimeSec += dt;
    const stepStartUs = performance.now() * 1000;
    this.diagnostics.advanceStep(dt);
    this.jointCommands.clear();

    const bsStartUs = performance.now() * 1000;
    this.bodyState.update(this.physics, this.bodies, this.colliders);
    const bodyStateUs = performance.now() * 1000 - bsStartUs;

    if (this.jumpCooldown > 0) this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    if (this.dodgeCooldown > 0) this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    if (this.dodgeTimer > 0) this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);
    if (this.staggerTimer > 0) this.staggerTimer = Math.max(0, this.staggerTimer - dt);

    // Stamina drain & regeneration (emergent from exertion speed, shield guard, and thrust/punch reach)
    const swingEffort =
      Math.max(0, (intent.arm.swingSpeed ?? 0) - 0.55) * 6.5 +
      Math.max(0, (intent.arm.leftSwingSpeed ?? 0) - 0.55) * 5.0;
    const staminaDrain =
      swingEffort +
      (intent.arm.attackHeld ? 7 : 0) +
      (intent.arm.defendHeld ? 3.5 : 0) +
      (intent.arm.thrustActive ? 11 : 0) +
      (intent.arm.leftThrustActive || intent.arm.leftPunchActive ? 9 : 0);
    if (staminaDrain > 0) {
      this.stamina = Math.max(0, this.stamina - staminaDrain * dt);
    } else {
      this.stamina = Math.min(this.maxStamina, this.stamina + 20 * this.staminaRegenMult * dt);
    }
    const staminaRatio = this.stamina / this.maxStamina;

    // 1. State Assessment & Impact / Recovery Controller
    const pp = this.bodies.pelvis.translation();
    _pelvisPos.set(pp.x, pp.y, pp.z);
    const footLP = this.bodies.footL.translation();
    const footRP = this.bodies.footR.translation();
    const footMinY = Math.min(footLP.y, footRP.y);
    const grounded = (footMinY < 0.18 || this.bodyState.grounded) && pp.y < 1.08;

    const chestRot = this.bodies.chest.rotation();
    _quat.set(chestRot.x, chestRot.y, chestRot.z, chestRot.w);
    _bodyUp.set(0, 1, 0).applyQuaternion(_quat);
    const uprightDot = _bodyUp.dot(_up);

    // Trigger natural knockdown if tipped past ~65 degrees and low
    if (!this.isKnockedDown && uprightDot < 0.42 && pp.y < 0.72) {
      this.isKnockedDown = true;
      this.knockdownTimer = 1.15;
      this.recoveryProgress = 0;
      this.balance = 0.1;
    }

    let muscleScale = 1;
    if (this.isKnockedDown) {
      this.gaitState = 'recovering';
      this.stanceAnchorX = null;
      this.stanceAnchorZ = null;
      this.setFootFriction(RAGDOLL_TUNING.footFrictionRagdoll);
      this.knockdownTimer -= dt;
      if (this.knockdownTimer > 0) {
        muscleScale = 0.08;
      } else {
        // Torque-driven physical recovery attempt (no teleporting)
        this.recoveryProgress = Math.min(1, this.recoveryProgress + dt * 1.15);
        muscleScale = 0.4 + this.recoveryProgress * 0.9;

        if (pp.y < 0.9) {
          // Direct gravity-overcoming upward recovery lift split between pelvis and chest
          const pVy = this.bodies.pelvis.linvel().y;
          const cVy = this.bodies.chest.linvel().y;
          const liftPelvis = THREE.MathUtils.clamp((490 - pVy * 110) * this.recoveryProgress, 0, 560);
          const liftChest = THREE.MathUtils.clamp((460 - cVy * 110) * this.recoveryProgress, 0, 520);
          this.bodies.pelvis.applyImpulse({ x: 0, y: liftPelvis * dt, z: 0 }, true);
          this.bodies.chest.applyImpulse({ x: 0, y: liftChest * dt, z: 0 }, true);
        }
        if (uprightDot > 0.72 && pp.y > 0.72) {
          this.isKnockedDown = false;
          this.balance = 0.68;
        }
      }
    } else {
      this.balance = Math.min(1, this.balance + dt * 0.25);
      muscleScale = THREE.MathUtils.clamp(
        0.58 + this.balance * 0.42 - (this.staggerTimer > 0 ? 0.28 : 0),
        0.25,
        1,
      );
    }

    // 2. Smooth Yaw & Balance Controller (upright torso, coordinated head/pelvis turning)
    const rot = CONTROL_TUNING.rotation;
    const rawMoveMag = Math.hypot(intent.moveX, intent.moveZ);
    const moveMag = Math.min(1, rawMoveMag);
    const invMag = rawMoveMag > 1 ? 1 / rawMoveMag : 1;
    const normMoveX = intent.moveX * invMag;
    const normMoveZ = intent.moveZ * invMag;

    const rawYawErr = wrapAngleRad(intent.facingYaw - this.smoothedYaw);
    const turnRate = THREE.MathUtils.clamp(
      rawYawErr * rot.turnResponsiveness,
      -rot.maxTurnSpeed,
      rot.maxTurnSpeed,
    );
    this.smoothedYaw = wrapAngleRad(this.smoothedYaw + turnRate * dt);
    const activeYaw = this.smoothedYaw;

    _yawQuat.setFromAxisAngle(_up, activeYaw);
    _forward.set(0, 0, -1).applyQuaternion(_yawQuat);
    _right.set(1, 0, 0).applyQuaternion(_yawQuat);

    const localFwd = normMoveX * _forward.x + normMoveZ * _forward.z;
    const localRight = normMoveX * _right.x + normMoveZ * _right.z;

    const balStartUs = performance.now() * 1000;
    this.updateBalanceController(
      dt,
      intent,
      muscleScale,
      activeYaw,
      rawYawErr,
      turnRate,
      localFwd,
      localRight,
      moveMag,
    );
    const balanceUs = performance.now() * 1000 - balStartUs;

    // 3. Phase-Aware Stance/Swing Gait & Ground Stance Controller
    const gaitStartUs = performance.now() * 1000;
    if (!this.isKnockedDown) {
      this.updateLocomotionController(
        dt,
        intent,
        muscleScale,
        staminaRatio,
        grounded,
        pp.x,
        pp.y,
        pp.z,
        footLP.y,
        footRP.y,
        normMoveX,
        normMoveZ,
        moveMag,
        activeYaw,
        turnRate,
        localFwd,
        localRight,
      );
    }
    const gaitUs = performance.now() * 1000 - gaitStartUs;

    // 4. Independent Arm & Hand Controller (2-bone IK + chest-local filtered wrist/weapon control)
    const armStartUs = performance.now() * 1000;
    this.armController.update(dt, intent.arm, muscleScale, staminaRatio, {
      walkPhase: this.walkPhase,
      strideBlend: this.strideBlend,
      moveSpeedRatio: this.smoothedMoveMag,
    });
    const armIkUs = performance.now() * 1000 - armStartUs;

    const flushStartUs = performance.now() * 1000;
    this.jointCommands.flush(dt);
    const jointFlushUs = performance.now() * 1000 - flushStartUs;

    const totalUs = performance.now() * 1000 - stepStartUs;
    this.diagnostics.recordStepTimings(bodyStateUs, balanceUs, gaitUs, armIkUs, jointFlushUs, totalUs);
  }

  private updateBalanceController(
    dt: number,
    intent: FighterControlIntent,
    muscleScale: number,
    activeYaw: number,
    rawYawErr: number,
    turnRate: number,
    localFwd: number,
    localRight: number,
    moveMag: number,
  ): void {
    const rot = CONTROL_TUNING.rotation;
    const loco = CONTROL_TUNING.locomotion;
    const isTurning = Math.abs(turnRate) > 0.35;
    const rotScale =
      muscleScale * (isTurning ? rot.bodyRotationDamping : 1.0) * (this.strideBlend > 0.1 ? loco.balanceAssistGain : 1.0);

    // Natural athletic forward lean & coiled guard angle in combat stance, plus weapon-reactive torso posture
    const idleWeight = 1 - Math.min(1, this.strideBlend);
    const sx = THREE.MathUtils.clamp(intent.arm.swingX, -1, 1);
    const sy = THREE.MathUtils.clamp(intent.arm.swingY, -1, 1);
    const lx =
      !this.armController.leftWeapon && (intent.arm.leftManipActive || intent.arm.dualHandActive)
        ? THREE.MathUtils.clamp(intent.arm.leftSwingX ?? 0, -1, 1)
        : 0;
    const coilX = THREE.MathUtils.clamp(sx + lx, -1.2, 1.2);
    const overheadComp = THREE.MathUtils.smoothstep(sy, 0.32, 1.0);
    const lowComp = THREE.MathUtils.smoothstep(-sy, 0.3, 1.0);
    const behindCompR = THREE.MathUtils.smoothstep(coilX, 0.35, 1.0);
    const behindCompL = THREE.MathUtils.smoothstep(-coilX, 0.35, 1.0);
    const weaponMass = this.armController.rightWeapon?.spec.mass ?? 0;
    const massComp = 1 + Math.min(0.28, weaponMass * 0.1);

    const isLeftStrike = Boolean(intent.arm.leftThrustActive || intent.arm.leftPunchActive);
    const isRightStrike = Boolean(intent.arm.thrustActive);
    const strikeFwdLean = isRightStrike || isLeftStrike ? -0.04 : 0;
    const strikeCounterYaw =
      isRightStrike && !isLeftStrike ? 0.11 : isLeftStrike && !isRightStrike ? -0.11 : 0;
    const stoppingBrakingPitch =
      this.gaitState === 'stopping' ? 0.048 * this.smoothedMoveMag : 0;

    const weaponPitchComp = intent.arm.thrustActive
      ? -0.085 * massComp
      : (overheadComp * 0.115 - lowComp * 0.05) * massComp;
    const combatPitch =
      (intent.arm.attackHeld
        ? -0.095
        : intent.arm.defendHeld
          ? 0.02
          : -0.075 * idleWeight) +
      weaponPitchComp +
      strikeFwdLean;
    const movePitch =
      (this.smoothedMoveMag > 0.04 ? -localFwd * 0.052 * this.smoothedMoveMag : 0) +
      stoppingBrakingPitch;
    const turnBankRoll = isTurning ? THREE.MathUtils.clamp(-turnRate * 0.008 * (0.3 + this.smoothedMoveMag), -0.05, 0.05) : 0;
    const weaponCounterRoll = sx * 0.024 * massComp;
    const moveRoll =
      (this.smoothedMoveMag > 0.04 ? -localRight * 0.04 * this.smoothedMoveMag : 0) +
      turnBankRoll +
      weaponCounterRoll;

    // Subtle pelvic lateral weight-transfer obliquity while walking (chest counterbalances naturally)
    const pelvisWalkRoll =
      this.strideBlend > 0.04
        ? Math.cos(this.walkPhase) * 0.018 * this.strideBlend * Math.max(0.35, Math.abs(localFwd))
        : 0;

    // Natural counter-rotation: upper torso gently counters hip swing while walking
    const gaitCounterYaw =
      this.strideBlend > 0.05 ? Math.sin(this.walkPhase) * 0.068 * this.strideBlend * Math.abs(localFwd) : 0;

    // Continuous upper-body coil & follow-through across front, cross-body, lateral, and behind-back zones
    const weaponFollowYaw = THREE.MathUtils.clamp(
      -coilX * rot.torsoWeaponFollowRad - behindCompR * 0.11 + behindCompL * 0.11 + strikeCounterYaw,
      -0.34,
      0.34,
    );

    // Slight oblique combat angle: left shoulder leads slightly while right sword shoulder coils ready
    const dualBalanceScale =
      !this.armController.leftWeapon && (intent.arm.leftManipActive || intent.arm.dualHandActive)
        ? Math.max(0.1, 1 - Math.abs(lx) * 0.9)
        : 1;
    const idleChestTurn = -0.075 * idleWeight * (intent.arm.defendHeld ? 0.55 : 1) * dualBalanceScale;

    const pelvisYaw = activeYaw;
    const strafeChestBias =
      moveMag > 0.12 && Math.abs(localRight) > 0.12 && !intent.arm.defendHeld
        ? THREE.MathUtils.clamp(
            Math.atan2(-localRight, Math.max(0.35, Math.abs(localFwd))) * rot.walkTurnBlend,
            -0.12,
            0.12,
          )
        : 0;

    const targetYawLead = rawYawErr * 0.14;
    this.smoothedChestYawLead = THREE.MathUtils.lerp(
      this.smoothedChestYawLead,
      targetYawLead,
      1 - Math.exp(-12 * dt),
    );
    const chestYawOffset = THREE.MathUtils.clamp(
      this.smoothedChestYawLead + weaponFollowYaw + gaitCounterYaw + idleChestTurn + strafeChestBias,
      -rot.maxSpineTwistRad,
      rot.maxSpineTwistRad,
    );
    const chestYaw = wrapAngleRad(activeYaw + chestYawOffset);
    const abdomenYaw = wrapAngleRad(activeYaw + chestYawOffset * 0.5);
    const headYaw = wrapAngleRad(
      activeYaw + THREE.MathUtils.clamp(rawYawErr * rot.headLeadFactor, -0.34, 0.34),
    );

    _euler.set((combatPitch + movePitch) * 0.15, pelvisYaw, moveRoll * 0.25 + pelvisWalkRoll);
    _pelvisTarget.setFromEuler(_euler);

    _euler.set((combatPitch + movePitch) * 0.55, abdomenYaw, moveRoll * 0.5 + pelvisWalkRoll * 0.35);
    _abdomenTarget.setFromEuler(_euler);

    _euler.set(combatPitch + movePitch, chestYaw, moveRoll);
    _chestTarget.setFromEuler(_euler);

    _euler.set(0, wrapAngleRad(activeYaw + (headYaw - activeYaw) * 0.5), 0);
    _neckTarget.setFromEuler(_euler);

    _euler.set(intent.arm.aimPitch * 0.25, headYaw, 0);
    _headTarget.setFromEuler(_euler);

    if (CONTROL_TUNING.features.jointSpacePD) {
      const pelvisStaggerScale = this.staggerTimer > 0 ? 0.58 : 1.0;
      this.jointCommands.setWorldPD(
        'pelvis',
        this.bodies.pelvis,
        _pelvisTarget,
        165 * pelvisStaggerScale,
        7.6 * pelvisStaggerScale,
        122 * pelvisStaggerScale,
        rotScale,
        0,
      );

      // Spine gravity feedforward (erector spinae countering upper-body weight around lumbar & thoracic joints)
      const pRot = this.bodies.pelvis.rotation();
      const pPos = this.bodies.pelvis.translation();
      _qA.set(pRot.x, pRot.y, pRot.z, pRot.w);
      _lumbarAnchor.set(0, 0.09, 0).applyQuaternion(_qA);
      _lumbarAnchor.x += pPos.x;
      _lumbarAnchor.y += pPos.y;
      _lumbarAnchor.z += pPos.z;
      computeGravityFeedforwardTorque(_lumbarAnchor, this.bodies.chest, 30 * muscleScale, 9.81, _ffLumbar);

      const aRot = this.bodies.abdomen.rotation();
      const aPos = this.bodies.abdomen.translation();
      _qB.set(aRot.x, aRot.y, aRot.z, aRot.w);
      _thoracicAnchor.set(0, 0.105, 0).applyQuaternion(_qB);
      _thoracicAnchor.x += aPos.x;
      _thoracicAnchor.y += aPos.y;
      _thoracicAnchor.z += aPos.z;
      computeGravityFeedforwardTorque(_thoracicAnchor, this.bodies.chest, 26 * muscleScale, 9.81, _ffThoracic);

      _invTargetQuat.copy(_pelvisTarget).invert();
      _relTargetQuat.copy(_invTargetQuat).multiply(_abdomenTarget).normalize();
      this.jointCommands.setRelativePD(
        'abdomen',
        this.bodies.pelvis,
        this.bodies.abdomen,
        _relTargetQuat,
        162,
        4.2,
        162,
        rotScale,
        JOINT_LIMIT_SPECS.abdomen,
        0.08,
        _ffLumbar,
      );

      _invTargetQuat.copy(_abdomenTarget).invert();
      _relTargetQuat.copy(_invTargetQuat).multiply(_chestTarget).normalize();
      this.jointCommands.setRelativePD(
        'chest',
        this.bodies.abdomen,
        this.bodies.chest,
        _relTargetQuat,
        192,
        4.8,
        185,
        rotScale,
        JOINT_LIMIT_SPECS.chest,
        0.08,
        _ffThoracic,
      );

      _invTargetQuat.copy(_chestTarget).invert();
      _relTargetQuat.copy(_invTargetQuat).multiply(_neckTarget).normalize();
      this.jointCommands.setRelativePD(
        'neck',
        this.bodies.chest,
        this.bodies.neck,
        _relTargetQuat,
        5.5,
        0.16,
        14,
        muscleScale,
        JOINT_LIMIT_SPECS.neck,
      );

      // Head muscles react against chest rather than tiny 1.5kg neck spacer
      _invTargetQuat.copy(_chestTarget).invert();
      _relTargetQuat.copy(_invTargetQuat).multiply(_headTarget).normalize();
      this.jointCommands.setRelativePD(
        'head',
        this.bodies.chest,
        this.bodies.head,
        _relTargetQuat,
        28,
        1.1,
        32,
        muscleScale,
        JOINT_LIMIT_SPECS.head,
      );
    } else {
      applyOrientationPDTorque(
        this.bodies.pelvis,
        _pelvisTarget,
        ANATOMY_SPECS.pelvis.kp,
        ANATOMY_SPECS.pelvis.kd,
        ANATOMY_SPECS.pelvis.maxTorque,
        dt,
        rotScale,
      );

      applyOrientationPDTorque(
        this.bodies.abdomen,
        _abdomenTarget,
        ANATOMY_SPECS.abdomen.kp,
        ANATOMY_SPECS.abdomen.kd,
        ANATOMY_SPECS.abdomen.maxTorque,
        dt,
        rotScale,
      );

      applyOrientationPDTorque(
        this.bodies.chest,
        _chestTarget,
        ANATOMY_SPECS.chest.kp,
        ANATOMY_SPECS.chest.kd,
        ANATOMY_SPECS.chest.maxTorque,
        dt,
        rotScale,
      );

      applyOrientationPDTorque(
        this.bodies.neck,
        _neckTarget,
        ANATOMY_SPECS.neck.kp,
        ANATOMY_SPECS.neck.kd,
        ANATOMY_SPECS.neck.maxTorque,
        dt,
        muscleScale,
      );

      applyOrientationPDTorque(
        this.bodies.head,
        _headTarget,
        ANATOMY_SPECS.head.kp,
        ANATOMY_SPECS.head.kd,
        ANATOMY_SPECS.head.maxTorque,
        dt,
        muscleScale,
      );
    }
  }

  private updateLocomotionController(
    dt: number,
    intent: FighterControlIntent,
    muscleScale: number,
    staminaRatio: number,
    grounded: boolean,
    px: number,
    py: number,
    pz: number,
    footLY: number,
    footRY: number,
    moveX: number,
    moveZ: number,
    moveMag: number,
    activeYaw: number,
    turnRate: number,
    localFwd: number,
    localRight: number,
  ): void {
    const loco = CONTROL_TUNING.locomotion;
    const isInputMoving = moveMag > 0.03;

    // Smooth analog walk-to-run speed curve modulated by archetype & equipped gear weight
    const rSpeed = this.armController.rightWeapon?.spec.moveSpeedMult ?? 1.0;
    const lSpeed = this.armController.leftWeapon?.spec.moveSpeedMult ?? 1.0;
    const gearSpeedMult = THREE.MathUtils.clamp(this.moveSpeedMult * rSpeed * lSpeed, 0.8, 1.14);

    const baseTopSpeed =
      THREE.MathUtils.lerp(loco.walkSpeed, loco.runSpeed, Math.min(1, moveMag * 1.15)) *
      gearSpeedMult *
      (0.88 + staminaRatio * 0.12) *
      (intent.arm.defendHeld ? loco.guardSpeedFactor : 1) *
      (intent.arm.weaponManipActive ? loco.precisionWalkFactor : 1);

    const desiredVx = isInputMoving ? moveX * baseTopSpeed : 0;
    const desiredVz = isInputMoving ? moveZ * baseTopSpeed : 0;

    // Acceleration-based smooth velocity ramping (eliminates sudden pelvis jerks)
    const dvx = desiredVx - this.currVelX;
    const dvz = desiredVz - this.currVelZ;
    const dvMag = Math.hypot(dvx, dvz);

    if (dvMag > 1e-4) {
      const currSpeed = Math.hypot(this.currVelX, this.currVelZ);
      let accelRate: number = loco.acceleration;
      if (!isInputMoving) {
        accelRate = loco.deceleration;
      } else if (currSpeed > 0.2) {
        const dot =
          (this.currVelX * desiredVx + this.currVelZ * desiredVz) /
          (currSpeed * Math.max(0.01, baseTopSpeed));
        if (dot < 0.35) accelRate = loco.directionChangeAccel;
      }
      const maxStep = accelRate * dt;
      if (dvMag <= maxStep) {
        this.currVelX = desiredVx;
        this.currVelZ = desiredVz;
      } else {
        const s = maxStep / dvMag;
        this.currVelX += dvx * s;
        this.currVelZ += dvz * s;
      }
    }

    const smoothedSpeed = Math.hypot(this.currVelX, this.currVelZ);
    const targetMoveRatio = Math.min(1, smoothedSpeed / loco.runSpeed);
    this.smoothedMoveMag = THREE.MathUtils.lerp(
      this.smoothedMoveMag,
      targetMoveRatio,
      1 - Math.exp(-14 * dt),
    );
    const isMoving = isInputMoving || smoothedSpeed > 0.06;

    let targetVx = this.currVelX;
    let targetVz = this.currVelZ;

    const pelvisVel = this.bodies.pelvis.linvel();
    const horizSpeed = Math.hypot(pelvisVel.x, pelvisVel.z);
    const isTurningInPlace = !isMoving && Math.abs(turnRate) > 0.42;

    // Update explicit Gait State Machine
    if (this.staggerTimer > 0) {
      this.gaitState = 'staggering';
    } else if (isTurningInPlace) {
      this.gaitState = 'turning';
    } else if (!isInputMoving && smoothedSpeed > 0.06) {
      this.gaitState = 'stopping';
    } else if (isInputMoving && smoothedSpeed < 1.15) {
      this.gaitState = 'starting';
    } else if (isInputMoving && smoothedSpeed >= loco.walkSpeed + 0.35) {
      this.gaitState = 'running';
    } else if (isInputMoving) {
      this.gaitState = 'walking';
    } else {
      this.gaitState = 'idle';
    }

    if (isMoving || this.staggerTimer > 0 || isTurningInPlace) {
      this.stanceAnchorX = null;
      this.stanceAnchorZ = null;
    } else if (grounded) {
      if (this.stanceAnchorX === null || this.stanceAnchorZ === null) {
        if (horizSpeed < 0.08) {
          this.stanceAnchorX = px;
          this.stanceAnchorZ = pz;
        }
      } else {
        const dx = this.stanceAnchorX - px;
        const dz = this.stanceAnchorZ - pz;
        if (Math.hypot(dx, dz) > 0.28) {
          this.stanceAnchorX = px;
          this.stanceAnchorZ = pz;
        } else {
          targetVx = THREE.MathUtils.clamp(
            dx * loco.idleAnchorGain,
            -loco.idleAnchorMaxSpeed,
            loco.idleAnchorMaxSpeed,
          );
          targetVz = THREE.MathUtils.clamp(
            dz * loco.idleAnchorGain,
            -loco.idleAnchorMaxSpeed,
            loco.idleAnchorMaxSpeed,
          );
        }
      }
    }

    // Smooth stride blend & speed-coupled phase progression
    const targetStrideBlend = isMoving
      ? Math.min(1, smoothedSpeed / 0.85)
      : isTurningInPlace
        ? Math.min(0.55, Math.abs(turnRate) * 0.14)
        : 0;
    this.strideBlend = THREE.MathUtils.lerp(
      this.strideBlend,
      targetStrideBlend,
      1 - Math.exp(-(isMoving ? 14 : 10) * dt),
    );

    if (isMoving && grounded) {
      // Scale step cadence smoothly with physical ground velocity & stepLength
      const speedNorm = Math.min(1, smoothedSpeed / loco.runSpeed);
      const stepFreq = THREE.MathUtils.lerp(loco.stepFrequencyMin, loco.stepFrequencyMax, speedNorm);
      this.walkPhase += dt * Math.PI * 2 * stepFreq;
    } else if (isTurningInPlace && grounded) {
      this.walkPhase += dt * Math.min(7.8, Math.abs(turnRate) * 2.1);
    } else {
      // Settle smoothly to double-stance neutral (k * PI) so feet don't freeze splayed mid-stride
      const nearestNeutral = Math.round(this.walkPhase / Math.PI) * Math.PI;
      this.walkPhase = THREE.MathUtils.lerp(this.walkPhase, nearestNeutral, 1 - Math.exp(-15 * dt));
    }

    const phaseL = this.walkPhase;
    const phaseR = this.walkPhase + Math.PI;
    const sL = Math.sin(phaseL);
    const cL = Math.cos(phaseL);
    const sR = Math.sin(phaseR);
    const cR = Math.cos(phaseR);

    // Smooth Swing (1) vs Stance (0) weighting: eliminates velocity-assist cliffs at knee/ankle
    const swingWeightL = (isMoving || isTurningInPlace) ? THREE.MathUtils.clamp(cL, 0, 1) * this.strideBlend : 0;
    const swingWeightR = (isMoving || isTurningInPlace) ? THREE.MathUtils.clamp(cR, 0, 1) * this.strideBlend : 0;

    // Per-foot dynamic friction modulation: stance foot grips floor, swing foot clears effortlessly.
    // Use Min combine rule while moving or decelerating so floor friction (0.95) never overrides swing/stance tuning.
    if (this.staggerTimer > 0) {
      this.setFootFriction(loco.footFrictionStagger, true);
    } else if (this.dodgeTimer > 0) {
      this.setFootFriction(loco.footFrictionDodge, true);
    } else if (isMoving || horizSpeed > 0.18) {
      const slipL = THREE.MathUtils.smoothstep(swingWeightL, 0.01, 0.32);
      const slipR = THREE.MathUtils.smoothstep(swingWeightR, 0.01, 0.32);
      const targetFricL = THREE.MathUtils.lerp(loco.footFrictionStance, loco.footFrictionSwing, slipL);
      const targetFricR = THREE.MathUtils.lerp(loco.footFrictionStance, loco.footFrictionSwing, slipR);
      const maxRise = 9.0 * dt;
      const fricL = targetFricL > this.currentFootFrictionL
        ? Math.min(targetFricL, this.currentFootFrictionL + maxRise)
        : targetFricL;
      const fricR = targetFricR > this.currentFootFrictionR
        ? Math.min(targetFricR, this.currentFootFrictionR + maxRise)
        : targetFricR;
      this.setFootFrictionPerFoot(fricL, true, fricR, true);
    } else if (isTurningInPlace) {
      const slipL = THREE.MathUtils.smoothstep(swingWeightL, 0.04, 0.62);
      const slipR = THREE.MathUtils.smoothstep(swingWeightR, 0.04, 0.62);
      const fricL = THREE.MathUtils.lerp(loco.footFrictionTurn, loco.footFrictionSwing, slipL);
      const fricR = THREE.MathUtils.lerp(loco.footFrictionTurn, loco.footFrictionSwing, slipR);
      this.setFootFrictionPerFoot(fricL, true, fricR, true);
    } else {
      this.setFootFriction(loco.footFrictionIdle, false);
    }

    // Whole-body vertical leg extensor support when grounded (with natural subtle gait cadence)
    const footGroundedL = footLY < loco.groundContactThreshold;
    const footGroundedR = footRY < loco.groundContactThreshold;
    if (grounded || footGroundedL || footGroundedR) {
      const stepBounce =
        isMoving && this.strideBlend > 0.08
          ? -Math.abs(Math.sin(this.walkPhase)) * 0.008 * this.strideBlend
          : 0;
      const targetPelvisY =
        THREE.MathUtils.lerp(loco.idlePelvisHeight, loco.walkPelvisHeight, this.smoothedMoveMag) +
        stepBounce;
      const vertForce = THREE.MathUtils.clamp(
        (loco.verticalSupportMass * ((targetPelvisY - py) * 48 - pelvisVel.y * 10.5) +
          loco.verticalFeedforwardN) *
          muscleScale,
        -220,
        1250,
      );
      this.bodies.pelvis.applyImpulse({ x: 0, y: vertForce * dt, z: 0 }, true);
    }

    // Coordinated horizontal COM velocity drive across pelvis + abdomen + chest
    // + smooth phase-weighted leg follow so swing foot leads cleanly without stretching joints
    if (this.staggerTimer <= 0) {
      const pelvisHorizRate = grounded ? loco.pelvisFollowRate : 1.8;

      applyLinearVelocityAssist(
        this.bodies.pelvis,
        targetVx,
        null,
        targetVz,
        pelvisHorizRate,
        (grounded ? 600 : 120) * muscleScale,
        dt,
      );

      if (grounded) {
        applyLinearVelocityAssist(
          this.bodies.abdomen,
          targetVx,
          null,
          targetVz,
          loco.torsoFollowRate,
          500 * muscleScale,
          dt,
        );
        applyLinearVelocityAssist(
          this.bodies.chest,
          targetVx,
          null,
          targetVz,
          loco.pelvisFollowRate,
          920 * muscleScale,
          dt,
        );
        applyLinearVelocityAssist(
          this.bodies.head,
          targetVx,
          null,
          targetVz,
          loco.torsoFollowRate,
          140 * muscleScale,
          dt,
        );
        if (isMoving) {
          const rateL = loco.swingLegFollowRate * (0.78 + 0.25 * swingWeightL);
          const rateR = loco.swingLegFollowRate * (0.78 + 0.25 * swingWeightR);
          const swingBoostL = 1 + 0.015 * swingWeightL;
          const swingBoostR = 1 + 0.015 * swingWeightR;

          applyLinearVelocityAssist(this.bodies.thighL, targetVx, null, targetVz, rateL, 260 * muscleScale, dt);
          applyLinearVelocityAssist(this.bodies.thighR, targetVx, null, targetVz, rateR, 260 * muscleScale, dt);
          applyLinearVelocityAssist(
            this.bodies.lowerLegL,
            targetVx * swingBoostL,
            null,
            targetVz * swingBoostL,
            rateL * 0.88,
            135 * muscleScale,
            dt,
          );
          applyLinearVelocityAssist(
            this.bodies.lowerLegR,
            targetVx * swingBoostR,
            null,
            targetVz * swingBoostR,
            rateR * 0.88,
            135 * muscleScale,
            dt,
          );
          applyLinearVelocityAssist(
            this.bodies.footL,
            targetVx * swingBoostL,
            null,
            targetVz * swingBoostL,
            rateL * 0.86,
            64 * muscleScale,
            dt,
          );
          applyLinearVelocityAssist(
            this.bodies.footR,
            targetVx * swingBoostR,
            null,
            targetVz * swingBoostR,
            rateR * 0.86,
            64 * muscleScale,
            dt,
          );
        }
      }
    } else {
      this.currVelX = pelvisVel.x;
      this.currVelZ = pelvisVel.z;
    }

    // Physical Dodge step / dash impulse (strictly force-driven, zero teleporting)
    if (
      intent.dodgePressed &&
      grounded &&
      this.dodgeCooldown <= 0 &&
      this.stamina >= loco.dodgeStaminaCost
    ) {
      this.stamina -= loco.dodgeStaminaCost;
      this.dodgeCooldown = loco.dodgeCooldown;
      this.dodgeTimer = loco.dodgeFrictionWindow;
      this.stanceAnchorX = null;
      this.stanceAnchorZ = null;

      const dX = moveMag > 0.1 ? moveX : -_forward.x;
      const dZ = moveMag > 0.1 ? moveZ : -_forward.z;
      const dLen = Math.hypot(dX, dZ) || 1;
      const ux = dX / dLen;
      const uz = dZ / dLen;

      this.currVelX = ux * 4.8;
      this.currVelZ = uz * 4.8;
      this.setFootFriction(loco.footFrictionDodge, true);

      const pImp = loco.dodgeImpulse * muscleScale;
      const cImp = loco.dodgeChestImpulse * muscleScale;
      const hop = loco.dodgeHopImpulse * muscleScale;
      this.bodies.pelvis.applyImpulse({ x: ux * pImp, y: hop, z: uz * pImp }, true);
      this.bodies.abdomen.applyImpulse({ x: ux * (cImp * 0.65), y: hop * 0.4, z: uz * (cImp * 0.65) }, true);
      this.bodies.chest.applyImpulse({ x: ux * cImp, y: hop * 0.5, z: uz * cImp }, true);
      this.bodies.thighL.applyImpulse({ x: ux * 11, y: 2.5, z: uz * 11 }, true);
      this.bodies.thighR.applyImpulse({ x: ux * 11, y: 2.5, z: uz * 11 }, true);
    }

    // Jump / Lunge impulse
    if (intent.jumpPressed && grounded && this.jumpCooldown <= 0 && this.stamina >= 12) {
      this.stamina -= 12;
      this.jumpCooldown = 0.65;
      const lungeX = moveX * 8;
      const lungeZ = moveZ * 8;
      this.bodies.pelvis.applyImpulse({ x: lungeX, y: 42, z: lungeZ }, true);
      this.bodies.chest.applyImpulse({ x: lungeX * 0.7, y: 34, z: lungeZ * 0.7 }, true);
    }

    // Phase-aware leg joint targets (mid-swing knee clearance, heel-strike extension, strafe knee lift, pivot steps)
    const speedNorm = Math.min(1, smoothedSpeed / loco.runSpeed);
    const strideAngleAmp = (0.24 + speedNorm * 0.24) * this.strideBlend;
    const stepClearanceScale = loco.stepHeight / 0.135;
    const dirFwd = isMoving ? localFwd : 0;
    const dirRight = isMoving ? localRight : 0;
    const dirMag = Math.min(1, Math.hypot(dirFwd, dirRight));
    const turnSign = isTurningInPlace ? Math.sign(turnRate) : 0;

    // Combat-ready bent-knee & staggered foot stance blends smoothly into active stride
    const idleWeight = 1 - Math.min(1, this.strideBlend);
    const baseThighPitchL = 0.08 + 0.15 * idleWeight;
    const baseKneeFlexL = -0.16 - 0.18 * idleWeight;
    const idleFootYawL = 0.06 * idleWeight;

    const baseThighPitchR = 0.08 - 0.12 * idleWeight;
    const baseKneeFlexR = -0.16 - 0.13 * idleWeight;
    const idleFootYawR = -0.14 * idleWeight;

    // --- LEFT LEG (Lead Stance Foot) ---
    const rawCL = THREE.MathUtils.clamp((cL + 0.18) / 1.18, 0, 1);
    const swingLiftL = rawCL * rawCL * (3 - 2 * rawCL) * this.strideBlend;
    const pivotYawL = isTurningInPlace ? turnSign * sL * 0.16 * this.strideBlend : 0;
    const thighLPitch =
      baseThighPitchL +
      sL * strideAngleAmp * dirFwd +
      (isTurningInPlace ? swingLiftL * 0.14 : 0);
    const thighLRoll = 0.035 - 0.055 * idleWeight - sL * strideAngleAmp * 1.05 * dirRight;
    const legYawL = wrapAngleRad(activeYaw + pivotYawL + idleFootYawL);

    _euler.set(thighLPitch, legYawL, thighLRoll);
    _thighLQuat.setFromEuler(_euler);
    applyOrientationPDTorque(
      this.bodies.thighL,
      _thighLQuat,
      ANATOMY_SPECS.thighL.kp,
      ANATOMY_SPECS.thighL.kd,
      ANATOMY_SPECS.thighL.maxTorque,
      dt,
      muscleScale,
    );

    const kneeBendSwingL =
      swingLiftL * (0.38 + 0.16 * speedNorm) * stepClearanceScale * (isTurningInPlace ? 0.65 : Math.max(0.55, dirMag));
    const kneeFlexL =
      baseKneeFlexL -
      kneeBendSwingL -
      Math.max(0, -sL * dirFwd) * 0.11 * this.strideBlend;
    const tLR = this.bodies.thighL.rotation();
    _qA.set(tLR.x, tLR.y, tLR.z, tLR.w);
    _qB.slerpQuaternions(_qA, _thighLQuat, 0.38);
    _kneeQuat.setFromAxisAngle(_rightAxis, kneeFlexL);
    _shinLQuat.multiplyQuaternions(_qB, _kneeQuat);
    applyOrientationPDTorque(
      this.bodies.lowerLegL,
      _shinLQuat,
      ANATOMY_SPECS.lowerLegL.kp,
      ANATOMY_SPECS.lowerLegL.kd,
      ANATOMY_SPECS.lowerLegL.maxTorque,
      dt,
      muscleScale,
    );

    const sLR = this.bodies.lowerLegL.rotation();
    _qA.set(sLR.x, sLR.y, sLR.z, sLR.w);
    _euler.setFromQuaternion(_qA, 'YXZ');
    const actualShinLPitch = _euler.x;
    const heelStrikeL = Math.max(0, sL * dirFwd) * Math.max(0, -cL * 0.5 + 0.5);
    const toeOffL = Math.max(0, -sL * dirFwd) * Math.max(0, -cL);
    const desiredFootLPitch =
      swingLiftL * 0.13 + (heelStrikeL * 0.12 - toeOffL * 0.13) * this.strideBlend;
    const footLPitch = THREE.MathUtils.clamp(desiredFootLPitch, actualShinLPitch - 0.38, actualShinLPitch + 0.42);
    _euler.set(footLPitch, legYawL, 0);
    _thighLQuat.setFromEuler(_euler);
    applyOrientationPDTorque(
      this.bodies.footL,
      _thighLQuat,
      ANATOMY_SPECS.footL.kp,
      ANATOMY_SPECS.footL.kd,
      ANATOMY_SPECS.footL.maxTorque,
      dt,
      muscleScale,
    );

    // --- RIGHT LEG (Rear Drive Foot) ---
    const rawCR = THREE.MathUtils.clamp((cR + 0.18) / 1.18, 0, 1);
    const swingLiftR = rawCR * rawCR * (3 - 2 * rawCR) * this.strideBlend;
    const pivotYawR = isTurningInPlace ? turnSign * sR * 0.16 * this.strideBlend : 0;
    const thighRPitch =
      baseThighPitchR +
      sR * strideAngleAmp * dirFwd +
      (isTurningInPlace ? swingLiftR * 0.14 : 0);
    const thighRRoll = -0.035 + 0.055 * idleWeight - sR * strideAngleAmp * 1.05 * dirRight;
    const legYawR = wrapAngleRad(activeYaw + pivotYawR + idleFootYawR);

    _euler.set(thighRPitch, legYawR, thighRRoll);
    _thighRQuat.setFromEuler(_euler);
    applyOrientationPDTorque(
      this.bodies.thighR,
      _thighRQuat,
      ANATOMY_SPECS.thighR.kp,
      ANATOMY_SPECS.thighR.kd,
      ANATOMY_SPECS.thighR.maxTorque,
      dt,
      muscleScale,
    );

    const kneeBendSwingR =
      swingLiftR * (0.38 + 0.16 * speedNorm) * stepClearanceScale * (isTurningInPlace ? 0.65 : Math.max(0.55, dirMag));
    const kneeFlexR =
      baseKneeFlexR -
      kneeBendSwingR -
      Math.max(0, -sR * dirFwd) * 0.11 * this.strideBlend;
    const tRR = this.bodies.thighR.rotation();
    _qA.set(tRR.x, tRR.y, tRR.z, tRR.w);
    _qB.slerpQuaternions(_qA, _thighRQuat, 0.38);
    _kneeQuat.setFromAxisAngle(_rightAxis, kneeFlexR);
    _shinRQuat.multiplyQuaternions(_qB, _kneeQuat);
    applyOrientationPDTorque(
      this.bodies.lowerLegR,
      _shinRQuat,
      ANATOMY_SPECS.lowerLegR.kp,
      ANATOMY_SPECS.lowerLegR.kd,
      ANATOMY_SPECS.lowerLegR.maxTorque,
      dt,
      muscleScale,
    );

    const sRR = this.bodies.lowerLegR.rotation();
    _qA.set(sRR.x, sRR.y, sRR.z, sRR.w);
    _euler.setFromQuaternion(_qA, 'YXZ');
    const actualShinRPitch = _euler.x;
    const heelStrikeR = Math.max(0, sR * dirFwd) * Math.max(0, -cR * 0.5 + 0.5);
    const toeOffR = Math.max(0, -sR * dirFwd) * Math.max(0, -cR);
    const desiredFootRPitch =
      swingLiftR * 0.13 + (heelStrikeR * 0.12 - toeOffR * 0.13) * this.strideBlend;
    const footRPitch = THREE.MathUtils.clamp(desiredFootRPitch, actualShinRPitch - 0.38, actualShinRPitch + 0.42);
    _euler.set(footRPitch, legYawR, 0);
    _thighRQuat.setFromEuler(_euler);
    applyOrientationPDTorque(
      this.bodies.footR,
      _thighRQuat,
      ANATOMY_SPECS.footR.kp,
      ANATOMY_SPECS.footR.kd,
      ANATOMY_SPECS.footR.maxTorque,
      dt,
      muscleScale,
    );
  }

  public getHudState(): FighterHudState {
    return {
      id: this.id,
      name: this.name,
      teamId: this.teamId,
      archetype: this.archetype,
      health: Math.ceil(this.health),
      maxHealth: this.maxHealth,
      stamina: Math.round(this.stamina),
      maxStamina: this.maxStamina,
      balance: Math.round(this.balance * 100),
      isKnockedDown: this.isKnockedDown,
      isDead: this.isDead,
      kills: this.kills,
      rightWeapon: this.armController.rightWeapon?.type ?? null,
      leftWeapon: this.armController.leftWeapon?.type ?? null,
      rightGripStrength: Math.round(this.armController.rightGripStrength),
      leftGripStrength: Math.round(this.armController.leftGripStrength),
    };
  }

  public dispose(): void {
    this.armController.dispose(this.physics);
    for (const joint of this.joints) {
      if (joint.isValid()) {
        this.physics.world.removeImpulseJoint(joint, true);
      }
    }
    this.joints.length = 0;

    for (const partId of BODY_PART_ORDER) {
      const body = this.bodies[partId];
      const col = this.colliders[partId];
      const mesh = this.meshes[partId];
      this.physics.unregisterInterpolated(body.handle);
      this.physics.unregisterColliderMeta(col.handle);
      if (this.physics.world.bodies.contains(body.handle)) {
        this.physics.world.removeRigidBody(body);
      }
      this.scene.remove(mesh);
    }
  }
}
