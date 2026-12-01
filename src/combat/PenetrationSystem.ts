import * as THREE from 'three';
import { RAPIER } from '../physics/RapierLoader';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { SurfaceMaterial } from '../core/types';
import type { WeaponInstance } from '../weapons/WeaponInstance';
import type { ParticlePool } from './ParticlePool';
import type { AudioEngine } from '../audio/AudioEngine';

export interface PenetrationCandidate {
  weapon: WeaponInstance;
  targetColliderHandle: number;
  targetBody: RAPIER.RigidBody;
  material: SurfaceMaterial;
  contactPoint: THREE.Vector3;
  relVel: THREE.Vector3;
  mode: 'thrust' | 'cut';
  score: number;
}

export interface ActivePenetration {
  weaponId: string;
  weapon: WeaponInstance;
  targetBody: RAPIER.RigidBody;
  targetBodyHandle: number;
  targetColliderHandle: number;
  material: SurfaceMaterial;
  resistance: number;
  joint: RAPIER.ImpulseJoint;
  anchor1Local: THREE.Vector3;
  anchor2Local: THREE.Vector3;
  axis1Local: THREE.Vector3;
  maxDepth: number;
  currentDepth: number;
  maxObservedDepth: number;
  dwellTime: number;
  pullAccum: number;
  mode: 'thrust' | 'cut';
}

const MATERIAL_RESISTANCE: Record<SurfaceMaterial, number> = {
  straw: 1.0,
  flesh: 1.55,
  wood: 2.1,
  armor: 3.85,
  shield: 99,
  metal: 99,
  stone: 99,
};

const _qTarget = new THREE.Quaternion();
const _qTargetInv = new THREE.Quaternion();
const _qWeapon = new THREE.Quaternion();
const _qWeaponInv = new THREE.Quaternion();
const _qWorldFrame = new THREE.Quaternion();
const _qFrame1 = new THREE.Quaternion();
const _qFrame2 = new THREE.Quaternion();
const _xAxis = new THREE.Vector3(1, 0, 0);
const _pTarget = new THREE.Vector3();
const _pWeapon = new THREE.Vector3();
const _anchor1World = new THREE.Vector3();
const _anchor2World = new THREE.Vector3();
const _anchor1Local = new THREE.Vector3();
const _anchor2Local = new THREE.Vector3();
const _axis1Local = new THREE.Vector3();
const _entryWorld = new THREE.Vector3();
const _relDir = new THREE.Vector3();
const _diff = new THREE.Vector3();
const _wVel = new THREE.Vector3();
const _tVel = new THREE.Vector3();

