import * as THREE from 'three';
import { RAPIER } from '../physics/RapierLoader';
import {
  CollisionBit,
  ALL_FIGHTERS_MASK,
  ALL_HELD_WEAPONS_MASK,
  makeCollisionGroups,
  type PhysicsWorld,
} from '../physics/PhysicsWorld';
import type { TrainingDummyTarget } from '../combat/CombatSystem';
import type { ArenaId, GameModeId, WeaponType } from '../core/types';
import { getDummyTextures, type ArenaTextureSet } from './ProceduralTextures';
import { createArticulatedTrainingDummy, type ArticulatedDummyHitEvent } from './TrainingDummy';
import { applyOrientationPDTorque } from '../physics/JointControllers';

export type ArenaKind = 'free_training' | 'training' | 'colosseum' | ArenaId;

export interface ArenaMetadata {
  id: ArenaId;
  label: string;
  description: string;
  radius: number;
  skyColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  sunColor: number;
  sunIntensity: number;
  ambientSky: number;
  ambientGround: number;
}

export const ARENA_CATALOG: Record<ArenaId, ArenaMetadata> = {
  medieval_castle: {
    id: 'medieval_castle',
    label: 'Castle Courtyard',
    description: 'Battlemented keep walls, iron portcullis, and flagstone bailey under dusk torches.',
    radius: 17.5,
    skyColor: 0x1b2028,
    fogColor: 0x1b2028,
    fogNear: 24,
    fogFar: 74,
    sunColor: 0xffdfad,
    sunIntensity: 2.35,
    ambientSky: 0x99aacc,
    ambientGround: 0x3b2f24,
  },
  wooden: {
    id: 'wooden',
    label: 'Timber Palisade',
    description: 'Sturdy timber fort yard with barrel cover, sparring ring, and planked battlements.',
    radius: 15.5,
    skyColor: 0x3d332a,
    fogColor: 0x3d332a,
    fogNear: 22,
    fogFar: 72,
    sunColor: 0xffe4b8,
    sunIntensity: 2.55,
    ambientSky: 0xd0be9f,
    ambientGround: 0x453220,
  },
  stone: {
    id: 'stone',
    label: 'Highland Stone Ring',
    description: 'Weathered granite flagstones surrounded by ancient monolith pillars and stone plinths.',
    radius: 17.0,
    skyColor: 0x46525e,
    fogColor: 0x46525e,
    fogNear: 25,
    fogFar: 78,
    sunColor: 0xeaf0f6,
    sunIntensity: 2.45,
    ambientSky: 0xb7c7d6,
    ambientGround: 0x3f403e,
  },
  snow: {
    id: 'snow',
    label: 'Frozen Fjord',
    description: 'Frost-crusted northern ring ringed by snowdrifts, glacial boulders, and pine timber.',
    radius: 17.5,
    skyColor: 0x7b92a8,
    fogColor: 0x7b92a8,
    fogNear: 22,
    fogFar: 72,
    sunColor: 0xf4f8ff,
    sunIntensity: 2.65,
    ambientSky: 0xd9e8f6,
    ambientGround: 0x627080,
  },
  gladiator: {
    id: 'gladiator',
    label: 'Crimson Colosseum',
    description: 'Sun-scorched sandstone arena ringed by tiered stands and blazing iron braziers.',
    radius: 16.5,
    skyColor: 0x26201a,
    fogColor: 0x26201a,
    fogNear: 24,
    fogFar: 76,
    sunColor: 0xffd9a3,
    sunIntensity: 2.7,
    ambientSky: 0xbfcfe0,
    ambientGround: 0x4a3928,
  },
  open_battlefield: {
    id: 'open_battlefield',
    label: 'Open Battlefield',
    description: 'Expansive war-torn meadow with wooden cheval-de-frise stakes and wide flanking room.',
    radius: 24.0,
    skyColor: 0x5c7182,
    fogColor: 0x5c7182,
    fogNear: 32,
    fogFar: 95,
    sunColor: 0xfff0d4,
    sunIntensity: 2.8,
    ambientSky: 0xd0e2f0,
    ambientGround: 0x454f34,
  },
};

export const ARENA_LIST: ArenaMetadata[] = [
  ARENA_CATALOG.medieval_castle,
  ARENA_CATALOG.wooden,
  ARENA_CATALOG.stone,
  ARENA_CATALOG.snow,
  ARENA_CATALOG.gladiator,
  ARENA_CATALOG.open_battlefield,
];

export interface SpawnPoint {
  pos: THREE.Vector3;
  yaw: number;
  teamId: number;
}

