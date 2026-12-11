import type {
  ClashStep,
  CoinFlipResult,
  CombatEncounter,
  CombatPassive,
  CombatResolutionPacket,
  CustomStatusDefinition,
  CustomStatusTrigger,
  GameConfig,
  HitCoinEvent,
  PlayerState,
  PlayerStatusEffects,
  RoomState,
  Skill,
  SkillConditional,
  SplashTargetResult,
  SpriteConfig,
  StatusKey,
  SupplyUpgrade,
} from './gameTypes.ts';
import {
  BOT_RESISTANCE_ARCHETYPES,
  DEFAULT_RESISTANCES,
  SIN_ORDER,
  STATUS_META,
  SUPPLY_UPGRADES,
  TEAM_PALETTE,
  buildTurnHand,
  canAffordEgoCost,
  clampResistancesToBalance,
  clampSkillToBalance,
  createEmptySinResources,
  createEmptyStatuses,
  createStarterDeckIds,
  getPlayerConfig,
  getSkillFromConfig,
  isJointComboConditionMet,
  isPassiveConditionMet,
  isSkillAppearConditionMet,
  normalizeSinResources,
  skillUsesAttackType,
} from './gameConfig.ts';
import {
  arePlayersOpponents,
  isOneVsAllRoom,
  isPlayerJuggernaut,
} from './juggernautKit.ts';
import { evaluateCustomStatusFormula } from './statusGenerator.ts';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function rollSpeed(upgradeBonus: number): number {
  return Math.floor(Math.random() * 6) + 2 + upgradeBonus;
}

export function getPlayerUpgradeTotals(
  player: PlayerState,
  upgrades: Record<string, SupplyUpgrade> = SUPPLY_UPGRADES
) {
  let bonusCoinPower = 0;
  let bonusBasePower = 0;
  let bonusSpeed = 0;
  let bonusSpPerTurn = 0;
  for (const uId of player.upgrades) {
    const u = upgrades[uId];
    if (!u) continue;
    bonusCoinPower += u.bonusCoinPower ?? 0;
    bonusBasePower += u.bonusBasePower ?? 0;
    bonusSpeed += u.bonusSpeed ?? 0;
    bonusSpPerTurn += u.bonusSpPerTurn ?? 0;
  }
  return {
    bonusCoinPower,
    bonusBasePower,
    bonusSpeed,
    bonusSpPerTurn,
  };
}

export function applyStatusStack(
  statuses: PlayerStatusEffects,
  key: StatusKey,
  addPotency: number,
  addCount: number
): void {
  if (!statuses[key]) {
    statuses[key] = { potency: 0, count: 0 };
  }
  const stack = statuses[key];
  const pAdd = Math.max(0, Math.round(addPotency));
  const cAdd = Math.max(0, Math.round(addCount));
  if (pAdd === 0 && cAdd === 0) return;

  if (stack.potency <= 0 && stack.count <= 0) {
    stack.potency = Math.max(0, pAdd > 0 ? pAdd : 1);
    stack.count = Math.max(0, cAdd > 0 ? cAdd : 1);
  } else {
    stack.potency = Math.max(0, stack.potency + pAdd);
    stack.count = Math.max(0, stack.count + cAdd);
  }

  if (stack.potency <= 0 || stack.count <= 0) {
    stack.potency = 0;
    stack.count = 0;
  }
}

export function consumeStatusCount(
  statuses: PlayerStatusEffects,
  key: StatusKey,
  amount = 1
): void {
  const stack = statuses[key];
  if (!stack) return;
  if (stack.count <= 0) {
    stack.potency = 0;
    stack.count = 0;
    return;
  }
  stack.count = Math.max(0, stack.count - amount);
  if (stack.count <= 0) {
    stack.potency = 0;
  }
}

function getMergedCustomStatuses(
  room: RoomState,
  player: PlayerState
): Record<string, CustomStatusDefinition> {
  const pCfg = getPlayerConfig(room, player.id);
  return {
    ...(room.config.customStatuses ?? {}),
    ...(pCfg.customStatuses ?? {}),
  };
}

function getPlayerPassives(room: RoomState, player: PlayerState): CombatPassive[] {
  if (player.isBot && !isPlayerJuggernaut(room, player)) {
    return (player.passives ?? []).filter((p) => p.enabled !== false);
  }
  const cfg = getPlayerConfig(room, player.id);
  const raw = player.passives ?? cfg.passives ?? [];
  return raw.filter((p) => p.enabled !== false);
}

function applyDamageWithShield(
  defender: PlayerState,
  rawDamage: number
): { hpDamage: number; blockedByShield: number } {
  const amt = Math.max(0, Math.round(rawDamage));
  const currentShield = Math.max(0, defender.shield ?? 0);
  const blocked = Math.min(currentShield, amt);
  defender.shield = Math.max(0, currentShield - blocked);
  const hpLost = Math.min(defender.hp, amt - blocked);
  defender.hp = Math.max(0, defender.hp - hpLost);
  return { hpDamage: hpLost, blockedByShield: blocked };
}

function evaluateCustomStatusBehaviors(
  room: RoomState | null,
  bearer: PlayerState,
  opponent: PlayerState | null,
  trigger: CustomStatusTrigger,
  customStatusDefs: Record<string, CustomStatusDefinition>
): {
  dmgPctDelta: number;
  baseMod: number;
  coinMod: number;
  clashMod: number;
  speedMod: number;
  hpDamageDealt: number;
  spDelta: number;
  logs: string[];
} {
  let dmgPctDelta = 0;
  let baseMod = 0;
  let coinMod = 0;
  let clashMod = 0;
  let speedMod = 0;
  let hpDamageDealt = 0;
  let spDelta = 0;
  const logs: string[] = [];

  for (const [sKey, stack] of Object.entries(bearer.statuses)) {
    if (!stack || (stack.potency <= 0 && stack.count <= 0)) continue;
    const def = customStatusDefs[sKey];
    if (!def) continue;

    for (const beh of def.behaviors) {
      if (beh.trigger !== trigger) continue;
      const val = evaluateCustomStatusFormula(
        beh.valueFormula,
        stack.potency,
        stack.count
      );
      const rounded = Math.round(val);
      const targetPlayer =
        beh.target === 'opponent' && opponent ? opponent : bearer;

      if (beh.action === 'damage_hp' && rounded > 0 && targetPlayer.alive) {
        const res = applyDamageWithShield(targetPlayer, rounded);
        hpDamageDealt += res.hpDamage;
        if (targetPlayer.hp <= 0) targetPlayer.alive = false;
        logs.push(
          `${def.name}: ${targetPlayer.name} -${res.hpDamage} HP${res.blockedByShield > 0 ? ` (${res.blockedByShield} blocked)` : ''}`
        );
      } else if (beh.action === 'heal_hp' && rounded > 0 && targetPlayer.alive) {
        targetPlayer.hp = Math.min(targetPlayer.maxHp, targetPlayer.hp + rounded);
        logs.push(`${def.name}: ${targetPlayer.name} +${rounded} HP`);
      } else if (beh.action === 'damage_sp' && rounded > 0) {
        targetPlayer.sp = clamp(targetPlayer.sp - rounded, -45, 45);
        if (targetPlayer.id === bearer.id) spDelta -= rounded;
        logs.push(`${def.name}: ${targetPlayer.name} -${rounded} SP`);
      } else if (beh.action === 'gain_sp' && rounded > 0) {
        targetPlayer.sp = clamp(targetPlayer.sp + rounded, -45, 45);
        if (targetPlayer.id === bearer.id) spDelta += rounded;
        logs.push(`${def.name}: ${targetPlayer.name} +${rounded} SP`);
      } else if (beh.action === 'gain_shield' && rounded > 0 && targetPlayer.alive) {
        targetPlayer.shield = (targetPlayer.shield ?? 0) + rounded;
        logs.push(`${def.name}: ${targetPlayer.name} +${rounded} Shield`);
      } else if (beh.action === 'modify_damage_pct') {
        dmgPctDelta += val;
      } else if (beh.action === 'modify_base_power') {
        baseMod += rounded;
      } else if (beh.action === 'modify_coin_power') {
        coinMod += rounded;
      } else if (beh.action === 'modify_clash_power') {
        clashMod += rounded;
      } else if (beh.action === 'modify_speed') {
        speedMod += rounded;
      } else if (beh.action === 'tremor_burst' && targetPlayer.alive) {
        const bursts = Math.max(1, rounded);
        executeTremorBurst(targetPlayer, bursts);
        logs.push(`${def.name}: Tremor Burst on ${targetPlayer.name}`);
      }

      if (beh.consumeCount > 0) {
        consumeStatusCount(bearer.statuses, sKey, beh.consumeCount);
      }
      if (beh.consumePotency > 0) {
        bearer.statuses[sKey].potency = Math.max(
          0,
          bearer.statuses[sKey].potency - beh.consumePotency
        );
        if (bearer.statuses[sKey].potency <= 0) {
          bearer.statuses[sKey].count = 0;
        }
      }
    }
  }

  void room;
  return {
    dmgPctDelta,
    baseMod,
    coinMod,
    clashMod,
    speedMod,
    hpDamageDealt,
    spDelta,
    logs,
  };
}

function getCustomStatusPowerModsReadOnly(
  owner: PlayerState,
  customStatusDefs: Record<string, CustomStatusDefinition>
): { baseMod: number; coinMod: number; clashMod: number; speedMod: number } {
  let baseMod = 0;
  let coinMod = 0;
  let clashMod = 0;
  let speedMod = 0;

  for (const [sKey, stack] of Object.entries(owner.statuses)) {
    if (!stack || (stack.potency <= 0 && stack.count <= 0)) continue;
    const def = customStatusDefs[sKey];
    if (!def) continue;
    for (const beh of def.behaviors) {
      const val = Math.round(
        evaluateCustomStatusFormula(beh.valueFormula, stack.potency, stack.count)
      );
      if (beh.action === 'modify_base_power') baseMod += val;
      else if (beh.action === 'modify_coin_power') coinMod += val;
      else if (beh.action === 'modify_clash_power') clashMod += val;
      else if (beh.action === 'modify_speed') speedMod += val;
    }
  }

  return { baseMod, coinMod, clashMod, speedMod };
}

export function createPlayer(params: {
  id: string;
  name: string;
  index: number;
  isBot: boolean;
  isHost: boolean;
  config: GameConfig;
  customSprite?: SpriteConfig;
}): PlayerState {
  const hp = params.config.startingHp || 120;
  const teamColor = TEAM_PALETTE[params.index % TEAM_PALETTE.length];
  return {
    id: params.id,
    name: params.name,
    isBot: params.isBot,
    isHost: params.isHost,
    connected: true,
    ready: false,
    hp,
    maxHp: hp,
    shield: 0,
    sp: 0,
    staggerThreshold: Math.round(hp * 0.45),
    staggered: false,
    alive: true,
    teamColor,
    sprite: params.customSprite
      ? structuredClone(params.customSprite)
      : {
          scale: 1,
          flipX: false,
        },
    resistances: params.isBot
      ? { ...BOT_RESISTANCE_ARCHETYPES[params.index % BOT_RESISTANCE_ARCHETYPES.length] }
      : params.config.playerResistances
        ? clampResistancesToBalance(params.config.playerResistances)
        : { ...DEFAULT_RESISTANCES },
    passives: params.isBot ? [] : structuredClone(params.config.passives ?? []),
    statuses: createEmptyStatuses(),
    deck: createStarterDeckIds(params.config),
    turnHand: [],
    slots: [
      {
        slotIndex: 0,
        speed: 4,
        selectedSkillId: null,
        targetPlayerId: null,
        targetSlotIndex: null,
        extraTargets: [],
      },
      {
        slotIndex: 1,
        speed: 3,
        selectedSkillId: null,
        targetPlayerId: null,
        targetSlotIndex: null,
        extraTargets: [],
      },
    ],
    upgrades: [],
    kills: 0,
    damageDealt: 0,
    sinResources: createEmptySinResources(),
  };
}

export function preparePlanningTurn(room: RoomState): void {
  for (const player of room.players) {
    if (!player.alive) {
      player.ready = true;
      player.turnHand = [];
      player.shield = 0;
      continue;
    }

    // Shields expire at start of new planning turn before turn-start passives grant fresh shield
    player.shield = 0;

    const playerConfig = getPlayerConfig(room, player.id);
    if (!player.isBot || isPlayerJuggernaut(room, player)) {
      player.passives = structuredClone(playerConfig.passives ?? []);
    }

    const allSkillIds = Object.keys(playerConfig.skills);
    const totals = getPlayerUpgradeTotals(player);
    if (totals.bonusSpPerTurn !== 0) {
      player.sp = clamp(player.sp + totals.bonusSpPerTurn, -45, 45);
    }

    // Turn-start Passives
    for (const passive of getPlayerPassives(room, player)) {
      if (!isPassiveConditionMet(passive, player)) continue;
      if (passive.effectType === 'turn_start_gain_shield') {
        player.shield = (player.shield ?? 0) + Math.max(0, Math.round(passive.effectValue));
      } else if (passive.effectType === 'turn_start_heal_hp') {
        player.hp = Math.min(player.maxHp, player.hp + Math.max(0, Math.round(passive.effectValue)));
      } else if (passive.effectType === 'turn_start_gain_sp') {
        player.sp = clamp(player.sp + Math.round(passive.effectValue), -45, 45);
      } else if (passive.effectType === 'turn_start_gain_status' && passive.effectStatus) {
        applyStatusStack(
          player.statuses,
          passive.effectStatus,
          Math.max(0, Math.round(passive.effectValue)),
          passive.effectCount ?? 1
        );
      } else if (passive.effectType === 'turn_start_inflict_status' && passive.effectStatus) {
        for (const opp of room.players) {
          if (!opp.alive || !arePlayersOpponents(room, player, opp)) continue;
          applyStatusStack(
            opp.statuses,
            passive.effectStatus,
            Math.max(0, Math.round(passive.effectValue)),
            passive.effectCount ?? 1
          );
        }
      }

      if (passive.statusEffect?.enabled && passive.statusEffect.trigger === 'turn_start') {
        const att = passive.statusEffect;
        if (att.target === 'self') {
          applyStatusStack(player.statuses, att.status, att.potency, att.count);
        } else {
          for (const opp of room.players) {
            if (!opp.alive || !arePlayersOpponents(room, player, opp)) continue;
            applyStatusStack(opp.statuses, att.status, att.potency, att.count);
          }
        }
      }
    }

    // Turn-start Custom Statuses
    const mergedCustom = getMergedCustomStatuses(room, player);
    const turnStartCustom = evaluateCustomStatusBehaviors(
      room,
      player,
      null,
      'turn_start',
      mergedCustom
    );

    if (player.staggered) {
      player.staggered = false;
      player.staggerThreshold = Math.max(20, Math.round(player.hp * 0.4));
    }

    const validDeck = player.deck.filter((id) => Boolean(playerConfig.skills[id]));
    const unlockedIds = allSkillIds.filter((id) =>
      isSkillAppearConditionMet(playerConfig.skills[id], player, room.players, room.turn)
    );
    const eligibleIds = unlockedIds.length > 0 ? unlockedIds : allSkillIds;
    const eligibleSet = new Set(eligibleIds);
    const eligibleDeck = validDeck.filter((id) => eligibleSet.has(id));
    const nextHand = buildTurnHand(eligibleIds, eligibleDeck);
    player.turnHand = nextHand;
    player.ready = false;
    player.slots = [
      {
        slotIndex: 0,
        speed: Math.max(1, rollSpeed(totals.bonusSpeed) + turnStartCustom.speedMod),
        selectedSkillId: null,
        targetPlayerId: null,
        targetSlotIndex: null,
        extraTargets: [],
        assistPartnerId: null,
        assistSkillId: null,
        assistTargetPlayerId: null,
      },
      {
        slotIndex: 1,
        speed: Math.max(1, rollSpeed(totals.bonusSpeed) + turnStartCustom.speedMod),
        selectedSkillId: null,
        targetPlayerId: null,
        targetSlotIndex: null,
        extraTargets: [],
        assistPartnerId: null,
        assistSkillId: null,
        assistTargetPlayerId: null,
      },
    ];
  }

  assignBotTurnChoices(room);
}

