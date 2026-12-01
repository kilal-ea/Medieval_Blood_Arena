import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadRapier } from '../physics/RapierLoader';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { ActiveRagdoll, type FighterControlIntent } from '../humanoid/ActiveRagdoll';
import { WeaponInstance } from '../weapons/WeaponInstance';
import { WEAPON_CATALOG } from '../weapons/WeaponCatalog';
import { ParticlePool } from '../combat/ParticlePool';
import { CombatSystem } from '../combat/CombatSystem';
import { AudioEngine } from '../audio/AudioEngine';
import { FighterAI } from '../ai/FighterAI';
import { createProceduralTextures, type ArenaTextureSet } from '../environments/ProceduralTextures';
import {
  buildArena,
  generateArenaSpawns,
  type ArenaBuildResult,
  type ArenaKind,
} from '../environments/ArenaBuilder';
import {
  InputManager,
  DEFAULT_KEY_BINDINGS,
  type InputSnapshot,
} from '../controls/InputManager';
import { DEFAULT_SETTINGS } from '../controls/ControlTuning';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { PerformanceMonitor } from '../debug/PerformanceMonitor';
import {
  buildMatchRoster,
  createBotLoadout,
  createModeRules,
  getModeTitle,
  type OpponentLoadout,
} from '../gameModes/GameModes';
import {
  CHARACTER_ARCHETYPES,
  customizationToAppearance,
  getDefaultCustomization,
} from '../humanoid/CharacterCatalog';
import { BODY_PART_ORDER } from '../humanoid/AnatomySpec';
import { createSegmentMesh, type FighterAppearance } from '../humanoid/HumanoidMeshes';
import { buildWeaponMesh } from '../weapons/WeaponFactory';
import {
  ReplayPlayer,
  ReplayRecorder,
  type RecordedReplay,
} from '../replay/ReplaySystem';
import type {
  RemoteFighterTransform,
  RemoteInputPacket,
  RemoteMatchResultPayload,
  RemoteWorldSnapshot,
  RoomState,
} from '../shared/protocol';
import { EventBus } from './EventBus';
import type {
  ArenaId,
  CharacterCustomization,
  FighterHudState,
  FighterMatchRanking,
  GameModeId,
  GameSettings,
  HandSide,
  MatchHudSnapshot,
  MatchLaunchConfig,
  MatchResult,
  QualityPreset,
  ReplaySpeed,
  SpectatorCameraMode,
  SpectatorState,
  TrainingStats,
  WeaponType,
} from './types';

export { DEFAULT_SETTINGS };

const _moveForward = new THREE.Vector3();
const _moveRight = new THREE.Vector3();
const _playerPos = new THREE.Vector3();
const _wpPos = new THREE.Vector3();
const _specPos = new THREE.Vector3();
const _kotaCenter = new THREE.Vector3(0, 0, 0);

interface RemoteVisualProxy {
  id: string;
  parts: THREE.Group[];
  hud: FighterHudState;
}

export interface MultiplayerHostHooks {
  onSendWorldSnapshot: (snapshot: RemoteWorldSnapshot) => void;
  onHostMatchEnded: (result: RemoteMatchResultPayload) => void;
}

export interface MultiplayerClientHooks {
  onSendInput: (input: RemoteInputPacket) => void;
}

export class GameEngine {
  public readonly eventBus = new EventBus();
  public readonly input = new InputManager();
  public readonly audio = new AudioEngine();
  private readonly perf = new PerformanceMonitor();

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private camRig!: ThirdPersonCamera;
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private textures!: ArenaTextureSet;
  private isSoftwareGl = false;

  private physics!: PhysicsWorld;
  private particles!: ParticlePool;
  private combat!: CombatSystem;
  private arena: ArenaBuildResult | null = null;

  private fighters = new Map<string, ActiveRagdoll>();
  private aiControllers = new Map<string, FighterAI>();
  private weapons = new Map<string, WeaponInstance>();
  private player: ActiveRagdoll | null = null;

  // Expansion mode & arena state
  private mode: GameModeId = 'duel';
  private activeArenaId: ArenaId = 'gladiator';
  private activeLaunchConfig: MatchLaunchConfig | null = null;
  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private isTitleShowcase = true;
  private isPaused = false;
  private matchEnded = false;
  private trainingOpponentPaused = false;

  private wave = 1;
  private score = 0;
  private kills = 0;
  private elapsedTime = 0;
  private statusText = '';
  private statusClearTimer = 0;
  private waveSpawnTimer = 0;
  private hudEmitAccum = 0;
  private torchFlickerTime = 0;
  private matchFinishCountdown = -1;

  // King of the Arena state
  private kotaScores: Record<number, number> = { 0: 0, 1: 0 };
  private kotaZoneOwnerTeam: number | null = null;
  private kotaContested = false;
  private kotaScoreLimit = 100;
  private kotaDurationSec = 120;

  // Non-physical Spectator state
  private spectatorActive = false;
  private spectatorCameraMode: SpectatorCameraMode = 'follow';
  private spectatorTargetId: string | null = null;

  // Replay Recorder & Pure-Three.js Player
  private readonly replayRecorder = new ReplayRecorder();
  private lastRecordedReplay: RecordedReplay | null = null;
  private replayPlayer: ReplayPlayer | null = null;
  private replayHudAccum = 0;

  // Multiplayer runtime state
  private mpRole: 'none' | 'host' | 'client' = 'none';
  private mpLocalPeerId: string | null = null;
  private mpPeerToFighterId = new Map<string, string>();
  private mpPeerInputs = new Map<string, RemoteInputPacket>();
  private mpPeerBodyYaw = new Map<string, number>();
  private mpHostHooks: MultiplayerHostHooks | null = null;
  private mpClientHooks: MultiplayerClientHooks | null = null;
  private mpSnapshotSendAccum = 0;
  private mpInputSendAccum = 0;
  private mpInputSeq = 0;
  private mpSnapshotTick = 0;
  private mpPingMs: number | null = null;
  private mpRemoteFighters = new Map<string, RemoteVisualProxy>();
  private mpRemoteWeapons = new Map<string, THREE.Group>();
  private mpRemoteLastSnapshot: RemoteWorldSnapshot | null = null;

  // Player physical control & training session state
  private playerBodyYaw = 0;
  private playerWhooshCooldown = 0;
  private pendingJumpPress = false;
  private pendingDodgePress = false;
  private lastFreeLookActive = false;
  private playerSelectedRightWeapon: WeaponType | null = 'longsword';
  private playerSelectedLeftWeapon: WeaponType | null = 'shield';
  private lastActiveUnarmedHand: HandSide = 'right';
  private lastDualHandActive = false;
  private trainingStats: TrainingStats | null = null;

  private frameId = 0;
  private lastTimeMs = 0;
  private disposed = false;

  constructor(private readonly mountEl: HTMLElement) {}

  public async init(initialSettings: GameSettings): Promise<void> {
    this.settings = { ...initialSettings, keyBindings: { ...initialSettings.keyBindings } };
    await loadRapier();
    if (this.disposed) return;

    this.initRendererAndScene();
    this.physics = new PhysicsWorld(this.settings.physicsHz, this.settings.physicsSubsteps);
    this.particles = new ParticlePool(this.scene);
    this.combat = new CombatSystem(this.physics, this.eventBus, this.particles, this.audio);

    this.eventBus.on('combatEvent', (ev) => {
      this.replayRecorder.recordEvent(ev);
    });

    this.input.attach(this.renderer.domElement, () => {
      if (!this.isTitleShowcase && !this.matchEnded && !this.replayPlayer) {
        this.eventBus.emit('pauseRequested', undefined);
      }
    });
    this.applySettings(this.settings);

    this.setupTitleShowcase();
    window.addEventListener('resize', this.onResize);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTimeMs = performance.now();
    this.scheduleNextTick();
  }

  private initRendererAndScene(): void {
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(
      this.mountEl.clientWidth || window.innerWidth,
      this.mountEl.clientHeight || window.innerHeight,
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.mountEl.innerHTML = '';
    this.mountEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color(0x28211c);
    this.scene.background = skyColor;
    this.scene.fog = new THREE.FogExp2(0x28211c, 0.017);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const aspect =
      (this.mountEl.clientWidth || window.innerWidth) /
      (this.mountEl.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.1, 220);
    this.camRig = new ThirdPersonCamera(this.camera);

    this.hemiLight = new THREE.HemisphereLight(0xaec8e8, 0x56412d, 0.92);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffe4be, 2.45);
    this.keyLight.position.set(14, 22, 10);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 55;
    const d = 20;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.keyLight.shadow.radius = 2.5;
    this.scene.add(this.keyLight);

    const rimLight = new THREE.DirectionalLight(0x94baf0, 0.9);
    rimLight.position.set(-12, 10, -14);
    this.scene.add(rimLight);

    const bounceFill = new THREE.DirectionalLight(0xd9b38c, 0.45);
    bounceFill.position.set(-10, 6, 12);
    this.scene.add(bounceFill);

    this.textures = createProceduralTextures(
      Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
    );
  }

  private applyArenaAtmosphere(arena: ArenaBuildResult): void {
    const atm = arena.atmosphere;
    this.scene.background = new THREE.Color(atm.skyColor);
    this.scene.fog = new THREE.Fog(atm.fogColor, atm.fogNear, atm.fogFar);
    this.hemiLight.color.setHex(atm.ambientSky);
    this.hemiLight.groundColor.setHex(atm.ambientGround);
    this.keyLight.color.setHex(atm.sunColor);
    this.keyLight.intensity = atm.sunIntensity;
  }

  public applySettings(next: GameSettings): void {
    this.settings = { ...next, keyBindings: { ...next.keyBindings } };
    this.input.updateSettings(this.settings);
    if (this.camRig) {
      this.camRig.distance = this.settings.cameraDistance ?? 3.35;
      this.camRig.heightOffset = this.settings.cameraHeight ?? 1.58;
    }
    this.audio.setSettings(this.settings.masterVolume, this.settings.muted);
    this.particles.reducedMode = this.settings.reducedParticles || this.settings.quality === 'low';

    const preset = this.settings.quality;
    const pr = this.isSoftwareGl
      ? 1
      : preset === 'low'
        ? 1
        : preset === 'medium'
          ? Math.min(window.devicePixelRatio, 1.5)
          : Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(pr);

    const enableShadows = !this.isSoftwareGl && this.settings.shadows && preset !== 'low';
    this.renderer.shadowMap.enabled = enableShadows;
    this.keyLight.castShadow = enableShadows;
    const shadowRes = preset === 'high' ? 2048 : 1024;
    if (this.keyLight.shadow.mapSize.width !== shadowRes) {
      this.keyLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }

    const solverIters = preset === 'low' ? 6 : preset === 'medium' ? 8 : 10;
    this.physics.configure(this.settings.physicsHz, this.settings.physicsSubsteps, solverIters);
  }

