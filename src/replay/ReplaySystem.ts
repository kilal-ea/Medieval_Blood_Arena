import * as THREE from 'three';
import { BODY_PART_ORDER } from '../humanoid/AnatomySpec';
import {
  createSegmentMesh,
  type FighterAppearance,
} from '../humanoid/HumanoidMeshes';
import {
  buildFlailPartMeshes,
  buildWeaponMesh,
  type FlailPartMeshes,
} from '../weapons/WeaponFactory';
import type { ActiveRagdoll } from '../humanoid/ActiveRagdoll';
import type { WeaponInstance } from '../weapons/WeaponInstance';
import type {
  ArenaId,
  CombatEvent,
  GameModeId,
  ReplayEventMarker,
  ReplayPlaybackState,
  ReplaySpeed,
  SpectatorCameraMode,
  WeaponType,
} from '../core/types';
import type { ThirdPersonCamera, SpectatorFreeInput } from '../camera/ThirdPersonCamera';

export interface ReplayFighterMeta {
  id: string;
  name: string;
  teamId: number;
  appearance: FighterAppearance;
}

export interface ReplayWeaponMeta {
  id: string;
  type: WeaponType;
  colorHex?: number;
  hasFlailParts: boolean;
}

export interface ReplayTransformSample {
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export interface ReplayFighterFrame {
  id: string;
  alive: boolean;
  parts: ReplayTransformSample[];
}

export interface ReplayWeaponFrame {
  id: string;
  transform: ReplayTransformSample;
  extraParts?: ReplayTransformSample[];
}

export interface ReplayFrame {
  time: number;
  fighters: ReplayFighterFrame[];
  weapons: ReplayWeaponFrame[];
}

export interface RecordedReplay {
  id: string;
  mode: GameModeId;
  arena: ArenaId;
  createdAt: number;
  duration: number;
  fighters: ReplayFighterMeta[];
  weapons: Record<string, ReplayWeaponMeta>;
  frames: ReplayFrame[];
  events: ReplayEventMarker[];
}

const MAX_REPLAY_FRAMES = 2200; // ~91s at 24 Hz
const SAMPLE_INTERVAL_SEC = 1 / 24;

export class ReplayRecorder {
  private active = false;
  private accum = 0;
  private duration = 0;
  private mode: GameModeId = 'duel';
  private arena: ArenaId = 'gladiator';
  private fightersMeta = new Map<string, ReplayFighterMeta>();
  private weaponsMeta: Record<string, ReplayWeaponMeta> = {};
  private frames: ReplayFrame[] = [];
  private events: ReplayEventMarker[] = [];

  public start(mode: GameModeId, arena: ArenaId): void {
    this.active = true;
    this.accum = SAMPLE_INTERVAL_SEC; // capture initial frame immediately
    this.duration = 0;
    this.mode = mode;
    this.arena = arena;
    this.fightersMeta.clear();
    this.weaponsMeta = {};
    this.frames = [];
    this.events = [];
  }

  public stop(): void {
    this.active = false;
  }

  public recordEvent(ev: CombatEvent | { type: 'round_end'; label: string; position: { x: number; y: number; z: number } }): void {
    if (!this.active) return;
    let label = '';
    if (ev.type === 'round_end') {
      label = ev.label;
    } else {
      const attackerName = this.fightersMeta.get(ev.attackerId)?.name ?? 'Fighter';
      const defenderName = this.fightersMeta.get(ev.defenderId)?.name ?? 'Opponent';
      switch (ev.type) {
        case 'death':
          label = `${attackerName} slew ${defenderName}`;
          break;
        case 'disarm':
          label = `${attackerName} disarmed ${defenderName}`;
          break;
        case 'knockdown':
          label = `${defenderName} knocked down`;
          break;
        case 'parry':
          label = `${defenderName} parried`;
          break;
        case 'shield_block':
          label = `${defenderName} blocked`;
          break;
        case 'hit':
        default:
          label = `${attackerName} hit (${Math.round(ev.damage)})`;
          break;
      }
    }
    this.events.push({
      id: `rev_${this.events.length}_${Math.round(this.duration * 100)}`,
      time: Number(this.duration.toFixed(2)),
      type: ev.type,
      label,
      position: { ...ev.position },
    });
  }