export function generateArenaSpawns(
  arenaId: ArenaId | 'free_training' | 'training' | 'colosseum',
  mode: GameModeId,
  teamASize: number,
  teamBSize: number,
  ffaCount: number,
): SpawnPoint[] {
  const radius =
    arenaId === 'free_training' || arenaId === 'training'
      ? 11
      : arenaId === 'colosseum'
        ? 13.5
        : (ARENA_CATALOG[arenaId]?.radius ?? 16.5) - 3.5;

  if (mode === 'ffa') {
    const count = Math.max(2, Math.min(10, ffaCount));
    const ringR = Math.min(radius - 1.2, Math.max(5.5, count * 1.15));
    const out: SpawnPoint[] = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const x = Math.cos(a) * ringR;
      const z = Math.sin(a) * ringR;
      // Local fighter forward is -Z; facing (0,0,0) from (x, z) requires atan2(x, z)
      const yaw = Math.atan2(x, z);
      out.push({
        pos: new THREE.Vector3(x, 0, z),
        yaw,
        teamId: i,
      });
    }
    return out;
  }

  const countA = Math.max(1, Math.min(5, teamASize));
  const countB = Math.max(0, Math.min(5, teamBSize));
  const sepX = mode === 'king_of_arena' ? Math.min(radius - 1.5, 9.2) : Math.min(radius - 2.0, 6.2);
  const out: SpawnPoint[] = [];

  const placeLine = (count: number, sideSign: -1 | 1, teamId: number) => {
    const yaw = sideSign < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    const spacing = 2.05;
    for (let i = 0; i < count; i++) {
      const offsetZ = (i - (count - 1) * 0.5) * spacing;
      const arcX = sideSign * (sepX - Math.abs(offsetZ) * 0.16);
      out.push({
        pos: new THREE.Vector3(arcX, 0, offsetZ),
        yaw,
        teamId,
      });
    }
  };

  placeLine(countA, -1, 0);
  placeLine(countB, 1, 1);
  return out;
}

export interface ArenaBuildResult {
  root: THREE.Group;
  bodies: RAPIER.RigidBody[];
  joints: RAPIER.ImpulseJoint[];
  dummies: TrainingDummyTarget[];
  rackSpawns: Array<{ type: WeaponType; pos: THREE.Vector3; quat: THREE.Quaternion }>;
  torchLights: THREE.PointLight[];
  arenaRadius: number;
  atmosphere: ArenaMetadata;
  kotaZoneRadius: number;
  setKotaZoneState: (ownerTeam: number | null, contested: boolean) => void;
  updatePhysics?: (dt: number) => void;
  update?: (dt: number) => void;
  dispose: () => void;
}