  public applyQualityPreset(quality: QualityPreset): GameSettings {
    const next: GameSettings = {
      ...this.settings,
      quality,
      shadows: quality !== 'low',
      physicsSubsteps: quality === 'high' ? 2 : 1,
      physicsHz: quality === 'high' ? 90 : 60,
      reducedParticles: quality === 'low',
    };
    this.applySettings(next);
    return next;
  }

  public setupTitleShowcase(): void {
    this.clearMatchEntities();
    this.isTitleShowcase = true;
    this.isPaused = false;
    this.matchEnded = false;
    this.mpRole = 'none';
    this.spectatorActive = false;
    this.input.setSpectatorMode(false);
    this.input.setEnabled(false);

    this.arena = buildArena('colosseum', this.physics, this.scene, this.textures);
    this.applyArenaAtmosphere(this.arena);
    for (const r of this.arena.rackSpawns) {
      const w = new WeaponInstance(this.physics, this.scene, r.type, r.pos, r.quat);
      this.weapons.set(w.id, w);
    }

    const hero = new ActiveRagdoll(this.physics, this.scene, {
      name: 'Champion',
      isPlayer: false,
      slotIndex: 0,
      teamId: 0,
      spawnPos: new THREE.Vector3(-1.35, 0, 0),
      facingYaw: -Math.PI * 0.5,
      appearance: {
        tunicColor: 0x7a1c1c,
        secondaryColor: 0xcab06a,
        metalTint: 0xd0d6de,
        armorTier: 'heavy',
        helmStyle: 'sallet',
        skinTone: 0xd4a280,
        hairColor: 0x2f1d13,
        beardStyle: 'goatee',
      },
    });
    const wHeroR = new WeaponInstance(this.physics, this.scene, 'longsword', new THREE.Vector3(-1.1, 1.1, 0));
    const wHeroL = new WeaponInstance(this.physics, this.scene, 'shield', new THREE.Vector3(-1.5, 1.1, 0), undefined, 0x7a1c1c);
    hero.armController.grabWeapon(this.physics, wHeroR, 'right');
    hero.armController.grabWeapon(this.physics, wHeroL, 'left');
    this.weapons.set(wHeroR.id, wHeroR);
    this.weapons.set(wHeroL.id, wHeroL);
    this.fighters.set(hero.id, hero);

    const rival = new ActiveRagdoll(this.physics, this.scene, {
      name: 'Challenger',
      isPlayer: false,
      slotIndex: 1,
      teamId: 1,
      spawnPos: new THREE.Vector3(1.35, 0, 0),
      facingYaw: Math.PI * 0.5,
      appearance: {
        tunicColor: 0x243b5e,
        secondaryColor: 0xbca47a,
        metalTint: 0xbac2cc,
        armorTier: 'heavy',
        helmStyle: 'barbute',
        skinTone: 0xc5916e,
        hairColor: 0x1c1714,
        beardStyle: 'full',
      },
    });
    const wRivalR = new WeaponInstance(this.physics, this.scene, 'battle_axe', new THREE.Vector3(1.1, 1.1, 0));
    rival.armController.grabWeapon(this.physics, wRivalR, 'right');
    this.weapons.set(wRivalR.id, wRivalR);
    this.fighters.set(rival.id, rival);
  }

  public startMatch(
    modeOrConfig: GameModeId | MatchLaunchConfig,
    explicitOpponents?: OpponentLoadout[],
  ): void {
    this.audio.unlock();
    this.clearMatchEntities();
    this.mpRole = 'none';
    this.mpLocalPeerId = null;

    const launchConfig: MatchLaunchConfig | null =
      typeof modeOrConfig === 'string' ? null : { ...modeOrConfig };
    const mode: GameModeId = typeof modeOrConfig === 'string' ? modeOrConfig : modeOrConfig.mode;

    this.activeLaunchConfig = launchConfig;
    this.mode = mode;
    this.isTitleShowcase = false;
    this.isPaused = false;
    this.matchEnded = false;
    this.matchFinishCountdown = -1;
    this.spectatorActive = false;
    this.spectatorCameraMode = 'follow';
    this.spectatorTargetId = null;
    this.input.setSpectatorMode(false);
    this.trainingOpponentPaused = Boolean(launchConfig?.trainingPassive);
    this.wave = 1;
    this.score = 0;
    this.kills = 0;
    this.elapsedTime = 0;
    this.waveSpawnTimer = 0;
    this.kotaScores = { 0: 0, 1: 0 };
    this.kotaZoneOwnerTeam = null;
    this.kotaContested = false;
    this.kotaScoreLimit = launchConfig?.kotaScoreLimit ?? 100;
    this.kotaDurationSec = launchConfig?.kotaDurationSec ?? 120;
    this.combat.resetStats();

    this.trainingStats =
      mode === 'free_training'
        ? {
            totalHits: 0,
            lastZone: null,
            lastImpactSpeed: 0,
            lastDamage: 0,
            headHits: 0,
            torsoHits: 0,
            armHits: 0,
            sessionDurationSec: 0,
          }
        : null;

    const rules = createModeRules(mode);
    const roster = launchConfig ? buildMatchRoster(launchConfig, this.settings.quality) : null;
    const arenaKind: ArenaKind = roster
      ? roster.arenaKind
      : mode === 'free_training' || mode === 'training'
        ? rules.arenaKind
        : 'colosseum';

    this.activeArenaId =
      arenaKind === 'free_training' || arenaKind === 'training'
        ? 'wooden'
        : arenaKind === 'colosseum'
          ? 'gladiator'
          : arenaKind;

    this.arena = buildArena(
      arenaKind,
      this.physics,
      this.scene,
      this.textures,
      (dmg) => {
        this.setStatus(`Dummy Hit: ${dmg} dmg`, 1.4);
      },
      (ev) => {
        if (this.trainingStats) {
          this.trainingStats.totalHits += 1;
          this.trainingStats.lastZone = ev.zone;
          this.trainingStats.lastImpactSpeed = Number(ev.impactSpeed.toFixed(1));
          this.trainingStats.lastDamage = ev.damage;
          if (ev.zone === 'head') this.trainingStats.headHits += 1;
          else if (ev.zone === 'torso') this.trainingStats.torsoHits += 1;
          else this.trainingStats.armHits += 1;
        }
        const zoneLabel =
          ev.zone === 'head'
            ? 'Head'
            : ev.zone === 'torso'
              ? 'Torso'
              : ev.zone === 'left_arm'
                ? 'Left Arm'
                : 'Right Arm';
        this.setStatus(`${zoneLabel} · ${ev.impactSpeed.toFixed(1)} m/s`, 1.2);
      },
      { isKota: mode === 'king_of_arena' },
    );
    this.applyArenaAtmosphere(this.arena);

    for (const r of this.arena.rackSpawns) {
      const w = new WeaponInstance(this.physics, this.scene, r.type, r.pos, r.quat);
      this.weapons.set(w.id, w);
    }

    const playerSpawn = roster
      ? roster.playerSpawn
      : mode === 'free_training'
        ? new THREE.Vector3(0, 0, 0.75)
        : new THREE.Vector3(0, 0, 4.2);
    const playerYaw = roster ? roster.playerYaw : 0;
    const playerTeamId = roster ? roster.playerTeamId : 0;

    const custom = launchConfig?.playerCustomization;
    const archSpec = custom ? CHARACTER_ARCHETYPES[custom.archetype] : null;
    const playerAppearance: FighterAppearance = custom
      ? customizationToAppearance(custom)
      : {
          tunicColor: 0x7c1d1d,
          secondaryColor: 0xd4b978,
          metalTint: 0xd2d8e0,
          armorTier: 'heavy',
          helmStyle: 'sallet',
          skinTone: 0xd4a382,
          hairColor: 0x3b2416,
          beardStyle: 'stubble',
        };

    this.player = new ActiveRagdoll(this.physics, this.scene, {
      name: launchConfig?.playerName?.trim() || 'You',
      isPlayer: true,
      slotIndex: 0,
      teamId: playerTeamId,
      archetype: custom?.archetype,
      spawnPos: playerSpawn,
      facingYaw: playerYaw,
      appearance: playerAppearance,
      maxHealth: archSpec ? archSpec.maxHealth : mode === 'survival' ? 120 : 100,
      moveSpeedMult: archSpec?.moveSpeedMult ?? 1.0,
      staminaRegenMult: archSpec?.staminaRegenMult ?? 1.0,
      balanceResist: archSpec?.balanceResist ?? 1.0,
    });
    this.fighters.set(this.player.id, this.player);

    if (mode === 'free_training') {
      this.equipPlayerWeapons(null, null);
    } else if (launchConfig) {
      const rw = launchConfig.playerWeapon;
      const rwSpec = WEAPON_CATALOG[rw];
      const lw =
        rwSpec.dualWieldPair
          ? rwSpec.dualWieldPair
          : rwSpec.twoHanded
            ? null
            : launchConfig.playerOffhand;
      this.equipPlayerWeapons(rw, lw);
    } else {
      const rw = this.playerSelectedRightWeapon ?? 'longsword';
      const rwSpec = WEAPON_CATALOG[rw];
      const lw =
        rwSpec.dualWieldPair
          ? rwSpec.dualWieldPair
          : rwSpec.twoHanded
            ? null
            : this.playerSelectedLeftWeapon !== undefined
              ? this.playerSelectedLeftWeapon ??
                (rw === 'longsword' && !this.playerSelectedRightWeapon ? 'shield' : null)
              : 'shield';
      this.equipPlayerWeapons(rw, lw);
    }

    const opponents =
      explicitOpponents ??
      (roster ? roster.opponents : rules.getInitialOpponents(this.settings.quality));
    opponents.forEach((opp, idx) => this.spawnOpponent(opp, idx + 1));

    this.pendingJumpPress = false;
    this.pendingDodgePress = false;
    this.playerBodyYaw = playerYaw;
    this.input.resetWeaponNeutral();
    this.camRig.resetBehind(playerYaw, new THREE.Vector3(playerSpawn.x, 0.92, playerSpawn.z));
    this.input.setEnabled(true);

    if (mode !== 'free_training') {
      this.replayRecorder.start(mode, this.activeArenaId);
    } else {
      this.replayRecorder.start('free_training', this.activeArenaId);
    }

    const title = getModeTitle(mode);
    this.setStatus(
      mode === 'free_training'
        ? 'Free Training (Unarmed) — Move Mouse to strike (F switch, X dual) or E/G at racks to equip'
        : mode === 'training'
          ? 'Training Yard — Strike dummies, test weapons, or spar'
          : `${title} — Fight!`,
      3.4,
    );
    if (mode !== 'free_training') {
      this.audio.playHorn(true);
    }
    this.emitHudSnapshot();
  }