  public captureTick(
    dt: number,
    elapsedTime: number,
    fighters: Iterable<ActiveRagdoll>,
    weapons: Iterable<WeaponInstance>,
  ): void {
    if (!this.active) return;
    this.duration = elapsedTime;
    this.accum += dt;
    if (this.accum < SAMPLE_INTERVAL_SEC) return;
    this.accum -= SAMPLE_INTERVAL_SEC;

    const fighterFrames: ReplayFighterFrame[] = [];
    for (const f of fighters) {
      if (!this.fightersMeta.has(f.id)) {
        this.fightersMeta.set(f.id, {
          id: f.id,
          name: f.name,
          teamId: f.teamId,
          appearance: { ...f.appearance },
        });
      }
      const parts: ReplayTransformSample[] = [];
      for (const partId of BODY_PART_ORDER) {
        const body = f.bodies[partId];
        const p = body.translation();
        const q = body.rotation();
        parts.push({
          px: p.x,
          py: p.y,
          pz: p.z,
          qx: q.x,
          qy: q.y,
          qz: q.z,
          qw: q.w,
        });
      }
      fighterFrames.push({
        id: f.id,
        alive: !f.isDead,
        parts,
      });
    }

    const weaponFrames: ReplayWeaponFrame[] = [];
    for (const w of weapons) {
      if (!this.weaponsMeta[w.id]) {
        this.weaponsMeta[w.id] = {
          id: w.id,
          type: w.type,
          colorHex: w.heraldryColor,
          hasFlailParts: w.extraBodies.length > 0,
        };
      }
      const wp = w.body.translation();
      const wq = w.body.rotation();
      const wf: ReplayWeaponFrame = {
        id: w.id,
        transform: {
          px: wp.x,
          py: wp.y,
          pz: wp.z,
          qx: wq.x,
          qy: wq.y,
          qz: wq.z,
          qw: wq.w,
        },
      };
      if (w.extraBodies.length > 0) {
        wf.extraParts = w.extraBodies.map((eb) => {
          const ep = eb.translation();
          const eq = eb.rotation();
          return {
            px: ep.x,
            py: ep.y,
            pz: ep.z,
            qx: eq.x,
            qy: eq.y,
            qz: eq.z,
            qw: eq.w,
          };
        });
      }
      weaponFrames.push(wf);
    }

    this.frames.push({
      time: elapsedTime,
      fighters: fighterFrames,
      weapons: weaponFrames,
    });

    if (this.frames.length > MAX_REPLAY_FRAMES) {
      const removed = this.frames.shift();
      const minTime = removed ? this.frames[0]?.time ?? 0 : 0;
      this.events = this.events.filter((e) => e.time >= minTime);
    }
  }

  public finalize(): RecordedReplay | null {
    this.active = false;
    if (this.frames.length < 2) return null;
    const lastTime = this.frames[this.frames.length - 1].time;
    const firstTime = this.frames[0].time;
    return {
      id: `replay_${Date.now()}`,
      mode: this.mode,
      arena: this.arena,
      createdAt: Date.now(),
      duration: Math.max(0.1, lastTime - firstTime),
      fighters: Array.from(this.fightersMeta.values()),
      weapons: { ...this.weaponsMeta },
      frames: this.frames,
      events: this.events,
    };
  }
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _targetFocus = new THREE.Vector3();

function applyInterpolatedTransform(
  obj: THREE.Object3D,
  a: ReplayTransformSample,
  b: ReplayTransformSample | undefined,
  alpha: number,
): void {
  if (!b || alpha <= 0.0001) {
    obj.position.set(a.px, a.py, a.pz);
    obj.quaternion.set(a.qx, a.qy, a.qz, a.qw);
    return;
  }
  _pA.set(a.px, a.py, a.pz);
  _pB.set(b.px, b.py, b.pz);
  obj.position.lerpVectors(_pA, _pB, alpha);

  _qA.set(a.qx, a.qy, a.qz, a.qw);
  _qB.set(b.qx, b.qy, b.qz, b.qw);
  obj.quaternion.slerpQuaternions(_qA, _qB, alpha);
}

/**
 * Pure visual Three.js replay player — creates ZERO Rapier physics bodies or colliders.
 */
export class ReplayPlayer {
  private root = new THREE.Group();
  private fighterPartMeshes = new Map<string, THREE.Group[]>();
  private weaponMeshes = new Map<
    string,
    { main: THREE.Group; flailParts?: FlailPartMeshes }
  >();

  public playing = true;
  public currentTime = 0;
  public speed: ReplaySpeed = 1;
  public cameraMode: SpectatorCameraMode = 'follow';
  public targetFighterId: string | null = null;
  private readonly startOffset: number;

  constructor(
    private readonly scene: THREE.Scene,
    public readonly replay: RecordedReplay,
  ) {
    this.root.name = 'replay_visual_root';
    this.scene.add(this.root);
    this.startOffset = replay.frames[0]?.time ?? 0;

    for (const f of replay.fighters) {
      const parts: THREE.Group[] = [];
      for (const partId of BODY_PART_ORDER) {
        const seg = createSegmentMesh(partId, f.appearance);
        this.root.add(seg.group);
        parts.push(seg.group);
      }
      this.fighterPartMeshes.set(f.id, parts);
    }

    for (const w of Object.values(replay.weapons)) {
      const main = buildWeaponMesh(w.type, w.colorHex);
      this.root.add(main);
      let flailParts: FlailPartMeshes | undefined;
      if (w.hasFlailParts) {
        flailParts = buildFlailPartMeshes();
        for (const l of flailParts.links) this.root.add(l);
        this.root.add(flailParts.head);
      }
      this.weaponMeshes.set(w.id, { main, flailParts });
    }

    this.targetFighterId = replay.fighters[0]?.id ?? null;
    this.applyFrameAtTime(0);
  }

  public play(): void {
    if (this.currentTime >= this.replay.duration) {
      this.currentTime = 0;
    }
    this.playing = true;
  }

  public pause(): void {
    this.playing = false;
  }

