import { useEffect, useRef, useState } from 'react';
import { GameEngine } from './core/GameEngine';
import { loadSavedSettings, saveSettings } from './controls/ControlTuning';
import type {
  AiDifficulty,
  ArenaId,
  GameModeId,
  GameSettings,
  KeyBindings,
  MatchHudSnapshot,
  MatchLaunchConfig,
  MatchResult,
  QualityPreset,
  ReplayPlaybackState,
  ReplaySpeed,
  ScreenState,
  SpectatorCameraMode,
  WeaponType,
} from './core/types';
import {
  CHARACTER_ARCHETYPES,
  customizationToAppearance,
  getDefaultCustomization,
} from './humanoid/CharacterCatalog';
import { WEAPON_CATALOG } from './weapons/WeaponCatalog';
import { getDifficultyScale, type OpponentLoadout } from './gameModes/GameModes';
import { generateArenaSpawns } from './environments/ArenaBuilder';
import {
  createTournamentBracket,
  getNextPlayerMatch,
  getTournamentOpponent,
  recordPlayerMatchOutcome,
  type TournamentBracket,
  type TournamentSize,
} from './gameModes/TournamentManager';
import {
  MultiplayerClient,
  getInviteCodeFromUrl,
} from './network/MultiplayerClient';
import type {
  PublicRoomSummary,
  RoomConfig,
  RoomState,
  TeamAssignment,
} from './shared/protocol';
import { TitleScreen } from './ui/TitleScreen';
import { GameHUD } from './ui/GameHUD';
import { TrainingDock } from './ui/TrainingDock';
import { MobileControls } from './ui/MobileControls';
import { PauseModal } from './ui/PauseModal';
import { MatchResultModal } from './ui/MatchResultModal';
import { SettingsModal } from './ui/SettingsModal';
import { ControlsModal } from './ui/ControlsModal';
import { ArmoryConfigurator } from './ui/ArmoryConfigurator';
import { MultiplayerModal } from './ui/MultiplayerModal';
import { LobbyScreen } from './ui/LobbyScreen';
import { TournamentModal } from './ui/TournamentModal';
import { SpectatorHUD } from './ui/SpectatorHUD';
import { ReplayViewerHUD } from './ui/ReplayViewerHUD';

const PROFILE_STORAGE_KEY = 'mba_warrior_profile_v1';