export function assignBotTurnChoices(room: RoomState, forceForPlayerId?: string): void {
  const alivePlayers = room.players.filter((p) => p.alive);
  for (const bot of room.players) {
    if ((!bot.isBot && bot.id !== forceForPlayerId) || !bot.alive) continue;
    const opponents = alivePlayers.filter((p) => arePlayersOpponents(room, bot, p));
    if (opponents.length === 0) {
      bot.ready = true;
      continue;
    }

    const opponentIds = new Set(opponents.map((o) => o.id));
    const slot0Valid = Boolean(
      bot.slots[0].selectedSkillId &&
        bot.slots[0].targetPlayerId &&
        opponentIds.has(bot.slots[0].targetPlayerId)
    );
    const slot1Valid = Boolean(
      bot.slots[1].selectedSkillId &&
        bot.slots[1].targetPlayerId &&
        opponentIds.has(bot.slots[1].targetPlayerId)
    );
    if (slot0Valid && slot1Valid) {
      bot.ready = true;
      continue;
    }

    const hand = bot.turnHand;
    const botConfig = getPlayerConfig(room, bot.id);
    if (hand.length >= 1) {
      const hpRatio = bot.maxHp > 0 ? bot.hp / bot.maxHp : 1;
      const isDesperate = hpRatio < 0.38;

      const scoreSkillVsOpponent = (skill: Skill, opp: PlayerState, oppSlotIdx: 0 | 1) => {
        const cat = skill.skillCategory ?? 'attack';
        const resMult = skillUsesAttackType(skill)
          ? opp.resistances?.[skill.attackType] ?? 1
          : 1;
        const avgHeads = clamp(0.5 + bot.sp * 0.01, 0.05, 0.95);
        const estPower = skill.basePower + Math.abs(skill.coinPower) * skill.coinCount * avgHeads;

        // Check clash odds if opponent already slotted a skill in oppSlotIdx
        const oppSlot = opp.slots[oppSlotIdx];
        const oppSkill = oppSlot?.selectedSkillId
          ? getSkillFromConfig(getPlayerConfig(room, opp.id), oppSlot.selectedSkillId)
          : undefined;

        let clashFactor = 0;
        if (oppSkill && cat !== 'counter') {
          const odds = calculateClashOddsPreview({
            leftSkill: skill,
            leftPlayer: bot,
            rightSkill: oppSkill,
            rightPlayer: opp,
            balanceLimits: botConfig.balanceLimits,
          });
          clashFactor = (odds.winProbability - 0.45) * 18;
        }

        let utility = estPower;
        if (cat === 'guard' || cat === 'clashable_guard') {
          utility = (isDesperate ? estPower * 1.3 + 4 : estPower * 0.72) + clashFactor;
        } else if (cat === 'evade') {
          utility = (isDesperate ? estPower * 1.35 + 4 : estPower * 0.75) + clashFactor;
        } else if (cat === 'counter' || cat === 'clashable_counter') {
          utility = estPower * resMult * (isDesperate ? 1.15 : 0.95);
        } else {
          // Offensive attack: favor weak resistances (1.5x/2x) and staggered/low-HP finishers
          const staggerMult = opp.staggered ? 1.65 : 1;
          const finisherBonus = opp.hp <= 32 ? 9 : 0;
          const weightBonus = Math.max(0, (skill.attackWeight ?? 1) - 1) * 3.5;
          utility = estPower * resMult * staggerMult + finisherBonus + weightBonus + clashFactor;
        }

        return utility + Math.random() * 1.5;
      };

      const affordableEgoIds = Object.values(botConfig.egoSkills ?? {})
        .filter(
          (sk) =>
            canAffordEgoCost(bot.sinResources, sk.egoCost) &&
            isSkillAppearConditionMet(sk, bot, room.players, room.turn)
        )
        .map((sk) => sk.id);

      const pickForSlot = (
        slotIdx: 0 | 1,
        excludeSkillId: string | null,
        reservedSin?: Partial<Record<typeof SIN_ORDER[number], number>>
      ) => {
        let bestSkillId = hand[slotIdx % hand.length];
        let bestTarget = opponents[0];
        let bestTargetSlot: 0 | 1 = 0;
        let bestScore = -Infinity;

        const baseCandidates =
          hand.length > 1 && excludeSkillId
            ? hand.filter((id) => id !== excludeSkillId)
            : hand;
        const egoCandidates = affordableEgoIds.filter((id) => {
          const sk = botConfig.egoSkills?.[id];
          return Boolean(sk && canAffordEgoCost(bot.sinResources, sk.egoCost, reservedSin));
        });
        const candidates = [...baseCandidates, ...egoCandidates];

        for (const skillId of candidates) {
          const sk = getSkillFromConfig(botConfig, skillId);
          if (!sk) continue;
          for (const opp of opponents) {
            for (const tSlot of [0, 1] as const) {
              const s = scoreSkillVsOpponent(sk, opp, tSlot);
              if (s > bestScore) {
                bestScore = s;
                bestSkillId = skillId;
                bestTarget = opp;
                bestTargetSlot = tSlot;
              }
            }
          }
        }

        const chosenSk = getSkillFromConfig(botConfig, bestSkillId);
        const weight = Math.max(1, chosenSk?.attackWeight ?? 1);
        const atkType = chosenSk?.attackType ?? 'slash';
        const extraTargets = opponents
          .filter((o) => o.id !== bestTarget.id)
          .sort((a, b) => {
            const rDiff = (b.resistances?.[atkType] ?? 1) - (a.resistances?.[atkType] ?? 1);
            if (Math.abs(rDiff) > 0.01) return rDiff;
            return a.hp - b.hp;
          })
          .slice(0, Math.max(0, weight - 1))
          .map((o) => ({ playerId: o.id, slotIndex: 0 as const }));

        return { bestSkillId, bestTarget, bestTargetSlot, extraTargets };
      };

      const p0 = pickForSlot(0, null);
      bot.slots[0].selectedSkillId = p0.bestSkillId;
      bot.slots[0].targetPlayerId = p0.bestTarget.id;
      bot.slots[0].targetSlotIndex = p0.bestTargetSlot;
      bot.slots[0].extraTargets = p0.extraTargets;

      const p0Skill = getSkillFromConfig(botConfig, p0.bestSkillId);
      const reservedForSlot1 = p0Skill?.isEgo ? p0Skill.egoCost : undefined;
      const p1 = pickForSlot(1, p0.bestSkillId, reservedForSlot1);
      bot.slots[1].selectedSkillId = p1.bestSkillId;
      bot.slots[1].targetPlayerId = p1.bestTarget.id;
      bot.slots[1].targetSlotIndex = p1.bestTargetSlot;
      bot.slots[1].extraTargets = p1.extraTargets;
    }
    bot.ready = true;
  }
}

interface SlotRef {
  playerId: string;
  slotIndex: 0 | 1;
  speed: number;
  skillId: string;
  targetPlayerId: string;
  targetSlotIndex: 0 | 1;
}

function slotKey(playerId: string, slotIndex: 0 | 1): string {
  return `${playerId}:${slotIndex}`;
}

export interface PlannedPairing {
  kind: 'clash' | 'one_sided';
  left: SlotRef;
  rightPlayerId: string;
  rightSlotIndex: 0 | 1;
  rightSkillId: string | null;
}

export function computeSimultaneousPairings(
  players: PlayerState[],
  room?: RoomState | Pick<RoomState, 'gameMode' | 'juggernautId'>
): PlannedPairing[] {
  const aliveById = new Map(players.filter((p) => p.alive).map((p) => [p.id, p]));
  const activeSlots: SlotRef[] = [];
  const defenseSlots: SlotRef[] = [];
  const defenseByKey = new Map<string, SlotRef>();

  const getSlotCategory = (playerId: string, skillId: string | null) => {
    if (!skillId || !room || !('config' in room) || !room.config) return 'attack';
    const cfg = getPlayerConfig(room as RoomState, playerId);
    return getSkillFromConfig(cfg, skillId)?.skillCategory ?? 'attack';
  };
  const isOffensiveCategory = (cat: string) =>
    cat === 'attack' || cat === 'clashable_counter';
  const isGuardCategory = (cat: string) =>
    cat === 'guard' || cat === 'clashable_guard';
  const isReactiveDefenseCategory = (cat: string) =>
    isGuardCategory(cat) || cat === 'evade';

  for (const p of players) {
    if (!p.alive) continue;
    for (const s of p.slots) {
      if (!s.selectedSkillId) continue;
      const cat = getSlotCategory(p.id, s.selectedSkillId);
      // Regular Counter only activates after being hit by a skill — never initiates clashes or unopposed attacks
      if (cat === 'counter') continue;

      const targetPlayer = s.targetPlayerId ? aliveById.get(s.targetPlayerId) : undefined;
      const hasValidTarget =
        Boolean(targetPlayer) &&
        arePlayersOpponents(room, p, targetPlayer) &&
        s.targetSlotIndex !== null;

      const ref: SlotRef = {
        playerId: p.id,
        slotIndex: s.slotIndex,
        speed: s.speed,
        skillId: s.selectedSkillId,
        targetPlayerId: hasValidTarget && targetPlayer ? targetPlayer.id : '',
        targetSlotIndex: hasValidTarget && s.targetSlotIndex !== null ? s.targetSlotIndex : 0,
      };

      if (isReactiveDefenseCategory(cat)) {
        defenseSlots.push(ref);
        defenseByKey.set(slotKey(p.id, s.slotIndex), ref);
      }

      if (hasValidTarget && targetPlayer && s.targetSlotIndex !== null) {
        activeSlots.push(ref);
      }
    }
  }

  activeSlots.sort((a, b) => b.speed - a.speed);
  defenseSlots.sort((a, b) => b.speed - a.speed);

  const byKey = new Map<string, SlotRef>();
  for (const s of activeSlots) {
    byKey.set(slotKey(s.playerId, s.slotIndex), s);
  }

  const consumed = new Set<string>();
  const pairings: PlannedPairing[] = [];

  // Pass 1: Mutual targeting clashes
  for (const a of activeSlots) {
    const kA = slotKey(a.playerId, a.slotIndex);
    if (consumed.has(kA)) continue;
    const kB = slotKey(a.targetPlayerId, a.targetSlotIndex);
    const b = byKey.get(kB);
    if (
      b &&
      !consumed.has(kB) &&
      b.targetPlayerId === a.playerId &&
      b.targetSlotIndex === a.slotIndex
    ) {
      const catA = getSlotCategory(a.playerId, a.skillId);
      const catB = getSlotCategory(b.playerId, b.skillId);
      // Avoid pairing Evade with Guard/Evade so Evade stays available to dodge actual attacks
      if (!isOffensiveCategory(catA) && !isOffensiveCategory(catB) && (catA === 'evade' || catB === 'evade')) {
        continue;
      }
      consumed.add(kA);
      consumed.add(kB);
      pairings.push({
        kind: 'clash',
        left: a,
        rightPlayerId: b.playerId,
        rightSlotIndex: b.slotIndex,
        rightSkillId: b.skillId,
      });
    }
  }

  // Pass 2: Speed-based clash redirect
  for (const a of activeSlots) {
    const kA = slotKey(a.playerId, a.slotIndex);
    if (consumed.has(kA)) continue;
    const kB = slotKey(a.targetPlayerId, a.targetSlotIndex);
    const b = byKey.get(kB);
    if (b && !consumed.has(kB) && a.speed >= b.speed) {
      const catA = getSlotCategory(a.playerId, a.skillId);
      const catB = getSlotCategory(b.playerId, b.skillId);
      // Reactive defenses (Guard/Evade) shouldn't waste themselves redirecting non-offensive slots
      if (isReactiveDefenseCategory(catA) && !isOffensiveCategory(catB)) {
        continue;
      }
      if (!isOffensiveCategory(catA) && !isOffensiveCategory(catB)) {
        continue;
      }
      consumed.add(kA);
      consumed.add(kB);
      pairings.push({
        kind: 'clash',
        left: a,
        rightPlayerId: b.playerId,
        rightSlotIndex: b.slotIndex,
        rightSkillId: b.skillId,
      });
    }
  }

  // Pass 2.5: Reactive Defense Interception (ensure Guard/Evade defends against incoming offensive attacks even if slower or untargeted)
  for (const a of activeSlots) {
    const kA = slotKey(a.playerId, a.slotIndex);
    if (consumed.has(kA)) continue;
    const catA = getSlotCategory(a.playerId, a.skillId);
    if (!isOffensiveCategory(catA)) continue;

    const exactDefKey = slotKey(a.targetPlayerId, a.targetSlotIndex);
    let defSlot = defenseByKey.get(exactDefKey);
    if (defSlot && consumed.has(exactDefKey)) {
      defSlot = undefined;
    }
    if (!defSlot) {
      defSlot = defenseSlots.find(
        (d) => d.playerId === a.targetPlayerId && !consumed.has(slotKey(d.playerId, d.slotIndex))
      );
    }

    if (defSlot) {
      const kDef = slotKey(defSlot.playerId, defSlot.slotIndex);
      consumed.add(kA);
      consumed.add(kDef);
      pairings.push({
        kind: 'clash',
        left: a,
        rightPlayerId: defSlot.playerId,
        rightSlotIndex: defSlot.slotIndex,
        rightSkillId: defSlot.skillId,
      });
    }
  }

  // Pass 3: Remaining unopposed actions
  for (const a of activeSlots) {
    const kA = slotKey(a.playerId, a.slotIndex);
    if (consumed.has(kA)) continue;
    consumed.add(kA);
    pairings.push({
      kind: 'one_sided',
      left: a,
      rightPlayerId: a.targetPlayerId,
      rightSlotIndex: a.targetSlotIndex,
      rightSkillId: null,
    });
  }

  return pairings;
}

