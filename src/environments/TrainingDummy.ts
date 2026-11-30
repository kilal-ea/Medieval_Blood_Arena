import * as THREE from 'three';
import { RAPIER } from '../physics/RapierLoader';
import {
  ALL_FIGHTERS_MASK,
  ALL_HELD_WEAPONS_MASK,
  CollisionBit,
  makeCollisionGroups,
  type PhysicsWorld,
} from '../physics/PhysicsWorld';
import { applyOrientationPDTorque } from '../physics/JointControllers';
import type { DummyHitZone } from '../core/types';
import type { TrainingDummyTarget } from '../combat/CombatSystem';
import { getDummyTextures } from './ProceduralTextures';

export interface ArticulatedDummyHitEvent {
  zone: DummyHitZone;
  damage: number;
  impactSpeed: number;
  pos: { x: number; y: number; z: number };
}

export interface ArticulatedTrainingDummy {
  root: THREE.Group;
  targets: TrainingDummyTarget[];
  torsoBody: RAPIER.RigidBody;
  headBody: RAPIER.RigidBody;
  leftArmBody: RAPIER.RigidBody;
  rightArmBody: RAPIER.RigidBody;
  updatePhysics: (dt: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

const _identityQuat = new THREE.Quaternion();
const _torsoQuat = new THREE.Quaternion();

interface StrawDummyGeos {
  strawTorso: THREE.LatheGeometry;
  strawHead: THREE.LatheGeometry;
  strawArm: THREE.LatheGeometry;
  strawTuft: THREE.ConeGeometry;
}

let cachedDummyGeos: StrawDummyGeos | null = null;

function getStrawDummyGeos(): StrawDummyGeos {
  if (cachedDummyGeos) return cachedDummyGeos;

  // Cinched straw sheaf torso: wide chest bundle -> waist rope pinch -> flared bottom straw skirt
  const strawTorso = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.17),
      new THREE.Vector2(0.185, -0.165),
      new THREE.Vector2(0.215, -0.11),
      new THREE.Vector2(0.172, -0.02),
      new THREE.Vector2(0.21, 0.08),
      new THREE.Vector2(0.232, 0.24),
      new THREE.Vector2(0.212, 0.36),
      new THREE.Vector2(0.135, 0.43),
      new THREE.Vector2(0.0, 0.44),
    ],
    16,
  );
  strawTorso.computeVertexNormals();

  // Stuffed burlap-and-straw sack head pinched cleanly at neck & top-knot
  const strawHead = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.135),
      new THREE.Vector2(0.068, -0.125),
      new THREE.Vector2(0.114, -0.055),
      new THREE.Vector2(0.124, 0.02),
      new THREE.Vector2(0.108, 0.095),
      new THREE.Vector2(0.052, 0.135),
      new THREE.Vector2(0.0, 0.145),
    ],
    14,
  );
  strawHead.computeVertexNormals();

  // Bound cylindrical straw sleeve with slight center bulge and wrist cinch
  const strawArm = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.19),
      new THREE.Vector2(0.058, -0.175),
      new THREE.Vector2(0.072, -0.09),
      new THREE.Vector2(0.078, 0.0),
      new THREE.Vector2(0.07, 0.09),
      new THREE.Vector2(0.054, 0.17),
      new THREE.Vector2(0.0, 0.185),
    ],
    12,
  );
  strawArm.computeVertexNormals();

  const strawTuft = new THREE.ConeGeometry(0.055, 0.12, 8);

  cachedDummyGeos = { strawTorso, strawHead, strawArm, strawTuft };
  return cachedDummyGeos;
}

