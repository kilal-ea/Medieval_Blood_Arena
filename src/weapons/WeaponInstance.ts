import * as THREE from 'three';
import { RAPIER } from '../physics/RapierLoader';
import {
  ALL_FIGHTERS_MASK,
  ALL_HELD_WEAPONS_MASK,
  CollisionBit,
  getHeldWeaponBit,
  makeCollisionGroups,
  type PhysicsWorld,
} from '../physics/PhysicsWorld';
import type { HandSide, SurfaceMaterial, WeaponType } from '../core/types';
import { WEAPON_CATALOG, type WeaponSpec } from './WeaponCatalog';
import { buildFlailPartMeshes, buildWeaponMesh } from './WeaponFactory';

const _tipLocal = new THREE.Vector3();
const _sweetLocal = new THREE.Vector3();
const _prevSweetWorld = new THREE.Vector3();
const _currSweetWorld = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _edgeLocal = new THREE.Vector3(1, 0, 0);

let nextWeaponUid = 1;

export class WeaponInstance {
  public readonly id: string;
  public readonly type: WeaponType;
  public readonly spec: WeaponSpec;
  public readonly heraldryColor?: number;
  public readonly mesh: THREE.Group;
  public readonly body: RAPIER.RigidBody;
  public readonly colliders: RAPIER.Collider[] = [];

  // Multi-body chain & spiked head for articulated flail
  public readonly extraBodies: RAPIER.RigidBody[] = [];
  public readonly extraJoints: RAPIER.ImpulseJoint[] = [];
  public readonly extraMeshes: THREE.Object3D[] = [];
  public headBody: RAPIER.RigidBody | null = null;

  public ownerId: string | null = null;
  public ownerCollisionBit = 0;
  public heldSide: HandSide | null = null;
  public gripJoint: RAPIER.ImpulseJoint | null = null;

  public readonly sweetSpotWorld = new THREE.Vector3();
  public readonly tipWorld = new THREE.Vector3();
  public readonly sweetSpotVelocity = new THREE.Vector3();
  public readonly edgeWorldDir = new THREE.Vector3(1, 0, 0);
  public readonly thrustAxisWorld = new THREE.Vector3(0, 1, 0);

  public isEmbedded = false;
  public embeddedMaterial: SurfaceMaterial | null = null;
  public reEmbedCooldown = 0;

  private hasPrevSweet = false;

