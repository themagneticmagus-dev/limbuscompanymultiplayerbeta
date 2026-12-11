export type SinAffinity =
  | 'wrath'
  | 'lust'
  | 'sloth'
  | 'gluttony'
  | 'gloom'
  | 'pride'
  | 'envy';

export type SinResourcePool = Record<SinAffinity, number>;

export type AttackType = 'slash' | 'pierce' | 'blunt';

export type AttackResistances = Record<AttackType, number>;

export type BaseStatusKey =
  | 'burn'
  | 'bleed'
  | 'tremor'
  | 'rupture'
  | 'sinking'
  | 'poise'
  | 'charge';

export type StatusKey = BaseStatusKey | (string & {});

export type CustomStatusTrigger =
  | 'turn_start'
  | 'turn_end'
  | 'on_hit_given'
  | 'on_hit_taken'
  | 'on_coin_flip'
  | 'on_clash_win'
  | 'on_clash_lose';

export type CustomStatusAction =
  | 'damage_hp'
  | 'heal_hp'
  | 'damage_sp'
  | 'gain_sp'
  | 'gain_shield'
  | 'modify_base_power'
  | 'modify_coin_power'
  | 'modify_clash_power'
  | 'modify_damage_pct'
  | 'modify_speed'
  | 'tremor_burst';

export interface CustomStatusBehavior {
  trigger: CustomStatusTrigger;
  action: CustomStatusAction;
  target?: 'bearer' | 'opponent';
  valueFormula: string; // e.g. "potency", "count * 2", "5", "-potency"
  consumeCount: number;
  consumePotency: number;
  description: string;
}

export type StatusVisualEffectType =
  | 'none'
  | 'aura_glow'
  | 'flames'
  | 'sparks'
  | 'orbit_rings'
  | 'frost_mist'
  | 'shadow_smoke'
  | 'custom_image';

export interface StatusVisualEffect {
  type: StatusVisualEffectType;
  color?: string;
  intensity?: number;
  customVfxUrl?: string;
  customVfxName?: string;
}

export interface CustomStatusDefinition {
  id: string;
  name: string;
  category: 'negative' | 'positive';
  color: string;
  iconUrl?: string;
  iconName?: string;
  visualEffect?: StatusVisualEffect;
  summary: string;
  behaviors: CustomStatusBehavior[];
  maxPotency?: number;
  maxCount?: number;
  decayPerTurn?: number;
}

export interface AnimationKeyframe {
  id: string;
  pngUrl: string;
  pngName?: string;
  durationMs: number;
  scale?: number;
  flipX?: boolean;
  offsetX?: number;
  offsetY?: number;
  rotationDeg?: number;
  opacity?: number;
  hitCoinIndex?: number;
  sfxCue?: 'none' | 'hit' | 'clash' | 'heavy' | 'whoosh' | 'custom';
  customSfx?: SFXConfig;
}

export interface AnimationSequence {
  id: string;
  name: string;
  loop?: boolean;
  fps?: number;
  voicelineSfx?: SFXConfig;
  keyframes: AnimationKeyframe[];
}

export interface StatusStack {
  potency: number;
  count: number;
}

export type PlayerStatusEffects = Record<StatusKey, StatusStack>;

export interface StatusApplication {
  status: StatusKey;
  target: 'target' | 'self';
  potency: number;
  count: number;
  /** 0-indexed coin that inflicts this status; undefined means every coin */
  coinIndex?: number;
}

export type SupportEffectKind = 'heal_hp' | 'gain_sp' | 'gain_shield';

export interface SupportApplication {
  kind: SupportEffectKind;
  target: 'self' | 'target';
  amount: number;
  /** 0-indexed coin that triggers this; undefined means every coin */
  coinIndex?: number;
}

export type ConditionalSubject = 'self' | 'target';
export type ConditionalMetric = 'potency' | 'count';
export type ConditionalTrigger =
  | 'status_threshold'
  | 'on_hit_without_cracking'
  | 'on_hit_cracked'
  | 'on_reuse'
  | 'on_heads'
  | 'on_clash_win'
  | 'on_clash_lose';

export type ConditionalRewardType =
  | 'bonus_base_power'
  | 'bonus_coin_power'
  | 'bonus_clash_power'
  | 'bonus_damage_pct'
  | 'inflict_status'
  | 'gain_status'
  | 'tremor_burst'
  | 'heal_hp'
  | 'gain_sp'
  | 'gain_shield';