export function createArticulatedTrainingDummy(
  pos: THREE.Vector3,
  physics: PhysicsWorld,
  scene: THREE.Scene,
  woodMat: THREE.Material,
  _leatherMat: THREE.Material,
  ironMat: THREE.Material,
  onHit?: (ev: ArticulatedDummyHitEvent) => void,
): ArticulatedTrainingDummy {
  const root = new THREE.Group();
  root.name = 'articulated_training_dummy';
  const bodies: RAPIER.RigidBody[] = [];
  const joints: RAPIER.ImpulseJoint[] = [];
  const colliderHandles: number[] = [];

  const geos = getStrawDummyGeos();
  const dTex = getDummyTextures(4);

  const strawBaseMat = new THREE.MeshStandardMaterial({
    color: 0xd4ae5c,
    map: dTex?.strawColor ?? null,
    roughnessMap: dTex?.strawRoughness ?? null,
    roughness: 0.92,
    metalness: 0.02,
  });

  const ropeMat = new THREE.MeshStandardMaterial({
    color: 0xa48554,
    map: dTex?.ropeColor ?? null,
    roughness: 0.9,
    metalness: 0.02,
  });

  const tuftMat = new THREE.MeshStandardMaterial({
    color: 0xe2c170,
    map: dTex?.strawColor ?? null,
    roughness: 0.95,
    metalness: 0.01,
  });

  // Dummy segments collide with environment, loose weapons, ALL held weapons, and fighters,
  // while excluding CollisionBit.DUMMY so articulated segments don't snag each other.
  const dummyGroups = makeCollisionGroups(
    CollisionBit.DUMMY,
    CollisionBit.ENVIRONMENT | CollisionBit.WEAPON | ALL_HELD_WEAPONS_MASK | ALL_FIGHTERS_MASK,
  );
  const baseGroups = makeCollisionGroups(
    CollisionBit.ENVIRONMENT,
    CollisionBit.ENVIRONMENT | CollisionBit.WEAPON | ALL_HELD_WEAPONS_MASK | ALL_FIGHTERS_MASK,
  );

  // Per-zone straw materials for localized hit flash
  const zoneMats: Record<DummyHitZone, THREE.MeshStandardMaterial> = {
    torso: strawBaseMat.clone(),
    head: strawBaseMat.clone(),
    left_arm: strawBaseMat.clone(),
    right_arm: strawBaseMat.clone(),
  };
  const zoneFlash: Record<DummyHitZone, number> = {
    torso: 0,
    head: 0,
    left_arm: 0,
    right_arm: 0,
  };

  // 1. Weighted Cross-Timber Medieval Pedestal Base (Fixed anchor keeping dummy upright & planted)
  const baseGroup = new THREE.Group();
  baseGroup.position.set(pos.x, 0.1, pos.z);
  const beamA = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.12, 0.18), woodMat);
  beamA.position.y = -0.02;
  const beamB = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 1.02), woodMat);
  beamB.position.y = -0.02;
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.14, 10), woodMat);
  plinth.position.y = 0.05;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.18, 10), ironMat);
  collar.position.y = 0.14;
  baseGroup.add(beamA, beamB, plinth, collar);
  setCastReceive(baseGroup);
  root.add(baseGroup);

  const baseBody = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(pos.x, 0.1, pos.z),
  );
  const baseCol = physics.world.createCollider(
    RAPIER.ColliderDesc.cylinder(0.09, 0.48).setCollisionGroups(baseGroups),
    baseBody,
  );
  bodies.push(baseBody);
  colliderHandles.push(baseCol.handle);
  physics.registerColliderMeta(baseCol.handle, {
    kind: 'environment',
    material: 'wood',
    penetrable: true,
  });

  // 2. Central Oak Stake + Cinched Bundled Straw Torso (Dynamic spring-pivot)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(pos.x, 1.02, pos.z);

  const oakPost = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 1.38, 10), woodMat);
  oakPost.position.y = -0.18;

  const strawBody = new THREE.Mesh(geos.strawTorso, zoneMats.torso);
  strawBody.scale.set(1.06, 1.0, 0.88);
  strawBody.position.y = 0.02;

  // Heavy twisted hemp rope bindings cinching waist, chest, and bottom skirt
  for (const [ry, rad] of [
    [-0.12, 0.2],
    [0.0, 0.185],
    [0.14, 0.215],
    [0.36, 0.206],
  ] as const) {
    const rope = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.017, 7, 16), ropeMat);
    rope.rotation.x = Math.PI * 0.5;
    rope.scale.set(1.05, 0.88, 1);
    rope.position.y = ry;
    torsoGroup.add(rope);
  }

  // Cross-spar shoulders emerging through upper torso
  const shoulderBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.62, 8), woodMat);
  shoulderBeam.rotation.z = Math.PI * 0.5;
  shoulderBeam.position.y = 0.41;

  // Frayed protruding straw skirt tufts at bottom
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const tuft = new THREE.Mesh(geos.strawTuft, tuftMat);
    tuft.position.set(Math.cos(a) * 0.15, -0.17, Math.sin(a) * 0.13);
    tuft.rotation.x = Math.PI;
    tuft.rotation.z = Math.cos(a) * 0.22;
    torsoGroup.add(tuft);
  }

  torsoGroup.add(oakPost, strawBody, shoulderBeam);
  setCastReceive(torsoGroup);
  root.add(torsoGroup);

  const torsoBody = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, 1.02, pos.z)
      .setLinearDamping(1.35)
      .setAngularDamping(3.1),
  );
  const torsoCol = physics.world.createCollider(
    RAPIER.ColliderDesc.cylinder(0.35, 0.22)
      .setTranslation(0, 0.12, 0)
      .setMass(19)
      .setFriction(0.6)
      .setRestitution(0.06)
      .setCollisionGroups(dummyGroups)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS,
      )
      .setContactForceEventThreshold(3),
    torsoBody,
  );
  bodies.push(torsoBody);
  colliderHandles.push(torsoCol.handle);
  physics.registerColliderMeta(torsoCol.handle, {
    kind: 'dummy',
    dummyZone: 'torso',
    material: 'straw',
    penetrable: true,
  });
  physics.registerInterpolated(torsoBody, torsoGroup);

  const baseJointData = RAPIER.JointData.spherical({ x: 0, y: 0.12, z: 0 }, { x: 0, y: -0.8, z: 0 });
  const baseJoint = physics.world.createImpulseJoint(baseJointData, baseBody, torsoBody, true);
  baseJoint.setContactsEnabled(false);
  joints.push(baseJoint);

  // 3. Articulated Tied Straw-Sack Head Target (with rope neck cinch + crown straw plume)
  const headGroup = new THREE.Group();
  headGroup.position.set(pos.x, 1.66, pos.z);

  const neckPeg = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 0.15, 8), woodMat);
  neckPeg.position.y = -0.11;

  const headSack = new THREE.Mesh(geos.strawHead, zoneMats.head);
  headSack.scale.set(0.95, 1.04, 1.0);

  const neckRope = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.015, 6, 14), ropeMat);
  neckRope.rotation.x = Math.PI * 0.5;
  neckRope.position.y = -0.105;

  const crownRope = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.012, 6, 12), ropeMat);
  crownRope.rotation.x = Math.PI * 0.5;
  crownRope.position.y = 0.118;

  const crownTuft = new THREE.Mesh(geos.strawTuft, tuftMat);
  crownTuft.position.y = 0.165;
  crownTuft.scale.set(1.1, 0.85, 1.1);

  headGroup.add(neckPeg, headSack, neckRope, crownRope, crownTuft);
  setCastReceive(headGroup);
  root.add(headGroup);

  const headBody = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, 1.66, pos.z)
      .setLinearDamping(1.05)
      .setAngularDamping(2.6),
  );
  const headCol = physics.world.createCollider(
    RAPIER.ColliderDesc.cylinder(0.13, 0.12)
      .setMass(4.2)
      .setFriction(0.5)
      .setRestitution(0.08)
      .setCollisionGroups(dummyGroups)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS,
      )
      .setContactForceEventThreshold(2.5),
    headBody,
  );
  bodies.push(headBody);
  colliderHandles.push(headCol.handle);
  physics.registerColliderMeta(headCol.handle, {
    kind: 'dummy',
    dummyZone: 'head',
    material: 'straw',
    penetrable: true,
  });
  physics.registerInterpolated(headBody, headGroup);

  const neckJointData = RAPIER.JointData.spherical({ x: 0, y: 0.49, z: 0 }, { x: 0, y: -0.15, z: 0 });
  const neckJoint = physics.world.createImpulseJoint(neckJointData, torsoBody, headBody, true);
  neckJoint.setContactsEnabled(false);
  joints.push(neckJoint);

  // 4. Articulated Straw-Wrapped Cross-Spar Arms
  const makeDummyArm = (
    side: -1 | 1,
    zone: 'left_arm' | 'right_arm',
  ): {
    body: RAPIER.RigidBody;
    colHandle: number;
  } => {
    const armX = pos.x + side * 0.45;
    const armY = 1.44;
    const armGroup = new THREE.Group();
    armGroup.position.set(armX, armY, pos.z);

    const coreSpar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.4, 8), woodMat);
    coreSpar.rotation.z = Math.PI * 0.5;

    const strawSleeve = new THREE.Mesh(geos.strawArm, zoneMats[zone]);
    strawSleeve.rotation.z = Math.PI * 0.5;

    const ropeIn = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.013, 6, 12), ropeMat);
    ropeIn.rotation.y = Math.PI * 0.5;
    ropeIn.position.x = -side * 0.1;

    const ropeOut = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.013, 6, 12), ropeMat);
    ropeOut.rotation.y = Math.PI * 0.5;
    ropeOut.position.x = side * 0.13;

    const endTuft = new THREE.Mesh(geos.strawTuft, tuftMat);
    endTuft.rotation.z = -side * Math.PI * 0.5;
    endTuft.position.x = side * 0.21;
    endTuft.scale.set(0.85, 0.85, 0.85);

    armGroup.add(coreSpar, strawSleeve, ropeIn, ropeOut, endTuft);
    setCastReceive(armGroup);
    root.add(armGroup);

    const armBody = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(armX, armY, pos.z)
        .setLinearDamping(1.1)
        .setAngularDamping(2.6),
    );
    const armCol = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.2, 0.062, 0.062)
        .setMass(3.1)
        .setFriction(0.5)
        .setRestitution(0.08)
        .setCollisionGroups(dummyGroups)
        .setActiveEvents(
          RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS,
        )
        .setContactForceEventThreshold(2.5),
      armBody,
    );
    bodies.push(armBody);
    colliderHandles.push(armCol.handle);
    physics.registerColliderMeta(armCol.handle, {
      kind: 'dummy',
      dummyZone: zone,
      material: 'straw',
      penetrable: true,
    });
    physics.registerInterpolated(armBody, armGroup);

    const armJointData = RAPIER.JointData.spherical(
      { x: side * 0.27, y: 0.42, z: 0 },
      { x: -side * 0.18, y: 0, z: 0 },
    );
    const armJoint = physics.world.createImpulseJoint(armJointData, torsoBody, armBody, true);
    armJoint.setContactsEnabled(false);
    joints.push(armJoint);

    return { body: armBody, colHandle: armCol.handle };
  };

  const leftArm = makeDummyArm(-1, 'left_arm');
  const rightArm = makeDummyArm(1, 'right_arm');

  scene.add(root);

  const registerTarget = (
    colHandle: number,
    body: RAPIER.RigidBody,
    zone: DummyHitZone,
  ): TrainingDummyTarget => ({
    colliderHandle: colHandle,
    zone,
    body,
    onHit: (damage, hitPos, impactSpeed = 0) => {
      zoneFlash[zone] = 0.22;
      onHit?.({ zone, damage, impactSpeed, pos: hitPos });
    },
  });

  const targets: TrainingDummyTarget[] = [
    registerTarget(torsoCol.handle, torsoBody, 'torso'),
    registerTarget(headCol.handle, headBody, 'head'),
    registerTarget(leftArm.colHandle, leftArm.body, 'left_arm'),
    registerTarget(rightArm.colHandle, rightArm.body, 'right_arm'),
  ];

  return {
    root,
    targets,
    torsoBody,
    headBody,
    leftArmBody: leftArm.body,
    rightArmBody: rightArm.body,
    updatePhysics: (dt: number) => {
      const tr = torsoBody.rotation();
      _torsoQuat.set(tr.x, tr.y, tr.z, tr.w);
      applyOrientationPDTorque(torsoBody, _identityQuat, 900, 62, 940, dt, 1);
      applyOrientationPDTorque(headBody, _torsoQuat, 94, 6.6, 90, dt, 1);
      applyOrientationPDTorque(leftArm.body, _torsoQuat, 64, 4.8, 60, dt, 1);
      applyOrientationPDTorque(rightArm.body, _torsoQuat, 64, 4.8, 60, dt, 1);
    },
    update: (dt: number) => {
      for (const z of ['torso', 'head', 'left_arm', 'right_arm'] as DummyHitZone[]) {
        if (zoneFlash[z] > 0) {
          zoneFlash[z] = Math.max(0, zoneFlash[z] - dt);
          const t = zoneFlash[z] / 0.22;
          zoneMats[z].emissive.setHex(0xc87d28);
          zoneMats[z].emissiveIntensity = t * 0.58;
        } else if (zoneMats[z].emissiveIntensity !== 0) {
          zoneMats[z].emissiveIntensity = 0;
        }
      }
    },
    dispose: () => {
      for (const b of [torsoBody, headBody, leftArm.body, rightArm.body]) {
        physics.unregisterInterpolated(b.handle);
      }
      for (const j of joints) {
        if (j.isValid()) physics.world.removeImpulseJoint(j, true);
      }
      for (const h of colliderHandles) {
        physics.unregisterColliderMeta(h);
      }
      for (const b of bodies) {
        if (physics.world.bodies.contains(b.handle)) {
          physics.world.removeRigidBody(b);
        }
      }
      strawBaseMat.dispose();
      ropeMat.dispose();
      tuftMat.dispose();
      for (const m of Object.values(zoneMats)) {
        m.dispose();
      }
      scene.remove(root);
    },
  };
}

function setCastReceive(group: THREE.Group): void {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}
