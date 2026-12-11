import type {
  AttackResistances,
  AttackType,
  BalanceLimits,
  CoinConfig,
  CombatPassive,
  ConditionalMusicRule,
  CustomStatusDefinition,
  GameConfig,
  JointComboConditionType,
  JointComboConfig,
  JointComboMode,
  PassiveEffectType,
  PlayerState,
  PlayerStatusEffects,
  RoomState,
  Skill,
  SkillAppearCondition,
  SkillAppearConditionType,
  SkillBillboardStyle,
  SkillCategory,
  SkillConditional,
  SinAffinity,
  SinResourcePool,
  StatusKey,
  SupplyUpgrade,
  SupportApplication,
} from './gameTypes.ts';

export const SIN_ORDER: SinAffinity[] = [
  'wrath',
  'lust',
  'sloth',
  'gluttony',
  'gloom',
  'pride',
  'envy',
];

export const SIN_COLORS: Record<
  'wrath' | 'lust' | 'sloth' | 'gluttony' | 'gloom' | 'pride' | 'envy',
  { primary: string; soft: string; label: string }
> = {
  wrath: { primary: '#dc2626', soft: '#7f1d1d', label: 'Wrath' },
  lust: { primary: '#ea580c', soft: '#7c2d12', label: 'Lust' },
  sloth: { primary: '#d99b26', soft: '#78350f', label: 'Sloth' },
  gluttony: { primary: '#65a30d', soft: '#365314', label: 'Gluttony' },
  gloom: { primary: '#2563eb', soft: '#1e3a8a', label: 'Gloom' },
  pride: { primary: '#0284c7', soft: '#0c4a6e', label: 'Pride' },
  envy: { primary: '#7c3aed', soft: '#4c1d95', label: 'Envy' },
};

const BASE_STATUS_META: Record<
  string,
  { label: string; color: string; summary: string }
> = {
  burn: {
    label: 'Burn',
    color: '#f97316',
    summary: 'End of turn: takes Potency damage, Count -1.',
  },
  bleed: {
    label: 'Bleed',
    color: '#ef4444',
    summary: 'On offensive coin flip: takes Potency damage, Count -1.',
  },
  tremor: {
    label: 'Tremor',
    color: '#eab308',
    summary: 'On Tremor Burst: raises Stagger Threshold by Potency, Count -1.',
  },
  rupture: {
    label: 'Rupture',
    color: '#84cc16',
    summary: 'On taking hit: takes +Potency true damage, Count -1.',
  },
  sinking: {
    label: 'Sinking',
    color: '#38bdf8',
    summary: 'On taking hit: loses Potency SP (or Gloom dmg at -45 SP), Count -1.',
  },
  poise: {
    label: 'Poise',
    color: '#22d3ee',
    summary: 'Self buff: +5% Crit chance per Potency (1.35x dmg), Count -1 on crit/turn end.',
  },
  charge: {
    label: 'Charge',
    color: '#a855f7',
    summary: 'Self resource: fuels Charge Conditionals, Count -1 at turn end.',
  },
};

export const STATUS_META: Record<
  string,
  { label: string; color: string; summary: string }
> = new Proxy(BASE_STATUS_META, {
  get(target, prop: string) {
    if (typeof prop === 'string' && prop in target) {
      return target[prop];
    }
    const cleanProp = typeof prop === 'string' ? prop.replace(/_/g, ' ') : String(prop);
    const capitalized = cleanProp.charAt(0).toUpperCase() + cleanProp.slice(1);
    return {
      label: capitalized,
      color: '#a855f7',
      summary: 'Custom status effect',
    };
  },
});

export function getStatusMeta(
  key: string,
  customStatuses?: Record<string, { name: string; color: string; summary: string }>
): { label: string; color: string; summary: string } {
  if (customStatuses && customStatuses[key]) {
    const c = customStatuses[key];
    return {
      label: c.name,
      color: c.color,
      summary: c.summary,
    };
  }
  return STATUS_META[key] || {
    label: key,
    color: '#a855f7',
    summary: 'Custom status effect',
  };
}

export const TEAM_PALETTE = [
  '#dc2626',
  '#38bdf8',
  '#d99b26',
  '#a855f7',
  '#22c55e',
  '#f97316',
  '#14b8a6',
  '#f43f5e',
];

export const DEFAULT_RESISTANCES: AttackResistances = {
  slash: 1,
  pierce: 1,
  blunt: 1,
};

export const BOT_RESISTANCE_ARCHETYPES: AttackResistances[] = [
  { slash: 2, pierce: 1, blunt: 0.5 },
  { slash: 0.5, pierce: 2, blunt: 1 },
  { slash: 1, pierce: 0.5, blunt: 2 },
  { slash: 1.5, pierce: 0.5, blunt: 1 },
  { slash: 1, pierce: 1.5, blunt: 0.5 },
  { slash: 0.5, pierce: 1, blunt: 1.5 },
];

export const RESISTANCE_PRESETS: Array<{
  id: string;
  label: string;
  resistances: AttackResistances;
}> = [
  {
    id: 'balanced',
    label: 'Balanced (1x / 1x / 1x)',
    resistances: { slash: 1, pierce: 1, blunt: 1 },
  },
  {
    id: 'weak_slash_resist_blunt',
    label: 'Slash 2x · Pierce 1x · Blunt 0.5x',
    resistances: { slash: 2, pierce: 1, blunt: 0.5 },
  },
  {
    id: 'weak_pierce_resist_slash',
    label: 'Slash 0.5x · Pierce 2x · Blunt 1x',
    resistances: { slash: 0.5, pierce: 2, blunt: 1 },
  },
  {
    id: 'weak_blunt_resist_pierce',
    label: 'Slash 1x · Pierce 0.5x · Blunt 2x',
    resistances: { slash: 1, pierce: 0.5, blunt: 2 },
  },
];

const ALLOWED_RESIST_VALUES = [0.5, 0.75, 1, 1.5, 2] as const;