export interface SkillConditional {
  id: string;
  trigger?: ConditionalTrigger;
  subject: ConditionalSubject;
  status: StatusKey;
  metric: ConditionalMetric;
  threshold: number;
  rewardType: ConditionalRewardType;
  rewardValue: number;
  rewardStatus?: StatusKey;
  rewardStatusMetric?: ConditionalMetric;
  consumeAmount?: number;
}

export interface SkillSpriteConfig {
  customImageUrl?: string;
  customImageName?: string;
  mediaKind?: 'image' | 'video';
  scale: number;
  flipX: boolean;
  durationMs: number;
}

export interface AttackVfxConfig {
  customImageUrl?: string;
  customImageName?: string;
  scale: number;
  flipX: boolean;
}

export interface SFXConfig {
  customAudioDataUrl?: string;
  customFileName?: string;
  volume: number;
}

export type CoinShape = 'circle' | 'square' | 'diamond';

export interface SkillBillboardStyle {
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  coinShape: CoinShape;
  scale: number;
  showFormula: boolean;
  showAffinityBar: boolean;
  showEffects: boolean;
  glowIntensity: number;
}

export interface SpriteConfig {
  customImageUrl?: string;
  customImageName?: string;
  mediaKind?: 'image' | 'video';
  scale: number;
  flipX: boolean;
}

export interface EgoCutsceneConfig {
  title?: string;
  backdropUrl?: string;
  backdropName?: string;
  backdropStyle?: string;
  backdropOpacity?: number;
  backdropBlur?: number;
  backdropBrightness?: number;
  backdropTint?: string;
  backdropTintOpacity?: number;
  floorUrl?: string;
  floorName?: string;
  floorStyle?: string;
  floorOpacity?: number;
  animationSequence?: AnimationSequence;
  attackerSprite?: SpriteConfig;
  targetSprite?: SpriteConfig;
  vfx?: AttackVfxConfig;
  sfx?: SFXConfig;
}

export interface SkillEffects {
  statusApplications: StatusApplication[];
  supportApplications?: SupportApplication[];
  tremorBurst?: number;
  onClashWinSp?: number;
  healOnHit?: number;
  bonusClashPower?: number;
}

export type SkillCategory =
  | 'attack'
  | 'guard'
  | 'evade'
  | 'counter'
  | 'clashable_guard'
  | 'clashable_counter';

export type SkillAppearConditionType =
  | 'always'
  | 'hp_below_pct'
  | 'hp_above_pct'
  | 'hp_below_flat'
  | 'sp_above'
  | 'sp_below'
  | 'status_gained'
  | 'enemy_status'
  | 'turn_min';

export interface SkillAppearCondition {
  type: SkillAppearConditionType;
  value: number;
  status?: StatusKey;
  metric?: ConditionalMetric;
}

export type JointComboMode =
  | 'none'
  | 'assist_on_hit'
  | 'assist_after_skill'
  | 'conditional_joint';

export type JointComboConditionType =
  | 'always'
  | 'status_threshold'
  | 'hp_below_pct'
  | 'hp_above_pct'
  | 'sp_above'
  | 'on_clash_win'
  | 'on_hit';

export interface JointComboConfig {
  mode: JointComboMode;
  conditionType: JointComboConditionType;
  subject?: 'self' | 'target';
  status?: StatusKey;
  metric?: ConditionalMetric;
  threshold?: number;
  bonusDamagePct?: number;
}

export interface CoinConfig {
  unbreakable?: boolean;
  reusable?: boolean;
  maxReuses?: number;
}

export type PassiveConditionType =
  | 'always'
  | 'hp_below_pct'
  | 'hp_above_pct'
  | 'sp_above'
  | 'sp_below'
  | 'status_threshold';

export type PassiveEffectType =
  | 'bonus_base_power'
  | 'bonus_coin_power'
  | 'bonus_clash_power'
  | 'bonus_damage_pct'
  | 'damage_reduction_pct'
  | 'unbreakable_bonus_dmg_pct'
  | 'on_hit_inflict_status'
  | 'on_hit_gain_status'
  | 'on_hit_tremor_burst'
  | 'on_hit_taken_inflict_status'
  | 'on_clash_win_inflict_status'
  | 'on_clash_win_gain_status'
  | 'on_clash_win_heal_hp'
  | 'on_clash_win_gain_sp'
  | 'turn_start_gain_status'
  | 'turn_start_inflict_status'
  | 'turn_end_gain_status'
  | 'turn_start_gain_shield'
  | 'turn_start_heal_hp'
  | 'turn_start_gain_sp';