  public startMultiplayerHostMatch(
    room: RoomState,
    localPeerId: string,
    hooks: MultiplayerHostHooks,
  ): void {
    this.audio.unlock();
    this.clearMatchEntities();

    this.mpRole = 'host';
    this.mpLocalPeerId = localPeerId;
    this.mpHostHooks = hooks;
    this.mpClientHooks = null;
    this.mpSnapshotSendAccum = 0;
    this.mpSnapshotTick = 0;

    this.mode = room.config.mode;
    this.activeArenaId = room.config.arena;
    this.isTitleShowcase = false;
    this.isPaused = false;
    this.matchEnded = false;
    this.matchFinishCountdown = -1;
    this.wave = 1;
    this.score = 0;
    this.kills = 0;
    this.elapsedTime = 0;
    this.kotaScores = { 0: 0, 1: 0 };
    this.kotaZoneOwnerTeam = null;
    this.kotaContested = false;
    this.kotaScoreLimit = room.config.kotaScoreLimit;
    this.kotaDurationSec = room.config.kotaDurationSec;
    this.combat.resetStats();

    this.arena = buildArena(
      room.config.arena,
      this.physics,
      this.scene,
      this.textures,
      undefined,
      undefined,
      { isKota: room.config.mode === 'king_of_arena' },
    );
    this.applyArenaAtmosphere(this.arena);

    const activeParticipants = room.participants.filter((p) => !p.isSpectator && p.team !== -1);
    const spawns = generateArenaSpawns(
      room.config.arena,
      room.config.mode,
      room.config.teamASize,
      room.config.teamBSize,
      Math.max(2, activeParticipants.length, room.config.ffaMaxPlayers),
    );

    const teamASpawns = spawns.filter((s) => s.teamId === 0);
    const teamBSpawns = spawns.filter((s) => s.teamId === 1);
    let idxA = 0;
    let idxB = 0;
    let idxFfa = 0;
    let slotCounter = 0;

    for (const p of activeParticipants) {
      let sp = spawns[0];
      let resolvedTeamId = 0;
      if (room.config.mode === 'ffa') {
        sp = spawns[idxFfa % spawns.length];
        resolvedTeamId = idxFfa;
        idxFfa++;
      } else {
        if (p.team === 1) {
          sp = teamBSpawns[idxB % Math.max(1, teamBSpawns.length)] ?? spawns[spawns.length - 1];
          resolvedTeamId = 1;
          idxB++;
        } else {
          sp = teamASpawns[idxA % Math.max(1, teamASpawns.length)] ?? spawns[0];
          resolvedTeamId = 0;
          idxA++;
        }
      }

      const isLocal = p.peerId === localPeerId;
      const archSpec = CHARACTER_ARCHETYPES[p.customization.archetype];
      const appearance = customizationToAppearance(p.customization);
      const fighter = new ActiveRagdoll(this.physics, this.scene, {
        name: p.name,
        isPlayer: isLocal,
        slotIndex: slotCounter++,
        teamId: resolvedTeamId,
        archetype: p.customization.archetype,
        spawnPos: sp.pos,
        facingYaw: sp.yaw,
        appearance,
        maxHealth: archSpec.maxHealth,
        moveSpeedMult: archSpec.moveSpeedMult,
        staminaRegenMult: archSpec.staminaRegenMult,
        balanceResist: archSpec.balanceResist,
      });

      this.equipFighterWeapons(fighter, p.weapon, p.offhand);
      this.fighters.set(fighter.id, fighter);
      this.mpPeerToFighterId.set(p.peerId, fighter.id);
      this.mpPeerBodyYaw.set(p.peerId, sp.yaw);

      if (isLocal) {
        this.player = fighter;
        this.playerBodyYaw = sp.yaw;
        this.camRig.resetBehind(sp.yaw, new THREE.Vector3(sp.pos.x, 0.92, sp.pos.z));
      }
    }

    // Optional AI backfill
    if (room.config.fillWithAi && room.config.mode !== 'duel') {
      if (room.config.mode === 'ffa') {
        const targetTotal = Math.min(10, Math.max(2, room.config.ffaMaxPlayers));
        while (slotCounter < targetTotal && idxFfa < spawns.length) {
          const sp = spawns[idxFfa];
          const opp = createBotLoadout(slotCounter, idxFfa, sp.pos, room.config.aiDifficulty);
          this.spawnOpponent(opp, slotCounter++);
          idxFfa++;
        }
      } else {
        while (idxA < room.config.teamASize && slotCounter < 10) {
          const sp = teamASpawns[idxA % teamASpawns.length];
          const opp = createBotLoadout(slotCounter, 0, sp.pos, room.config.aiDifficulty, 0x7f1d1d);
          this.spawnOpponent(opp, slotCounter++);
          idxA++;
        }
        while (idxB < room.config.teamBSize && slotCounter < 10) {
          const sp = teamBSpawns[idxB % teamBSpawns.length];
          const opp = createBotLoadout(slotCounter, 1, sp.pos, room.config.aiDifficulty, 0x1e3a5f);
          this.spawnOpponent(opp, slotCounter++);
          idxB++;
        }
      }
    }

    const localPart = room.participants.find((p) => p.peerId === localPeerId);
    const localIsSpec = !localPart || localPart.isSpectator || !this.player;
    this.setSpectatorMode(localIsSpec);

    this.input.resetWeaponNeutral();
    this.input.setEnabled(true);
    this.replayRecorder.start(room.config.mode, room.config.arena);
    this.audio.playHorn(true);
    this.setStatus(`${getModeTitle(room.config.mode)} (Host) — Fight!`, 3.0);
    this.emitHudSnapshot();
  }

  public startMultiplayerClientMatch(
    room: RoomState,
    localPeerId: string,
    hooks: MultiplayerClientHooks,
  ): void {
    this.audio.unlock();
    this.clearMatchEntities();

    this.mpRole = 'client';
    this.mpLocalPeerId = localPeerId;
    this.mpClientHooks = hooks;
    this.mpHostHooks = null;
    this.mpInputSendAccum = 0;
    this.mpInputSeq = 0;

    this.mode = room.config.mode;
    this.activeArenaId = room.config.arena;
    this.isTitleShowcase = false;
    this.isPaused = false;
    this.matchEnded = false;
    this.kotaScores = { 0: 0, 1: 0 };
    this.kotaZoneOwnerTeam = null;
    this.kotaContested = false;
    this.kotaScoreLimit = room.config.kotaScoreLimit;
    this.kotaDurationSec = room.config.kotaDurationSec;

    this.arena = buildArena(
      room.config.arena,
      this.physics,
      this.scene,
      this.textures,
      undefined,
      undefined,
      { isKota: room.config.mode === 'king_of_arena' },
    );
    this.applyArenaAtmosphere(this.arena);

    const localPart = room.participants.find((p) => p.peerId === localPeerId);
    const localIsSpec = !localPart || localPart.isSpectator || localPart.team === -1;
    this.spectatorActive = localIsSpec;
    this.spectatorCameraMode = 'follow';
    this.input.setSpectatorMode(localIsSpec);
    this.input.resetWeaponNeutral();
    this.input.setEnabled(true);

    this.camRig.resetBehind(0, new THREE.Vector3(0, 1.0, 4.5));
    this.audio.playHorn(true);
    this.setStatus(
      localIsSpec ? 'Spectating Online Match' : `${getModeTitle(room.config.mode)} — Connected!`,
      2.6,
    );
  }

  public applyRemotePeerInput(peerId: string, packet: RemoteInputPacket): void {
    if (this.mpRole !== 'host') return;
    this.mpPeerInputs.set(peerId, packet);
  }