export function snapResistanceValue(val: unknown): number {
  const num = typeof val === 'number' && Number.isFinite(val) ? val : 1;
  let best: number = 1;
  let bestDist = Infinity;
  for (const cand of ALLOWED_RESIST_VALUES) {
    const d = Math.abs(cand - num);
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return best;
}

export function clampResistancesToBalance(
  raw?: Partial<AttackResistances>,
  lockedKey?: AttackType
): AttackResistances {
  const res: AttackResistances = {
    slash: snapResistanceValue(raw?.slash ?? 1),
    pierce: snapResistanceValue(raw?.pierce ?? 1),
    blunt: snapResistanceValue(raw?.blunt ?? 1),
  };

  // Enforce fair resistance spread (sum of multipliers >= 3.0) so no combatant resists all 3 types
  const keys: AttackType[] = ['slash', 'pierce', 'blunt'];
  let safety = 0;
  while (res.slash + res.pierce + res.blunt < 3.0 && safety < 12) {
    safety++;
    const candidates = keys.filter((k) => k !== lockedKey && res[k] < 2);
    const pool = candidates.length > 0 ? candidates : keys.filter((k) => res[k] < 2);
    if (pool.length === 0) break;
    // Raise the lowest non-locked resistance step
    pool.sort((a, b) => res[a] - res[b]);
    const pick = pool[0];
    const idx = ALLOWED_RESIST_VALUES.indexOf(
      res[pick] as (typeof ALLOWED_RESIST_VALUES)[number]
    );
    if (idx >= 0 && idx < ALLOWED_RESIST_VALUES.length - 1) {
      res[pick] = ALLOWED_RESIST_VALUES[idx + 1];
    } else {
      res[pick] = 1.5;
    }
  }

  return res;
}

export function getResistanceTag(mult: number): {
  label: string;
  shortLabel: string;
  tone: 'weak' | 'resist' | 'normal';
} {
  if (mult >= 2) {
    return { label: 'Fatal (2x)', shortLabel: '2x', tone: 'weak' };
  }
  if (mult >= 1.5) {
    return { label: 'Weak (1.5x)', shortLabel: '1.5x', tone: 'weak' };
  }
  if (mult <= 0.5) {
    return { label: 'Ineff. (0.5x)', shortLabel: '0.5x', tone: 'resist' };
  }
  if (mult <= 0.75) {
    return { label: 'Endured (0.75x)', shortLabel: '0.75x', tone: 'resist' };
  }
  return { label: 'Normal (1x)', shortLabel: '1x', tone: 'normal' };
}

export const HARD_BALANCE_LIMITS: BalanceLimits = {
  minBasePower: 0,
  maxBasePower: 40,
  minCoinPower: -30,
  maxCoinPower: 30,
  minCoins: 1,
  maxCoins: 18,
  maxAttackWeight: 8,
  maxTotalSkillPower: 210,
  maxStatusPotencyPerEffect: 10,
  maxStatusCountPerEffect: 8,
  maxTotalStatusInflictionPerSkill: 28,
  maxConditionalsPerSkill: 4,
  maxTremorBurstPerSkill: 3,
};

export function createEmptyStatuses(): PlayerStatusEffects {
  return {
    burn: { potency: 0, count: 0 },
    bleed: { potency: 0, count: 0 },
    tremor: { potency: 0, count: 0 },
    rupture: { potency: 0, count: 0 },
    sinking: { potency: 0, count: 0 },
    poise: { potency: 0, count: 0 },
    charge: { potency: 0, count: 0 },
  };
}

export function createEmptySinResources(): SinResourcePool {
  return {
    wrath: 0,
    lust: 0,
    sloth: 0,
    gluttony: 0,
    gloom: 0,
    pride: 0,
    envy: 0,
  };
}

export function normalizeSinResources(
  raw?: Partial<Record<SinAffinity, number>> | null
): SinResourcePool {
  return {
    wrath: Math.max(0, Math.floor(Number(raw?.wrath) || 0)),
    lust: Math.max(0, Math.floor(Number(raw?.lust) || 0)),
    sloth: Math.max(0, Math.floor(Number(raw?.sloth) || 0)),
    gluttony: Math.max(0, Math.floor(Number(raw?.gluttony) || 0)),
    gloom: Math.max(0, Math.floor(Number(raw?.gloom) || 0)),
    pride: Math.max(0, Math.floor(Number(raw?.pride) || 0)),
    envy: Math.max(0, Math.floor(Number(raw?.envy) || 0)),
  };
}

export function normalizeEgoCost(
  raw?: Partial<Record<SinAffinity, number>> | null
): Partial<Record<SinAffinity, number>> {
  const out: Partial<Record<SinAffinity, number>> = {};
  if (!raw) return out;
  for (const sin of SIN_ORDER) {
    const v = Math.max(0, Math.floor(Number(raw[sin]) || 0));
    if (v > 0) out[sin] = Math.min(99, v);
  }
  return out;
}

export function canAffordEgoCost(
  pool: Partial<Record<SinAffinity, number>> | null | undefined,
  cost: Partial<Record<SinAffinity, number>> | null | undefined,
  reserved?: Partial<Record<SinAffinity, number>> | null
): boolean {
  if (!cost) return true;
  for (const sin of SIN_ORDER) {
    const need = Math.max(0, Math.floor(Number(cost[sin]) || 0));
    if (need <= 0) continue;
    const have = Math.max(0, Math.floor(Number(pool?.[sin]) || 0));
    const alreadyReserved = Math.max(0, Math.floor(Number(reserved?.[sin]) || 0));
    if (have - alreadyReserved < need) {
      return false;
    }
  }
  return true;
}

export function getSkillFromConfig(
  config: Pick<GameConfig, 'skills' | 'egoSkills'> | null | undefined,
  skillId: string | null | undefined
): Skill | undefined {
  if (!config || !skillId) return undefined;
  return config.skills?.[skillId] ?? config.egoSkills?.[skillId];
}

export function skillUsesAttackType(
  skillOrCategory?: Skill | SkillCategory
): boolean {
  const cat =
    typeof skillOrCategory === 'string'
      ? skillOrCategory
      : skillOrCategory?.skillCategory ?? 'attack';
  return cat === 'attack' || cat === 'counter' || cat === 'clashable_counter';
}

export function createBlankSkill(
  id: string,
  name = 'Custom Skill',
  category: SkillCategory = 'attack'
): Skill {
  return {
    id,
    name,
    skillCategory: category,
    basePower:
      category === 'guard' || category === 'clashable_guard'
        ? 6
        : category === 'evade'
          ? 5
          : category === 'clashable_counter'
            ? 5
            : 4,
    coinPower:
      category === 'guard' || category === 'clashable_guard'
        ? 4
        : category === 'evade'
          ? 5
          : category === 'clashable_counter'
            ? 4
            : 3,
    coinCount: category === 'evade' ? 1 : 2,
    coinConfigs: [],
    attackWeight: 1,
    attackType: 'slash',
    affinity: 'wrath',
    tier: 1,
    effects: {
      statusApplications: [],
      supportApplications: [],
      tremorBurst: 0,
      onClashWinSp: 0,
      healOnHit: 0,
      bonusClashPower: 0,
    },
    conditionals: [],
    description: 'Editable combat skill. Configure power, coins, defense role, conditionals, and media.',
    skillSprite: {
      scale: 1,
      flipX: false,
      durationMs: 480,
    },
    sfx: {
      volume: 0.7,
    },
  };
}

export function createBlankEgoSkill(
  id: string,
  name = 'Custom E.G.O',
  affinity: SinAffinity = 'wrath'
): Skill {
  return {
    ...createBlankSkill(id, name, 'attack'),
    isEgo: true,
    affinity,
    tier: 3,
    basePower: 12,
    coinPower: 10,
    coinCount: 2,
    attackWeight: 1,
    egoCost: { [affinity]: 2 },
    description: '',
    egoCutscene: {
      title: name,
      backdropOpacity: 0.8,
      backdropBrightness: 1,
      attackerSprite: { scale: 1.15, flipX: false },
      targetSprite: { scale: 1, flipX: false },
      vfx: { scale: 1.25, flipX: false },
      sfx: { volume: 0.85 },
    },
  };
}

export function clampSkillToBalance(
  skill: Skill,
  limits: BalanceLimits = HARD_BALANCE_LIMITS
): Skill {
  const toInt = (n: number, minVal: number) =>
    Math.max(minVal, Number.isFinite(n) ? Math.round(n) : minVal);
  const clampInt = (n: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, Number.isFinite(n) ? Math.round(n) : lo));

  const coinCount = clampInt(skill.coinCount, limits.minCoins, limits.maxCoins);
  const attackWeight = toInt(skill.attackWeight ?? 1, 1);
  const basePower = clampInt(skill.basePower, limits.minBasePower, limits.maxBasePower);
  const coinPower = clampInt(skill.coinPower, limits.minCoinPower, limits.maxCoinPower);

  const statusApplications = (skill.effects?.statusApplications ?? [])
    .map((app) => {
      const potency = toInt(app.potency, 0);
      const count = toInt(app.count, 0);
      const coinIndex =
        typeof app.coinIndex === 'number' && Number.isFinite(app.coinIndex)
          ? Math.max(0, Math.min(Math.max(0, coinCount - 1), Math.round(app.coinIndex)))
          : undefined;
      return {
        status: app.status,
        target: app.target === 'self' ? ('self' as const) : ('target' as const),
        potency,
        count,
        ...(coinIndex !== undefined ? { coinIndex } : {}),
      };
    })
    .filter((app) => app.potency > 0 || app.count > 0);

  const supportApplications: SupportApplication[] = (
    skill.effects?.supportApplications ?? []
  ).map((sup) => {
    const amount = toInt(sup.amount, 1);
    const coinIndex =
      typeof sup.coinIndex === 'number' && Number.isFinite(sup.coinIndex)
        ? Math.max(0, Math.min(Math.max(0, coinCount - 1), Math.round(sup.coinIndex)))
        : undefined;
    return {
      kind:
        sup.kind === 'gain_sp'
          ? ('gain_sp' as const)
          : sup.kind === 'gain_shield'
            ? ('gain_shield' as const)
            : ('heal_hp' as const),
      target: sup.target === 'target' ? ('target' as const) : ('self' as const),
      amount,
      ...(coinIndex !== undefined ? { coinIndex } : {}),
    };
  });

  const tremorBurst = toInt(skill.effects?.tremorBurst ?? 0, 0);
  const onClashWinSp = toInt(skill.effects?.onClashWinSp ?? 0, 0);
  const healOnHit = toInt(skill.effects?.healOnHit ?? 0, 0);
  const bonusClashPower = toInt(skill.effects?.bonusClashPower ?? 0, 0);

  const conditionals: SkillConditional[] = (skill.conditionals ?? []).map(
    (cond, idx) => {
      const trigger = cond.trigger ?? 'status_threshold';
      const threshold = toInt(cond.threshold, trigger === 'status_threshold' ? 1 : 0);
      const consumeAmount = cond.consumeAmount ? toInt(cond.consumeAmount, 0) : 0;
      const rewardValue = toInt(cond.rewardValue, 1);

      return {
        id: cond.id || `cond_${idx}`,
        trigger,
        subject: cond.subject === 'self' ? 'self' : 'target',
        status: cond.status,
        metric: cond.metric === 'count' ? 'count' : 'potency',
        threshold,
        rewardType: cond.rewardType,
        rewardValue,
        rewardStatus: cond.rewardStatus ?? 'burn',
        rewardStatusMetric:
          cond.rewardStatusMetric === 'count' ? 'count' : 'potency',
        consumeAmount,
      };
    }
  );

  const coinConfigs: CoinConfig[] = Array.from({ length: coinCount }, (_, i) => {
    const raw = skill.coinConfigs?.[i];
    return {
      unbreakable: Boolean(raw?.unbreakable),
      reusable: Boolean(raw?.reusable),
      maxReuses: raw?.reusable ? toInt(raw.maxReuses ?? 1, 1) : 1,
    };
  });

  const skillCategory: SkillCategory =
    skill.skillCategory === 'guard' ||
    skill.skillCategory === 'evade' ||
    skill.skillCategory === 'counter' ||
    skill.skillCategory === 'clashable_guard' ||
    skill.skillCategory === 'clashable_counter'
      ? skill.skillCategory
      : 'attack';

  const ALLOWED_APPEAR_TYPES: SkillAppearConditionType[] = [
    'always',
    'hp_below_pct',
    'hp_above_pct',
    'hp_below_flat',
    'sp_above',
    'sp_below',
    'status_gained',
    'enemy_status',
    'turn_min',
  ];

  const rawAppear = skill.appearCondition;
  const appearCondition: SkillAppearCondition | undefined =
    rawAppear &&
    ALLOWED_APPEAR_TYPES.includes(rawAppear.type) &&
    rawAppear.type !== 'always'
      ? {
          type: rawAppear.type,
          value: Number.isFinite(rawAppear.value) ? Math.round(rawAppear.value) : 50,
          ...(rawAppear.type === 'status_gained' || rawAppear.type === 'enemy_status'
            ? {
                status: rawAppear.status ?? 'charge',
                metric: (rawAppear.metric === 'count' ? 'count' : 'potency') as 'potency' | 'count',
              }
            : {}),
        }
      : undefined;

  const ALLOWED_JOINT_MODES: JointComboMode[] = [
    'none',
    'assist_on_hit',
    'assist_after_skill',
    'conditional_joint',
  ];
  const ALLOWED_JOINT_CONDS: JointComboConditionType[] = [
    'always',
    'status_threshold',
    'hp_below_pct',
    'hp_above_pct',
    'sp_above',
    'on_clash_win',
    'on_hit',
  ];
  const rawJoint = skill.jointCombo;
  const jointCombo: JointComboConfig | undefined =
    rawJoint && ALLOWED_JOINT_MODES.includes(rawJoint.mode) && rawJoint.mode !== 'none'
      ? {
          mode: rawJoint.mode,
          conditionType: ALLOWED_JOINT_CONDS.includes(rawJoint.conditionType)
            ? rawJoint.conditionType
            : rawJoint.mode === 'assist_on_hit'
              ? 'on_hit'
              : 'always',
          subject: rawJoint.subject === 'self' ? 'self' : 'target',
          status: rawJoint.status ?? 'burn',
          metric: rawJoint.metric === 'count' ? 'count' : 'potency',
          threshold: Number.isFinite(rawJoint.threshold)
            ? Math.round(rawJoint.threshold!)
            : 3,
          bonusDamagePct: Number.isFinite(rawJoint.bonusDamagePct)
            ? Math.max(0, Math.min(300, Math.round(rawJoint.bonusDamagePct!)))
            : rawJoint.mode === 'conditional_joint'
              ? 25
              : 0,
        }
      : undefined;

  const egoCost = skill.isEgo ? normalizeEgoCost(skill.egoCost) : undefined;
  const egoCutscene = skill.isEgo
    ? {
        ...(skill.egoCutscene ?? {}),
        title: skill.egoCutscene?.title
          ? skill.egoCutscene.title.slice(0, 64)
          : undefined,
        backdropUrl: skill.egoCutscene?.backdropUrl,
        backdropName: skill.egoCutscene?.backdropName,
        backdropStyle: skill.egoCutscene?.backdropStyle,
        backdropOpacity:
          typeof skill.egoCutscene?.backdropOpacity === 'number'
            ? Math.max(0.05, Math.min(1, skill.egoCutscene.backdropOpacity))
            : undefined,
        backdropBlur:
          typeof skill.egoCutscene?.backdropBlur === 'number'
            ? Math.max(0, Math.min(20, skill.egoCutscene.backdropBlur))
            : undefined,
        backdropBrightness:
          typeof skill.egoCutscene?.backdropBrightness === 'number'
            ? Math.max(0.2, Math.min(2, skill.egoCutscene.backdropBrightness))
            : undefined,
        backdropTint: skill.egoCutscene?.backdropTint,
        backdropTintOpacity:
          typeof skill.egoCutscene?.backdropTintOpacity === 'number'
            ? Math.max(0, Math.min(1, skill.egoCutscene.backdropTintOpacity))
            : undefined,
        floorUrl: skill.egoCutscene?.floorUrl,
        floorName: skill.egoCutscene?.floorName,
        floorStyle: skill.egoCutscene?.floorStyle,
        floorOpacity:
          typeof skill.egoCutscene?.floorOpacity === 'number'
            ? Math.max(0.05, Math.min(1, skill.egoCutscene.floorOpacity))
            : undefined,
        attackerSprite: {
          scale: Math.max(0.4, Math.min(2.6, Number(skill.egoCutscene?.attackerSprite?.scale) || 1.1)),
          flipX: Boolean(skill.egoCutscene?.attackerSprite?.flipX),
          customImageUrl: skill.egoCutscene?.attackerSprite?.customImageUrl,
          customImageName: skill.egoCutscene?.attackerSprite?.customImageName,
          mediaKind: skill.egoCutscene?.attackerSprite?.mediaKind,
        },
        targetSprite: {
          scale: Math.max(0.4, Math.min(2.6, Number(skill.egoCutscene?.targetSprite?.scale) || 1)),
          flipX: Boolean(skill.egoCutscene?.targetSprite?.flipX),
          customImageUrl: skill.egoCutscene?.targetSprite?.customImageUrl,
          customImageName: skill.egoCutscene?.targetSprite?.customImageName,
          mediaKind: skill.egoCutscene?.targetSprite?.mediaKind,
        },
        vfx: {
          scale: Math.max(0.4, Math.min(3, Number(skill.egoCutscene?.vfx?.scale) || 1.2)),
          flipX: Boolean(skill.egoCutscene?.vfx?.flipX),
          customImageUrl: skill.egoCutscene?.vfx?.customImageUrl,
          customImageName: skill.egoCutscene?.vfx?.customImageName,
        },
        sfx: {
          volume: Math.max(0, Math.min(1, Number(skill.egoCutscene?.sfx?.volume ?? 0.85))),
          customAudioDataUrl: skill.egoCutscene?.sfx?.customAudioDataUrl,
          customFileName: skill.egoCutscene?.sfx?.customFileName,
        },
      }
    : undefined;

  return {
    ...skill,
    name: (skill.name || (skill.isEgo ? 'Custom E.G.O' : 'Custom Skill')).slice(0, 48),
    skillCategory,
    basePower,
    coinPower,
    coinCount,
    coinConfigs,
    attackWeight,
    appearCondition,
    jointCombo,
    effects: {
      statusApplications,
      supportApplications,
      tremorBurst,
      onClashWinSp,
      healOnHit,
      bonusClashPower,
    },
    conditionals,
    ...(skill.isEgo
      ? {
          isEgo: true,
          egoCost,
          egoCutscene,
        }
      : {
          isEgo: false,
          egoCost: undefined,
          egoCutscene: undefined,
        }),
  };
}

