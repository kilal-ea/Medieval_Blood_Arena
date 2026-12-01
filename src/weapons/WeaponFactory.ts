import * as THREE from 'three';
import type { WeaponType } from '../core/types';

export interface WeaponMaterials {
  steel: THREE.MeshStandardMaterial;
  darkIron: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  shieldFace: THREE.MeshStandardMaterial;
}

let sharedMats: WeaponMaterials | null = null;

export function getWeaponMaterials(): WeaponMaterials {
  if (sharedMats) return sharedMats;
  sharedMats = {
    steel: new THREE.MeshStandardMaterial({
      color: 0xc8ced6,
      metalness: 0.92,
      roughness: 0.22,
    }),
    darkIron: new THREE.MeshStandardMaterial({
      color: 0x3b3e42,
      metalness: 0.85,
      roughness: 0.42,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xc29338,
      metalness: 0.88,
      roughness: 0.28,
    }),
    leather: new THREE.MeshStandardMaterial({
      color: 0x3d2416,
      metalness: 0.05,
      roughness: 0.82,
    }),
    wood: new THREE.MeshStandardMaterial({
      color: 0x5c3c22,
      metalness: 0.04,
      roughness: 0.78,
    }),
    shieldFace: new THREE.MeshStandardMaterial({
      color: 0x6b1d1d,
      metalness: 0.12,
      roughness: 0.68,
    }),
  };
  return sharedMats;
}

export interface FlailPartMeshes {
  links: THREE.Group[];
  head: THREE.Group;
}

export function buildFlailPartMeshes(): FlailPartMeshes {
  const mats = getWeaponMaterials();
  const links: THREE.Group[] = [];
  for (let i = 0; i < 2; i++) {
    const linkGroup = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 12), mats.darkIron);
    ring.scale.set(0.85, 1.35, 1);
    ring.castShadow = true;
    ring.receiveShadow = true;
    linkGroup.add(ring);
    links.push(linkGroup);
  }

  const head = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), mats.darkIron);
  core.castShadow = true;
  core.receiveShadow = true;
  head.add(core);

  const spikeGeo = new THREE.ConeGeometry(0.015, 0.044, 6);
  const dirs: Array<[number, number, number]> = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
    [0.7, 0.7, 0],
    [-0.7, 0.7, 0],
    [0, 0.7, 0.7],
    [0, 0.7, -0.7],
  ];
  const up = new THREE.Vector3(0, 1, 0);
  const tmpDir = new THREE.Vector3();
  for (const [dx, dy, dz] of dirs) {
    tmpDir.set(dx, dy, dz).normalize();
    const spike = new THREE.Mesh(spikeGeo, mats.steel);
    spike.position.copy(tmpDir).multiplyScalar(0.072);
    spike.quaternion.setFromUnitVectors(up, tmpDir);
    spike.castShadow = true;
    head.add(spike);
  }
  return { links, head };
}

/**
 * Builds composite 3-10 part procedural 3D meshes for each medieval weapon.
 * Local origin (0,0,0) is always at the primary grip point; +Y points toward the weapon tip.
 */
