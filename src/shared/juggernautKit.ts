import type {
  GameConfig,
  MatchRewardSummary,
  OneVsAllWinner,
  PlayerState,
  RoomState,
  SpriteConfig,
} from './gameTypes.ts';
import { clampResistancesToBalance, createStarterDeckIds } from './gameConfig.ts';

export const DEFAULT_JUGGERNAUT_HP = 5000;

export function isOneVsAllRoom(
  room?: Pick<RoomState, 'gameMode'> | null
): boolean {
  return room?.gameMode === 'one_vs_all';
}

export function isPlayerJuggernaut(
  room: Pick<RoomState, 'gameMode' | 'juggernautId'> | null | undefined,
  player: Pick<PlayerState, 'id' | 'role' | 'isJuggernaut'> | null | undefined
): boolean {
  if (!room || !isOneVsAllRoom(room) || !player) return false;
  if (room.juggernautId) {
    return room.juggernautId === player.id;
  }
  return Boolean(player.isJuggernaut || player.role === 'juggernaut');
}

export function arePlayersOpponents(
  room: Pick<RoomState, 'gameMode' | 'juggernautId'> | null | undefined,
  a: Pick<PlayerState, 'id' | 'role' | 'isJuggernaut'> | null | undefined,
  b: Pick<PlayerState, 'id' | 'role' | 'isJuggernaut'> | null | undefined
): boolean {
  if (!a || !b || a.id === b.id) return false;
  if (!room || !isOneVsAllRoom(room)) return true;
  return isPlayerJuggernaut(room, a) !== isPlayerJuggernaut(room, b);
}

export function applyJuggernautRoleSetup(
  player: PlayerState,
  juggernautConfig: GameConfig,
  customJuggernautSprite?: SpriteConfig | null
): void {
  const jugMaxHp = Math.max(
    100,
    Math.min(
      DEFAULT_JUGGERNAUT_HP,
      Math.round(juggernautConfig.startingHp || DEFAULT_JUGGERNAUT_HP)
    )
  );

  player.role = 'juggernaut';
  player.isJuggernaut = true;
  player.maxHp = jugMaxHp;
  player.hp = jugMaxHp;
  player.staggerThreshold = Math.round(jugMaxHp * 0.36);
  player.shield = 0;

  player.deck = createStarterDeckIds(juggernautConfig);
  player.resistances = juggernautConfig.playerResistances
    ? clampResistancesToBalance(juggernautConfig.playerResistances)
    : player.resistances;
  player.passives = structuredClone(juggernautConfig.passives ?? []);
  if (customJuggernautSprite) {
    player.sprite = structuredClone(customJuggernautSprite);
  }
}

export function applySurvivorRoleSetup(
  player: PlayerState,
  baseHp: number,
  normalSprite?: SpriteConfig | null
): void {
  player.role = 'survivor';
  player.isJuggernaut = false;
  player.maxHp = baseHp;
  player.hp = baseHp;
  player.staggerThreshold = Math.round(baseHp * 0.45);
  player.shield = 0;
  if (normalSprite) {
    player.sprite = structuredClone(normalSprite);
  }
}