export function createInitialEgoSkills(): Record<string, Skill> {
  const customEgo = createBlankEgoSkill('ego_awakening_1', 'Awakened E.G.O', 'wrath');
  return {
    [customEgo.id]: customEgo,
  };
}

export function clampConfigToBalance(config: GameConfig): GameConfig {
  const limits = HARD_BALANCE_LIMITS;
  const clampedSkills: Record<string, Skill> = {};
  for (const [id, sk] of Object.entries(config.skills ?? {})) {
    clampedSkills[id] = clampSkillToBalance({ ...sk, isEgo: false }, limits);
  }

  // Guarantee at least 2 skills exist so turn hands remain valid
  if (Object.keys(clampedSkills).length === 0) {
    const fallback = createBlankSkill('custom_skill_1', 'Strike I');
    clampedSkills[fallback.id] = fallback;
  }

  const rawEgoSource =
    config.egoSkills !== undefined ? config.egoSkills : createInitialEgoSkills();
  const clampedEgoSkills: Record<string, Skill> = {};
  for (const [id, sk] of Object.entries(rawEgoSource ?? {})) {
    clampedEgoSkills[id] = clampSkillToBalance({ ...sk, isEgo: true }, limits);
  }

  const passives: CombatPassive[] = (config.passives ?? []).map((p, idx) => ({
    ...p,
    id: p.id || `passive_${idx}`,
    name: (p.name || 'Combat Passive').slice(0, 48),
    enabled: p.enabled !== false,
    effectValue: Number.isFinite(p.effectValue) ? Math.round(p.effectValue) : 0,
    effectCount:
      p.effectCount !== undefined
        ? Math.max(0, Number.isFinite(p.effectCount) ? Math.round(p.effectCount) : 0)
        : undefined,
    statusEffect: p.statusEffect
      ? {
          ...p.statusEffect,
          potency: Math.max(0, Number.isFinite(p.statusEffect.potency) ? Math.round(p.statusEffect.potency) : 0),
          count: Math.max(0, Number.isFinite(p.statusEffect.count) ? Math.round(p.statusEffect.count) : 0),
        }
      : undefined,
  }));

  const graphicsQuality =
    config.graphicsQuality === 'low' ||
    config.graphicsQuality === 'medium' ||
    config.graphicsQuality === 'high' ||
    config.graphicsQuality === 'ultra'
      ? config.graphicsQuality
      : config.lowLagMode
        ? 'low'
        : 'high';

  const targetFps = [30, 60, 120, 144].includes(Number(config.targetFps))
    ? Number(config.targetFps)
    : 60;

  const conditionalMusicRules: ConditionalMusicRule[] = (
    config.conditionalMusicRules ?? []
  ).map((rule, idx) => {
    const rawUrl = typeof rule.audioDataUrl === 'string' ? rule.audioDataUrl.trim() : '';
    const normalizedUrl = rawUrl.startsWith('/public/assets')
      ? rawUrl.replace('/public/assets', '/assets')
      : rawUrl;
    return {
      ...rule,
      id: rule.id || `music_rule_${idx}`,
      name: (rule.name || 'Conditional BGM').slice(0, 64),
      enabled: rule.enabled !== false,
      threshold:
        rule.threshold !== undefined && Number.isFinite(Number(rule.threshold))
          ? Math.round(Number(rule.threshold))
          : rule.threshold,
      subject: rule.subject === 'self' ? 'self' : 'any',
      trackName: (rule.trackName || 'Custom Track').slice(0, 80),
      audioDataUrl: normalizedUrl,
    };
  });

  return {
    ...config,
    startingHp: Math.max(60, Math.min(5000, Math.round(config.startingHp || 120))),
    balanceLimits: limits,
    skills: clampedSkills,
    egoSkills: clampedEgoSkills,
    passives,
    conditionalMusicRules,
    lowLagMode: graphicsQuality === 'low',
    graphicsQuality,
    targetFps,
    playerResistances: clampResistancesToBalance(config.playerResistances),
  };
}

