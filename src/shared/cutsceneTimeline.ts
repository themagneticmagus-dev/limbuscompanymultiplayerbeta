import type {
  AnimationKeyframe,
  AnimationSequence,
  CombatEncounter,
  CombatResolutionPacket,
  GameConfig,
  PlayerState,
} from './gameTypes.ts';
import { getSkillFromConfig } from './gameConfig.ts';

export interface KeyframeSpan {
  keyframeIndex: number;
  startMs: number;
  endMs: number;
  keyframe: AnimationKeyframe;
}

export interface EncounterAttackSchedule {
  attackDurationMs: number;
  keyframeSpans: KeyframeSpan[];
  hitTriggersMs: number[];
}

export interface EncounterTiming {
  encounterId: string;
  introMs: number;
  clashStepMs: number;
  clashStepsCount: number;
  shatterHoldMs: number;
  cutInMs: number;
  hitStepMs: number;
  hitEventsCount: number;
  attackDurationMs: number;
  outroMs: number;
  totalMs: number;
}

export function selectFeaturedEncounters(
  encounters: CombatEncounter[],
  players: PlayerState[]
): CombatEncounter[] {
  if (encounters.length <= 2) return encounters;
  const humanIds = new Set(players.filter((p) => !p.isBot).map((p) => p.id));

  const humanEncounters = encounters.filter(
    (e) =>
      humanIds.has(e.leftPlayerId) ||
      humanIds.has(e.rightPlayerId) ||
      (e.jointInitiatorPlayerId ? humanIds.has(e.jointInitiatorPlayerId) : false)
  );

  if (humanEncounters.length > 0) {
    // Preserve chronological order (clash -> unbreakable/counter/assist/joint combo follow-up)
    return humanEncounters.slice(0, 10);
  }

  return encounters.slice(0, 3);
}

export function resolveEncounterWinAnimation(
  enc: CombatEncounter,
  players: PlayerState[],
  defaultConfig?: GameConfig,
  playerConfigs?: Record<string, GameConfig>,
  juggernautConfigs?: Record<string, GameConfig>
): AnimationSequence | undefined {
  if (!defaultConfig) return undefined;
  const winnerPlayerId =
    enc.winnerSide === 'left' ? enc.leftPlayerId : enc.rightPlayerId;
  const winnerObj = players.find((p) => p.id === winnerPlayerId);
  const winnerConfig = winnerObj?.isJuggernaut
    ? juggernautConfigs?.[winnerPlayerId] ?? defaultConfig
    : winnerObj?.isBot
      ? defaultConfig
      : playerConfigs?.[winnerPlayerId] ?? defaultConfig;

  const winnerSkillId =
    enc.winnerSide === 'left'
      ? enc.leftSkillId
      : enc.rightSkillId ?? enc.leftSkillId;
  const winSkill =
    getSkillFromConfig(winnerConfig, winnerSkillId) ??
    getSkillFromConfig(defaultConfig, winnerSkillId);
  if (!winSkill) return undefined;

  return (
    (winSkill.animationSequenceId
      ? winnerConfig.animationSequences?.[winSkill.animationSequenceId] ??
        defaultConfig.animationSequences?.[winSkill.animationSequenceId]
      : undefined) || winSkill.customAnimation
  );
}