function flipCoins(
  count: number,
  sp: number,
  coinPower: number
): CoinFlipResult[] {
  const headsChance = clamp(0.5 + sp * 0.01, 0.05, 0.95);
  const results: CoinFlipResult[] = [];
  for (let i = 0; i < count; i++) {
    const isHeads = Math.random() < headsChance;
    results.push({
      coinIndex: i,
      isHeads,
      contribution: isHeads ? coinPower : 0,
    });
  }
  return results;
}

function rollDraftOptions(config: GameConfig): { skills: string[]; upgrades: string[] } {
  const skillPool = Object.keys(config.skills);
  const upgradePool = Object.keys(SUPPLY_UPGRADES);
  const skills = [...skillPool].sort(() => Math.random() - 0.5).slice(0, 3);
  const upgrades = [...upgradePool].sort(() => Math.random() - 0.5).slice(0, 2);
  return { skills, upgrades };
}

function checkAndConsumeConditional(
  cond: SkillConditional,
  owner: PlayerState,
  opponent: PlayerState
): boolean {
  const holder = cond.subject === 'self' ? owner : opponent;
  if (cond.threshold > 0) {
    const currentVal = holder.statuses[cond.status]?.[cond.metric] ?? 0;
    if (currentVal < cond.threshold) return false;

    if (cond.consumeAmount && cond.consumeAmount > 0) {
      if (cond.metric === 'count') {
        consumeStatusCount(holder.statuses, cond.status, cond.consumeAmount);
      } else {
        holder.statuses[cond.status].potency = Math.max(
          0,
          (holder.statuses[cond.status]?.potency ?? 0) - cond.consumeAmount
        );
        if (holder.statuses[cond.status].potency <= 0) {
          holder.statuses[cond.status].count = 0;
        }
      }
    }
  }
  return true;
}

interface PowerModifiers {
  bonusBasePower: number;
  bonusCoinPower: number;
  bonusClashPower: number;
  logs: string[];
}

function evaluatePowerConditionals(
  skill: Skill,
  owner: PlayerState,
  opponent: PlayerState,
  room: RoomState
): PowerModifiers {
  const mods: PowerModifiers = {
    bonusBasePower: 0,
    bonusCoinPower: 0,
    bonusClashPower: 0,
    logs: [],
  };

  for (const cond of skill.conditionals ?? []) {
    const trig = cond.trigger ?? 'status_threshold';
    if (trig !== 'status_threshold') continue;
    if (
      cond.rewardType !== 'bonus_base_power' &&
      cond.rewardType !== 'bonus_coin_power' &&
      cond.rewardType !== 'bonus_clash_power'
    ) {
      continue;
    }

    if (!checkAndConsumeConditional(cond, owner, opponent)) continue;

    const statusLabel = STATUS_META[cond.status]?.label ?? cond.status;
    if (cond.rewardType === 'bonus_base_power') {
      mods.bonusBasePower += cond.rewardValue;
      mods.logs.push(
        `${owner.name} (${cond.subject} ${statusLabel} ${cond.metric} ≥ ${cond.threshold}): +${cond.rewardValue} Base Power`
      );
    } else if (cond.rewardType === 'bonus_coin_power') {
      mods.bonusCoinPower += cond.rewardValue;
      mods.logs.push(
        `${owner.name} (${cond.subject} ${statusLabel} ${cond.metric} ≥ ${cond.threshold}): +${cond.rewardValue} Coin Power`
      );
    } else if (cond.rewardType === 'bonus_clash_power') {
      mods.bonusClashPower += cond.rewardValue;
      mods.logs.push(
        `${owner.name} (${cond.subject} ${statusLabel} ${cond.metric} ≥ ${cond.threshold}): +${cond.rewardValue} Clash Power`
      );
    }
  }

  // Passives adding Base/Coin/Clash power
  for (const passive of getPlayerPassives(room, owner)) {
    if (!isPassiveConditionMet(passive, owner, opponent)) continue;
    if (
      passive.attackTypeFilter &&
      passive.attackTypeFilter !== 'all' &&
      (!skillUsesAttackType(skill) || passive.attackTypeFilter !== skill.attackType)
    ) {
      continue;
    }
    if (passive.effectType === 'bonus_base_power') {
      mods.bonusBasePower += passive.effectValue;
      mods.logs.push(`${owner.name} [${passive.name}]: +${passive.effectValue} Base Power`);
    } else if (passive.effectType === 'bonus_coin_power') {
      mods.bonusCoinPower += passive.effectValue;
      mods.logs.push(`${owner.name} [${passive.name}]: +${passive.effectValue} Coin Power`);
    } else if (passive.effectType === 'bonus_clash_power') {
      mods.bonusClashPower += passive.effectValue;
      mods.logs.push(`${owner.name} [${passive.name}]: +${passive.effectValue} Clash Power`);
    }
  }

  // Custom Statuses modifying power
  const customMods = getCustomStatusPowerModsReadOnly(
    owner,
    getMergedCustomStatuses(room, owner)
  );
  mods.bonusBasePower += customMods.baseMod;
  mods.bonusCoinPower += customMods.coinMod;
  mods.bonusClashPower += customMods.clashMod;

  return mods;
}

function executeTremorBurst(
  defender: PlayerState,
  burstCount: number
): { burstStaggerAdded: number; triggeredStagger: boolean } {
  let burstStaggerAdded = 0;
  let triggeredStagger = false;

  for (let i = 0; i < burstCount; i++) {
    if (defender.statuses.tremor.potency <= 0 || defender.statuses.tremor.count <= 0) {
      break;
    }
    const pot = defender.statuses.tremor.potency;
    defender.staggerThreshold = Math.min(defender.maxHp, defender.staggerThreshold + pot);
    burstStaggerAdded += pot;
    consumeStatusCount(defender.statuses, 'tremor', 1);

    if (!defender.staggered && defender.hp > 0 && defender.hp <= defender.staggerThreshold) {
      defender.staggered = true;
      defender.sp = clamp(defender.sp - 12, -45, 45);
      triggeredStagger = true;
    }
  }

  return { burstStaggerAdded, triggeredStagger };
}

function getEffectivePowerParams(
  skill: Skill,
  owner: PlayerState,
  upgrades: ReturnType<typeof getPlayerUpgradeTotals>,
  condMods: PowerModifiers
) {
  const effectiveCoinPower =
    skill.coinPower +
    (skill.coinPower >= 0
      ? upgrades.bonusCoinPower + condMods.bonusCoinPower
      : -(upgrades.bonusCoinPower + condMods.bonusCoinPower));

  const startBasePower =
    skill.basePower +
    upgrades.bonusBasePower +
    condMods.bonusBasePower;

  return { effectiveCoinPower, startBasePower };
}