  constructor(
    physics: PhysicsWorld,
    scene: THREE.Scene,
    type: WeaponType,
    spawnPos: THREE.Vector3,
    spawnQuat?: THREE.Quaternion,
    heraldryColor?: number,
  ) {
    this.id = `wpn_${nextWeaponUid++}_${type}`;
    this.type = type;
    this.spec = WEAPON_CATALOG[type];
    this.heraldryColor = heraldryColor;

    this.mesh = buildWeaponMesh(type, heraldryColor);
    this.mesh.position.copy(spawnPos);
    if (spawnQuat) this.mesh.quaternion.copy(spawnQuat);
    scene.add(this.mesh);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setLinearDamping(0.35)
      .setAngularDamping(0.65)
      .setCcdEnabled(true);

    if (spawnQuat) {
      bodyDesc.setRotation({ x: spawnQuat.x, y: spawnQuat.y, z: spawnQuat.z, w: spawnQuat.w });
    }

    this.body = physics.world.createRigidBody(bodyDesc);

    const defaultGroups = makeCollisionGroups(
      CollisionBit.WEAPON,
      CollisionBit.ENVIRONMENT |
        CollisionBit.WEAPON |
        ALL_HELD_WEAPONS_MASK |
        ALL_FIGHTERS_MASK |
        CollisionBit.DUMMY,
    );

    if (this.spec.isShield) {
      const colDesc = RAPIER.ColliderDesc.cuboid(
        this.spec.strikeHalfExtents.x,
        this.spec.strikeHalfExtents.y,
        this.spec.strikeHalfExtents.z,
      )
        .setMass(this.spec.mass)
        .setFriction(0.6)
        .setRestitution(0.15)
        .setCollisionGroups(defaultGroups)
        .setActiveEvents(
          RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS,
        )
        .setContactForceEventThreshold(8);

      const col = physics.world.createCollider(colDesc, this.body);
      this.colliders.push(col);
      physics.registerColliderMeta(col.handle, {
        kind: 'shield',
        weaponId: this.id,
        weaponType: this.type,
        material: 'shield',
        penetrable: false,
      });
    } else if (this.spec.hasChainPhysics) {
      this.buildFlailPhysics(physics, scene, spawnPos, spawnQuat, defaultGroups);
    } else {
      // Handle collider (lightweight mass at grip)
      const handleDesc = RAPIER.ColliderDesc.cylinder(0.12, 0.022)
        .setMass(this.spec.mass * 0.25)
        .setFriction(0.5)
        .setRestitution(0.1)
        .setCollisionGroups(defaultGroups);
      const handleCol = physics.world.createCollider(handleDesc, this.body);
      this.colliders.push(handleCol);
      physics.registerColliderMeta(handleCol.handle, {
        kind: 'weapon',
        weaponId: this.id,
        weaponType: this.type,
        isBladeEdge: false,
        material: 'metal',
        penetrable: false,
      });

      // Blade / striking head collider
      const bladeDesc = RAPIER.ColliderDesc.cuboid(
        this.spec.strikeHalfExtents.x,
        this.spec.strikeHalfExtents.y,
        this.spec.strikeHalfExtents.z,
      )
        .setTranslation(0, this.spec.strikeCenterY, 0)
        .setMass(this.spec.mass * 0.75)
        .setFriction(0.35)
        .setRestitution(0.2)
        .setCollisionGroups(defaultGroups)
        .setActiveEvents(
          RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS,
        )
        .setContactForceEventThreshold(5);

      const bladeCol = physics.world.createCollider(bladeDesc, this.body);
      this.colliders.push(bladeCol);
      physics.registerColliderMeta(bladeCol.handle, {
        kind: 'weapon',
        weaponId: this.id,
        weaponType: this.type,
        isBladeEdge: true,
        isBladeTip: true,
        material: 'metal',
        penetrable: false,
      });
    }

    physics.registerInterpolated(this.body, this.mesh);
    this.updateKinematics(1 / 60);
  }

  private buildFlailPhysics(
    physics: PhysicsWorld,
    scene: THREE.Scene,
    spawnPos: THREE.Vector3,
    spawnQuat: THREE.Quaternion | undefined,
    defaultGroups: number,
  ): void {
    const rot = spawnQuat ?? new THREE.Quaternion();
    const haftColDesc = RAPIER.ColliderDesc.cylinder(0.22, 0.02)
      .setTranslation(0, 0.11, 0)
      .setMass(0.95)
      .setFriction(0.5)
      .setRestitution(0.12)
      .setCollisionGroups(defaultGroups)
      .setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
    const haftCol = physics.world.createCollider(haftColDesc, this.body);
    this.colliders.push(haftCol);
    physics.registerColliderMeta(haftCol.handle, {
      kind: 'weapon',
      weaponId: this.id,
      weaponType: this.type,
      isBladeEdge: false,
      material: 'wood',
      penetrable: false,
    });

    const flailMeshes = buildFlailPartMeshes();
    const linkLen = 0.12;
    let prevBody = this.body;
    let prevAnchorLocalY = 0.39;

    const toWorld = (localY: number): THREE.Vector3 =>
      new THREE.Vector3(0, localY, 0).applyQuaternion(rot).add(spawnPos);

    let cursorY = 0.39;
    for (let i = 0; i < flailMeshes.links.length; i++) {
      cursorY += linkLen * 0.5;
      const linkPos = toWorld(cursorY);
      const linkMesh = flailMeshes.links[i];
      linkMesh.position.copy(linkPos);
      linkMesh.quaternion.copy(rot);
      scene.add(linkMesh);
      this.extraMeshes.push(linkMesh);

      const linkBody = physics.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(linkPos.x, linkPos.y, linkPos.z)
          .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
          .setLinearDamping(1.4)
          .setAngularDamping(2.0)
          .setCcdEnabled(true),
      );
      this.extraBodies.push(linkBody);

      const linkCol = physics.world.createCollider(
        RAPIER.ColliderDesc.capsule(linkLen * 0.36, 0.018)
          .setMass(0.14)
          .setFriction(0.35)
          .setRestitution(0.1)
          .setCollisionGroups(defaultGroups)
          .setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS),
        linkBody,
      );
      this.colliders.push(linkCol);
      physics.registerColliderMeta(linkCol.handle, {
        kind: 'weapon',
        weaponId: this.id,
        weaponType: this.type,
        isBladeEdge: false,
        material: 'metal',
        penetrable: false,
      });