export function calculateOneVsAllRewards(
  room: RoomState,
  winningSide: OneVsAllWinner | null | undefined
): Record<string, MatchRewardSummary> {
  const rewards: Record<string, MatchRewardSummary> = {};
  const resolvedWinner: OneVsAllWinner =
    winningSide ??
    (room.players.some((p) => isPlayerJuggernaut(room, p) && p.alive)
      ? 'juggernaut'
      : 'survivors');

  for (const p of room.players) {
    const isJug = isPlayerJuggernaut(room, p);
    const role = isJug ? 'juggernaut' : 'survivor';
    const won =
      (isJug && resolvedWinner === 'juggernaut') ||
      (!isJug && resolvedWinner === 'survivors');

    const baseExp = won ? 160 : 80;
    const dmgExp = Math.min(180, Math.round(p.damageDealt * 0.45));
    const killExp = p.kills * 45;
    const survivalExp = p.alive ? 40 : 0;
    const expGained = baseExp + dmgExp + killExp + survivalExp;

    const baseLunacy = won ? 240 : 100;
    const bonusLunacy =
      p.kills * 40 + (p.alive ? 35 : 0) + Math.min(120, Math.round(p.damageDealt * 0.25));
    const lunacyGained = baseLunacy + bonusLunacy;

    let titleBadge = 'Challenger';
    if (isJug) {
      titleBadge = won ? 'Apex Juggernaut' : 'Fallen Titan';
    } else if (won) {
      titleBadge =
        p.kills > 0 ? 'Juggernaut Slayer' : p.alive ? 'Steadfast Survivor' : 'Sacrificed Victor';
    } else {
      titleBadge = 'Eliminated';
    }

    rewards[p.id] = {
      playerId: p.id,
      playerName: p.name,
      role,
      won,
      kills: p.kills,
      damageDealt: p.damageDealt,
      survived: p.alive,
      expGained,
      lunacyGained,
      titleBadge,
    };
  }

  return rewards;
}

const FIXER_PROGRESS_KEY = 'limbus_fixer_progression_v1';

export interface FixerProgression {
  exp: number;
  level: number;
  lunacy: number;
  matchesPlayed: number;
  wins: number;
  juggernautWins: number;
  survivorWins: number;
  claimedMatchKeys: string[];
}

export function getExpForNextLevel(level: number): number {
  return 250 + Math.max(0, level - 1) * 125;
}

export function loadFixerProgression(): FixerProgression {
  const empty: FixerProgression = {
    exp: 0,
    level: 1,
    lunacy: 0,
    matchesPlayed: 0,
    wins: 0,
    juggernautWins: 0,
    survivorWins: 0,
    claimedMatchKeys: [],
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(FIXER_PROGRESS_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<FixerProgression>;
    return {
      exp: Math.max(0, Number(parsed.exp ?? 0)),
      level: Math.max(1, Number(parsed.level ?? 1)),
      lunacy: Math.max(0, Number(parsed.lunacy ?? 0)),
      matchesPlayed: Math.max(0, Number(parsed.matchesPlayed ?? 0)),
      wins: Math.max(0, Number(parsed.wins ?? 0)),
      juggernautWins: Math.max(0, Number(parsed.juggernautWins ?? 0)),
      survivorWins: Math.max(0, Number(parsed.survivorWins ?? 0)),
      claimedMatchKeys: Array.isArray(parsed.claimedMatchKeys)
        ? parsed.claimedMatchKeys.slice(-24)
        : [],
    };
  } catch {
    return empty;
  }
}

export function recordOneVsAllMatchReward(
  matchKey: string,
  summary: MatchRewardSummary
): { progression: FixerProgression; leveledUp: boolean } {
  const prev = loadFixerProgression();
  if (prev.claimedMatchKeys.includes(matchKey)) {
    return { progression: prev, leveledUp: false };
  }

  let exp = prev.exp + summary.expGained;
  let level = prev.level;
  let leveledUp = false;
  while (exp >= getExpForNextLevel(level)) {
    exp -= getExpForNextLevel(level);
    level += 1;
    leveledUp = true;
  }

  const next: FixerProgression = {
    exp,
    level,
    lunacy: prev.lunacy + summary.lunacyGained,
    matchesPlayed: prev.matchesPlayed + 1,
    wins: prev.wins + (summary.won ? 1 : 0),
    juggernautWins:
      prev.juggernautWins + (summary.won && summary.role === 'juggernaut' ? 1 : 0),
    survivorWins:
      prev.survivorWins + (summary.won && summary.role === 'survivor' ? 1 : 0),
    claimedMatchKeys: [...prev.claimedMatchKeys.slice(-23), matchKey],
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FIXER_PROGRESS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
  }

  return { progression: next, leveledUp };
}
