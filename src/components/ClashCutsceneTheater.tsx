import { useEffect, useMemo, useRef, useState } from 'react';
import { FastForward, Shield, ShieldAlert, Swords, Wind, Zap } from 'lucide-react';
import type {
  AnimationSequence,
  AttackVfxConfig,
  CoinConfig,
  CoinFlipResult,
  CombatEncounter,
  CombatResolutionPacket,
  CustomStatusDefinition,
  GameConfig,
  GraphicsQuality,
  PlayerState,
  Skill,
  SpriteConfig,
} from '../shared/gameTypes.ts';
import {
  SIN_COLORS,
  STATUS_META,
  getSkillFromConfig,
  skillUsesAttackType,
} from '../shared/gameConfig.ts';
import {
  computeEncounterTiming,
  resolveEncounterAttackSchedule,
  resolveEncounterWinAnimation,
  selectFeaturedEncounters,
} from '../shared/cutsceneTimeline.ts';
import {
  playAttackHitSfx,
  playClashBreakSfx,
  playClashPingSfx,
  playSfx,
} from '../audio/sfxEngine.ts';
import { FighterSprite, collectPlayerActiveAuras } from './FighterSprite.tsx';

interface ClashCutsceneTheaterProps {
  resolution: CombatResolutionPacket;
  players: PlayerState[];
  config: GameConfig;
  defaultConfig?: GameConfig;
  playerConfigs?: Record<string, GameConfig>;
  juggernautConfigs?: Record<string, GameConfig>;
  muted: boolean;
  lowLagMode?: boolean;
  graphicsQuality?: GraphicsQuality;
  targetFps?: number;
  onSkip?: () => void;
}

type CutsceneSubPhase =
  | 'INTRO'
  | 'CLASH'
  | 'SHATTER'
  | 'CUTIN'
  | 'ATTACK'
  | 'OUTRO';

interface PlaybackCursor {
  done: boolean;
  encounterIndex: number;
  subPhase: CutsceneSubPhase;
  clashStepIndex: number;
  hitIndex: number;
  keyframeIndex: number;
}

function resolveCursor(
  featured: CombatEncounter[],
  winAnims: Array<AnimationSequence | undefined>,
  elapsedMs: number
): PlaybackCursor {
  if (featured.length === 0) {
    return {
      done: true,
      encounterIndex: 0,
      subPhase: 'OUTRO',
      clashStepIndex: 0,
      hitIndex: -1,
      keyframeIndex: 0,
    };
  }

  let acc = 0;
  for (let i = 0; i < featured.length; i++) {
    const enc = featured[i];
    const winSeq = winAnims[i];
    const t = computeEncounterTiming(enc, winSeq);
    if (elapsedMs < acc + t.totalMs) {
      const local = elapsedMs - acc;
      if (local < t.introMs) {
        return {
          done: false,
          encounterIndex: i,
          subPhase: 'INTRO',
          clashStepIndex: 0,
          hitIndex: -1,
          keyframeIndex: 0,
        };
      }
      const afterIntro = local - t.introMs;
      const clashDuration = t.clashStepsCount * t.clashStepMs;
      if (t.clashStepsCount > 0 && afterIntro < clashDuration) {
        const idx = Math.min(
          t.clashStepsCount - 1,
          Math.floor(afterIntro / t.clashStepMs)
        );
        return {
          done: false,
          encounterIndex: i,
          subPhase: 'CLASH',
          clashStepIndex: idx,
          hitIndex: -1,
          keyframeIndex: 0,
        };
      }
      const afterClash = afterIntro - clashDuration;
      if (t.shatterHoldMs > 0 && afterClash < t.shatterHoldMs) {
        return {
          done: false,
          encounterIndex: i,
          subPhase: 'SHATTER',
          clashStepIndex: Math.max(0, t.clashStepsCount - 1),
          hitIndex: -1,
          keyframeIndex: 0,
        };
      }
      const afterShatter = afterClash - t.shatterHoldMs;
      if (afterShatter < t.cutInMs) {
        return {
          done: false,
          encounterIndex: i,
          subPhase: 'CUTIN',
          clashStepIndex: Math.max(0, t.clashStepsCount - 1),
          hitIndex: -1,
          keyframeIndex: 0,
        };
      }
      const afterCutIn = afterShatter - t.cutInMs;
      const schedule = resolveEncounterAttackSchedule(enc, winSeq);
      if (afterCutIn < schedule.attackDurationMs) {
        let hIdx = -1;
        for (let h = 0; h < schedule.hitTriggersMs.length; h++) {
          if (afterCutIn >= schedule.hitTriggersMs[h]) {
            hIdx = h;
          }
        }
        let kfIdx = 0;
        if (schedule.keyframeSpans.length > 0) {
          const found = schedule.keyframeSpans.find(
            (sp) => afterCutIn >= sp.startMs && afterCutIn < sp.endMs
          );
          kfIdx = found
            ? found.keyframeIndex
            : schedule.keyframeSpans.length - 1;
        } else if (hIdx >= 0) {
          kfIdx = hIdx;
        }
        return {
          done: false,
          encounterIndex: i,
          subPhase: 'ATTACK',
          clashStepIndex: Math.max(0, t.clashStepsCount - 1),
          hitIndex: hIdx,
          keyframeIndex: kfIdx,
        };
      }
      return {
        done: false,
        encounterIndex: i,
        subPhase: 'OUTRO',
        clashStepIndex: Math.max(0, t.clashStepsCount - 1),
        hitIndex: Math.max(0, enc.hitEvents.length - 1),
        keyframeIndex: Math.max(0, (winSeq?.keyframes?.length ?? 1) - 1),
      };
    }
    acc += t.totalMs;
  }

  return {
    done: true,
    encounterIndex: featured.length - 1,
    subPhase: 'OUTRO',
    clashStepIndex: 0,
    hitIndex: 0,
    keyframeIndex: 0,
  };
}

function PowerDiamond({
  power,
  sinColor,
  coinPower,
  broken,
}: {
  power: number;
  sinColor: string;
  coinPower: number;
  broken?: boolean;
}) {
  return (
    <div
      className={`relative flex flex-col items-center select-none transition-opacity duration-200 ${
        broken ? 'opacity-30 grayscale' : 'opacity-100'
      }`}
    >
      <span className="font-mono-tabular text-[10px] font-bold text-[#fef08a] mb-0.5">
        {coinPower >= 0 ? `+${coinPower}` : coinPower}
      </span>
      <div
        className="w-10 h-10 sm:w-12 sm:h-12 rotate-45 rounded-sm flex items-center justify-center shadow-lg border-2"
        style={{
          backgroundColor: '#120709',
          borderColor: sinColor,
          boxShadow: broken ? undefined : `0 0 14px ${sinColor}55`,
        }}
      >
        <span className="-rotate-45 font-mono-tabular text-lg sm:text-xl font-extrabold text-[#fef08a] leading-none">
          {power}
        </span>
      </div>
    </div>
  );
}