export function buildWeaponMesh(type: WeaponType, heraldryColor?: number): THREE.Group {
  const mats = getWeaponMaterials();
  const group = new THREE.Group();
  group.name = `weapon_${type}`;

  if (type === 'longsword' || type === 'arming_sword' || type === 'greatsword') {
    const isGreat = type === 'greatsword';
    const isLong = type === 'longsword';
    const gripLen = isGreat ? 0.34 : isLong ? 0.24 : 0.14;
    const bladeLen = isGreat ? 1.12 : isLong ? 0.88 : 0.68;
    const bladeW = isGreat ? 0.064 : isLong ? 0.048 : 0.044;
    const guardW = isGreat ? 0.34 : isLong ? 0.24 : 0.18;

    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(isGreat ? 0.019 : 0.017, isGreat ? 0.021 : 0.019, gripLen, 10),
      mats.leather,
    );
    grip.position.y = -gripLen * 0.22;
    group.add(grip);

    const pommel = new THREE.Mesh(
      new THREE.OctahedronGeometry(isGreat ? 0.038 : isLong ? 0.032 : 0.028, 0),
      mats.brass,
    );
    pommel.position.y = -gripLen * 0.74 - 0.028;
    pommel.scale.set(1, 1.18, 0.78);
    group.add(pommel);

    const guard = new THREE.Mesh(
      new THREE.BoxGeometry(guardW, isGreat ? 0.026 : 0.022, isGreat ? 0.036 : 0.03),
      mats.darkIron,
    );
    guard.position.y = gripLen * 0.3 + 0.014;
    group.add(guard);

    const finialGeo = new THREE.SphereGeometry(isGreat ? 0.02 : 0.016, 8, 8);
    const finL = new THREE.Mesh(finialGeo, mats.brass);
    finL.position.set(-guardW * 0.5, guard.position.y, 0);
    const finR = new THREE.Mesh(finialGeo, mats.brass);
    finR.position.set(guardW * 0.5, guard.position.y, 0);
    group.add(finL, finR);

    if (isGreat) {
      // Ricasso & secondary parrying lugs on Zweihander/Greatsword
      const ricasso = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.16, 0.02), mats.leather);
      ricasso.position.y = guard.position.y + 0.09;
      const lugL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.018, 0.018), mats.darkIron);
      lugL.position.set(-0.042, guard.position.y + 0.17, 0);
      lugL.rotation.z = 0.4;
      const lugR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.018, 0.018), mats.darkIron);
      lugR.position.set(0.042, guard.position.y + 0.17, 0);
      lugR.rotation.z = -0.4;
      group.add(ricasso, lugL, lugR);
    }

    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-bladeW * 0.5, 0);
    bladeShape.lineTo(bladeW * 0.5, 0);
    bladeShape.lineTo(bladeW * 0.34, bladeLen * 0.85);
    bladeShape.lineTo(0, bladeLen);
    bladeShape.lineTo(-bladeW * 0.34, bladeLen * 0.85);
    bladeShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: isGreat ? 0.011 : 0.008,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.004,
      bevelSegments: 1,
    });
    bladeGeo.translate(0, 0, isGreat ? -0.0055 : -0.004);
    const blade = new THREE.Mesh(bladeGeo, mats.steel);
    blade.position.y = guard.position.y + 0.01;
    group.add(blade);

    const fuller = new THREE.Mesh(
      new THREE.BoxGeometry(isGreat ? 0.016 : 0.012, bladeLen * 0.68, isGreat ? 0.02 : 0.016),
      mats.darkIron,
    );
    fuller.position.y = guard.position.y + 0.01 + bladeLen * 0.36;
    group.add(fuller);
  } else if (type === 'dual_daggers') {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.12, 8), mats.leather);
    grip.position.y = -0.02;
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), mats.brass);
    pommel.position.y = -0.095;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.015, 0.022), mats.darkIron);
    guard.position.y = 0.048;

    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.019, 0);
    bladeShape.lineTo(0.019, 0);
    bladeShape.lineTo(0.011, 0.24);
    bladeShape.lineTo(0, 0.34);
    bladeShape.lineTo(-0.011, 0.24);
    bladeShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.006,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.003,
      bevelSegments: 1,
    });
    bladeGeo.translate(0, 0, -0.003);
    const blade = new THREE.Mesh(bladeGeo, mats.steel);
    blade.position.y = 0.056;
    group.add(grip, pommel, guard, blade);
  } else if (type === 'battle_axe') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.96, 10), mats.wood);
    shaft.position.y = 0.32;
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.24, 10), mats.leather);
    wrap.position.y = 0.0;
    const capGeo = new THREE.ConeGeometry(0.024, 0.05, 8);
    capGeo.rotateX(Math.PI);
    const cap = new THREE.Mesh(capGeo, mats.darkIron);
    cap.position.y = -0.17;
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.052), mats.darkIron);
    collar.position.y = 0.68;

    const axeShape = new THREE.Shape();
    axeShape.moveTo(0.02, -0.03);
    axeShape.lineTo(0.18, -0.12);
    axeShape.quadraticCurveTo(0.22, 0.0, 0.17, 0.13);
    axeShape.lineTo(0.02, 0.04);
    axeShape.closePath();

    const axeGeo = new THREE.ExtrudeGeometry(axeShape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.005,
      bevelSegments: 2,
    });
    axeGeo.translate(0, 0, -0.007);
    const head = new THREE.Mesh(axeGeo, mats.steel);
    head.position.y = 0.68;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.1, 6), mats.steel);
    spike.position.y = 0.83;
    group.add(shaft, wrap, cap, collar, head, spike);
  } else if (type === 'mace') {
    const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.64, 10), mats.darkIron);
    haft.position.y = 0.2;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 10), mats.leather);
    grip.position.y = 0.0;
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), mats.brass);
    pommel.position.y = -0.12;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.028, 0.14, 10), mats.darkIron);
    hub.position.y = 0.54;
    group.add(haft, grip, pommel, hub);

    const flangeGeo = new THREE.BoxGeometry(0.01, 0.15, 0.055);
    for (let i = 0; i < 6; i++) {
      const flange = new THREE.Mesh(flangeGeo, mats.steel);
      const angle = (i / 6) * Math.PI * 2;
      flange.position.set(Math.sin(angle) * 0.036, 0.54, Math.cos(angle) * 0.036);
      flange.rotation.y = angle;
      group.add(flange);
    }

    const topCone = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.07, 6), mats.steel);
    topCone.position.y = 0.64;
    group.add(topCone);
  } else if (type === 'war_hammer') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.94, 10), mats.wood);
    shaft.position.y = 0.34;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.24, 10), mats.leather);
    grip.position.y = 0.0;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), mats.brass);
    cap.position.y = -0.14;
    const socket = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.095, 0.06), mats.darkIron);
    socket.position.y = 0.72;
    // Heavy striking poll + prongs
    const poll = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.075, 0.072), mats.steel);
    poll.position.set(0.065, 0.72, 0);
    // Armor-piercing rear beak
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.15, 6), mats.steel);
    beak.rotation.z = Math.PI * 0.5;
    beak.position.set(-0.085, 0.72, 0);
    // Top thrusting spike
    const topSpike = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.14, 6), mats.steel);
    topSpike.position.set(0, 0.84, 0);
    group.add(shaft, grip, cap, socket, poll, beak, topSpike);
  } else if (type === 'spear') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 1.62, 10), mats.wood);
    shaft.position.y = 0.38;
    const gripR = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.2, 10), mats.leather);
    gripR.position.y = 0.0;
    const gripL = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.2, 10), mats.leather);
    gripL.position.y = -0.34;
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.14, 10), mats.darkIron);
    socket.position.y = 1.18;
    const wings = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.018, 0.02), mats.brass);
    wings.position.y = 1.15;

    const tipShape = new THREE.Shape();
    tipShape.moveTo(-0.032, 0);
    tipShape.lineTo(0.032, 0);
    tipShape.quadraticCurveTo(0.024, 0.16, 0, 0.34);
    tipShape.quadraticCurveTo(-0.024, 0.16, -0.032, 0);
    tipShape.closePath();

    const tipGeo = new THREE.ExtrudeGeometry(tipShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.004,
      bevelSegments: 1,
    });
    tipGeo.translate(0, 0, -0.004);
    const spearhead = new THREE.Mesh(tipGeo, mats.steel);
    spearhead.position.y = 1.24;
    group.add(shaft, gripR, gripL, socket, wings, spearhead);
  } else if (type === 'halberd') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 1.68, 10), mats.wood);
    shaft.position.y = 0.42;
    const gripR = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.2, 10), mats.leather);
    gripR.position.y = 0.0;
    const gripL = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.2, 10), mats.leather);
    gripL.position.y = -0.36;
    const socket = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.2, 0.048), mats.darkIron);
    socket.position.y = 1.24;

    // Crescent halberd axe blade
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0.02, -0.08);
    bladeShape.lineTo(0.19, -0.16);
    bladeShape.quadraticCurveTo(0.24, 0.02, 0.18, 0.18);
    bladeShape.lineTo(0.02, 0.08);
    bladeShape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.004,
      bevelSegments: 1,
    });
    bladeGeo.translate(0, 0, -0.006);
    const axeHead = new THREE.Mesh(bladeGeo, mats.steel);
    axeHead.position.y = 1.24;

    // Rear hook beak
    const hook = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.16, 6), mats.steel);
    hook.rotation.z = Math.PI * 0.56;
    hook.position.set(-0.09, 1.24, 0);

    // Tall spear spike
    const topSpike = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.34, 6), mats.steel);
    topSpike.position.y = 1.48;

    group.add(shaft, gripR, gripL, socket, axeHead, hook, topSpike);
  } else if (type === 'flail') {
    // Haft only — articulated chain links and spiked ball are driven by their own Rapier bodies
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.52, 10), mats.wood);
    shaft.position.y = 0.11;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.2, 10), mats.leather);
    grip.position.y = 0.0;
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), mats.brass);
    pommel.position.y = -0.15;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.055, 8), mats.darkIron);
    cap.position.y = 0.35;
    const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.005, 6, 12), mats.brass);
    eyeRing.position.y = 0.39;
    group.add(shaft, grip, pommel, cap, eyeRing);
  } else if (type === 'shield' || type === 'buckler' || type === 'heavy_shield') {
    const faceMat = heraldryColor
      ? new THREE.MeshStandardMaterial({
          color: heraldryColor,
          metalness: 0.12,
          roughness: 0.68,
        })
      : mats.shieldFace;

    if (type === 'buckler') {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.17, 0.022, 20),
        mats.darkIron,
      );
      disc.rotation.x = Math.PI * 0.5;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.012, 8, 20), mats.brass);
      rim.position.z = 0.008;
      const bossGeo = new THREE.SphereGeometry(0.058, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
      bossGeo.rotateX(Math.PI * 0.5);
      const boss = new THREE.Mesh(bossGeo, mats.steel);
      boss.position.z = 0.012;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.13, 8), mats.wood);
      handle.position.z = -0.032;
      group.add(disc, rim, boss, handle);
    } else if (type === 'heavy_shield') {
      const towerShape = new THREE.Shape();
      towerShape.moveTo(-0.27, 0.43);
      towerShape.lineTo(0.27, 0.43);
      towerShape.lineTo(0.26, -0.12);
      towerShape.quadraticCurveTo(0.22, -0.4, 0, -0.45);
      towerShape.quadraticCurveTo(-0.22, -0.4, -0.26, -0.12);
      towerShape.closePath();

      const bodyGeo = new THREE.ExtrudeGeometry(towerShape, {
        depth: 0.032,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 1,
      });
      bodyGeo.translate(0, 0, -0.016);
      const body = new THREE.Mesh(bodyGeo, faceMat);
      const border = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.04, 0.04), mats.darkIron);
      border.position.set(0, 0.42, 0);
      const bossGeo = new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
      bossGeo.rotateX(Math.PI * 0.5);
      const boss = new THREE.Mesh(bossGeo, mats.steel);
      boss.position.z = 0.022;
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.64, 0.01), mats.brass);
      crossV.position.set(0, 0, 0.023);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.038, 0.01), mats.brass);
      crossH.position.set(0, 0.14, 0.023);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 8), mats.wood);
      handle.position.set(0, 0, -0.048);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.02), mats.leather);
      strap.position.set(0, 0.16, -0.038);
      group.add(body, border, boss, crossV, crossH, handle, strap);
    } else {
      const shieldShape = new THREE.Shape();
      shieldShape.moveTo(-0.23, 0.3);
      shieldShape.lineTo(0.23, 0.3);
      shieldShape.lineTo(0.23, 0.02);
      shieldShape.quadraticCurveTo(0.21, -0.22, 0, -0.34);
      shieldShape.quadraticCurveTo(-0.21, -0.22, -0.23, 0.02);
      shieldShape.closePath();

      const bodyGeo = new THREE.ExtrudeGeometry(shieldShape, {
        depth: 0.026,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 1,
      });
      bodyGeo.translate(0, 0, -0.013);
      const body = new THREE.Mesh(bodyGeo, faceMat);
      const bossGeo = new THREE.SphereGeometry(0.068, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
      bossGeo.rotateX(Math.PI * 0.5);
      const boss = new THREE.Mesh(bossGeo, mats.steel);
      boss.position.z = 0.018;
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.42, 0.01), mats.brass);
      crossV.position.set(0, 0.01, 0.019);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.032, 0.01), mats.brass);
      crossH.position.set(0, 0.08, 0.019);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8), mats.wood);
      handle.position.set(0, 0, -0.045);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.02), mats.leather);
      strap.position.set(0, 0.12, -0.035);
      group.add(body, boss, crossV, crossH, handle, strap);
    }
  }

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return group;
}
