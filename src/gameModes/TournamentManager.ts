import type {
  AiDifficulty,
  ArenaId,
  CharacterArchetypeId,
  CharacterCustomization,
  WeaponType,
} from '../core/types';
import {
  CHARACTER_ARCHETYPES,
  CHARACTER_ARCHETYPE_LIST,
} from '../humanoid/CharacterCatalog';
import { EXPANSION_PRIMARY_WEAPONS } from '../weapons/WeaponCatalog';

export type TournamentSize = 8 | 16;

export interface TournamentFighter {
  id: string;
  name: string;
  seed: number;
  isPlayer: boolean;
  archetype: CharacterArchetypeId;
  weapon: WeaponType;
  offhand: WeaponType | null;
  customization: CharacterCustomization;
  eliminated: boolean;
}

export interface TournamentMatchNode {
  id: string;
  roundIndex: number;
  matchIndex: number;
  fighterAId: string | null;
  fighterBId: string | null;
  winnerId: string | null;
  summaryScore: string | null;
  status: 'pending' | 'ready' | 'completed';
}

export interface TournamentBracket {
  size: TournamentSize;
  arena: ArenaId;
  aiDifficulty: AiDifficulty;
  fighters: Record<string, TournamentFighter>;
  rounds: TournamentMatchNode[][];
  championId: string | null;
  playerEliminated: boolean;
  roundNames: string[];
}

const TOURNAMENT_BOT_NAMES = [
  'Sir Aldric of Ashbourne',
  'Ragnar Stormaxe',
  'Gareth the Iron Wall',
  'Lady Vespera Vale',
  'Torvald Wildblade',
  'Kaelen Redpike',
  'Ulf Ironchain',
  'Brynja Frostspear',
  'Lord Corvus Blacksteel',
  'Drogan Skullcleaver',
  'Ser Roland of Oakhaven',
  'Astrid Shieldmaiden',
  'Magnus Hammerfall',
  'Cassian DuPont',
  'Soren Crownguard',
];

const TOURNAMENT_OFFHANDS: Array<WeaponType | null> = [
  'shield',
  'buckler',
  null,
  'heavy_shield',
  null,
  null,
  'buckler',
  null,
];

function getRoundNames(size: TournamentSize): string[] {
  return size === 16
    ? ['Round of 16', 'Quarterfinals', 'Semifinals', 'Grand Final']
    : ['Quarterfinals', 'Semifinals', 'Grand Final'];
}

export function createTournamentBracket(
  size: TournamentSize,
  playerName: string,
  playerCustomization: CharacterCustomization,
  playerWeapon: WeaponType,
  playerOffhand: WeaponType | null,
  arena: ArenaId,
  aiDifficulty: AiDifficulty,
): TournamentBracket {
  const fighters: Record<string, TournamentFighter> = {};
  const orderedIds: string[] = [];

  const playerFighter: TournamentFighter = {
    id: 't_player',
    name: playerName.trim() || 'You',
    seed: 1,
    isPlayer: true,
    archetype: playerCustomization.archetype,
    weapon: playerWeapon,
    offhand: playerOffhand,
    customization: { ...playerCustomization },
    eliminated: false,
  };
  fighters[playerFighter.id] = playerFighter;
  orderedIds.push(playerFighter.id);

  for (let i = 1; i < size; i++) {
    const arch = CHARACTER_ARCHETYPE_LIST[i % CHARACTER_ARCHETYPE_LIST.length];
    const weapon = EXPANSION_PRIMARY_WEAPONS[i % EXPANSION_PRIMARY_WEAPONS.length];
    const canOffhand = weapon !== 'greatsword' && weapon !== 'halberd' && weapon !== 'spear' && weapon !== 'dual_daggers';
    const offhand = canOffhand ? TOURNAMENT_OFFHANDS[i % TOURNAMENT_OFFHANDS.length] : null;
    const id = `t_bot_${i}`;
    fighters[id] = {
      id,
      name: TOURNAMENT_BOT_NAMES[(i - 1) % TOURNAMENT_BOT_NAMES.length],
      seed: i + 1,
      isPlayer: false,
      archetype: arch.id,
      weapon,
      offhand,
      customization: { ...CHARACTER_ARCHETYPES[arch.id].defaultCustomization },
      eliminated: false,
    };
    orderedIds.push(id);
  }

  // Interleave seeds so player starts in Match 0 and faces tough seeds later
  const totalRounds = size === 16 ? 4 : 3;
  const rounds: TournamentMatchNode[][] = [];

  const round0: TournamentMatchNode[] = [];
  for (let m = 0; m < size / 2; m++) {
    const aId = orderedIds[m];
    const bId = orderedIds[size - 1 - m];
    round0.push({
      id: `r0_m${m}`,
      roundIndex: 0,
      matchIndex: m,
      fighterAId: aId,
      fighterBId: bId,
      winnerId: null,
      summaryScore: null,
      status: 'ready',
    });
  }
  rounds.push(round0);

  for (let r = 1; r < totalRounds; r++) {
    const count = size / Math.pow(2, r + 1);
    const roundNodes: TournamentMatchNode[] = [];
    for (let m = 0; m < count; m++) {
      roundNodes.push({
        id: `r${r}_m${m}`,
        roundIndex: r,
        matchIndex: m,
        fighterAId: null,
        fighterBId: null,
        winnerId: null,
        summaryScore: null,
        status: 'pending',
      });
    }
    rounds.push(roundNodes);
  }

  const bracket: TournamentBracket = {
    size,
    arena,
    aiDifficulty,
    fighters,
    rounds,
    championId: null,
    playerEliminated: false,
    roundNames: getRoundNames(size),
  };

  // Auto-resolve any AI-only matches in round 0 up until player needs to play or wait
  resolveCompletedAiBranches(bracket);
  return bracket;
}

