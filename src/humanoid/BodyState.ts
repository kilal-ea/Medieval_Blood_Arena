import * as THREE from 'three';
import { RAPIER } from '../physics/RapierLoader';
import { CollisionBit, makeCollisionGroups, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { BodyPartId } from '../core/types';
import { BODY_PART_ORDER } from './AnatomySpec';

const ENV_RAY_GROUPS = makeCollisionGroups(0xffff, CollisionBit.ENVIRONMENT);
const GRAVITY = 9.81;

export interface Point2D {
  x: number;
  z: number;
}

export interface FootContactState {
  inContact: boolean;
  colliderContact: boolean;
  groundY: number;
  heightAboveGround: number;
  groundNormal: THREE.Vector3;
  loadShare: number; // 0..1 approximate vertical load share
}

const _ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
const _qFoot = new THREE.Quaternion();
const _cornerLocal = new THREE.Vector3();
const _chestQ = new THREE.Quaternion();

// Foot cuboid half extents in AnatomySpec: [0.06, 0.036, 0.115]
const FOOT_HX = 0.062;
const FOOT_HY = 0.036;
const FOOT_HZ = 0.118;

/**
 * Per-fighter zero-allocation biomechanical body state updated before joint/locomotion control.
 * Aggregates exact 17-segment COM, raycast + narrow-phase foot ground contact, ground normals,
 * 2D convex-hull support polygon, signed balance margin, and Capture Point (DCM).
 */
export class BodyState {
  public readonly comPos = new THREE.Vector3();
  public readonly comVel = new THREE.Vector3();
  public totalMass = 0;

  public readonly pelvisPos = new THREE.Vector3();
  public readonly pelvisVel = new THREE.Vector3();
  public readonly chestPos = new THREE.Vector3();
  public readonly chestQuat = new THREE.Quaternion();
  public readonly chestForward = new THREE.Vector3(0, 0, -1);
  public readonly chestUp = new THREE.Vector3(0, 1, 0);
  public readonly chestRight = new THREE.Vector3(1, 0, 0);

  public readonly footPosL = new THREE.Vector3();
  public readonly footPosR = new THREE.Vector3();
  public readonly footVelL = new THREE.Vector3();
  public readonly footVelR = new THREE.Vector3();

  public readonly footL: FootContactState = {
    inContact: true,
    colliderContact: true,
    groundY: 0,
    heightAboveGround: 0,
    groundNormal: new THREE.Vector3(0, 1, 0),
    loadShare: 0.5,
  };
  public readonly footR: FootContactState = {
    inContact: true,
    colliderContact: true,
    groundY: 0,
    heightAboveGround: 0,
    groundNormal: new THREE.Vector3(0, 1, 0),
    loadShare: 0.5,
  };

  public readonly capturePointXZ: Point2D = { x: 0, z: 0 };
  public readonly supportCenterXZ: Point2D = { x: 0, z: 0 };
  public comInsideSupport = true;
  public supportMargin = 0;
  public captureMargin = 0;
  public grounded = true;

  // Pre-allocated convex hull pools (max 8 vertices for two rectangular feet)
  private readonly rawPts: Point2D[] = Array.from({ length: 8 }, () => ({ x: 0, z: 0 }));
  private rawCount = 0;
  private readonly lowerPts: Point2D[] = Array.from({ length: 8 }, () => ({ x: 0, z: 0 }));
  private readonly upperPts: Point2D[] = Array.from({ length: 8 }, () => ({ x: 0, z: 0 }));
  public readonly supportHull: Point2D[] = Array.from({ length: 8 }, () => ({ x: 0, z: 0 }));
  public supportHullCount = 0;

  private readonly segmentMasses: number[] = new Array(BODY_PART_ORDER.length).fill(0);
  private massesCached = false;

  public update(
    physics: PhysicsWorld,
    bodies: Record<BodyPartId, RAPIER.RigidBody>,
    colliders: Record<BodyPartId, RAPIER.Collider>,
  ): void {
    // 1. Exact 17-body center of mass & linear momentum
    let sumM = 0;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let vx = 0;
    let vy = 0;
    let vz = 0;

    for (let i = 0; i < BODY_PART_ORDER.length; i++) {
      const part = BODY_PART_ORDER[i];
      const b = bodies[part];
      if (!this.massesCached) {
        this.segmentMasses[i] = b.mass();
      }
      const m = this.segmentMasses[i];
      const p = b.translation();
      const lv = b.linvel();
      sumM += m;
      cx += m * p.x;
      cy += m * p.y;
      cz += m * p.z;
      vx += m * lv.x;
      vy += m * lv.y;
      vz += m * lv.z;
    }
    this.massesCached = true;
    this.totalMass = Math.max(1, sumM);
    const invM = 1 / this.totalMass;
    this.comPos.set(cx * invM, cy * invM, cz * invM);
    this.comVel.set(vx * invM, vy * invM, vz * invM);

    // 2. Pelvis & chest frames
    const pp = bodies.pelvis.translation();
    const pv = bodies.pelvis.linvel();
    this.pelvisPos.set(pp.x, pp.y, pp.z);
    this.pelvisVel.set(pv.x, pv.y, pv.z);

    const cp = bodies.chest.translation();
    const cr = bodies.chest.rotation();
    this.chestPos.set(cp.x, cp.y, cp.z);
    _chestQ.set(cr.x, cr.y, cr.z, cr.w).normalize();
    this.chestQuat.copy(_chestQ);
    this.chestForward.set(0, 0, -1).applyQuaternion(_chestQ);
    this.chestUp.set(0, 1, 0).applyQuaternion(_chestQ);
    this.chestRight.set(1, 0, 0).applyQuaternion(_chestQ);

    // 3. Foot positions & ground raycast + narrow-phase contact query
    this.updateFootState(physics, bodies.footL, colliders.footL, this.footPosL, this.footVelL, this.footL);
    this.updateFootState(physics, bodies.footR, colliders.footR, this.footPosR, this.footVelR, this.footR);

    this.grounded = this.footL.inContact || this.footR.inContact;

    // 4. Support load share estimate based on contact & height relative to ground
    const rawL = this.footL.inContact ? Math.max(0.05, 0.08 - this.footL.heightAboveGround) : 0;
    const rawR = this.footR.inContact ? Math.max(0.05, 0.08 - this.footR.heightAboveGround) : 0;
    const loadSum = rawL + rawR;
    if (loadSum > 1e-5) {
      this.footL.loadShare = rawL / loadSum;
      this.footR.loadShare = rawR / loadSum;
    } else {
      this.footL.loadShare = 0;
      this.footR.loadShare = 0;
    }

    // 5. Build 2D convex hull support polygon in XZ plane (0 heap allocations)
    this.rawCount = 0;
    if (this.footL.inContact) {
      this.appendFootCorners(bodies.footL);
    }
    if (this.footR.inContact) {
      this.appendFootCorners(bodies.footR);
    }
    this.computeConvexHull2D();

    if (this.supportHullCount > 0) {
      let sx = 0;
      let sz = 0;
      for (let i = 0; i < this.supportHullCount; i++) {
        sx += this.supportHull[i].x;
        sz += this.supportHull[i].z;
      }
      this.supportCenterXZ.x = sx / this.supportHullCount;
      this.supportCenterXZ.z = sz / this.supportHullCount;
      this.supportMargin = this.computeSignedMargin(this.comPos.x, this.comPos.z);
      this.comInsideSupport = this.supportMargin >= 0;
    } else {
      this.supportCenterXZ.x = this.pelvisPos.x;
      this.supportCenterXZ.z = this.pelvisPos.z;
      this.supportMargin = -0.25;
      this.comInsideSupport = false;
    }

    // 6. Linear Inverted Pendulum Capture Point (DCM): xi = p_com_xz + v_com_xz * sqrt(h / g)
    const groundY =
      this.footL.inContact && this.footR.inContact
        ? 0.5 * (this.footL.groundY + this.footR.groundY)
        : this.footL.inContact
          ? this.footL.groundY
          : this.footR.inContact
            ? this.footR.groundY
            : 0;
    const h = THREE.MathUtils.clamp(this.comPos.y - groundY, 0.25, 1.35);
    const omega0Inv = Math.sqrt(h / GRAVITY);
    this.capturePointXZ.x = this.comPos.x + this.comVel.x * omega0Inv;
    this.capturePointXZ.z = this.comPos.z + this.comVel.z * omega0Inv;
    this.captureMargin =
      this.supportHullCount > 0
        ? this.computeSignedMargin(this.capturePointXZ.x, this.capturePointXZ.z)
        : -0.25;
  }

  private updateFootState(
    physics: PhysicsWorld,
    footBody: RAPIER.RigidBody,
    footCol: RAPIER.Collider,
    outPos: THREE.Vector3,
    outVel: THREE.Vector3,
    outState: FootContactState,
  ): void {
    const p = footBody.translation();
    const v = footBody.linvel();
    outPos.set(p.x, p.y, p.z);
    outVel.set(v.x, v.y, v.z);

    // Raycast from just above ankle/foot center straight down against ENVIRONMENT colliders
    _ray.origin.x = p.x;
    _ray.origin.y = p.y + 0.14;
    _ray.origin.z = p.z;
    _ray.dir.x = 0;
    _ray.dir.y = -1;
    _ray.dir.z = 0;

    const hit = physics.world.castRayAndGetNormal(
      _ray,
      0.85,
      true,
      undefined,
      ENV_RAY_GROUPS,
    );

    if (hit) {
      outState.groundY = _ray.origin.y - hit.timeOfImpact;
      outState.groundNormal.set(hit.normal.x, hit.normal.y, hit.normal.z).normalize();
    } else {
      outState.groundY = 0;
      outState.groundNormal.set(0, 1, 0);
    }

    let hasEnvPair = false;
    physics.world.contactPairsWith(footCol, (otherCol) => {
      if (hasEnvPair) return;
      const meta = physics.getColliderMeta(otherCol.handle);
      if (!meta || meta.kind === 'environment') {
        hasEnvPair = true;
      }
    });
    outState.colliderContact = hasEnvPair;

    const soleY = p.y - FOOT_HY;
    outState.heightAboveGround = soleY - outState.groundY;
    outState.inContact = hasEnvPair || outState.heightAboveGround <= 0.045;
  }

  private appendFootCorners(footBody: RAPIER.RigidBody): void {
    const p = footBody.translation();
    const r = footBody.rotation();
    _qFoot.set(r.x, r.y, r.z, r.w);

    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        if (this.rawCount >= 8) return;
        _cornerLocal.set(sx * FOOT_HX, -FOOT_HY, sz * FOOT_HZ).applyQuaternion(_qFoot);
        const slot = this.rawPts[this.rawCount++];
        slot.x = p.x + _cornerLocal.x;
        slot.z = p.z + _cornerLocal.z;
      }
    }
  }

  private computeConvexHull2D(): void {
    const n = this.rawCount;
    if (n === 0) {
      this.supportHullCount = 0;
      return;
    }
    if (n <= 2) {
      for (let i = 0; i < n; i++) {
        this.supportHull[i].x = this.rawPts[i].x;
        this.supportHull[i].z = this.rawPts[i].z;
      }
      this.supportHullCount = n;
      return;
    }

    // Insertion sort rawPts in-place (n <= 8, zero allocation)
    for (let i = 1; i < n; i++) {
      const kx = this.rawPts[i].x;
      const kz = this.rawPts[i].z;
      let j = i - 1;
      while (j >= 0 && (this.rawPts[j].x > kx || (this.rawPts[j].x === kx && this.rawPts[j].z > kz))) {
        this.rawPts[j + 1].x = this.rawPts[j].x;
        this.rawPts[j + 1].z = this.rawPts[j].z;
        j--;
      }
      this.rawPts[j + 1].x = kx;
      this.rawPts[j + 1].z = kz;
    }

    let lCount = 0;
    for (let i = 0; i < n; i++) {
      const p = this.rawPts[i];
      while (
        lCount >= 2 &&
        cross2D(this.lowerPts[lCount - 2], this.lowerPts[lCount - 1], p) <= 0
      ) {
        lCount--;
      }
      this.lowerPts[lCount].x = p.x;
      this.lowerPts[lCount].z = p.z;
      lCount++;
    }

    let uCount = 0;
    for (let i = n - 1; i >= 0; i--) {
      const p = this.rawPts[i];
      while (
        uCount >= 2 &&
        cross2D(this.upperPts[uCount - 2], this.upperPts[uCount - 1], p) <= 0
      ) {
        uCount--;
      }
      this.upperPts[uCount].x = p.x;
      this.upperPts[uCount].z = p.z;
      uCount++;
    }

    let out = 0;
    for (let i = 0; i < lCount - 1 && out < 8; i++) {
      this.supportHull[out].x = this.lowerPts[i].x;
      this.supportHull[out].z = this.lowerPts[i].z;
      out++;
    }
    for (let i = 0; i < uCount - 1 && out < 8; i++) {
      this.supportHull[out].x = this.upperPts[i].x;
      this.supportHull[out].z = this.upperPts[i].z;
      out++;
    }
    this.supportHullCount = out;
  }

  /**
   * Returns positive distance to closest edge when (px, pz) is inside CCW convex polygon,
   * negative distance when outside.
   */
  public computeSignedMargin(px: number, pz: number): number {
    const n = this.supportHullCount;
    if (n < 3) return -0.25;
    let minSigned = Infinity;
    for (let i = 0; i < n; i++) {
      const a = this.supportHull[i];
      const b = this.supportHull[(i + 1) % n];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const len = Math.hypot(ex, ez);
      if (len < 1e-6) continue;
      // For CCW hull in (x, z), inward signed distance of p relative to directed edge a->b:
      const signed = (ex * (pz - a.z) - ez * (px - a.x)) / len;
      if (signed < minSigned) minSigned = signed;
    }
    return minSigned === Infinity ? -0.25 : minSigned;
  }
}

function cross2D(o: Point2D, a: Point2D, b: Point2D): number {
  return (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
}
