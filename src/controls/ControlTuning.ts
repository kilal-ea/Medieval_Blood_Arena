import type { GameSettings, KeyBindings } from '../core/types';

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  dodge: 'ShiftLeft',
  jump: 'Space',
  shieldGuard: 'KeyQ',
  cameraToggle: 'KeyC',
  leftHand: 'KeyG',
  rightHand: 'KeyE',
  switchHand: 'KeyF',
  dualHand: 'KeyX',
  recover: 'KeyR',
  pause: 'Tab',
};

export const DEFAULT_SETTINGS: GameSettings = {
  quality: 'medium',
  shadows: true,
  physicsSubsteps: 1,
  physicsHz: 60,
  reducedParticles: false,
  mouseSensitivity: 1.0,
  weaponSensitivity: 1.0,
  weaponSmoothing: 0.32,
  cameraSensitivity: 1.0,
  cameraMode: 'hold_rmb',
  mobileWeaponSensitivity: 1.0,
  mobileJoystickSensitivity: 1.0,
  mobileCameraMode: 'touch_pad',
  mobileLayout: 'standard',
  invertY: false,
  cameraDistance: 3.35,
  cameraHeight: 1.58,
  masterVolume: 0.75,
  muted: false,
  showTelemetry: false,
  keyBindings: { ...DEFAULT_KEY_BINDINGS },
};

const SETTINGS_STORAGE_KEY = 'medieval_blood_arena_settings_v1';

export function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_KEY_BINDINGS } };
    const parsed = JSON.parse(raw) as Partial<GameSettings> & {
      keyBindings?: Partial<KeyBindings>;
    };
    const mergedBindings: KeyBindings = {
      ...DEFAULT_KEY_BINDINGS,
      ...(parsed.keyBindings ?? {}),
    };
    // Migrate legacy KeyQ leftHand binding so Q cleanly activates Shield Guard
    if (!parsed.keyBindings?.shieldGuard && parsed.keyBindings?.leftHand === 'KeyQ') {
      mergedBindings.shieldGuard = 'KeyQ';
      mergedBindings.leftHand = DEFAULT_KEY_BINDINGS.leftHand;
    }
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      weaponSensitivity:
        parsed.weaponSensitivity ?? parsed.mouseSensitivity ?? DEFAULT_SETTINGS.weaponSensitivity,
      keyBindings: mergedBindings,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_KEY_BINDINGS } };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage failures
  }
}

export interface ControlFeatureFlags {
  jointSpacePD: boolean;
  chestFrameArmIK: boolean;
  twoHandedGrip: boolean;
  virtualForceLocomotion: boolean;
  recoverySteps: boolean;
  stagedGetUp: boolean;
  unarmedHands: boolean;
  idleLayer: boolean;
  legacyLocomotion: boolean;
  legacyQuickActions: boolean;
  debugOverlay: boolean;
  locomotionAssist: number;
}

export const DEFAULT_FEATURE_FLAGS: Readonly<ControlFeatureFlags> = {
  jointSpacePD: true,
  chestFrameArmIK: true,
  twoHandedGrip: true,
  virtualForceLocomotion: true,
  recoverySteps: true,
  stagedGetUp: true,
  unarmedHands: true,
  idleLayer: true,
  legacyLocomotion: false,
  legacyQuickActions: false,
  debugOverlay: false,
  locomotionAssist: 0.20,
};

export function resetControlFeatures(overrides?: Partial<ControlFeatureFlags>): ControlFeatureFlags {
  Object.assign(CONTROL_TUNING.features, DEFAULT_FEATURE_FLAGS, overrides ?? {});
  return CONTROL_TUNING.features;
}

/**
 * Centralized physics & control tuning for locomotion, body rotation,
 * direct weapon manipulation, combat stances, camera behavior, and physical dodges.
 */