export function resolveEncounterAttackSchedule(
  enc: CombatEncounter,
  winAnimSeq?: AnimationSequence
): EncounterAttackSchedule {
  const hitCount = Math.max(1, enc.hitEvents.length);
  const defaultHitStepMs = hitCount > 5 ? 240 : 320;
  const keyframes = winAnimSeq?.keyframes ?? [];

  if (keyframes.length > 0) {
    const keyframeSpans: KeyframeSpan[] = [];
    let accMs = 0;
    for (let i = 0; i < keyframes.length; i++) {
      const kf = keyframes[i];
      const dur = Math.max(30, Math.round(kf.durationMs || 120));
      keyframeSpans.push({
        keyframeIndex: i,
        startMs: accMs,
        endMs: accMs + dur,
        keyframe: kf,
      });
      accMs += dur;
    }

    const attackDurationMs = Math.max(120, accMs);
    const usedSpanIndices = new Set<number>();
    const hitTriggersMs: number[] = [];
    const hitCountActual = enc.hitEvents.length;

    for (let i = 0; i < hitCountActual; i++) {
      const coinIdx = enc.hitEvents[i]?.coinIndex ?? i;
      let matchedSpan = keyframeSpans.find(
        (sp) =>
          !usedSpanIndices.has(sp.keyframeIndex) &&
          sp.keyframe.hitCoinIndex === coinIdx
      );
      if (!matchedSpan) {
        matchedSpan = keyframeSpans.find(
          (sp) =>
            !usedSpanIndices.has(sp.keyframeIndex) &&
            sp.keyframe.hitCoinIndex === i
        );
      }

      if (matchedSpan) {
        usedSpanIndices.add(matchedSpan.keyframeIndex);
        hitTriggersMs.push(matchedSpan.startMs);
      } else {
        // Fallback: spread unmarked hits across timeline duration
        const ratio = hitCountActual > 1 ? i / hitCountActual : 0;
        hitTriggersMs.push(Math.round(ratio * attackDurationMs));
      }
    }

    return {
      attackDurationMs,
      keyframeSpans,
      hitTriggersMs,
    };
  }

  const attackDurationMs = hitCount * defaultHitStepMs;
  const hitTriggersMs = Array.from(
    { length: enc.hitEvents.length },
    (_, i) => i * defaultHitStepMs
  );

  return {
    attackDurationMs,
    keyframeSpans: [],
    hitTriggersMs,
  };
}

export function computeEncounterTiming(
  enc: CombatEncounter,
  winAnimSeq?: AnimationSequence
): EncounterTiming {
  const isClash = enc.kind === 'clash' && enc.clashSteps.length > 0;
  const clashStepsCount = isClash ? enc.clashSteps.length : 0;
  const hitEventsCount = Math.max(1, enc.hitEvents.length);

  const introMs = isClash ? 240 : 130;
  const clashStepMs = clashStepsCount > 7 ? 190 : 250;
  const shatterHoldMs = isClash ? 280 : 0;
  const cutInMs = enc.egoTriggered
    ? 680
    : enc.encounterType === 'guard_block'
      ? 280
      : 420;
  const hitStepMs = hitEventsCount > 5 ? 240 : 320;
  const schedule = resolveEncounterAttackSchedule(enc, winAnimSeq);
  const attackDurationMs = schedule.attackDurationMs;
  const outroMs = enc.egoTriggered ? 520 : 380;

  const totalMs =
    introMs +
    clashStepsCount * clashStepMs +
    shatterHoldMs +
    cutInMs +
    attackDurationMs +
    outroMs;

  return {
    encounterId: enc.id,
    introMs,
    clashStepMs,
    clashStepsCount,
    shatterHoldMs,
    cutInMs,
    hitStepMs,
    hitEventsCount,
    attackDurationMs,
    outroMs,
    totalMs,
  };
}

export function estimateResolutionPlaybackMs(
  resolution: CombatResolutionPacket,
  players: PlayerState[],
  defaultConfig?: GameConfig,
  playerConfigs?: Record<string, GameConfig>,
  juggernautConfigs?: Record<string, GameConfig>
): number {
  const featured = selectFeaturedEncounters(resolution.encounters, players);
  if (featured.length === 0) return 1400;
  const totalCutscenesMs = featured.reduce((sum, enc) => {
    const winSeq = resolveEncounterWinAnimation(
      enc,
      players,
      defaultConfig,
      playerConfigs,
      juggernautConfigs
    );
    return sum + computeEncounterTiming(enc, winSeq).totalMs;
  }, 0);
  return Math.min(60000, Math.max(2200, totalCutscenesMs + 450));
}