function CoinRow({
  totalCoins,
  remainingCoins,
  flips,
  coinConfigs,
}: {
  totalCoins: number;
  remainingCoins: number;
  flips?: CoinFlipResult[];
  coinConfigs?: Array<CoinConfig | undefined>;
}) {
  const brokenCount = Math.max(0, totalCoins - remainingCoins);
  return (
    <div className="flex items-center justify-center flex-wrap gap-1 max-w-[140px] sm:max-w-[200px]">
      {Array.from({ length: totalCoins }).map((_, idx) => {
        const isBroken = idx >= totalCoins - brokenCount;
        const flip = flips?.[idx];
        const isHeads = flip ? flip.isHeads : null;
        const cfg = coinConfigs?.[idx];
        const isUnbreakable = Boolean(cfg?.unbreakable);
        const isReusable = Boolean(cfg?.reusable);

        let cls = isUnbreakable
          ? 'bg-[#7f1d1d] text-[#fecaca] border border-[#ef4444]'
          : 'bg-[#3b151a] text-[#fde68a] border border-[#eab308]/50';

        if (isBroken) {
          cls = isUnbreakable
            ? 'bg-[#450a0a] text-[#fca5a5] border border-[#ef4444] opacity-75'
            : 'bg-[#12080a] text-[#6b474b] opacity-35 line-through';
        } else if (isHeads === true) {
          cls = isUnbreakable
            ? 'bg-[#ef4444] text-white font-bold ring-1 ring-[#fca5a5]'
            : 'bg-[#eab308] text-[#080607] font-bold';
        } else if (isHeads === false) {
          cls = isUnbreakable
            ? 'bg-[#3b0709] text-[#fca5a5] border border-[#ef4444]'
            : 'bg-[#180a0d] text-[#a88b7f] border border-[#52242a]';
        }

        if (isReusable && !isBroken) {
          cls += ' ring-1 ring-[#34d399]/75';
        }

        return (
          <div
            key={idx}
            className={`${
              totalCoins > 5 ? 'w-3 h-3 text-[8px]' : 'w-3.5 h-3.5 text-[9px]'
            } rounded-full flex items-center justify-center font-mono-tabular ${cls}`}
            title={
              isUnbreakable && isReusable
                ? 'Unbreakable + Reusable Coin'
                : isUnbreakable
                  ? 'Unbreakable Coin'
                  : isReusable
                    ? 'Reusable Coin'
                    : undefined
            }
          >
            {isBroken
              ? isUnbreakable
                ? '!'
                : '×'
              : isHeads === true
                ? '●'
                : isHeads === false
                  ? '○'
                  : isReusable
                    ? '↻'
                    : ''}
          </div>
        );
      })}
    </div>
  );
}

function formatSkillBannerEffect(
  skill: Skill,
  activatedConditionals: string[],
  customStatuses?: Record<string, CustomStatusDefinition>
): string {
  const parts: string[] = [];
  for (const app of skill.effects.statusApplications ?? []) {
    const meta = STATUS_META[app.status];
    const statusLabel =
      meta?.label ?? customStatuses?.[app.status]?.name ?? app.status;
    const coinLabel =
      app.coinIndex !== undefined ? `[Coin ${app.coinIndex + 1}]` : '[On Hit]';
    parts.push(
      `${coinLabel} ${app.target === 'self' ? 'Self ' : 'Inflict '}${statusLabel} +${app.potency}/${app.count}`
    );
  }
  if (skill.effects.tremorBurst) {
    parts.push(`Tremor Burst ×${skill.effects.tremorBurst}`);
  }
  if (skill.effects.healOnHit) {
    parts.push(`Heal +${skill.effects.healOnHit}`);
  }
  if (skill.effects.onClashWinSp) {
    parts.push(`Clash Win +${skill.effects.onClashWinSp} SP`);
  }
  for (const sup of skill.effects.supportApplications ?? []) {
    const coinLabel =
      sup.coinIndex !== undefined ? `[Coin ${sup.coinIndex + 1}]` : '[On Hit]';
    const amtLabel =
      sup.kind === 'heal_hp'
        ? `+${sup.amount} HP`
        : sup.kind === 'gain_shield'
          ? `+${sup.amount} Shield`
          : `+${sup.amount} SP`;
    parts.push(`${coinLabel} ${sup.target === 'self' ? 'Self ' : 'Tgt '}${amtLabel}`);
  }
  if (activatedConditionals.length > 0) {
    parts.push(activatedConditionals[0]);
  }
  return parts.join(' · ');
}