export function buildArena(
  kind: ArenaKind,
  physics: PhysicsWorld,
  scene: THREE.Scene,
  textures: ArenaTextureSet,
  onDummyHit?: (damage: number, pos: { x: number; y: number; z: number }) => void,
  onArticulatedDummyHit?: (ev: ArticulatedDummyHitEvent) => void,
  options?: { isKota?: boolean },
): ArenaBuildResult {
  const root = new THREE.Group();
  root.name = `arena_${kind}`;
  const bodies: RAPIER.RigidBody[] = [];
  const joints: RAPIER.ImpulseJoint[] = [];
  const dummies: TrainingDummyTarget[] = [];
  const rackSpawns: Array<{ type: WeaponType; pos: THREE.Vector3; quat: THREE.Quaternion }> = [];
  const torchLights: THREE.PointLight[] = [];
  const colliderHandles: number[] = [];

  const resolvedArenaId: ArenaId =
    kind === 'free_training' || kind === 'training'
      ? 'wooden'
      : kind === 'colosseum'
        ? 'gladiator'
        : kind;
  const atmosphere = ARENA_CATALOG[resolvedArenaId];
  let arenaRadius = atmosphere.radius;

  const envGroups = makeCollisionGroups(
    CollisionBit.ENVIRONMENT,
    CollisionBit.WEAPON | ALL_FIGHTERS_MASK | CollisionBit.DUMMY,
  );

  // Extended natural horizon ground (prevents floating rectangle in void)
  const outerMap =
    kind === 'snow' ? (textures.snowColor ?? textures.sandColor) : textures.grassColor;
  const outerGroundMat = new THREE.MeshStandardMaterial({
    map: outerMap,
    color: kind === 'snow' ? 0xd9e4ef : 0xffffff,
    roughness: 0.95,
    metalness: 0.0,
  });
  const outerGround = new THREE.Mesh(new THREE.CircleGeometry(140, 48), outerGroundMat);
  outerGround.rotation.x = -Math.PI * 0.5;
  outerGround.position.y = -0.04;
  outerGround.receiveShadow = true;
  root.add(outerGround);

  // Rolling distant hills ring
  const hillGeo = new THREE.ConeGeometry(28, 12, 7);
  const hillMat = new THREE.MeshStandardMaterial({
    color: kind === 'snow' ? 0x8998a8 : 0x2c3024,
    roughness: 0.96,
    metalness: 0,
  });
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2;
    const dist = 68 + (i % 3) * 14;
    const hill = new THREE.Mesh(hillGeo, hillMat);
    hill.position.set(Math.cos(angle) * dist, 4.5, Math.sin(angle) * dist);
    hill.scale.set(1.3 + (i % 2) * 0.5, 0.8 + (i % 3) * 0.35, 1.2);
    hill.rotation.y = angle;
    root.add(hill);
  }

  // Static infinite-thickness arena floor physics slab
  const floorBody = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  const floorCol = physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(60, 0.5, 60)
      .setFriction(0.95)
      .setRestitution(0.05)
      .setCollisionGroups(envGroups),
    floorBody,
  );
  bodies.push(floorBody);
  colliderHandles.push(floorCol.handle);
  physics.registerColliderMeta(floorCol.handle, { kind: 'environment', material: 'stone' });

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneColor,
    roughness: 0.86,
    metalness: 0.06,
  });
  const darkStoneMat = new THREE.MeshStandardMaterial({
    map: textures.darkStoneColor ?? textures.stoneColor,
    color: textures.darkStoneColor ? 0xffffff : 0x45484f,
    roughness: 0.88,
    metalness: 0.08,
  });
  const sandMat = new THREE.MeshStandardMaterial({
    map: textures.sandColor,
    roughness: 0.94,
    metalness: 0.02,
  });
  const snowMat = new THREE.MeshStandardMaterial({
    map: textures.snowColor ?? textures.sandColor,
    color: 0xe1ecf7,
    roughness: 0.92,
    metalness: 0.02,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodColor,
    roughness: 0.82,
    metalness: 0.05,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x34363a,
    roughness: 0.45,
    metalness: 0.85,
  });
  const bannerRedMat = new THREE.MeshStandardMaterial({
    color: 0x7b1a1a,
    roughness: 0.85,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const bannerBlueMat = new THREE.MeshStandardMaterial({
    color: 0x1e3f6b,
    roughness: 0.85,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const bannerGoldMat = new THREE.MeshStandardMaterial({
    color: 0xc29338,
    roughness: 0.35,
    metalness: 0.78,
  });

  const articulatedDummies: Array<{
    updatePhysics: (dt: number) => void;
    update: (dt: number) => void;
    dispose: () => void;
  }> = [];
  const legacyDummyBodies: RAPIER.RigidBody[] = [];

  if (kind === 'free_training') {
    arenaRadius = 14.5;
    const yard = new THREE.Mesh(new THREE.CircleGeometry(15.5, 40), sandMat);
    yard.rotation.x = -Math.PI * 0.5;
    yard.position.y = 0.005;
    yard.receiveShadow = true;
    root.add(yard);

    const practiceRing = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.8, 40), stoneMat);
    practiceRing.rotation.x = -Math.PI * 0.5;
    practiceRing.position.set(0, 0.015, -1.6);
    practiceRing.receiveShadow = true;
    root.add(practiceRing);

    buildTimberPalisade(14.5, 16, root, woodMat, envGroups, physics, bodies, colliderHandles, true);

    buildWeaponRack(
      new THREE.Vector3(-2.65, 0, -0.45),
      Math.PI * 0.36,
      root,
      woodMat,
      ironMat,
      bodies,
      colliderHandles,
      envGroups,
      physics,
      rackSpawns,
    );

    const benchStand = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 0.56), woodMat);
    benchStand.position.set(2.25, 0.21, -0.5);
    benchStand.rotation.y = -Math.PI * 0.28;
    benchStand.castShadow = true;
    benchStand.receiveShadow = true;
    root.add(benchStand);

    const benchBody = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(2.25, 0.21, -0.5)
        .setRotation(
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI * 0.28),
        ),
    );
    const benchCol = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.575, 0.21, 0.28).setCollisionGroups(envGroups),
      benchBody,
    );
    bodies.push(benchBody);
    colliderHandles.push(benchCol.handle);
    physics.registerColliderMeta(benchCol.handle, {
      kind: 'environment',
      material: 'wood',
      penetrable: true,
    });

    const qBench = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI * 0.28);
    rackSpawns.push(
      {
        type: 'longsword',
        pos: new THREE.Vector3(2.12, 0.54, -0.38),
        quat: qBench.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 0.46, 0.12, 0))),
      },
      {
        type: 'shield',
        pos: new THREE.Vector3(2.42, 0.56, -0.64),
        quat: qBench.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.24, 0, 0))),
      },
    );

    const leatherDummyMat = new THREE.MeshStandardMaterial({
      color: 0x7b2c20,
      roughness: 0.78,
      metalness: 0.06,
    });
    const dummy = createArticulatedTrainingDummy(
      new THREE.Vector3(0, 0, -1.8),
      physics,
      scene,
      woodMat,
      leatherDummyMat,
      ironMat,
      onArticulatedDummyHit,
    );
    dummies.push(...dummy.targets);
    articulatedDummies.push(dummy);
  } else if (kind === 'training') {
    arenaRadius = 14.5;
    const yard = new THREE.Mesh(new THREE.CircleGeometry(15.5, 40), sandMat);
    yard.rotation.x = -Math.PI * 0.5;
    yard.position.y = 0.005;
    yard.receiveShadow = true;
    root.add(yard);

    const centerRing = new THREE.Mesh(new THREE.RingGeometry(4.6, 5.1, 36), stoneMat);
    centerRing.rotation.x = -Math.PI * 0.5;
    centerRing.position.y = 0.015;
    centerRing.receiveShadow = true;
    root.add(centerRing);

    buildTimberPalisade(14.5, 16, root, woodMat, envGroups, physics, bodies, colliderHandles, false);

    const dais = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.28, 3.2), woodMat);
    dais.position.set(-6.5, 0.14, -5.5);
    dais.castShadow = true;
    dais.receiveShadow = true;
    root.add(dais);

    const daisBody = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(-6.5, 0.14, -5.5),
    );
    const daisCol = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(1.6, 0.14, 1.6).setCollisionGroups(envGroups),
      daisBody,
    );
    bodies.push(daisBody);
    colliderHandles.push(daisCol.handle);
    physics.registerColliderMeta(daisCol.handle, { kind: 'environment' });

    buildWeaponRack(new THREE.Vector3(-4.8, 0, 5.5), 0.35, root, woodMat, ironMat, bodies, colliderHandles, envGroups, physics, rackSpawns);

    const dummyPositions = [
      new THREE.Vector3(4.2, 0, -3.5),
      new THREE.Vector3(6.2, 0, 1.2),
    ];
    dummyPositions.forEach((dPos) => {
      const dummy = buildTrainingDummy(
        dPos,
        root,
        woodMat,
        bannerRedMat,
        ironMat,
        physics,
        bodies,
        joints,
        colliderHandles,
        onDummyHit,
      );
      legacyDummyBodies.push(dummy.body as RAPIER.RigidBody);
      dummies.push(dummy);
    });
  } else if (kind === 'medieval_castle') {
    // MEDIEVAL CASTLE COURTYARD
    arenaRadius = 17.5;
    const floorDisk = new THREE.Mesh(new THREE.CircleGeometry(arenaRadius + 1.2, 48), darkStoneMat);
    floorDisk.rotation.x = -Math.PI * 0.5;
    floorDisk.position.y = 0.008;
    floorDisk.receiveShadow = true;
    root.add(floorDisk);

    const innerCircle = new THREE.Mesh(new THREE.RingGeometry(5.6, 6.2, 48), stoneMat);
    innerCircle.rotation.x = -Math.PI * 0.5;
    innerCircle.position.y = 0.016;
    innerCircle.receiveShadow = true;
    root.add(innerCircle);

    const wallSegs = 20;
    for (let i = 0; i < wallSegs; i++) {
      const a = (i / wallSegs) * Math.PI * 2;
      const am = ((i + 0.5) / wallSegs) * Math.PI * 2;
      const segW = 2 * arenaRadius * Math.sin(Math.PI / wallSegs) + 0.4;
      const wx = Math.cos(am) * arenaRadius;
      const wz = Math.sin(am) * arenaRadius;
      const rotY = -am + Math.PI * 0.5;

      const wall = new THREE.Mesh(new THREE.BoxGeometry(segW, 4.4, 1.4), darkStoneMat);
      wall.position.set(wx, 2.2, wz);
      wall.rotation.y = rotY;
      wall.castShadow = true;
      wall.receiveShadow = true;
      root.add(wall);

      // Castle crenellation merlons
      const merlon = new THREE.Mesh(new THREE.BoxGeometry(segW * 0.36, 0.9, 1.5), stoneMat);
      merlon.position.set(wx, 4.85, wz);
      merlon.rotation.y = rotY;
      merlon.castShadow = true;
      root.add(merlon);

      addFixedBoxCollider(
        physics,
        bodies,
        colliderHandles,
        envGroups,
        wx,
        2.2,
        wz,
        rotY,
        segW * 0.5,
        2.2,
        0.7,
        'stone',
      );

      if (i % 5 === 0) {
        const px = Math.cos(a) * (arenaRadius - 0.6);
        const pz = Math.sin(a) * (arenaRadius - 0.6);
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.5, 7.6, 10), stoneMat);
        tower.position.set(px, 3.8, pz);
        tower.castShadow = true;
        tower.receiveShadow = true;
        root.add(tower);

        const banner = new THREE.Mesh(
          new THREE.PlaneGeometry(0.95, 2.6),
          i % 10 === 0 ? bannerRedMat : bannerBlueMat,
        );
        banner.position.set(Math.cos(a) * (arenaRadius - 2.0), 3.4, Math.sin(a) * (arenaRadius - 2.0));
        banner.rotation.y = -a - Math.PI * 0.5;
        root.add(banner);

        const pLight = new THREE.PointLight(0xff8630, 14, 22, 1.8);
        pLight.position.set(px * 0.85, 5.2, pz * 0.85);
        root.add(pLight);
        torchLights.push(pLight);
      }
    }

    // Iron portcullis gatehouse ornament on north wall
    const portcullis = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.8, 0.25), ironMat);
    portcullis.position.set(0, 1.9, -(arenaRadius - 0.8));
    root.add(portcullis);

    // Two low stone supply crates/parapets for tactical cover
    for (const side of [-1, 1]) {
      const cx = side * 6.8;
      const cz = side * 2.8;
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.05, 1.5), woodMat);
      crate.position.set(cx, 0.525, cz);
      crate.castShadow = true;
      crate.receiveShadow = true;
      root.add(crate);
      addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, cx, 0.525, cz, 0, 0.75, 0.525, 0.75, 'wood', true);
    }

    buildWeaponRack(new THREE.Vector3(0, 0, 14.0), Math.PI, root, woodMat, ironMat, bodies, colliderHandles, envGroups, physics, rackSpawns);
  } else if (kind === 'wooden') {
    // WOODEN TIMBER ARENA
    arenaRadius = 15.5;
    const plankFloor = new THREE.Mesh(new THREE.CircleGeometry(arenaRadius + 0.8, 40), woodMat);
    plankFloor.rotation.x = -Math.PI * 0.5;
    plankFloor.position.y = 0.008;
    plankFloor.receiveShadow = true;
    root.add(plankFloor);

    const sandPatch = new THREE.Mesh(new THREE.RingGeometry(4.2, 4.7, 36), sandMat);
    sandPatch.rotation.x = -Math.PI * 0.5;
    sandPatch.position.y = 0.015;
    root.add(sandPatch);

    buildTimberPalisade(arenaRadius, 18, root, woodMat, envGroups, physics, bodies, colliderHandles, true);

    // Corner wooden barrels & timber blockades
    const barrelCoords: Array<[number, number]> = [
      [-6.5, -5.0],
      [6.5, 5.0],
      [-7.2, 4.5],
      [7.2, -4.5],
    ];
    for (const [bx, bz] of barrelCoords) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.42, 0.95, 12), woodMat);
      barrel.position.set(bx, 0.475, bz);
      barrel.castShadow = true;
      barrel.receiveShadow = true;
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.024, 6, 14), ironMat);
      hoop.rotation.x = Math.PI * 0.5;
      hoop.position.set(bx, 0.65, bz);
      root.add(barrel, hoop);
      addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, bx, 0.475, bz, 0, 0.44, 0.475, 0.44, 'wood', true);
    }

    buildWeaponRack(new THREE.Vector3(0, 0, 12.2), Math.PI, root, woodMat, ironMat, bodies, colliderHandles, envGroups, physics, rackSpawns);
  } else if (kind === 'stone') {
    // HIGHLAND STONE ARENA
    arenaRadius = 17.0;
    const stoneDisk = new THREE.Mesh(new THREE.CircleGeometry(arenaRadius + 1.0, 44), stoneMat);
    stoneDisk.rotation.x = -Math.PI * 0.5;
    stoneDisk.position.y = 0.008;
    stoneDisk.receiveShadow = true;
    root.add(stoneDisk);

    const innerRing = new THREE.Mesh(new THREE.RingGeometry(5.0, 5.6, 44), darkStoneMat);
    innerRing.rotation.x = -Math.PI * 0.5;
    innerRing.position.y = 0.015;
    root.add(innerRing);

    const segments = 20;
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const am = ((i + 0.5) / segments) * Math.PI * 2;
      const segW = 2 * arenaRadius * Math.sin(Math.PI / segments) + 0.35;
      const wx = Math.cos(am) * arenaRadius;
      const wz = Math.sin(am) * arenaRadius;
      const rotY = -am + Math.PI * 0.5;

      const lowWall = new THREE.Mesh(new THREE.BoxGeometry(segW, 1.9, 1.0), stoneMat);
      lowWall.position.set(wx, 0.95, wz);
      lowWall.rotation.y = rotY;
      lowWall.castShadow = true;
      lowWall.receiveShadow = true;
      root.add(lowWall);

      addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, wx, 0.95, wz, rotY, segW * 0.5, 0.95, 0.5, 'stone');

      if (i % 2 === 0) {
        const px = Math.cos(a) * (arenaRadius - 0.5);
        const pz = Math.sin(a) * (arenaRadius - 0.5);
        const monolith = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.4, 0.9), darkStoneMat);
        monolith.position.set(px, 2.2, pz);
        monolith.castShadow = true;
        root.add(monolith);
      }
    }

    // Two carved stone plinths
    for (const side of [-1, 1]) {
      const sx = side * 6.8;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 1.8), stoneMat);
      plinth.position.set(sx, 0.55, 0);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      root.add(plinth);
      addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, sx, 0.55, 0, 0, 0.7, 0.55, 0.9, 'stone');
    }
    buildWeaponRack(new THREE.Vector3(0, 0, 13.4), Math.PI, root, woodMat, ironMat, bodies, colliderHandles, envGroups, physics, rackSpawns);
  } else if (kind === 'snow') {
    // FROZEN NORDIC SNOW ARENA
    arenaRadius = 17.5;
    const snowDisk = new THREE.Mesh(new THREE.CircleGeometry(arenaRadius + 1.2, 44), snowMat);
    snowDisk.rotation.x = -Math.PI * 0.5;
    snowDisk.position.y = 0.008;
    snowDisk.receiveShadow = true;
    root.add(snowDisk);

    const iceRing = new THREE.Mesh(
      new THREE.RingGeometry(4.8, 5.4, 44),
      new THREE.MeshStandardMaterial({ color: 0x99b8d4, roughness: 0.25, metalness: 0.15 }),
    );
    iceRing.rotation.x = -Math.PI * 0.5;
    iceRing.position.y = 0.014;
    root.add(iceRing);

    buildTimberPalisade(arenaRadius, 18, root, woodMat, envGroups, physics, bodies, colliderHandles, false);

    // Glacial boulders & snowdrifts around perimeter & tactical flanks
    const boulderCoords: Array<[number, number, number]> = [
      [-7.2, -3.8, 0.95],
      [7.2, 3.8, 0.95],
      [-5.6, 6.2, 0.78],
      [5.6, -6.2, 0.78],
    ];
    for (const [bx, bz, r] of boulderCoords) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), darkStoneMat);
      rock.position.set(bx, r * 0.55, bz);
      rock.scale.set(1.15, 0.82, 1.05);
      rock.castShadow = true;
      rock.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 0.85, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.45), snowMat);
      cap.position.set(bx, r * 0.65, bz);
      root.add(rock, cap);
      addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, bx, r * 0.5, bz, 0, r * 0.8, r * 0.65, r * 0.8, 'stone');
    }

    buildWeaponRack(new THREE.Vector3(0, 0, 14.0), Math.PI, root, woodMat, ironMat, bodies, colliderHandles, envGroups, physics, rackSpawns);
  } else if (kind === 'open_battlefield') {
    // EXPANSIVE OPEN BATTLEFIELD
    arenaRadius = 24.0;
    const turf = new THREE.Mesh(
      new THREE.CircleGeometry(arenaRadius + 2.0, 48),
      new THREE.MeshStandardMaterial({
        map: textures.grassColor,
        roughness: 0.96,
        metalness: 0,
      }),
    );
    turf.rotation.x = -Math.PI * 0.5;
    turf.position.y = 0.006;
    turf.receiveShadow = true;
    root.add(turf);

    const mudTrack = new THREE.Mesh(new THREE.RingGeometry(0.1, 8.5, 44), sandMat);
    mudTrack.rotation.x = -Math.PI * 0.5;
    mudTrack.position.y = 0.011;
    mudTrack.receiveShadow = true;
    root.add(mudTrack);

    // Wide perimeter stake fence
    const segs = 24;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const am = ((i + 0.5) / segs) * Math.PI * 2;
      const segW = 2 * arenaRadius * Math.sin(Math.PI / segs) + 0.2;
      const wx = Math.cos(am) * arenaRadius;
      const wz = Math.sin(am) * arenaRadius;
      const rotY = -am + Math.PI * 0.5;

      const stake = new THREE.Mesh(new THREE.ConeGeometry(0.22, 2.2, 6), woodMat);
      stake.position.set(Math.cos(a) * arenaRadius, 1.0, Math.sin(a) * arenaRadius);
      stake.rotation.x = 0.22;
      stake.castShadow = true;
      root.add(stake);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(segW, 0.28, 0.14), woodMat);
      rail.position.set(wx, 0.72, wz);
      rail.rotation.y = rotY;
      root.add(rail);

      addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, wx, 1.0, wz, rotY, segW * 0.5, 1.0, 0.28, 'wood', true);
    }

    // Battlefield wooden barricades out wide
    for (const side of [-1, 1]) {
      const bx = side * 9.5;
      const bz = side * 4.0;
      const log = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 0.55), woodMat);
      log.position.set(bx, 0.45, bz);
      log.rotation.y = side * 0.45;
      log.castShadow = true;
      log.receiveShadow = true;
      root.add(log);
      addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, bx, 0.45, bz, side * 0.45, 1.3, 0.45, 0.28, 'wood', true);
    }

    buildWeaponRack(new THREE.Vector3(0, 0, 18.0), Math.PI, root, woodMat, ironMat, bodies, colliderHandles, envGroups, physics, rackSpawns);
  } else {
    // GRAND STONE COLOSSEUM / GLADIATOR ARENA ('colosseum' | 'gladiator')
    arenaRadius = 16.5;
    const floorDisk = new THREE.Mesh(new THREE.CircleGeometry(arenaRadius + 1.5, 48), sandMat);
    floorDisk.rotation.x = -Math.PI * 0.5;
    floorDisk.position.y = 0.008;
    floorDisk.receiveShadow = true;
    root.add(floorDisk);

    const stoneRing = new THREE.Mesh(new THREE.RingGeometry(5.5, 6.2, 48), stoneMat);
    stoneRing.rotation.x = -Math.PI * 0.5;
    stoneRing.position.y = 0.018;
    stoneRing.receiveShadow = true;
    root.add(stoneRing);

    const wallSegments = 24;
    for (let i = 0; i < wallSegments; i++) {
      const a = (i / wallSegments) * Math.PI * 2;
      const am = ((i + 0.5) / wallSegments) * Math.PI * 2;
      const segW = 2 * arenaRadius * Math.sin(Math.PI / wallSegments) + 0.35;

      const wx = Math.cos(am) * arenaRadius;
      const wz = Math.sin(am) * arenaRadius;
      const rotY = -am + Math.PI * 0.5;

      const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(segW, 2.8, 1.2), stoneMat);
      wallMesh.position.set(wx, 1.4, wz);
      wallMesh.rotation.y = rotY;
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      root.add(wallMesh);

      const tierMesh = new THREE.Mesh(new THREE.BoxGeometry(segW * 1.15, 2.4, 2.8), stoneMat);
      tierMesh.position.set(Math.cos(am) * (arenaRadius + 2.0), 2.8, Math.sin(am) * (arenaRadius + 2.0));
      tierMesh.rotation.y = rotY;
      tierMesh.receiveShadow = true;
      root.add(tierMesh);

      addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, wx, 1.4, wz, rotY, segW * 0.5, 1.4, 0.6, 'stone');

      if (i % 3 === 0) {
        const px = Math.cos(a) * (arenaRadius - 0.5);
        const pz = Math.sin(a) * (arenaRadius - 0.5);

        const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 5.2, 1.1), stoneMat);
        pillar.position.set(px, 2.6, pz);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        root.add(pillar);

        const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 2.2), bannerRedMat);
        banner.position.set(Math.cos(a) * (arenaRadius - 1.12), 2.9, Math.sin(a) * (arenaRadius - 1.12));
        banner.rotation.y = -a - Math.PI * 0.5;
        root.add(banner);

        const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.16, 0.45, 8), ironMat);
        brazier.position.set(px, 5.4, pz);
        root.add(brazier);

        const flame = new THREE.Mesh(
          new THREE.ConeGeometry(0.22, 0.52, 6),
          new THREE.MeshBasicMaterial({ color: 0xff8c24 }),
        );
        flame.position.set(px, 5.8, pz);
        root.add(flame);

        if (i % 6 === 0) {
          const pLight = new THREE.PointLight(0xff7b29, 12, 18, 1.8);
          pLight.position.set(px * 0.9, 5.9, pz * 0.9);
          root.add(pLight);
          torchLights.push(pLight);
        }
      }
    }

    const barrierPositions = [
      { pos: new THREE.Vector3(-6.2, 0.55, 0), rot: 0.3 },
      { pos: new THREE.Vector3(6.2, 0.55, 0), rot: -0.3 },
    ];
    for (const b of barrierPositions) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.1, 2.6), woodMat);
      bar.position.copy(b.pos);
      bar.rotation.y = b.rot;
      bar.castShadow = true;
      bar.receiveShadow = true;
      root.add(bar);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 2.64), bannerGoldMat);
      trim.position.copy(b.pos);
      trim.position.y += 0.48;
      trim.rotation.y = b.rot;
      root.add(trim);

      addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, b.pos.x, b.pos.y, b.pos.z, b.rot, 0.24, 0.55, 1.3, 'wood', true);
    }

    buildWeaponRack(new THREE.Vector3(0, 0, 13.0), Math.PI, root, woodMat, ironMat, bodies, colliderHandles, envGroups, physics, rackSpawns);
  }

  // King of the Arena capture zone visual ring & corner standards
  const kotaZoneRadius = 4.2;
  let kotaMat: THREE.MeshStandardMaterial | null = null;
  if (options?.isKota) {
    kotaMat = new THREE.MeshStandardMaterial({
      color: 0xd9a742,
      emissive: new THREE.Color(0x886218),
      emissiveIntensity: 0.7,
      roughness: 0.4,
      metalness: 0.2,
      transparent: true,
      opacity: 0.85,
    });
    const kotaRing = new THREE.Mesh(new THREE.RingGeometry(kotaZoneRadius - 0.28, kotaZoneRadius, 48), kotaMat);
    kotaRing.rotation.x = -Math.PI * 0.5;
    kotaRing.position.y = 0.025;
    root.add(kotaRing);

    const innerFill = new THREE.Mesh(
      new THREE.CircleGeometry(kotaZoneRadius - 0.28, 48),
      new THREE.MeshBasicMaterial({
        color: 0xd9a742,
        transparent: true,
        opacity: 0.1,
      }),
    );
    innerFill.rotation.x = -Math.PI * 0.5;
    innerFill.position.y = 0.02;
    root.add(innerFill);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.15, 8), ironMat);
      post.position.set(Math.cos(a) * kotaZoneRadius, 0.575, Math.sin(a) * kotaZoneRadius);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), kotaMat);
      orb.position.set(Math.cos(a) * kotaZoneRadius, 1.18, Math.sin(a) * kotaZoneRadius);
      root.add(post, orb);
    }
  }

  scene.add(root);
  const identityQuat = new THREE.Quaternion();

  return {
    root,
    bodies,
    joints,
    dummies,
    rackSpawns,
    torchLights,
    arenaRadius,
    atmosphere,
    kotaZoneRadius,
    setKotaZoneState: (ownerTeam: number | null, contested: boolean) => {
      if (!kotaMat) return;
      if (contested) {
        kotaMat.color.setHex(0xeab308);
        kotaMat.emissive.setHex(0xa16207);
      } else if (ownerTeam === 0) {
        kotaMat.color.setHex(0x3b82f6);
        kotaMat.emissive.setHex(0x1d4ed8);
      } else if (ownerTeam === 1) {
        kotaMat.color.setHex(0xef4444);
        kotaMat.emissive.setHex(0x991b1b);
      } else {
        kotaMat.color.setHex(0xd9a742);
        kotaMat.emissive.setHex(0x886218);
      }
    },
    updatePhysics: (dt: number) => {
      for (const ad of articulatedDummies) ad.updatePhysics(dt);
      for (const lb of legacyDummyBodies) {
        applyOrientationPDTorque(lb, identityQuat, 165, 13, 150, dt, 1);
      }
    },
    update: (dt: number) => {
      for (const ad of articulatedDummies) ad.update(dt);
    },
    dispose: () => {
      for (const ad of articulatedDummies) {
        ad.dispose();
      }
      for (const d of dummies) {
        if (d.body && 'handle' in d.body) {
          physics.unregisterInterpolated((d.body as RAPIER.RigidBody).handle);
        }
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
      scene.remove(root);
    },
  };
}