export function getNextPlayerMatch(bracket: TournamentBracket): TournamentMatchNode | null {
  if (bracket.championId || bracket.playerEliminated) return null;
  for (const round of bracket.rounds) {
    for (const node of round) {
      if (
        node.status === 'ready' &&
        (node.fighterAId === 't_player' || node.fighterBId === 't_player')
      ) {
        return node;
      }
    }
  }
  return null;
}

export function getTournamentOpponent(
  bracket: TournamentBracket,
  node: TournamentMatchNode,
): TournamentFighter | null {
  const oppId = node.fighterAId === 't_player' ? node.fighterBId : node.fighterAId;
  return oppId ? bracket.fighters[oppId] ?? null : null;
}

function advanceWinner(
  bracket: TournamentBracket,
  node: TournamentMatchNode,
  winnerId: string,
  summaryScore: string,
): void {
  const loserId = node.fighterAId === winnerId ? node.fighterBId : node.fighterAId;
  if (loserId && bracket.fighters[loserId]) {
    bracket.fighters[loserId].eliminated = true;
    if (loserId === 't_player') {
      bracket.playerEliminated = true;
    }
  }
  node.winnerId = winnerId;
  node.summaryScore = summaryScore;
  node.status = 'completed';

  const nextRoundIdx = node.roundIndex + 1;
  if (nextRoundIdx >= bracket.rounds.length) {
    bracket.championId = winnerId;
    return;
  }

  const nextMatchIdx = Math.floor(node.matchIndex / 2);
  const nextNode = bracket.rounds[nextRoundIdx][nextMatchIdx];
  if (node.matchIndex % 2 === 0) {
    nextNode.fighterAId = winnerId;
  } else {
    nextNode.fighterBId = winnerId;
  }

  if (nextNode.fighterAId && nextNode.fighterBId) {
    nextNode.status = 'ready';
  }
}

export function resolveCompletedAiBranches(bracket: TournamentBracket): void {
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const round of bracket.rounds) {
      for (const node of round) {
        if (node.status !== 'ready') continue;
        if (node.fighterAId === 't_player' || node.fighterBId === 't_player') continue;
        if (!node.fighterAId || !node.fighterBId) continue;

        const fA = bracket.fighters[node.fighterAId];
        const fB = bracket.fighters[node.fighterBId];
        if (!fA || !fB) continue;

        const powerA = CHARACTER_ARCHETYPES[fA.archetype].maxHealth + (fA.seed % 3) * 4 + Math.random() * 18;
        const powerB = CHARACTER_ARCHETYPES[fB.archetype].maxHealth + (fB.seed % 3) * 4 + Math.random() * 18;
        const winner = powerA >= powerB ? fA : fB;
        const hpLeft = Math.round(18 + Math.random() * 62);
        advanceWinner(bracket, node, winner.id, `${hpLeft} HP left`);
        progressed = true;
      }
    }
  }
}

export function recordPlayerMatchOutcome(
  bracket: TournamentBracket,
  matchId: string,
  playerWon: boolean,
  hpRemaining: number,
): TournamentBracket {
  const cloned: TournamentBracket = {
    ...bracket,
    fighters: Object.fromEntries(
      Object.entries(bracket.fighters).map(([k, v]) => [k, { ...v }]),
    ),
    rounds: bracket.rounds.map((r) => r.map((n) => ({ ...n }))),
  };

  for (const round of cloned.rounds) {
    for (const node of round) {
      if (node.id === matchId && node.status === 'ready') {
        const oppId = node.fighterAId === 't_player' ? node.fighterBId : node.fighterAId;
        const winnerId = playerWon ? 't_player' : oppId;
        if (winnerId) {
          advanceWinner(
            cloned,
            node,
            winnerId,
            playerWon ? `${Math.max(1, Math.round(hpRemaining))} HP left` : 'Defeated',
          );
          resolveCompletedAiBranches(cloned);
        }
        return cloned;
      }
    }
  }

  return cloned;
}