export function isStatusPassiveEffectType(effectType: PassiveEffectType): boolean {
  return (
    effectType === 'on_hit_inflict_status' ||
    effectType === 'on_hit_gain_status' ||
    effectType === 'on_hit_taken_inflict_status' ||
    effectType === 'on_clash_win_inflict_status' ||
    effectType === 'on_clash_win_gain_status' ||
    effectType === 'turn_start_gain_status' ||
    effectType === 'turn_start_inflict_status' ||
    effectType === 'turn_end_gain_status'
  );
}

export function formatPassiveEffectSummary(
  passive: CombatPassive,
  customStatuses?: Record<string, CustomStatusDefinition>
): string {
  const getStLabel = (st?: string) =>
    (st ? STATUS_META[st]?.label ?? customStatuses?.[st]?.name ?? st : 'Burn');

  const cnt = passive.effectCount ?? 1;
  const val = passive.effectValue;
  const stName = getStLabel(passive.effectStatus);

  let main = '';
  switch (passive.effectType) {
    case 'on_hit_inflict_status':
      main = `On Hit: +${val}/${cnt} ${stName} to Target`;
      break;
    case 'on_hit_gain_status':
      main = `On Hit: +${val}/${cnt} ${stName} Self`;
      break;
    case 'on_hit_tremor_burst':
      main = `On Hit: Tremor Burst ×${Math.max(1, Math.min(3, Math.round(val)))}`;
      break;
    case 'on_hit_taken_inflict_status':
      main = `When Hit: +${val}/${cnt} ${stName} to Attacker`;
      break;
    case 'on_clash_win_inflict_status':
      main = `Clash Win: +${val}/${cnt} ${stName} to Target`;
      break;
    case 'on_clash_win_gain_status':
      main = `Clash Win: +${val}/${cnt} ${stName} Self`;
      break;
    case 'turn_start_gain_status':
      main = `Turn Start: +${val}/${cnt} ${stName} Self`;
      break;
    case 'turn_start_inflict_status':
      main = `Turn Start: +${val}/${cnt} ${stName} to Enemies`;
      break;
    case 'turn_end_gain_status':
      main = `Turn End: +${val}/${cnt} ${stName} Self`;
      break;
    case 'turn_start_gain_shield':
      main = `Turn Start: +${val} Shield`;
      break;
    case 'turn_start_heal_hp':
      main = `Turn Start: +${val} HP`;
      break;
    case 'turn_start_gain_sp':
      main = `Turn Start: ${val >= 0 ? `+${val}` : val} SP`;
      break;
    case 'on_clash_win_heal_hp':
      main = `Clash Win: +${val} HP`;
      break;
    case 'on_clash_win_gain_sp':
      main = `Clash Win: +${val} SP`;
      break;
    default:
      main = `${val >= 0 ? `+${val}` : val} ${passive.effectType.replace(/_/g, ' ')}`;
      break;
  }

  if (passive.statusEffect?.enabled) {
    const att = passive.statusEffect;
    const trigLabel = att.trigger.replace(/_/g, ' ');
    const attName = getStLabel(att.status);
    const tgtLabel = att.target === 'self' ? 'Self' : 'Target';
    main += ` + (${trigLabel}: +${att.potency}/${att.count} ${attName} ${tgtLabel})`;
  }

  return main;
}