function addFixedBoxCollider(
  physics: PhysicsWorld,
  bodies: RAPIER.RigidBody[],
  colliderHandles: number[],
  envGroups: number,
  x: number,
  y: number,
  z: number,
  rotY: number,
  hx: number,
  hy: number,
  hz: number,
  material: 'stone' | 'wood',
  penetrable = false,
): void {
  const b = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(x, y, z)
      .setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY)),
  );
  const c = physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.6).setCollisionGroups(envGroups),
    b,
  );
  bodies.push(b);
  colliderHandles.push(c.handle);
  physics.registerColliderMeta(c.handle, { kind: 'environment', material, penetrable });
}

function buildTimberPalisade(
  radius: number,
  segments: number,
  root: THREE.Group,
  woodMat: THREE.Material,
  envGroups: number,
  physics: PhysicsWorld,
  bodies: RAPIER.RigidBody[],
  colliderHandles: number[],
  penetrable: boolean,
): void {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    const px = Math.cos(a0) * radius;
    const pz = Math.sin(a0) * radius;

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 2.4, 8), woodMat);
    post.position.set(px, 1.2, pz);
    post.castShadow = true;
    post.receiveShadow = true;
    root.add(post);

    const wallLen = 2 * radius * Math.sin(Math.PI / segments);
    const wx = Math.cos(am) * (radius - 0.1);
    const wz = Math.sin(am) * (radius - 0.1);
    const rotY = -am + Math.PI * 0.5;

    const lowerPlank = new THREE.Mesh(new THREE.BoxGeometry(wallLen, 0.32, 0.14), woodMat);
    lowerPlank.position.set(wx, 0.55, wz);
    lowerPlank.rotation.y = rotY;
    lowerPlank.castShadow = true;
    const upperPlank = new THREE.Mesh(new THREE.BoxGeometry(wallLen, 0.32, 0.14), woodMat);
    upperPlank.position.set(wx, 1.25, wz);
    upperPlank.rotation.y = rotY;
    upperPlank.castShadow = true;
    root.add(lowerPlank, upperPlank);

    addFixedBoxCollider(
      physics,
      bodies,
      colliderHandles,
      envGroups,
      wx,
      1.0,
      wz,
      rotY,
      wallLen * 0.5,
      1.0,
      0.25,
      'wood',
      penetrable,
    );
  }
}