export type PassiveStatusTrigger =
  | 'turn_start'
  | 'on_hit'
  | 'on_clash_win'
  | 'when_hit'
  | 'turn_end';

export interface PassiveStatusAttachment {
  enabled: boolean;
  trigger: PassiveStatusTrigger;
  target: 'self' | 'target';
  status: StatusKey;
  potency: number;
  count: number;
}

export interface CombatPassive {
  id: string;
  name: string;
  description: string;
  enabled?: boolean;
  conditionType: PassiveConditionType;
  conditionValue?: number;
  conditionStatus?: StatusKey;
  conditionSubject?: 'self' | 'target';
  conditionMetric?: 'potency' | 'count';
  effectType: PassiveEffectType;
  effectValue: number;
  effectCount?: number;
  effectStatus?: StatusKey;
  statusEffect?: PassiveStatusAttachment;
  attackTypeFilter?: 'all' | AttackType;
}

export interface Skill {
  id: string;
  name: string;
  skillCategory?: SkillCategory;
  basePower: number;
  coinPower: number;
  coinCount: number;
  /** Per-coin unbreakable / reusable config */
  coinConfigs?: CoinConfig[];
  /** How many targets this skill can strike at once (1..8) */
  attackWeight?: number;
  attackType: AttackType;
  affinity: SinAffinity;
  tier: 1 | 2 | 3;
  appearCondition?: SkillAppearCondition;
  jointCombo?: JointComboConfig;
  effects: SkillEffects;
  conditionals: SkillConditional[];
  description: string;
  skillSprite: SkillSpriteConfig;
  /** Optional multi-keyframe PNG animation sequence id or embedded sequence */
  animationSequenceId?: string;
  customAnimation?: AnimationSequence;
  attackVfx?: AttackVfxConfig;
  sfx: SFXConfig;
  isEgo?: boolean;
  egoCost?: Partial<Record<SinAffinity, number>>;
  egoCutscene?: EgoCutsceneConfig;
}

export interface BalanceLimits {
  minBasePower: number;
  maxBasePower: number;
  minCoinPower: number;
  maxCoinPower: number;
  minCoins: number;
  maxCoins: number;
  maxAttackWeight: number;
  maxTotalSkillPower: number;
  maxStatusPotencyPerEffect: number;
  maxStatusCountPerEffect: number;
  maxTotalStatusInflictionPerSkill: number;
  maxConditionalsPerSkill: number;
  maxTremorBurstPerSkill: number;
}

export interface SupplyUpgrade {
  id: string;
  name: string;
  description: string;
  bonusMaxHp?: number;
  bonusSpeed?: number;
  bonusSpPerTurn?: number;
  bonusCoinPower?: number;
  bonusBasePower?: number;
}

export interface CombatSlot {
  slotIndex: 0 | 1;
  speed: number;
  selectedSkillId: string | null;
  targetPlayerId: string | null;
  targetSlotIndex: 0 | 1 | null;
  extraTargets?: Array<{ playerId: string; slotIndex: 0 | 1 }>;
  assistPartnerId?: string | null;
  assistSkillId?: string | null;
  assistTargetPlayerId?: string | null;
}

export interface PlayerState {
  id: string;
  name: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  ready: boolean;
  hp: number;
  maxHp: number;
  shield?: number;
  sp: number;
  staggerThreshold: number;
  staggered: boolean;
  alive: boolean;
  teamColor: string;
  sprite: SpriteConfig;
  resistances?: AttackResistances;
  passives?: CombatPassive[];
  statuses: PlayerStatusEffects;
  deck: string[];
  turnHand: string[];
  slots: [CombatSlot, CombatSlot];
  upgrades: string[];
  kills: number;
  damageDealt: number;
  sinResources?: SinResourcePool;
  role?: PlayerRole;
  isJuggernaut?: boolean;
}

export type GameMode = 'ffa' | 'one_vs_all';

export type PlayerRole = 'juggernaut' | 'survivor';

