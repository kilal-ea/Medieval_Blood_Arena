import * as THREE from 'three';
import { WebSocket } from 'ws';
import { loadRapier, RAPIER } from '../physics/RapierLoader';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { ActiveRagdoll, type FighterControlIntent } from '../humanoid/ActiveRagdoll';
import {
  CHARACTER_ARCHETYPE_LIST,
  customizationToAppearance,
} from '../humanoid/CharacterCatalog';
import {
  ALL_TEN_EXPANSION_WEAPONS,
  WEAPON_CATALOG,
} from '../weapons/WeaponCatalog';
import { WeaponInstance } from '../weapons/WeaponInstance';
import {
  ARENA_LIST,
  buildArena,
  generateArenaSpawns,
} from '../environments/ArenaBuilder';
import type { ArenaTextureSet } from '../environments/ProceduralTextures';
import {
  createTournamentBracket,
  getNextPlayerMatch,
  recordPlayerMatchOutcome,
} from '../gameModes/TournamentManager';
import { ReplayPlayer, ReplayRecorder } from '../replay/ReplaySystem';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { startArenaServer } from '../../server';
import type { ServerToClientMessage } from '../shared/protocol';

interface TestResult {
  name: string;
  passed: boolean;
  details: string;
  durationMs: number;
}

function makeStubTextures(): ArenaTextureSet {
  const stubTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  return {
    stoneColor: stubTex,
    sandColor: stubTex,
    woodColor: stubTex,
    grassColor: stubTex,
    snowColor: stubTex,
    darkStoneColor: stubTex,
  } as unknown as ArenaTextureSet;
}

function makeIdleIntent(yaw = 0): FighterControlIntent {
  return {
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
  };
}

function addTestFloor(physics: PhysicsWorld): void {
  const floorBody = physics.world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
  );
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(60, 0.5, 60).setFriction(0.95).setRestitution(0.05),
    floorBody,
  );
}

async function testTenSimultaneousFighters(): Promise<string> {
  const physics = new PhysicsWorld(60, 2);
  const scene = new THREE.Scene();
  addTestFloor(physics);

  const spawns = generateArenaSpawns('open_battlefield', 'ffa', 5, 5, 10);
  if (spawns.length !== 10) {
    throw new Error(`Expected 10 FFA spawns, got ${spawns.length}`);
  }

  const fighters: ActiveRagdoll[] = [];
  for (let i = 0; i < 10; i++) {
    const arch = CHARACTER_ARCHETYPE_LIST[i % CHARACTER_ARCHETYPE_LIST.length];
    const f = new ActiveRagdoll(physics, scene, {
      name: `Fighter_${i}`,
      isPlayer: i === 0,
      slotIndex: i,
      teamId: i,
      archetype: arch.id,
      spawnPos: spawns[i].pos,
      facingYaw: spawns[i].yaw,
      appearance: customizationToAppearance(arch.defaultCustomization),
      maxHealth: arch.maxHealth,
      moveSpeedMult: arch.moveSpeedMult,
      staminaRegenMult: arch.staminaRegenMult,
      balanceResist: arch.balanceResist,
    });
    fighters.push(f);
  }

  const dt = 1 / 60;
  for (let step = 0; step < 90; step++) {
    physics.step(
      dt,
      (subDt) => {
        for (let i = 0; i < fighters.length; i++) {
          fighters[i].updatePhysics(subDt, makeIdleIntent(spawns[i].yaw));
        }
      },
      () => {},
    );
  }

  for (const f of fighters) {
    const p = f.getPosition();
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
      throw new Error(`NaN position detected on ${f.name}`);
    }
    if (p.y < -0.5 || p.y > 4.0) {
      throw new Error(`Fighter ${f.name} exploded or fell through floor: y=${p.y.toFixed(2)}`);
    }
    f.dispose();
  }
  physics.dispose();
  return '10 active-ragdoll fighters stepped 90 frames cleanly without self-collision NaNs';
}