export const DEFAULT_BILLBOARD_STYLE: SkillBillboardStyle = {
  backgroundColor: '#220b0f',
  borderColor: '#220b0f',
  textColor: '#fef08a',
  coinShape: 'circle',
  scale: 1,
  showFormula: true,
  showAffinityBar: true,
  showEffects: true,
  glowIntensity: 0,
};

export const SUPPLY_UPGRADES: Record<string, SupplyUpgrade> = {
  vitality_pack: {
    id: 'vitality_pack',
    name: '+25 Max HP & Heal',
    description: 'Increases Max HP by 25 and heals 25 HP immediately.',
    bonusMaxHp: 25,
  },
  speed_gear: {
    id: 'speed_gear',
    name: '+2 Slot Speed',
    description: 'Permanently increases rolled speed on both slots by +2.',
    bonusSpeed: 2,
  },
  sanity_focus: {
    id: 'sanity_focus',
    name: '+8 SP / Turn',
    description: 'Recover 8 Sanity at the start of every planning turn.',
    bonusSpPerTurn: 8,
  },
  power_calibration: {
    id: 'power_calibration',
    name: '+1 Base Power',
    description: 'Adds +1 Base Power to all slotted skills this match.',
    bonusBasePower: 1,
  },
};

export function createInitialStarterSkills(): Record<string, Skill> {
  const s1 = createBlankSkill('slot_skill_1', 'Custom Strike I');
  s1.affinity = 'wrath';
  s1.attackType = 'slash';
  s1.basePower = 4;
  s1.coinPower = 3;
  s1.coinCount = 2;
  s1.effects.statusApplications = [
    { status: 'bleed', target: 'target', potency: 2, count: 1, coinIndex: 0 },
    { status: 'bleed', target: 'target', potency: 1, count: 1, coinIndex: 1 },
  ];

  const s2 = createBlankSkill('slot_skill_2', 'Custom Strike II');
  s2.affinity = 'lust';
  s2.attackType = 'pierce';
  s2.basePower = 3;
  s2.coinPower = 3;
  s2.coinCount = 3;
  s2.effects.statusApplications = [
    { status: 'burn', target: 'target', potency: 1, count: 1, coinIndex: 0 },
    { status: 'burn', target: 'target', potency: 2, count: 1, coinIndex: 2 },
  ];

  const s3 = createBlankSkill('slot_skill_3', 'Custom Strike III');
  s3.affinity = 'sloth';
  s3.attackType = 'blunt';
  s3.basePower = 5;
  s3.coinPower = 3;
  s3.coinCount = 2;
  s3.effects.statusApplications = [
    { status: 'tremor', target: 'target', potency: 2, count: 1, coinIndex: 0 },
    { status: 'tremor', target: 'target', potency: 1, count: 1, coinIndex: 1 },
  ];
  s3.effects.tremorBurst = 1;

  const s4 = createBlankSkill('slot_skill_4', 'Custom Strike IV');
  s4.affinity = 'gloom';
  s4.attackType = 'pierce';
  s4.basePower = 4;
  s4.coinPower = 3;
  s4.coinCount = 2;
  s4.effects.statusApplications = [
    { status: 'charge', target: 'self', potency: 1, count: 3, coinIndex: 0 },
    { status: 'sinking', target: 'target', potency: 2, count: 2, coinIndex: 1 },
  ];
  s4.conditionals = [
    {
      id: 'cond_charge_power',
      subject: 'self',
      status: 'charge',
      metric: 'count',
      threshold: 3,
      rewardType: 'bonus_coin_power',
      rewardValue: 2,
      consumeAmount: 3,
    },
  ];

  const s5 = createBlankSkill('slot_skill_5', 'Custom Strike V');
  s5.affinity = 'pride';
  s5.attackType = 'slash';
  s5.basePower = 4;
  s5.coinPower = 4;
  s5.coinCount = 2;
  s5.effects.statusApplications = [
    { status: 'poise', target: 'self', potency: 2, count: 2, coinIndex: 0 },
    { status: 'rupture', target: 'target', potency: 2, count: 1, coinIndex: 1 },
  ];
  s5.conditionals = [
    {
      id: 'cond_poise_dmg',
      subject: 'self',
      status: 'poise',
      metric: 'potency',
      threshold: 4,
      rewardType: 'bonus_damage_pct',
      rewardValue: 25,
    },
  ];

  return {
    [s1.id]: s1,
    [s2.id]: s2,
    [s3.id]: s3,
    [s4.id]: s4,
    [s5.id]: s5,
  };
}