function executeSkillAttackCoins(params: {
  room: RoomState;
  attacker: PlayerState;
  defender: PlayerState;
  skill: Skill;
  attackerSlotIndex: 0 | 1;
  coinIndicesToExecute: number[];
  isCracked: boolean;
  clashOutcome: 'win' | 'lose' | 'unopposed';
  attackerUpgrades: ReturnType<typeof getPlayerUpgradeTotals>;
  attackerCondMods: PowerModifiers;
  playerMap: Map<string, PlayerState>;
  extraBonusDamagePct?: number;
}): {
  hitEvents: HitCoinEvent[];
  totalDamage: number;
  defenderStaggeredNow: boolean;
  splashResults: SplashTargetResult[];
  activatedConditionals: string[];
} {
  const {
    room,
    attacker,
    defender,
    skill,
    attackerSlotIndex,
    coinIndicesToExecute,
    isCracked,
    clashOutcome,
    attackerUpgrades,
    attackerCondMods,
    playerMap,
    extraBonusDamagePct = 0,
  } = params;

  const activatedConditionals: string[] = [];
  let conditionalBonusDmgPct = extraBonusDamagePct;
  let conditionalExtraTremorBurst = 0;

  const skillStatusGains: Array<{
    target: 'self' | 'target';
    status: StatusKey;
    potency: number;
    count: number;
  }> = [];

  // Pre-hit skill-level conditionals (status_threshold, on_clash_win, on_clash_lose)
  for (const cond of skill.conditionals ?? []) {
    const trig = cond.trigger ?? 'status_threshold';
    const matchesSkillTrigger =
      trig === 'status_threshold' ||
      (trig === 'on_clash_win' && clashOutcome === 'win') ||
      (trig === 'on_clash_lose' && clashOutcome === 'lose');

    if (!matchesSkillTrigger) continue;
    if (
      cond.rewardType === 'bonus_base_power' ||
      cond.rewardType === 'bonus_coin_power' ||
      cond.rewardType === 'bonus_clash_power'
    ) {
      continue;
    }
    if (!checkAndConsumeConditional(cond, attacker, defender)) continue;

    const statusLabel = STATUS_META[cond.status]?.label ?? cond.status;
    const prefix =
      trig === 'status_threshold'
        ? `${cond.subject} ${statusLabel} ${cond.metric} ≥ ${cond.threshold}`
        : trig.replace(/_/g, ' ');

    if (cond.rewardType === 'bonus_damage_pct') {
      conditionalBonusDmgPct += cond.rewardValue;
      activatedConditionals.push(`${attacker.name} (${prefix}): +${cond.rewardValue}% Damage`);
    } else if (cond.rewardType === 'tremor_burst') {
      conditionalExtraTremorBurst += cond.rewardValue;
      activatedConditionals.push(`${attacker.name} (${prefix}): Tremor Burst ×${cond.rewardValue}`);
    } else if (cond.rewardType === 'heal_hp' && attacker.alive) {
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + cond.rewardValue);
      activatedConditionals.push(`${attacker.name} (${prefix}): Heal +${cond.rewardValue}`);
    } else if (cond.rewardType === 'gain_sp') {
      attacker.sp = clamp(attacker.sp + cond.rewardValue, -45, 45);
      activatedConditionals.push(`${attacker.name} (${prefix}): +${cond.rewardValue} SP`);
    } else if (cond.rewardType === 'gain_shield' && attacker.alive) {
      attacker.shield = (attacker.shield ?? 0) + cond.rewardValue;
      activatedConditionals.push(`${attacker.name} (${prefix}): +${cond.rewardValue} Shield`);
    } else if (
      (cond.rewardType === 'inflict_status' || cond.rewardType === 'gain_status') &&
      cond.rewardStatus
    ) {
      const isPot = cond.rewardStatusMetric !== 'count';
      skillStatusGains.push({
        target: cond.rewardType === 'gain_status' ? 'self' : 'target',
        status: cond.rewardStatus,
        potency: isPot ? cond.rewardValue : 0,
        count: isPot ? 0 : cond.rewardValue,
      });
      activatedConditionals.push(
        `${attacker.name} (${prefix}): +${cond.rewardValue} ${STATUS_META[cond.rewardStatus]?.label ?? cond.rewardStatus}`
      );
    }
  }

  // Passive bonus damage % / reduction
  let passiveBonusDmgPct = 0;
  const attackerPassives = getPlayerPassives(room, attacker);
  const defenderPassives = getPlayerPassives(room, defender);
  for (const p of attackerPassives) {
    if (!isPassiveConditionMet(p, attacker, defender)) continue;
    if (
      p.attackTypeFilter &&
      p.attackTypeFilter !== 'all' &&
      (!skillUsesAttackType(skill) || p.attackTypeFilter !== skill.attackType)
    ) {
      continue;
    }
    if (p.effectType === 'bonus_damage_pct') {
      passiveBonusDmgPct += p.effectValue;
    } else if (p.effectType === 'unbreakable_bonus_dmg_pct' && isCracked) {
      passiveBonusDmgPct += p.effectValue;
    }
  }

  let passiveDmgRedPct = 0;
  for (const p of defenderPassives) {
    if (!isPassiveConditionMet(p, defender, attacker)) continue;
    if (
      p.attackTypeFilter &&
      p.attackTypeFilter !== 'all' &&
      (!skillUsesAttackType(skill) || p.attackTypeFilter !== skill.attackType)
    ) {
      continue;
    }
    if (p.effectType === 'damage_reduction_pct') {
      passiveDmgRedPct += p.effectValue;
    }
  }

  const { effectiveCoinPower, startBasePower } = getEffectivePowerParams(
    skill,
    attacker,
    attackerUpgrades,
    attackerCondMods
  );

  let runningPower = startBasePower;
  const hitEvents: HitCoinEvent[] = [];
  let totalDamage = 0;
  let defenderStaggeredNow = false;

  const atkCustomDefs = getMergedCustomStatuses(room, attacker);
  const defCustomDefs = getMergedCustomStatuses(room, defender);

  // Build expanded coin execution plan: original coin + any configured reuses
  const executionPlan: Array<{ coinIdx: number; isReuse: boolean }> = [];
  for (const cIdx of coinIndicesToExecute) {
    executionPlan.push({ coinIdx: cIdx, isReuse: false });
    const coinCfg = skill.coinConfigs?.[cIdx];
    if (coinCfg?.reusable) {
      const reuses = clamp(coinCfg.maxReuses ?? 1, 1, 3);
      for (let r = 0; r < reuses; r++) {
        executionPlan.push({ coinIdx: cIdx, isReuse: true });
      }
    }
  }

  for (let stepIdx = 0; stepIdx < executionPlan.length; stepIdx++) {
    if (!defender.alive) break;
    const { coinIdx, isReuse } = executionPlan[stepIdx];

    const headsChance = clamp(0.5 + attacker.sp * 0.01, 0.05, 0.95);
    const isHeads = Math.random() < headsChance;
    if (isHeads) {
      runningPower += effectiveCoinPower;
    }

    // Trigger attacker on_coin_flip custom statuses
    evaluateCustomStatusBehaviors(room, attacker, defender, 'on_coin_flip', atkCustomDefs);

    // Evaluate per-coin conditional triggers (on_hit_without_cracking, on_hit_cracked, on_reuse, on_heads)
    let perHitCondDmgPct = 0;
    let perHitTremorExtra = 0;
    const perHitCondStatuses: typeof skillStatusGains = [];

    for (const cond of skill.conditionals ?? []) {
      const trig = cond.trigger ?? 'status_threshold';
      if (trig === 'status_threshold' || trig === 'on_clash_win' || trig === 'on_clash_lose') {
        continue;
      }
      const fired =
        (trig === 'on_hit_without_cracking' && !isCracked) ||
        (trig === 'on_hit_cracked' && isCracked) ||
        (trig === 'on_reuse' && isReuse) ||
        (trig === 'on_heads' && isHeads);
      if (!fired) continue;
      if (!checkAndConsumeConditional(cond, attacker, defender)) continue;

      const label = `${skill.name} (${trig.replace(/_/g, ' ')})`;
      if (cond.rewardType === 'bonus_damage_pct') {
        perHitCondDmgPct += cond.rewardValue;
        activatedConditionals.push(`${label}: +${cond.rewardValue}% Dmg`);
      } else if (cond.rewardType === 'bonus_base_power' || cond.rewardType === 'bonus_coin_power') {
        runningPower += cond.rewardValue;
        activatedConditionals.push(`${label}: +${cond.rewardValue} Power`);
      } else if (cond.rewardType === 'tremor_burst') {
        perHitTremorExtra += cond.rewardValue;
      } else if (cond.rewardType === 'heal_hp' && attacker.alive) {
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + cond.rewardValue);
      } else if (cond.rewardType === 'gain_sp') {
        attacker.sp = clamp(attacker.sp + cond.rewardValue, -45, 45);
      } else if (cond.rewardType === 'gain_shield' && attacker.alive) {
        attacker.shield = (attacker.shield ?? 0) + cond.rewardValue;
      } else if (
        (cond.rewardType === 'inflict_status' || cond.rewardType === 'gain_status') &&
        cond.rewardStatus
      ) {
        const isPot = cond.rewardStatusMetric !== 'count';
        perHitCondStatuses.push({
          target: cond.rewardType === 'gain_status' ? 'self' : 'target',
          status: cond.rewardStatus,
          potency: isPot ? cond.rewardValue : 0,
          count: isPot ? 0 : cond.rewardValue,
        });
      }
    }

    const rollPower = Math.max(1, runningPower);

    // Poise critical hit check
    let isCrit = false;
    if (attacker.statuses.poise.potency > 0 && attacker.statuses.poise.count > 0) {
      const critChance = clamp(attacker.statuses.poise.potency * 0.05, 0, 0.95);
      if (Math.random() < critChance) {
        isCrit = true;
        consumeStatusCount(attacker.statuses, 'poise', 1);
      }
    }

    // Custom Status on_hit_given & on_hit_taken
    const atkOnHit = evaluateCustomStatusBehaviors(
      room,
      attacker,
      defender,
      'on_hit_given',
      atkCustomDefs
    );
    const defOnHit = evaluateCustomStatusBehaviors(
      room,
      defender,
      attacker,
      'on_hit_taken',
      defCustomDefs
    );

    const defRes = defender.resistances ?? DEFAULT_RESISTANCES;
    const resistMult = defRes[skill.attackType] ?? 1;
    const staggerMult = defender.staggered ? 1.75 : 1;
    const critMult = isCrit ? 1.35 : 1;
    const totalBonusPct =
      conditionalBonusDmgPct +
      perHitCondDmgPct +
      passiveBonusDmgPct +
      atkOnHit.dmgPctDelta +
      defOnHit.dmgPctDelta -
      passiveDmgRedPct;
    const condMult = Math.max(0.15, 1 + totalBonusPct / 100);
    const baseCoinDamage = Math.max(
      1,
      Math.round(rollPower * resistMult * staggerMult * critMult * condMult)
    );

    // Trigger defender's existing Rupture on hit
    let triggeredRupture = 0;
    if (defender.statuses.rupture.potency > 0 && defender.statuses.rupture.count > 0) {
      triggeredRupture = defender.statuses.rupture.potency;
      consumeStatusCount(defender.statuses, 'rupture', 1);
    }

    // Trigger defender's existing Sinking on hit
    let triggeredSinkingSp = 0;
    let triggeredSinkingHp = 0;
    if (defender.statuses.sinking.potency > 0 && defender.statuses.sinking.count > 0) {
      const pot = defender.statuses.sinking.potency;
      if (defender.sp > -45) {
        const prevSp = defender.sp;
        defender.sp = clamp(defender.sp - pot, -45, 45);
        triggeredSinkingSp = prevSp - defender.sp;
      } else {
        triggeredSinkingHp = Math.max(1, Math.floor(pot * 0.5));
      }
      consumeStatusCount(defender.statuses, 'sinking', 1);
    }

    const rawCoinHitDamage = baseCoinDamage + triggeredRupture + triggeredSinkingHp;
    const shieldRes = applyDamageWithShield(defender, rawCoinHitDamage);
    const totalCoinHitDamage = shieldRes.hpDamage;
    totalDamage += totalCoinHitDamage;
    attacker.damageDealt += totalCoinHitDamage;

    // Apply skill's per-coin status applications on hit
    const inflictedStatuses: NonNullable<HitCoinEvent['inflictedStatuses']> = [];
    for (const app of skill.effects.statusApplications ?? []) {
      if (app.coinIndex !== undefined && app.coinIndex !== coinIdx) continue;
      const receiver = app.target === 'self' ? attacker : defender;
      applyStatusStack(receiver.statuses, app.status, app.potency, app.count);
      inflictedStatuses.push({
        target: app.target,
        status: app.status,
        potency: app.potency,
        count: app.count,
      });
    }

    // Apply passive on-hit status effects & tremor bursts
    let passiveTremorExtra = 0;
    for (const p of attackerPassives) {
      if (!isPassiveConditionMet(p, attacker, defender)) continue;
      if (
        p.attackTypeFilter &&
        p.attackTypeFilter !== 'all' &&
        (!skillUsesAttackType(skill) || p.attackTypeFilter !== skill.attackType)
      ) {
        continue;
      }
      const pCount = p.effectCount ?? 1;
      if (p.effectType === 'on_hit_inflict_status' && p.effectStatus) {
        applyStatusStack(defender.statuses, p.effectStatus, p.effectValue, pCount);
        inflictedStatuses.push({
          target: 'target',
          status: p.effectStatus,
          potency: p.effectValue,
          count: pCount,
        });
      } else if (p.effectType === 'on_hit_gain_status' && p.effectStatus) {
        applyStatusStack(attacker.statuses, p.effectStatus, p.effectValue, pCount);
        inflictedStatuses.push({
          target: 'self',
          status: p.effectStatus,
          potency: p.effectValue,
          count: pCount,
        });
      } else if (p.effectType === 'on_hit_tremor_burst') {
        passiveTremorExtra += Math.max(1, Math.min(3, Math.round(p.effectValue)));
      }

      if (p.statusEffect?.enabled && p.statusEffect.trigger === 'on_hit') {
        const att = p.statusEffect;
        const receiver = att.target === 'self' ? attacker : defender;
        applyStatusStack(receiver.statuses, att.status, att.potency, att.count);
        inflictedStatuses.push({
          target: att.target,
          status: att.status,
          potency: att.potency,
          count: att.count,
        });
      }
    }

    // Apply defender when-hit status passives (retaliate / self buff)
    for (const p of defenderPassives) {
      if (!isPassiveConditionMet(p, defender, attacker)) continue;
      if (
        p.attackTypeFilter &&
        p.attackTypeFilter !== 'all' &&
        (!skillUsesAttackType(skill) || p.attackTypeFilter !== skill.attackType)
      ) {
        continue;
      }
      const pCount = p.effectCount ?? 1;
      if (p.effectType === 'on_hit_taken_inflict_status' && p.effectStatus) {
        applyStatusStack(attacker.statuses, p.effectStatus, p.effectValue, pCount);
        if (stepIdx === 0) {
          const stLabel = STATUS_META[p.effectStatus]?.label ?? p.effectStatus;
          activatedConditionals.push(
            `${defender.name} [${p.name}]: +${p.effectValue}/${pCount} ${stLabel} on ${attacker.name}`
          );
        }
      }
      if (p.statusEffect?.enabled && p.statusEffect.trigger === 'when_hit') {
        const att = p.statusEffect;
        const receiver = att.target === 'self' ? defender : attacker;
        applyStatusStack(receiver.statuses, att.status, att.potency, att.count);
        if (stepIdx === 0) {
          const stLabel = STATUS_META[att.status]?.label ?? att.status;
          activatedConditionals.push(
            `${defender.name} [${p.name}]: +${att.potency}/${att.count} ${stLabel} (${att.target === 'self' ? 'Self' : attacker.name})`
          );
        }
      }
    }

    // Apply support inflictions (Heal HP, SP Increase, Shield) per coin
    const inflictedSupport: NonNullable<HitCoinEvent['inflictedSupport']> = [];
    if (skill.effects.healOnHit && attacker.alive) {
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + skill.effects.healOnHit);
      inflictedSupport.push({
        target: 'self',
        kind: 'heal_hp',
        amount: skill.effects.healOnHit,
      });
    }
    for (const sup of skill.effects.supportApplications ?? []) {
      if (sup.coinIndex !== undefined && sup.coinIndex !== coinIdx) continue;
      const receiver = sup.target === 'self' ? attacker : defender;
      if (sup.kind === 'heal_hp' && receiver.alive) {
        receiver.hp = Math.min(receiver.maxHp, receiver.hp + sup.amount);
      } else if (sup.kind === 'gain_sp') {
        receiver.sp = clamp(receiver.sp + sup.amount, -45, 45);
      } else if (sup.kind === 'gain_shield' && receiver.alive) {
        receiver.shield = (receiver.shield ?? 0) + sup.amount;
      }
      inflictedSupport.push({
        target: sup.target,
        kind: sup.kind,
        amount: sup.amount,
      });
    }

    if (stepIdx === 0) {
      for (const cg of skillStatusGains) {
        const receiver = cg.target === 'self' ? attacker : defender;
        applyStatusStack(receiver.statuses, cg.status, cg.potency, cg.count);
        inflictedStatuses.push({
          target: cg.target,
          status: cg.status,
          potency: cg.potency,
          count: cg.count,
        });
      }
    }
    for (const cg of perHitCondStatuses) {
      const receiver = cg.target === 'self' ? attacker : defender;
      applyStatusStack(receiver.statuses, cg.status, cg.potency, cg.count);
      inflictedStatuses.push({
        target: cg.target,
        status: cg.status,
        potency: cg.potency,
        count: cg.count,
      });
    }

    // Tremor Burst on final execution step (+ any per-hit conditional / passive bursts)
    let triggeredTremorBurst = 0;
    const totalBursts =
      (stepIdx === executionPlan.length - 1
        ? (skill.effects.tremorBurst ?? 0) + conditionalExtraTremorBurst
        : 0) +
      perHitTremorExtra +
      passiveTremorExtra;
    if (totalBursts > 0 && defender.alive) {
      const burstRes = executeTremorBurst(defender, totalBursts);
      triggeredTremorBurst = burstRes.burstStaggerAdded;
      if (burstRes.triggeredStagger) {
        defenderStaggeredNow = true;
      }
    }

    // Attacker Bleed ticks on offensive coin flip
    let triggeredBleed = 0;
    if (
      attacker.statuses.bleed.potency > 0 &&
      attacker.statuses.bleed.count > 0 &&
      attacker.alive
    ) {
      const bleedRes = applyDamageWithShield(attacker, attacker.statuses.bleed.potency);
      triggeredBleed = bleedRes.hpDamage;
      consumeStatusCount(attacker.statuses, 'bleed', 1);
      if (attacker.hp <= 0) attacker.alive = false;
    }

    // Check Stagger threshold
    let appliedStagger = false;
    if (!defender.staggered && defender.hp > 0 && defender.hp <= defender.staggerThreshold) {
      defender.staggered = true;
      defender.sp = clamp(defender.sp - 12, -45, 45);
      appliedStagger = true;
      defenderStaggeredNow = true;
    }

    if (defender.hp <= 0) {
      defender.alive = false;
      attacker.kills += 1;
      attacker.sp = clamp(attacker.sp + 15, -45, 45);
    }

    hitEvents.push({
      coinIndex: coinIdx,
      isHeads,
      isCracked,
      isReuse,
      blockedByShield: shieldRes.blockedByShield > 0 ? shieldRes.blockedByShield : undefined,
      rollPower,
      damage: totalCoinHitDamage,
      resistanceMult: resistMult,
      isCrit,
      inflictedStatuses: inflictedStatuses.length > 0 ? inflictedStatuses : undefined,
      inflictedSupport: inflictedSupport.length > 0 ? inflictedSupport : undefined,
      triggeredBleed,
      triggeredRupture,
      triggeredSinkingSp,
      triggeredSinkingHp,
      triggeredTremorBurst,
      appliedStagger,
    });
  }

  // Attack Weight > 1: strike selected extra targets
  const splashResults: SplashTargetResult[] = [];
  const attackWeight = Math.max(1, skill.attackWeight ?? 1);

  if (attackWeight > 1 && attacker.alive && hitEvents.length > 0) {
    const attackerSlot = attacker.slots[attackerSlotIndex];
    const seenTargets = new Set<string>([attacker.id, defender.id]);
    const extraTargetIds: string[] = [];

    for (const extra of attackerSlot?.extraTargets ?? []) {
      if (extraTargetIds.length >= attackWeight - 1) break;
      if (seenTargets.has(extra.playerId)) continue;
      const candidate = playerMap.get(extra.playerId);
      if (candidate && candidate.alive && arePlayersOpponents(room, attacker, candidate)) {
        seenTargets.add(extra.playerId);
        extraTargetIds.push(extra.playerId);
      }
    }

    for (const subId of extraTargetIds) {
      const subDefender = playerMap.get(subId);
      if (!subDefender || !subDefender.alive) continue;
      const subHpBefore = subDefender.hp;
      const subHitEvents: HitCoinEvent[] = [];
      let subTotalDamage = 0;
      let subStaggeredNow = false;

      for (let c = 0; c < hitEvents.length; c++) {
        if (!subDefender.alive) break;
        const baseRoll = hitEvents[c];
        const subResMult = (subDefender.resistances ?? DEFAULT_RESISTANCES)[skill.attackType] ?? 1;
        const staggerMult = subDefender.staggered ? 1.75 : 1;
        const critMult = baseRoll.isCrit ? 1.35 : 1;
        const condMult = Math.max(0.15, 1 + (conditionalBonusDmgPct + passiveBonusDmgPct) / 100);
        const baseCoinDamage = Math.max(
          1,
          Math.round(baseRoll.rollPower * subResMult * staggerMult * critMult * condMult)
        );

        let triggeredRupture = 0;
        if (subDefender.statuses.rupture.potency > 0 && subDefender.statuses.rupture.count > 0) {
          triggeredRupture = subDefender.statuses.rupture.potency;
          consumeStatusCount(subDefender.statuses, 'rupture', 1);
        }

        let triggeredSinkingSp = 0;
        let triggeredSinkingHp = 0;
        if (subDefender.statuses.sinking.potency > 0 && subDefender.statuses.sinking.count > 0) {
          const pot = subDefender.statuses.sinking.potency;
          if (subDefender.sp > -45) {
            const prevSp = subDefender.sp;
            subDefender.sp = clamp(subDefender.sp - pot, -45, 45);
            triggeredSinkingSp = prevSp - subDefender.sp;
          } else {
            triggeredSinkingHp = Math.max(1, Math.floor(pot * 0.5));
          }
          consumeStatusCount(subDefender.statuses, 'sinking', 1);
        }

        const rawSubDmg = baseCoinDamage + triggeredRupture + triggeredSinkingHp;
        const subShield = applyDamageWithShield(subDefender, rawSubDmg);
        const totalCoinHitDamage = subShield.hpDamage;
        subTotalDamage += totalCoinHitDamage;
        attacker.damageDealt += totalCoinHitDamage;

        const subStatuses: NonNullable<HitCoinEvent['inflictedStatuses']> = [];
        for (const app of skill.effects.statusApplications ?? []) {
          if (app.coinIndex !== undefined && app.coinIndex !== baseRoll.coinIndex) continue;
          if (app.target !== 'target') continue;
          applyStatusStack(subDefender.statuses, app.status, app.potency, app.count);
          subStatuses.push({
            target: 'target',
            status: app.status,
            potency: app.potency,
            count: app.count,
          });
        }

        const subSupports: NonNullable<HitCoinEvent['inflictedSupport']> = [];
        for (const sup of skill.effects.supportApplications ?? []) {
          if (sup.coinIndex !== undefined && sup.coinIndex !== baseRoll.coinIndex) continue;
          if (sup.target !== 'target') continue;
          if (sup.kind === 'heal_hp' && subDefender.alive) {
            subDefender.hp = Math.min(subDefender.maxHp, subDefender.hp + sup.amount);
          } else if (sup.kind === 'gain_sp') {
            subDefender.sp = clamp(subDefender.sp + sup.amount, -45, 45);
          } else if (sup.kind === 'gain_shield' && subDefender.alive) {
            subDefender.shield = (subDefender.shield ?? 0) + sup.amount;
          }
          subSupports.push({
            target: 'target',
            kind: sup.kind,
            amount: sup.amount,
          });
        }

        let triggeredTremorBurst = 0;
        const totalBursts =
          c === hitEvents.length - 1
            ? (skill.effects.tremorBurst ?? 0) + conditionalExtraTremorBurst
            : 0;
        if (totalBursts > 0 && subDefender.alive) {
          const burstRes = executeTremorBurst(subDefender, totalBursts);
          triggeredTremorBurst = burstRes.burstStaggerAdded;
          if (burstRes.triggeredStagger) {
            subStaggeredNow = true;
          }
        }

        let appliedStagger = false;
        if (
          !subDefender.staggered &&
          subDefender.hp > 0 &&
          subDefender.hp <= subDefender.staggerThreshold
        ) {
          subDefender.staggered = true;
          subDefender.sp = clamp(subDefender.sp - 12, -45, 45);
          appliedStagger = true;
          subStaggeredNow = true;
        }

        if (subDefender.hp <= 0) {
          subDefender.alive = false;
          attacker.kills += 1;
          attacker.sp = clamp(attacker.sp + 15, -45, 45);
        }

        subHitEvents.push({
          coinIndex: baseRoll.coinIndex,
          isHeads: baseRoll.isHeads,
          isCracked,
          isReuse: baseRoll.isReuse,
          blockedByShield: subShield.blockedByShield > 0 ? subShield.blockedByShield : undefined,
          rollPower: baseRoll.rollPower,
          damage: totalCoinHitDamage,
          resistanceMult: subResMult,
          isCrit: baseRoll.isCrit,
          inflictedStatuses: subStatuses.length > 0 ? subStatuses : undefined,
          inflictedSupport: subSupports.length > 0 ? subSupports : undefined,
          triggeredBleed: 0,
          triggeredRupture,
          triggeredSinkingSp,
          triggeredSinkingHp,
          triggeredTremorBurst,
          appliedStagger,
        });
      }

      splashResults.push({
        targetPlayerId: subDefender.id,
        hitEvents: subHitEvents,
        totalDamage: subTotalDamage,
        hpBefore: subHpBefore,
        hpAfter: subDefender.hp,
        staggered: subStaggeredNow,
        defeated: !subDefender.alive,
      });
    }
  }

  return {
    hitEvents,
    totalDamage,
    defenderStaggeredNow,
    splashResults,
    activatedConditionals,
  };
}