async function testTenWeaponsAndFlailChain(): Promise<string> {
  const physics = new PhysicsWorld(60, 2);
  const scene = new THREE.Scene();
  addTestFloor(physics);

  const fighter = new ActiveRagdoll(physics, scene, {
    name: 'ArmoryTester',
    isPlayer: true,
    slotIndex: 0,
    teamId: 0,
    spawnPos: new THREE.Vector3(0, 0, 0),
    facingYaw: 0,
    appearance: { tunicColor: 0x7f1d1d, metalTint: 0xc2c9d2, armorTier: 'heavy' },
  });

  let flailLinks = 0;
  for (const wType of ALL_TEN_EXPANSION_WEAPONS) {
    const spec = WEAPON_CATALOG[wType];
    const side = spec.isShield ? 'left' : 'right';
    const w = new WeaponInstance(physics, scene, wType, new THREE.Vector3(0.25, 1.0, 0));
    if (wType === 'flail') {
      flailLinks = w.extraBodies.length;
      if (!w.headBody || w.extraBodies.length < 2) {
        throw new Error(`Flail missing dynamic chain bodies/head: extra=${w.extraBodies.length}`);
      }
    }

    fighter.armController.grabWeapon(physics, w, side);
    for (let s = 0; s < 20; s++) {
      physics.step(
        1 / 60,
        (subDt) => {
          const intent = makeIdleIntent(0);
          intent.arm.swingX = Math.sin(s * 0.25) * 0.6;
          intent.arm.weaponManipActive = true;
          fighter.updatePhysics(subDt, intent);
        },
        (subDt) => w.updateKinematics(subDt),
      );
    }

    const wp = w.body.translation();
    if (!Number.isFinite(wp.x) || !Number.isFinite(wp.y) || !Number.isFinite(wp.z)) {
      throw new Error(`Weapon ${wType} produced NaN translation`);
    }
    if (w.headBody) {
      const hp = w.headBody.translation();
      if (!Number.isFinite(hp.x) || !Number.isFinite(hp.y) || !Number.isFinite(hp.z)) {
        throw new Error('Flail spiked head produced NaN translation');
      }
    }

    fighter.armController.releaseWeapon(physics, side);
    w.dispose(physics, scene);
  }

  fighter.dispose();
  physics.dispose();
  return `Verified all 10 weapons (${ALL_TEN_EXPANSION_WEAPONS.join(', ')}), flail dynamic bodies=${flailLinks}`;
}

async function testSixArchetypesAndSixArenas(): Promise<string> {
  if (CHARACTER_ARCHETYPE_LIST.length !== 6) {
    throw new Error(`Expected 6 character archetypes, found ${CHARACTER_ARCHETYPE_LIST.length}`);
  }
  if (ARENA_LIST.length !== 6) {
    throw new Error(`Expected 6 arenas, found ${ARENA_LIST.length}`);
  }

  const physics = new PhysicsWorld(60, 1);
  const scene = new THREE.Scene();
  const stubTextures = makeStubTextures();

  for (const arenaMeta of ARENA_LIST) {
    const built = buildArena(arenaMeta.id, physics, scene, stubTextures, undefined, undefined, {
      isKota: true,
    });
    built.setKotaZoneState(0, false);
    built.setKotaZoneState(null, true);
    built.update?.(0.016);

    const spawns1v5 = generateArenaSpawns(arenaMeta.id, 'team_battle', 1, 5, 6);
    const spawns3v5 = generateArenaSpawns(arenaMeta.id, 'team_battle', 3, 5, 8);
    const spawns5v5 = generateArenaSpawns(arenaMeta.id, 'team_battle', 5, 5, 10);
    if (spawns1v5.length !== 6 || spawns3v5.length !== 8 || spawns5v5.length !== 10) {
      throw new Error(`Unexpected spawn counts in ${arenaMeta.id}`);
    }
    built.dispose();
  }

  physics.dispose();
  return '6 character archetypes & 6 arenas (including 1v5/3v5/5v5/FFA10 spawns and KotA zone states) verified';
}

async function testTournamentBrackets(): Promise<string> {
  const knight = CHARACTER_ARCHETYPE_LIST[0];
  let b8 = createTournamentBracket(
    8,
    'ChampionTester',
    knight.defaultCustomization,
    'longsword',
    'shield',
    'medieval_castle',
    'normal',
  );
  if (b8.rounds.length !== 3) {
    throw new Error(`Expected 3 rounds for 8-player bracket, got ${b8.rounds.length}`);
  }

  let played8 = 0;
  while (true) {
    const next = getNextPlayerMatch(b8);
    if (!next) break;
    b8 = recordPlayerMatchOutcome(b8, next.id, true, 75);
    played8++;
  }
  if (played8 !== 3 || b8.championId !== 't_player') {
    throw new Error(`8-player bracket failed: played=${played8}, champ=${b8.championId}`);
  }

  let b16 = createTournamentBracket(
    16,
    'ChampionTester16',
    knight.defaultCustomization,
    'greatsword',
    null,
    'snow',
    'hard',
  );
  if (b16.rounds.length !== 4) {
    throw new Error(`Expected 4 rounds for 16-player bracket, got ${b16.rounds.length}`);
  }
  let played16 = 0;
  while (true) {
    const next = getNextPlayerMatch(b16);
    if (!next) break;
    b16 = recordPlayerMatchOutcome(b16, next.id, true, 80);
    played16++;
  }
  if (played16 !== 4 || b16.championId !== 't_player') {
    throw new Error(`16-player bracket failed: played=${played16}, champ=${b16.championId}`);
  }

  return '8-player (3 rounds) & 16-player (4 rounds) single-elimination tournaments completed to champion';
}