export function createInitialGameConfig(): GameConfig {
  return {
    startingHp: 120,
    balanceLimits: HARD_BALANCE_LIMITS,
    skills: createInitialStarterSkills(),
    egoSkills: createInitialEgoSkills(),
    playerResistances: { ...DEFAULT_RESISTANCES },
    passives: [],
    customStatuses: {},
    animationSequences: {},
    lowLagMode: false,
    graphicsQuality: 'high',
    targetFps: 60,
    billboardStyle: DEFAULT_BILLBOARD_STYLE,
    eventSfx: {
      coinFlip: {
        customAudioDataUrl:
          '/assets/aistudio/limbus-company-clash-made-with-Voicemod_35040a9a.mp3',
        customFileName: 'limbus-company-clash.mp3',
        volume: 0.75,
      },
      coinBreak: { volume: 0.6 },
      clashWin: { volume: 0.6 },
    },
  };
}

export function createInitialJuggernautConfig(): GameConfig {
  return {
    ...createInitialGameConfig(),
    startingHp: 5000,
  };
}

export function createStarterDeckIds(config: GameConfig): string[] {
  const ids = Object.keys(config.skills);
  if (ids.length === 0) return [];
  const deckSize = Math.max(10, ids.length);
  const deck: string[] = [];
  for (let i = 0; i < deckSize; i++) {
    deck.push(ids[i % ids.length]);
  }
  return deck;
}