  public applyRemoteWorldSnapshot(snapshot: RemoteWorldSnapshot): void {
    if (this.mpRole !== 'client' || this.replayPlayer) return;
    this.mpRemoteLastSnapshot = snapshot;
    this.elapsedTime = snapshot.elapsedTime;
    this.kotaZoneOwnerTeam = snapshot.kotaOwnerTeam;
    this.kotaContested = snapshot.kotaContested;
    this.kotaScores = { ...snapshot.kotaScores };
    this.arena?.setKotaZoneState(snapshot.kotaOwnerTeam, snapshot.kotaContested);
    if (snapshot.statusText) {
      this.statusText = snapshot.statusText;
      this.statusClearTimer = 1.2;
    }

    const seenFighters = new Set<string>();
    for (const rf of snapshot.fighters) {
      seenFighters.add(rf.id);
      let proxy = this.mpRemoteFighters.get(rf.id);
      if (!proxy) {
        const appearance: FighterAppearance = {
          tunicColor: rf.teamId === 0 ? 0x7c1d1d : rf.teamId === 1 ? 0x1e3a5f : 0x4f3822,
          secondaryColor: 0xc89b3c,
          metalTint: 0xbac2cc,
          armorTier: 'medium',
          helmStyle: 'barbute',
        };
        const parts: THREE.Group[] = [];
        for (const partId of BODY_PART_ORDER) {
          const seg = createSegmentMesh(partId, appearance);
          this.scene.add(seg.group);
          parts.push(seg.group);
        }
        proxy = {
          id: rf.id,
          parts,
          hud: {
            id: rf.id,
            name: rf.name,
            teamId: rf.teamId,
            health: rf.health,
            maxHealth: rf.maxHealth,
            stamina: rf.stamina,
            maxStamina: 100,
            balance: rf.balance,
            isKnockedDown: rf.isKnockedDown,
            isDead: rf.isDead,
            kills: rf.kills,
            rightWeapon: rf.rightWeapon,
            leftWeapon: rf.leftWeapon,
            rightGripStrength: 100,
            leftGripStrength: 100,
          },
        };
        this.mpRemoteFighters.set(rf.id, proxy);
      }

      proxy.hud.health = rf.health;
      proxy.hud.stamina = rf.stamina;
      proxy.hud.balance = rf.balance;
      proxy.hud.isDead = rf.isDead;
      proxy.hud.isKnockedDown = rf.isKnockedDown;
      proxy.hud.kills = rf.kills;
      proxy.hud.rightWeapon = rf.rightWeapon;
      proxy.hud.leftWeapon = rf.leftWeapon;

      for (let i = 0; i < proxy.parts.length; i++) {
        const seg = rf.segments[i];
        if (!seg) continue;
        proxy.parts[i].position.set(seg[0], seg[1], seg[2]);
        proxy.parts[i].quaternion.set(seg[3], seg[4], seg[5], seg[6]);
      }

      if (rf.peerId && rf.peerId === this.mpLocalPeerId && rf.isDead && !this.spectatorActive) {
        this.setSpectatorMode(true);
      }
    }

    for (const [id, proxy] of this.mpRemoteFighters.entries()) {
      if (!seenFighters.has(id)) {
        for (const g of proxy.parts) this.scene.remove(g);
        this.mpRemoteFighters.delete(id);
      }
    }

    const seenWeapons = new Set<string>();
    for (const rw of snapshot.weapons) {
      seenWeapons.add(rw.id);
      let mesh = this.mpRemoteWeapons.get(rw.id);
      if (!mesh) {
        mesh = buildWeaponMesh(rw.type);
        this.scene.add(mesh);
        this.mpRemoteWeapons.set(rw.id, mesh);
      }
      mesh.position.set(rw.p[0], rw.p[1], rw.p[2]);
      mesh.quaternion.set(rw.q[0], rw.q[1], rw.q[2], rw.q[3]);
    }
    for (const [id, mesh] of this.mpRemoteWeapons.entries()) {
      if (!seenWeapons.has(id)) {
        this.scene.remove(mesh);
        this.mpRemoteWeapons.delete(id);
      }
    }
  }

  public notifyRemoteMatchEnded(payload: RemoteMatchResultPayload): void {
    if (this.mpRole !== 'client') return;
    this.matchEnded = true;
    this.input.setEnabled(false);
    const localProxy = Array.from(this.mpRemoteFighters.values()).find((p) => {
      const rf = this.mpRemoteLastSnapshot?.fighters.find((f) => f.id === p.id);
      return rf?.peerId === this.mpLocalPeerId;
    });
    const localTeam = localProxy?.hud.teamId ?? 0;
    const victory =
      this.mode === 'ffa'
        ? payload.winnerPeerId === this.mpLocalPeerId
        : payload.winnerTeamId === localTeam;

    this.audio.playHorn(victory);
    this.eventBus.emit('matchEnded', {
      victory,
      mode: this.mode,
      arena: this.activeArenaId,
      score: payload.teamAScore,
      kills: localProxy?.hud.kills ?? 0,
      wave: 1,
      durationSec: payload.durationSec,
      damageDealt: 0,
      parries: 0,
      disarms: 0,
      reason: payload.reason,
      teamAScore: payload.teamAScore,
      teamBScore: payload.teamBScore,
      winnerTeamId: payload.winnerTeamId,
      rankings: payload.rankings.map((r) => ({
        ...r,
        isPlayer: r.id === localProxy?.id,
      })),
      hasReplay: false,
      isMultiplayer: true,
    });
  }

  public setNetworkPingMs(ping: number | null): void {
    this.mpPingMs = ping;
  }

  private equipFighterWeapons(
    fighter: ActiveRagdoll,
    rightType: WeaponType | null,
    leftType: WeaponType | null,
  ): void {
    const pos = fighter.getPosition();
    const resolvedRight = rightType;
    const rwSpec = resolvedRight ? WEAPON_CATALOG[resolvedRight] : null;
    const resolvedLeft =
      rwSpec?.dualWieldPair
        ? rwSpec.dualWieldPair
        : rwSpec?.twoHanded
          ? null
          : leftType;

    if (resolvedRight) {
      const w = new WeaponInstance(
        this.physics,
        this.scene,
        resolvedRight,
        pos.clone().add(new THREE.Vector3(0.3, 1.1, -0.3)),
      );
      this.weapons.set(w.id, w);
      fighter.armController.grabWeapon(this.physics, w, 'right');
    }
    if (resolvedLeft) {
      const w = new WeaponInstance(
        this.physics,
        this.scene,
        resolvedLeft,
        pos.clone().add(new THREE.Vector3(-0.3, 1.1, -0.3)),
        undefined,
        fighter.appearance.tunicColor,
      );
      this.weapons.set(w.id, w);
      fighter.armController.grabWeapon(this.physics, w, 'left');
    }
  }

  public equipPlayerWeapons(rightType: WeaponType | null, leftType: WeaponType | null): void {
    if (!this.player || this.player.isDead) return;
    const rwSpec = rightType ? WEAPON_CATALOG[rightType] : null;
    const resolvedLeft =
      rwSpec?.dualWieldPair
        ? rwSpec.dualWieldPair
        : rwSpec?.twoHanded
          ? null
          : leftType;

    this.playerSelectedRightWeapon = rightType;
    this.playerSelectedLeftWeapon = resolvedLeft;

    if (this.player.armController.rightWeapon) {
      this.combat.penetration.clearForWeapon(this.player.armController.rightWeapon.id);
    }
    if (this.player.armController.leftWeapon) {
      this.combat.penetration.clearForWeapon(this.player.armController.leftWeapon.id);
    }

    this.player.armController.releaseWeapon(this.physics, 'right');
    this.player.armController.releaseWeapon(this.physics, 'left');

    this.equipFighterWeapons(this.player, rightType, resolvedLeft);

    const unarmed = rightType === null && resolvedLeft === null;
    this.input.setUnarmedMode(unarmed);
    if (unarmed) {
      this.setStatus('Unarmed Combat — F: Switch Hand · Hold X: Dual Hands', 2.4);
    }
  }

  public setTrainingOpponentPaused(paused: boolean): void {
    this.trainingOpponentPaused = paused;
    this.setStatus(paused ? 'Sparring Partner: Passive' : 'Sparring Partner: Active', 1.8);
  }

  public spawnTrainingSparringOpponent(difficulty: 'easy' | 'normal' | 'hard' | 'champion' = 'normal'): void {
    for (const [id, ai] of this.aiControllers.entries()) {
      for (const body of Object.values(ai.fighter.bodies)) {
        this.combat.penetration.clearForTargetBody(body.handle);
      }
      ai.fighter.dispose();
      this.fighters.delete(id);
      this.aiControllers.delete(id);
    }
    const opp = createBotLoadout(0, 1, new THREE.Vector3(0, 0, -4.5), difficulty);
    opp.name = 'Sparring Partner';
    this.spawnOpponent(opp, 1);
    this.setStatus('Sparring Partner Spawned', 1.6);
  }

  private spawnOpponent(loadout: OpponentLoadout, slotIdx: number): void {
    const yawToCenter = Math.atan2(loadout.spawnPos.x, loadout.spawnPos.z);
    const enemy = new ActiveRagdoll(this.physics, this.scene, {
      name: loadout.name,
      isPlayer: false,
      slotIndex: slotIdx,
      teamId: loadout.teamId ?? 1,
      archetype: loadout.archetype,
      spawnPos: loadout.spawnPos,
      facingYaw: yawToCenter,
      appearance: loadout.appearance,
      maxHealth: loadout.maxHealth,
      moveSpeedMult: loadout.moveSpeedMult ?? 1.0,
      staminaRegenMult: loadout.staminaRegenMult ?? 1.0,
      balanceResist: loadout.balanceResist ?? 1.0,
    });

    this.equipFighterWeapons(enemy, loadout.rightWeapon, loadout.leftWeapon);
    this.fighters.set(enemy.id, enemy);
    this.aiControllers.set(enemy.id, new FighterAI(enemy, loadout.ai));
  }

  public setSpectatorMode(active: boolean): void {
    this.spectatorActive = active;
    this.input.setSpectatorMode(active);
    if (active) {
      this.pickValidSpectatorTarget();
    }
    this.emitHudSnapshot();
  }

  public setSpectatorCameraMode(mode: SpectatorCameraMode): void {
    if (mode === 'free' && this.spectatorCameraMode !== 'free') {
      this.camRig.syncFreeFromCurrent();
    }
    this.spectatorCameraMode = mode;
    this.emitHudSnapshot();
  }

  public setSpectatorTarget(fighterId: string | null): void {
    this.spectatorTargetId = fighterId;
    this.emitHudSnapshot();
  }

  public cycleSpectatorTarget(dir: 1 | -1): void {
    const targets = this.getSpectatorTargets();
    if (targets.length === 0) return;
    const aliveFirst = targets.filter((t) => t.isAlive);
    const pool = aliveFirst.length > 0 ? aliveFirst : targets;
    const idx = pool.findIndex((t) => t.id === this.spectatorTargetId);
    const nextIdx = idx < 0 ? 0 : (idx + dir + pool.length) % pool.length;
    this.spectatorTargetId = pool[nextIdx].id;
    this.emitHudSnapshot();
  }

  private getSpectatorTargets(): SpectatorState['availableTargets'] {
    if (this.mpRole === 'client') {
      return Array.from(this.mpRemoteFighters.values()).map((p) => ({
        id: p.id,
        name: p.hud.name,
        teamId: p.hud.teamId,
        isAlive: !p.hud.isDead,
        healthPct: Math.max(0, Math.round((p.hud.health / p.hud.maxHealth) * 100)),
      }));
    }
    return Array.from(this.fighters.values()).map((f) => ({
      id: f.id,
      name: f.name,
      teamId: f.teamId,
      isAlive: !f.isDead,
      healthPct: Math.max(0, Math.round((f.health / f.maxHealth) * 100)),
    }));
  }