      const joint = physics.world.createImpulseJoint(
        RAPIER.JointData.spherical(
          { x: 0, y: prevAnchorLocalY, z: 0 },
          { x: 0, y: -linkLen * 0.48, z: 0 },
        ),
        prevBody,
        linkBody,
        true,
      );
      joint.setContactsEnabled(false);
      this.extraJoints.push(joint);
      physics.registerInterpolated(linkBody, linkMesh);

      prevBody = linkBody;
      prevAnchorLocalY = linkLen * 0.48;
      cursorY += linkLen * 0.5;
    }

    // Spiked iron head ball
    const headPos = toWorld(cursorY + 0.08);
    const headMesh = flailMeshes.head;
    headMesh.position.copy(headPos);
    headMesh.quaternion.copy(rot);
    scene.add(headMesh);
    this.extraMeshes.push(headMesh);

    const headBody = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(headPos.x, headPos.y, headPos.z)
        .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
        .setLinearDamping(0.28)
        .setAngularDamping(0.45)
        .setCcdEnabled(true),
    );
    this.headBody = headBody;
    this.extraBodies.push(headBody);

    const headCol = physics.world.createCollider(
      RAPIER.ColliderDesc.ball(0.072)
        .setMass(1.05)
        .setFriction(0.42)
        .setRestitution(0.22)
        .setCollisionGroups(defaultGroups)
        .setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS)
        .setActiveEvents(
          RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS,
        )
        .setContactForceEventThreshold(4.5),
      headBody,
    );
    this.colliders.push(headCol);
    physics.registerColliderMeta(headCol.handle, {
      kind: 'weapon',
      weaponId: this.id,
      weaponType: this.type,
      isBladeEdge: true,
      isBladeTip: true,
      material: 'metal',
      penetrable: false,
    });

    const headJoint = physics.world.createImpulseJoint(
      RAPIER.JointData.spherical(
        { x: 0, y: prevAnchorLocalY, z: 0 },
        { x: 0, y: -0.078, z: 0 },
      ),
      prevBody,
      headBody,
      true,
    );
    headJoint.setContactsEnabled(false);
    this.extraJoints.push(headJoint);
    physics.registerInterpolated(headBody, headMesh);
  }

  public setHeldBy(
    physics: PhysicsWorld,
    fighterId: string,
    fighterCollisionBit: number,
    side: HandSide,
    joint: RAPIER.ImpulseJoint,
  ): void {
    this.ownerId = fighterId;
    this.ownerCollisionBit = fighterCollisionBit;
    this.heldSide = side;
    this.gripJoint = joint;

    const ownWeaponBit = getHeldWeaponBit(fighterCollisionBit);
    const isSharedExtraSlot = fighterCollisionBit === CollisionBit.FIGHTER_EXTRA;

    // For slots 0..5 use distinct bitmasks; for slots >= 6 use FIGHTER_EXTRA + ContactPair filter hooks
    const filter = isSharedExtraSlot
      ? CollisionBit.ENVIRONMENT |
        CollisionBit.WEAPON |
        ALL_HELD_WEAPONS_MASK |
        ALL_FIGHTERS_MASK |
        CollisionBit.DUMMY
      : (CollisionBit.ENVIRONMENT |
          CollisionBit.WEAPON |
          ALL_HELD_WEAPONS_MASK |
          ALL_FIGHTERS_MASK |
          CollisionBit.DUMMY) &
        ~fighterCollisionBit &
        ~ownWeaponBit;

    const groups = makeCollisionGroups(ownWeaponBit, filter);
    const useHooks = isSharedExtraSlot || this.spec.hasChainPhysics;

    for (const col of this.colliders) {
      col.setCollisionGroups(groups);
      if (useHooks) {
        col.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
      }
      const meta = physics.getColliderMeta(col.handle);
      if (meta) meta.fighterId = fighterId;
    }
    this.body.setLinearDamping(0.15);
    this.body.setAngularDamping(0.35);
    for (const eb of this.extraBodies) {
      eb.wakeUp();
    }
    this.hasPrevSweet = false;
    this.updateKinematics(1 / 60);
  }

  public release(physics: PhysicsWorld, impulse?: THREE.Vector3): void {
    if (this.gripJoint) {
      if (this.gripJoint.isValid()) {
        physics.world.removeImpulseJoint(this.gripJoint, true);
      }
      this.gripJoint = null;
    }

    this.ownerId = null;
    this.ownerCollisionBit = 0;
    this.heldSide = null;

    if (!physics.world.bodies.contains(this.body.handle)) {
      return;
    }

    const groups = makeCollisionGroups(
      CollisionBit.WEAPON,
      CollisionBit.ENVIRONMENT |
        CollisionBit.WEAPON |
        ALL_HELD_WEAPONS_MASK |
        ALL_FIGHTERS_MASK |
        CollisionBit.DUMMY,
    );
    for (const col of this.colliders) {
      if (!col.isValid()) continue;
      col.setCollisionGroups(groups);
      col.setActiveHooks(
        this.spec.hasChainPhysics ? RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS : RAPIER.ActiveHooks.NONE,
      );
      const meta = physics.getColliderMeta(col.handle);
      if (meta) meta.fighterId = undefined;
    }

    this.body.setLinearDamping(0.45);
    this.body.setAngularDamping(0.75);
    if (impulse) {
      this.body.applyImpulse({ x: impulse.x, y: impulse.y, z: impulse.z }, true);
      if (this.headBody && physics.world.bodies.contains(this.headBody.handle)) {
        this.headBody.applyImpulse({ x: impulse.x * 0.6, y: impulse.y * 0.6, z: impulse.z * 0.6 }, true);
      }
    }
  }

  public updateKinematics(dt: number): void {
    if (this.reEmbedCooldown > 0) {
      this.reEmbedCooldown = Math.max(0, this.reEmbedCooldown - dt);
    }
    const p = this.body.translation();
    const r = this.body.rotation();
    _pos.set(p.x, p.y, p.z);
    _quat.set(r.x, r.y, r.z, r.w);

    _prevSweetWorld.copy(this.sweetSpotWorld);

    if (this.headBody) {
      const hp = this.headBody.translation();
      _sweetLocal.set(hp.x, hp.y, hp.z);
      _tipLocal.set(hp.x, hp.y, hp.z);
    } else {
      _sweetLocal.set(0, this.spec.sweetSpotY, 0).applyQuaternion(_quat).add(_pos);
      _tipLocal.set(0, this.spec.tipLocalY, 0).applyQuaternion(_quat).add(_pos);
    }

    this.sweetSpotWorld.copy(_sweetLocal);
    this.tipWorld.copy(_tipLocal);

    if (this.hasPrevSweet && dt > 0.0001) {
      _currSweetWorld.copy(this.sweetSpotWorld).sub(_prevSweetWorld).divideScalar(dt);
      this.sweetSpotVelocity.copy(_currSweetWorld);
    } else {
      this.sweetSpotVelocity.set(0, 0, 0);
      this.hasPrevSweet = true;
    }

    this.edgeWorldDir.copy(_edgeLocal).applyQuaternion(_quat).normalize();
    this.thrustAxisWorld.set(0, 1, 0).applyQuaternion(_quat).normalize();
  }

  public dispose(physics: PhysicsWorld, scene: THREE.Scene): void {
    if (this.gripJoint && this.gripJoint.isValid()) {
      physics.world.removeImpulseJoint(this.gripJoint, true);
    }
    this.gripJoint = null;

    for (const ej of this.extraJoints) {
      if (ej.isValid()) {
        physics.world.removeImpulseJoint(ej, true);
      }
    }
    this.extraJoints.length = 0;

    physics.unregisterInterpolated(this.body.handle);
    for (const eb of this.extraBodies) {
      physics.unregisterInterpolated(eb.handle);
    }

    for (const col of this.colliders) {
      physics.unregisterColliderMeta(col.handle);
    }
    this.colliders.length = 0;

    for (const eb of this.extraBodies) {
      if (physics.world.bodies.contains(eb.handle)) {
        physics.world.removeRigidBody(eb);
      }
    }
    this.extraBodies.length = 0;
    this.headBody = null;

    for (const em of this.extraMeshes) {
      scene.remove(em);
    }
    this.extraMeshes.length = 0;

    if (physics.world.bodies.contains(this.body.handle)) {
      physics.world.removeRigidBody(this.body);
    }
    scene.remove(this.mesh);
  }
}