export function resolveSimultaneousCombat(room: RoomState): CombatResolutionPacket {
  assignBotTurnChoices(room);

  const playerMap = new Map<string, PlayerState>();
  for (const p of room.players) {
    const cloned = structuredClone(p);
    cloned.sinResources = normalizeSinResources(cloned.sinResources);
    if (cloned.alive && !cloned.staggered) {
      const pCfg = getPlayerConfig(room, cloned.id);
      for (const s of cloned.slots) {
        if (!s.selectedSkillId) continue;
        const sk = getSkillFromConfig(pCfg, s.selectedSkillId);
        if (sk?.isEgo) {
          if (canAffordEgoCost(cloned.sinResources, sk.egoCost)) {
            for (const sin of SIN_ORDER) {
              const cost = Math.max(0, Math.floor(Number(sk.egoCost?.[sin]) || 0));
              if (cost > 0) {
                cloned.sinResources[sin] = Math.max(0, cloned.sinResources[sin] - cost);
              }
            }
          } else {
            s.selectedSkillId = null;
          }
        }
      }
    }
    playerMap.set(p.id, cloned);
  }

  const pairings = computeSimultaneousPairings([...playerMap.values()], room);
  const encounters: CombatEncounter[] = [];
  const consumedCounterSlots = new Set<string>();
  const consumedAssistSlots = new Set<string>();
  const awardedSinSlots = new Set<string>();
  const staggeredAtTurnStart = new Set(
    [...playerMap.values()].filter((p) => p.staggered).map((p) => p.id)
  );

  const awardSinResource = (
    actor: PlayerState,
    slotIdx: 0 | 1,
    skill: Skill | undefined
  ) => {
    if (!skill || skill.isEgo) return;
    const key = slotKey(actor.id, slotIdx);
    if (awardedSinSlots.has(key)) return;
    awardedSinSlots.add(key);
    actor.sinResources = normalizeSinResources(actor.sinResources);
    actor.sinResources[skill.affinity] = (actor.sinResources[skill.affinity] ?? 0) + 1;
  };

  for (let idx = 0; idx < pairings.length; idx++) {
    const pair = pairings[idx];
    const leftPlayer = playerMap.get(pair.left.playerId);
    const rightPlayer = playerMap.get(pair.rightPlayerId);
    if (!leftPlayer || !rightPlayer) continue;
    if (!leftPlayer.alive || !rightPlayer.alive) continue;

    const leftConfig = getPlayerConfig(room, leftPlayer.id);
    const rightConfig = getPlayerConfig(room, rightPlayer.id);

    const rawLeftSkill = getSkillFromConfig(leftConfig, pair.left.skillId);
    const rawRightSkill = pair.rightSkillId
      ? getSkillFromConfig(rightConfig, pair.rightSkillId)
      : undefined;

    if (!rawLeftSkill) continue;

    const leftSkill = clampSkillToBalance(rawLeftSkill, room.config.balanceLimits);
    const rightSkill = rawRightSkill
      ? clampSkillToBalance(rawRightSkill, room.config.balanceLimits)
      : undefined;

    const leftCat = leftSkill.skillCategory ?? 'attack';
    const rightCat = rightSkill?.skillCategory ?? 'attack';

    // Regular Counter only activates once you get hit by a skill — never initiates a clash/attack on its own
    if (leftCat === 'counter') {
      continue;
    }

    const leftKey = slotKey(leftPlayer.id, pair.left.slotIndex);
    const rightKey = slotKey(rightPlayer.id, pair.rightSlotIndex);

    // Mark clashable_counter slots consumed when they participate in this pairing so they don't also counter-double-fire
    if (leftCat === 'clashable_counter') {
      consumedCounterSlots.add(leftKey);
    }
    if (rightSkill && rightCat === 'clashable_counter') {
      consumedCounterSlots.add(rightKey);
    }

    // Helper: execute Clashable Guard shield-only resolution (0 damage, grants shield + self supports)
    const executeClashableGuardShield = (
      guardPlayer: PlayerState,
      guardOpponent: PlayerState,
      guardSk: Skill,
      coinIndices: number[],
      guardUpgrades: ReturnType<typeof getPlayerUpgradeTotals>,
      guardCondMods: ReturnType<typeof evaluatePowerConditionals>,
      isCracked: boolean
    ) => {
      const { effectiveCoinPower, startBasePower } = getEffectivePowerParams(
        guardSk,
        guardPlayer,
        guardUpgrades,
        guardCondMods
      );
      const safeCoinIndices =
        coinIndices.length > 0
          ? coinIndices
          : Array.from({ length: guardSk.coinCount }, (_, i) => i);

      let shieldRoll = startBasePower;
      const gHitEvents: HitCoinEvent[] = [];
      for (let i = 0; i < safeCoinIndices.length; i++) {
        const cIdx = safeCoinIndices[i];
        const isHeads = Math.random() < clamp(0.5 + guardPlayer.sp * 0.01, 0.05, 0.95);
        if (isHeads && !isCracked) {
          shieldRoll += effectiveCoinPower;
        }
        const coinRoll = Math.max(1, shieldRoll);
        gHitEvents.push({
          coinIndex: cIdx,
          isHeads,
          isCracked,
          shieldGained: i === safeCoinIndices.length - 1 ? coinRoll : undefined,
          rollPower: coinRoll,
          damage: 0,
          isCrit: false,
          triggeredBleed: 0,
          triggeredRupture: 0,
          triggeredSinkingSp: 0,
          triggeredSinkingHp: 0,
          triggeredTremorBurst: 0,
          appliedStagger: false,
        });
      }

      const gainedShield = Math.max(1, shieldRoll);
      guardPlayer.shield = (guardPlayer.shield ?? 0) + gainedShield;

      for (const sup of guardSk.effects.supportApplications ?? []) {
        if (sup.target === 'self') {
          if (sup.kind === 'heal_hp' && guardPlayer.alive) {
            guardPlayer.hp = Math.min(guardPlayer.maxHp, guardPlayer.hp + sup.amount);
          } else if (sup.kind === 'gain_sp') {
            guardPlayer.sp = clamp(guardPlayer.sp + sup.amount, -45, 45);
          } else if (sup.kind === 'gain_shield' && guardPlayer.alive) {
            guardPlayer.shield = (guardPlayer.shield ?? 0) + sup.amount;
          }
        }
      }
      for (const app of guardSk.effects.statusApplications ?? []) {
        if (app.target === 'self') {
          applyStatusStack(guardPlayer.statuses, app.status, app.potency, app.count);
        }
      }
      void guardOpponent;

      return { gainedShield, hitEvents: gHitEvents };
    };

    // Helper: trigger Counter follow-up if defender was hit by a skill and has an unconsumed Counter skill
    const tryQueueCounterFollowup = (
      hitReceiver: PlayerState,
      originalAttacker: PlayerState,
      preferredSlot?: 0 | 1,
      attackerAttackSlot: 0 | 1 = pair.left.slotIndex
    ) => {
      if (!hitReceiver.alive || staggeredAtTurnStart.has(hitReceiver.id) || !originalAttacker.alive) {
        return;
      }
      const recCfg = getPlayerConfig(room, hitReceiver.id);

      const candidateSlots =
        preferredSlot !== undefined
          ? [
              hitReceiver.slots[preferredSlot],
              ...hitReceiver.slots.filter((s) => s.slotIndex !== preferredSlot),
            ].filter(Boolean)
          : hitReceiver.slots;

      for (const s of candidateSlots) {
        const sKey = slotKey(hitReceiver.id, s.slotIndex);
        if (consumedCounterSlots.has(sKey) || !s.selectedSkillId) continue;
        const skRaw = getSkillFromConfig(recCfg, s.selectedSkillId);
        if (
          !skRaw ||
          (skRaw.skillCategory !== 'counter' && skRaw.skillCategory !== 'clashable_counter')
        ) {
          continue;
        }

        consumedCounterSlots.add(sKey);
        const counterSkill = clampSkillToBalance(skRaw, room.config.balanceLimits);
        awardSinResource(hitReceiver, s.slotIndex, counterSkill);
        const cUpgrades = getPlayerUpgradeTotals(hitReceiver);
        const cCondMods = evaluatePowerConditionals(
          counterSkill,
          hitReceiver,
          originalAttacker,
          room
        );
        const allIndices = Array.from({ length: counterSkill.coinCount }, (_, i) => i);
        const origAtkHpBefore = originalAttacker.hp;

        const counterRes = executeSkillAttackCoins({
          room,
          attacker: hitReceiver,
          defender: originalAttacker,
          skill: counterSkill,
          attackerSlotIndex: s.slotIndex,
          coinIndicesToExecute: allIndices,
          isCracked: false,
          clashOutcome: 'unopposed',
          attackerUpgrades: cUpgrades,
          attackerCondMods: cCondMods,
          playerMap,
        });

        encounters.push({
          id: `enc_${room.turn}_${idx}_counter_${hitReceiver.id}_${s.slotIndex}`,
          kind: 'one_sided',
          encounterType: 'counter_followup',
          leftPlayerId: hitReceiver.id,
          leftSlotIndex: s.slotIndex,
          leftSkillId: counterSkill.id,
          rightPlayerId: originalAttacker.id,
          rightSlotIndex: attackerAttackSlot,
          rightSkillId: null,
          clashSteps: [],
          winnerSide: 'left',
          hitEvents: counterRes.hitEvents,
          totalDamage: counterRes.totalDamage,
          defenderHpBefore: origAtkHpBefore,
          defenderHpAfter: originalAttacker.hp,
          defenderStaggered: counterRes.defenderStaggeredNow,
          defenderDefeated: !originalAttacker.alive,
          splashResults:
            counterRes.splashResults.length > 0 ? counterRes.splashResults : undefined,
          activatedConditionals: [
            ...cCondMods.logs,
            ...counterRes.activatedConditionals,
          ],
          summaryText: `${hitReceiver.name} Countered ${originalAttacker.name} with ${counterSkill.name} (${counterRes.totalDamage} dmg)`,
        });
        break;
      }
    };

    // Helper: trigger Assist Attack or Conditional Joint Combo after skill ends / on hit
    const tryQueueAssistOrJointCombo = (params: {
      initiator: PlayerState;
      initiatorSlotIndex: 0 | 1;
      initiatorSkill: Skill;
      primaryTarget: PlayerState;
      didHit: boolean;
      wonClash: boolean;
      suffix: string;
    }) => {
      const {
        initiator,
        initiatorSlotIndex,
        initiatorSkill,
        primaryTarget,
        didHit,
        wonClash,
        suffix,
      } = params;

      const sKey = slotKey(initiator.id, initiatorSlotIndex);
      if (consumedAssistSlots.has(sKey) || !initiator.alive) return;

      const slot = initiator.slots[initiatorSlotIndex];
      if (!slot?.assistPartnerId || !slot?.assistSkillId) return;

      const partner = playerMap.get(slot.assistPartnerId);
      if (!partner || !partner.alive || partner.id === initiator.id) return;
      if (isOneVsAllRoom(room) && arePlayersOpponents(room, initiator, partner)) return;

      const partnerConfig = getPlayerConfig(room, partner.id);
      const rawAssistSkill = getSkillFromConfig(partnerConfig, slot.assistSkillId);
      if (!rawAssistSkill || rawAssistSkill.isEgo) return;

      const assistSkill = clampSkillToBalance(rawAssistSkill, room.config.balanceLimits);
      if (
        assistSkill.skillCategory === 'guard' ||
        assistSkill.skillCategory === 'evade' ||
        assistSkill.skillCategory === 'clashable_guard'
      ) {
        return;
      }

      const explicitTarget = slot.assistTargetPlayerId
        ? playerMap.get(slot.assistTargetPlayerId)
        : undefined;
      const comboTarget =
        explicitTarget &&
        explicitTarget.alive &&
        arePlayersOpponents(room, partner, explicitTarget)
          ? explicitTarget
          : primaryTarget.alive && arePlayersOpponents(room, partner, primaryTarget)
            ? primaryTarget
            : undefined;
      if (!comboTarget) return;

      const jointCfg = initiatorSkill.jointCombo;
      const condTargetCheck =
        jointCfg?.subject === 'target' &&
        primaryTarget.id !== comboTarget.id &&
        (primaryTarget.statuses?.[jointCfg.status ?? 'burn']?.[jointCfg.metric ?? 'potency'] ?? 0) >=
          (jointCfg.threshold ?? 0)
          ? primaryTarget
          : comboTarget;

      const condEval = isJointComboConditionMet(jointCfg, initiator, condTargetCheck, {
        didHit,
        wonClash,
      });
      if (!condEval.met) return;

      consumedAssistSlots.add(sKey);
      const isConditionalJoint = jointCfg?.mode === 'conditional_joint';
      const bonusDmgPct = jointCfg?.bonusDamagePct ?? 0;

      const aUpgrades = getPlayerUpgradeTotals(partner);
      const aCondMods = evaluatePowerConditionals(assistSkill, partner, comboTarget, room);
      const allCoinIndices = Array.from({ length: assistSkill.coinCount }, (_, i) => i);
      const targetHpBefore = comboTarget.hp;

      const assistRes = executeSkillAttackCoins({
        room,
        attacker: partner,
        defender: comboTarget,
        skill: assistSkill,
        attackerSlotIndex: 0,
        coinIndicesToExecute: allCoinIndices,
        isCracked: false,
        clashOutcome: 'unopposed',
        attackerUpgrades: aUpgrades,
        attackerCondMods: aCondMods,
        playerMap,
        extraBonusDamagePct: bonusDmgPct,
      });

      const encounterType = isConditionalJoint ? 'joint_combo' : 'assist_followup';
      const jointLabel = isConditionalJoint
        ? `JOINT COMBO · ${condEval.reason}`
        : jointCfg?.mode === 'assist_on_hit'
          ? 'ASSIST ON HIT'
          : 'ASSIST ATTACK';

      encounters.push({
        id: `enc_${room.turn}_${idx}_${suffix}_${partner.id}`,
        kind: 'one_sided',
        encounterType,
        leftPlayerId: partner.id,
        leftSlotIndex: 0,
        leftSkillId: assistSkill.id,
        rightPlayerId: comboTarget.id,
        rightSlotIndex: 0,
        rightSkillId: null,
        jointInitiatorPlayerId: initiator.id,
        jointInitiatorSkillId: initiatorSkill.id,
        jointComboLabel: jointLabel,
        clashSteps: [],
        winnerSide: 'left',
        hitEvents: assistRes.hitEvents,
        totalDamage: assistRes.totalDamage,
        defenderHpBefore: targetHpBefore,
        defenderHpAfter: comboTarget.hp,
        defenderStaggered: assistRes.defenderStaggeredNow,
        defenderDefeated: !comboTarget.alive,
        splashResults:
          assistRes.splashResults.length > 0 ? assistRes.splashResults : undefined,
        activatedConditionals: [
          ...(bonusDmgPct > 0 ? [`Joint Synergy: +${bonusDmgPct}% Damage`] : []),
          ...aCondMods.logs,
          ...assistRes.activatedConditionals,
        ],
        summaryText: isConditionalJoint
          ? `${initiator.name} × ${partner.name} JOINT COMBO [${assistSkill.name}] on ${comboTarget.name} (${assistRes.totalDamage} dmg)`
          : `${partner.name} Assisted ${initiator.name} with [${assistSkill.name}] on ${comboTarget.name} (${assistRes.totalDamage} dmg)`,
      });

      if (assistRes.hitEvents.some((h) => !h.evaded)) {
        tryQueueCounterFollowup(comboTarget, partner, undefined, 0);
        for (const sp of assistRes.splashResults) {
          if (sp.hitEvents.some((h) => !h.evaded)) {
            const spPlayer = playerMap.get(sp.targetPlayerId);
            if (spPlayer) tryQueueCounterFollowup(spPlayer, partner, undefined, 0);
          }
        }
      }
    };

    const isOffensiveCat = (cat: string) => cat === 'attack' || cat === 'clashable_counter';
    const isGuardCat = (cat: string) => cat === 'guard' || cat === 'clashable_guard';

    // Handle Evade vs Attack / Clashable Counter (Evade dodges if Evade clash power > Attack clash power)
    if (
      (leftCat === 'evade' && rightSkill && isOffensiveCat(rightCat)) ||
      (rightSkill && rightCat === 'evade' && isOffensiveCat(leftCat))
    ) {
      const isEvaderLeft = leftCat === 'evade';
      const evader = isEvaderLeft ? leftPlayer : rightPlayer;
      const evadeSk = isEvaderLeft ? leftSkill : rightSkill!;
      const attackerP = isEvaderLeft ? rightPlayer : leftPlayer;
      const attackerSlot = isEvaderLeft ? pair.rightSlotIndex : pair.left.slotIndex;
      const atkSk = isEvaderLeft ? rightSkill! : leftSkill;

      if (attackerP.staggered) {
        continue;
      }

      awardSinResource(
        evader,
        isEvaderLeft ? pair.left.slotIndex : pair.rightSlotIndex,
        evadeSk
      );
      awardSinResource(attackerP, attackerSlot, atkSk);

      const eUp = getPlayerUpgradeTotals(evader);
      const aUp = getPlayerUpgradeTotals(attackerP);
      const eMods = evaluatePowerConditionals(evadeSk, evader, attackerP, room);
      const aMods = evaluatePowerConditionals(atkSk, attackerP, evader, room);

      const eParams = getEffectivePowerParams(evadeSk, evader, eUp, eMods);
      const aParams = getEffectivePowerParams(atkSk, attackerP, aUp, aMods);

      const eFlips = flipCoins(evadeSk.coinCount, evader.sp, eParams.effectiveCoinPower);
      const aFlips = flipCoins(atkSk.coinCount, attackerP.sp, aParams.effectiveCoinPower);

      const evadeRoll =
        eParams.startBasePower +
        (evadeSk.effects.bonusClashPower ?? 0) +
        eMods.bonusClashPower +
        eFlips.reduce((s, f) => s + f.contribution, 0);
      const atkRoll =
        aParams.startBasePower +
        (atkSk.effects.bonusClashPower ?? 0) +
        aMods.bonusClashPower +
        aFlips.reduce((s, f) => s + f.contribution, 0);

      const evaded = !evader.staggered && evadeRoll > atkRoll;

      const step: ClashStep = {
        roundIndex: 1,
        leftCoinsRemaining: isEvaderLeft ? evadeSk.coinCount : atkSk.coinCount,
        rightCoinsRemaining: isEvaderLeft ? atkSk.coinCount : evadeSk.coinCount,
        leftFlips: isEvaderLeft ? eFlips : aFlips,
        rightFlips: isEvaderLeft ? aFlips : eFlips,
        leftTotalPower: isEvaderLeft ? evadeRoll : atkRoll,
        rightTotalPower: isEvaderLeft ? atkRoll : evadeRoll,
        winner: evaded
          ? isEvaderLeft
            ? 'left'
            : 'right'
          : isEvaderLeft
            ? 'right'
            : 'left',
        shatteredSide: null,
      };

      if (evaded) {
        evader.sp = clamp(evader.sp + 8 + (evadeSk.effects.onClashWinSp ?? 0), -45, 45);
        for (const p of getPlayerPassives(room, evader)) {
          if (!isPassiveConditionMet(p, evader, attackerP)) continue;
          const pCount = p.effectCount ?? 1;
          if (p.effectType === 'on_clash_win_heal_hp' && evader.alive) {
            evader.hp = Math.min(evader.maxHp, evader.hp + p.effectValue);
          } else if (p.effectType === 'on_clash_win_gain_sp') {
            evader.sp = clamp(evader.sp + p.effectValue, -45, 45);
          } else if (p.effectType === 'on_clash_win_inflict_status' && p.effectStatus) {
            applyStatusStack(attackerP.statuses, p.effectStatus, p.effectValue, pCount);
          } else if (p.effectType === 'on_clash_win_gain_status' && p.effectStatus) {
            applyStatusStack(evader.statuses, p.effectStatus, p.effectValue, pCount);
          }
          if (p.statusEffect?.enabled && p.statusEffect.trigger === 'on_clash_win') {
            const att = p.statusEffect;
            const receiver = att.target === 'self' ? evader : attackerP;
            applyStatusStack(receiver.statuses, att.status, att.potency, att.count);
          }
        }
        evaluateCustomStatusBehaviors(
          room,
          evader,
          attackerP,
          'on_clash_win',
          getMergedCustomStatuses(room, evader)
        );
        evaluateCustomStatusBehaviors(
          room,
          attackerP,
          evader,
          'on_clash_lose',
          getMergedCustomStatuses(room, attackerP)
        );
        for (const sup of evadeSk.effects.supportApplications ?? []) {
          if (sup.target === 'self') {
            if (sup.kind === 'heal_hp') evader.hp = Math.min(evader.maxHp, evader.hp + sup.amount);
            else if (sup.kind === 'gain_sp') evader.sp = clamp(evader.sp + sup.amount, -45, 45);
            else if (sup.kind === 'gain_shield') evader.shield = (evader.shield ?? 0) + sup.amount;
          }
        }
        encounters.push({
          id: `enc_${room.turn}_${idx}`,
          kind: 'clash',
          encounterType: 'evade_clash',
          leftPlayerId: leftPlayer.id,
          leftSlotIndex: pair.left.slotIndex,
          leftSkillId: leftSkill.id,
          rightPlayerId: rightPlayer.id,
          rightSlotIndex: pair.rightSlotIndex,
          rightSkillId: rightSkill?.id ?? null,
          clashSteps: [step],
          winnerSide: isEvaderLeft ? 'left' : 'right',
          hitEvents: [
            {
              coinIndex: 0,
              isHeads: true,
              evaded: true,
              rollPower: evadeRoll,
              damage: 0,
              isCrit: false,
              triggeredBleed: 0,
              triggeredRupture: 0,
              triggeredSinkingSp: 0,
              triggeredSinkingHp: 0,
              triggeredTremorBurst: 0,
              appliedStagger: false,
            },
          ],
          totalDamage: 0,
          defenderHpBefore: attackerP.hp,
          defenderHpAfter: attackerP.hp,
          defenderStaggered: false,
          defenderDefeated: false,
          activatedConditionals: [...eMods.logs, ...aMods.logs],
          summaryText: `${evader.name} Evaded ${attackerP.name}'s ${atkSk.name} (${evadeRoll} vs ${atkRoll})!`,
        });
      } else {
        const hpBefore = evader.hp;
        const atkRes = executeSkillAttackCoins({
          room,
          attacker: attackerP,
          defender: evader,
          skill: atkSk,
          attackerSlotIndex: attackerSlot,
          coinIndicesToExecute: Array.from({ length: atkSk.coinCount }, (_, i) => i),
          isCracked: false,
          clashOutcome: 'win',
          attackerUpgrades: aUp,
          attackerCondMods: aMods,
          playerMap,
        });
        encounters.push({
          id: `enc_${room.turn}_${idx}`,
          kind: 'clash',
          encounterType: 'evade_clash',
          leftPlayerId: leftPlayer.id,
          leftSlotIndex: pair.left.slotIndex,
          leftSkillId: leftSkill.id,
          rightPlayerId: rightPlayer.id,
          rightSlotIndex: pair.rightSlotIndex,
          rightSkillId: rightSkill?.id ?? null,
          clashSteps: [step],
          winnerSide: isEvaderLeft ? 'right' : 'left',
          hitEvents: atkRes.hitEvents,
          totalDamage: atkRes.totalDamage,
          defenderHpBefore: hpBefore,
          defenderHpAfter: evader.hp,
          defenderStaggered: atkRes.defenderStaggeredNow,
          defenderDefeated: !evader.alive,
          splashResults: atkRes.splashResults.length > 0 ? atkRes.splashResults : undefined,
          activatedConditionals: [...eMods.logs, ...aMods.logs, ...atkRes.activatedConditionals],
          summaryText: `${evader.name} failed Evade (${evadeRoll} vs ${atkRoll}) — ${attackerP.name} hit for ${atkRes.totalDamage} dmg!`,
        });
        tryQueueAssistOrJointCombo({
          initiator: attackerP,
          initiatorSlotIndex: attackerSlot,
          initiatorSkill: atkSk,
          primaryTarget: evader,
          didHit: atkRes.hitEvents.length > 0,
          wonClash: true,
          suffix: 'assist_evade_fail',
        });
        if (atkRes.hitEvents.some((h) => !h.evaded)) {
          tryQueueCounterFollowup(
            evader,
            attackerP,
            isEvaderLeft ? pair.left.slotIndex : pair.rightSlotIndex,
            attackerSlot
          );
          for (const sp of atkRes.splashResults) {
            if (sp.hitEvents.some((h) => !h.evaded)) {
              const spPlayer = playerMap.get(sp.targetPlayerId);
              if (spPlayer) tryQueueCounterFollowup(spPlayer, attackerP, undefined, attackerSlot);
            }
          }
        }
      }
      continue;
    }

    // Evade without an opposing offensive skill does nothing (never deals attack damage)
    if (leftCat === 'evade' || (rightSkill && rightCat === 'evade')) {
      continue;
    }

    // Unopposed Guard (no opposing skill to clash) does not win a clash, so grants 0 shield and 0 damage
    if (isGuardCat(leftCat) && (!rightSkill || rightCat === 'counter')) {
      continue;
    }

    // Standard Attack vs Attack Clash or One-Sided Strike
    if (!leftPlayer.staggered) {
      awardSinResource(leftPlayer, pair.left.slotIndex, leftSkill);
    }
    if (rightSkill && !rightPlayer.staggered) {
      awardSinResource(rightPlayer, pair.rightSlotIndex, rightSkill);
    }

    const leftUpgrades = getPlayerUpgradeTotals(leftPlayer);
    const rightUpgrades = getPlayerUpgradeTotals(rightPlayer);
    const leftCondMods = evaluatePowerConditionals(leftSkill, leftPlayer, rightPlayer, room);
    const rightCondMods = rightSkill
      ? evaluatePowerConditionals(rightSkill, rightPlayer, leftPlayer, room)
      : { bonusBasePower: 0, bonusCoinPower: 0, bonusClashPower: 0, logs: [] };

    const clashSteps: ClashStep[] = [];
    let winnerSide: 'left' | 'right' = 'left';

    if (
      pair.kind === 'clash' &&
      rightSkill &&
      !rightPlayer.staggered &&
      !leftPlayer.staggered
    ) {
      let leftCoins = Math.max(1, leftSkill.coinCount);
      let rightCoins = Math.max(1, rightSkill.coinCount);
      let roundIndex = 0;

      while (leftCoins > 0 && rightCoins > 0 && roundIndex < 16) {
        roundIndex++;
        const lParams = getEffectivePowerParams(leftSkill, leftPlayer, leftUpgrades, leftCondMods);
        const rParams = getEffectivePowerParams(rightSkill, rightPlayer, rightUpgrades, rightCondMods);

        const leftFlips = flipCoins(leftCoins, leftPlayer.sp, lParams.effectiveCoinPower);
        const rightFlips = flipCoins(rightCoins, rightPlayer.sp, rParams.effectiveCoinPower);

        const leftTotalPower =
          lParams.startBasePower +
          (leftSkill.effects.bonusClashPower ?? 0) +
          leftCondMods.bonusClashPower +
          leftFlips.reduce((acc, c) => acc + c.contribution, 0);

        const rightTotalPower =
          rParams.startBasePower +
          (rightSkill.effects.bonusClashPower ?? 0) +
          rightCondMods.bonusClashPower +
          rightFlips.reduce((acc, c) => acc + c.contribution, 0);

        let winner: 'left' | 'right' | 'tie' = 'tie';
        let shatteredSide: 'left' | 'right' | null = null;

        if (leftTotalPower > rightTotalPower) {
          winner = 'left';
          shatteredSide = 'right';
          rightCoins--;
        } else if (rightTotalPower > leftTotalPower) {
          winner = 'right';
          shatteredSide = 'left';
          leftCoins--;
        }

        clashSteps.push({
          roundIndex,
          leftCoinsRemaining: leftCoins,
          rightCoinsRemaining: rightCoins,
          leftFlips,
          rightFlips,
          leftTotalPower,
          rightTotalPower,
          winner,
          shatteredSide,
        });
      }

      if (leftCoins > 0 && rightCoins <= 0) {
        winnerSide = 'left';
      } else if (rightCoins > 0 && leftCoins <= 0) {
        winnerSide = 'right';
      } else {
        winnerSide = leftPlayer.sp >= rightPlayer.sp ? 'left' : 'right';
      }
    } else if (leftPlayer.staggered && rightSkill) {
      winnerSide = 'right';
    } else {
      winnerSide = 'left';
    }

    const attacker = winnerSide === 'left' ? leftPlayer : rightPlayer;
    const defender = winnerSide === 'left' ? rightPlayer : leftPlayer;
    const winningSkill = winnerSide === 'left' ? leftSkill : rightSkill ?? leftSkill;
    const losingSkill = winnerSide === 'left' ? rightSkill : leftSkill;
    const attackerSlotIndex = winnerSide === 'left' ? pair.left.slotIndex : pair.rightSlotIndex;
    const loserSlotIndex = winnerSide === 'left' ? pair.rightSlotIndex : pair.left.slotIndex;
    const attackerUpgrades = winnerSide === 'left' ? leftUpgrades : rightUpgrades;
    const attackerCondMods = winnerSide === 'left' ? leftCondMods : rightCondMods;
    const loserUpgrades = winnerSide === 'left' ? rightUpgrades : leftUpgrades;
    const loserCondMods = winnerSide === 'left' ? rightCondMods : leftCondMods;

    const clashWinPassiveLogs: string[] = [];
    const isActualClash = pair.kind === 'clash' && Boolean(rightSkill);
    if (isActualClash) {
      const spWinBonus = 10 + (winningSkill.effects.onClashWinSp ?? 0);
      attacker.sp = clamp(attacker.sp + spWinBonus, -45, 45);
      defender.sp = clamp(defender.sp - 8, -45, 45);

      // Clash-win passives
      for (const p of getPlayerPassives(room, attacker)) {
        if (!isPassiveConditionMet(p, attacker, defender)) continue;
        if (
          p.attackTypeFilter &&
          p.attackTypeFilter !== 'all' &&
          (!skillUsesAttackType(winningSkill) || p.attackTypeFilter !== winningSkill.attackType)
        ) {
          continue;
        }
        const pCount = p.effectCount ?? 1;
        if (p.effectType === 'on_clash_win_heal_hp' && attacker.alive) {
          attacker.hp = Math.min(attacker.maxHp, attacker.hp + p.effectValue);
        } else if (p.effectType === 'on_clash_win_gain_sp') {
          attacker.sp = clamp(attacker.sp + p.effectValue, -45, 45);
        } else if (p.effectType === 'on_clash_win_inflict_status' && p.effectStatus) {
          applyStatusStack(defender.statuses, p.effectStatus, p.effectValue, pCount);
          const stLabel = STATUS_META[p.effectStatus]?.label ?? p.effectStatus;
          clashWinPassiveLogs.push(
            `${attacker.name} [${p.name}]: +${p.effectValue}/${pCount} ${stLabel}`
          );
        } else if (p.effectType === 'on_clash_win_gain_status' && p.effectStatus) {
          applyStatusStack(attacker.statuses, p.effectStatus, p.effectValue, pCount);
          const stLabel = STATUS_META[p.effectStatus]?.label ?? p.effectStatus;
          clashWinPassiveLogs.push(
            `${attacker.name} [${p.name}]: Self +${p.effectValue}/${pCount} ${stLabel}`
          );
        }

        if (p.statusEffect?.enabled && p.statusEffect.trigger === 'on_clash_win') {
          const att = p.statusEffect;
          const receiver = att.target === 'self' ? attacker : defender;
          applyStatusStack(receiver.statuses, att.status, att.potency, att.count);
          const stLabel = STATUS_META[att.status]?.label ?? att.status;
          clashWinPassiveLogs.push(
            `${attacker.name} [${p.name}]: ${att.target === 'self' ? 'Self ' : ''}+${att.potency}/${att.count} ${stLabel}`
          );
        }
      }

      // Custom status on_clash_win / on_clash_lose
      evaluateCustomStatusBehaviors(
        room,
        attacker,
        defender,
        'on_clash_win',
        getMergedCustomStatuses(room, attacker)
      );
      evaluateCustomStatusBehaviors(
        room,
        defender,
        attacker,
        'on_clash_lose',
        getMergedCustomStatuses(room, defender)
      );
    }

    const remainingCoinsCount =
      clashSteps.length > 0
        ? Math.max(
            1,
            winnerSide === 'left'
              ? clashSteps[clashSteps.length - 1].leftCoinsRemaining
              : clashSteps[clashSteps.length - 1].rightCoinsRemaining
          )
        : winningSkill.coinCount;

    // Surviving coins are the last `remainingCoinsCount` indices of the skill (since shattered coins break from front)
    const startIdx = Math.max(0, winningSkill.coinCount - remainingCoinsCount);
    const winningCoinIndices: number[] = [];
    for (let i = startIdx; i < winningSkill.coinCount; i++) {
      winningCoinIndices.push(i);
    }

    const defenderHpBefore = defender.hp;

    let primaryHitEvents: HitCoinEvent[] = [];
    let primarySplashResults: SplashTargetResult[] = [];

    if (isGuardCat(winningSkill.skillCategory ?? 'attack')) {
      // Guard / Clashable Guard ONLY grants Shield once it wins an actual clash (0 HP damage!)
      if (!isActualClash) {
        continue;
      }
      const guardRes = executeClashableGuardShield(
        attacker,
        defender,
        winningSkill,
        winningCoinIndices,
        attackerUpgrades,
        attackerCondMods,
        false
      );

      encounters.push({
        id: `enc_${room.turn}_${idx}`,
        kind: 'clash',
        encounterType: 'guard_block',
        leftPlayerId: leftPlayer.id,
        leftSlotIndex: pair.left.slotIndex,
        leftSkillId: leftSkill.id,
        rightPlayerId: rightPlayer.id,
        rightSlotIndex: pair.rightSlotIndex,
        rightSkillId: rightSkill?.id ?? null,
        clashSteps,
        winnerSide,
        hitEvents: guardRes.hitEvents,
        totalDamage: 0,
        defenderHpBefore,
        defenderHpAfter: defender.hp,
        defenderStaggered: defender.staggered,
        defenderDefeated: !defender.alive,
        activatedConditionals: [
          ...leftCondMods.logs,
          ...rightCondMods.logs,
          ...clashWinPassiveLogs,
        ],
        egoTriggered: Boolean(isActualClash && winningSkill.isEgo),
        summaryText: `${attacker.name} won clash with Guard [${winningSkill.name}] (+${guardRes.gainedShield} Shield, 0 dmg)`,
      });
    } else {
      const atkRes = executeSkillAttackCoins({
        room,
        attacker,
        defender,
        skill: winningSkill,
        attackerSlotIndex,
        coinIndicesToExecute: winningCoinIndices,
        isCracked: false,
        clashOutcome: isActualClash ? 'win' : 'unopposed',
        attackerUpgrades,
        attackerCondMods,
        playerMap,
      });

      primaryHitEvents = atkRes.hitEvents;
      primarySplashResults = atkRes.splashResults;

      const totalAcrossTargets =
        atkRes.totalDamage +
        atkRes.splashResults.reduce((sum, s) => sum + s.totalDamage, 0);
      const targetCountLabel =
        atkRes.splashResults.length > 0
          ? ` across ${1 + atkRes.splashResults.length} targets`
          : '';

      encounters.push({
        id: `enc_${room.turn}_${idx}`,
        kind: isActualClash ? 'clash' : 'one_sided',
        encounterType: 'normal',
        leftPlayerId: leftPlayer.id,
        leftSlotIndex: pair.left.slotIndex,
        leftSkillId: leftSkill.id,
        rightPlayerId: rightPlayer.id,
        rightSlotIndex: pair.rightSlotIndex,
        rightSkillId: rightSkill?.id ?? null,
        clashSteps,
        winnerSide,
        hitEvents: atkRes.hitEvents,
        totalDamage: atkRes.totalDamage,
        defenderHpBefore,
        defenderHpAfter: defender.hp,
        defenderStaggered: atkRes.defenderStaggeredNow,
        defenderDefeated: !defender.alive,
        splashResults:
          atkRes.splashResults.length > 0 ? atkRes.splashResults : undefined,
        activatedConditionals: [
          ...leftCondMods.logs,
          ...rightCondMods.logs,
          ...clashWinPassiveLogs,
          ...atkRes.activatedConditionals,
        ],
        egoTriggered: Boolean(isActualClash && winningSkill.isEgo),
        summaryText: isActualClash
          ? `${attacker.name} won clash with ${winningSkill.name} (${totalAcrossTargets} dmg${targetCountLabel})`
          : `${attacker.name} struck unopposed with ${winningSkill.name} (${totalAcrossTargets} dmg${targetCountLabel})`,
      });

      // Trigger Assist Attack / Conditional Joint Combo after primary skill hits/ends
      tryQueueAssistOrJointCombo({
        initiator: attacker,
        initiatorSlotIndex: attackerSlotIndex,
        initiatorSkill: winningSkill,
        primaryTarget: defender,
        didHit: atkRes.hitEvents.length > 0,
        wonClash: isActualClash,
        suffix: 'assist_main',
      });
    }

    // UNBREAKABLE COINS: If this was a clash and the loser survived, check if losingSkill has Unbreakable coins!
    if (isActualClash && losingSkill && defender.alive && attacker.alive) {
      const unbreakableIndices: number[] = [];
      for (let i = 0; i < losingSkill.coinCount; i++) {
        if (losingSkill.coinConfigs?.[i]?.unbreakable) {
          unbreakableIndices.push(i);
        }
      }

      if (unbreakableIndices.length > 0) {
        if (isGuardCat(losingSkill.skillCategory ?? 'attack')) {
          const guardUnbreakable = executeClashableGuardShield(
            defender,
            attacker,
            losingSkill,
            unbreakableIndices,
            loserUpgrades,
            loserCondMods,
            true
          );
          encounters.push({
            id: `enc_${room.turn}_${idx}_unbreakable`,
            kind: 'one_sided',
            encounterType: 'guard_block',
            leftPlayerId: defender.id,
            leftSlotIndex: loserSlotIndex,
            leftSkillId: losingSkill.id,
            rightPlayerId: attacker.id,
            rightSlotIndex: attackerSlotIndex,
            rightSkillId: null,
            clashSteps: [],
            winnerSide: 'left',
            hitEvents: guardUnbreakable.hitEvents,
            totalDamage: 0,
            defenderHpBefore: attacker.hp,
            defenderHpAfter: attacker.hp,
            defenderStaggered: attacker.staggered,
            defenderDefeated: !attacker.alive,
            activatedConditionals: loserCondMods.logs,
            summaryText: `${defender.name} used ${unbreakableIndices.length} Unbreakable Guard Coin(s) from ${losingSkill.name} (+${guardUnbreakable.gainedShield} Shield)`,
          });
        } else {
          const origAtkHpBefore = attacker.hp;
          const crackedRes = executeSkillAttackCoins({
            room,
            attacker: defender,
            defender: attacker,
            skill: losingSkill,
            attackerSlotIndex: loserSlotIndex,
            coinIndicesToExecute: unbreakableIndices,
            isCracked: true,
            clashOutcome: 'lose',
            attackerUpgrades: loserUpgrades,
            attackerCondMods: loserCondMods,
            playerMap,
          });

          encounters.push({
            id: `enc_${room.turn}_${idx}_unbreakable`,
            kind: 'one_sided',
            encounterType: 'unbreakable_followup',
            leftPlayerId: defender.id,
            leftSlotIndex: loserSlotIndex,
            leftSkillId: losingSkill.id,
            rightPlayerId: attacker.id,
            rightSlotIndex: attackerSlotIndex,
            rightSkillId: null,
            clashSteps: [],
            winnerSide: 'left',
            hitEvents: crackedRes.hitEvents,
            totalDamage: crackedRes.totalDamage,
            defenderHpBefore: origAtkHpBefore,
            defenderHpAfter: attacker.hp,
            defenderStaggered: crackedRes.defenderStaggeredNow,
            defenderDefeated: !attacker.alive,
            splashResults:
              crackedRes.splashResults.length > 0
                ? crackedRes.splashResults
                : undefined,
            activatedConditionals: crackedRes.activatedConditionals,
            summaryText: `${defender.name} used ${unbreakableIndices.length} Unbreakable Coin(s) from ${losingSkill.name} (${crackedRes.totalDamage} dmg)`,
          });

          tryQueueAssistOrJointCombo({
            initiator: defender,
            initiatorSlotIndex: loserSlotIndex,
            initiatorSkill: losingSkill,
            primaryTarget: attacker,
            didHit: crackedRes.hitEvents.length > 0,
            wonClash: false,
            suffix: 'assist_unbreakable',
          });

          if (crackedRes.hitEvents.some((h) => !h.evaded)) {
            tryQueueCounterFollowup(attacker, defender, attackerSlotIndex, loserSlotIndex);
            for (const sp of crackedRes.splashResults) {
              if (sp.hitEvents.some((h) => !h.evaded)) {
                const spPlayer = playerMap.get(sp.targetPlayerId);
                if (spPlayer) tryQueueCounterFollowup(spPlayer, defender, undefined, loserSlotIndex);
              }
            }
          }
        }
      }
    }

    // Counter ONLY activates once a player actually gets hit by an offensive skill (unopposed, clash loss, or splash hit)
    if (!isGuardCat(winningSkill.skillCategory ?? 'attack')) {
      if (primaryHitEvents.some((h) => !h.evaded)) {
        tryQueueCounterFollowup(defender, attacker, loserSlotIndex, attackerSlotIndex);
      }
      for (const sp of primarySplashResults) {
        if (sp.hitEvents.some((h) => !h.evaded)) {
          const spPlayer = playerMap.get(sp.targetPlayerId);
          if (spPlayer) {
            tryQueueCounterFollowup(spPlayer, attacker, undefined, attackerSlotIndex);
          }
        }
      }
    }

    void leftKey;
    void rightKey;
  }

  // End-of-turn Burn, Custom Statuses & Count Decay
  const endOfTurnEffects: CombatResolutionPacket['endOfTurnEffects'] = [];
  for (const p of playerMap.values()) {
    if (!p.alive) continue;
    let burnDamage = 0;
    if (p.statuses.burn.potency > 0 && p.statuses.burn.count > 0) {
      const burnRes = applyDamageWithShield(p, p.statuses.burn.potency);
      burnDamage = burnRes.hpDamage;
      consumeStatusCount(p.statuses, 'burn', 1);
      if (p.hp <= 0) p.alive = false;
    }

    if (p.statuses.poise.count > 0) {
      consumeStatusCount(p.statuses, 'poise', 1);
    }
    if (p.statuses.charge.count > 0) {
      consumeStatusCount(p.statuses, 'charge', 1);
    }

    if (burnDamage > 0) {
      endOfTurnEffects.push({
        playerId: p.id,
        burnDamage,
        spDelta: 0,
        hpAfter: p.hp,
        defeated: !p.alive,
      });
    }

    const customStatusDefs = getMergedCustomStatuses(room, p);
    const customEndRes = evaluateCustomStatusBehaviors(
      room,
      p,
      null,
      'turn_end',
      customStatusDefs
    );

    for (const [sKey, stack] of Object.entries(p.statuses)) {
      if (!stack || (stack.potency <= 0 && stack.count <= 0)) continue;
      const def = customStatusDefs[sKey];
      if (!def) continue;
      const decay = def.decayPerTurn ?? 1;
      if (decay > 0 && stack.count > 0) {
        consumeStatusCount(p.statuses, sKey, decay);
      }
    }

    for (const passive of getPlayerPassives(room, p)) {
      if (!isPassiveConditionMet(passive, p)) continue;
      if (passive.effectType === 'turn_end_gain_status' && passive.effectStatus) {
        applyStatusStack(
          p.statuses,
          passive.effectStatus,
          Math.max(0, Math.round(passive.effectValue)),
          passive.effectCount ?? 1
        );
      }
      if (passive.statusEffect?.enabled && passive.statusEffect.trigger === 'turn_end') {
        const att = passive.statusEffect;
        if (att.target === 'self') {
          applyStatusStack(p.statuses, att.status, att.potency, att.count);
        } else {
          for (const opp of playerMap.values()) {
            if (!opp.alive || !arePlayersOpponents(room, p, opp)) continue;
            applyStatusStack(opp.statuses, att.status, att.potency, att.count);
          }
        }
      }
    }

    if (customEndRes.hpDamageDealt > 0 || customEndRes.spDelta !== 0) {
      endOfTurnEffects.push({
        playerId: p.id,
        burnDamage: customEndRes.hpDamageDealt,
        spDelta: customEndRes.spDelta,
        hpAfter: p.hp,
        defeated: !p.alive,
      });
    }
  }

  const updatedPlayers = [...playerMap.values()];
  const alivePlayers = updatedPlayers.filter((p) => p.alive);

  let roundWinnerId: string | null = null;
  let winningSide: CombatResolutionPacket['winningSide'] = null;
  let nextPhase: RoomState['phase'] = 'PLANNING';
  const draftOptionsByPlayer: Record<string, { skills: string[]; upgrades: string[] }> = {};

  if (isOneVsAllRoom(room)) {
    const juggernaut = updatedPlayers.find((p) => isPlayerJuggernaut(room, p));
    const aliveSurvivors = updatedPlayers.filter(
      (p) => !isPlayerJuggernaut(room, p) && p.alive
    );
    if (!juggernaut || !juggernaut.alive) {
      nextPhase = 'VICTORY';
      winningSide = 'survivors';
      roundWinnerId = aliveSurvivors[0]?.id ?? null;
    } else if (aliveSurvivors.length === 0) {
      nextPhase = 'VICTORY';
      winningSide = 'juggernaut';
      roundWinnerId = juggernaut.id;
    } else {
      nextPhase = 'PLANNING';
    }
  } else if (alivePlayers.length <= 1) {
    roundWinnerId = alivePlayers[0]?.id ?? null;
    if (room.round >= room.maxRounds) {
      nextPhase = 'VICTORY';
    } else {
      nextPhase = 'ROGUELIKE_DRAFT';
      for (const p of updatedPlayers) {
        draftOptionsByPlayer[p.id] = rollDraftOptions(
          getPlayerConfig(room, p.id)
        );
      }
    }
  } else if (room.turn % 2 === 0) {
    nextPhase = 'ROGUELIKE_DRAFT';
    for (const p of updatedPlayers) {
      if (p.alive) {
        draftOptionsByPlayer[p.id] = rollDraftOptions(
          getPlayerConfig(room, p.id)
        );
      }
    }
  }

  return {
    turn: room.turn,
    round: room.round,
    encounters,
    endOfTurnEffects,
    updatedPlayers,
    roundWinnerId,
    winningSide,
    nextPhase,
    draftOptionsByPlayer,
  };
}

