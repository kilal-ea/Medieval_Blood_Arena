import * as THREE from 'three';
import type { ArmorTier, BodyPartId, BootStyle, GauntletStyle, HeraldryEmblem } from '../core/types';
import { getFighterTextures } from '../environments/ProceduralTextures';

export type HelmStyle =
  | 'barbute'
  | 'spangenhelm'
  | 'kettle'
  | 'sallet'
  | 'viking_horned'
  | 'greathelm'
  | 'open';
export type BeardStyle = 'none' | 'stubble' | 'goatee' | 'full';

export interface FighterAppearance {
  tunicColor: number;
  metalTint: number;
  armorTier: 'light' | 'medium' | 'heavy';
  armorStyle?: ArmorTier;
  helmStyle?: HelmStyle;
  gauntletStyle?: GauntletStyle;
  bootStyle?: BootStyle;
  heraldryEmblem?: HeraldryEmblem;
  skinTone?: number;
  hairColor?: number;
  beardStyle?: BeardStyle;
  secondaryColor?: number;
}

export interface SegmentMeshResult {
  group: THREE.Group;
  fingersPivot?: THREE.Group;
  thumbMesh?: THREE.Mesh;
  flashMaterials: THREE.MeshStandardMaterial[];
}

interface SharedHumanoidGeometries {
  cranium: THREE.LatheGeometry;
  jawLathe: THREE.LatheGeometry;
  neckLathe: THREE.LatheGeometry;
  armoredChest: THREE.LatheGeometry;
  gambesonChest: THREE.LatheGeometry;
  waistLathe: THREE.LatheGeometry;
  pelvisLathe: THREE.LatheGeometry;
  upperArmLathe: THREE.LatheGeometry;
  forearmLathe: THREE.LatheGeometry;
  thighLathe: THREE.LatheGeometry;
  calfLathe: THREE.LatheGeometry;
  bootVampLathe: THREE.LatheGeometry;
  palmGeo: THREE.ExtrudeGeometry;
  kettleBrim: THREE.LatheGeometry;
  salletTail: THREE.ExtrudeGeometry;
  keelRidge: THREE.ExtrudeGeometry;
  eyeSphere: THREE.SphereGeometry;
  pupilSphere: THREE.SphereGeometry;
  earSphere: THREE.SphereGeometry;
  jointSphere: THREE.SphereGeometry;
  fingerSegGeo: THREE.CapsuleGeometry;
  bootSoleGeo: THREE.ExtrudeGeometry;
}

let cachedGeos: SharedHumanoidGeometries | null = null;