  public togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  public restart(): void {
    this.currentTime = 0;
    this.playing = true;
    this.applyFrameAtTime(0);
  }

  public seek(timeSec: number): void {
    this.currentTime = THREE.MathUtils.clamp(timeSec, 0, this.replay.duration);
    this.applyFrameAtTime(this.currentTime);
  }

  public seekToEvent(eventId: string): void {
    const ev = this.replay.events.find((e) => e.id === eventId);
    if (!ev) return;
    this.seek(Math.max(0, ev.time - this.startOffset - 0.35));
  }

  public setSpeed(speed: ReplaySpeed): void {
    this.speed = speed;
  }

  public setCameraMode(mode: SpectatorCameraMode, camRig?: ThirdPersonCamera): void {
    if (mode === 'free' && this.cameraMode !== 'free') {
      camRig?.syncFreeFromCurrent();
    }
    this.cameraMode = mode;
  }

  public setTargetFighter(id: string | null): void {
    this.targetFighterId = id;
  }

  public cycleTarget(dir: 1 | -1): void {
    if (this.replay.fighters.length === 0) return;
    const idx = this.replay.fighters.findIndex((f) => f.id === this.targetFighterId);
    const nextIdx =
      idx < 0
        ? 0
        : (idx + dir + this.replay.fighters.length) % this.replay.fighters.length;
    this.targetFighterId = this.replay.fighters[nextIdx].id;
  }

  public update(
    dt: number,
    camRig: ThirdPersonCamera,
    freeInput: SpectatorFreeInput,
  ): void {
    if (this.playing) {
      this.currentTime += dt * this.speed;
      if (this.currentTime >= this.replay.duration) {
        this.currentTime = this.replay.duration;
        this.playing = false;
      }
    }

    this.applyFrameAtTime(this.currentTime);

    let focusPos: THREE.Vector3 | null = null;
    if (this.targetFighterId) {
      const parts = this.fighterPartMeshes.get(this.targetFighterId);
      if (parts && parts[0]) {
        _targetFocus.copy(parts[0].position);
        focusPos = _targetFocus;
      }
    }
    camRig.updateSpectator(dt, this.cameraMode, focusPos, freeInput);
  }

  private applyFrameAtTime(relTime: number): void {
    const frames = this.replay.frames;
    if (frames.length === 0) return;
    const absTime = this.startOffset + relTime;

    // Binary search bracketing frames
    let lo = 0;
    let hi = frames.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].time <= absTime) lo = mid;
      else hi = mid;
    }

    const fA = frames[lo];
    const fB = frames[hi];
    const span = Math.max(1e-5, fB.time - fA.time);
    const alpha = lo === hi ? 0 : THREE.MathUtils.clamp((absTime - fA.time) / span, 0, 1);

    const fBMap = new Map<string, ReplayFighterFrame>();
    for (const fb of fB.fighters) fBMap.set(fb.id, fb);

    for (const fa of fA.fighters) {
      const meshes = this.fighterPartMeshes.get(fa.id);
      if (!meshes) continue;
      const fb = fBMap.get(fa.id);
      for (let i = 0; i < meshes.length; i++) {
        const sampA = fa.parts[i];
        if (!sampA) continue;
        applyInterpolatedTransform(meshes[i], sampA, fb?.parts[i], alpha);
      }
    }

    const wBMap = new Map<string, ReplayWeaponFrame>();
    for (const wb of fB.weapons) wBMap.set(wb.id, wb);

    for (const wa of fA.weapons) {
      const vis = this.weaponMeshes.get(wa.id);
      if (!vis) continue;
      const wb = wBMap.get(wa.id);
      applyInterpolatedTransform(vis.main, wa.transform, wb?.transform, alpha);

      if (vis.flailParts && wa.extraParts) {
        const links = vis.flailParts.links;
        for (let i = 0; i < links.length; i++) {
          const ea = wa.extraParts[i];
          if (ea) applyInterpolatedTransform(links[i], ea, wb?.extraParts?.[i], alpha);
        }
        const headA = wa.extraParts[links.length];
        if (headA) {
          applyInterpolatedTransform(
            vis.flailParts.head,
            headA,
            wb?.extraParts?.[links.length],
            alpha,
          );
        }
      }
    }
  }

  public getPlaybackState(): ReplayPlaybackState {
    return {
      active: true,
      playing: this.playing,
      currentTime: Number(this.currentTime.toFixed(2)),
      duration: Number(this.replay.duration.toFixed(2)),
      speed: this.speed,
      cameraMode: this.cameraMode,
      targetFighterId: this.targetFighterId,
      events: this.replay.events.map((e) => ({
        ...e,
        time: Math.max(0, Number((e.time - this.startOffset).toFixed(2))),
      })),
      fighters: this.replay.fighters.map((f) => ({
        id: f.id,
        name: f.name,
        teamId: f.teamId,
      })),
    };
  }

  public dispose(): void {
    this.scene.remove(this.root);
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) m.dispose();
        } else {
          obj.material?.dispose();
        }
      }
    });
    this.fighterPartMeshes.clear();
    this.weaponMeshes.clear();
  }
}