  private pickValidSpectatorTarget(): void {
    const targets = this.getSpectatorTargets();
    const alive = targets.filter((t) => t.isAlive);
    if (alive.length > 0) {
      if (!this.spectatorTargetId || !alive.some((t) => t.id === this.spectatorTargetId)) {
        this.spectatorTargetId = alive[0].id;
      }
    } else if (targets.length > 0) {
      this.spectatorTargetId = targets[0].id;
    } else {
      this.spectatorTargetId = null;
    }
  }

  public getLastReplay(): RecordedReplay | null {
    return this.lastRecordedReplay;
  }

  public startReplayPlayback(replay?: RecordedReplay | null): boolean {
    const targetReplay = replay ?? this.lastRecordedReplay;
    if (!targetReplay || targetReplay.frames.length < 2) return false;

    this.clearMatchEntities();
    this.isTitleShowcase = false;
    this.isPaused = false;
    this.matchEnded = true;
    this.mpRole = 'none';
    this.spectatorActive = true;
    this.input.setSpectatorMode(true);
    this.input.setEnabled(true);

    // Build visual-only arena backdrop without creating replay physics bodies for fighters
    this.arena = buildArena(
      targetReplay.arena,
      this.physics,
      this.scene,
      this.textures,
      undefined,
      undefined,
      { isKota: targetReplay.mode === 'king_of_arena' },
    );
    this.applyArenaAtmosphere(this.arena);

    this.replayPlayer = new ReplayPlayer(this.scene, targetReplay);
    this.replayHudAccum = 0;
    this.camRig.resetBehind(0, new THREE.Vector3(0, 1.0, 5.5));
    this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
    return true;
  }

  public exitReplayPlayback(): void {
    if (this.replayPlayer) {
      this.replayPlayer.dispose();
      this.replayPlayer = null;
    }
    this.spectatorActive = false;
    this.input.setSpectatorMode(false);
    this.setupTitleShowcase();
  }