export function buildTurnHand(allSkillIds: string[], validDeck: string[]): string[] {
  if (allSkillIds.length === 0) return [];
  if (allSkillIds.length > 5) {
    // Include every skill created without an upper hand-size limit
    return [...allSkillIds];
  }
  const sourcePool = validDeck.length > 0 ? validDeck : allSkillIds;
  const shuffled = [...sourcePool].sort(() => Math.random() - 0.5);
  const hand: string[] = [];
  for (let i = 0; i < 5; i++) {
    hand.push(shuffled[i % shuffled.length]);
  }
  return hand;
}

export function isSkillAppearConditionMet(
  skill: Skill | undefined,
  player: PlayerState,
  allPlayers: PlayerState[],
  turn = 1
): boolean {
  if (!skill) return false;
  const cond = skill.appearCondition;
  if (!cond || cond.type === 'always') return true;

  const val = Number.isFinite(cond.value) ? cond.value : 0;
  const hpPct = player.maxHp > 0 ? (player.hp / player.maxHp) * 100 : 0;

  switch (cond.type) {
    case 'hp_below_pct':
      return hpPct <= val;
    case 'hp_above_pct':
      return hpPct >= val;
    case 'hp_below_flat':
      return player.hp <= val;
    case 'sp_above':
      return player.sp >= val;
    case 'sp_below':
      return player.sp <= val;
    case 'status_gained': {
      const st = cond.status ?? 'charge';
      const metric = cond.metric === 'count' ? 'count' : 'potency';
      return (player.statuses?.[st]?.[metric] ?? 0) >= val;
    }
    case 'enemy_status': {
      const st = cond.status ?? 'burn';
      const metric = cond.metric === 'count' ? 'count' : 'potency';
      return allPlayers.some(
        (opp) =>
          opp.alive &&
          opp.id !== player.id &&
          (opp.statuses?.[st]?.[metric] ?? 0) >= val
      );
    }
    case 'turn_min':
      return turn >= val;
    default:
      return true;
  }
}

export function formatSkillAppearCondition(
  cond: SkillAppearCondition | undefined,
  customStatuses?: Record<string, { name: string; color: string; summary: string }>
): string | null {
  if (!cond || cond.type === 'always') return null;
  const stLabel = cond.status
    ? STATUS_META[cond.status]?.label ?? customStatuses?.[cond.status]?.name ?? cond.status
    : 'Charge';
  const metric = cond.metric === 'count' ? 'Cnt' : 'Pot';

  switch (cond.type) {
    case 'hp_below_pct':
      return `HP ≤ ${cond.value}%`;
    case 'hp_above_pct':
      return `HP ≥ ${cond.value}%`;
    case 'hp_below_flat':
      return `HP ≤ ${cond.value}`;
    case 'sp_above':
      return `SP ≥ ${cond.value >= 0 ? `+${cond.value}` : cond.value}`;
    case 'sp_below':
      return `SP ≤ ${cond.value >= 0 ? `+${cond.value}` : cond.value}`;
    case 'status_gained':
      return `Self ${stLabel} ${metric} ≥ ${cond.value}`;
    case 'enemy_status':
      return `Enemy ${stLabel} ${metric} ≥ ${cond.value}`;
    case 'turn_min':
      return `Turn ≥ ${cond.value}`;
    default:
      return null;
  }
}