export type ClashVerdict =
  | 'hopeless'
  | 'struggling'
  | 'neutral'
  | 'favored'
  | 'dominating';

export interface ClashOddsPreview {
  verdict: ClashVerdict;
  verdictLabel: 'Hopeless' | 'Struggling' | 'Neutral' | 'Favored' | 'Dominating';
  winProbability: number;
  winPercent: number;
  leftMinPower: number;
  leftMaxPower: number;
  rightMinPower: number;
  rightMaxPower: number;
}

function evaluatePowerConditionalsReadOnly(
  skill: Skill,
  owner: PlayerState,
  opponent: PlayerState
): { bonusBasePower: number; bonusCoinPower: number; bonusClashPower: number } {
  let bonusBasePower = 0;
  let bonusCoinPower = 0;
  let bonusClashPower = 0;

  for (const cond of skill.conditionals ?? []) {
    const trig = cond.trigger ?? 'status_threshold';
    if (trig !== 'status_threshold') continue;
    if (
      cond.rewardType !== 'bonus_base_power' &&
      cond.rewardType !== 'bonus_coin_power' &&
      cond.rewardType !== 'bonus_clash_power'
    ) {
      continue;
    }
    const holder = cond.subject === 'self' ? owner : opponent;
    if (cond.threshold > 0 && (holder.statuses[cond.status]?.[cond.metric] ?? 0) < cond.threshold) {
      continue;
    }

    if (cond.rewardType === 'bonus_base_power') {
      bonusBasePower += cond.rewardValue;
    } else if (cond.rewardType === 'bonus_coin_power') {
      bonusCoinPower += cond.rewardValue;
    } else if (cond.rewardType === 'bonus_clash_power') {
      bonusClashPower += cond.rewardValue;
    }
  }

  for (const passive of owner.passives ?? []) {
    if (passive.enabled === false) continue;
    if (!isPassiveConditionMet(passive, owner, opponent)) continue;
    if (
      passive.attackTypeFilter &&
      passive.attackTypeFilter !== 'all' &&
      (!skillUsesAttackType(skill) || passive.attackTypeFilter !== skill.attackType)
    ) {
      continue;
    }
    if (passive.effectType === 'bonus_base_power') bonusBasePower += passive.effectValue;
    else if (passive.effectType === 'bonus_coin_power') bonusCoinPower += passive.effectValue;
    else if (passive.effectType === 'bonus_clash_power') bonusClashPower += passive.effectValue;
  }

  return { bonusBasePower, bonusCoinPower, bonusClashPower };
}