export class PenetrationSystem {
  private queued: PenetrationCandidate[] = [];
  private activeByWeapon = new Map<string, ActivePenetration>();

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly particles: ParticlePool,
    private readonly audio: AudioEngine,
  ) {}

  public isEmbedded(weaponId: string): boolean {
    return this.activeByWeapon.has(weaponId);
  }

  public getActivePenetration(weaponId: string): ActivePenetration | undefined {
    return this.activeByWeapon.get(weaponId);
  }

  public getActiveCount(): number {
    return this.activeByWeapon.size;
  }

  /**
   * Queues a candidate blade contact for evaluation AFTER Rapier finishes draining contact events.
   * Safe to call inside drainContactForceEvents (performs zero world mutations).
   */
  public queueCandidate(
    weapon: WeaponInstance,
    targetColliderHandle: number,
    targetBody: RAPIER.RigidBody,
    material: SurfaceMaterial | undefined,
    penetrable: boolean | undefined,
    contactPoint: { x: number; y: number; z: number },
    relVelWorld: THREE.Vector3,
  ): void {
    if (!material || penetrable === false) return;
    if (material === 'stone' || material === 'metal' || material === 'shield') return;
    if (weapon.isEmbedded || weapon.reEmbedCooldown > 0) return;
    if (this.activeByWeapon.has(weapon.id)) return;

    const pen = weapon.spec.penetration;
    if (!pen.canThrust && !pen.canCut) return;

    const speed = relVelWorld.length();
    if (speed < 1.65) return;

    _relDir.copy(relVelWorld).divideScalar(speed);

    const thrustAlign = Math.max(0, _relDir.dot(weapon.thrustAxisWorld));
    const edgeAlign = Math.abs(_relDir.dot(weapon.edgeWorldDir));

    const matThrustScale =
      material === 'straw' ? 0.62 : material === 'flesh' ? 0.88 : material === 'wood' ? 1.08 : 1.75;
    const matCutScale =
      material === 'straw' ? 0.62 : material === 'flesh' ? 0.86 : material === 'wood' ? 1.08 : 9.9;
    const thrustThreshold = pen.minThrustSpeed * matThrustScale;
    const cutThreshold = pen.minCutSpeed * matCutScale;
    const minThrustAlign = material === 'straw' ? 0.33 : 0.36;

    const canDoThrust =
      pen.canThrust && thrustAlign >= minThrustAlign && speed >= thrustThreshold;
    const canDoCut =
      pen.canCut && material !== 'armor' && edgeAlign >= 0.44 && speed >= cutThreshold;

    if (!canDoThrust && !canDoCut) return;

    const thrustScore = canDoThrust ? (speed / thrustThreshold) * pen.tipSharpness * thrustAlign : 0;
    const cutScore = canDoCut ? (speed / cutThreshold) * pen.edgeSharpness * edgeAlign * 0.92 : 0;
    const mode: 'thrust' | 'cut' = thrustScore >= cutScore ? 'thrust' : 'cut';
    const score = Math.max(thrustScore, cutScore);

    this.queued.push({
      weapon,
      targetColliderHandle,
      targetBody,
      material,
      contactPoint: new THREE.Vector3(contactPoint.x, contactPoint.y, contactPoint.z),
      relVel: relVelWorld.clone(),
      mode,
      score,
    });
  }

  /**
   * Executes queued penetration embeds and updates/extracts active embedded weapons safely
   * outside Rapier's event drain lock.
   */
  public postStep(dt: number, weapons: Map<string, WeaponInstance>): void {
    // 1. Update & potentially extract active penetrations
    for (const [weaponId, active] of this.activeByWeapon.entries()) {
      const weapon = weapons.get(weaponId) ?? active.weapon;
      if (
        !active.joint.isValid() ||
        !this.physics.world.bodies.contains(weapon.body.handle) ||
        !this.physics.world.bodies.contains(active.targetBodyHandle)
      ) {
        this.removeActive(weaponId, false);
        continue;
      }

      active.dwellTime += dt;

      const tp = active.targetBody.translation();
      const tr = active.targetBody.rotation();
      const wp = weapon.body.translation();
      const wr = weapon.body.rotation();
      _pTarget.set(tp.x, tp.y, tp.z);
      _qTarget.set(tr.x, tr.y, tr.z, tr.w);
      _pWeapon.set(wp.x, wp.y, wp.z);
      _qWeapon.set(wr.x, wr.y, wr.z, wr.w);

      _anchor1World.copy(active.anchor1Local).applyQuaternion(_qTarget).add(_pTarget);
      _anchor2World.copy(active.anchor2Local).applyQuaternion(_qWeapon).add(_pWeapon);
      _entryWorld.copy(active.axis1Local).applyQuaternion(_qTarget).normalize();

      _diff.copy(_anchor2World).sub(_anchor1World);
      const depth = _diff.dot(_entryWorld);
      active.currentDepth = depth;
      if (depth > active.maxObservedDepth) {
        active.maxObservedDepth = depth;
      }

      const wv = weapon.body.linvel();
      const tv = active.targetBody.linvel();
      _wVel.set(wv.x, wv.y, wv.z);
      _tVel.set(tv.x, tv.y, tv.z);
      const relAxialVel = _wVel.sub(_tVel).dot(_entryWorld);

      // Apply viscous material resistance damping along the penetration axis
      const dampMag = THREE.MathUtils.clamp(
        -relAxialVel * weapon.spec.mass * (7.5 * active.resistance) * dt,
        -8.5,
        8.5,
      );
      if (Math.abs(dampMag) > 1e-4) {
        weapon.body.applyImpulse(
          {
            x: _entryWorld.x * dampMag,
            y: _entryWorld.y * dampMag,
            z: _entryWorld.z * dampMag,
          },
          true,
        );
      }

      // Accumulate outward axial pull impulse when held/pulled by a fighter
      const outwardSpeed = -relAxialVel;
      if (weapon.ownerId !== null && outwardSpeed > 0.38 && active.dwellTime > 0.06) {
        active.pullAccum += outwardSpeed * dt * 16;
      } else {
        active.pullAccum = Math.max(0, active.pullAccum - dt * 10);
      }

      const pen = weapon.spec.penetration;
      const pullThreshold = pen.extractionForce * (0.35 + active.resistance * 0.2) * 0.1;
      const shouldExtract =
        active.dwellTime >= 0.14 &&
        (weapon.ownerId === null
          ? depth < -0.015 && outwardSpeed > 0.6 && active.dwellTime > 0.45
          : depth < -0.008 ||
            (depth <= 0.012 && outwardSpeed > 0.25) ||
            (active.pullAccum >= pullThreshold && depth <= 0.036));

      if (shouldExtract) {
        this.extractWeapon(weaponId, _entryWorld, _anchor2World);
      }
    }

    // 2. Process queued embeds (pick highest-scoring candidate per weapon)
    if (this.queued.length > 0) {
      const bestByWeapon = new Map<string, PenetrationCandidate>();
      for (const c of this.queued) {
        const prev = bestByWeapon.get(c.weapon.id);
        if (!prev || c.score > prev.score) {
          bestByWeapon.set(c.weapon.id, c);
        }
      }
      this.queued.length = 0;

      for (const cand of bestByWeapon.values()) {
        this.createEmbed(cand);
      }
    }
  }

  private createEmbed(cand: PenetrationCandidate): void {
    const { weapon, targetBody, material, mode } = cand;
    if (weapon.isEmbedded || weapon.reEmbedCooldown > 0) return;
    if (
      !this.physics.world.bodies.contains(weapon.body.handle) ||
      !this.physics.world.bodies.contains(targetBody.handle)
    ) {
      return;
    }

    const resistance = MATERIAL_RESISTANCE[material];
    const pen = weapon.spec.penetration;
    const speed = cand.relVel.length();
    const speedRatio = THREE.MathUtils.clamp(speed / 6.5, 0.45, 1.35);
    const maxDepth = THREE.MathUtils.clamp(
      (pen.maxDepth * speedRatio) / Math.pow(resistance, 0.42),
      0.045,
      pen.maxDepth,
    );

    const tp = targetBody.translation();
    const tr = targetBody.rotation();
    const wp = weapon.body.translation();
    const wr = weapon.body.rotation();
    _pTarget.set(tp.x, tp.y, tp.z);
    _qTarget.set(tr.x, tr.y, tr.z, tr.w);
    _qTargetInv.copy(_qTarget).invert();
    _pWeapon.set(wp.x, wp.y, wp.z);
    _qWeapon.set(wr.x, wr.y, wr.z, wr.w);

    const anchorLocalY =
      mode === 'thrust' ? Math.max(0.25, weapon.spec.tipLocalY - 0.04) : weapon.spec.sweetSpotY;
    _anchor2Local.set(0, anchorLocalY, 0);
    _anchor2World.copy(_anchor2Local).applyQuaternion(_qWeapon).add(_pWeapon);

    // Build penetration axis pointing into the target
    _entryWorld.copy(cand.relVel).normalize();
    if (mode === 'thrust') {
      _entryWorld.lerp(weapon.thrustAxisWorld, 0.45).normalize();
    }

    const initialDepth = Math.min(maxDepth * 0.65, 0.11);
    _anchor1World.copy(_anchor2World).addScaledVector(_entryWorld, -initialDepth);

    _anchor1Local.copy(_anchor1World).sub(_pTarget).applyQuaternion(_qTargetInv);
    _axis1Local.copy(_entryWorld).applyQuaternion(_qTargetInv).normalize();

    const jData = RAPIER.JointData.prismatic(
      { x: _anchor1Local.x, y: _anchor1Local.y, z: _anchor1Local.z },
      { x: _anchor2Local.x, y: _anchor2Local.y, z: _anchor2Local.z },
      { x: _axis1Local.x, y: _axis1Local.y, z: _axis1Local.z },
    );
    jData.limitsEnabled = true;
    jData.limits = [-0.018, maxDepth];

    const joint = this.physics.world.createImpulseJoint(jData, targetBody, weapon.body, true);
    joint.setContactsEnabled(false);

    // Align both joint frames along _entryWorld while preserving exact entry orientation relative to targetBody
    _qWorldFrame.setFromUnitVectors(_xAxis, _entryWorld);
    _qWeaponInv.copy(_qWeapon).invert();
    _qFrame1.copy(_qTargetInv).multiply(_qWorldFrame);
    _qFrame2.copy(_qWeaponInv).multiply(_qWorldFrame);
    const prismaticJoint = joint as RAPIER.PrismaticImpulseJoint & {
      setFrameX1?: (q: { x: number; y: number; z: number; w: number }) => void;
      setFrameX2?: (q: { x: number; y: number; z: number; w: number }) => void;
    };
    prismaticJoint.setFrameX1?.({
      x: _qFrame1.x,
      y: _qFrame1.y,
      z: _qFrame1.z,
      w: _qFrame1.w,
    });
    prismaticJoint.setFrameX2?.({
      x: _qFrame2.x,
      y: _qFrame2.y,
      z: _qFrame2.z,
      w: _qFrame2.w,
    });

    // Absorb post-collision rebound so the penetrating blade sinks cleanly instead of bouncing out
    const tv = targetBody.linvel();
    const wAv = weapon.body.angvel();
    weapon.body.setLinvel(
      {
        x: tv.x + _entryWorld.x * 0.42,
        y: tv.y + _entryWorld.y * 0.42,
        z: tv.z + _entryWorld.z * 0.42,
      },
      true,
    );
    weapon.body.setAngvel({ x: wAv.x * 0.2, y: wAv.y * 0.2, z: wAv.z * 0.2 }, true);

    weapon.isEmbedded = true;
    weapon.embeddedMaterial = material;

    this.activeByWeapon.set(weapon.id, {
      weaponId: weapon.id,
      weapon,
      targetBody,
      targetBodyHandle: targetBody.handle,
      targetColliderHandle: cand.targetColliderHandle,
      material,
      resistance,
      joint,
      anchor1Local: _anchor1Local.clone(),
      anchor2Local: _anchor2Local.clone(),
      axis1Local: _axis1Local.clone(),
      maxDepth,
      currentDepth: initialDepth,
      maxObservedDepth: initialDepth,
      dwellTime: 0,
      pullAccum: 0,
      mode,
    });

    if (material === 'straw' || material === 'wood') {
      this.particles.spawnDust(cand.contactPoint, 6);
      this.audio.playImpact('wood', Math.min(1, speed / 8));
    } else if (material === 'flesh') {
      this.particles.spawnBlood(cand.contactPoint, 8);
      this.audio.playImpact('flesh', Math.min(1, speed / 8));
    } else if (material === 'armor') {
      this.particles.spawnSparks(cand.contactPoint, 6);
      this.audio.playImpact('armor', Math.min(1, speed / 8));
    }
  }

  private extractWeapon(
    weaponId: string,
    entryWorld: THREE.Vector3,
    extractPos: THREE.Vector3,
  ): void {
    const active = this.activeByWeapon.get(weaponId);
    if (!active) return;

    const { weapon, material } = active;
    this.removeActive(weaponId, true);

    if (this.physics.world.bodies.contains(weapon.body.handle)) {
      weapon.body.applyImpulse(
        {
          x: -entryWorld.x * weapon.spec.mass * 0.55,
          y: -entryWorld.y * weapon.spec.mass * 0.55 + 0.15,
          z: -entryWorld.z * weapon.spec.mass * 0.55,
        },
        true,
      );
    }

    const pos = { x: extractPos.x, y: extractPos.y, z: extractPos.z };
    if (material === 'straw' || material === 'wood') {
      this.particles.spawnDust(pos, 5);
      this.audio.playImpact('wood', 0.35);
    } else if (material === 'flesh') {
      this.particles.spawnBlood(pos, 5);
      this.audio.playImpact('flesh', 0.35);
    } else if (material === 'armor') {
      this.particles.spawnSparks(pos, 4);
      this.audio.playImpact('armor', 0.35);
    }
  }

  public clearForWeapon(weaponId: string): void {
    this.queued = this.queued.filter((q) => q.weapon.id !== weaponId);
    if (this.activeByWeapon.has(weaponId)) {
      this.removeActive(weaponId, true);
    }
  }

  public clearForTargetBody(bodyHandle: number): void {
    this.queued = this.queued.filter((q) => q.targetBody.handle !== bodyHandle);
    for (const [weaponId, active] of this.activeByWeapon.entries()) {
      if (active.targetBodyHandle === bodyHandle) {
        this.removeActive(weaponId, false);
      }
    }
  }

  public clearAll(): void {
    this.queued.length = 0;
    for (const weaponId of Array.from(this.activeByWeapon.keys())) {
      this.removeActive(weaponId, false);
    }
  }

  private removeActive(weaponId: string, setCooldown: boolean): void {
    const active = this.activeByWeapon.get(weaponId);
    if (!active) return;
    if (active.joint.isValid()) {
      this.physics.world.removeImpulseJoint(active.joint, true);
    }
    active.weapon.isEmbedded = false;
    active.weapon.embeddedMaterial = null;
    if (setCooldown) {
      active.weapon.reEmbedCooldown = 0.22;
    }
    this.activeByWeapon.delete(weaponId);
  }
}