export type OneVsAllWinner = 'juggernaut' | 'survivors';

export interface MatchRewardSummary {
  playerId: string;
  playerName: string;
  role: PlayerRole;
  won: boolean;
  kills: number;
  damageDealt: number;
  survived: boolean;
  expGained: number;
  lunacyGained: number;
  titleBadge: string;
}

export type GamePhase =
  | 'LOBBY'
  | 'PREPARATION'
  | 'PLANNING'
  | 'COMBAT'
  | 'ROGUELIKE_DRAFT'
  | 'VICTORY';

export interface CoinFlipResult {
  coinIndex: number;
  isHeads: boolean;
  contribution: number;
}

export interface ClashStep {
  roundIndex: number;
  leftCoinsRemaining: number;
  rightCoinsRemaining: number;
  leftFlips: CoinFlipResult[];
  rightFlips: CoinFlipResult[];
  leftTotalPower: number;
  rightTotalPower: number;
  winner: 'left' | 'right' | 'tie';
  shatteredSide: 'left' | 'right' | null;
}

export interface HitCoinEvent {
  coinIndex: number;
  isHeads: boolean;
  isCracked?: boolean;
  isReuse?: boolean;
  evaded?: boolean;
  blockedByShield?: number;
  shieldGained?: number;
  rollPower: number;
  damage: number;
  resistanceMult?: number;
  isCrit: boolean;
  inflictedStatuses?: Array<{
    target: 'self' | 'target';
    status: StatusKey;
    potency: number;
    count: number;
  }>;
  inflictedSupport?: Array<{
    target: 'self' | 'target';
    kind: SupportEffectKind;
    amount: number;
  }>;
  triggeredBleed: number;
  triggeredRupture: number;
  triggeredSinkingSp: number;
  triggeredSinkingHp: number;
  triggeredTremorBurst: number;
  appliedStagger: boolean;
}

export interface SplashTargetResult {
  targetPlayerId: string;
  hitEvents: HitCoinEvent[];
  totalDamage: number;
  hpBefore: number;
  hpAfter: number;
  staggered: boolean;
  defeated: boolean;
}

export interface CombatEncounter {
  id: string;
  kind: 'clash' | 'one_sided';
  encounterType?:
    | 'normal'
    | 'unbreakable_followup'
    | 'counter_followup'
    | 'evade_clash'
    | 'guard_block'
    | 'assist_followup'
    | 'joint_combo';
  leftPlayerId: string;
  leftSlotIndex: 0 | 1;
  leftSkillId: string;
  rightPlayerId: string;
  rightSlotIndex: 0 | 1;
  rightSkillId: string | null;
  jointInitiatorPlayerId?: string;
  jointInitiatorSkillId?: string;
  jointComboLabel?: string;
  clashSteps: ClashStep[];
  winnerSide: 'left' | 'right';
  hitEvents: HitCoinEvent[];
  totalDamage: number;
  defenderHpBefore: number;
  defenderHpAfter: number;
  defenderStaggered: boolean;
  defenderDefeated: boolean;
  splashResults?: SplashTargetResult[];
  activatedConditionals: string[];
  egoTriggered?: boolean;
  summaryText: string;
}

export interface CombatResolutionPacket {
  turn: number;
  round: number;
  encounters: CombatEncounter[];
  endOfTurnEffects: Array<{
    playerId: string;
    burnDamage: number;
    spDelta: number;
    hpAfter: number;
    defeated: boolean;
  }>;
  updatedPlayers: PlayerState[];
  roundWinnerId: string | null;
  winningSide?: OneVsAllWinner | null;
  nextPhase: GamePhase;
  draftOptionsByPlayer: Record<string, { skills: string[]; upgrades: string[] }>;
}

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type ConditionalMusicConditionType =
  | 'hp_below_pct'
  | 'hp_above_pct'
  | 'sp_below'
  | 'sp_above'
  | 'status_threshold'
  | 'status_count_threshold'
  | 'has_skill'
  | 'skill_in_hand'
  | 'skill_slotted'
  | 'skill_used'
  | 'has_passive'
  | 'passive_active'
  | 'has_upgrade'
  | 'turn_min'
  | 'round_min'
  | 'combatant_staggered'
  | 'combatant_defeated';