function buildWeaponRack(
  pos: THREE.Vector3,
  rotY: number,
  root: THREE.Group,
  woodMat: THREE.Material,
  ironMat: THREE.Material,
  bodies: RAPIER.RigidBody[],
  colliderHandles: number[],
  envGroups: number,
  physics: PhysicsWorld,
  rackSpawns: Array<{ type: WeaponType; pos: THREE.Vector3; quat: THREE.Quaternion }>,
): void {
  const rack = new THREE.Group();
  rack.position.copy(pos);
  rack.rotation.y = rotY;

  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 0.55), woodMat);
  legL.position.set(-1.35, 0.675, 0);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 0.55), woodMat);
  legR.position.set(1.35, 0.675, 0);
  const barLow = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.1, 0.14), woodMat);
  barLow.position.set(0, 0.35, 0);
  const barHigh = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.1, 0.14), woodMat);
  barHigh.position.set(0, 1.05, 0);
  const brace = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.06, 0.06), ironMat);
  brace.position.set(0, 1.25, 0);

  rack.add(legL, legR, barLow, barHigh, brace);
  rack.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  root.add(rack);

  addFixedBoxCollider(physics, bodies, colliderHandles, envGroups, pos.x, pos.y + 0.5, pos.z, rotY, 1.4, 0.5, 0.25, 'wood', false);

  const types: WeaponType[] = ['longsword', 'battle_axe', 'war_hammer', 'spear', 'shield'];
  const qRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
  types.forEach((type, idx) => {
    const localOffset = new THREE.Vector3(-1.0 + idx * 0.5, 0.92, 0.32).applyQuaternion(qRot);
    const wPos = pos.clone().add(localOffset);
    const wQuat = qRot.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, 0, 0)));
    rackSpawns.push({ type, pos: wPos, quat: wQuat });
  });
}