function binomialOutcomes(
  coinCount: number,
  headsProb: number,
  staticPower: number,
  effectiveCoinPower: number
): Array<{ power: number; prob: number }> {
  const dist: Array<{ power: number; prob: number }> = [];
  let binom = 1;
  for (let k = 0; k <= coinCount; k++) {
    if (k > 0) {
      binom = (binom * (coinCount - k + 1)) / k;
    }
    const prob = binom * Math.pow(headsProb, k) * Math.pow(1 - headsProb, coinCount - k);
    dist.push({
      power: staticPower + k * effectiveCoinPower,
      prob,
    });
  }
  return dist;
}

export function getSkillClashBounds(
  rawSkill: Skill,
  owner: PlayerState,
  opponent: PlayerState | null,
  balanceLimits: GameConfig['balanceLimits']
): { minPower: number; maxPower: number; staticPower: number; effectiveCoin: number; coinCount: number } {
  const skill = clampSkillToBalance(rawSkill, balanceLimits);
  const upgrades = getPlayerUpgradeTotals(owner);
  const condMods = opponent
    ? evaluatePowerConditionalsReadOnly(skill, owner, opponent)
    : { bonusBasePower: 0, bonusCoinPower: 0, bonusClashPower: 0 };

  const effectiveCoin =
    skill.coinPower +
    (skill.coinPower >= 0
      ? upgrades.bonusCoinPower + condMods.bonusCoinPower
      : -(upgrades.bonusCoinPower + condMods.bonusCoinPower));

  const staticPower =
    skill.basePower +
    upgrades.bonusBasePower +
    condMods.bonusBasePower +
    (skill.effects.bonusClashPower ?? 0) +
    condMods.bonusClashPower;

  const coins = Math.max(1, skill.coinCount);
  const endPower = staticPower + coins * effectiveCoin;
  return {
    minPower: Math.min(staticPower, endPower),
    maxPower: Math.max(staticPower, endPower),
    staticPower,
    effectiveCoin,
    coinCount: coins,
  };
}