export interface ConditionalMusicRule {
  id: string;
  name: string;
  enabled?: boolean;
  conditionType: ConditionalMusicConditionType;
  threshold?: number;
  status?: StatusKey;
  skillId?: string;
  passiveId?: string;
  upgradeId?: string;
  subject?: 'self' | 'any';
  trackName: string;
  audioDataUrl: string;
}

export interface GameConfig {
  startingHp: number;
  arenaBackgroundUrl?: string;
  arenaBackgroundName?: string;
  arenaFloorUrl?: string;
  arenaFloorName?: string;
  balanceLimits: BalanceLimits;
  skills: Record<string, Skill>;
  egoSkills?: Record<string, Skill>;
  playerResistances?: AttackResistances;
  passives?: CombatPassive[];
  attackVfx?: Partial<Record<AttackType, AttackVfxConfig>>;
  customStatuses?: Record<string, CustomStatusDefinition>;
  animationSequences?: Record<string, AnimationSequence>;
  conditionalMusicRules?: ConditionalMusicRule[];
  lowLagMode?: boolean;
  graphicsQuality?: GraphicsQuality;
  targetFps?: number;
  billboardStyle: SkillBillboardStyle;
  eventSfx: {
    coinFlip: SFXConfig;
    coinBreak: SFXConfig;
    clashWin: SFXConfig;
  };
}

export interface RoomState {
  roomId: string;
  name: string;
  round: number;
  turn: number;
  maxRounds: number;
  phase: GamePhase;
  gameMode?: GameMode;
  selectedJuggernautId?: string | null;
  juggernautId?: string | null;
  winningSide?: OneVsAllWinner | null;
  prepEndsAt?: number | null;
  matchRewardsByPlayer?: Record<string, MatchRewardSummary>;
  targetPlayerCount: number;
  players: PlayerState[];
  config: GameConfig;
  playerConfigs?: Record<string, GameConfig>;
  juggernautConfigs?: Record<string, GameConfig>;
  juggernautSprites?: Record<string, SpriteConfig>;
  normalSprites?: Record<string, SpriteConfig>;
  lastResolution: CombatResolutionPacket | null;
  draftChoicesPicked: Record<string, boolean>;
  draftOptionsByPlayer: Record<string, { skills: string[]; upgrades: string[] }>;
}

export type ClientToServerMessage =
  | {
      type: 'room:join';
      roomId: string;
      playerName: string;
      clientId: string;
      desiredPlayers?: number;
      sprite?: SpriteConfig;
      customConfig?: GameConfig;
      juggernautConfig?: GameConfig;
      juggernautSprite?: SpriteConfig;
    }
  | { type: 'room:add_bot' }
  | { type: 'room:remove_bot'; botId: string }
  | { type: 'room:set_player_count'; count: number }
  | { type: 'room:set_game_mode'; mode: GameMode }
  | { type: 'room:set_juggernaut'; juggernautId: string | null }
  | { type: 'room:start_match' }
  | { type: 'room:restart_match' }
  | { type: 'room:return_to_lobby' }
  | {
      type: 'turn:update_slot';
      slotIndex: 0 | 1;
      selectedSkillId: string | null;
      targetPlayerId: string | null;
      targetSlotIndex: 0 | 1 | null;
      extraTargets?: Array<{ playerId: string; slotIndex: 0 | 1 }>;
      assistPartnerId?: string | null;
      assistSkillId?: string | null;
      assistTargetPlayerId?: string | null;
    }
  | { type: 'turn:set_ready'; ready: boolean }
  | { type: 'combat:skip' }
  | { type: 'draft:pick'; skillId?: string; upgradeId?: string }
  | { type: 'config:update'; config: GameConfig }
  | { type: 'juggernaut_config:update'; config: GameConfig }
  | { type: 'player:update_sprite'; playerId: string; sprite: SpriteConfig }
  | { type: 'juggernaut_sprite:update'; playerId: string; sprite: SpriteConfig }
  | { type: 'net:ping'; timestamp: number }
  | { type: 'net:pong'; timestamp: number };

export type ServerToClientMessage =
  | { type: 'room:state'; room: RoomState; yourPlayerId: string }
  | { type: 'combat:resolved'; resolution: CombatResolutionPacket; room: RoomState }
  | { type: 'room:error'; message: string }
  | { type: 'net:ping'; timestamp: number }
  | { type: 'net:pong'; timestamp: number };