async function testReplayZeroPhysics(): Promise<string> {
  const physics = new PhysicsWorld(60, 1);
  const scene = new THREE.Scene();
  addTestFloor(physics);

  const fighter = new ActiveRagdoll(physics, scene, {
    name: 'ReplayActor',
    isPlayer: true,
    slotIndex: 0,
    teamId: 0,
    spawnPos: new THREE.Vector3(0, 0, 0),
    facingYaw: 0,
    appearance: { tunicColor: 0x7f1d1d, metalTint: 0xc2c9d2, armorTier: 'heavy' },
  });
  const sword = new WeaponInstance(physics, scene, 'longsword', new THREE.Vector3(0.3, 1, 0));
  fighter.armController.grabWeapon(physics, sword, 'right');

  const recorder = new ReplayRecorder();
  recorder.start('duel', 'medieval_castle');

  for (let i = 0; i < 36; i++) {
    const dt = 1 / 24;
    physics.step(
      dt,
      (subDt) => fighter.updatePhysics(subDt, makeIdleIntent(0)),
      (subDt) => sword.updateKinematics(subDt),
    );
    recorder.captureTick(dt, i * dt, [fighter], [sword]);
    if (i === 12) {
      recorder.recordEvent({
        type: 'hit',
        damage: 28,
        impactSpeed: 7.4,
        attackerId: fighter.id,
        defenderId: 'bot_1',
        weaponType: 'longsword',
        position: { x: 0, y: 1.1, z: -0.5 },
      });
    }
  }
  const replay = recorder.finalize();
  if (!replay || replay.frames.length < 10 || replay.events.length < 1) {
    throw new Error('Failed to record replay frames/events');
  }

  fighter.armController.releaseWeapon(physics, 'right');
  sword.dispose(physics, scene);
  fighter.dispose();

  const bodiesBeforeReplay = physics.world.bodies.len();
  const collidersBeforeReplay = physics.world.colliders.len();

  const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 100);
  const camRig = new ThirdPersonCamera(cam);
  const player = new ReplayPlayer(scene, replay);

  player.setSpeed(2);
  player.setCameraMode('cinematic', camRig);
  player.update(0.2, camRig, {
    moveX: 0,
    moveY: 0,
    elevate: 0,
    yawDelta: 0,
    pitchDelta: 0,
  });
  player.seekToEvent(replay.events[0].id);
  player.pause();
  player.seek(0.4);
  player.play();

  const bodiesAfterReplay = physics.world.bodies.len();
  const collidersAfterReplay = physics.world.colliders.len();
  if (bodiesAfterReplay !== bodiesBeforeReplay || collidersAfterReplay !== collidersBeforeReplay) {
    throw new Error(
      `ReplayPlayer leaked physics bodies! before=${bodiesBeforeReplay}, after=${bodiesAfterReplay}`,
    );
  }

  player.dispose();
  physics.dispose();
  return `ReplayPlayer played ${replay.frames.length} frames & ${replay.events.length} events with ZERO Rapier physics bodies`;
}

class WsTestClient {
  public ws!: WebSocket;
  public queue: ServerToClientMessage[] = [];
  private waiters: Array<(msg: ServerToClientMessage) => void> = [];