function getSharedGeometries(): SharedHumanoidGeometries {
  if (cachedGeos) return cachedGeos;

  // Anatomical skull profile (jaw taper -> cheekbones -> brow -> dome crown)
  const cranium = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.096),
      new THREE.Vector2(0.044, -0.088),
      new THREE.Vector2(0.072, -0.056),
      new THREE.Vector2(0.089, -0.015),
      new THREE.Vector2(0.096, 0.025),
      new THREE.Vector2(0.094, 0.062),
      new THREE.Vector2(0.074, 0.095),
      new THREE.Vector2(0.036, 0.114),
      new THREE.Vector2(0.0, 0.12),
    ],
    14,
  );
  cranium.computeVertexNormals();

  // Tapered jaw & mandible profile (replaces boxy lower jaw)
  const jawLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.044),
      new THREE.Vector2(0.028, -0.042),
      new THREE.Vector2(0.052, -0.02),
      new THREE.Vector2(0.064, 0.012),
      new THREE.Vector2(0.056, 0.036),
      new THREE.Vector2(0.0, 0.038),
    ],
    12,
  );
  jawLathe.computeVertexNormals();

  // Sternocleidomastoid tapered neck flaring naturally into trapezius/clavicle base
  const neckLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.05),
      new THREE.Vector2(0.064, -0.048),
      new THREE.Vector2(0.054, -0.012),
      new THREE.Vector2(0.047, 0.025),
      new THREE.Vector2(0.046, 0.048),
      new THREE.Vector2(0.0, 0.05),
    ],
    12,
  );
  neckLathe.computeVertexNormals();

  // Contoured breastplate cuirass profile (rib taper -> pectoral swell -> clavicle taper)
  const armoredChest = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.142),
      new THREE.Vector2(0.132, -0.138),
      new THREE.Vector2(0.144, -0.065),
      new THREE.Vector2(0.172, 0.025),
      new THREE.Vector2(0.184, 0.088),
      new THREE.Vector2(0.16, 0.128),
      new THREE.Vector2(0.074, 0.144),
      new THREE.Vector2(0.0, 0.148),
    ],
    14,
  );
  armoredChest.computeVertexNormals();

  // Padded gambeson under-chest with natural latissimus/ribcage V-taper
  const gambesonChest = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.146),
      new THREE.Vector2(0.13, -0.142),
      new THREE.Vector2(0.143, -0.055),
      new THREE.Vector2(0.17, 0.042),
      new THREE.Vector2(0.166, 0.12),
      new THREE.Vector2(0.074, 0.142),
      new THREE.Vector2(0.0, 0.148),
    ],
    14,
  );
  gambesonChest.computeVertexNormals();

  // Tapered abdomen / obliques
  const waistLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.105),
      new THREE.Vector2(0.134, -0.10),
      new THREE.Vector2(0.122, -0.02),
      new THREE.Vector2(0.135, 0.05),
      new THREE.Vector2(0.143, 0.10),
      new THREE.Vector2(0.0, 0.105),
    ],
    14,
  );
  waistLathe.computeVertexNormals();

  // Rounded iliac pelvis & gluteal transition overlapping hip sockets
  const pelvisLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.092),
      new THREE.Vector2(0.148, -0.082),
      new THREE.Vector2(0.156, -0.005),
      new THREE.Vector2(0.142, 0.078),
      new THREE.Vector2(0.0, 0.092),
    ],
    14,
  );
  pelvisLathe.computeVertexNormals();

  // Deltoid-to-bicep-to-elbow upper arm profile spanning shoulder-to-elbow cleanly
  const upperArmLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.158),
      new THREE.Vector2(0.039, -0.146),
      new THREE.Vector2(0.047, -0.05),
      new THREE.Vector2(0.058, 0.032),
      new THREE.Vector2(0.062, 0.098),
      new THREE.Vector2(0.052, 0.144),
      new THREE.Vector2(0.0, 0.156),
    ],
    12,
  );
  upperArmLathe.computeVertexNormals();

  // Muscular upper forearm tapering smoothly to wrist without elbow/wrist gaps
  const forearmLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.148),
      new THREE.Vector2(0.031, -0.14),
      new THREE.Vector2(0.036, -0.055),
      new THREE.Vector2(0.049, 0.036),
      new THREE.Vector2(0.051, 0.098),
      new THREE.Vector2(0.043, 0.138),
      new THREE.Vector2(0.0, 0.148),
    ],
    12,
  );
  forearmLathe.computeVertexNormals();

  // Anatomical thigh (hip fullness tapering to femoral knee condyle, zero knee gap)
  const thighLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.208),
      new THREE.Vector2(0.048, -0.194),
      new THREE.Vector2(0.056, -0.165),
      new THREE.Vector2(0.069, -0.065),
      new THREE.Vector2(0.08, 0.045),
      new THREE.Vector2(0.082, 0.135),
      new THREE.Vector2(0.064, 0.188),
      new THREE.Vector2(0.0, 0.202),
    ],
    12,
  );
  thighLathe.computeVertexNormals();

  // Sculpted lower leg overlapping both knee (-0.20 thigh / +0.18 shin) and ankle (-0.20 shin / +0.044 foot)
  const calfLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.206),
      new THREE.Vector2(0.036, -0.192),
      new THREE.Vector2(0.042, -0.095),
      new THREE.Vector2(0.06, 0.015),
      new THREE.Vector2(0.063, 0.088),
      new THREE.Vector2(0.052, 0.162),
      new THREE.Vector2(0.046, 0.188),
      new THREE.Vector2(0.0, 0.198),
    ],
    12,
  );
  calfLathe.computeVertexNormals();

  // Sculpted medieval boot vamp / sole arch
  const bootVampLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.096),
      new THREE.Vector2(0.036, -0.08),
      new THREE.Vector2(0.049, -0.025),
      new THREE.Vector2(0.055, 0.042),
      new THREE.Vector2(0.051, 0.086),
      new THREE.Vector2(0.0, 0.096),
    ],
    12,
  );
  bootVampLathe.computeVertexNormals();

  // Beveled sculpted anatomical palm
  const palmShape = new THREE.Shape();
  palmShape.moveTo(-0.028, 0.038);
  palmShape.quadraticCurveTo(0, 0.044, 0.028, 0.038);
  palmShape.lineTo(0.033, -0.028);
  palmShape.quadraticCurveTo(0, -0.04, -0.033, -0.028);
  palmShape.closePath();
  const palmGeo = new THREE.ExtrudeGeometry(palmShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  palmGeo.center();

  // Sloped infantry kettle-hat brim
  const kettleBrim = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.095, 0.025),
      new THREE.Vector2(0.118, 0.015),
      new THREE.Vector2(0.158, -0.015),
      new THREE.Vector2(0.164, -0.022),
      new THREE.Vector2(0.112, 0.008),
      new THREE.Vector2(0.092, 0.018),
    ],
    16,
  );
  kettleBrim.computeVertexNormals();

  // Sallet swept lobster-tail flange
  const tailShape = new THREE.Shape();
  tailShape.moveTo(-0.075, 0.02);
  tailShape.quadraticCurveTo(0, 0.04, 0.075, 0.02);
  tailShape.lineTo(0.095, -0.075);
  tailShape.quadraticCurveTo(0, -0.09, -0.095, -0.075);
  tailShape.closePath();
  const salletTail = new THREE.ExtrudeGeometry(tailShape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  salletTail.center();

  // Breastplate medial keel ridge
  const keelShape = new THREE.Shape();
  keelShape.moveTo(0, -0.115);
  keelShape.lineTo(0.016, 0.01);
  keelShape.lineTo(0.01, 0.105);
  keelShape.lineTo(-0.01, 0.105);
  keelShape.lineTo(-0.016, 0.01);
  keelShape.closePath();
  const keelRidge = new THREE.ExtrudeGeometry(keelShape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  keelRidge.center();

  // Contoured anatomical boot sole profile (heel -> arch -> rounded forefoot)
  const soleShape = new THREE.Shape();
  soleShape.moveTo(-0.042, 0.098);
  soleShape.quadraticCurveTo(0, 0.112, 0.042, 0.098);
  soleShape.lineTo(0.048, -0.02);
  soleShape.quadraticCurveTo(0.052, -0.085, 0.032, -0.108);
  soleShape.quadraticCurveTo(0, -0.118, -0.032, -0.108);
  soleShape.quadraticCurveTo(-0.052, -0.085, -0.048, -0.02);
  soleShape.closePath();
  const bootSoleGeo = new THREE.ExtrudeGeometry(soleShape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  bootSoleGeo.rotateX(Math.PI * 0.5);
  bootSoleGeo.center();

  cachedGeos = {
    cranium,
    jawLathe,
    neckLathe,
    armoredChest,
    gambesonChest,
    waistLathe,
    pelvisLathe,
    upperArmLathe,
    forearmLathe,
    thighLathe,
    calfLathe,
    bootVampLathe,
    palmGeo,
    kettleBrim,
    salletTail,
    keelRidge,
    eyeSphere: new THREE.SphereGeometry(0.012, 8, 8),
    pupilSphere: new THREE.SphereGeometry(0.0068, 8, 6),
    earSphere: new THREE.SphereGeometry(0.022, 8, 6),
    jointSphere: new THREE.SphereGeometry(0.048, 10, 8),
    fingerSegGeo: new THREE.CapsuleGeometry(0.0062, 0.022, 4, 6),
    bootSoleGeo,
  };
  return cachedGeos;
}

function deriveSecondaryColor(primary: number): number {
  const c = new THREE.Color(primary);
  c.offsetHSL(0.04, -0.1, -0.14);
  return c.getHex();
}

export function createSegmentMesh(
  partId: BodyPartId,
  appearance: FighterAppearance,
): SegmentMeshResult {
  const group = new THREE.Group();
  group.name = `seg_${partId}`;

  const geos = getSharedGeometries();
  const tex = getFighterTextures(4);

  const skinColor = appearance.skinTone ?? 0xcf9b78;
  const hairColor = appearance.hairColor ?? 0x362216;
  const beardStyle: BeardStyle = appearance.beardStyle ?? 'stubble';
  const helmStyle: HelmStyle =
    appearance.helmStyle ??
    (appearance.armorTier === 'heavy'
      ? 'sallet'
      : appearance.armorTier === 'medium'
        ? 'spangenhelm'
        : 'kettle');
  const secondaryHex = appearance.secondaryColor ?? deriveSecondaryColor(appearance.tunicColor);

  const steel = new THREE.MeshStandardMaterial({
    color: appearance.metalTint,
    map: tex?.steelColor ?? null,
    roughnessMap: tex?.steelRoughness ?? null,
    metalness: 0.88,
    roughness: 0.34,
  });

  const darkIron = new THREE.MeshStandardMaterial({
    color: 0x3b3f47,
    map: tex?.steelColor ?? null,
    roughnessMap: tex?.steelRoughness ?? null,
    metalness: 0.82,
    roughness: 0.46,
  });

  const chainmail = new THREE.MeshStandardMaterial({
    color: 0xb4bac4,
    map: tex?.chainmailColor ?? null,
    metalness: 0.78,
    roughness: 0.44,
  });

  const cloth = new THREE.MeshStandardMaterial({
    color: appearance.tunicColor,
    map: tex?.clothColor ?? null,
    roughnessMap: tex?.clothRoughness ?? null,
    metalness: 0.04,
    roughness: 0.86,
  });

  const trimCloth = new THREE.MeshStandardMaterial({
    color: secondaryHex,
    map: tex?.clothColor ?? null,
    roughnessMap: tex?.clothRoughness ?? null,
    metalness: 0.05,
    roughness: 0.82,
  });

  const leather = new THREE.MeshStandardMaterial({
    color: 0x452a19,
    map: tex?.leatherColor ?? null,
    metalness: 0.06,
    roughness: 0.76,
  });

  const skin = new THREE.MeshStandardMaterial({
    color: skinColor,
    map: tex?.skinColor ?? null,
    metalness: 0.02,
    roughness: 0.66,
  });

  const brass = new THREE.MeshStandardMaterial({
    color: 0xc99c3c,
    metalness: 0.88,
    roughness: 0.25,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: hairColor,
    metalness: 0.03,
    roughness: 0.84,
  });

  const stubbleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skinColor).lerp(new THREE.Color(hairColor), 0.45),
    metalness: 0.02,
    roughness: 0.76,
  });

  const scleraMat = new THREE.MeshStandardMaterial({
    color: 0xf0ece5,
    metalness: 0.0,
    roughness: 0.35,
  });

  const irisColor = (appearance.tunicColor & 0x1) === 0 ? 0x435b70 : 0x523c24;
  const irisMat = new THREE.MeshStandardMaterial({
    color: irisColor,
    metalness: 0.05,
    roughness: 0.28,
  });

  const lipMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skinColor).lerp(new THREE.Color(0x884840), 0.36),
    metalness: 0.01,
    roughness: 0.62,
  });

  const flashMaterials: THREE.MeshStandardMaterial[] = [
    steel,
    darkIron,
    chainmail,
    cloth,
    trimCloth,
    leather,
    skin,
  ];
  let fingersPivot: THREE.Group | undefined;
  let thumbMesh: THREE.Mesh | undefined;

  switch (partId) {
    case 'head': {
      // 1. Sculpted anatomical head & contoured mandible jaw (forward = -Z)
      const cranium = new THREE.Mesh(geos.cranium, skin);
      cranium.scale.set(0.84, 1.0, 1.03);
      group.add(cranium);

      const lowerJaw = new THREE.Mesh(geos.jawLathe, skin);
      lowerJaw.scale.set(0.86, 1.0, 1.15);
      lowerJaw.position.set(0, -0.056, -0.02);
      group.add(lowerJaw);

      const chin = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), skin);
      chin.scale.set(0.95, 0.85, 0.9);
      chin.position.set(0, -0.082, -0.068);
      group.add(chin);

      // Cheekbones & ears for real facial structure
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), skin);
        cheek.scale.set(1.08, 0.82, 0.92);
        cheek.position.set(side * 0.038, -0.014, -0.069);
        group.add(cheek);

        const ear = new THREE.Mesh(geos.earSphere, skin);
        ear.scale.set(0.45, 1.15, 0.72);
        ear.position.set(side * 0.084, -0.008, 0.004);
        ear.rotation.y = side * 0.2;
        group.add(ear);
      }

      const browRidge = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.086, 4, 6), skin);
      browRidge.rotation.z = Math.PI * 0.5;
      browRidge.position.set(0, 0.022, -0.082);
      group.add(browRidge);

      // Sculpted nose (tapered bridge + tip)
      const noseBridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.032, 4, 6), skin);
      noseBridge.position.set(0, -0.005, -0.092);
      noseBridge.rotation.x = 0.24;
      group.add(noseBridge);

      const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 8, 6), skin);
      noseTip.position.set(0, -0.024, -0.104);
      group.add(noseTip);

      // Eyes (sclera + colored iris + upper eyelid + focused eyebrow)
      for (const side of [-1, 1]) {
        const eyeX = side * 0.03;
        const eyeY = 0.006;
        const eyeZ = -0.082;

        const sclera = new THREE.Mesh(geos.eyeSphere, scleraMat);
        sclera.scale.set(1.05, 0.76, 0.8);
        sclera.position.set(eyeX, eyeY, eyeZ);
        group.add(sclera);

        const iris = new THREE.Mesh(geos.pupilSphere, irisMat);
        iris.position.set(eyeX, eyeY, eyeZ - 0.0075);
        group.add(iris);

        const upperLid = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.008, 0.016), skin);
        upperLid.position.set(eyeX, eyeY + 0.0085, eyeZ - 0.004);
        upperLid.rotation.z = -side * 0.08;
        group.add(upperLid);

        const brow = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.008, 0.014), hairMat);
        brow.position.set(eyeX, eyeY + 0.019, eyeZ - 0.007);
        brow.rotation.z = side * 0.12;
        group.add(brow);
      }

      // Lips / mouth
      const mouth = new THREE.Mesh(new THREE.CapsuleGeometry(0.005, 0.026, 4, 6), lipMat);
      mouth.rotation.z = Math.PI * 0.5;
      mouth.position.set(0, -0.049, -0.084);
      group.add(mouth);

      // Hair crown & rounded nape silhouette
      const hairCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.098, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
        hairMat,
      );
      hairCap.scale.set(0.87, 1.0, 1.06);
      hairCap.position.set(0, 0.016, 0.006);
      group.add(hairCap);

      const backHair = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), hairMat);
      backHair.scale.set(0.95, 0.9, 0.72);
      backHair.position.set(0, -0.026, 0.068);
      group.add(backHair);

      // Facial hair variations (contoured to mandible rather than boxy blocks)
      if (beardStyle === 'stubble') {
        const stub = new THREE.Mesh(geos.jawLathe, stubbleMat);
        stub.scale.set(0.9, 1.04, 1.19);
        stub.position.set(0, -0.058, -0.022);
        group.add(stub);
      } else if (beardStyle === 'goatee') {
        const stache = new THREE.Mesh(new THREE.CapsuleGeometry(0.0065, 0.036, 4, 6), hairMat);
        stache.rotation.z = Math.PI * 0.5;
        stache.position.set(0, -0.04, -0.088);
        const chinBeard = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.062, 8), hairMat);
        chinBeard.rotation.x = Math.PI;
        chinBeard.position.set(0, -0.086, -0.068);
        group.add(stache, chinBeard);
      } else if (beardStyle === 'full') {
        const stache = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.042, 4, 6), hairMat);
        stache.rotation.z = Math.PI * 0.5;
        stache.position.set(0, -0.04, -0.09);
        const beardMass = new THREE.Mesh(geos.jawLathe, hairMat);
        beardMass.scale.set(0.95, 1.18, 1.24);
        beardMass.position.set(0, -0.068, -0.028);
        const beardTip = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.062, 8), hairMat);
        beardTip.rotation.x = Math.PI;
        beardTip.position.set(0, -0.104, -0.052);
        group.add(stache, beardMass, beardTip);
      }

      // 2. Varied Medieval Helmets (all preserve visible facial features & eyes)
      if (helmStyle === 'barbute') {
        // Open T-faced Barbute: steel skull + side cheekplates + flared neck guard + brass brow rim
        const skull = new THREE.Mesh(
          new THREE.SphereGeometry(0.106, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
          steel,
        );
        skull.scale.set(0.92, 1.05, 1.08);
        skull.position.set(0, 0.016, 0.006);
        group.add(skull);

        // Cheek & back plates wrapping around leaving open face (-Z center)
        const wrapPlate = new THREE.Mesh(
          new THREE.CylinderGeometry(0.104, 0.112, 0.135, 14, 1, true, Math.PI * 0.18, Math.PI * 1.64),
          steel,
        );
        wrapPlate.material = new THREE.MeshStandardMaterial({
          color: appearance.metalTint,
          map: tex?.steelColor ?? null,
          roughnessMap: tex?.steelRoughness ?? null,
          metalness: 0.88,
          roughness: 0.34,
          side: THREE.DoubleSide,
        });
        flashMaterials.push(wrapPlate.material);
        wrapPlate.position.set(0, -0.028, 0.008);
        group.add(wrapPlate);

        // Brass brow arch & nasal strip
        const browBand = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.008, 6, 16), brass);
        browBand.rotation.x = Math.PI * 0.5;
        browBand.position.set(0, 0.035, 0.002);
        group.add(browBand);

        const noseGuard = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.042, 0.014), steel);
        noseGuard.position.set(0, 0.014, -0.098);
        group.add(noseGuard);
      } else if (helmStyle === 'spangenhelm') {
        // Spangenhelm with iron cross-bands, nasal bar & maille cheek/neck aventail
        const bowl = new THREE.Mesh(
          new THREE.SphereGeometry(0.105, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
          steel,
        );
        bowl.scale.set(0.92, 1.02, 1.06);
        bowl.position.set(0, 0.022, 0.004);
        group.add(bowl);

        const rimBand = new THREE.Mesh(new THREE.CylinderGeometry(0.104, 0.104, 0.024, 14), darkIron);
        rimBand.scale.set(0.92, 1, 1.06);
        rimBand.position.set(0, 0.03, 0.004);
        group.add(rimBand);

        const spangenCross = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.09, 0.215), brass);
        spangenCross.position.set(0, 0.072, 0.004);
        group.add(spangenCross);

        const nasal = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.056, 0.012), steel);
        nasal.position.set(0, 0.004, -0.102);
        group.add(nasal);

        // Maille aventail wrapping ears/sides/back
        const mailleHood = new THREE.Mesh(
          new THREE.CylinderGeometry(0.102, 0.114, 0.105, 14, 1, false, -Math.PI * 0.65, Math.PI * 1.3),
          chainmail,
        );
        mailleHood.position.set(0, -0.035, 0.012);
        group.add(mailleHood);
      } else if (helmStyle === 'kettle') {
        // Wide-brimmed infantry kettle hat over padded arming cap (full face clearly exposed)
        const paddedCoif = new THREE.Mesh(
          new THREE.CylinderGeometry(0.098, 0.106, 0.105, 12, 1, false, -Math.PI * 0.65, Math.PI * 1.3),
          cloth,
        );
        paddedCoif.position.set(0, -0.032, 0.012);
        group.add(paddedCoif);

        const kettleCrown = new THREE.Mesh(
          new THREE.SphereGeometry(0.105, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
          steel,
        );
        kettleCrown.scale.set(0.95, 1.05, 1.05);
        kettleCrown.position.set(0, 0.034, 0.004);
        group.add(kettleCrown);

        const brim = new THREE.Mesh(geos.kettleBrim, steel);
        brim.scale.set(0.96, 1.0, 1.05);
        brim.position.set(0, 0.036, 0.004);
        group.add(brim);

        const chinStrap = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.012, 0.018), leather);
        chinStrap.position.set(0, -0.088, -0.018);
        group.add(chinStrap);
      } else if (helmStyle === 'sallet') {
        // Gothic Sallet with swept tail & raised hinged visor revealing eyes/nose/lower face
        const skull = new THREE.Mesh(
          new THREE.SphereGeometry(0.107, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
          steel,
        );
        skull.scale.set(0.93, 1.04, 1.08);
        skull.position.set(0, 0.024, 0.006);
        group.add(skull);

        const tail = new THREE.Mesh(geos.salletTail, steel);
        tail.position.set(0, -0.012, 0.112);
        tail.rotation.x = -0.38;
        group.add(tail);

        // Raised open visor tilted upward above brow so warrior's face is visible
        const raisedVisor = new THREE.Group();
        raisedVisor.position.set(0, 0.048, -0.055);
        raisedVisor.rotation.x = 0.58;
        const visorPlate = new THREE.Mesh(
          new THREE.CylinderGeometry(0.106, 0.1, 0.054, 12, 1, false, Math.PI * 0.62, Math.PI * 0.76),
          steel,
        );
        visorPlate.position.set(0, 0.008, 0.035);
        const visorTrim = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.01, 0.022), brass);
        visorTrim.position.set(0, -0.018, -0.058);
        raisedVisor.add(visorPlate, visorTrim);
        group.add(raisedVisor);

        const crest = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.028, 0.18), brass);
        crest.position.set(0, 0.125, 0.012);
        group.add(crest);
      } else if (helmStyle === 'viking_horned') {
        // Norse Spangenhelm with curved iron rim, nasal guard & swept horns
        const bowl = new THREE.Mesh(
          new THREE.SphereGeometry(0.105, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
          darkIron,
        );
        bowl.scale.set(0.93, 1.02, 1.06);
        bowl.position.set(0, 0.022, 0.004);
        group.add(bowl);

        const browBand = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.024, 14), brass);
        browBand.scale.set(0.93, 1, 1.06);
        browBand.position.set(0, 0.028, 0.004);
        group.add(browBand);

        const nasal = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.055, 0.014), steel);
        nasal.position.set(0, 0.002, -0.102);
        group.add(nasal);

        const hornMat = new THREE.MeshStandardMaterial({
          color: 0xd9cdb2,
          metalness: 0.08,
          roughness: 0.65,
        });
        for (const side of [-1, 1]) {
          const hornBase = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.13, 8), hornMat);
          hornBase.position.set(side * 0.11, 0.085, 0.0);
          hornBase.rotation.z = -side * 0.72;
          hornBase.rotation.x = -0.18;
          const hornTip = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.085, 8), darkIron);
          hornTip.position.set(side * 0.155, 0.142, -0.015);
          hornTip.rotation.z = -side * 0.25;
          group.add(hornBase, hornTip);
        }
      } else if (helmStyle === 'greathelm') {
        // Cylindrical flat-topped crusader Greathelm with open eye-slit & brass cross
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.112, 0.2, 14), steel);
        drum.scale.set(0.92, 1, 1.04);
        drum.position.set(0, 0.014, 0.004);
        group.add(drum);

        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.108, 0.028, 14), steel);
        crown.scale.set(0.92, 1, 1.04);
        crown.position.set(0, 0.118, 0.004);
        group.add(crown);

        const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.16, 0.014), brass);
        crossV.position.set(0, 0.01, -0.112);
        const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.018, 0.014), brass);
        crossH.position.set(0, 0.036, -0.112);
        group.add(crossV, crossH);
      } else {
        // 'open' — veteran unhelmeted fighter with forged brow circlet
        const circlet = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.007, 6, 16), brass);
        circlet.rotation.x = Math.PI * 0.5;
        circlet.scale.set(0.9, 1.06, 1);
        circlet.position.set(0, 0.044, 0.002);
        group.add(circlet);
      }
      break;
    }

    case 'neck': {
      // Tapered anatomical neck + chainmail aventail + steel gorget collar
      const neckCore = new THREE.Mesh(geos.neckLathe, skin);
      group.add(neckCore);

      const aventail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.056, 0.09, 0.07, 12),
        chainmail,
      );
      aventail.position.y = -0.012;
      group.add(aventail);

      if (appearance.armorTier !== 'light') {
        const gorget = new THREE.Mesh(
          new THREE.CylinderGeometry(0.062, 0.096, 0.046, 12),
          steel,
        );
        gorget.position.y = -0.028;
        const trim = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.007, 6, 14), brass);
        trim.rotation.x = Math.PI * 0.5;
        trim.position.y = -0.006;
        group.add(gorget, trim);
      }
      break;
    }

    case 'chest': {
      // Sculpted quilted gambeson base + broad trapezius/clavicle bridge seamlessly meeting shoulder sockets (+/-0.21)
      const gambeson = new THREE.Mesh(geos.gambesonChest, cloth);
      gambeson.scale.set(1.04, 1.0, 0.69);
      group.add(gambeson);

      // Clavicle & trapezius musculature span reaching all the way into both shoulder glenoid sockets
      const traps = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.058, 0.34, 4, 10),
        appearance.armorTier === 'light' ? cloth : chainmail,
      );
      traps.rotation.z = Math.PI * 0.5;
      traps.scale.set(0.88, 1, 1.16);
      traps.position.set(0, 0.112, 0.002);
      group.add(traps);

      // Sculpted anterior pectoral/shoulder cap bridge so arm sockets never show hollow creases
      for (const side of [-1, 1]) {
        const glenoidPad = new THREE.Mesh(geos.jointSphere, appearance.armorTier === 'light' ? cloth : chainmail);
        glenoidPad.scale.set(1.14, 1.04, 1.06);
        glenoidPad.position.set(side * 0.175, 0.108, 0.0);
        group.add(glenoidPad);
      }

      if (appearance.armorTier === 'light') {
        const vest = new THREE.Mesh(geos.armoredChest, leather);
        vest.scale.set(1.02, 0.94, 0.7);
        group.add(vest);
      } else {
        const cuirass = new THREE.Mesh(geos.armoredChest, steel);
        cuirass.scale.set(1.05, 0.95, 0.73);
        group.add(cuirass);

        const keel = new THREE.Mesh(geos.keelRidge, steel);
        keel.position.set(0, 0.01, -0.122);
        group.add(keel);

        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 6, 14), brass);
        collar.rotation.x = Math.PI * 0.5;
        collar.scale.set(1.1, 0.85, 1);
        collar.position.y = 0.125;
        group.add(collar);
      }

      // Contoured heraldic chest tabard & curved lower trim
      const tabardFront = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.068, 0.25, 10, 1, false, -Math.PI * 0.35, Math.PI * 0.7), cloth);
      tabardFront.scale.set(1.1, 1, 0.42);
      tabardFront.position.set(0, -0.005, -0.108);
      const tabardTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.069, 0.071, 0.022, 10, 1, false, -Math.PI * 0.35, Math.PI * 0.7), trimCloth);
      tabardTrim.scale.set(1.12, 1, 0.44);
      tabardTrim.position.set(0, -0.12, -0.108);
      const tabardBack = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.07, 0.24, 10, 1, false, Math.PI * 0.65, Math.PI * 0.7), cloth);
      tabardBack.scale.set(1.1, 1, 0.42);
      tabardBack.position.set(0, -0.005, 0.103);
      group.add(tabardFront, tabardTrim, tabardBack);

      // Diagonal leather baldric strap wrapping chest cleanly
      const baldric = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.016, 6, 18), leather);
      baldric.scale.set(1.12, 1.25, 0.85);
      baldric.rotation.y = Math.PI * 0.5;
      baldric.rotation.x = 0.52;
      group.add(baldric);

      // Fur mantle trim for barbarian / viking styles
      if (appearance.armorStyle === 'fur_plate') {
        const furMat = new THREE.MeshStandardMaterial({
          color: 0x4b382a,
          metalness: 0.02,
          roughness: 0.96,
        });
        const furMantle = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.036, 7, 14), furMat);
        furMantle.rotation.x = Math.PI * 0.5;
        furMantle.scale.set(1.22, 0.92, 1);
        furMantle.position.set(0, 0.115, 0.005);
        group.add(furMantle);
      } else if (appearance.armorStyle === 'brigandine') {
        for (let r = -1; r <= 1; r++) {
          const stud = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 6), brass);
          stud.position.set(r * 0.055, 0.035, -0.126);
          group.add(stud);
        }
      }

      // Chest heraldry emblem medallion
      if (appearance.heraldryEmblem && appearance.heraldryEmblem !== 'none') {
        const crestPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.012, 8), brass);
        crestPlate.rotation.x = Math.PI * 0.5;
        crestPlate.position.set(0, 0.025, -0.13);
        group.add(crestPlate);
        if (appearance.heraldryEmblem === 'cross') {
          const v = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.056, 0.012), trimCloth);
          v.position.set(0, 0.025, -0.134);
          const h = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.012, 0.012), trimCloth);
          h.position.set(0, 0.032, -0.134);
          group.add(v, h);
        } else {
          const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), trimCloth);
          badge.scale.set(1, 1, 0.5);
          badge.position.set(0, 0.025, -0.136);
          group.add(badge);
        }
      }
      break;
    }

    case 'abdomen': {
      // Sculpted quilted waist
      const waist = new THREE.Mesh(geos.waistLathe, cloth);
      waist.scale.set(1.02, 1.0, 0.7);
      group.add(waist);

      // Layered chainmail mid-skirt or 3-lame steel fauld
      if (appearance.armorTier === 'heavy') {
        for (let i = 0; i < 3; i++) {
          const lame = new THREE.Mesh(
            new THREE.CylinderGeometry(0.138 + i * 0.006, 0.144 + i * 0.006, 0.048, 12),
            steel,
          );
          lame.scale.set(1.04, 1, 0.72);
          lame.position.y = 0.055 - i * 0.045;
          group.add(lame);
        }
      } else {
        const mailWaist = new THREE.Mesh(
          new THREE.CylinderGeometry(0.136, 0.144, 0.13, 12),
          chainmail,
        );
        mailWaist.scale.set(1.03, 1, 0.71);
        mailWaist.position.y = 0.015;
        group.add(mailWaist);
      }

      // Contoured oval leather sword belt + rounded brass buckle + sculpted hip pouch
      const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.146, 0.149, 0.044, 14), leather);
      belt.scale.set(1.04, 1, 0.72);
      belt.position.y = -0.044;
      const buckle = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.006, 6, 12), brass);
      buckle.scale.set(1.1, 0.95, 0.7);
      buckle.position.set(0, -0.044, -0.106);
      const pouch = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.03, 4, 8), leather);
      pouch.scale.set(0.85, 1, 0.75);
      pouch.position.set(0.142, -0.065, -0.02);
      group.add(belt, buckle, pouch);
      break;
    }

    case 'pelvis': {
      // Sculpted iliac pelvis + chainmail hauberk hem + curved surcoat skirt
      const pelvisCore = new THREE.Mesh(geos.pelvisLathe, cloth);
      pelvisCore.scale.set(0.99, 1.0, 0.7);
      group.add(pelvisCore);

      const mailSkirt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.138, 0.156, 0.155, 14),
        chainmail,
      );
      mailSkirt.scale.set(1.02, 1, 0.72);
      group.add(mailSkirt);

      const surcoatFront = new THREE.Mesh(
        new THREE.CylinderGeometry(0.142, 0.158, 0.162, 12, 1, false, Math.PI * 0.72, Math.PI * 0.56),
        cloth,
      );
      surcoatFront.scale.set(1.03, 1, 0.72);
      surcoatFront.position.y = -0.01;
      const surcoatFrontTrim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.158, 0.161, 0.022, 12, 1, false, Math.PI * 0.72, Math.PI * 0.56),
        trimCloth,
      );
      surcoatFrontTrim.scale.set(1.04, 1, 0.73);
      surcoatFrontTrim.position.y = -0.084;
      const surcoatBack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.142, 0.158, 0.162, 12, 1, false, -Math.PI * 0.28, Math.PI * 0.56),
        cloth,
      );
      surcoatBack.scale.set(1.03, 1, 0.72);
      surcoatBack.position.y = -0.01;
      group.add(surcoatFront, surcoatFrontTrim, surcoatBack);

      if (appearance.armorTier !== 'light') {
        const tassetMat = appearance.armorTier === 'heavy' ? steel : darkIron;
        for (const side of [-1, 1]) {
          const tasset = new THREE.Mesh(
            new THREE.CylinderGeometry(0.068, 0.076, 0.132, 8, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
            tassetMat,
          );
          tasset.scale.set(1.0, 1, 0.52);
          tasset.position.set(side * 0.095, -0.032, -0.078);
          tasset.rotation.y = Math.PI - side * 0.26;
          tasset.rotation.x = -0.08;
          const stud = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), brass);
          stud.position.set(side * 0.098, 0.016, -0.11);
          group.add(tasset, stud);
        }
      }
      break;
    }

    case 'upperArmL':
    case 'upperArmR': {
      const sideSign = partId === 'upperArmL' ? -1 : 1;
      const sleeve = new THREE.Mesh(geos.upperArmLathe, cloth);
      group.add(sleeve);

      // Rounded deltoid joint cap blending upper arm cleanly into shoulder socket
      const deltoidCap = new THREE.Mesh(geos.jointSphere, cloth);
      deltoidCap.scale.set(1.12, 1.08, 1.05);
      deltoidCap.position.y = 0.125;
      group.add(deltoidCap);

      const mailSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.049, 0.045, 0.12, 10), chainmail);
      mailSleeve.position.y = -0.06;
      group.add(mailSleeve);

      const pauldronMat = appearance.armorTier === 'light' ? leather : steel;
      const topPauldron = new THREE.Mesh(
        new THREE.SphereGeometry(0.078, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
        pauldronMat,
      );
      topPauldron.position.set(sideSign * 0.014, 0.106, 0);
      topPauldron.rotation.z = -sideSign * 0.34;
      group.add(topPauldron);

      if (appearance.armorTier !== 'light') {
        const lowerLame = new THREE.Mesh(
          new THREE.CylinderGeometry(0.066, 0.06, 0.048, 10, 1, false, -Math.PI * 0.55, Math.PI * 1.1),
          pauldronMat,
        );
        lowerLame.position.set(sideSign * 0.01, 0.055, 0);
        lowerLame.rotation.y = sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        group.add(lowerLame);

        const rondel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.01, 10), brass);
        rondel.rotation.x = Math.PI * 0.5;
        rondel.position.set(-sideSign * 0.025, 0.088, -0.052);
        group.add(rondel);
      }
      break;
    }

    case 'forearmL':
    case 'forearmR': {
      const sideSign = partId === 'forearmL' ? -1 : 1;
      const arm = new THREE.Mesh(geos.forearmLathe, leather);
      group.add(arm);

      // Rounded elbow & wrist anatomical blend caps
      const elbowCap = new THREE.Mesh(geos.jointSphere, cloth);
      elbowCap.scale.set(0.84, 0.84, 0.84);
      elbowCap.position.y = 0.132;
      group.add(elbowCap);

      const vambraceMat = appearance.armorTier === 'light' ? leather : steel;
      const vambrace = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.034, 0.19, 10), vambraceMat);
      vambrace.position.y = -0.01;
      group.add(vambrace);

      for (const yOff of [-0.06, 0.03]) {
        const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.043, 0.016, 10), leather);
        strap.position.y = yOff;
        group.add(strap);
      }

      if (appearance.armorTier !== 'light') {
        const couter = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), steel);
        couter.position.set(0, 0.132, 0.018);
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.055, 0.055), darkIron);
        wing.position.set(sideSign * 0.044, 0.132, 0);
        group.add(couter, wing);
      }
      break;
    }

    case 'handL':
    case 'handR': {
      // In hand local space: +Y = wrist, -Y = fingertips, -Z = palm, +Z = dorsal back.
      // With palm facing forward (-Z), right thumb sits on +X and left thumb sits on -X.
      // NOTE: Keep thumb as ONLY direct CapsuleGeometry child on handL/handR for TEST V parity!
      const sideSign = partId === 'handR' ? 1 : -1;
      const gStyle = appearance.gauntletStyle;
      const palmMat =
        gStyle === 'leather' || (!gStyle && appearance.armorTier === 'light') ? leather : darkIron;
      const plateMat =
        gStyle === 'leather'
          ? leather
          : gStyle === 'mail'
            ? chainmail
            : gStyle === 'plate'
              ? steel
              : appearance.armorTier === 'light'
                ? leather
                : steel;

      const palm = new THREE.Mesh(geos.palmGeo, palmMat);
      group.add(palm);

      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.04, 10), plateMat);
      cuff.position.y = 0.046;
      group.add(cuff);

      const knucklePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.064, 8), plateMat);
      knucklePlate.rotation.z = Math.PI * 0.5;
      knucklePlate.position.set(0, -0.024, 0.016);
      group.add(knucklePlate);

      // Opposable thumb on the radial (thumb) side of the palm (direct CapsuleGeometry child)
      thumbMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.032, 4, 6), plateMat);
      thumbMesh.position.set(sideSign * 0.036, -0.014, -0.018);
      thumbMesh.rotation.z = sideSign * 0.5;
      group.add(thumbMesh);

      // Articulated 4-finger group with multi-phalanx rounded capsule segments
      fingersPivot = new THREE.Group();
      fingersPivot.position.set(0, -0.038, -0.01);
      const fingerScales = [0.95, 1.08, 1.0, 0.84];
      for (let i = 0; i < 4; i++) {
        const lenScale = fingerScales[i];
        const prox = new THREE.Mesh(geos.fingerSegGeo, plateMat);
        prox.scale.set(1, lenScale, 1);
        prox.position.set(sideSign * (0.023 - i * 0.0155), -0.014 * lenScale, 0);
        const dist = new THREE.Mesh(geos.fingerSegGeo, palmMat);
        dist.scale.set(0.9, lenScale * 0.85, 0.9);
        dist.position.set(sideSign * (0.023 - i * 0.0155), -0.034 * lenScale, -0.005);
        dist.rotation.x = 0.28;
        fingersPivot.add(prox, dist);
      }
      group.add(fingersPivot);
      break;
    }

    case 'thighL':
    case 'thighR': {
      const thigh = new THREE.Mesh(geos.thighLathe, cloth);
      group.add(thigh);

      // Continuous anatomical hip & knee articular caps (prevent gaps in ALL armor tiers)
      const hipHead = new THREE.Mesh(geos.jointSphere, cloth);
      hipHead.scale.set(1.22, 1.08, 1.15);
      hipHead.position.y = 0.185;
      const kneeCondyle = new THREE.Mesh(geos.jointSphere, cloth);
      kneeCondyle.scale.set(1.02, 1.0, 1.02);
      kneeCondyle.position.y = -0.195;
      group.add(hipHead, kneeCondyle);

      if (appearance.armorTier !== 'light') {
        const cuisse = new THREE.Mesh(
          new THREE.CylinderGeometry(0.077, 0.058, 0.27, 10, 1, false, Math.PI * 0.45, Math.PI * 1.1),
          steel,
        );
        cuisse.position.z = -0.008;
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.07, 0.018, 10), leather);
        band.position.y = 0.04;
        group.add(cuisse, band);
      } else {
        const leatherCuisse = new THREE.Mesh(
          new THREE.CylinderGeometry(0.075, 0.058, 0.24, 10),
          leather,
        );
        group.add(leatherCuisse);
      }
      break;
    }

    case 'lowerLegL':
    case 'lowerLegR': {
      const sideSign = partId === 'lowerLegL' ? -1 : 1;
      const calf = new THREE.Mesh(geos.calfLathe, leather);
      group.add(calf);

      // Continuous anatomical knee and malleolus/ankle articulation caps (zero gaps in light/medium/heavy)
      const kneeCapSoft = new THREE.Mesh(geos.jointSphere, leather);
      kneeCapSoft.scale.set(0.95, 0.95, 0.95);
      kneeCapSoft.position.y = 0.175;
      const ankleCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.047, 0.068, 10), leather);
      ankleCollar.position.y = -0.174;
      group.add(kneeCapSoft, ankleCollar);

      const greaveMat = appearance.armorTier === 'light' ? leather : steel;
      const greave = new THREE.Mesh(
        new THREE.CylinderGeometry(0.058, 0.041, 0.28, 10, 1, false, Math.PI * 0.48, Math.PI * 1.04),
        greaveMat,
      );
      greave.position.z = -0.008;
      group.add(greave);

      // Boot cuff strap + winged poleyn knee cop
      const ankleStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.045, 0.024, 10), leather);
      ankleStrap.position.y = -0.145;
      group.add(ankleStrap);

      if (appearance.armorTier !== 'light') {
        const knee = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), steel);
        knee.scale.set(0.95, 1.05, 0.85);
        knee.position.set(0, 0.172, -0.02);
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.056, 0.052), darkIron);
        wing.position.set(sideSign * 0.052, 0.172, -0.006);
        group.add(knee, wing);
      }
      break;
    }

    case 'footL':
    case 'footR': {
      const bootMat = leather;
      const bStyle = appearance.bootStyle;
      const sabatonMat =
        bStyle === 'greaves' || (!bStyle && appearance.armorTier === 'heavy') ? steel : darkIron;

      // Sculpted contoured sole + tall ankle-overlapping heel cup + arched boot vamp
      const sole = new THREE.Mesh(geos.bootSoleGeo, darkIron);
      sole.position.set(0, -0.025, 0);
      group.add(sole);

      const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.072, 12), bootMat);
      heel.scale.set(1.02, 1, 1.08);
      heel.position.set(0, 0.014, 0.042);
      group.add(heel);

      const ankleSocket = new THREE.Mesh(geos.jointSphere, bootMat);
      ankleSocket.scale.set(0.92, 0.92, 0.92);
      ankleSocket.position.set(0, 0.042, 0.035);
      group.add(ankleSocket);

      const vamp = new THREE.Mesh(
        geos.bootVampLathe,
        bStyle === 'greaves' || (!bStyle && appearance.armorTier === 'heavy') ? sabatonMat : bootMat,
      );
      vamp.rotation.x = Math.PI * 0.45;
      vamp.scale.set(1.06, 1, 0.68);
      vamp.position.set(0, -0.003, -0.026);
      group.add(vamp);

      const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), sabatonMat);
      toeCap.scale.set(1.02, 0.6, 1.2);
      toeCap.position.set(0, -0.012, -0.088);
      group.add(toeCap);

      const instepStrap = new THREE.Mesh(new THREE.TorusGeometry(0.054, 0.009, 6, 12), leather);
      instepStrap.scale.set(1.04, 0.72, 1);
      instepStrap.position.set(0, 0.014, 0.008);
      group.add(instepStrap);

      if (bStyle === 'fur') {
        const furMat = new THREE.MeshStandardMaterial({
          color: 0x513b2c,
          metalness: 0.02,
          roughness: 0.95,
        });
        const furTrim = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.016, 6, 12), furMat);
        furTrim.rotation.x = Math.PI * 0.5;
        furTrim.position.set(0, 0.038, 0.024);
        group.add(furTrim);
      }
      break;
    }
  }

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return { group, fingersPivot, thumbMesh, flashMaterials };
}