export function calculateClashOddsPreview(params: {
  leftSkill: Skill;
  leftPlayer: PlayerState;
  rightSkill: Skill;
  rightPlayer: PlayerState;
  balanceLimits: GameConfig['balanceLimits'];
}): ClashOddsPreview {
  const { leftSkill, leftPlayer, rightSkill, rightPlayer, balanceLimits } = params;
  const leftBounds = getSkillClashBounds(leftSkill, leftPlayer, rightPlayer, balanceLimits);
  const rightBounds = getSkillClashBounds(rightSkill, rightPlayer, leftPlayer, balanceLimits);

  let winProbability = 0.5;

  if (leftPlayer.staggered && !rightPlayer.staggered) {
    winProbability = 0;
  } else if (rightPlayer.staggered && !leftPlayer.staggered) {
    winProbability = 1;
  } else {
    const leftHeads = clamp(0.5 + leftPlayer.sp * 0.01, 0.05, 0.95);
    const rightHeads = clamp(0.5 + rightPlayer.sp * 0.01, 0.05, 0.95);

    const lMax = leftBounds.coinCount;
    const rMax = rightBounds.coinCount;
    const dp: number[][] = Array.from({ length: lMax + 1 }, () =>
      Array(rMax + 1).fill(0)
    );

    for (let l = 1; l <= lMax; l++) {
      dp[l][0] = 1;
    }

    const leftDists = Array.from({ length: lMax + 1 }, (_, l) =>
      l === 0
        ? []
        : binomialOutcomes(l, leftHeads, leftBounds.staticPower, leftBounds.effectiveCoin)
    );
    const rightDists = Array.from({ length: rMax + 1 }, (_, r) =>
      r === 0
        ? []
        : binomialOutcomes(r, rightHeads, rightBounds.staticPower, rightBounds.effectiveCoin)
    );

    const isLeftEvade = leftSkill.skillCategory === 'evade';
    const isRightEvade = rightSkill.skillCategory === 'evade';

    if (isLeftEvade || isRightEvade) {
      // Evade resolves in a single power roll comparison: Evade dodges strictly when evadeRoll > atkRoll
      const lDist = leftDists[lMax];
      const rDist = rightDists[rMax];
      let pLeftWins = 0;
      for (const lo of lDist) {
        for (const ro of rDist) {
          const joint = lo.prob * ro.prob;
          if (isLeftEvade) {
            if (lo.power > ro.power) pLeftWins += joint;
          } else {
            if (lo.power >= ro.power) pLeftWins += joint;
          }
        }
      }
      winProbability = clamp(pLeftWins, 0, 1);
    } else {
      for (let l = 1; l <= lMax; l++) {
        const lDist = leftDists[l];
        for (let r = 1; r <= rMax; r++) {
          const rDist = rightDists[r];
          let pWinRound = 0;
          let pLoseRound = 0;

          for (const lo of lDist) {
            for (const ro of rDist) {
              const joint = lo.prob * ro.prob;
              if (lo.power > ro.power) {
                pWinRound += joint;
              } else if (ro.power > lo.power) {
                pLoseRound += joint;
              }
            }
          }

          const decisive = pWinRound + pLoseRound;
          const pBreakRight =
            decisive > 1e-9
              ? pWinRound / decisive
              : leftPlayer.sp >= rightPlayer.sp
                ? 1
                : 0;

          dp[l][r] = pBreakRight * dp[l][r - 1] + (1 - pBreakRight) * dp[l - 1][r];
        }
      }

      winProbability = clamp(dp[lMax][rMax], 0, 1);
    }
  }

  let verdict: ClashVerdict;
  let verdictLabel: ClashOddsPreview['verdictLabel'];
  if (winProbability < 0.2) {
    verdict = 'hopeless';
    verdictLabel = 'Hopeless';
  } else if (winProbability < 0.42) {
    verdict = 'struggling';
    verdictLabel = 'Struggling';
  } else if (winProbability <= 0.58) {
    verdict = 'neutral';
    verdictLabel = 'Neutral';
  } else if (winProbability <= 0.8) {
    verdict = 'favored';
    verdictLabel = 'Favored';
  } else {
    verdict = 'dominating';
    verdictLabel = 'Dominating';
  }

  return {
    verdict,
    verdictLabel,
    winProbability,
    winPercent: Math.round(winProbability * 100),
    leftMinPower: leftBounds.minPower,
    leftMaxPower: leftBounds.maxPower,
    rightMinPower: rightBounds.minPower,
    rightMaxPower: rightBounds.maxPower,
  };
}