  public async connect(url: string): Promise<void> {
    this.ws = new WebSocket(url);
    this.ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerToClientMessage;
      const waiter = this.waiters.shift();
      if (waiter) {
        waiter(msg);
      } else {
        this.queue.push(msg);
      }
    });
    await new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', (err) => reject(err));
    });
  }

  public send(payload: unknown): void {
    this.ws.send(JSON.stringify(payload));
  }

  public async waitFor(
    predicate: (msg: ServerToClientMessage) => boolean,
    timeoutMs = 2500,
  ): Promise<ServerToClientMessage> {
    const idx = this.queue.findIndex(predicate);
    if (idx >= 0) {
      const [found] = this.queue.splice(idx, 1);
      return found;
    }

    return new Promise<ServerToClientMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Timed out waiting for WebSocket message'));
      }, timeoutMs);

      const pump = () => {
        this.waiters.push((msg) => {
          if (predicate(msg)) {
            clearTimeout(timer);
            resolve(msg);
          } else {
            this.queue.push(msg);
            pump();
          }
        });
      };
      pump();
    });
  }

  public close(): void {
    this.ws.close();
  }
}

async function testLiveMultiplayerServer(): Promise<string> {
  const serverHandle = await startArenaServer({
    port: 0,
    attachVite: false,
    disconnectGraceMs: 220,
  });

  const baseHttp = `http://127.0.0.1:${serverHandle.port}`;
  const baseWs = `ws://127.0.0.1:${serverHandle.port}/ws`;

  const host = new WsTestClient();
  const guest = new WsTestClient();
  const third = new WsTestClient();

  try {
    const healthRes = await fetch(`${baseHttp}/api/health`);
    const healthJson = (await healthRes.json()) as { ok: boolean };
    if (!healthJson.ok) throw new Error('/api/health did not return ok:true');

    await Promise.all([host.connect(baseWs), guest.connect(baseWs), third.connect(baseWs)]);

    host.send({ type: 'auth_guest', name: 'HostKnight' });
    const hostWelcome = (await host.waitFor((m) => m.type === 'welcome')) as Extract<
      ServerToClientMessage,
      { type: 'welcome' }
    >;

    guest.send({ type: 'auth_guest', name: 'GuestViking' });
    const guestWelcome = (await guest.waitFor((m) => m.type === 'welcome')) as Extract<
      ServerToClientMessage,
      { type: 'welcome' }
    >;

    third.send({ type: 'auth_guest', name: 'ThirdDuelist' });
    await third.waitFor((m) => m.type === 'welcome');

    // Host creates a 2-player FFA room with team switching locked
    host.send({
      type: 'create_room',
      config: {
        mode: 'ffa',
        arena: 'snow',
        isPublic: true,
        ffaMaxPlayers: 2,
        allowTeamSwitching: false,
      },
    });
    const hostRoomMsg = (await host.waitFor((m) => m.type === 'room_state')) as Extract<
      ServerToClientMessage,
      { type: 'room_state' }
    >;
    const roomCode = hostRoomMsg.room.code;

    // Verify GET /api/rooms lists the public room
    const roomsRes = await fetch(`${baseHttp}/api/rooms`);
    const roomsJson = (await roomsRes.json()) as { rooms: Array<{ code: string }> };
    if (!roomsJson.rooms.some((r) => r.code === roomCode)) {
      throw new Error(`Public room ${roomCode} missing from /api/rooms`);
    }

    // Guest joins room
    guest.send({ type: 'join_room', code: roomCode, asSpectator: false });
    await guest.waitFor((m) => m.type === 'room_state' && m.room.participants.length === 2);

    // Non-host blocked from updating room config
    guest.send({ type: 'update_room_config', config: { arena: 'wooden' } });
    const hostOnlyErr = (await guest.waitFor((m) => m.type === 'error')) as Extract<
      ServerToClientMessage,
      { type: 'error' }
    >;
    if (hostOnlyErr.code !== 'NOT_HOST') {
      throw new Error(`Expected NOT_HOST error, got ${hostOnlyErr.code}`);
    }

    // Locked team switching enforcement
    guest.send({ type: 'switch_team', team: 1 });
    const lockErr = (await guest.waitFor((m) => m.type === 'error')) as Extract<
      ServerToClientMessage,
      { type: 'error' }
    >;
    if (lockErr.code !== 'TEAM_LOCKED') {
      throw new Error(`Expected TEAM_LOCKED, got ${lockErr.code}`);
    }

    // 3rd active fighter rejected by ffaMaxPlayers=2 cap
    third.send({ type: 'join_room', code: roomCode, asSpectator: false });
    const fullErr = (await third.waitFor((m) => m.type === 'error')) as Extract<
      ServerToClientMessage,
      { type: 'error' }
    >;
    if (fullErr.code !== 'ROOM_FULL') {
      throw new Error(`Expected ROOM_FULL error, got ${fullErr.code}`);
    }

    // Spectator join bypasses active combatant cap
    third.send({ type: 'join_room', code: roomCode, asSpectator: true });
    await third.waitFor((m) => m.type === 'room_state' && m.room.participants.length === 3);

    // Ready + Start match + Input & Snapshot relay + Match End + Rematch
    guest.send({ type: 'set_ready', ready: true });
    await host.waitFor((m) => m.type === 'room_state');
    host.send({ type: 'start_match' });
    await Promise.all([
      host.waitFor((m) => m.type === 'match_started'),
      guest.waitFor((m) => m.type === 'match_started'),
      third.waitFor((m) => m.type === 'match_started'),
    ]);

    guest.send({
      type: 'player_input',
      input: {
        peerId: guestWelcome.peerId,
        seq: 1,
        moveX: 0,
        moveY: 1,
        aimYaw: 0,
        aimPitch: 0,
        swingX: 0.4,
        swingY: 0,
        swingSpeed: 1.5,
        weaponRoll: 0,
        weaponPitchOffset: 0,
        defendHeld: false,
        thrustActive: false,
        dodgeJustPressed: false,
        jumpJustPressed: false,
      },
    });
    const relayedInput = await host.waitFor((m) => m.type === 'player_input');
    if (relayedInput.type !== 'player_input') throw new Error('Input relay failed');

    host.send({
      type: 'match_ended',
      result: {
        winnerTeamId: 0,
        winnerPeerId: hostWelcome.peerId,
        reason: 'Host prevailed',
        teamAScore: 1,
        teamBScore: 0,
        durationSec: 12,
        rankings: [],
      },
    });
    await guest.waitFor((m) => m.type === 'match_ended');

    // Synchronized rematch vote
    host.send({ type: 'request_rematch', ready: true });
    guest.send({ type: 'request_rematch', ready: true });
    await Promise.all([
      host.waitFor((m) => m.type === 'rematch_started'),
      guest.waitFor((m) => m.type === 'rematch_started'),
    ]);

    // Host disconnects -> host migration after grace period (~220ms)
    host.close();
    const migratedRoom = (await guest.waitFor(
      (m) => m.type === 'room_state' && m.room.hostPeerId === guestWelcome.peerId,
      2000,
    )) as Extract<ServerToClientMessage, { type: 'room_state' }>;
    if (migratedRoom.room.hostPeerId !== guestWelcome.peerId) {
      throw new Error('Host migration failed');
    }

    return `Live Express+WS test passed (room=${roomCode}, REST, caps, locks, relay, rematch, host migration)`;
  } finally {
    host.close();
    guest.close();
    third.close();
    await serverHandle.close();
  }
}