export function ClashCutsceneTheater({
  resolution,
  players,
  config,
  defaultConfig,
  playerConfigs,
  juggernautConfigs,
  muted,
  lowLagMode = false,
  graphicsQuality,
  targetFps = 60,
  onSkip,
}: ClashCutsceneTheaterProps) {
  const resolvedQuality: GraphicsQuality =
    graphicsQuality ?? (lowLagMode ? 'low' : 'high');
  const effectiveLowLag = resolvedQuality === 'low';
  const featured = useMemo(
    () => selectFeaturedEncounters(resolution.encounters, players),
    [resolution.encounters, players]
  );

  const [elapsedMs, setElapsedMs] = useState(0);
  const [skippedLocally, setSkippedLocally] = useState(false);
  const lastAudioCueRef = useRef<string>('');
  const lastHitSfxRef = useRef<string>('');

  const playerLookup = useMemo(() => {
    const map = new Map<string, PlayerState>();
    for (const p of players) map.set(p.id, p);
    for (const p of resolution.updatedPlayers) {
      if (!map.has(p.id)) map.set(p.id, p);
    }
    return map;
  }, [players, resolution.updatedPlayers]);

  const winAnims = useMemo(
    () =>
      featured.map((enc) =>
        resolveEncounterWinAnimation(
          enc,
          [...playerLookup.values()],
          defaultConfig ?? config,
          playerConfigs,
          juggernautConfigs
        )
      ),
    [featured, playerLookup, defaultConfig, config, playerConfigs, juggernautConfigs]
  );

  useEffect(() => {
    setElapsedMs(0);
    setSkippedLocally(false);
    lastAudioCueRef.current = '';
    lastHitSfxRef.current = '';

    if (featured.length === 0) return;

    let rafId = 0;
    const startTime = performance.now();
    const minFrameDelta = 1000 / Math.max(15, Math.min(144, targetFps || 60));
    let lastPush = 0;

    const tick = (now: number) => {
      if (now - lastPush >= minFrameDelta) {
        lastPush = now;
        setElapsedMs(now - startTime);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(rafId);
  }, [resolution, featured.length, targetFps]);

  const cursor = useMemo(
    () =>
      skippedLocally
        ? {
            done: true,
            encounterIndex: Math.max(0, featured.length - 1),
            subPhase: 'OUTRO' as const,
            clashStepIndex: 0,
            hitIndex: 0,
            keyframeIndex: 0,
          }
        : resolveCursor(featured, winAnims, elapsedMs),
    [skippedLocally, featured, winAnims, elapsedMs]
  );

  const currentEncounter = featured[cursor.encounterIndex];

  // Play synchronized clash pings, shatter cracks, voicelines, keyframe SFX, and coin hit SFX
  useEffect(() => {
    if (cursor.done || !currentEncounter) return;
    const cueKey = `${cursor.encounterIndex}:${cursor.subPhase}:${cursor.clashStepIndex}:${cursor.keyframeIndex}`;
    const hitKey = `${cursor.encounterIndex}:${cursor.subPhase}:${cursor.hitIndex}`;
    const isNewCue = lastAudioCueRef.current !== cueKey;
    const isNewHit = lastHitSfxRef.current !== hitKey;
    if (!isNewCue && !isNewHit) return;
    lastAudioCueRef.current = cueKey;
    lastHitSfxRef.current = hitKey;

    const fallbackConfig = defaultConfig ?? config;
    const winnerPlayerId =
      currentEncounter.winnerSide === 'left'
        ? currentEncounter.leftPlayerId
        : currentEncounter.rightPlayerId;
    const winnerPlayerObj = playerLookup.get(winnerPlayerId);
    const leftPlayerObj = playerLookup.get(currentEncounter.leftPlayerId);
    const resolveFighterConfig = (
      pObj: PlayerState | undefined,
      pid: string
    ): GameConfig =>
      pObj?.isJuggernaut
        ? juggernautConfigs?.[pid] ?? fallbackConfig
        : pObj?.isBot
          ? fallbackConfig
          : playerConfigs?.[pid] ?? fallbackConfig;
    const winnerConfig = resolveFighterConfig(winnerPlayerObj, winnerPlayerId);
    const leftCueConfig = resolveFighterConfig(
      leftPlayerObj,
      currentEncounter.leftPlayerId
    );

    const winnerSkillId =
      currentEncounter.winnerSide === 'left'
        ? currentEncounter.leftSkillId
        : currentEncounter.rightSkillId ?? currentEncounter.leftSkillId;
    const winSkill =
      getSkillFromConfig(winnerConfig, winnerSkillId) ??
      getSkillFromConfig(fallbackConfig, winnerSkillId);
    const winAnimSeq = winAnims[cursor.encounterIndex];

    if (cursor.subPhase === 'CLASH' && isNewCue) {
      const step = currentEncounter.clashSteps[cursor.clashStepIndex];
      playClashPingSfx(
        leftCueConfig.eventSfx.coinFlip,
        cursor.clashStepIndex,
        muted
      );
      if (step?.shatteredSide) {
        setTimeout(
          () => playClashBreakSfx(winnerConfig.eventSfx.coinBreak, muted),
          90
        );
      }
    } else if (cursor.subPhase === 'CUTIN' && isNewCue) {
      if (currentEncounter.egoTriggered && winSkill?.egoCutscene?.sfx?.customAudioDataUrl) {
        playSfx(winSkill.egoCutscene.sfx, muted);
      }
      if (winAnimSeq?.voicelineSfx?.customAudioDataUrl) {
        playSfx(winAnimSeq.voicelineSfx, muted);
      }
      playSfx(winnerConfig.eventSfx.clashWin, muted);
    } else if (cursor.subPhase === 'ATTACK') {
      const activeKf =
        winAnimSeq?.keyframes && winAnimSeq.keyframes.length > 0
          ? winAnimSeq.keyframes[cursor.keyframeIndex % winAnimSeq.keyframes.length]
          : null;

      if (isNewCue && activeKf) {
        if (activeKf.customSfx?.customAudioDataUrl && activeKf.sfxCue !== 'none') {
          playSfx(activeKf.customSfx, muted);
        } else if (activeKf.sfxCue && activeKf.sfxCue !== 'none' && activeKf.sfxCue !== 'custom') {
          if (activeKf.sfxCue === 'clash') {
            playClashPingSfx({ volume: 0.7 }, cursor.keyframeIndex, muted);
          } else if (activeKf.sfxCue === 'hit') {
            playAttackHitSfx({ volume: 0.8 }, 'slash', muted);
          } else if (activeKf.sfxCue === 'heavy') {
            playAttackHitSfx({ volume: 0.9 }, 'blunt', muted);
          } else if (activeKf.sfxCue === 'whoosh') {
            playAttackHitSfx({ volume: 0.5 }, 'pierce', muted);
          }
        }
      }
      if (
        isNewHit &&
        cursor.hitIndex >= 0 &&
        winSkill &&
        (!activeKf || activeKf.sfxCue === 'none')
      ) {
        playAttackHitSfx(winSkill.sfx, winSkill.attackType, muted);
      }
    }
  }, [cursor, currentEncounter, config, defaultConfig, playerConfigs, juggernautConfigs, playerLookup, winAnims, muted]);

  if (cursor.done || !currentEncounter) {
    return (
      <div className="relative rounded overflow-hidden p-3 sm:p-4 bg-[#0e0608] flex-1 min-h-[260px] flex flex-col justify-between gap-3">
        {config.arenaBackgroundUrl && (
          <>
            <img
              src={config.arenaBackgroundUrl}
              alt="Arena backdrop"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-30"
            />
            <div className="absolute inset-0 bg-[#080607]/80" />
          </>
        )}

        <div className="relative z-10 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm sm:text-base font-semibold text-[#facc15]">
              Turn {resolution.turn} Resolution Complete
            </h3>
            <span className="text-[11px] font-mono-tabular text-[#cbb5a2]">
              Advancing turn...
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-[260px] overflow-y-auto">
            {resolution.encounters.map((enc) => (
              <div
                key={enc.id}
                className="px-2.5 py-2 rounded bg-[#16080b]/95 text-xs text-[#e8d9cb] space-y-0.5"
              >
                <div className="font-medium text-[#f5ebd6]">{enc.summaryText}</div>
                {enc.activatedConditionals.length > 0 && (
                  <div className="text-[11px] text-[#facc15]">
                    {enc.activatedConditionals.join(' · ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const fallbackConfig = defaultConfig ?? config;
  const leftPlayer = playerLookup.get(currentEncounter.leftPlayerId);
  const rightPlayer = playerLookup.get(currentEncounter.rightPlayerId);
  const leftConfig = leftPlayer?.isJuggernaut
    ? juggernautConfigs?.[currentEncounter.leftPlayerId] ?? fallbackConfig
    : leftPlayer?.isBot
      ? fallbackConfig
      : playerConfigs?.[currentEncounter.leftPlayerId] ?? fallbackConfig;
  const rightConfig = rightPlayer?.isJuggernaut
    ? juggernautConfigs?.[currentEncounter.rightPlayerId] ?? fallbackConfig
    : rightPlayer?.isBot
      ? fallbackConfig
      : playerConfigs?.[currentEncounter.rightPlayerId] ?? fallbackConfig;
  const leftSkill =
    getSkillFromConfig(leftConfig, currentEncounter.leftSkillId) ??
    getSkillFromConfig(fallbackConfig, currentEncounter.leftSkillId);
  const rightSkill = currentEncounter.rightSkillId
    ? getSkillFromConfig(rightConfig, currentEncounter.rightSkillId) ??
      getSkillFromConfig(fallbackConfig, currentEncounter.rightSkillId)
    : undefined;

  if (!leftPlayer || !rightPlayer || !leftSkill) {
    return null;
  }

  const isWinnerLeft = currentEncounter.winnerSide === 'left';
  const winnerPlayer = isWinnerLeft ? leftPlayer : rightPlayer;
  const loserPlayer = isWinnerLeft ? rightPlayer : leftPlayer;
  const winningSkill =
    isWinnerLeft || !rightSkill ? leftSkill : rightSkill;
  const winningSin = SIN_COLORS[winningSkill.affinity];

  const isClashTheater =
    cursor.subPhase === 'INTRO' ||
    cursor.subPhase === 'CLASH' ||
    cursor.subPhase === 'SHATTER';

  const isAttackTheater =
    cursor.subPhase === 'CUTIN' ||
    cursor.subPhase === 'ATTACK' ||
    cursor.subPhase === 'OUTRO';

  const activeClashStep =
    currentEncounter.clashSteps[cursor.clashStepIndex] ?? null;

  // Values during CLASH cutscene
  const leftCoinsRem = activeClashStep
    ? activeClashStep.leftCoinsRemaining
    : leftSkill.coinCount;
  const rightCoinsRem = activeClashStep
    ? activeClashStep.rightCoinsRemaining
    : rightSkill?.coinCount ?? 0;

  const leftClashPower = activeClashStep
    ? activeClashStep.leftTotalPower
    : leftSkill.basePower + Math.max(0, leftSkill.coinPower) * leftSkill.coinCount;
  const rightClashPower = activeClashStep
    ? activeClashStep.rightTotalPower
    : rightSkill
      ? rightSkill.basePower + Math.max(0, rightSkill.coinPower) * rightSkill.coinCount
      : 0;

  // Values during ATTACK cutscene (winner attacking loser)
  const revealedHits =
    cursor.subPhase === 'CUTIN' || cursor.hitIndex < 0
      ? []
      : currentEncounter.hitEvents.slice(0, cursor.hitIndex + 1);
  const currentHit =
    (cursor.subPhase === 'ATTACK' || cursor.subPhase === 'OUTRO') &&
    cursor.hitIndex >= 0
      ? currentEncounter.hitEvents[cursor.hitIndex] ?? null
      : null;

  const runningTotalDamage = revealedHits.reduce((s, h) => s + h.damage, 0);
  const liveLoserHp = Math.max(
    0,
    currentEncounter.defenderHpBefore - runningTotalDamage
  );
  const loserHpPct = Math.max(
    0,
    Math.min(100, (liveLoserHp / loserPlayer.maxHp) * 100)
  );

  const egoCutscene =
    currentEncounter.egoTriggered && isAttackTheater
      ? winningSkill.egoCutscene
      : undefined;

  const winnerAttackSprite: SpriteConfig = egoCutscene?.attackerSprite?.customImageUrl
    ? egoCutscene.attackerSprite
    : winningSkill.skillSprite?.customImageUrl
      ? {
          customImageUrl: winningSkill.skillSprite.customImageUrl,
          customImageName: winningSkill.skillSprite.customImageName,
          mediaKind: winningSkill.skillSprite.mediaKind,
          scale: winningSkill.skillSprite.scale,
          flipX: winningSkill.skillSprite.flipX,
        }
      : winnerPlayer.sprite;

  const loserAttackSprite: SpriteConfig = egoCutscene?.targetSprite?.customImageUrl
    ? egoCutscene.targetSprite
    : loserPlayer.sprite;

  const winnerConfig = isWinnerLeft ? leftConfig : rightConfig;
  const loserConfig = isWinnerLeft ? rightConfig : leftConfig;
  const allStatusMaps = [
    fallbackConfig.customStatuses,
    config.customStatuses,
    loserConfig.customStatuses,
    winnerConfig.customStatuses,
    ...Object.values(playerConfigs ?? {}).map((c) => c.customStatuses),
    ...Object.values(juggernautConfigs ?? {}).map((c) => c.customStatuses),
  ];
  const mergedCustomStatuses = Object.assign(
    {},
    ...allStatusMaps.map((m) => m ?? {})
  ) as Record<string, CustomStatusDefinition>;

  const leftAuras = collectPlayerActiveAuras(leftPlayer, mergedCustomStatuses);
  const rightAuras = collectPlayerActiveAuras(rightPlayer, mergedCustomStatuses);
  const winnerAuras = isWinnerLeft ? leftAuras : rightAuras;
  const loserAuras = isWinnerLeft ? rightAuras : leftAuras;

  const effectBanner = formatSkillBannerEffect(
    winningSkill,
    currentEncounter.activatedConditionals,
    mergedCustomStatuses
  );

  const hitStatusTags: string[] = [];
  if (currentHit) {
    if (currentHit.evaded) hitStatusTags.push('DODGED');
    if (currentHit.isCracked) hitStatusTags.push('CRACKED UNBREAKABLE');
    if (currentHit.isReuse) hitStatusTags.push('REUSE HIT');
    if ((currentHit.shieldGained ?? 0) > 0) {
      hitStatusTags.push(`+${currentHit.shieldGained} SHIELD`);
    }
    if ((currentHit.blockedByShield ?? 0) > 0) {
      hitStatusTags.push(`Shielded ${currentHit.blockedByShield}`);
    }
    if (
      currentHit.resistanceMult !== undefined &&
      currentHit.resistanceMult !== 1
    ) {
      hitStatusTags.push(
        currentHit.resistanceMult > 1
          ? `WEAK ${currentHit.resistanceMult}x`
          : `RESIST ${currentHit.resistanceMult}x`
      );
    }
    for (const inf of currentHit.inflictedStatuses ?? []) {
      const meta = STATUS_META[inf.status];
      const stLabel =
        meta?.label ?? mergedCustomStatuses[inf.status]?.name ?? inf.status;
      hitStatusTags.push(
        `${inf.target === 'self' ? 'Self ' : '+'}${stLabel} ${inf.potency}/${inf.count}`
      );
    }
    for (const sup of currentHit.inflictedSupport ?? []) {
      const label =
        sup.kind === 'heal_hp'
          ? `+${sup.amount} HP`
          : sup.kind === 'gain_shield'
            ? `+${sup.amount} Shield`
            : `+${sup.amount} SP`;
      hitStatusTags.push(`${sup.target === 'self' ? 'Self ' : 'Tgt '}${label}`);
    }
    if (currentHit.triggeredRupture > 0)
      hitStatusTags.push(`Rupture +${currentHit.triggeredRupture}`);
    if (currentHit.triggeredSinkingSp > 0)
      hitStatusTags.push(`-${currentHit.triggeredSinkingSp} SP`);
    if (currentHit.triggeredTremorBurst > 0) hitStatusTags.push('Tremor Burst');
    if (currentHit.appliedStagger) hitStatusTags.push('STAGGERED!');
  }

  const leftClashDisplayHp =
    !isWinnerLeft ? currentEncounter.defenderHpBefore : leftPlayer.hp;
  const rightClashDisplayHp =
    isWinnerLeft ? currentEncounter.defenderHpBefore : rightPlayer.hp;
  const winnerAnimSeq = winAnims[cursor.encounterIndex];
  const activeKeyframe =
    winnerAnimSeq && winnerAnimSeq.keyframes && winnerAnimSeq.keyframes.length > 0
      ? winnerAnimSeq.keyframes[cursor.keyframeIndex % winnerAnimSeq.keyframes.length]
      : null;

  const activeAttackVfx: AttackVfxConfig | undefined =
    egoCutscene?.vfx?.customImageUrl
      ? egoCutscene.vfx
      : winningSkill.attackVfx?.customImageUrl
        ? winningSkill.attackVfx
        : skillUsesAttackType(winningSkill) &&
            winnerConfig.attackVfx?.[winningSkill.attackType]?.customImageUrl
          ? winnerConfig.attackVfx[winningSkill.attackType]
          : undefined;

  const stageBackdropUrl = egoCutscene?.backdropUrl || config.arenaBackgroundUrl;
  const stageFloorUrl = egoCutscene?.floorUrl || config.arenaFloorUrl;

  const backdropOpacity =
    egoCutscene?.backdropOpacity ?? (egoCutscene?.backdropUrl ? 0.75 : 0.5);
  const backdropBlur = egoCutscene?.backdropBlur ?? 0;
  const backdropBrightness = egoCutscene?.backdropBrightness ?? 1;
  const backdropTint = egoCutscene?.backdropTint;
  const backdropTintOpacity = egoCutscene?.backdropTintOpacity ?? 0.45;
  const floorOpacity =
    egoCutscene?.floorOpacity ?? (egoCutscene?.floorUrl ? 0.8 : 0.65);

  return (
    <div
      className="relative rounded overflow-hidden bg-[#0b0507] flex-1 min-h-[240px] sm:min-h-[380px] flex flex-col justify-between p-2 sm:p-4 select-none"
      style={{
        perspective: '1100px',
        boxShadow: egoCutscene
          ? `inset 0 0 60px ${winningSin.primary}44`
          : undefined,
      }}
    >
      {/* 2.5D Arena Backdrop & Tilted Floor Plane */}
      {stageBackdropUrl ? (
        <>
          <img
            src={stageBackdropUrl}
            alt="Combat stage"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover transition-opacity duration-300"
            style={{
              opacity: backdropOpacity,
              filter:
                backdropBlur > 0 || backdropBrightness !== 1
                  ? `blur(${backdropBlur}px) brightness(${backdropBrightness})`
                  : undefined,
            }}
          />
          {backdropTint && (
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundColor: backdropTint,
                opacity: backdropTintOpacity,
                mixBlendMode: 'color',
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-[#080607]/65 via-[#080607]/25 to-[#080607]/90 pointer-events-none" />
        </>
      ) : (
        <div
          className="absolute inset-0"
          style={{
            background:
              egoCutscene?.backdropStyle ||
              (egoCutscene
                ? `radial-gradient(circle at 50% 40%, ${winningSin.primary}44 0%, #17060b 58%, #060304 100%)`
                : resolvedQuality === 'ultra' || resolvedQuality === 'high'
                  ? 'radial-gradient(circle at 50% 38%, #361016 0%, #15070a 56%, #060304 100%)'
                  : 'radial-gradient(circle at 50% 45%, #2a0d12 0%, #120608 55%, #070405 100%)'),
            opacity: backdropOpacity,
            filter:
              backdropBlur > 0 || backdropBrightness !== 1
                ? `blur(${backdropBlur}px) brightness(${backdropBrightness})`
                : undefined,
          }}
        >
          {backdropTint && (
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundColor: backdropTint,
                opacity: backdropTintOpacity,
                mixBlendMode: 'color',
              }}
            />
          )}
        </div>
      )}

      {/* 2.5D Tilted Floor Layer */}
      <div
        className="pointer-events-none absolute inset-x-[-20%] bottom-[-38%] h-[78%] origin-bottom"
        style={{
          transform: 'rotateX(62deg)',
          transformStyle: 'preserve-3d',
        }}
      >
        {stageFloorUrl ? (
          <img
            src={stageFloorUrl}
            alt="Arena floor"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
            style={{ opacity: floorOpacity }}
          />
        ) : (
          <div
            className="w-full h-full arena-floor-grid bg-gradient-to-t from-[#1f0a0e]/80 via-[#120608]/55 to-transparent"
            style={{ opacity: floorOpacity }}
          />
        )}
      </div>

      {/* High / Ultra graphics atmospheric lighting */}
      {(resolvedQuality === 'high' || resolvedQuality === 'ultra' || Boolean(egoCutscene)) && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: egoCutscene
              ? `radial-gradient(circle at 50% 45%, ${winningSin.primary}28 0%, transparent 60%), radial-gradient(circle at 50% 50%, transparent 45%, rgba(0,0,0,0.65) 100%)`
              : resolvedQuality === 'ultra'
                ? 'radial-gradient(circle at 50% 45%, rgba(250,204,21,0.09) 0%, transparent 55%), radial-gradient(circle at 50% 50%, transparent 45%, rgba(0,0,0,0.68) 100%)'
                : 'radial-gradient(circle at 50% 50%, transparent 55%, rgba(0,0,0,0.45) 100%)',
          }}
        />
      )}

      {/* Horizon perspective floor line */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[26%] h-px bg-[#e8d9cb]/15" />

      {/* Top Cutscene Bar */}
      <div className="relative z-30 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] sm:text-xs font-mono-tabular text-[#fde68a]">
          <span className="font-bold text-[#facc15]">
            {cursor.encounterIndex + 1}/{featured.length}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {isClashTheater
              ? currentEncounter.encounterType === 'evade_clash'
                ? 'EVADE CLASH'
                : 'CLASH CUTSCENE'
              : egoCutscene
                ? `E.G.O AWAKENING · ${egoCutscene.title || winningSkill.name}`
                : currentEncounter.encounterType === 'joint_combo'
                  ? currentEncounter.jointComboLabel || 'JOINT COMBO!'
                  : currentEncounter.encounterType === 'assist_followup'
                    ? currentEncounter.jointComboLabel || 'ASSIST ATTACK'
                    : currentEncounter.encounterType === 'unbreakable_followup'
                      ? 'UNBREAKABLE FOLLOW-UP'
                      : currentEncounter.encounterType === 'counter_followup'
                        ? 'COUNTER ATTACK'
                        : currentEncounter.encounterType === 'guard_block'
                          ? 'GUARD DEFENSE'
                          : currentEncounter.encounterType === 'evade_clash'
                            ? 'EVADED!'
                            : currentEncounter.kind === 'clash'
                              ? 'WINNER STRIKE'
                              : 'UNOPPOSED STRIKE'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setSkippedLocally(true);
            onSkip?.();
          }}
          className="px-2.5 py-1 rounded bg-[#220b0f]/90 hover:bg-[#381219] text-[#fef08a] text-[11px] font-semibold inline-flex items-center gap-1"
        >
          <FastForward className="w-3 h-3" />
          Skip
        </button>
      </div>

      {/* PHASE 1: 1v1 CLASH CUTSCENE */}
      {isClashTheater && (
        <div className="relative z-20 flex-1 flex flex-col justify-center gap-2 sm:gap-4 my-1">
          {/* Skill Power Headers */}
          <div className="grid grid-cols-3 items-start gap-1 sm:gap-4 max-w-3xl w-full mx-auto">
            {/* Left Skill Header */}
            <div className="flex flex-col items-center gap-1">
              <div className="text-[11px] sm:text-xs font-semibold text-[#f5ebd6] text-center truncate max-w-full">
                {leftSkill.name}
              </div>
              <CoinRow
                totalCoins={leftSkill.coinCount}
                remainingCoins={leftCoinsRem}
                flips={activeClashStep?.leftFlips}
                coinConfigs={leftSkill.coinConfigs}
              />
              <PowerDiamond
                power={leftClashPower}
                sinColor={SIN_COLORS[leftSkill.affinity].primary}
                coinPower={leftSkill.coinPower}
                broken={cursor.subPhase === 'SHATTER' && !isWinnerLeft}
              />
            </div>

            {/* Center Fiery Clash Counter */}
            <div className="flex flex-col items-center justify-center pt-3 sm:pt-4">
              {cursor.subPhase === 'SHATTER' ? (
                <div className="text-center animate-spark-pop">
                  <div className="text-xs sm:text-sm font-extrabold tracking-wide text-[#facc15]">
                    CLASH WIN!
                  </div>
                  <div className="text-[11px] text-[#fef08a] font-semibold truncate max-w-[110px]">
                    {winnerPlayer.name}
                  </div>
                </div>
              ) : (
                <div
                  key={`clash-${cursor.clashStepIndex}`}
                  className="relative flex flex-col items-center justify-center"
                >
                  <div className="absolute w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-[#facc15]/80 animate-spark-pop pointer-events-none" />
                  <div className="font-mono-tabular text-3xl sm:text-5xl font-black text-[#facc15] drop-shadow-[0_0_16px_rgba(234,179,8,0.65)] leading-none">
                    {activeClashStep ? activeClashStep.roundIndex : 1}
                  </div>
                  <div className="text-[10px] sm:text-xs font-bold tracking-widest text-[#fde68a] mt-0.5">
                    CLASH
                  </div>
                </div>
              )}
            </div>

            {/* Right Skill Header */}
            <div className="flex flex-col items-center gap-1">
              <div className="text-[11px] sm:text-xs font-semibold text-[#f5ebd6] text-center truncate max-w-full">
                {rightSkill?.name ?? 'Defense'}
              </div>
              {rightSkill && (
                <CoinRow
                  totalCoins={rightSkill.coinCount}
                  remainingCoins={rightCoinsRem}
                  flips={activeClashStep?.rightFlips}
                  coinConfigs={rightSkill.coinConfigs}
                />
              )}
              <PowerDiamond
                power={rightClashPower}
                sinColor={
                  rightSkill
                    ? SIN_COLORS[rightSkill.affinity].primary
                    : '#7f1d1d'
                }
                coinPower={rightSkill?.coinPower ?? 0}
                broken={cursor.subPhase === 'SHATTER' && isWinnerLeft}
              />
            </div>
          </div>

          {/* Duelist Sprites Facing & Clashing with Knockback */}
          <div className="relative flex items-center justify-around max-w-2xl w-full mx-auto py-1">
            {/* Left Fighter */}
            <div className="flex flex-col items-center gap-1 min-w-[96px]">
              <div
                key={`left-clash-${cursor.clashStepIndex}-${cursor.subPhase}`}
                className={
                  cursor.subPhase === 'SHATTER' && !isWinnerLeft
                    ? 'animate-knockback-left'
                    : cursor.subPhase === 'CLASH' && activeClashStep?.shatteredSide === 'left'
                      ? 'animate-knockback-left'
                      : cursor.subPhase === 'CLASH'
                        ? 'translate-x-2 transition-transform duration-150'
                        : ''
                }
              >
                <FighterSprite
                  sprite={leftPlayer.sprite}
                  name={leftPlayer.name}
                  facing="right"
                  animState={
                    cursor.subPhase === 'SHATTER' && !isWinnerLeft
                      ? 'hit'
                      : 'idle'
                  }
                  size={84}
                  activeAuras={leftAuras}
                  lowLagMode={effectiveLowLag}
                  graphicsQuality={resolvedQuality}
                />
              </div>
              <div className="text-center">
                <div className="text-xs font-semibold text-[#f5ebd6] truncate max-w-[110px]">
                  {leftPlayer.name}
                </div>
                <div className="text-[10px] font-mono-tabular text-[#cbb5a2]">
                  HP {leftClashDisplayHp}/{leftPlayer.maxHp} · SP{' '}
                  <span
                    className={
                      leftPlayer.sp >= 0 ? 'text-[#fde047]' : 'text-[#f87171]'
                    }
                  >
                    {leftPlayer.sp >= 0 ? `+${leftPlayer.sp}` : leftPlayer.sp}
                  </span>
                </div>
              </div>
            </div>

            {/* Center Clash Sparks */}
            {cursor.subPhase === 'CLASH' && (
              <div
                key={`spark-${cursor.clashStepIndex}`}
                className="pointer-events-none flex items-center justify-center animate-spark-pop"
              >
                <Swords className="w-7 h-7 sm:w-9 sm:h-9 text-[#facc15] drop-shadow-[0_0_12px_rgba(250,204,21,0.9)]" />
              </div>
            )}

            {/* Right Fighter */}
            <div className="flex flex-col items-center gap-1 min-w-[96px]">
              <div
                key={`right-clash-${cursor.clashStepIndex}-${cursor.subPhase}`}
                className={
                  cursor.subPhase === 'SHATTER' && isWinnerLeft
                    ? 'animate-knockback-right'
                    : cursor.subPhase === 'CLASH' && activeClashStep?.shatteredSide === 'right'
                      ? 'animate-knockback-right'
                      : cursor.subPhase === 'CLASH'
                        ? '-translate-x-2 transition-transform duration-150'
                        : ''
                }
              >
                <FighterSprite
                  sprite={rightPlayer.sprite}
                  name={rightPlayer.name}
                  facing="left"
                  animState={
                    cursor.subPhase === 'SHATTER' && isWinnerLeft
                      ? 'hit'
                      : 'idle'
                  }
                  size={84}
                  activeAuras={rightAuras}
                  lowLagMode={effectiveLowLag}
                  graphicsQuality={resolvedQuality}
                />
              </div>
              <div className="text-center">
                <div className="text-xs font-semibold text-[#f5ebd6] truncate max-w-[110px]">
                  {rightPlayer.name}
                </div>
                <div className="text-[10px] font-mono-tabular text-[#cbb5a2]">
                  HP {rightClashDisplayHp}/{rightPlayer.maxHp} · SP{' '}
                  <span
                    className={
                      rightPlayer.sp >= 0 ? 'text-[#fde047]' : 'text-[#f87171]'
                    }
                  >
                    {rightPlayer.sp >= 0 ? `+${rightPlayer.sp}` : rightPlayer.sp}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PHASE 2: WINNER CUT-IN & ATTACKING LOSER CUTSCENE */}
      {isAttackTheater && (
        <div className="relative z-20 flex-1 flex flex-col justify-between my-1">
          {/* Top-Left Angled Diagonal Winner Cut-In + Center Winning Skill Header */}
          <div className="relative flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            {/* Diagonal Cut-In Portrait Strip */}
            <div
              key={`cutin-${cursor.encounterIndex}`}
              className="animate-cutin-slash relative flex items-center gap-2.5 bg-[#120608]/95 pl-2.5 pr-7 py-1.5 shadow-xl"
              style={{
                backgroundImage: `linear-gradient(90deg, ${winningSin.primary}38 0%, rgba(18,6,8,0.96) 36%)`,
                clipPath: 'polygon(0 0, 100% 0, 88% 100%, 0 100%)',
              }}
            >
              <div className="w-11 h-11 sm:w-14 sm:h-14 overflow-hidden flex items-center justify-center shrink-0">
                <FighterSprite
                  sprite={winnerAttackSprite}
                  name={winnerPlayer.name}
                  facing="right"
                  size={50}
                  activeAuras={winnerAuras}
                  lowLagMode={lowLagMode}
                />
              </div>
              <div className="min-w-0 pr-2">
                <div
                  className={`text-[10px] font-mono-tabular font-bold uppercase tracking-wider ${
                    currentEncounter.encounterType === 'joint_combo' ||
                    currentEncounter.encounterType === 'assist_followup'
                      ? 'text-[#d8b4fe]'
                      : 'text-[#facc15]'
                  }`}
                >
                  {egoCutscene
                    ? 'E.G.O Awakening'
                    : currentEncounter.encounterType === 'joint_combo'
                      ? 'Joint Combo'
                      : currentEncounter.encounterType === 'assist_followup'
                        ? 'Assist Attack'
                        : currentEncounter.encounterType === 'unbreakable_followup'
                          ? 'Unbreakable Coin'
                          : currentEncounter.encounterType === 'counter_followup'
                            ? 'Counter Strike'
                            : currentEncounter.encounterType === 'guard_block'
                              ? 'Guard Shield'
                              : currentEncounter.encounterType === 'evade_clash'
                                ? 'Evade Dodge'
                                : currentEncounter.kind === 'clash'
                                  ? 'Clash Winner'
                                  : 'Unopposed'}
                </div>
                <div className="text-xs sm:text-sm font-bold text-[#fef08a] truncate">
                  {egoCutscene?.title
                    ? `${winnerPlayer.name} — ${egoCutscene.title}`
                    : currentEncounter.jointInitiatorPlayerId
                      ? `${playerLookup.get(currentEncounter.jointInitiatorPlayerId)?.name ?? 'Ally'} × ${winnerPlayer.name}`
                      : winnerPlayer.name}
                </div>
                <div className="text-[11px] font-semibold text-[#f5ebd6] truncate flex items-center gap-1">
                  {winningSkill.skillCategory === 'guard' ||
                  winningSkill.skillCategory === 'clashable_guard' ? (
                    <Shield className="w-3 h-3 text-[#22d3ee] shrink-0" />
                  ) : winningSkill.skillCategory === 'evade' ? (
                    <Wind className="w-3 h-3 text-[#34d399] shrink-0" />
                  ) : winningSkill.attackType === 'slash' ? (
                    <Swords className="w-3 h-3 text-[#facc15] shrink-0" />
                  ) : winningSkill.attackType === 'pierce' ? (
                    <Zap className="w-3 h-3 text-[#facc15] shrink-0" />
                  ) : (
                    <ShieldAlert className="w-3 h-3 text-[#facc15] shrink-0" />
                  )}
                  <span className="truncate">{winningSkill.name}</span>
                </div>
              </div>
            </div>

            {/* Live Winning Skill Coin Flip + Roll Power */}
            <div className="flex items-center gap-3 self-end sm:self-center">
              <div className="flex flex-col items-end gap-1">
                <CoinRow
                  totalCoins={currentEncounter.hitEvents.length || winningSkill.coinCount}
                  remainingCoins={
                    currentEncounter.hitEvents.length || winningSkill.coinCount
                  }
                  flips={revealedHits.map((h, idx) => ({
                    coinIndex: idx,
                    isHeads: h.isHeads,
                    contribution: h.isHeads ? winningSkill.coinPower : 0,
                  }))}
                  coinConfigs={
                    currentEncounter.hitEvents.length > 0
                      ? currentEncounter.hitEvents.map(
                          (h) => winningSkill.coinConfigs?.[h.coinIndex]
                        )
                      : winningSkill.coinConfigs
                  }
                />
                {effectBanner && (
                  <div className="text-[10px] sm:text-[11px] text-[#fde68a]/90 max-w-[240px] sm:max-w-[340px] text-right truncate">
                    {effectBanner}
                  </div>
                )}
              </div>
              <PowerDiamond
                power={
                  currentHit
                    ? currentHit.rollPower
                    : winningSkill.basePower
                }
                sinColor={winningSin.primary}
                coinPower={winningSkill.coinPower}
              />
            </div>
          </div>

          {/* Center Action Stage: Timeline Keyframe & Defender Knockback (+ AoE Splash Targets) */}
          <div className="relative flex items-center justify-center gap-4 sm:gap-10 my-auto py-2 flex-wrap">
            {/* Winner */}
            <div
              key={`atk-move-${cursor.keyframeIndex}-${cursor.subPhase}`}
              className="relative flex flex-col items-center transition-transform duration-150"
            >
              {activeKeyframe && activeKeyframe.pngUrl && cursor.subPhase === 'ATTACK' ? (
                <div
                  className="flex items-center justify-center transition-transform duration-100"
                  style={{
                    transform: `translate(${activeKeyframe.offsetX || 0}px, ${
                      activeKeyframe.offsetY || 0
                    }px) rotate(${activeKeyframe.rotationDeg || 0}deg) scale(${
                      (activeKeyframe.scale || 1) * (activeKeyframe.flipX ? -1 : 1)
                    }, ${activeKeyframe.scale || 1})`,
                    opacity: activeKeyframe.opacity ?? 1,
                  }}
                >
                  <img
                    src={activeKeyframe.pngUrl}
                    alt={activeKeyframe.pngName || 'Attack Frame'}
                    className="w-24 h-24 sm:w-28 sm:h-28 object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.8)]"
                  />
                </div>
              ) : (
                <FighterSprite
                  sprite={winnerAttackSprite}
                  name={winnerPlayer.name}
                  facing="right"
                  size={94}
                  activeAuras={winnerAuras}
                  lowLagMode={effectiveLowLag}
                  graphicsQuality={resolvedQuality}
                />
              )}
              <span className="text-[11px] font-semibold text-[#facc15] mt-1">
                {winnerPlayer.name}
              </span>
            </div>

            {/* Loser (Right side of attack frame, receiving knockback + damage popups on marked hits) */}
            <div className="relative flex flex-col items-center">
              <div
                key={`def-hit-${cursor.hitIndex}-${cursor.subPhase}`}
                className={
                  cursor.subPhase === 'ATTACK' &&
                  cursor.hitIndex >= 0 &&
                  !currentHit?.evaded &&
                  (currentHit?.damage ?? 0) > 0
                    ? 'animate-knockback-right'
                    : ''
                }
              >
                <FighterSprite
                  sprite={loserAttackSprite}
                  name={loserPlayer.name}
                  facing="left"
                  animState={liveLoserHp <= 0 ? 'dead' : 'idle'}
                  size={86}
                  activeAuras={loserAuras}
                  lowLagMode={effectiveLowLag}
                  graphicsQuality={resolvedQuality}
                />
              </div>

              {/* Custom Uploaded Attack / E.G.O VFX PNG */}
              {cursor.subPhase === 'ATTACK' &&
                (cursor.hitIndex >= 0 || Boolean(egoCutscene?.vfx?.customImageUrl)) &&
                activeAttackVfx?.customImageUrl && (
                  <div
                    key={`vfx-${cursor.hitIndex}`}
                    className="absolute inset-0 flex items-center justify-center pointer-events-none animate-spark-pop z-30"
                  >
                    <img
                      src={activeAttackVfx.customImageUrl}
                      alt={`${winningSkill.name} attack VFX`}
                      referrerPolicy="no-referrer"
                      className="w-28 h-28 sm:w-36 sm:h-36 object-contain pointer-events-none"
                      style={{
                        transform: `scale(${activeAttackVfx.scale || 1}) scaleX(${activeAttackVfx.flipX ? -1 : 1})`,
                      }}
                    />
                  </div>
                )}

              {/* Floating Hit Damage & Status Popups */}
              {currentHit && (
                <div
                  key={`dmg-${cursor.hitIndex}`}
                  className="absolute -top-4 left-1/2 -translate-x-1/2 text-center pointer-events-none z-40 whitespace-nowrap"
                >
                  {currentHit.evaded ? (
                    <div className="font-mono-tabular font-black text-lg sm:text-xl text-[#34d399] drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                      EVADED!
                    </div>
                  ) : (currentHit.shieldGained ?? 0) > 0 && currentHit.damage === 0 ? (
                    <div className="font-mono-tabular font-black text-lg sm:text-xl text-[#22d3ee] drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                      +{currentHit.shieldGained} SHIELD
                    </div>
                  ) : (
                    <div
                      className={`font-mono-tabular font-black ${
                        currentHit.isCrit
                          ? 'text-xl sm:text-2xl text-[#facc15]'
                          : 'text-lg sm:text-xl text-[#ef4444]'
                      } drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]`}
                    >
                      -{currentHit.damage}
                      {currentHit.isCrit ? ' CRIT!' : ''}
                    </div>
                  )}
                  {hitStatusTags.length > 0 && (
                    <div className="text-[10px] sm:text-[11px] font-mono-tabular font-semibold text-[#fde047]">
                      {hitStatusTags.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Live Loser HP & KO Callout */}
              <div className="w-28 sm:w-36 mt-1 space-y-0.5">
                <div className="flex items-center justify-between text-[10px] font-mono-tabular text-[#f5ebd6]">
                  <span className="truncate">{loserPlayer.name}</span>
                  <span>
                    {liveLoserHp}/{loserPlayer.maxHp}
                  </span>
                </div>
                <div className="h-2 rounded-sm bg-[#090607] overflow-hidden">
                  <div
                    className="h-full transition-all duration-200"
                    style={{
                      width: `${loserHpPct}%`,
                      backgroundColor:
                        currentEncounter.defenderStaggered || liveLoserHp <= 0
                          ? '#eab308'
                          : '#dc2626',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Extra AoE Targets from Attack Weight > 1 */}
            {(currentEncounter.splashResults ?? []).length > 0 && (
              <div className="flex flex-col gap-1.5 max-w-[160px]">
                <div className="text-[10px] font-mono-tabular font-bold text-[#fb923c]">
                  ATK WEIGHT ×{1 + (currentEncounter.splashResults?.length ?? 0)}
                </div>
                {(currentEncounter.splashResults ?? []).map((sp) => {
                  const subP = playerLookup.get(sp.targetPlayerId);
                  if (!subP) return null;
                  const subRevealed =
                    cursor.subPhase === 'CUTIN' || cursor.hitIndex < 0
                      ? []
                      : sp.hitEvents.slice(0, cursor.hitIndex + 1);
                  const subDmg = subRevealed.reduce((s, h) => s + h.damage, 0);
                  const subLiveHp = Math.max(0, sp.hpBefore - subDmg);
                  const subPct = Math.max(
                    0,
                    Math.min(100, (subLiveHp / subP.maxHp) * 100)
                  );
                  const subCurHit =
                    (cursor.subPhase === 'ATTACK' || cursor.subPhase === 'OUTRO') &&
                    cursor.hitIndex >= 0
                      ? sp.hitEvents[cursor.hitIndex] ?? null
                      : null;
                  return (
                    <div
                      key={sp.targetPlayerId}
                      className="rounded bg-[#180a0d]/90 px-2 py-1 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
                        <span className="text-[#f5ebd6] truncate">
                          {subP.name}
                        </span>
                        <span className="text-[#ef4444] font-bold shrink-0">
                          {subCurHit ? `-${subCurHit.damage}` : `${subLiveHp}`}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-sm bg-[#090607] overflow-hidden">
                        <div
                          className="h-full transition-all duration-200"
                          style={{
                            width: `${subPct}%`,
                            backgroundColor:
                              sp.staggered || subLiveHp <= 0
                                ? '#eab308'
                                : '#f97316',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom-Left Bold TOTAL / SHIELD / EVADED Counter */}
          <div className="flex items-end justify-between gap-2">
            {currentEncounter.encounterType === 'guard_block' ? (
              <div
                className="bg-[#120608]/95 px-3.5 py-1.5 flex items-baseline gap-2"
                style={{
                  backgroundImage: `linear-gradient(90deg, ${winningSin.primary}38 0%, rgba(18,6,8,0.96) 45%)`,
                  clipPath: 'polygon(0 0, 100% 0, 90% 100%, 0 100%)',
                }}
              >
                <span className="text-[11px] font-bold tracking-wider text-[#a5f3fc]">
                  SHIELD
                </span>
                <span className="font-mono-tabular text-2xl sm:text-3xl font-black text-[#22d3ee] leading-none pr-2">
                  +
                  {revealedHits.reduce(
                    (sum, h) => sum + (h.shieldGained ?? 0),
                    0
                  )}
                </span>
              </div>
            ) : currentEncounter.encounterType === 'evade_clash' &&
              currentEncounter.hitEvents.some((h) => h.evaded) ? (
              <div
                className="bg-[#120608]/95 px-3.5 py-1.5 flex items-baseline gap-2"
                style={{
                  backgroundImage: `linear-gradient(90deg, ${winningSin.primary}38 0%, rgba(18,6,8,0.96) 45%)`,
                  clipPath: 'polygon(0 0, 100% 0, 90% 100%, 0 100%)',
                }}
              >
                <span className="text-[11px] font-bold tracking-wider text-[#a7f3d0]">
                  EVADED
                </span>
                <span className="font-mono-tabular text-2xl sm:text-3xl font-black text-[#34d399] leading-none pr-2">
                  0 DMG
                </span>
              </div>
            ) : (
              <div
                className="bg-[#120608]/95 px-3.5 py-1.5 flex items-baseline gap-2"
                style={{
                  backgroundImage: `linear-gradient(90deg, ${winningSin.primary}38 0%, rgba(18,6,8,0.96) 45%)`,
                  clipPath: 'polygon(0 0, 100% 0, 90% 100%, 0 100%)',
                }}
              >
                <span className="text-[11px] font-bold tracking-wider text-[#cbb5a2]">
                  TOTAL
                </span>
                <span className="font-mono-tabular text-2xl sm:text-3xl font-black text-[#facc15] leading-none pr-2">
                  {runningTotalDamage +
                    (currentEncounter.splashResults ?? []).reduce((sum, sp) => {
                      const rev =
                        cursor.subPhase === 'CUTIN' || cursor.hitIndex < 0
                          ? []
                          : sp.hitEvents.slice(0, cursor.hitIndex + 1);
                      return sum + rev.reduce((s, h) => s + h.damage, 0);
                    }, 0)}
                </span>
              </div>
            )}

            {(currentEncounter.defenderDefeated ||
              currentEncounter.defenderStaggered) &&
              cursor.subPhase === 'OUTRO' && (
                <div className="font-mono-tabular text-xs sm:text-sm font-extrabold text-[#facc15]">
                  {currentEncounter.defenderDefeated
                    ? `${loserPlayer.name} DEFEATED!`
                    : `${loserPlayer.name} STAGGERED!`}
                </div>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