function buildTrainingDummy(
  pos: THREE.Vector3,
  root: THREE.Group,
  woodMat: THREE.Material,
  _clothMat: THREE.Material,
  _ironMat: THREE.Material,
  physics: PhysicsWorld,
  bodies: RAPIER.RigidBody[],
  joints: RAPIER.ImpulseJoint[],
  colliderHandles: number[],
  onDummyHit?: (damage: number, pos: { x: number; y: number; z: number }) => void,
): TrainingDummyTarget {
  const dummyGroups = makeCollisionGroups(
    CollisionBit.DUMMY,
    CollisionBit.ENVIRONMENT | CollisionBit.WEAPON | ALL_HELD_WEAPONS_MASK | ALL_FIGHTERS_MASK,
  );
  const dTex = getDummyTextures(4);
  const strawMat = new THREE.MeshStandardMaterial({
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

  const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.46, 0.16, 12), woodMat);
  baseMesh.position.set(pos.x, 0.08, pos.z);
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  root.add(baseMesh);

  const baseBody = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(pos.x, 0.08, pos.z),
  );
  const baseCol = physics.world.createCollider(
    RAPIER.ColliderDesc.cylinder(0.08, 0.45).setCollisionGroups(dummyGroups),
    baseBody,
  );
  bodies.push(baseBody);
  colliderHandles.push(baseCol.handle);
  physics.registerColliderMeta(baseCol.handle, {
    kind: 'environment',
    material: 'wood',
    penetrable: true,
  });

  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(pos.x, 1.1, pos.z);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 1.48, 10), woodMat);
  post.position.y = -0.15;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.19, 0.65, 14), strawMat);
  barrel.position.y = 0.18;
  const ropeMid = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.016, 6, 14), ropeMat);
  ropeMid.rotation.x = Math.PI * 0.5;
  ropeMid.position.y = 0.08;
  const ropeTop = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.016, 6, 14), ropeMat);
  ropeTop.rotation.x = Math.PI * 0.5;
  ropeTop.position.y = 0.38;
  const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.94, 10), strawMat);
  cross.rotation.z = Math.PI * 0.5;
  cross.position.y = 0.36;
  const strawHead = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), strawMat);
  strawHead.scale.set(0.92, 1.12, 0.92);
  strawHead.position.y = 0.64;
  const neckTie = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.014, 6, 12), ropeMat);
  neckTie.rotation.x = Math.PI * 0.5;
  neckTie.position.y = 0.52;
  torsoGroup.add(post, barrel, ropeMid, ropeTop, cross, strawHead, neckTie);
  torsoGroup.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  root.add(torsoGroup);

  const torsoBody = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, 1.1, pos.z)
      .setLinearDamping(1.2)
      .setAngularDamping(2.8),
  );
  const torsoCol = physics.world.createCollider(
    RAPIER.ColliderDesc.cylinder(0.65, 0.22)
      .setMass(26)
      .setFriction(0.55)
      .setCollisionGroups(dummyGroups)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS,
      )
      .setContactForceEventThreshold(4),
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

  const jData = RAPIER.JointData.spherical({ x: 0, y: 0.15, z: 0 }, { x: 0, y: -0.92, z: 0 });
  const joint = physics.world.createImpulseJoint(jData, baseBody, torsoBody, true);
  joint.setContactsEnabled(false);
  joints.push(joint);

  return {
    colliderHandle: torsoCol.handle,
    body: torsoBody,
    onHit: (damage, hitPos) => {
      onDummyHit?.(damage, hitPos);
    },
  };
}