  public replayPlay(): void {
    this.replayPlayer?.play();
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public replayPause(): void {
    this.replayPlayer?.pause();
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public replayTogglePlay(): void {
    this.replayPlayer?.togglePlay();
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public replayRestart(): void {
    this.replayPlayer?.restart();
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public replaySeek(timeSec: number): void {
    this.replayPlayer?.seek(timeSec);
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public replaySeekEvent(eventId: string): void {
    this.replayPlayer?.seekToEvent(eventId);
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public replaySetSpeed(speed: ReplaySpeed): void {
    this.replayPlayer?.setSpeed(speed);
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public replaySetCameraMode(mode: SpectatorCameraMode): void {
    this.replayPlayer?.setCameraMode(mode, this.camRig);
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public replaySetTarget(id: string | null): void {
    this.replayPlayer?.setTargetFighter(id);
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public replayCycleTarget(dir: 1 | -1): void {
    this.replayPlayer?.cycleTarget(dir);
    if (this.replayPlayer) this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
    this.input.setEnabled(!paused && !this.isTitleShowcase && (!this.matchEnded || this.replayPlayer !== null));
  }

  private setStatus(text: string, duration = 2.0): void {
    this.statusText = text;
    this.statusClearTimer = duration;
  }

  private clearMatchEntities(): void {
    this.replayRecorder.stop();
    if (this.replayPlayer) {
      this.replayPlayer.dispose();
      this.replayPlayer = null;
    }

    for (const proxy of this.mpRemoteFighters.values()) {
      for (const g of proxy.parts) this.scene.remove(g);
    }
    this.mpRemoteFighters.clear();
    for (const m of this.mpRemoteWeapons.values()) {
      this.scene.remove(m);
    }
    this.mpRemoteWeapons.clear();
    this.mpRemoteLastSnapshot = null;
    this.mpPeerToFighterId.clear();
    this.mpPeerInputs.clear();
    this.mpPeerBodyYaw.clear();

    this.combat?.penetration.clearAll();
    for (const f of this.fighters.values()) {
      f.dispose();
    }
    this.fighters.clear();
    this.aiControllers.clear();

    for (const w of this.weapons.values()) {
      w.dispose(this.physics, this.scene);
    }
    this.weapons.clear();

    if (this.arena) {
      this.arena.dispose();
      this.arena = null;
    }
    this.particles?.clear();
    this.player = null;
    this.trainingStats = null;
  }

  private tick = (nowMs: number): void => {
    if (this.disposed) return;

    const rawDt = Math.max(0, (nowMs - this.lastTimeMs) / 1000);
    this.lastTimeMs = nowMs;
    const dt = Math.min(rawDt, 0.05);

    this.perf.tick(dt || 0.016);
    this.torchFlickerTime += dt;
    this.animateTorches();

    if (this.replayPlayer) {
      const freeInput = this.input.consumeSpectatorFreeInput();
      this.replayPlayer.update(dt, this.camRig, freeInput);
      this.replayHudAccum += dt;
      if (this.replayHudAccum >= 0.08) {
        this.replayHudAccum = 0;
        this.eventBus.emit('replayUpdate', this.replayPlayer.getPlaybackState());
      }
      this.renderer.render(this.scene, this.camera);
      this.scheduleNextTick();
      return;
    }

    if (!this.isPaused) {
      if (this.combat.hitstopTimer > 0) {
        this.combat.hitstopTimer = Math.max(0, this.combat.hitstopTimer - dt);
      } else {
        this.stepSimulation(dt);
      }
      this.particles.update(dt);
    }

    if (this.combat.cameraShake > 0) {
      this.combat.cameraShake = Math.max(0, this.combat.cameraShake - dt * 1.4);
    }

    if (this.isTitleShowcase) {
      this.camRig.updateTitleOrbit(dt);
    } else if (this.spectatorActive) {
      const freeInput = this.input.consumeSpectatorFreeInput();
      const targetPos = this.resolveSpectatorFocusPos();
      this.camRig.updateSpectator(dt, this.spectatorCameraMode, targetPos, freeInput);
    } else if (this.player) {
      this.player.getPosition(_playerPos);
      this.camRig.updateCombat(dt, _playerPos, this.combat.cameraShake);
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextTick();
  };

  private resolveSpectatorFocusPos(): THREE.Vector3 | null {
    if (this.mpRole === 'client') {
      const proxy =
        (this.spectatorTargetId ? this.mpRemoteFighters.get(this.spectatorTargetId) : null) ??
        Array.from(this.mpRemoteFighters.values()).find((p) => !p.hud.isDead) ??
        null;
      if (proxy && proxy.parts[0]) {
        return _specPos.copy(proxy.parts[0].position);
      }
      return null;
    }

    let fighter = this.spectatorTargetId ? this.fighters.get(this.spectatorTargetId) : null;
    if (!fighter || fighter.isDead) {
      const living = Array.from(this.fighters.values()).find((f) => !f.isDead);
      if (living) {
        this.spectatorTargetId = living.id;
        fighter = living;
      }
    }
    if (fighter) {
      fighter.getPosition(_specPos);
      return _specPos;
    }
    return null;
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick(performance.now()));
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private animateTorches(): void {
    if (!this.arena) return;
    const lights = this.arena.torchLights;
    for (let i = 0; i < lights.length; i++) {
      lights[i].intensity = 10 + Math.sin(this.torchFlickerTime * 8.5 + i * 2.1) * 2.5;
    }
  }

  private buildIntentFromInput(
    fighter: ActiveRagdoll,
    snap: InputSnapshot,
    camYaw: number,
    bodyYaw: number,
    dt: number,
  ): { intent: FighterControlIntent; nextBodyYaw: number } {
    _moveForward.set(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    _moveRight.set(Math.cos(camYaw), 0, -Math.sin(camYaw));
    const moveWorldX = _moveRight.x * snap.moveX + _moveForward.x * snap.moveY;
    const moveWorldZ = _moveRight.z * snap.moveX + _moveForward.z * snap.moveY;
    const isMoving = Math.hypot(moveWorldX, moveWorldZ) > 0.05;

    let nextYaw = bodyYaw;
    if (!snap.freeLookActive) {
      let yawErr = camYaw - nextYaw;
      while (yawErr > Math.PI) yawErr -= Math.PI * 2;
      while (yawErr < -Math.PI) yawErr += Math.PI * 2;
      const alignRate = isMoving ? 10.5 : 7.5;
      nextYaw += yawErr * (1 - Math.exp(-alignRate * dt));
    }

    const rightHandPose = fighter.armController.rightWeapon
      ? 'grip'
      : snap.weaponManipActive || snap.thrustActive || snap.defendHeld || snap.dualHandActive
        ? 'fist'
        : 'relaxed';
    const leftHandPose = fighter.armController.leftWeapon
      ? 'grip'
      : snap.leftManipActive || snap.leftThrustActive || snap.defendHeld || snap.dualHandActive
        ? 'fist'
        : 'relaxed';

    return {
      nextBodyYaw: nextYaw,
      intent: {
        moveX: Math.abs(moveWorldX) < 1e-6 ? 0 : moveWorldX,
        moveZ: Math.abs(moveWorldZ) < 1e-6 ? 0 : moveWorldZ,
        facingYaw: nextYaw,
        jumpPressed: false,
        dodgePressed: false,
        arm: {
          aimYaw: nextYaw,
          aimPitch: 0,
          swingX: snap.swingX,
          swingY: snap.swingY,
          swingSpeed: snap.swingSpeed,
          weaponRoll: snap.weaponRoll,
          weaponPitchOffset: snap.weaponPitchOffset,
          weaponManipActive: snap.weaponManipActive,
          leftSwingX: snap.leftSwingX,
          leftSwingY: snap.leftSwingY,
          leftSwingSpeed: snap.leftSwingSpeed,
          leftWeaponRoll: snap.leftWeaponRoll,
          leftWeaponPitchOffset: snap.leftWeaponPitchOffset,
          leftManipActive: snap.leftManipActive,
          leftThrustActive: snap.leftThrustActive,
          leftHandPose,
          rightHandPose,
          dualHandActive: snap.dualHandActive,
          guardX: snap.guardX,
          guardY: snap.guardY,
          attackHeld: false,
          defendHeld: snap.defendHeld,
          thrustActive: snap.thrustActive,
          leftPunchActive: snap.leftThrustActive,
        },
      },
    };
  }

  private buildIntentFromRemotePacket(
    fighter: ActiveRagdoll,
    pkt: RemoteInputPacket | undefined,
    prevYaw: number,
  ): { intent: FighterControlIntent; nextYaw: number } {
    if (!pkt || fighter.isDead) {
      return {
        nextYaw: prevYaw,
        intent: {
          moveX: 0,
          moveZ: 0,
          facingYaw: prevYaw,
          jumpPressed: false,
          arm: {
            aimYaw: prevYaw,
            aimPitch: 0,
            swingX: 0,
            swingY: 0,
            attackHeld: false,
            defendHeld: false,
            thrustActive: false,
            leftPunchActive: false,
          },
        },
      };
    }

    const fwdX = -Math.sin(pkt.aimYaw);
    const fwdZ = -Math.cos(pkt.aimYaw);
    const rgtX = Math.cos(pkt.aimYaw);
    const rgtZ = -Math.sin(pkt.aimYaw);
    const moveWorldX = rgtX * pkt.moveX + fwdX * pkt.moveY;
    const moveWorldZ = rgtZ * pkt.moveX + fwdZ * pkt.moveY;
    const isUnarmed = !fighter.armController.rightWeapon && !fighter.armController.leftWeapon;

    return {
      nextYaw: pkt.aimYaw,
      intent: {
        moveX: moveWorldX,
        moveZ: moveWorldZ,
        facingYaw: pkt.aimYaw,
        jumpPressed: pkt.jumpJustPressed,
        dodgePressed: pkt.dodgeJustPressed,
        arm: {
          aimYaw: pkt.aimYaw,
          aimPitch: 0,
          swingX: pkt.swingX,
          swingY: pkt.swingY,
          swingSpeed: pkt.swingSpeed,
          weaponRoll: pkt.weaponRoll,
          weaponPitchOffset: pkt.weaponPitchOffset,
          weaponManipActive: pkt.swingSpeed > 0.04 || pkt.thrustActive || Math.abs(pkt.swingX) > 0.05 || Math.abs(pkt.swingY) > 0.05,
          leftSwingX: pkt.leftSwingX ?? 0,
          leftSwingY: pkt.leftSwingY ?? 0,
          leftThrustActive: Boolean(pkt.leftThrustActive),
          dualHandActive: Boolean(pkt.dualHandActive),
          rightHandPose: fighter.armController.rightWeapon ? 'grip' : isUnarmed ? 'fist' : 'relaxed',
          leftHandPose: fighter.armController.leftWeapon ? 'grip' : isUnarmed ? 'fist' : 'relaxed',
          attackHeld: false,
          defendHeld: pkt.defendHeld,
          thrustActive: pkt.thrustActive,
          leftPunchActive: Boolean(pkt.leftThrustActive),
        },
      },
    };
  }

  private stepSimulation(dt: number): void {
    if (this.isTitleShowcase) {
      this.physics.step(
        dt,
        (subDt) => {
          let i = 0;
          for (const f of this.fighters.values()) {
            const yaw = i === 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            f.updatePhysics(subDt, {
              moveX: 0,
              moveZ: 0,
              facingYaw: yaw,
              jumpPressed: false,
              arm: {
                aimYaw: yaw,
                aimPitch: 0,
                swingX: 0,
                swingY: 0,
                attackHeld: false,
                defendHeld: false,
                thrustActive: false,
                leftPunchActive: false,
              },
            });
            i++;
          }
        },
        (subDt) => {
          for (const w of this.weapons.values()) w.updateKinematics(subDt);
        },
      );
      return;
    }

    if (this.statusClearTimer > 0) {
      this.statusClearTimer -= dt;
      if (this.statusClearTimer <= 0) this.statusText = '';
    }

    // Multiplayer Client path: NO local Rapier simulation, send local input & emit HUD from snapshot
    if (this.mpRole === 'client') {
      this.arena?.update?.(dt);
      if (!this.spectatorActive && !this.matchEnded) {
        const snap = this.input.consumeSnapshot(dt);
        this.camRig.addInputDelta(snap.yawDelta, snap.pitchDelta);
        this.mpInputSendAccum += dt;
        if (this.mpInputSendAccum >= 1 / 30 && this.mpClientHooks && this.mpLocalPeerId) {
          this.mpInputSendAccum = 0;
          this.mpInputSeq++;
          this.mpClientHooks.onSendInput({
            peerId: this.mpLocalPeerId,
            seq: this.mpInputSeq,
            moveX: snap.moveX,
            moveY: snap.moveY,
            aimYaw: this.camRig.yaw,
            aimPitch: this.camRig.pitch,
            swingX: snap.swingX,
            swingY: snap.swingY,
            swingSpeed: snap.swingSpeed,
            weaponRoll: snap.weaponRoll,
            weaponPitchOffset: snap.weaponPitchOffset,
            defendHeld: snap.defendHeld,
            thrustActive: snap.thrustActive,
            dodgeJustPressed: snap.dodgeJustPressed,
            jumpJustPressed: snap.jumpJustPressed,
            leftSwingX: snap.leftSwingX,
            leftSwingY: snap.leftSwingY,
            leftThrustActive: snap.leftThrustActive,
            dualHandActive: snap.dualHandActive,
            activeUnarmedHand: snap.activeUnarmedHand,
          });
        }
      }
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.065) {
        this.hudEmitAccum = 0;
        this.emitHudSnapshot();
      }
      return;
    }

    if (!this.player && !this.spectatorActive) return;

    this.elapsedTime += dt;
    if (this.trainingStats) {
      this.trainingStats.sessionDurationSec = Math.floor(this.elapsedTime);
    }
    this.arena?.update?.(dt);

    for (const f of this.fighters.values()) {
      if (!f.isDead) {
        f.survivalTimeSec = this.elapsedTime;
      }
    }

    let playerIntent: FighterControlIntent | null = null;
    if (this.player && !this.spectatorActive) {
      const isPlayerUnarmed =
        !this.player.armController.leftWeapon && !this.player.armController.rightWeapon;
      this.input.setUnarmedMode(isPlayerUnarmed);

      const snap = this.input.consumeSnapshot(dt);
      this.camRig.addInputDelta(snap.yawDelta, snap.pitchDelta);
      this.lastFreeLookActive = snap.freeLookActive;
      this.lastActiveUnarmedHand = snap.activeUnarmedHand;
      this.lastDualHandActive = snap.dualHandActive;

      if (snap.jumpJustPressed) this.pendingJumpPress = true;
      if (snap.dodgeJustPressed) this.pendingDodgePress = true;
      if (this.playerWhooshCooldown > 0) {
        this.playerWhooshCooldown = Math.max(0, this.playerWhooshCooldown - dt);
      }

      const activeSwingSpeed = Math.max(snap.swingSpeed, snap.leftSwingSpeed);
      if (activeSwingSpeed >= 0.72 && this.playerWhooshCooldown <= 0 && !this.player.isDead) {
        this.audio.playWhoosh(5.6 + Math.min(3.8, activeSwingSpeed * 2.1));
        this.playerWhooshCooldown = 0.26;
      }

      if (snap.leftHandJustPressed && !this.player.isDead) {
        this.handleHandToggle('left');
      }
      if (snap.rightHandJustPressed && !this.player.isDead) {
        this.handleHandToggle('right');
      }
      if (snap.recoverJustPressed) {
        if (this.mode === 'free_training' || this.mode === 'training') {
          this.startMatch(this.activeLaunchConfig ?? this.mode);
          return;
        }
        if (!this.player.isDead) {
          const allW = Array.from(this.weapons.values());
          const nearest = this.player.armController.findNearestGrabbableWeapon(allW, 'right', 2.4);
          if (nearest) {
            this.combat.penetration.clearForWeapon(nearest.id);
            this.player.armController.releaseWeapon(this.physics, 'right');
            this.player.armController.grabWeapon(this.physics, nearest, 'right');
            this.setStatus(`Recovered ${nearest.spec.label}`, 1.5);
          }
        }
      }

      const built = this.buildIntentFromInput(
        this.player,
        snap,
        this.camRig.yaw,
        this.playerBodyYaw,
        dt,
      );
      this.playerBodyYaw = built.nextBodyYaw;
      playerIntent = built.intent;
    }

    // Remote connected peers on Host
    const remoteIntents = new Map<string, FighterControlIntent>();
    if (this.mpRole === 'host') {
      for (const [peerId, fighterId] of this.mpPeerToFighterId.entries()) {
        if (peerId === this.mpLocalPeerId) continue;
        const fighter = this.fighters.get(fighterId);
        if (!fighter) continue;
        const pkt = this.mpPeerInputs.get(peerId);
        const prevYaw = this.mpPeerBodyYaw.get(peerId) ?? fighter.getFacingYaw();
        const built = this.buildIntentFromRemotePacket(fighter, pkt, prevYaw);
        this.mpPeerBodyYaw.set(peerId, built.nextYaw);
        remoteIntents.set(fighterId, built.intent);
        if (pkt) {
          pkt.jumpJustPressed = false;
          pkt.dodgeJustPressed = false;
        }
      }
    }

    // AI fighters (team-aware + KotA zone objective)
    const allWeaponsArr = Array.from(this.weapons.values());
    const allFightersArr = Array.from(this.fighters.values());
    const aiIntents = new Map<string, FighterControlIntent>();
    const isKota = this.mode === 'king_of_arena';

    for (const [id, ai] of this.aiControllers.entries()) {
      const passive = this.mode === 'training' && this.trainingOpponentPaused;
      aiIntents.set(
        id,
        ai.update(dt, this.player, allWeaponsArr, this.physics, {
          allFighters: allFightersArr,
          kotaTargetPos: isKota ? _kotaCenter : null,
          kotaZoneOwnerTeam: this.kotaZoneOwnerTeam,
          kotaZoneRadius: this.arena?.kotaZoneRadius ?? 4.2,
          passive,
        }),
      );
    }

    this.physics.step(
      dt,
      (subDt) => {
        if (this.player && playerIntent) {
          playerIntent.jumpPressed = this.pendingJumpPress;
          playerIntent.dodgePressed = this.pendingDodgePress;
          this.player.updatePhysics(subDt, playerIntent);
          this.pendingJumpPress = false;
          this.pendingDodgePress = false;
        } else if (this.player) {
          // Dead player body settles with ragdoll physics
          this.player.updatePhysics(subDt, {
            moveX: 0,
            moveZ: 0,
            facingYaw: this.playerBodyYaw,
            jumpPressed: false,
            arm: {
              aimYaw: this.playerBodyYaw,
              aimPitch: 0,
              swingX: 0,
              swingY: 0,
              attackHeld: false,
              defendHeld: false,
              thrustActive: false,
              leftPunchActive: false,
            },
          });
        }
        for (const [fId, intent] of remoteIntents.entries()) {
          const f = this.fighters.get(fId);
          f?.updatePhysics(subDt, intent);
        }
        for (const [id, ai] of this.aiControllers.entries()) {
          const intent = aiIntents.get(id);
          if (intent) ai.fighter.updatePhysics(subDt, intent);
        }
        this.arena?.updatePhysics?.(subDt);
      },
      (subDt) => {
        for (const w of this.weapons.values()) w.updateKinematics(subDt);
        this.combat.step(
          subDt,
          this.fighters,
          this.weapons,
          this.arena?.dummies ?? [],
        );
      },
    );

    for (const f of this.fighters.values()) {
      f.updateVisualFlash(dt);
    }

    this.replayRecorder.captureTick(
      dt,
      this.elapsedTime,
      this.fighters.values(),
      this.weapons.values(),
    );

    if (isKota) {
      this.stepKotaZone(dt);
    }

    this.evaluateGameModeRules(dt);

    if (this.mpRole === 'host' && this.mpHostHooks) {
      this.mpSnapshotSendAccum += dt;
      if (this.mpSnapshotSendAccum >= 1 / 24) {
        this.mpSnapshotSendAccum = 0;
        this.mpSnapshotTick++;
        this.mpHostHooks.onSendWorldSnapshot(this.buildRemoteWorldSnapshot());
      }
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.065) {
      this.hudEmitAccum = 0;
      this.emitHudSnapshot();
    }
  }

  private stepKotaZone(dt: number): void {
    const zoneRadius = this.arena?.kotaZoneRadius ?? 4.2;
    const teamsInside = new Set<number>();

    for (const f of this.fighters.values()) {
      if (f.isDead) continue;
      f.getPosition(_playerPos);
      const dist = Math.hypot(_playerPos.x, _playerPos.z);
      if (dist <= zoneRadius) {
        teamsInside.add(f.teamId);
      }
    }

    if (teamsInside.size === 0) {
      this.kotaZoneOwnerTeam = null;
      this.kotaContested = false;
    } else if (teamsInside.size > 1) {
      this.kotaZoneOwnerTeam = null;
      this.kotaContested = true;
    } else {
      const [ownerTeam] = Array.from(teamsInside);
      this.kotaZoneOwnerTeam = ownerTeam;
      this.kotaContested = false;
      this.kotaScores[ownerTeam] = (this.kotaScores[ownerTeam] ?? 0) + dt * 5.0;
    }

    this.arena?.setKotaZoneState(this.kotaZoneOwnerTeam, this.kotaContested);
  }

  private buildRemoteWorldSnapshot(): RemoteWorldSnapshot {
    const fighterToPeer = new Map<string, string>();
    for (const [peerId, fId] of this.mpPeerToFighterId.entries()) {
      fighterToPeer.set(fId, peerId);
    }

    const fighters: RemoteFighterTransform[] = [];
    for (const f of this.fighters.values()) {
      const segments: RemoteFighterTransform['segments'] = [];
      for (const partId of BODY_PART_ORDER) {
        const b = f.bodies[partId];
        const p = b.translation();
        const q = b.rotation();
        segments.push([
          Number(p.x.toFixed(3)),
          Number(p.y.toFixed(3)),
          Number(p.z.toFixed(3)),
          Number(q.x.toFixed(4)),
          Number(q.y.toFixed(4)),
          Number(q.z.toFixed(4)),
          Number(q.w.toFixed(4)),
        ]);
      }
      fighters.push({
        id: f.id,
        peerId: fighterToPeer.get(f.id),
        name: f.name,
        teamId: f.teamId,
        health: Math.round(f.health),
        maxHealth: f.maxHealth,
        stamina: Math.round(f.stamina),
        balance: Math.round(f.balance * 100),
        isDead: f.isDead,
        isKnockedDown: f.isKnockedDown,
        kills: f.kills,
        rightWeapon: f.armController.rightWeapon?.type ?? null,
        leftWeapon: f.armController.leftWeapon?.type ?? null,
        segments,
      });
    }

    const weapons = Array.from(this.weapons.values()).map((w) => {
      const p = w.body.translation();
      const q = w.body.rotation();
      return {
        id: w.id,
        type: w.type,
        p: [Number(p.x.toFixed(3)), Number(p.y.toFixed(3)), Number(p.z.toFixed(3))] as [number, number, number],
        q: [Number(q.x.toFixed(4)), Number(q.y.toFixed(4)), Number(q.z.toFixed(4)), Number(q.w.toFixed(4))] as [number, number, number, number],
        ownerId: w.ownerId,
      };
    });

    return {
      tick: this.mpSnapshotTick,
      elapsedTime: Number(this.elapsedTime.toFixed(2)),
      teamAScore: Math.round(this.kotaScores[0] ?? 0),
      teamBScore: Math.round(this.kotaScores[1] ?? 0),
      kotaOwnerTeam: this.kotaZoneOwnerTeam,
      kotaContested: this.kotaContested,
      kotaScores: { ...this.kotaScores },
      statusText: this.statusText || null,
      fighters,
      weapons,
    };
  }

  private handleHandToggle(side: HandSide): void {
    if (!this.player) return;
    const held =
      side === 'left' ? this.player.armController.leftWeapon : this.player.armController.rightWeapon;

    if (held) {
      const fwd = this.player.getForwardDir();
      const dropImpulse = held.isEmbedded
        ? undefined
        : fwd.multiplyScalar(1.35).add(new THREE.Vector3(0, 0.7, 0));
      this.player.armController.releaseWeapon(this.physics, side, dropImpulse);
      if (side === 'right') this.playerSelectedRightWeapon = null;
      else this.playerSelectedLeftWeapon = null;
      this.setStatus(
        held.isEmbedded ? `Left ${held.spec.label} embedded` : `Dropped ${held.spec.label}`,
        1.2,
      );
      return;
    }

    const allW = Array.from(this.weapons.values());
    const nearest = this.player.armController.findNearestGrabbableWeapon(allW, side, 1.65);
    if (nearest) {
      this.combat.penetration.clearForWeapon(nearest.id);
      this.player.armController.grabWeapon(this.physics, nearest, side);
      if (side === 'right') this.playerSelectedRightWeapon = nearest.type;
      else this.playerSelectedLeftWeapon = nearest.type;
      this.setStatus(`Equipped ${nearest.spec.label}`, 1.2);
    } else {
      this.setStatus('Approach a weapon or shield to pick up', 0.9);
    }
  }

  private evaluateGameModeRules(dt: number): void {
    if (this.matchEnded) return;

    if (this.mode === 'free_training') {
      if (this.player && this.player.isDead) {
        this.player.health = this.player.maxHealth;
        this.player.isDead = false;
        this.player.isKnockedDown = false;
        this.player.balance = 1;
      }
      return;
    }

    if (this.mode === 'training') {
      if (this.player && this.player.isDead) {
        this.player.health = this.player.maxHealth;
        this.player.isDead = false;
        this.player.isKnockedDown = false;
        this.player.balance = 1;
        this.setStatus('Training Revival', 1.8);
        return;
      }
      const opponents = Array.from(this.fighters.values()).filter((f) => !f.isPlayer);
      if (opponents.every((o) => o.isDead)) {
        this.waveSpawnTimer += dt;
        if (this.waveSpawnTimer >= 2.2) {
          this.waveSpawnTimer = 0;
          this.spawnTrainingSparringOpponent(this.activeLaunchConfig?.aiDifficulty ?? 'normal');
        }
      }
      return;
    }

    if (this.mode === 'survival' && this.player) {
      if (this.player.isDead) {
        this.finishMatch(false, 'You fell in combat.');
        return;
      }
      const opponents = Array.from(this.fighters.values()).filter((f) => !f.isPlayer);
      if (opponents.every((o) => o.isDead)) {
        if (this.waveSpawnTimer === 0) {
          this.kills++;
          this.score += 150 * this.wave;
          this.player.health = Math.min(this.player.maxHealth, this.player.health + 22);
          this.setStatus(`Wave ${this.wave} Cleared! Next challenger approaching...`, 2.4);
          this.audio.playHorn(true);
        }
        this.waveSpawnTimer += dt;
        if (this.waveSpawnTimer >= 2.4) {
          this.waveSpawnTimer = 0;
          for (const o of opponents) {
            for (const body of Object.values(o.bodies)) {
              this.combat.penetration.clearForTargetBody(body.handle);
            }
            this.aiControllers.delete(o.id);
            o.dispose();
            this.fighters.delete(o.id);
          }
          this.wave++;
          const rules = createModeRules('survival');
          const nextOpp = rules.getSurvivalWaveOpponent(this.wave);
          this.spawnOpponent(nextOpp, 1);
        }
      }
      return;
    }

    // Multi-fighter modes: team_battle, ffa, king_of_arena, duel, tournament, arena
    const allFighters = Array.from(this.fighters.values());
    const living = allFighters.filter((f) => !f.isDead);
    const livingTeams = new Set(living.map((f) => f.teamId));

    // Auto-enter non-physical Spectator Mode if local player died while battle continues
    if (this.player && this.player.isDead && !this.spectatorActive && livingTeams.size > 1) {
      this.setSpectatorMode(true);
      this.setStatus('Fallen — Spectating remaining combatants', 2.6);
    }

    if (this.mode === 'king_of_arena') {
      const s0 = Math.round(this.kotaScores[0] ?? 0);
      const s1 = Math.round(this.kotaScores[1] ?? 0);
      const limitReached = s0 >= this.kotaScoreLimit || s1 >= this.kotaScoreLimit;
      const timeExpired = this.elapsedTime >= this.kotaDurationSec;
      const teamEliminated = livingTeams.size <= 1 && allFighters.length >= 2;

      if (limitReached || timeExpired || teamEliminated) {
        let winnerTeamId: number | null = null;
        if (teamEliminated && living.length > 0) {
          winnerTeamId = living[0].teamId;
        } else if (s0 !== s1) {
          winnerTeamId = s0 > s1 ? 0 : 1;
        }
        const playerTeam = this.player?.teamId ?? 0;
        const victory = winnerTeamId === playerTeam;
        const reason =
          winnerTeamId === null
            ? 'Draw — Capture points tied!'
            : winnerTeamId === 0
              ? `Team A claims the Arena (${s0} – ${s1})!`
              : `Team B claims the Arena (${s1} – ${s0})!`;
        this.finishMatch(victory, reason, winnerTeamId);
      }
      return;
    }

    if (this.mode === 'ffa') {
      if (living.length <= 1) {
        if (this.matchFinishCountdown < 0) {
          this.matchFinishCountdown = this.spectatorActive ? 1.1 : 0.1;
        } else {
          this.matchFinishCountdown -= dt;
        }
        if (this.matchFinishCountdown <= 0) {
          const champ = living[0] ?? null;
          const victory = Boolean(champ && this.player && champ.id === this.player.id);
          const reason = champ
            ? `${champ.name} stands last alive in Free-For-All!`
            : 'Mutual annihilation in the Arena!';
          this.finishMatch(victory, reason, champ?.teamId ?? null);
        }
      }
      return;
    }

    // Team Battle / Duel / Tournament / Arena
    if (livingTeams.size <= 1) {
      // Wait briefly if player died and just transitioned to spectator or last kill settled
      const hasAi = allFighters.some((f) => !f.isPlayer);
      if (!hasAi && this.mpRole === 'none') return;

      if (this.matchFinishCountdown < 0) {
        this.matchFinishCountdown = 0.35;
      } else {
        this.matchFinishCountdown -= dt;
      }
      if (this.matchFinishCountdown <= 0) {
        const winnerTeamId = living[0]?.teamId ?? null;
        const playerTeam = this.player?.teamId ?? 0;
        const victory = winnerTeamId === playerTeam;
        let reason = 'Match Complete';
        if (this.mode === 'duel' || this.mode === 'tournament') {
          reason = victory
            ? 'Your opponent has fallen. Honor is yours!'
            : 'You fell in single combat.';
        } else if (this.mode === 'team_battle') {
          reason =
            winnerTeamId === 0
              ? 'Team A Victory!'
              : winnerTeamId === 1
                ? 'Team B Victory!'
                : 'Mutual defeat!';
        } else {
          reason = victory
            ? 'You stand victorious in the Grand Melee!'
            : 'You fell in combat.';
        }
        this.finishMatch(victory, reason, winnerTeamId);
      }
    }
  }

  private computeRankings(): FighterMatchRanking[] {
    const list = Array.from(this.fighters.values());
    list.sort((a, b) => {
      if (a.isDead !== b.isDead) return a.isDead ? 1 : -1;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (Math.abs(b.damageDealt - a.damageDealt) > 1) return b.damageDealt - a.damageDealt;
      return b.survivalTimeSec - a.survivalTimeSec;
    });
    return list.map((f, idx) => ({
      id: f.id,
      name: f.name,
      teamId: f.teamId,
      rank: idx + 1,
      kills: f.kills,
      damageDealt: Math.round(f.damageDealt),
      alive: !f.isDead,
      survivalTimeSec: Math.round(f.survivalTimeSec),
      isPlayer: f.isPlayer,
    }));
  }

  private finishMatch(
    victory: boolean,
    reason: string,
    winnerTeamId: number | null = victory ? 0 : 1,
  ): void {
    if (this.matchEnded) return;
    this.matchEnded = true;
    this.input.setEnabled(false);

    this.replayRecorder.recordEvent({
      type: 'round_end',
      label: reason,
      position: { x: 0, y: 1, z: 0 },
    });
    const finalized = this.replayRecorder.finalize();
    if (finalized) {
      this.lastRecordedReplay = finalized;
    }

    const rankings = this.computeRankings();
    const playerKills = this.player?.kills ?? this.kills;
    const totalKills = this.mode === 'arena' || this.mode === 'survival'
      ? Math.max(playerKills, this.kills || Array.from(this.fighters.values()).filter((f) => !f.isPlayer && f.isDead).length)
      : playerKills;

    const teamAScore =
      this.mode === 'king_of_arena'
        ? Math.round(this.kotaScores[0] ?? 0)
        : Array.from(this.fighters.values()).filter((f) => f.teamId === 0 && !f.isDead).length;
    const teamBScore =
      this.mode === 'king_of_arena'
        ? Math.round(this.kotaScores[1] ?? 0)
        : Array.from(this.fighters.values()).filter((f) => f.teamId === 1 && !f.isDead).length;

    const finalScore =
      this.score ||
      totalKills * 250 + Math.round((this.player?.health ?? 0) * 3) + Math.round(this.combat.playerDamageDealt);

    this.audio.playHorn(victory);
    this.emitHudSnapshot();

    if (this.mpRole === 'host' && this.mpHostHooks) {
      const winnerPeerEntry = Array.from(this.mpPeerToFighterId.entries()).find(([, fId]) => {
        const f = this.fighters.get(fId);
        return f && !f.isDead && (winnerTeamId === null || f.teamId === winnerTeamId);
      });
      this.mpHostHooks.onHostMatchEnded({
        winnerTeamId,
        winnerPeerId: winnerPeerEntry?.[0] ?? null,
        reason,
        teamAScore,
        teamBScore,
        durationSec: Math.round(this.elapsedTime),
        rankings: rankings.map(({ id, name, teamId, rank, kills, damageDealt, alive, survivalTimeSec }) => ({
          id,
          name,
          teamId,
          rank,
          kills,
          damageDealt,
          alive,
          survivalTimeSec,
        })),
      });
    }

    this.eventBus.emit('matchEnded', {
      victory,
      mode: this.mode,
      arena: this.activeArenaId,
      score: finalScore,
      kills: totalKills,
      wave: this.wave,
      durationSec: Math.round(this.elapsedTime),
      damageDealt: Math.round(this.combat.playerDamageDealt),
      parries: this.combat.playerParries,
      disarms: this.combat.playerDisarms,
      reason,
      teamAScore,
      teamBScore,
      winnerTeamId,
      rankings,
      hasReplay: Boolean(this.lastRecordedReplay),
      isMultiplayer: this.mpRole !== 'none',
      tournamentMatchId: this.activeLaunchConfig?.tournamentMatchId,
    });
  }

  private emitHudSnapshot(): void {
    const isClient = this.mpRole === 'client';
    const allFighterStates: FighterHudState[] = isClient
      ? Array.from(this.mpRemoteFighters.values()).map((p) => p.hud)
      : Array.from(this.fighters.values()).map((f) => f.getHudState());

    const localFighterState: FighterHudState | undefined = isClient
      ? Array.from(this.mpRemoteFighters.values()).find((p) => {
          const rf = this.mpRemoteLastSnapshot?.fighters.find((f) => f.id === p.id);
          return rf?.peerId === this.mpLocalPeerId;
        })?.hud ?? allFighterStates[0]
      : this.player?.getHudState() ?? allFighterStates[0];

    if (!localFighterState) return;

    let nearWeapon: WeaponType | null = null;
    if (!isClient && this.player && !this.player.isDead) {
      const allW = Array.from(this.weapons.values());
      const nearW =
        (!this.player.armController.rightWeapon
          ? this.player.armController.findNearestGrabbableWeapon(allW, 'right', 1.65)
          : null) ??
        (!this.player.armController.leftWeapon
          ? this.player.armController.findNearestGrabbableWeapon(allW, 'left', 1.65)
          : null);
      nearWeapon = nearW?.type ?? null;
    }

    const opponents = allFighterStates.filter((f) => f.id !== localFighterState.id);
    const teamAAlive = allFighterStates.filter((f) => f.teamId === 0 && !f.isDead).length;
    const teamBAlive = allFighterStates.filter((f) => f.teamId === 1 && !f.isDead).length;
    const ffaAliveCount = allFighterStates.filter((f) => !f.isDead).length;

    const specTargets = this.getSpectatorTargets();
    const currentSpecTarget = specTargets.find((t) => t.id === this.spectatorTargetId) ?? null;

    const snapshot: MatchHudSnapshot = {
      mode: this.mode,
      arena: this.activeArenaId,
      wave: this.wave,
      score: this.score,
      kills: localFighterState.kills ?? this.kills,
      elapsedTime: this.elapsedTime,
      statusText: this.statusText || null,
      player: localFighterState,
      opponents,
      allFighters: allFighterStates,
      teamAScore: Math.round(this.kotaScores[0] ?? teamAAlive),
      teamBScore: Math.round(this.kotaScores[1] ?? teamBAlive),
      teamAAlive,
      teamBAlive,
      ffaAliveCount,
      ffaTotalCount: allFighterStates.length,
      kotaZoneOwnerTeam: this.kotaZoneOwnerTeam,
      kotaContested: this.kotaContested,
      kotaScores: { ...this.kotaScores },
      kotaTargetScore: this.kotaScoreLimit,
      kotaTimeRemainingSec: Math.max(0, Math.round(this.kotaDurationSec - this.elapsedTime)),
      spectator: this.spectatorActive
        ? {
            active: true,
            cameraMode: this.spectatorCameraMode,
            targetFighterId: this.spectatorTargetId,
            targetName: currentSpecTarget?.name ?? null,
            availableTargets: specTargets,
          }
        : null,
      nearbyWeapon: nearWeapon,
      freeLookActive: this.lastFreeLookActive,
      activeUnarmedHand: this.lastActiveUnarmedHand,
      dualHandActive: this.lastDualHandActive,
      embeddedWeaponCount: this.combat.penetration.getActiveCount(),
      trainingStats: this.trainingStats ? { ...this.trainingStats } : null,
      isMultiplayer: this.mpRole !== 'none',
      networkPingMs: this.mpPingMs,
      fps: this.perf.fps,
      physicsMs: Number(this.physics.lastStepDurationMs.toFixed(2)),
      bodyCount: this.physics.getActiveBodyCount(),
    };
    this.eventBus.emit('hudUpdate', snapshot);
  }

  private onResize = (): void => {
    const w = this.mountEl.clientWidth || window.innerWidth;
    const h = this.mountEl.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    this.clearMatchEntities();
    this.input.dispose();
    this.particles?.dispose();
    this.physics?.dispose();
    this.audio.dispose();
    this.eventBus.clear();
    this.renderer?.dispose();
  }
}

export function getNearbyWeaponPositionHint(w: WeaponInstance): THREE.Vector3 {
  const p = w.body.translation();
  return _wpPos.set(p.x, p.y, p.z);
}