async function run(): Promise<void> {
  console.log('Running Medieval Blood Arena Expansion Verification Suite...');
  await loadRapier();

  const cases: Array<{ name: string; fn: () => Promise<string> }> = [
    { name: 'EXP 01 — 10 Simultaneous Active-Ragdoll Fighters', fn: testTenSimultaneousFighters },
    { name: 'EXP 02 — All 10 Weapons + Dynamic Flail Chain', fn: testTenWeaponsAndFlailChain },
    { name: 'EXP 03 — 6 Character Archetypes & 6 Arenas (1v5/3v5/5v5/FFA10)', fn: testSixArchetypesAndSixArenas },
    { name: 'EXP 04 — 8 & 16 Player Single-Elimination Tournaments', fn: testTournamentBrackets },
    { name: 'EXP 05 — Zero-Physics Combat Replay Recorder & Player', fn: testReplayZeroPhysics },
    { name: 'EXP 06 — Live Express + WebSocket Multiplayer E2E', fn: testLiveMultiplayerServer },
  ];

  const results: TestResult[] = [];
  for (const c of cases) {
    const start = performance.now();
    try {
      const details = await c.fn();
      results.push({
        name: c.name,
        passed: true,
        details,
        durationMs: Math.round(performance.now() - start),
      });
    } catch (err) {
      results.push({
        name: c.name,
        passed: false,
        details: err instanceof Error ? err.message : String(err),
        durationMs: Math.round(performance.now() - start),
      });
    }
  }

  let allOk = true;
  for (const r of results) {
    console.log(`[${r.passed ? 'PASS' : 'FAIL'}] ${r.name} (${r.durationMs}ms) -> ${r.details}`);
    if (!r.passed) allOk = false;
  }

  if (!allOk) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