function createDefaultLaunchConfig(): MatchLaunchConfig {
  const defaultCustom = getDefaultCustomization('knight');
  const fallback: MatchLaunchConfig = {
    mode: 'duel',
    arena: 'medieval_castle',
    aiDifficulty: 'normal',
    trainingPassive: false,
    teamASize: 3,
    teamBSize: 3,
    ffaCount: 6,
    kotaScoreLimit: 100,
    kotaDurationSec: 120,
    playerName: 'SirAldric',
    playerCustomization: defaultCustom,
    playerWeapon: 'longsword',
    playerOffhand: 'shield',
  };

  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MatchLaunchConfig>;
    return {
      ...fallback,
      ...parsed,
      playerCustomization: {
        ...defaultCustom,
        ...(parsed.playerCustomization ?? {}),
      },
    };
  } catch {
    return fallback;
  }
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const mpClientRef = useRef<MultiplayerClient | null>(null);

  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState<ScreenState>('title');
  const [activeMode, setActiveMode] = useState<GameModeId>('duel');
  const [settings, setSettings] = useState<GameSettings>(() => loadSavedSettings());
  const [launchConfig, setLaunchConfig] = useState<MatchLaunchConfig>(() =>
    createDefaultLaunchConfig(),
  );
  const launchConfigRef = useRef(launchConfig);
  launchConfigRef.current = launchConfig;

  const [hud, setHud] = useState<MatchHudSnapshot | null>(null);
  const [matchResult, setMatchResult] = useState<MatchResult | null>(null);
  const [replayState, setReplayState] = useState<ReplayPlaybackState | null>(null);
  const [hasLastReplay, setHasLastReplay] = useState(false);

  const [showSettings, setShowSettings] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [armoryLoadoutOnly, setArmoryLoadoutOnly] = useState(false);
  const [sparringPaused, setSparringPaused] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  // Tournament state
  const [tournamentSize, setTournamentSize] = useState<TournamentSize>(8);
  const [tournamentArena, setTournamentArena] = useState<ArenaId>('gladiator');
  const [tournamentDiff, setTournamentDiff] = useState<AiDifficulty>('normal');
  const [tournamentBracket, setTournamentBracket] = useState<TournamentBracket | null>(null);

  // Multiplayer state
  const [mpConnected, setMpConnected] = useState(false);
  const [mpConnecting, setMpConnecting] = useState(false);
  const [mpPeerId, setMpPeerId] = useState<string | null>(null);
  const [mpRooms, setMpRooms] = useState<PublicRoomSummary[]>([]);
  const [mpRoom, setMpRoom] = useState<RoomState | null>(null);
  const [mpPingMs, setMpPingMs] = useState<number | null>(null);
  const [mpError, setMpError] = useState<string | null>(null);
  const [inviteJoinCode, setInviteJoinCode] = useState<string | null>(() =>
    getInviteCodeFromUrl(),
  );

  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(launchConfig));
    } catch {
      // Ignore private browsing storage error
    }
  }, [launchConfig]);

  useEffect(() => {
    const checkTouch = () => {
      const hasTouch =
        'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 820;
      setIsTouchDevice(hasTouch);
    };
    checkTouch();
    window.addEventListener('resize', checkTouch);
    return () => window.removeEventListener('resize', checkTouch);
  }, []);

  // Initialize GameEngine
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new GameEngine(mount);
    engineRef.current = engine;

    const unsubHud = engine.eventBus.on('hudUpdate', (snap) => {
      setHud(snap);
    });

    const unsubReplay = engine.eventBus.on('replayUpdate', (rState) => {
      setReplayState(rState);
    });

    const unsubEnd = engine.eventBus.on('matchEnded', (res) => {
      setMatchResult(res);
      setHasLastReplay(Boolean(res.hasReplay || engine.getLastReplay()));

      if (res.tournamentMatchId) {
        setTournamentBracket((prev) =>
          prev
            ? recordPlayerMatchOutcome(
                prev,
                res.tournamentMatchId!,
                res.victory,
                res.victory ? 60 : 0,
              )
            : prev,
        );
      }
      setScreen('result');
    });

    const unsubPause = engine.eventBus.on('pauseRequested', () => {
      setScreen((prev) => {
        if (prev === 'playing') {
          engine.setPaused(true);
          return 'paused';
        }
        if (prev === 'paused') {
          engine.setPaused(false);
          return 'playing';
        }
        return prev;
      });
    });

    void engine.init(loadSavedSettings()).then(() => {
      setReady(true);
    });

    return () => {
      unsubHud();
      unsubReplay();
      unsubEnd();
      unsubPause();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Initialize MultiplayerClient
  useEffect(() => {
    const client = new MultiplayerClient();
    mpClientRef.current = client;

    client.setHandlers({
      onConnectionChange: (connected) => {
        setMpConnected(connected);
        if (!connected) {
          engineRef.current?.setNetworkPingMs(null);
        }
      },
      onWelcome: (peerId, _name, room) => {
        setMpPeerId(peerId);
        setMpConnecting(false);
        setMpError(null);
        if (room) {
          setMpRoom(room);
          if (room.status === 'lobby') setScreen('lobby');
        }
        client.requestRoomList();
      },
      onRoomsList: (rooms) => {
        setMpRooms(rooms);
      },
      onRoomState: (room) => {
        setMpRoom(room);
        if (!room) {
          setScreen((prev) => (prev === 'lobby' ? 'multiplayer' : prev));
        } else if (room.status === 'lobby') {
          setScreen((prev) => {
            if (prev === 'playing' || prev === 'result') {
              engineRef.current?.setupTitleShowcase();
            }
            return prev === 'multiplayer' || prev === 'result' || prev === 'playing' || prev === 'title'
              ? 'lobby'
              : prev;
          });
        }
      },
      onMatchStarted: (room) => {
        launchMultiplayerMatch(room, client);
      },
      onRematchStarted: (room) => {
        launchMultiplayerMatch(room, client);
      },
      onRemoteInput: (peerId, input) => {
        engineRef.current?.applyRemotePeerInput(peerId, input);
      },
      onWorldSnapshot: (snapshot) => {
        engineRef.current?.applyRemoteWorldSnapshot(snapshot);
      },
      onMatchEnded: (payload) => {
        engineRef.current?.notifyRemoteMatchEnded(payload);
      },
      onPingUpdate: (pingMs) => {
        setMpPingMs(pingMs);
        engineRef.current?.setNetworkPingMs(pingMs);
      },
      onError: (message) => {
        setMpError(message);
        setMpConnecting(false);
      },
    });

    return () => {
      client.disconnect();
      mpClientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-open Multiplayer modal if user opened an invite URL (?room=CODE)
  useEffect(() => {
    if (ready && inviteJoinCode) {
      setScreen('multiplayer');
      ensureMpConnected().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, inviteJoinCode]);

  const launchMultiplayerMatch = (room: RoomState, client: MultiplayerClient) => {
    const engine = engineRef.current;
    const localId = client.getPeerId();
    if (!engine || !localId) return;

    setMpRoom(room);
    setActiveMode(room.config.mode);
    setMatchResult(null);
    setShowSettings(false);
    setShowControls(false);
    setScreen('playing');

    if (room.hostPeerId === localId) {
      engine.startMultiplayerHostMatch(room, localId, {
        onSendWorldSnapshot: (snapshot) => client.sendWorldSnapshot(snapshot),
        onHostMatchEnded: (result) => client.sendMatchEnded(result),
      });
    } else {
      engine.startMultiplayerClientMatch(room, localId, {
        onSendInput: (input) => client.sendPlayerInput(input),
      });
    }
  };

  const ensureMpConnected = async (): Promise<MultiplayerClient> => {
    const client = mpClientRef.current;
    if (!client) throw new Error('Multiplayer client unavailable.');
    if (client.isConnected() && client.getPeerId()) {
      return client;
    }
    setMpConnecting(true);
    setMpError(null);
    await client.connect(launchConfigRef.current.playerName || 'Sellsword');
    return client;
  };

  const persistAndApplySettings = (next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.applySettings(next);
  };

  const handleApplyQualityPreset = (preset: QualityPreset) => {
    if (!engineRef.current) return;
    const next = engineRef.current.applyQualityPreset(preset);
    setSettings(next);
    saveSettings(next);
  };

  const handleKeyBindingsChange = (bindings: KeyBindings) => {
    persistAndApplySettings({ ...settings, keyBindings: bindings });
  };

  const handleStartMode = (mode: GameModeId) => {
    if (!engineRef.current || !ready) return;
    const nextConfig: MatchLaunchConfig = {
      ...launchConfig,
      mode,
      tournamentMatchId: undefined,
    };
    setLaunchConfig(nextConfig);
    setActiveMode(mode);
    setMatchResult(null);
    setSparringPaused(false);
    setShowSettings(false);
    setShowControls(false);
    setScreen('playing');
    if (mode === 'free_training') {
      engineRef.current.startMatch('free_training');
    } else {
      engineRef.current.startMatch(nextConfig);
    }
  };

  const handleStartConfiguredMatch = () => {
    if (!engineRef.current || !ready) return;
    const nextConfig: MatchLaunchConfig = {
      ...launchConfig,
      tournamentMatchId: undefined,
    };
    setLaunchConfig(nextConfig);
    setActiveMode(nextConfig.mode);
    setMatchResult(null);
    setSparringPaused(Boolean(nextConfig.trainingPassive));
    setShowSettings(false);
    setShowControls(false);
    setScreen('playing');
    engineRef.current.startMatch(nextConfig);
  };

  const handlePlayNextTournamentMatch = () => {
    if (!engineRef.current || !tournamentBracket) return;
    const nextNode = getNextPlayerMatch(tournamentBracket);
    if (!nextNode) return;
    const opp = getTournamentOpponent(tournamentBracket, nextNode);
    if (!opp) return;

    const spawns = generateArenaSpawns(tournamentBracket.arena, 'duel', 1, 1, 2);
    const diff = getDifficultyScale(tournamentBracket.aiDifficulty);
    const arch = CHARACTER_ARCHETYPES[opp.archetype];
    const wSpec = WEAPON_CATALOG[opp.weapon];

    const explicitOpp: OpponentLoadout = {
      name: opp.name,
      teamId: 1,
      archetype: opp.archetype,
      rightWeapon: opp.weapon,
      leftWeapon: opp.offhand,
      maxHealth: Math.max(75, arch.maxHealth + diff.healthBonus),
      moveSpeedMult: arch.moveSpeedMult,
      staminaRegenMult: arch.staminaRegenMult,
      balanceResist: arch.balanceResist,
      appearance: customizationToAppearance(opp.customization),
      ai: {
        aggression: diff.aggression,
        parrySkill: diff.parrySkill,
        reactionSpeed: diff.reactionSpeed,
        preferredRange: wSpec.preferredAiRange,
      },
      spawnPos: spawns[1].pos,
    };

    const cfg: MatchLaunchConfig = {
      ...launchConfig,
      mode: 'tournament',
      arena: tournamentBracket.arena,
      aiDifficulty: tournamentBracket.aiDifficulty,
      tournamentMatchId: nextNode.id,
    };

    setActiveMode('tournament');
    setMatchResult(null);
    setScreen('playing');
    engineRef.current.startMatch(cfg, [explicitOpp]);
  };

  const handleWatchReplay = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.startReplayPlayback()) {
      setScreen('replay');
    }
  };

  const handleExitReplay = () => {
    engineRef.current?.exitReplayPlayback();
    setReplayState(null);
    setScreen('title');
  };

  const handleResume = () => {
    setScreen('playing');
    engineRef.current?.setPaused(false);
  };

  const handlePause = () => {
    setScreen('paused');
    engineRef.current?.setPaused(true);
  };

  const handleRestart = () => {
    if (activeMode === 'free_training') {
      handleStartMode('free_training');
    } else {
      handleStartConfiguredMatch();
    }
  };

  const handleMainMenu = () => {
    setShowSettings(false);
    setShowControls(false);
    setMatchResult(null);
    setHud(null);
    if (mpRoom) {
      mpClientRef.current?.leaveRoom();
      setMpRoom(null);
    }
    setScreen('title');
    engineRef.current?.setupTitleShowcase();
  };

  const handleEquipTrainingWeapons = (right: WeaponType | null, left: WeaponType | null) => {
    engineRef.current?.equipPlayerWeapons(right, left);
  };

  const handleToggleSparring = () => {
    const next = !sparringPaused;
    setSparringPaused(next);
    engineRef.current?.setTrainingOpponentPaused(next);
  };

  // Multiplayer UI Actions
  const handleOpenMultiplayer = async () => {
    setMpError(null);
    setScreen('multiplayer');
    try {
      const client = await ensureMpConnected();
      client.requestRoomList();
    } catch {
      // Error surfaced via mpError state
    }
  };

  const handleCreateRoom = async (config: Partial<RoomConfig>) => {
    try {
      const client = await ensureMpConnected();
      client.createRoom(config, {
        weapon: launchConfig.playerWeapon,
        offhand: launchConfig.playerOffhand,
        customization: launchConfig.playerCustomization,
      });
    } catch {
      // Error surfaced via mpError
    }
  };

  const handleJoinRoom = async (code: string, asSpectator: boolean) => {
    try {
      const client = await ensureMpConnected();
      setInviteJoinCode(null);
      client.joinRoom(code, asSpectator, {
        weapon: launchConfig.playerWeapon,
        offhand: launchConfig.playerOffhand,
        customization: launchConfig.playerCustomization,
      });
    } catch {
      // Error surfaced via mpError
    }
  };

  const handleSaveMultiplayerLoadout = () => {
    if (mpRoom) {
      mpClientRef.current?.updateLoadout(
        launchConfig.playerWeapon,
        launchConfig.playerOffhand,
        launchConfig.playerCustomization,
      );
    }
    setArmoryLoadoutOnly(false);
    setScreen(mpRoom ? 'lobby' : 'title');
  };

  const localMpParticipant =
    mpRoom && mpPeerId ? mpRoom.participants.find((p) => p.peerId === mpPeerId) ?? null : null;
  const rematchParticipants = mpRoom
    ? mpRoom.participants.filter((p) => p.connected && !p.isSpectator)
    : [];
  const rematchReadyCount = rematchParticipants.filter((p) => p.rematchReady).length;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0e0c0b]">
      {/* Isolated WebGL Canvas Container */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {!ready && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e0c0b]">
          <div className="text-center">
            <div className="font-medieval text-2xl font-bold text-[#e6c373] tracking-widest mb-2">
              MEDIEVAL BLOOD ARENA
            </div>
            <div className="text-xs text-[#a69882] tracking-wider uppercase">
              Initializing Rapier3D Physics Simulation...
            </div>
          </div>
        </div>
      )}

      {ready && screen === 'title' && (
        <TitleScreen
          hasLastReplay={hasLastReplay}
          onStartMode={handleStartMode}
          onOpenArmory={() => {
            setArmoryLoadoutOnly(false);
            setScreen('armory');
          }}
          onOpenMultiplayer={() => void handleOpenMultiplayer()}
          onOpenTournament={() => setScreen('tournament')}
          onWatchLastReplay={handleWatchReplay}
          onOpenSettings={() => setShowSettings(true)}
          onOpenControls={() => setShowControls(true)}
        />
      )}

      {ready && screen === 'armory' && (
        <ArmoryConfigurator
          config={launchConfig}
          loadoutOnly={armoryLoadoutOnly}
          onChange={setLaunchConfig}
          onStartMatch={handleStartConfiguredMatch}
          onSaveLoadout={handleSaveMultiplayerLoadout}
          onClose={() => {
            setArmoryLoadoutOnly(false);
            setScreen(mpRoom ? 'lobby' : 'title');
          }}
        />
      )}

      {ready && screen === 'multiplayer' && (
        <MultiplayerModal
          guestName={launchConfig.playerName}
          connected={mpConnected}
          connecting={mpConnecting}
          rooms={mpRooms}
          initialJoinCode={inviteJoinCode}
          errorMessage={mpError}
          onChangeGuestName={(name) => setLaunchConfig((prev) => ({ ...prev, playerName: name }))}
          onConnect={() => {
            setMpError(null);
            if (mpConnected && mpClientRef.current) {
              mpClientRef.current.send({
                type: 'update_profile',
                name: launchConfig.playerName,
              });
            } else {
              void ensureMpConnected().catch(() => {});
            }
          }}
          onRefreshRooms={() => mpClientRef.current?.requestRoomList()}
          onCreateRoom={(cfg) => void handleCreateRoom(cfg)}
          onJoinRoom={(code, asSpec) => void handleJoinRoom(code, asSpec)}
          onClose={() => {
            setInviteJoinCode(null);
            setScreen('title');
          }}
        />
      )}

      {ready && screen === 'lobby' && mpRoom && mpPeerId && (
        <LobbyScreen
          room={mpRoom}
          localPeerId={mpPeerId}
          pingMs={mpPingMs}
          errorMessage={mpError}
          onUpdateConfig={(patch) => mpClientRef.current?.updateRoomConfig(patch)}
          onSwitchTeam={(team: TeamAssignment, targetPeerId?: string) =>
            mpClientRef.current?.switchTeam(team, targetPeerId)
          }
          onToggleReady={(r) => mpClientRef.current?.setReady(r)}
          onOpenLoadout={() => {
            setArmoryLoadoutOnly(true);
            setScreen('armory');
          }}
          onStartMatch={() => mpClientRef.current?.startMatch()}
          onLeaveRoom={() => {
            mpClientRef.current?.leaveRoom();
            setMpRoom(null);
            setScreen('multiplayer');
          }}
        />
      )}

      {ready && screen === 'tournament' && (
        <TournamentModal
          bracket={tournamentBracket}
          selectedSize={tournamentSize}
          selectedArena={tournamentArena}
          selectedDifficulty={tournamentDiff}
          onSelectSize={setTournamentSize}
          onSelectArena={setTournamentArena}
          onSelectDifficulty={setTournamentDiff}
          onCreateBracket={() => {
            const b = createTournamentBracket(
              tournamentSize,
              launchConfig.playerName,
              launchConfig.playerCustomization,
              launchConfig.playerWeapon,
              launchConfig.playerOffhand,
              tournamentArena,
              tournamentDiff,
            );
            setTournamentBracket(b);
          }}
          onPlayNextMatch={handlePlayNextTournamentMatch}
          onClose={() => setScreen('title')}
        />
      )}

      {ready && screen === 'playing' && hud && (
        <>
          <GameHUD
            hud={hud}
            muted={settings.muted}
            showTelemetry={settings.showTelemetry}
            isTouchDevice={isTouchDevice}
            onToggleMute={() => persistAndApplySettings({ ...settings, muted: !settings.muted })}
            onPause={handlePause}
            onResetTraining={() => handleStartMode(activeMode)}
            onMainMenu={handleMainMenu}
          />

          {(activeMode === 'training' || activeMode === 'free_training') &&
            !hud.spectator?.active && (
              <TrainingDock
                onEquipWeapons={handleEquipTrainingWeapons}
                sparringPaused={sparringPaused}
                onToggleSparring={handleToggleSparring}
                isFreeTraining={activeMode === 'free_training'}
                currentRightWeapon={hud.player.rightWeapon}
                currentLeftWeapon={hud.player.leftWeapon}
              />
            )}

          {hud.spectator?.active && (
            <SpectatorHUD
              spectator={hud.spectator}
              onSetCameraMode={(m: SpectatorCameraMode) =>
                engineRef.current?.setSpectatorCameraMode(m)
              }
              onCycleTarget={(dir) => engineRef.current?.cycleSpectatorTarget(dir)}
              onSelectTarget={(id) => engineRef.current?.setSpectatorTarget(id)}
              onExit={handleMainMenu}
            />
          )}

          {isTouchDevice && engineRef.current && (
            <MobileControls
              input={engineRef.current.input}
              settings={settings}
              isFreeTraining={activeMode === 'free_training'}
              isUnarmed={!hud.player.leftWeapon && !hud.player.rightWeapon}
              isSpectator={Boolean(hud.spectator?.active)}
              hasRightWeapon={Boolean(hud.player.rightWeapon)}
              hasLeftWeapon={Boolean(hud.player.leftWeapon)}
            />
          )}
        </>
      )}

      {ready && screen === 'replay' && replayState && (
        <ReplayViewerHUD
          state={replayState}
          onTogglePlay={() => engineRef.current?.replayTogglePlay()}
          onRestart={() => engineRef.current?.replayRestart()}
          onSeek={(t) => engineRef.current?.replaySeek(t)}
          onSeekEvent={(id) => engineRef.current?.replaySeekEvent(id)}
          onSetSpeed={(spd: ReplaySpeed) => engineRef.current?.replaySetSpeed(spd)}
          onSetCameraMode={(m: SpectatorCameraMode) =>
            engineRef.current?.replaySetCameraMode(m)
          }
          onCycleTarget={(dir) => engineRef.current?.replayCycleTarget(dir)}
          onExit={handleExitReplay}
        />
      )}

      {ready && screen === 'paused' && !showSettings && !showControls && (
        <PauseModal
          onResume={handleResume}
          onRestart={handleRestart}
          onOpenSettings={() => setShowSettings(true)}
          onOpenControls={() => setShowControls(true)}
          onMainMenu={handleMainMenu}
        />
      )}

      {ready && screen === 'result' && matchResult && (
        <MatchResultModal
          result={matchResult}
          rematchReady={Boolean(localMpParticipant?.rematchReady)}
          rematchReadyCount={rematchReadyCount}
          rematchTotalCount={rematchParticipants.length}
          onWatchReplay={matchResult.hasReplay ? handleWatchReplay : undefined}
          onRematch={() =>
            mpClientRef.current?.requestRematch(!localMpParticipant?.rematchReady)
          }
          onReturnToLobby={() => mpClientRef.current?.returnToLobby()}
          onReturnToTournament={
            matchResult.tournamentMatchId
              ? () => {
                  setMatchResult(null);
                  setScreen('tournament');
                  engineRef.current?.setupTitleShowcase();
                }
              : undefined
          }
          onRestart={handleRestart}
          onMainMenu={handleMainMenu}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onChange={persistAndApplySettings}
          onApplyPreset={handleApplyQualityPreset}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showControls && (
        <ControlsModal
          bindings={settings.keyBindings}
          onChange={handleKeyBindingsChange}
          onClose={() => setShowControls(false)}
        />
      )}
    </div>
  );
}