export function isJointComboConditionMet(
  jointCombo: JointComboConfig | undefined,
  actor: PlayerState,
  target: PlayerState | null | undefined,
  context?: { didHit?: boolean; wonClash?: boolean }
): { met: boolean; reason: string } {
  if (!jointCombo || jointCombo.mode === 'none') {
    return { met: true, reason: 'Manual Assist Ready' };
  }

  if (jointCombo.mode === 'assist_after_skill') {
    return { met: true, reason: 'Assist After Skill Ends' };
  }

  if (jointCombo.mode === 'assist_on_hit') {
    if (!context) {
      return { met: true, reason: 'Assist Triggers On Hit' };
    }
    return {
      met: Boolean(context.didHit),
      reason: context.didHit ? 'Hit Landed' : 'No Hit Landed',
    };
  }

  const condType = jointCombo.conditionType ?? 'always';
  const threshold = Number.isFinite(jointCombo.threshold)
    ? (jointCombo.threshold as number)
    : 0;
  const hpPct = actor.maxHp > 0 ? (actor.hp / actor.maxHp) * 100 : 0;

  switch (condType) {
    case 'always':
      return { met: true, reason: 'Joint Combo Ready' };
    case 'on_hit':
      if (!context) return { met: true, reason: 'Triggers On Hit' };
      return {
        met: Boolean(context.didHit),
        reason: context.didHit ? 'On Hit Met' : 'Requires Hit',
      };
    case 'on_clash_win':
      if (!context) return { met: true, reason: 'Triggers On Clash Win' };
      return {
        met: Boolean(context.wonClash),
        reason: context.wonClash ? 'Clash Won' : 'Requires Clash Win',
      };
    case 'hp_below_pct':
      return {
        met: hpPct <= threshold,
        reason: `HP ≤ ${threshold}%`,
      };
    case 'hp_above_pct':
      return {
        met: hpPct >= threshold,
        reason: `HP ≥ ${threshold}%`,
      };
    case 'sp_above':
      return {
        met: actor.sp >= threshold,
        reason: `SP ≥ ${threshold >= 0 ? `+${threshold}` : threshold}`,
      };
    case 'status_threshold': {
      const subject = jointCombo.subject === 'self' ? actor : target;
      const st = jointCombo.status ?? 'burn';
      const metric = jointCombo.metric === 'count' ? 'count' : 'potency';
      const currentVal = subject?.statuses?.[st]?.[metric] ?? 0;
      const subjLabel = jointCombo.subject === 'self' ? 'Self' : 'Target';
      const stLabel = STATUS_META[st]?.label ?? st;
      return {
        met: Boolean(subject && currentVal >= threshold),
        reason: `${subjLabel} ${stLabel} ${metric === 'count' ? 'Cnt' : 'Pot'} ≥ ${threshold}`,
      };
    }
    default:
      return { met: true, reason: 'Joint Combo Ready' };
  }
}

export function formatJointComboSummary(
  jointCombo: JointComboConfig | undefined,
  customStatuses?: Record<string, { name: string; color: string; summary: string }>
): string | null {
  if (!jointCombo || jointCombo.mode === 'none') return null;

  const bonusTxt =
    (jointCombo.bonusDamagePct ?? 0) > 0
      ? ` (+${jointCombo.bonusDamagePct}% Dmg)`
      : '';

  if (jointCombo.mode === 'assist_on_hit') {
    return `Assist On Hit${bonusTxt}`;
  }
  if (jointCombo.mode === 'assist_after_skill') {
    return `Assist After Skill${bonusTxt}`;
  }

  const condType = jointCombo.conditionType ?? 'always';
  const thr = jointCombo.threshold ?? 0;
  let condTxt = 'Always';
  if (condType === 'on_hit') condTxt = 'On Hit';
  else if (condType === 'on_clash_win') condTxt = 'On Clash Win';
  else if (condType === 'hp_below_pct') condTxt = `HP ≤ ${thr}%`;
  else if (condType === 'hp_above_pct') condTxt = `HP ≥ ${thr}%`;
  else if (condType === 'sp_above') condTxt = `SP ≥ ${thr >= 0 ? `+${thr}` : thr}`;
  else if (condType === 'status_threshold') {
    const st = jointCombo.status ?? 'burn';
    const stName =
      STATUS_META[st]?.label ?? customStatuses?.[st]?.name ?? st;
    const subj = jointCombo.subject === 'self' ? 'Self' : 'Tgt';
    const met = jointCombo.metric === 'count' ? 'Cnt' : 'Pot';
    condTxt = `${subj} ${stName} ${met} ≥ ${thr}`;
  }

  return `Joint Combo (${condTxt})${bonusTxt}`;
}

export function isPassiveConditionMet(
  passive: CombatPassive,
  owner: PlayerState,
  opponent?: PlayerState | null
): boolean {
  const val = passive.conditionValue ?? 0;
  switch (passive.conditionType) {
    case 'always':
      return true;
    case 'hp_below_pct':
      return owner.maxHp > 0 && (owner.hp / owner.maxHp) * 100 <= val;
    case 'hp_above_pct':
      return owner.maxHp > 0 && (owner.hp / owner.maxHp) * 100 >= val;
    case 'sp_above':
      return owner.sp >= val;
    case 'sp_below':
      return owner.sp <= val;
    case 'status_threshold': {
      const stKey = passive.conditionStatus ?? 'burn';
      const holder = passive.conditionSubject === 'target' ? opponent : owner;
      if (!holder) return false;
      const metric = passive.conditionMetric === 'count' ? 'count' : 'potency';
      return (holder.statuses?.[stKey]?.[metric] ?? 0) >= val;
    }
    default:
      return false;
  }
}

export function getPlayerConfig(
  room: Pick<
    RoomState,
    'config' | 'playerConfigs' | 'gameMode' | 'juggernautId' | 'juggernautConfigs'
  >,
  playerId: string | undefined | null
): GameConfig {
  if (
    room.gameMode === 'one_vs_all' &&
    playerId &&
    room.juggernautId &&
    room.juggernautId === playerId
  ) {
    return (
      room.juggernautConfigs?.[playerId] ?? {
        ...room.config,
        startingHp: 5000,
      }
    );
  }
  if (!playerId || playerId.startsWith('bot_')) {
    return room.config;
  }
  return room.playerConfigs?.[playerId] ?? room.config;
}