export const CONTROL_TUNING = {
  features: { ...DEFAULT_FEATURE_FLAGS } as ControlFeatureFlags,
  locomotion: {
    walkSpeed: 2.3,
    runSpeed: 4.15,
    acceleration: 14.5,
    deceleration: 17.5,
    directionChangeAccel: 21.5,
    strideLength: 0.92,
    stepHeight: 0.128,
    stepFrequencyMin: 1.15,
    stepFrequencyMax: 2.35,
    idlePelvisHeight: 0.865,
    walkPelvisHeight: 0.891,
    verticalSupportMass: 68,
    verticalFeedforwardN: 540,
    pelvisFollowRate: 13.8,
    torsoFollowRate: 12.2,
    swingLegFollowRate: 11.8,
    swingFootAssistGain: 1.25,
    stanceFootAssistGain: 0.0,
    swingKneeFlexWalk: 0.56,
    swingKneeFlexRun: 0.72,
    recoveryStepCaptureMargin: -0.065,
    recoveryFallCaptureMargin: -0.34,
    idleBreathingHz: 0.34,
    idleWeightShiftHz: 0.22,
    balanceAssistGain: 1.15,
    guardSpeedFactor: 0.64,
    precisionWalkFactor: 0.61,
    footFrictionIdle: 1.35,
    footFrictionStance: 1.3,
    footFrictionSwing: 0.04,
    footFrictionTurn: 0.48,
    footFrictionStagger: 0.25,
    footFrictionRagdoll: 0.48,
    footFrictionDodge: 0.12,
    groundContactThreshold: 0.19,
    idleAnchorGain: 5.5,
    idleAnchorMaxSpeed: 0.55,
    dodgeImpulse: 56,
    dodgeChestImpulse: 38,
    dodgeHopImpulse: 11,
    dodgeStaminaCost: 18,
    dodgeCooldown: 0.72,
    dodgeFrictionWindow: 0.22,
  },
  rotation: {
    turnResponsiveness: 14.0,
    maxTurnSpeed: 9.5,
    bodyRotationDamping: 0.96,
    walkTurnBlend: 0.08,
    maxSpineTwistRad: 0.44,
    headLeadFactor: 0.48,
    torsoWeaponFollowRad: 0.24,
    freeLookBodyHoldDelay: 0.15,
  },
  weapon: {
    // Coordinated Shoulder -> UpperArm -> Elbow -> Forearm -> Wrist -> Weapon physical chain
    handPosStiffnessBase: 345,
    handPosStiffnessDynamic: 515,
    handPosDampingBase: 27,
    handPosDampingDynamic: 32,
    handPosMaxForceBase: 146,
    handPosMaxForceDynamic: 188,
    handRotStiffnessBase: 46,
    handRotDampingBase: 2.85,
    handRotMaxTorqueBase: 46,
    wristDynamicStiffness: 70,
    wristDynamicDamping: 3.35,
    wristDynamicMaxTorque: 66,
    shoulderIkKp: 50,
    shoulderIkKd: 3.1,
    shoulderIkMaxTorque: 56,
    elbowIkKp: 38,
    elbowIkKd: 2.35,
    elbowIkMaxTorque: 42,
    upperArmLength: 0.29,
    forearmLength: 0.28,
    minArmReach: 0.23,
    maxArmReach: 0.545,
    handPosFilterHz: 40,
    handRotFilterHz: 34,
    maxHandSpeedNormal: 7.8,
    maxHandSpeedDynamic: 12.2,
    maxWeaponAngVel: 25,
    swingEdgeLeadBlend: 0.42,
    wristMaxFlexRad: 1.55,
    forearmMaxTwistRad: 1.58,
    shoulderRollCoupling: 0.18,
    weaponInertiaFilterGain: 0.14,
    maxBehindShoulderZ: 0.125,
    minSpineRearLateralX: 0.21,
    headClearanceRadius: 0.155,
    minInterHandSpacing: 0.21,
    elbowTorsoMinX: 0.2,
    elbowTorsoMinZ: 0.155,
    combatStances: {
      armingSwordWithShield: {
        pos: [0.16, 0.05, 0.39] as [number, number, number],
        dir: [-0.26, 0.92, 0.92] as [number, number, number],
        roll: -1.35,
      },
      armingSwordSolo: {
        pos: [0.13, 0.06, 0.41] as [number, number, number],
        dir: [-0.34, 0.88, 0.94] as [number, number, number],
        roll: -1.38,
      },
      longsword: {
        pos: [0.1, 0.075, 0.43] as [number, number, number],
        dir: [-0.42, 0.95, 0.82] as [number, number, number],
        roll: -1.42,
      },
      battleAxe: {
        pos: [0.18, 0.125, 0.37] as [number, number, number],
        dir: [-0.28, 1.05, 0.72] as [number, number, number],
        roll: -1.48,
      },
      warHammer: {
        pos: [0.18, 0.11, 0.37] as [number, number, number],
        dir: [-0.26, 1.02, 0.74] as [number, number, number],
        roll: -1.46,
      },
      greatsword: {
        pos: [0.09, 0.1, 0.41] as [number, number, number],
        dir: [-0.36, 0.98, 0.68] as [number, number, number],
        roll: -1.42,
      },
      spear: {
        pos: [0.16, 0.04, 0.36] as [number, number, number],
        dir: [-0.12, 0.22, 0.98] as [number, number, number],
        roll: -1.4,
      },
      halberd: {
        pos: [0.14, 0.08, 0.38] as [number, number, number],
        dir: [-0.18, 0.72, 0.84] as [number, number, number],
        roll: -1.45,
      },
      flail: {
        pos: [0.19, 0.12, 0.38] as [number, number, number],
        dir: [-0.18, 0.92, 0.76] as [number, number, number],
        roll: -1.42,
      },
      dualDaggers: {
        pos: [0.17, 0.06, 0.4] as [number, number, number],
        dir: [-0.16, 0.64, 0.96] as [number, number, number],
        roll: -1.35,
      },
      mace: {
        pos: [0.17, 0.085, 0.38] as [number, number, number],
        dir: [-0.24, 0.98, 0.78] as [number, number, number],
        roll: -1.42,
      },
      unarmedRight: {
        pos: [0.16, 0.07, 0.38] as [number, number, number],
        dir: [-0.2, 0.75, 0.9] as [number, number, number],
        roll: -1.35,
      },
      shieldReady: {
        pos: [-0.14, 0.065, 0.38] as [number, number, number],
        dir: [0.06, 0.95, 0.28] as [number, number, number],
        roll: Math.PI - 0.22,
      },
      bucklerReady: {
        pos: [-0.16, 0.085, 0.4] as [number, number, number],
        dir: [0.08, 0.85, 0.45] as [number, number, number],
        roll: Math.PI - 0.18,
      },
      heavyShieldReady: {
        pos: [-0.12, 0.04, 0.37] as [number, number, number],
        dir: [0.05, 0.96, 0.24] as [number, number, number],
        roll: Math.PI - 0.22,
      },
      shieldDefend: {
        pos: [-0.04, 0.145, 0.44] as [number, number, number],
        dir: [0.06, 0.9, 0.32] as [number, number, number],
        roll: Math.PI - 0.14,
      },
      offhandReady: {
        pos: [-0.15, 0.055, 0.35] as [number, number, number],
        dir: [0.22, 0.72, 0.88] as [number, number, number],
        roll: -1.35,
      },
    },
  },
  input: {
    weaponPointerScaleX: 0.0031,
    weaponPointerScaleY: 0.0031,
    weaponDragScaleX: 0.0046,
    weaponDragScaleY: 0.0046,
    cameraYawSens: 0.0026,
    cameraPitchSens: 0.0021,
    weaponReturnDelaySec: 0.55,
    weaponReturnRate: 0,
  },
  camera: {
    positionSmoothHz: 11.5,
    yawSmoothHz: 13.5,
    pitchMin: -0.45,
    pitchMax: 0.65,
    minDistance: 2.2,
    maxDistance: 5.5,
    defaultDistance: 3.35,
    defaultHeight: 1.58,
  },
} as const;
