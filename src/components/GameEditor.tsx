import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Crown,
  Download,
  Flame,
  FolderOpen,
  ImagePlus,
  Layers,
  Music,
  Play,
  Plus,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AttackType,
  AttackVfxConfig,
  CoinConfig,
  CoinFlipResult,
  CoinShape,
  ConditionalMetric,
  ConditionalRewardType,
  ConditionalSubject,
  CombatPassive,
  ConditionalMusicConditionType,
  ConditionalMusicRule,
  ConditionalTrigger,
  GameConfig,
  JointComboConditionType,
  JointComboMode,
  PlayerState,
  SFXConfig,
  SinAffinity,
  Skill,
  SkillAppearConditionType,
  SkillCategory,
  SkillConditional,
  SpriteConfig,
  StatusApplication,
  StatusKey,
  SupportApplication,
  SupportEffectKind,
} from '../shared/gameTypes.ts';
import {
  DEFAULT_RESISTANCES,
  HARD_BALANCE_LIMITS,
  RESISTANCE_PRESETS,
  SIN_COLORS,
  STATUS_META,
  SUPPLY_UPGRADES,
  clampConfigToBalance,
  clampResistancesToBalance,
  clampSkillToBalance,
  createBlankSkill,
  createBlankEgoSkill,
  createInitialGameConfig,
  createInitialEgoSkills,
  createInitialJuggernautConfig,
  formatJointComboSummary,
  formatPassiveEffectSummary,
  formatSkillAppearCondition,
  skillUsesAttackType,
} from '../shared/gameConfig.ts';
import {
  deletePersonalJsonPreset,
  loadPersonalJsonPresets,
  saveActiveJuggernautConfig,
  saveActivePersonalConfig,
  savePersonalJsonPreset,
  type SavedJsonPreset,
} from '../shared/localPresets.ts';
import { ALL_BGM_TRACKS, bgmEngine, useBgmState } from '../audio/bgmManager.ts';
import { playSfx } from '../audio/sfxEngine.ts';
import { FighterSprite } from './FighterSprite.tsx';
import { SkillBillboard } from './SkillBillboard.tsx';
import { AnimationKeyframeEditor } from './AnimationKeyframeEditor.tsx';
import { CustomStatusStudio } from './CustomStatusStudio.tsx';
import { PassivesMakerPanel } from './PassivesMakerPanel.tsx';

export type EditorTab =
  | 'skills'
  | 'ego_skills'
  | 'ego_cutscene'
  | 'passives'
  | 'sprites'
  | 'animations'
  | 'custom_status'
  | 'skill_media'
  | 'conditional_music';

interface GameEditorProps {
  activeTab: EditorTab;
  onChangeTab: (tab: EditorTab) => void;
  config: GameConfig;
  juggernautConfig?: GameConfig;
  juggernautSprites?: Record<string, SpriteConfig>;
  normalSprites?: Record<string, SpriteConfig>;
  isLocalJuggernaut?: boolean;
  players: PlayerState[];
  yourPlayerId: string;
  isHost?: boolean;
  onSaveConfig: (nextConfig: GameConfig) => void;
  onSaveJuggernautConfig?: (nextConfig: GameConfig) => void;
  onUpdatePlayerSprite: (playerId: string, sprite: SpriteConfig) => void;
  onUpdateJuggernautSprite?: (playerId: string, sprite: SpriteConfig) => void;
  onBackToArena: () => void;
}

const ALL_STATUSES: StatusKey[] = [
  'burn',
  'bleed',
  'tremor',
  'rupture',
  'sinking',
  'poise',
  'charge',
];

const CONDITIONAL_TRIGGER_LABELS: Array<{ id: ConditionalTrigger; label: string }> = [
  { id: 'status_threshold', label: 'Status Threshold' },
  { id: 'on_hit_without_cracking', label: 'On Hit (Without Cracking)' },
  { id: 'on_hit_cracked', label: 'On Hit (Cracked / Unbreakable)' },
  { id: 'on_reuse', label: 'On Coin Reuse' },
  { id: 'on_heads', label: 'On Heads Flip' },
  { id: 'on_clash_win', label: 'On Clash Win' },
  { id: 'on_clash_lose', label: 'On Clash Lose' },
];

const REWARD_LABELS: Array<{ id: ConditionalRewardType; label: string }> = [
  { id: 'bonus_base_power', label: '+ Base Power' },
  { id: 'bonus_coin_power', label: '+ Coin Power' },
  { id: 'bonus_clash_power', label: '+ Clash Power' },
  { id: 'bonus_damage_pct', label: '+ Damage %' },
  { id: 'inflict_status', label: 'Inflict Status' },
  { id: 'gain_status', label: 'Gain Status (Self)' },
  { id: 'tremor_burst', label: 'Trigger Tremor Burst' },
  { id: 'heal_hp', label: 'Heal HP' },
  { id: 'gain_sp', label: 'Gain SP' },
  { id: 'gain_shield', label: 'Gain Shield' },
];

const BACKDROP_ATMOSPHERES = [
  { id: 'default', label: 'Arena Default', style: '', color: '#facc15' },
  { id: 'crimson', label: 'Crimson Inferno', style: 'radial-gradient(circle at 50% 35%, #7f1d1d 0%, #2a080c 60%, #080204 100%)', color: '#ef4444' },
  { id: 'void', label: 'Abnormality Void', style: 'radial-gradient(circle at 50% 40%, #450a0a 0%, #17060b 60%, #060304 100%)', color: '#991b1b' },
  { id: 'golden', label: 'Golden Sanctum', style: 'radial-gradient(circle at 50% 40%, #78350f 0%, #1c0e04 60%, #050201 100%)', color: '#eab308' },
  { id: 'abyssal', label: 'Abyssal Deep', style: 'radial-gradient(circle at 50% 45%, #083344 0%, #04121a 60%, #010406 100%)', color: '#06b6d4' },
  { id: 'astral', label: 'Violet Astral', style: 'radial-gradient(circle at 50% 40%, #3b0764 0%, #150324 60%, #040108 100%)', color: '#a855f7' },
  { id: 'poison', label: 'Verdant Poison', style: 'radial-gradient(circle at 50% 40%, #14532d 0%, #051a0d 60%, #010502 100%)', color: '#22c55e' },
  { id: 'noir', label: 'Monochrome Noir', style: 'radial-gradient(circle at 50% 40%, #262626 0%, #0f0f0f 60%, #000000 100%)', color: '#737373' },
];

export function GameEditor({
  activeTab,
  onChangeTab,
  config,
  juggernautConfig,
  juggernautSprites,
  normalSprites,
  isLocalJuggernaut = false,
  players,
  yourPlayerId,
  isHost = false,
  onSaveConfig,
  onSaveJuggernautConfig,
  onUpdatePlayerSprite,
  onUpdateJuggernautSprite,
  onBackToArena,
}: GameEditorProps) {
  const [profileMode, setProfileMode] = useState<'normal' | 'juggernaut'>(() =>
    isLocalJuggernaut ? 'juggernaut' : 'normal'
  );
  const activeSourceConfig =
    profileMode === 'juggernaut'
      ? juggernautConfig ?? createInitialJuggernautConfig()
      : config;

  const [draftConfig, setDraftConfig] = useState<GameConfig>(() =>
    structuredClone(activeSourceConfig)
  );
  const skillIds = Object.keys(draftConfig.skills);
  const [selectedSkillId, setSelectedSkillId] = useState<string>(
    skillIds[0] ?? ''
  );
  const egoSkillsMap = draftConfig.egoSkills ?? createInitialEgoSkills();
  const egoSkillIds = Object.keys(egoSkillsMap);
  const [selectedEgoSkillId, setSelectedEgoSkillId] = useState<string>(
    egoSkillIds[0] ?? ''
  );
  const [testFlips, setTestFlips] = useState<CoinFlipResult[] | undefined>(
    undefined
  );
  const [testPower, setTestPower] = useState<number | undefined>(undefined);
  const [cutscenePreviewFlash, setCutscenePreviewFlash] = useState(false);
  const [savedPresets, setSavedPresets] = useState<SavedJsonPreset[]>(() =>
    loadPersonalJsonPresets()
  );
  const [presetNameInput, setPresetNameInput] = useState('');

  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(
    yourPlayerId || players[0]?.id || ''
  );

  const availableStatuses: StatusKey[] = useMemo(() => {
    const customKeys = Object.keys(
      draftConfig.customStatuses || activeSourceConfig.customStatuses || {}
    );
    return [...ALL_STATUSES, ...customKeys];
  }, [draftConfig.customStatuses, activeSourceConfig.customStatuses]);

  const selectedPlayer =
    players.find((p) => p.id === selectedPlayerId) ?? players[0];
  const resolvePlayerRoleSprite = (playerObj?: PlayerState): SpriteConfig => {
    if (!playerObj) return { scale: 1, flipX: false };
    if (profileMode === 'juggernaut') {
      return (
        juggernautSprites?.[playerObj.id] ??
        normalSprites?.[playerObj.id] ??
        playerObj.sprite
      );
    }
    return normalSprites?.[playerObj.id] ?? playerObj.sprite;
  };
  const [draftSprite, setDraftSprite] = useState<SpriteConfig>(() =>
    structuredClone(resolvePlayerRoleSprite(selectedPlayer))
  );

  const [sfxTarget, setSfxTarget] = useState<
    'skill' | 'coinFlip' | 'coinBreak' | 'clashWin'
  >('skill');
  const [previewSkillSpriteActive, setPreviewSkillSpriteActive] = useState(false);
  const [bgmUploadWarning, setBgmUploadWarning] = useState<Record<string, string>>({});
  const bgmState = useBgmState();

  useEffect(() => {
    if (activeTab !== 'conditional_music') {
      bgmEngine.stopPreview();
    }
  }, [activeTab]);

  useEffect(() => {
    return () => {
      bgmEngine.stopPreview();
    };
  }, []);

  useEffect(() => {
    setDraftConfig(structuredClone(activeSourceConfig));
    if (!activeSourceConfig.skills[selectedSkillId]) {
      const first = Object.keys(activeSourceConfig.skills)[0] ?? '';
      setSelectedSkillId(first);
    }
  }, [profileMode, config, juggernautConfig]);

  useEffect(() => {
    if (selectedPlayer) {
      setDraftSprite(structuredClone(resolvePlayerRoleSprite(selectedPlayer)));
    }
  }, [profileMode, selectedPlayerId, players, juggernautSprites, normalSprites]);

  const limits = draftConfig.balanceLimits ?? HARD_BALANCE_LIMITS;
  const currentSkill: Skill | undefined = draftConfig.skills[selectedSkillId];
  const currentEgo: Skill | undefined =
    egoSkillsMap[selectedEgoSkillId] || Object.values(egoSkillsMap)[0];

  const commitConfig = (next: GameConfig) => {
    const clamped = clampConfigToBalance(next);
    setDraftConfig(clamped);
    if (profileMode === 'juggernaut' && onSaveJuggernautConfig) {
      onSaveJuggernautConfig(clamped);
    } else {
      onSaveConfig(clamped);
    }
  };

  const updateCurrentSkill = (patch: Partial<Skill>) => {
    if (!currentSkill) return;
    const merged = clampSkillToBalance({ ...currentSkill, ...patch }, limits);
    const updated: GameConfig = {
      ...draftConfig,
      skills: {
        ...draftConfig.skills,
        [currentSkill.id]: merged,
      },
    };
    commitConfig(updated);
  };

  const updateCurrentEgo = (patch: Partial<Skill>) => {
    if (!currentEgo) return;
    const merged = clampSkillToBalance({ ...currentEgo, ...patch }, limits);
    const updated: GameConfig = {
      ...draftConfig,
      egoSkills: {
        ...egoSkillsMap,
        [currentEgo.id]: merged,
      },
    };
    commitConfig(updated);
  };

  const handleAddSkill = (category: SkillCategory = 'attack') => {
    const newId = `custom_${category}_${Date.now().toString(36)}`;
    const prefix =
      category === 'guard'
        ? 'Guard'
        : category === 'clashable_guard'
          ? 'Clash Guard'
          : category === 'evade'
            ? 'Evade'
            : category === 'counter'
              ? 'Counter'
              : category === 'clashable_counter'
                ? 'Clash Counter'
                : 'Custom Skill';
    const fresh = createBlankSkill(
      newId,
      `${prefix} ${Object.keys(draftConfig.skills).length + 1}`,
      category
    );
    const updated: GameConfig = {
      ...draftConfig,
      skills: {
        ...draftConfig.skills,
        [newId]: fresh,
      },
    };
    commitConfig(updated);
    setSelectedSkillId(newId);
  };

  const handleAddEgoSkill = () => {
    const newId = `ego_custom_${Date.now().toString(36)}`;
    const blank = createBlankEgoSkill(
      newId,
      `Awakening E.G.O ${Object.keys(egoSkillsMap).length + 1}`,
      'wrath'
    );
    const updatedMap = { ...egoSkillsMap, [newId]: blank };
    commitConfig({ ...draftConfig, egoSkills: updatedMap });
    setSelectedEgoSkillId(newId);
  };

  const handleDeleteEgoSkill = (id: string) => {
    const nextMap = { ...egoSkillsMap };
    delete nextMap[id];
    commitConfig({ ...draftConfig, egoSkills: nextMap });
    const remaining = Object.keys(nextMap);
    setSelectedEgoSkillId(remaining[0] ?? '');
  };

  const updateCoinConfig = (
    coinIdx: number,
    patch: Partial<CoinConfig>,
    targetSkill: Skill,
    updater: (patch: Partial<Skill>) => void
  ) => {
    const prevList = Array.from({ length: targetSkill.coinCount }, (_, i) => ({
      unbreakable: Boolean(targetSkill.coinConfigs?.[i]?.unbreakable),
      reusable: Boolean(targetSkill.coinConfigs?.[i]?.reusable),
      maxReuses: targetSkill.coinConfigs?.[i]?.maxReuses ?? 1,
    }));
    prevList[coinIdx] = { ...prevList[coinIdx], ...patch };
    updater({ coinConfigs: prevList });
  };

  const handleDeleteSkill = (id: string) => {
    if (Object.keys(draftConfig.skills).length <= 1) return;
    const nextSkills = { ...draftConfig.skills };
    delete nextSkills[id];
    const nextConfig = { ...draftConfig, skills: nextSkills };
    commitConfig(nextConfig);
    setSelectedSkillId(Object.keys(nextSkills)[0] ?? '');
  };

  const runTestCoinFlip = (targetSkill?: Skill) => {
    const sk = targetSkill ?? currentSkill;
    if (!sk) return;
    const flips: CoinFlipResult[] = [];
    let total = sk.basePower;
    for (let i = 0; i < sk.coinCount; i++) {
      const isHeads = Math.random() < 0.65;
      const contrib = isHeads ? sk.coinPower : 0;
      total += contrib;
      flips.push({ coinIndex: i, isHeads, contribution: contrib });
    }
    setTestFlips(flips);
    setTestPower(total);
    playSfx(draftConfig.eventSfx.coinFlip);
  };

  const commitSprite = (next: SpriteConfig) => {
    setDraftSprite(next);
    if (selectedPlayer) {
      if (profileMode === 'juggernaut' && onUpdateJuggernautSprite) {
        onUpdateJuggernautSprite(selectedPlayer.id, next);
      } else {
        onUpdatePlayerSprite(selectedPlayer.id, next);
      }
    }
  };

  const handleUploadSpriteImage = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        commitSprite({
          ...draftSprite,
          customImageUrl: reader.result,
          customImageName: file.name,
          mediaKind: isVideo ? 'video' : 'image',
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadArenaBackground = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        commitConfig({
          ...draftConfig,
          arenaBackgroundUrl: reader.result,
          arenaBackgroundName: file.name,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadArenaFloor = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        commitConfig({
          ...draftConfig,
          arenaFloorUrl: reader.result,
          arenaFloorName: file.name,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadSkillSpriteMedia = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentSkill) return;
    const isVideo = file.type.startsWith('video/');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      updateCurrentSkill({
        skillSprite: {
          ...currentSkill.skillSprite,
          customImageUrl: reader.result,
          customImageName: file.name,
          mediaKind: isVideo ? 'video' : 'image',
        },
      });
    };
    reader.readAsDataURL(file);
  };

  const handleUploadGlobalAttackVfx = (
    attackType: AttackType,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const prev = draftConfig.attackVfx?.[attackType] ?? {
        scale: 1,
        flipX: false,
      };
      commitConfig({
        ...draftConfig,
        attackVfx: {
          ...(draftConfig.attackVfx ?? {}),
          [attackType]: {
            ...prev,
            customImageUrl: reader.result,
            customImageName: file.name,
          },
        },
      });
    };
    reader.readAsDataURL(file);
  };

  const updateGlobalAttackVfx = (
    attackType: AttackType,
    patch: Partial<AttackVfxConfig>
  ) => {
    const prev = draftConfig.attackVfx?.[attackType] ?? {
      scale: 1,
      flipX: false,
    };
    commitConfig({
      ...draftConfig,
      attackVfx: {
        ...(draftConfig.attackVfx ?? {}),
        [attackType]: { ...prev, ...patch },
      },
    });
  };

  const handleUploadSkillAttackVfx = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentSkill) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const prev = currentSkill.attackVfx ?? { scale: 1, flipX: false };
      updateCurrentSkill({
        attackVfx: {
          ...prev,
          customImageUrl: reader.result,
          customImageName: file.name,
        },
      });
    };
    reader.readAsDataURL(file);
  };

  const handleUploadAudio = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const patch: Partial<SFXConfig> = {
        customAudioDataUrl: reader.result,
        customFileName: file.name,
      };
      if (sfxTarget === 'skill' && currentSkill) {
        updateCurrentSkill({ sfx: { ...currentSkill.sfx, ...patch } });
      } else if (sfxTarget !== 'skill') {
        commitConfig({
          ...draftConfig,
          eventSfx: {
            ...draftConfig.eventSfx,
            [sfxTarget]: { ...draftConfig.eventSfx[sfxTarget], ...patch },
          },
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const activeSfx: SFXConfig =
    sfxTarget === 'skill' && currentSkill
      ? currentSkill.sfx
      : draftConfig.eventSfx[sfxTarget === 'skill' ? 'coinFlip' : sfxTarget];

  const updateActiveSfx = (patch: Partial<SFXConfig>) => {
    if (sfxTarget === 'skill' && currentSkill) {
      updateCurrentSkill({ sfx: { ...currentSkill.sfx, ...patch } });
    } else if (sfxTarget !== 'skill') {
      commitConfig({
        ...draftConfig,
        eventSfx: {
          ...draftConfig.eventSfx,
          [sfxTarget]: { ...draftConfig.eventSfx[sfxTarget], ...patch },
        },
      });
    }
  };

  const triggerSkillMediaPreview = () => {
    setPreviewSkillSpriteActive(true);
    playSfx(activeSfx);
    const dur = currentSkill?.skillSprite.durationMs ?? 480;
    setTimeout(() => setPreviewSkillSpriteActive(false), Math.max(250, dur));
  };

  const exportConfigJson = () => {
    const blob = new Blob([JSON.stringify(draftConfig, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'custom_limbus_build.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const importConfigJson = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as GameConfig;
        if (parsed && parsed.skills && parsed.billboardStyle) {
          commitConfig(parsed);
          setSelectedSkillId(Object.keys(parsed.skills)[0] ?? '');
          const cleanName = file.name.replace(/\.json$/i, '') || 'Imported Preset';
          setSavedPresets(savePersonalJsonPreset(cleanName, parsed));
        }
      } catch {
        // Ignore invalid JSON file
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSavePreset = () => {
    const label = presetNameInput.trim() || 'My Preset';
    setSavedPresets(savePersonalJsonPreset(label, draftConfig));
    setPresetNameInput('');
  };

  const handleLoadPreset = (preset: SavedJsonPreset) => {
    commitConfig(preset.config);
    setSelectedSkillId(Object.keys(preset.config.skills)[0] ?? '');
  };

  const handleDeletePreset = (id: string) => {
    setSavedPresets(deletePersonalJsonPreset(id));
  };

  const handleResetDefault = () => {
    if (profileMode === 'juggernaut') {
      const freshJug = createInitialJuggernautConfig();
      setDraftConfig(freshJug);
      onSaveJuggernautConfig?.(freshJug);
      saveActiveJuggernautConfig(null);
      setSelectedSkillId(Object.keys(freshJug.skills)[0] ?? '');
      return;
    }
    const fresh = createInitialGameConfig();
    setDraftConfig(fresh);
    onSaveConfig(fresh);
    saveActivePersonalConfig(null);
    setSelectedSkillId(Object.keys(fresh.skills)[0] ?? '');
  };

  const handleCopyNormalToJuggernaut = () => {
    const cloned = clampConfigToBalance({
      ...structuredClone(config),
      startingHp: Math.max(100, Math.min(5000, draftConfig.startingHp || 5000)),
    });
    commitConfig(cloned);
    setSelectedSkillId(Object.keys(cloned.skills)[0] ?? '');
  };

  // Reusable Skill Form & Billboard component
  const renderSkillForm = (
    skill: Skill,
    updateFn: (patch: Partial<Skill>) => void,
    deleteFn: () => void,
    isOnlyOne: boolean,
    isEgoMode: boolean = false
  ) => {
    const powerCeiling =
      skill.basePower + Math.max(0, skill.coinPower) * skill.coinCount;
    const statusBudgetUsed = skill.effects.statusApplications.reduce(
      (sum, app) => sum + app.potency + app.count,
      0
    );

    return (
      <>
        {/* Middle: Skill Parameters, Status Inflictions & Conditionals */}
        <div className="lg:col-span-5 rounded bg-[#16080b] p-2.5 sm:p-3.5 space-y-2.5 sm:space-y-3 lg:max-h-[calc(100vh-132px)] lg:overflow-y-auto">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-[#facc15] flex items-center gap-1.5">
                {isEgoMode && <Flame className="w-4 h-4 text-amber-400" />}
                {isEgoMode ? 'E.G.O Coin Power & Stats' : 'Coin Power & Skill Parameters'}
              </h3>
              <div className="text-[11px] text-[#cbb5a2] font-mono-tabular">
                Power Ceiling: {powerCeiling} · Status Total: {statusBudgetUsed} pts
              </div>
            </div>
            {!isOnlyOne && (
              <button
                type="button"
                onClick={deleteFn}
                className="text-xs text-[#fca5a5] hover:text-[#fecaca] inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            )}
          </div>

          {/* ADDITIONAL SIN AFFINITY RESOURCE REQUIREMENTS & CONSUMPTION (for E.G.O skills) */}
          {isEgoMode && (
            <div className="bg-[#0a0607] p-3 rounded border border-[#3b1219] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#facc15] uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Sin Affinity Resource Requirements &amp; Consumption
                </span>
              </div>
              <p className="text-[10px] text-[#cbb5a2]">
                Required resources gathered from normal skills to cast this E.G.O in arena combat.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5">
                {(['wrath', 'lust', 'sloth', 'gluttony', 'gloom', 'pride', 'envy'] as const).map((aff) => {
                  const costVal = skill.egoCost?.[aff] ?? 0;
                  const sinColor = SIN_COLORS[aff];
                  return (
                    <div
                      key={aff}
                      className="bg-[#16080b] p-1.5 rounded border border-[#3b1219] text-center"
                    >
                      <div className="flex items-center justify-center gap-1 mb-1">
                        <span
                          className="w-2 h-2 rounded-full inline-block"
                          style={{ backgroundColor: sinColor.primary }}
                        />
                        <span className="text-[10px] font-bold text-[#cbb5a2] capitalize">{aff}</span>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={costVal}
                        onChange={(e) => {
                          const nextCost = {
                            ...(skill.egoCost ?? {}),
                            [aff]: Math.max(0, Number(e.target.value) || 0),
                          };
                          updateFn({ egoCost: nextCost });
                        }}
                        className="w-full bg-[#0a0607] border border-[#3b1219] rounded px-1.5 py-0.5 text-xs text-center font-mono-tabular text-[#fef08a]"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-[#cbb5a2] mb-0.5">
                {isEgoMode ? 'E.G.O Name' : 'Skill Name'}
              </label>
              <input
                type="text"
                value={skill.name}
                maxLength={48}
                onChange={(e) => updateFn({ name: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-[#0a0607] text-xs text-[#f5ebd6] focus:outline-none focus:ring-1 focus:ring-[#eab308]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#cbb5a2] mb-0.5">
                Skill Role (Attack / Defense)
              </label>
              <select
                value={skill.skillCategory ?? 'attack'}
                onChange={(e) =>
                  updateFn({
                    skillCategory: e.target.value as SkillCategory,
                  })
                }
                className="w-full px-2.5 py-1.5 rounded bg-[#0a0607] text-xs text-[#facc15] font-semibold focus:outline-none"
              >
                <option value="attack">Attack Skill</option>
                <option value="guard">Defense: Guard (Win Clash = +Shield, 0 Dmg)</option>
                <option value="clashable_guard">
                  Defense: Clashable Guard (Win Clash = +Shield, 0 Dmg)
                </option>
                <option value="evade">Defense: Evade (Dodge if Clash Power &gt; Enemy)</option>
                <option value="counter">Defense: Counter (Activates Only After Hit)</option>
                <option value="clashable_counter">
                  Defense: Clashable Counter (Clashes &amp; Attacks Normally)
                </option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <label className="text-[11px] text-[#cbb5a2]">
                  Base Power (max {limits.maxBasePower})
                </label>
                <input
                  type="number"
                  min={limits.minBasePower}
                  max={limits.maxBasePower}
                  value={skill.basePower}
                  onChange={(e) =>
                    updateFn({ basePower: Number(e.target.value) })
                  }
                  className="w-16 px-1.5 py-0.5 rounded bg-[#0a0607] text-right text-xs font-mono-tabular text-[#facc15] focus:outline-none"
                />
              </div>
              <input
                type="range"
                min={limits.minBasePower}
                max={limits.maxBasePower}
                value={skill.basePower}
                onChange={(e) =>
                  updateFn({ basePower: Number(e.target.value) })
                }
                className="w-full accent-[#eab308]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <label className="text-[11px] text-[#cbb5a2]">
                  Coin Power ({limits.minCoinPower}..+{limits.maxCoinPower})
                </label>
                <input
                  type="number"
                  min={limits.minCoinPower}
                  max={limits.maxCoinPower}
                  value={skill.coinPower}
                  onChange={(e) =>
                    updateFn({ coinPower: Number(e.target.value) })
                  }
                  className="w-16 px-1.5 py-0.5 rounded bg-[#0a0607] text-right text-xs font-mono-tabular text-[#facc15] focus:outline-none"
                />
              </div>
              <input
                type="range"
                min={limits.minCoinPower}
                max={limits.maxCoinPower}
                value={skill.coinPower}
                onChange={(e) =>
                  updateFn({ coinPower: Number(e.target.value) })
                }
                className="w-full accent-[#eab308]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <label className="text-[11px] text-[#cbb5a2]">
                  Coins (max {limits.maxCoins})
                </label>
                <input
                  type="number"
                  min={limits.minCoins}
                  max={limits.maxCoins}
                  value={skill.coinCount}
                  onChange={(e) =>
                    updateFn({ coinCount: Number(e.target.value) })
                  }
                  className="w-16 px-1.5 py-0.5 rounded bg-[#0a0607] text-right text-xs font-mono-tabular text-[#facc15] focus:outline-none"
                />
              </div>
              <input
                type="range"
                min={limits.minCoins}
                max={limits.maxCoins}
                value={skill.coinCount}
                onChange={(e) =>
                  updateFn({ coinCount: Number(e.target.value) })
                }
                className="w-full accent-[#eab308]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#cbb5a2] mb-0.5">
                Tremor Burst
              </label>
              <input
                type="number"
                min={0}
                value={skill.effects.tremorBurst ?? 0}
                onChange={(e) =>
                  updateFn({
                    effects: {
                      ...skill.effects,
                      tremorBurst: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 rounded bg-[#0a0607] text-xs font-mono-tabular text-[#f5ebd6] focus:outline-none"
              />
            </div>

            {skillUsesAttackType(skill) && (
              <div>
                <label className="block text-[11px] text-[#cbb5a2] mb-0.5">
                  Attack Type
                </label>
                <select
                  value={skill.attackType}
                  onChange={(e) =>
                    updateFn({
                      attackType: e.target.value as AttackType,
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-[#0a0607] text-xs text-[#f5ebd6] focus:outline-none"
                >
                  <option value="slash">Slash</option>
                  <option value="pierce">Pierce</option>
                  <option value="blunt">Blunt</option>
                </select>
              </div>
            )}

            <div className={skillUsesAttackType(skill) ? '' : 'sm:col-span-2'}>
              <label className="block text-[11px] text-[#cbb5a2] mb-0.5">
                Sin Affinity
              </label>
              <select
                value={skill.affinity}
                onChange={(e) =>
                  updateFn({
                    affinity: e.target.value as SinAffinity,
                  })
                }
                className="w-full px-2.5 py-1.5 rounded bg-[#0a0607] text-xs text-[#f5ebd6] focus:outline-none"
              >
                {Object.entries(SIN_COLORS).map(([key, info]) => (
                  <option key={key} value={key}>
                    {info.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <label className="text-[11px] text-[#cbb5a2]">
                  Attack Weight (targets)
                </label>
                <input
                  type="number"
                  min={1}
                  value={skill.attackWeight ?? 1}
                  onChange={(e) =>
                    updateFn({ attackWeight: Number(e.target.value) })
                  }
                  className="w-16 px-1.5 py-0.5 rounded bg-[#0a0607] text-right text-xs font-mono-tabular text-[#f97316] focus:outline-none"
                />
              </div>
              <input
                type="range"
                min={1}
                max={16}
                value={Math.min(16, skill.attackWeight ?? 1)}
                onChange={(e) =>
                  updateFn({ attackWeight: Number(e.target.value) })
                }
                className="w-full accent-[#f97316]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#cbb5a2] mb-0.5">
                Bonus Clash Power
              </label>
              <input
                type="number"
                min={0}
                value={skill.effects.bonusClashPower ?? 0}
                onChange={(e) =>
                  updateFn({
                    effects: {
                      ...skill.effects,
                      bonusClashPower: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 rounded bg-[#0a0607] text-xs font-mono-tabular text-[#f5ebd6] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#cbb5a2] mb-0.5">
                Heal on Hit
              </label>
              <input
                type="number"
                min={0}
                value={skill.effects.healOnHit ?? 0}
                onChange={(e) =>
                  updateFn({
                    effects: {
                      ...skill.effects,
                      healOnHit: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 rounded bg-[#0a0607] text-xs font-mono-tabular text-[#f5ebd6] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#cbb5a2] mb-0.5">
                Clash Win SP Increase
              </label>
              <input
                type="number"
                min={0}
                value={skill.effects.onClashWinSp ?? 0}
                onChange={(e) =>
                  updateFn({
                    effects: {
                      ...skill.effects,
                      onClashWinSp: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 rounded bg-[#0a0607] text-xs font-mono-tabular text-[#f5ebd6] focus:outline-none"
              />
            </div>
          </div>

          {/* Appear Condition */}
          <div className="pt-2 space-y-2 border-t border-[#2c1116]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#38bdf8]">
                Appear Condition (When Skill Appears in Hand)
              </span>
              {skill.appearCondition &&
                skill.appearCondition.type !== 'always' && (
                  <span className="text-[10px] font-mono-tabular text-[#7dd3fc] bg-[#0c2330] px-1.5 py-0.5 rounded">
                    {formatSkillAppearCondition(
                      skill.appearCondition,
                      draftConfig.customStatuses
                    )}
                  </span>
                )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 text-xs bg-[#0a0607] p-2 rounded">
              <div className="sm:col-span-6">
                <select
                  value={skill.appearCondition?.type ?? 'always'}
                  onChange={(e) => {
                    const nextType = e.target.value as SkillAppearConditionType;
                    if (nextType === 'always') {
                      updateFn({ appearCondition: undefined });
                    } else {
                      const defaultVal =
                        nextType === 'hp_below_pct' || nextType === 'hp_above_pct'
                          ? 50
                          : nextType === 'hp_below_flat'
                            ? 60
                            : nextType === 'sp_below'
                              ? -15
                              : nextType === 'sp_above'
                                ? 15
                                : nextType === 'turn_min'
                                  ? 3
                                  : 4;
                      updateFn({
                        appearCondition: {
                          type: nextType,
                          value: defaultVal,
                          status:
                            skill.appearCondition?.status ??
                            availableStatuses[0] ??
                            'charge',
                          metric: skill.appearCondition?.metric ?? 'potency',
                        },
                      });
                    }
                  }}
                  className="w-full px-2 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-medium"
                >
                  <option value="always">Always Appears in Hand</option>
                  <option value="hp_below_pct">Self HP ≤ % Threshold</option>
                  <option value="hp_above_pct">Self HP ≥ % Threshold</option>
                  <option value="hp_below_flat">Self HP ≤ Flat Value</option>
                  <option value="sp_above">Self SP ≥ Threshold</option>
                  <option value="sp_below">Self SP ≤ Threshold</option>
                  <option value="status_gained">Self Status Gained ≥ Threshold</option>
                  <option value="enemy_status">Enemy Has Status ≥ Threshold</option>
                  <option value="turn_min">Minimum Turn ≥ N</option>
                </select>
              </div>

              {skill.appearCondition &&
                skill.appearCondition.type !== 'always' && (
                  <>
                    {(skill.appearCondition.type === 'status_gained' ||
                      skill.appearCondition.type === 'enemy_status') && (
                      <>
                        <div className="sm:col-span-3">
                          <select
                            value={skill.appearCondition.status ?? 'charge'}
                            onChange={(e) =>
                              updateFn({
                                appearCondition: {
                                  ...skill.appearCondition!,
                                  status: e.target.value as StatusKey,
                                },
                              })
                            }
                            className="w-full px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                          >
                            {availableStatuses.map((st) => (
                              <option key={st} value={st}>
                                {STATUS_META[st]?.label ??
                                  draftConfig.customStatuses?.[st]?.name ??
                                  st}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-1">
                          <select
                            value={skill.appearCondition.metric ?? 'potency'}
                            onChange={(e) =>
                              updateFn({
                                appearCondition: {
                                  ...skill.appearCondition!,
                                  metric: e.target.value as ConditionalMetric,
                                },
                              })
                            }
                            className="w-full px-1 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                          >
                            <option value="potency">Pot</option>
                            <option value="count">Cnt</option>
                          </select>
                        </div>
                      </>
                    )}

                    <div
                      className={
                        skill.appearCondition.type === 'status_gained' ||
                        skill.appearCondition.type === 'enemy_status'
                          ? 'sm:col-span-2'
                          : 'sm:col-span-6'
                      }
                    >
                      <input
                        type="number"
                        value={skill.appearCondition.value}
                        onChange={(e) =>
                          updateFn({
                            appearCondition: {
                              ...skill.appearCondition!,
                              value: Number(e.target.value),
                            },
                          })
                        }
                        title="Condition Threshold"
                        className="w-full px-2 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                      />
                    </div>
                  </>
                )}
            </div>
          </div>

          {/* Assist Attack & Joint Combo */}
          <div className="pt-2 space-y-2 border-t border-[#2c1116]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#c084fc]">
                Assist Attack &amp; Joint Combo
              </span>
              {skill.jointCombo && skill.jointCombo.mode !== 'none' && (
                <span className="text-[10px] font-mono-tabular text-[#e9d5ff] bg-[#2e1065]/70 px-1.5 py-0.5 rounded">
                  {formatJointComboSummary(
                    skill.jointCombo,
                    draftConfig.customStatuses
                  )}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 text-xs bg-[#0a0607] p-2 rounded">
              <div className="sm:col-span-8">
                <select
                  value={skill.jointCombo?.mode ?? 'none'}
                  onChange={(e) => {
                    const nextMode = e.target.value as JointComboMode;
                    if (nextMode === 'none') {
                      updateFn({ jointCombo: undefined });
                    } else {
                      updateFn({
                        jointCombo: {
                          mode: nextMode,
                          conditionType:
                            nextMode === 'assist_on_hit'
                              ? 'on_hit'
                              : nextMode === 'assist_after_skill'
                                ? 'always'
                                : skill.jointCombo?.conditionType ??
                                  'status_threshold',
                          subject: skill.jointCombo?.subject ?? 'target',
                          status:
                            skill.jointCombo?.status ??
                            availableStatuses[0] ??
                            'burn',
                          metric: skill.jointCombo?.metric ?? 'potency',
                          threshold: skill.jointCombo?.threshold ?? 3,
                          bonusDamagePct:
                            skill.jointCombo?.bonusDamagePct ??
                            (nextMode === 'conditional_joint' ? 25 : 0),
                        },
                      });
                    }
                  }}
                  className="w-full px-2 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-medium"
                >
                  <option value="none">Optional In-Battle Assist (Pick Partner in Arena)</option>
                  <option value="assist_on_hit">Assist Attack: On Hit (Partner Strikes)</option>
                  <option value="assist_after_skill">Assist Attack: After Skill Ends</option>
                  <option value="conditional_joint">Conditional Joint Combo (Team Up on Target)</option>
                </select>
              </div>

              {skill.jointCombo && skill.jointCombo.mode !== 'none' && (
                <div className="sm:col-span-4 flex items-center gap-1">
                  <span className="text-[10px] text-[#cbb5a2] shrink-0">+Dmg %</span>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    value={skill.jointCombo.bonusDamagePct ?? 0}
                    onChange={(e) =>
                      updateFn({
                        jointCombo: {
                          ...skill.jointCombo!,
                          bonusDamagePct: Math.max(
                            0,
                            Math.min(300, Number(e.target.value) || 0)
                          ),
                        },
                      })
                    }
                    title="Bonus damage % for partner's follow-up attack"
                    className="w-full px-2 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#facc15] font-mono-tabular"
                  />
                </div>
              )}

              {skill.jointCombo?.mode === 'conditional_joint' && (
                <>
                  <div className="sm:col-span-5">
                    <select
                      value={skill.jointCombo.conditionType}
                      onChange={(e) => {
                        const condType = e.target.value as JointComboConditionType;
                        const defThr =
                          condType === 'hp_below_pct' || condType === 'hp_above_pct'
                            ? 50
                            : condType === 'sp_above'
                              ? 15
                              : 3;
                        updateFn({
                          jointCombo: {
                            ...skill.jointCombo!,
                            conditionType: condType,
                            threshold: defThr,
                          },
                        });
                      }}
                      className="w-full px-2 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#e9d5ff]"
                    >
                      <option value="status_threshold">Status Threshold Reached</option>
                      <option value="on_hit">On Hit</option>
                      <option value="on_clash_win">On Clash Win</option>
                      <option value="hp_below_pct">Self HP ≤ %</option>
                      <option value="hp_above_pct">Self HP ≥ %</option>
                      <option value="sp_above">Self SP ≥</option>
                      <option value="always">Always Joint Combo</option>
                    </select>
                  </div>

                  {skill.jointCombo.conditionType === 'status_threshold' && (
                    <>
                      <div className="sm:col-span-2">
                        <select
                          value={skill.jointCombo.subject ?? 'target'}
                          onChange={(e) =>
                            updateFn({
                              jointCombo: {
                                ...skill.jointCombo!,
                                subject: e.target.value as 'self' | 'target',
                              },
                            })
                          }
                          className="w-full px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                        >
                          <option value="target">Tgt</option>
                          <option value="self">Self</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <select
                          value={skill.jointCombo.status ?? 'burn'}
                          onChange={(e) =>
                            updateFn({
                              jointCombo: {
                                ...skill.jointCombo!,
                                status: e.target.value as StatusKey,
                              },
                            })
                          }
                          className="w-full px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                        >
                          {availableStatuses.map((st) => (
                            <option key={st} value={st}>
                              {STATUS_META[st]?.label ??
                                draftConfig.customStatuses?.[st]?.name ??
                                st}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-1">
                        <select
                          value={skill.jointCombo.metric ?? 'potency'}
                          onChange={(e) =>
                            updateFn({
                              jointCombo: {
                                ...skill.jointCombo!,
                                metric: e.target.value as ConditionalMetric,
                              },
                            })
                          }
                          className="w-full px-1 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                        >
                          <option value="potency">Pot</option>
                          <option value="count">Cnt</option>
                        </select>
                      </div>
                    </>
                  )}

                  {(skill.jointCombo.conditionType === 'status_threshold' ||
                    skill.jointCombo.conditionType === 'hp_below_pct' ||
                    skill.jointCombo.conditionType === 'hp_above_pct' ||
                    skill.jointCombo.conditionType === 'sp_above') && (
                    <div
                      className={
                        skill.jointCombo.conditionType === 'status_threshold'
                          ? 'sm:col-span-2'
                          : 'sm:col-span-7'
                      }
                    >
                      <input
                        type="number"
                        value={skill.jointCombo.threshold ?? 3}
                        onChange={(e) =>
                          updateFn({
                            jointCombo: {
                              ...skill.jointCombo!,
                              threshold: Number(e.target.value),
                            },
                          })
                        }
                        title="Joint Combo Threshold"
                        className="w-full px-2 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Per-Coin Unbreakable & Reusable Config */}
          <div className="pt-2 space-y-1.5 border-t border-[#2c1116]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#fca5a5]">
                Coin Mechanics (Unbreakable &amp; Reusable Coins)
              </span>
              <span className="text-[10px] text-[#cbb5a2]">
                Red = Unbreakable · ↻ = Reusable
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              {Array.from({ length: skill.coinCount }).map((_, cIdx) => {
                const coinCfg = skill.coinConfigs?.[cIdx] ?? {};
                return (
                  <div
                    key={cIdx}
                    className={`rounded p-2 text-[11px] space-y-1.5 border ${
                      coinCfg.unbreakable
                        ? 'bg-[#2b0909] border-[#ef4444]/60'
                        : 'bg-[#0a0607] border-[#2c1116]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono-tabular font-bold">
                      <span className={coinCfg.unbreakable ? 'text-[#fca5a5]' : 'text-[#facc15]'}>
                        Coin {cIdx + 1}
                      </span>
                      {coinCfg.reusable && (
                        <span className="text-[10px] text-[#34d399]">
                          ↻ ×{coinCfg.maxReuses ?? 1}
                        </span>
                      )}
                    </div>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[#fecaca]">
                      <input
                        type="checkbox"
                        checked={Boolean(coinCfg.unbreakable)}
                        onChange={(e) =>
                          updateCoinConfig(cIdx, { unbreakable: e.target.checked }, skill, updateFn)
                        }
                        className="accent-[#ef4444]"
                      />
                      <span>Unbreakable (Red)</span>
                    </label>
                    <div className="flex items-center justify-between gap-1.5">
                      <label className="flex items-center gap-1.5 cursor-pointer text-[#d1fae5]">
                        <input
                          type="checkbox"
                          checked={Boolean(coinCfg.reusable)}
                          onChange={(e) =>
                            updateCoinConfig(
                              cIdx,
                              {
                                reusable: e.target.checked,
                                maxReuses: coinCfg.maxReuses ?? 1,
                              },
                              skill,
                              updateFn
                            )
                          }
                          className="accent-[#10b981]"
                        />
                        <span>Reusable</span>
                      </label>
                      {coinCfg.reusable && (
                        <input
                          type="number"
                          min={1}
                          value={coinCfg.maxReuses ?? 1}
                          onChange={(e) =>
                            updateCoinConfig(
                              cIdx,
                              {
                                maxReuses: Math.max(1, Number(e.target.value) || 1),
                              },
                              skill,
                              updateFn
                            )
                          }
                          title="Extra Reuses"
                          className="w-12 px-1 py-0.5 rounded bg-[#16080b] text-[#f5ebd6] font-mono-tabular text-center"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Status Applications (Per Coin) */}
          <div className="pt-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#facc15]">
                Per-Coin Status Infliction ({skill.effects.statusApplications.length} · {statusBudgetUsed} pts)
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextCoin = Math.min(
                    Math.max(0, skill.coinCount - 1),
                    skill.effects.statusApplications.length
                  );
                  const nextApps: StatusApplication[] = [
                    ...skill.effects.statusApplications,
                    { status: 'burn', target: 'target', potency: 1, count: 1, coinIndex: nextCoin },
                  ];
                  updateFn({
                    effects: { ...skill.effects, statusApplications: nextApps },
                  });
                }}
                className="px-2.5 py-1 rounded text-xs font-medium bg-[#290e13] hover:bg-[#38131a] text-[#fef08a] inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Add Coin Status
              </button>
            </div>

            {skill.effects.statusApplications.length === 0 ? (
              <div className="text-xs text-[#a88b7f]">
                No per-coin status infliction attached.
              </div>
            ) : (
              <div className="space-y-2">
                {skill.effects.statusApplications.map((app, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-center bg-[#0a0607] p-2 rounded text-xs"
                  >
                    <select
                      value={app.coinIndex !== undefined ? String(app.coinIndex) : 'all'}
                      onChange={(e) => {
                        const val = e.target.value;
                        const nextApps = skill.effects.statusApplications.map((a, i) =>
                          i === idx ? { ...a, coinIndex: val === 'all' ? undefined : Number(val) } : a
                        );
                        updateFn({ effects: { ...skill.effects, statusApplications: nextApps } });
                      }}
                      title="Which coin inflicts this status"
                      className="sm:col-span-2 px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#facc15] font-medium"
                    >
                      {Array.from({ length: skill.coinCount }).map((_, cIdx) => (
                        <option key={cIdx} value={String(cIdx)}>
                          C{cIdx + 1}
                        </option>
                      ))}
                      <option value="all">All</option>
                    </select>

                    <select
                      value={app.target}
                      onChange={(e) => {
                        const nextApps = skill.effects.statusApplications.map((a, i) =>
                          i === idx ? { ...a, target: e.target.value as 'target' | 'self' } : a
                        );
                        updateFn({ effects: { ...skill.effects, statusApplications: nextApps } });
                      }}
                      className="sm:col-span-2 px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                    >
                      <option value="target">Target</option>
                      <option value="self">Self</option>
                    </select>

                    <select
                      value={app.status}
                      onChange={(e) => {
                        const nextApps = skill.effects.statusApplications.map((a, i) =>
                          i === idx ? { ...a, status: e.target.value as StatusKey } : a
                        );
                        updateFn({ effects: { ...skill.effects, statusApplications: nextApps } });
                      }}
                      className="sm:col-span-3 px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                    >
                      {availableStatuses.map((st) => (
                        <option key={st} value={st}>
                          {STATUS_META[st]?.label ?? draftConfig.customStatuses?.[st]?.name ?? st}
                        </option>
                      ))}
                    </select>

                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min={0}
                        value={app.potency}
                        onChange={(e) => {
                          const nextApps = skill.effects.statusApplications.map((a, i) =>
                            i === idx ? { ...a, potency: Number(e.target.value) } : a
                          );
                          updateFn({ effects: { ...skill.effects, statusApplications: nextApps } });
                        }}
                        title="Potency"
                        className="w-full px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min={0}
                        value={app.count}
                        onChange={(e) => {
                          const nextApps = skill.effects.statusApplications.map((a, i) =>
                            i === idx ? { ...a, count: Number(e.target.value) } : a
                          );
                          updateFn({ effects: { ...skill.effects, statusApplications: nextApps } });
                        }}
                        title="Count"
                        className="w-full px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const nextApps = skill.effects.statusApplications.filter((_, i) => i !== idx);
                        updateFn({ effects: { ...skill.effects, statusApplications: nextApps } });
                      }}
                      className="col-span-2 sm:col-span-1 min-h-[36px] sm:min-h-0 flex items-center justify-center text-[#cbb5a2] hover:text-[#fca5a5]"
                      title="Remove status"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Support Infliction */}
          <div className="pt-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4ade80]">
                Support Infliction — Heals &amp; SP ({(skill.effects.supportApplications ?? []).length})
              </span>
              <button
                type="button"
                onClick={() => {
                  const existing = skill.effects.supportApplications ?? [];
                  const nextSup: SupportApplication = {
                    kind: 'heal_hp',
                    target: 'self',
                    amount: 4,
                    coinIndex: 0,
                  };
                  updateFn({
                    effects: {
                      ...skill.effects,
                      supportApplications: [...existing, nextSup],
                    },
                  });
                }}
                className="px-2.5 py-1 rounded text-xs font-medium bg-[#290e13] hover:bg-[#38131a] text-[#fef08a] inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Add Support
              </button>
            </div>

            {(skill.effects.supportApplications ?? []).length === 0 ? (
              <div className="text-xs text-[#a88b7f]">
                No per-coin Heal HP or SP Increase attached.
              </div>
            ) : (
              <div className="space-y-2">
                {(skill.effects.supportApplications ?? []).map((sup, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-center bg-[#0a0607] p-2 rounded text-xs"
                  >
                    <select
                      value={sup.coinIndex !== undefined ? String(sup.coinIndex) : 'all'}
                      onChange={(e) => {
                        const val = e.target.value;
                        const existing = skill.effects.supportApplications ?? [];
                        const nextSup = existing.map((s, i) =>
                          i === idx ? { ...s, coinIndex: val === 'all' ? undefined : Number(val) } : s
                        );
                        updateFn({ effects: { ...skill.effects, supportApplications: nextSup } });
                      }}
                      className="sm:col-span-2 px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#facc15] font-medium"
                    >
                      {Array.from({ length: skill.coinCount }).map((_, cIdx) => (
                        <option key={cIdx} value={String(cIdx)}>
                          C{cIdx + 1}
                        </option>
                      ))}
                      <option value="all">All</option>
                    </select>

                    <select
                      value={sup.target}
                      onChange={(e) => {
                        const existing = skill.effects.supportApplications ?? [];
                        const nextSup = existing.map((s, i) =>
                          i === idx ? { ...s, target: e.target.value as 'self' | 'target' } : s
                        );
                        updateFn({ effects: { ...skill.effects, supportApplications: nextSup } });
                      }}
                      className="sm:col-span-3 px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                    >
                      <option value="self">Self</option>
                      <option value="target">Target</option>
                    </select>

                    <select
                      value={sup.kind}
                      onChange={(e) => {
                        const existing = skill.effects.supportApplications ?? [];
                        const nextSup = existing.map((s, i) =>
                          i === idx ? { ...s, kind: e.target.value as SupportEffectKind } : s
                        );
                        updateFn({ effects: { ...skill.effects, supportApplications: nextSup } });
                      }}
                      className="sm:col-span-4 px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                    >
                      <option value="heal_hp">Heal HP</option>
                      <option value="gain_sp">SP Increase</option>
                      <option value="gain_shield">Gain Shield</option>
                    </select>

                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min={1}
                        value={sup.amount}
                        onChange={(e) => {
                          const existing = skill.effects.supportApplications ?? [];
                          const nextSup = existing.map((s, i) =>
                            i === idx ? { ...s, amount: Number(e.target.value) } : s
                          );
                          updateFn({ effects: { ...skill.effects, supportApplications: nextSup } });
                        }}
                        className="w-full px-1.5 py-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const existing = skill.effects.supportApplications ?? [];
                        const nextSup = existing.filter((_, i) => i !== idx);
                        updateFn({ effects: { ...skill.effects, supportApplications: nextSup } });
                      }}
                      className="col-span-2 sm:col-span-1 min-h-[36px] sm:min-h-0 flex items-center justify-center text-[#cbb5a2] hover:text-[#fca5a5]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Status Conditionals */}
          <div className="pt-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#facc15]">
                Status Conditionals ({skill.conditionals.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  const newCond: SkillConditional = {
                    id: `cond_${Date.now().toString(36)}`,
                    subject: 'target',
                    status: 'burn',
                    metric: 'potency',
                    threshold: 4,
                    rewardType: 'bonus_coin_power',
                    rewardValue: 1,
                    rewardStatus: 'burn',
                    rewardStatusMetric: 'potency',
                    consumeAmount: 0,
                  };
                  updateFn({ conditionals: [...skill.conditionals, newCond] });
                }}
                className="px-2.5 py-1 rounded text-xs font-medium bg-[#290e13] hover:bg-[#38131a] text-[#fef08a] inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Add Conditional
              </button>
            </div>

            {skill.conditionals.length === 0 ? (
              <div className="text-xs text-[#a88b7f]">
                No conditionals set.
              </div>
            ) : (
              <div className="space-y-2.5">
                {skill.conditionals.map((cond, idx) => (
                  <div
                    key={cond.id}
                    className="p-2.5 rounded bg-[#0a0607] space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#facc15]">
                        Condition {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextConds = skill.conditionals.filter((_, i) => i !== idx);
                          updateFn({ conditionals: nextConds });
                        }}
                        className="text-[#cbb5a2] hover:text-[#fca5a5]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <select
                        value={cond.trigger ?? 'status_threshold'}
                        onChange={(e) => {
                          const nextTrig = e.target.value as ConditionalTrigger;
                          const nextConds = skill.conditionals.map((c, i) =>
                            i === idx
                              ? {
                                  ...c,
                                  trigger: nextTrig,
                                  threshold: nextTrig === 'status_threshold' ? Math.max(1, cond.threshold || 4) : 0,
                                }
                              : c
                          );
                          updateFn({ conditionals: nextConds });
                        }}
                        className="px-2 py-1.5 sm:px-1.5 sm:py-1 rounded bg-[#220b0f] text-[#facc15] font-medium"
                      >
                        {CONDITIONAL_TRIGGER_LABELS.map((tr) => (
                          <option key={tr.id} value={tr.id}>
                            {tr.label}
                          </option>
                        ))}
                      </select>

                      <div className="grid grid-cols-4 gap-1">
                        <select
                          value={cond.subject}
                          onChange={(e) => {
                            const nextConds = skill.conditionals.map((c, i) =>
                              i === idx ? { ...c, subject: e.target.value as ConditionalSubject } : c
                            );
                            updateFn({ conditionals: nextConds });
                          }}
                          className="px-1.5 py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                        >
                          <option value="target">Target</option>
                          <option value="self">Self</option>
                        </select>

                        <select
                          value={cond.status}
                          onChange={(e) => {
                            const nextConds = skill.conditionals.map((c, i) =>
                              i === idx ? { ...c, status: e.target.value as StatusKey } : c
                            );
                            updateFn({ conditionals: nextConds });
                          }}
                          className="px-1.5 py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                        >
                          {availableStatuses.map((st) => (
                            <option key={st} value={st}>
                              {STATUS_META[st]?.label ?? draftConfig.customStatuses?.[st]?.name ?? st}
                            </option>
                          ))}
                        </select>

                        <select
                          value={cond.metric}
                          onChange={(e) => {
                            const nextConds = skill.conditionals.map((c, i) =>
                              i === idx ? { ...c, metric: e.target.value as ConditionalMetric } : c
                            );
                            updateFn({ conditionals: nextConds });
                          }}
                          className="px-1.5 py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                        >
                          <option value="potency">Pot</option>
                          <option value="count">Cnt</option>
                        </select>

                        <input
                          type="number"
                          min={0}
                          value={cond.threshold}
                          onChange={(e) => {
                            const nextConds = skill.conditionals.map((c, i) =>
                              i === idx ? { ...c, threshold: Number(e.target.value) } : c
                            );
                            updateFn({ conditionals: nextConds });
                          }}
                          className="w-full px-1.5 py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-center">
                      <select
                        value={cond.rewardType}
                        onChange={(e) => {
                          const nextConds = skill.conditionals.map((c, i) =>
                            i === idx ? { ...c, rewardType: e.target.value as ConditionalRewardType } : c
                          );
                          updateFn({ conditionals: nextConds });
                        }}
                        className="col-span-2 sm:col-span-5 px-2 py-1.5 sm:px-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                      >
                        {REWARD_LABELS.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>

                      <input
                        type="number"
                        min={1}
                        value={cond.rewardValue}
                        onChange={(e) => {
                          const nextConds = skill.conditionals.map((c, i) =>
                            i === idx ? { ...c, rewardValue: Number(e.target.value) } : c
                          );
                          updateFn({ conditionals: nextConds });
                        }}
                        className="col-span-1 sm:col-span-2 px-2 py-1.5 sm:px-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                      />

                      {(cond.rewardType === 'inflict_status' || cond.rewardType === 'gain_status') && (
                        <select
                          value={cond.rewardStatus ?? 'burn'}
                          onChange={(e) => {
                            const nextConds = skill.conditionals.map((c, i) =>
                              i === idx ? { ...c, rewardStatus: e.target.value as StatusKey } : c
                            );
                            updateFn({ conditionals: nextConds });
                          }}
                          className="col-span-1 sm:col-span-3 px-2 py-1.5 sm:px-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                        >
                          {availableStatuses.map((st) => (
                            <option key={st} value={st}>
                              {STATUS_META[st]?.label ?? draftConfig.customStatuses?.[st]?.name ?? st}
                            </option>
                          ))}
                        </select>
                      )}

                      <div className="col-span-2 sm:col-span-5 flex items-center gap-1 text-[11px] text-[#cbb5a2]">
                        <span>Consume</span>
                        <input
                          type="number"
                          min={0}
                          value={cond.consumeAmount ?? 0}
                          onChange={(e) => {
                            const nextConds = skill.conditionals.map((c, i) =>
                              i === idx ? { ...c, consumeAmount: Number(e.target.value) } : c
                            );
                            updateFn({ conditionals: nextConds });
                          }}
                          className="w-14 sm:w-12 px-2 py-1.5 sm:px-1.5 sm:py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Skill Billboard Customizer (Exact same on both skills & ego_skills) */}
        <div className="lg:col-span-4 rounded bg-[#16080b] p-3.5 space-y-3 lg:max-h-[calc(100vh-132px)] lg:overflow-y-auto">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-[#facc15] flex items-center gap-1.5">
              {isEgoMode ? 'E.G.O Skill Billboard' : 'Skill Billboard'}
            </h3>
            <button
              type="button"
              onClick={() => runTestCoinFlip(skill)}
              className="px-2.5 py-1 rounded text-xs font-semibold bg-[#eab308] text-[#080607] inline-flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" /> Test Flip
            </button>
          </div>

          <div className="p-3 rounded bg-[#0a0607] flex items-center justify-center min-h-[115px]">
            <div className="w-full max-w-[290px]">
              <SkillBillboard
                skill={skill}
                style={draftConfig.billboardStyle}
                activePower={testPower}
                flips={testFlips}
              />
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-[#cbb5a2]">
                Card Color
                <input
                  type="color"
                  value={draftConfig.billboardStyle.backgroundColor}
                  onChange={(e) =>
                    commitConfig({
                      ...draftConfig,
                      billboardStyle: {
                        ...draftConfig.billboardStyle,
                        backgroundColor: e.target.value,
                      },
                    })
                  }
                  className="mt-1 w-full h-8 rounded cursor-pointer bg-transparent"
                />
              </label>
              <label className="block text-[#cbb5a2]">
                Text Color
                <input
                  type="color"
                  value={draftConfig.billboardStyle.textColor}
                  onChange={(e) =>
                    commitConfig({
                      ...draftConfig,
                      billboardStyle: {
                        ...draftConfig.billboardStyle,
                        textColor: e.target.value,
                      },
                    })
                  }
                  className="mt-1 w-full h-9 rounded cursor-pointer bg-transparent"
                />
              </label>
            </div>

            <div>
              <label className="block text-[#cbb5a2] mb-1">Coin Shape</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'circle', label: 'Circle' },
                    { id: 'square', label: 'Square' },
                    { id: 'diamond', label: 'Diamond' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() =>
                      commitConfig({
                        ...draftConfig,
                        billboardStyle: {
                          ...draftConfig.billboardStyle,
                          coinShape: c.id as CoinShape,
                        },
                      })
                    }
                    className={`py-2 rounded font-medium ${
                      draftConfig.billboardStyle.coinShape === c.id
                        ? 'bg-[#eab308] text-[#080607]'
                        : 'bg-[#220b0f] text-[#e8d9cb]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#cbb5a2] mb-1">
                  Scale ({draftConfig.billboardStyle.scale.toFixed(2)}×)
                </label>
                <input
                  type="range"
                  min={0.8}
                  max={1.25}
                  step={0.05}
                  value={draftConfig.billboardStyle.scale}
                  onChange={(e) =>
                    commitConfig({
                      ...draftConfig,
                      billboardStyle: {
                        ...draftConfig.billboardStyle,
                        scale: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-[#eab308]"
                />
              </div>
              <div>
                <label className="block text-[#cbb5a2] mb-1">
                  Glow ({Math.round(draftConfig.billboardStyle.glowIntensity * 100)}%)
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={draftConfig.billboardStyle.glowIntensity}
                  onChange={(e) =>
                    commitConfig({
                      ...draftConfig,
                      billboardStyle: {
                        ...draftConfig.billboardStyle,
                        glowIntensity: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-[#eab308]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              {(
                [
                  { key: 'showFormula', label: 'Show Formula' },
                  { key: 'showAffinityBar', label: 'Affinity Strip' },
                  { key: 'showEffects', label: 'Statuses & Conditionals' },
                ] as const
              ).map((chk) => (
                <label
                  key={chk.key}
                  className="inline-flex items-center gap-2 text-[#e8d9cb] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={draftConfig.billboardStyle[chk.key]}
                    onChange={(e) =>
                      commitConfig({
                        ...draftConfig,
                        billboardStyle: {
                          ...draftConfig.billboardStyle,
                          [chk.key]: e.target.checked,
                        },
                      })
                    }
                    className="accent-[#eab308]"
                  />
                  {chk.label}
                </label>
              ))}
            </div>
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="space-y-3">
      {/* Character Profile Mode Selector */}
      <div className="rounded bg-[#16080b] border border-[#2a1014] px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setProfileMode('normal')}
            className={`px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              profileMode === 'normal'
                ? 'bg-[#eab308] text-[#080607]'
                : 'bg-[#220b0f] text-[#d8c7b8] hover:bg-[#331017]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Normal / Survivor Build
          </button>
          <button
            type="button"
            onClick={() => setProfileMode('juggernaut')}
            className={`px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              profileMode === 'juggernaut'
                ? 'bg-[#991b1b] text-[#fef08a] border border-[#facc15]/70'
                : 'bg-[#220b0f] text-[#d8c7b8] hover:bg-[#331017]'
            }`}
          >
            <Crown className="w-3.5 h-3.5 text-[#facc15]" />
            Juggernaut Build (1vAll)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {profileMode === 'juggernaut' ? (
            <>
              <span className="text-[#fca5a5] font-medium">
                Active automatically whenever you become the Juggernaut ({draftConfig.startingHp.toLocaleString()} HP)
              </span>
              <button
                type="button"
                onClick={handleCopyNormalToJuggernaut}
                className="px-2.5 py-1 rounded bg-[#290e13] hover:bg-[#3b141b] text-[#fef08a] font-medium inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" />
                Copy Normal Build
              </button>
            </>
          ) : (
            <span className="text-[#cbb5a2]">
              Used in Classic FFA and as a Survivor in ONE VS ALL
            </span>
          )}
        </div>
      </div>

      {/* Studio Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 rounded bg-[#16080b] px-3 py-2">
        <div className="flex items-center gap-1 p-1 rounded bg-[#0a0607] overflow-x-auto max-w-full">
          {(
            [
              { id: 'skills', label: 'Skills & Balance' },
              { id: 'ego_skills', label: 'E.G.O Skills & Costs' },
              { id: 'ego_cutscene', label: 'E.G.O Cutscene Theater' },
              { id: 'passives', label: 'Passives Maker' },
              { id: 'sprites', label: 'PNG & Sprite Editor' },
              { id: 'animations', label: 'Keyframe Animations' },
              { id: 'custom_status', label: 'Custom Statuses (AI)' },
              { id: 'skill_media', label: 'Skill Sprites, VFX & SFX' },
              { id: 'conditional_music', label: 'Conditional BGM Rules' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeTab(t.id)}
              className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 sm:py-1 rounded text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === t.id
                  ? 'bg-[#eab308] text-[#080607]'
                  : 'text-[#d8c7b8] hover:text-[#fef08a]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportConfigJson}
            className="min-h-[38px] sm:min-h-0 px-2.5 py-1.5 rounded text-xs font-medium bg-[#290e13] hover:bg-[#38131a] text-[#f5ebd6] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> Export JSON
          </button>
          <label className="min-h-[38px] sm:min-h-0 px-2.5 py-1.5 rounded text-xs font-medium bg-[#290e13] hover:bg-[#38131a] text-[#f5ebd6] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
            <FolderOpen className="w-3.5 h-3.5" /> Import JSON
            <input
              type="file"
              accept="application/json,.json"
              onChange={importConfigJson}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={onBackToArena}
            className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded text-xs font-semibold bg-[#eab308] hover:bg-[#facc15] text-[#080607] whitespace-nowrap shrink-0"
          >
            Return to Arena
          </button>
        </div>
      </div>

      {/* Private Client-Only JSON Preset Bar */}
      <div className="rounded bg-[#120709] px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold text-[#facc15] whitespace-nowrap">
            Your Private JSON Presets
          </span>
          <span className="text-[11px] text-[#cbb5a2]">
            Saved in this browser only &amp; applied solely to your fighter
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            value={presetNameInput}
            onChange={(e) => setPresetNameInput(e.target.value)}
            placeholder="Preset name..."
            maxLength={32}
            className="h-8 px-2.5 rounded bg-[#0a0607] text-xs text-[#f5ebd6] placeholder:text-[#7c6655] focus:outline-none w-36 sm:w-44"
          />
          <button
            type="button"
            onClick={handleSavePreset}
            className="h-8 px-2.5 rounded text-xs font-medium bg-[#290e13] hover:bg-[#38131a] text-[#fef08a] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" /> Save Preset
          </button>
          <button
            type="button"
            onClick={handleResetDefault}
            className="h-8 px-2.5 rounded text-xs font-medium bg-[#1f0a0e] hover:bg-[#2d0e14] text-[#cbb5a2] hover:text-[#f5ebd6] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Default
          </button>
        </div>

        {savedPresets.length > 0 && (
          <div className="w-full flex flex-wrap items-center gap-1.5 pt-1">
            {savedPresets.map((preset) => (
              <div
                key={preset.id}
                className="inline-flex items-center rounded bg-[#220b0f] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => handleLoadPreset(preset)}
                  className="px-2.5 py-1 text-xs font-medium text-[#f5ebd6] hover:bg-[#38131a] hover:text-[#fef08a] transition-colors whitespace-nowrap shrink-0"
                >
                  {preset.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePreset(preset.id)}
                  className="px-1.5 py-1 text-[#cbb5a2] hover:text-[#f87171] hover:bg-[#38131a] transition-colors shrink-0"
                  aria-label={`Delete preset ${preset.name}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* TAB 1: SKILLS & BALANCE */}
      {activeTab === 'skills' && currentSkill && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 sm:gap-3.5 items-start">
          {/* Skill List & Match HP */}
          <div className="lg:col-span-3 rounded bg-[#16080b] p-2.5 sm:p-3.5 space-y-2 sm:space-y-3 lg:max-h-[calc(100vh-132px)] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
              <h3 className="text-xs font-semibold text-[#facc15]">
                Skills ({skillIds.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleAddSkill('attack')}
                  className="px-2 py-1 rounded text-[11px] font-semibold bg-[#eab308] text-[#080607] inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Skill
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSkill('guard')}
                  className="px-1.5 py-1 rounded text-[10px] font-semibold bg-[#0c4a6e] text-[#7dd3fc]"
                  title="New Defense Guard Skill"
                >
                  +Guard
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSkill('clashable_guard')}
                  className="px-1.5 py-1 rounded text-[10px] font-semibold bg-[#164e63] text-[#67e8f9] ring-1 ring-[#22d3ee]/30"
                  title="New Clashable Guard (Clash Win = Shield Only, 0 Dmg)"
                >
                  +Clash Guard
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSkill('evade')}
                  className="px-1.5 py-1 rounded text-[10px] font-semibold bg-[#064e3b] text-[#6ee7b7]"
                  title="New Defense Evade Skill"
                >
                  +Evade
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSkill('counter')}
                  className="px-1.5 py-1 rounded text-[10px] font-semibold bg-[#7c2d12] text-[#fdba74]"
                  title="New Defense Counter Skill"
                >
                  +Counter
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSkill('clashable_counter')}
                  className="px-1.5 py-1 rounded text-[10px] font-semibold bg-[#78350f] text-[#fde68a] ring-1 ring-[#f59e0b]/30"
                  title="New Clashable Counter (Clashes & Deals Normal Attack Damage)"
                >
                  +Clash Counter
                </button>
              </div>
            </div>

            <div className="flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0 lg:space-y-1 lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-1">
              {skillIds.map((id) => {
                const sk = draftConfig.skills[id];
                const sin = SIN_COLORS[sk.affinity];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSelectedSkillId(id);
                      setTestFlips(undefined);
                      setTestPower(undefined);
                    }}
                    className={`shrink-0 lg:shrink lg:w-full text-left px-2.5 py-1.5 rounded text-xs transition-colors flex items-center justify-between gap-2 ${
                      selectedSkillId === id
                        ? 'bg-[#3b1219] text-[#fef08a]'
                        : 'bg-[#220b0f] text-[#e8d9cb] hover:bg-[#2c0e14]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: sin.primary }}
                      />
                      <span className="truncate font-medium">{sk.name}</span>
                    </div>
                    <span className="font-mono-tabular text-[11px] opacity-75 shrink-0">
                      {sk.basePower}
                      {sk.coinPower >= 0 ? `+${sk.coinPower}` : sk.coinPower}×{sk.coinCount}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="pt-1 sm:pt-2 space-y-1 text-xs shrink-0">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[#cbb5a2]">
                  {profileMode === 'juggernaut'
                    ? 'Juggernaut HP (max 5000)'
                    : `Match Starting HP${!isHost ? ' · Host only' : ''}`}
                </label>
                <input
                  type="number"
                  min={profileMode === 'juggernaut' ? 100 : 60}
                  max={5000}
                  step={profileMode === 'juggernaut' ? 50 : 10}
                  disabled={profileMode !== 'juggernaut' && !isHost}
                  value={draftConfig.startingHp}
                  onChange={(e) =>
                    commitConfig({
                      ...draftConfig,
                      startingHp: Number(e.target.value),
                    })
                  }
                  className="w-20 px-2 py-0.5 rounded bg-[#0a0607] text-right text-xs font-mono-tabular text-[#facc15] focus:outline-none disabled:opacity-45 disabled:cursor-not-allowed"
                />
              </div>
              <input
                type="range"
                min={profileMode === 'juggernaut' ? 100 : 60}
                max={5000}
                step={profileMode === 'juggernaut' ? 50 : 10}
                disabled={profileMode !== 'juggernaut' && !isHost}
                value={draftConfig.startingHp}
                onChange={(e) =>
                  commitConfig({
                    ...draftConfig,
                    startingHp: Number(e.target.value),
                  })
                }
                className="w-full accent-[#eab308] disabled:opacity-45 disabled:cursor-not-allowed"
              />
              <div className="pt-2 space-y-1.5 border-t border-[#2c1116]">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[#facc15] font-semibold">
                    Your Resistances
                  </span>
                  <select
                    value=""
                    onChange={(e) => {
                      const preset = RESISTANCE_PRESETS.find(
                        (p) => p.id === e.target.value
                      );
                      if (!preset) return;
                      commitConfig({
                        ...draftConfig,
                        playerResistances: { ...preset.resistances },
                      });
                    }}
                    className="px-1.5 py-0.5 rounded bg-[#0a0607] text-[10px] text-[#e8d9cb] focus:outline-none"
                    title="Apply a balanced resistance spread"
                  >
                    <option value="" disabled>
                      Presets...
                    </option>
                    {RESISTANCE_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-1">
                  {(['slash', 'pierce', 'blunt'] as const).map((atkType) => {
                    const currentRes =
                      draftConfig.playerResistances ?? DEFAULT_RESISTANCES;
                    const val = currentRes[atkType] ?? 1;
                    return (
                      <label key={atkType} className="block text-[10px] text-[#cbb5a2]">
                        <span className="capitalize block mb-0.5">{atkType}</span>
                        <select
                          value={String(val)}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            const balanced = clampResistancesToBalance(
                              {
                                ...currentRes,
                                [atkType]: nextVal,
                              },
                              atkType
                            );
                            commitConfig({
                              ...draftConfig,
                              playerResistances: balanced,
                            });
                          }}
                          className={`w-full px-1 py-1 rounded bg-[#0a0607] font-mono-tabular text-[11px] focus:outline-none ${
                            val >= 1.5
                              ? 'text-[#f87171]'
                              : val <= 0.75
                                ? 'text-[#38bdf8]'
                                : 'text-[#f5ebd6]'
                          }`}
                        >
                          <option value="0.5">0.5x</option>
                          <option value="0.75">0.75x</option>
                          <option value="1">1x</option>
                          <option value="1.5">1.5x</option>
                          <option value="2">2x</option>
                        </select>
                      </label>
                    );
                  })}
                </div>
                <div className="text-[10px] text-[#a88b7f] leading-tight">
                  Balanced sum ≥ 3.0x (0.5x Resist raises another to Weak)
                </div>
              </div>

              <div className="pt-2 space-y-1 border-t border-[#2c1116]">
                <div className="flex items-center justify-between">
                  <span className="text-[#facc15] font-semibold">
                    Active Passives ({(draftConfig.passives ?? []).filter((p) => p.enabled !== false).length})
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeTab('passives')}
                    className="text-[10px] text-[#fde68a] underline hover:text-white"
                  >
                    Manage Passives
                  </button>
                </div>
                {(draftConfig.passives ?? []).filter((p) => p.enabled !== false).length === 0 ? (
                  <div className="text-[10px] text-[#a88b7f]">
                    None active. Open Passives Maker to add passives.
                  </div>
                ) : (
                  <div className="space-y-1 max-h-24 overflow-y-auto pr-0.5">
                    {(draftConfig.passives ?? [])
                      .filter((p) => p.enabled !== false)
                      .map((p) => (
                        <div
                          key={p.id}
                          className="rounded bg-[#0a0607] px-2 py-1 text-[10px] text-[#e8d9cb]"
                          title={p.description}
                        >
                          <div className="font-semibold text-[#fef08a] truncate">{p.name}</div>
                          <div className="font-mono-tabular text-[#34d399] truncate">
                            {formatPassiveEffectSummary(p, draftConfig.customStatuses)}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Form and Billboard for normal skill */}
          {renderSkillForm(
            currentSkill,
            updateCurrentSkill,
            () => handleDeleteSkill(currentSkill.id),
            skillIds.length <= 1,
            false
          )}
        </div>
      )}

      {/* TAB: E.G.O SKILLS & COSTS (Exact same as Skills & Balance + Sin Affinity Resource Requirements & Consumption) */}
      {activeTab === 'ego_skills' && (
        egoSkillIds.length === 0 || !currentEgo ? (
          <div className="rounded bg-[#16080b] p-8 border border-[#2a1016] text-center space-y-4 max-w-lg mx-auto my-12">
            <Flame className="w-12 h-12 text-amber-400 mx-auto" />
            <h3 className="text-base font-bold text-[#facc15]">No E.G.O Skills Configured</h3>
            <p className="text-xs text-[#cbb5a2]">
              Preset E.G.O skills have been removed. Click below to craft a completely custom awakened E.G.O skill with personalized Sin Affinity resource requirements, coin mechanics, and victory cutscenes.
            </p>
            <button
              type="button"
              onClick={handleAddEgoSkill}
              className="px-4 py-2 rounded text-xs font-bold bg-[#eab308] text-[#080607] hover:bg-[#facc15] inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Create Custom E.G.O
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 sm:gap-3.5 items-start">
            {/* E.G.O Skill List & Management */}
            <div className="lg:col-span-3 rounded bg-[#16080b] p-2.5 sm:p-3.5 space-y-2 sm:space-y-3 lg:max-h-[calc(100vh-132px)] flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                <h3 className="text-xs font-semibold text-[#facc15] flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-400" /> E.G.O Skills ({egoSkillIds.length})
                </h3>
                <button
                  type="button"
                  onClick={handleAddEgoSkill}
                  className="px-2 py-1 rounded text-[11px] font-semibold bg-[#eab308] text-[#080607] inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> E.G.O
                </button>
              </div>

              {/* Remove Legacy Presets Button if existing from previous sessions */}
              {Boolean(egoSkillsMap['ego_crimson_chains'] || egoSkillsMap['ego_bodhisattva']) && (
                <button
                  type="button"
                  onClick={() => {
                    const filtered: Record<string, Skill> = {};
                    for (const [k, v] of Object.entries(egoSkillsMap)) {
                      if (k !== 'ego_crimson_chains' && k !== 'ego_bodhisattva') {
                        filtered[k] = v;
                      }
                    }
                    if (Object.keys(filtered).length === 0) {
                      const blank = createBlankEgoSkill('ego_custom_1', 'Custom E.G.O', 'wrath');
                      filtered[blank.id] = blank;
                    }
                    commitConfig({ ...draftConfig, egoSkills: filtered });
                    setSelectedEgoSkillId(Object.keys(filtered)[0] ?? '');
                  }}
                  className="w-full py-1 rounded text-[10px] font-semibold bg-[#450a0a] hover:bg-[#7f1d1d] text-[#fca5a5] border border-[#b91c1c]/40 transition-colors"
                  title="Remove pre-baked preset E.G.O skills"
                >
                  Remove Legacy Presets
                </button>
              )}

              <div className="flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0 lg:space-y-1 lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-1">
                {egoSkillIds.map((id) => {
                  const sk = egoSkillsMap[id];
                  const sin = SIN_COLORS[sk.affinity];
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setSelectedEgoSkillId(id);
                        setTestFlips(undefined);
                        setTestPower(undefined);
                      }}
                      className={`shrink-0 lg:shrink lg:w-full text-left px-2.5 py-1.5 rounded text-xs transition-colors flex items-center justify-between gap-2 ${
                        selectedEgoSkillId === id
                          ? 'bg-[#3b1219] text-[#fef08a]'
                          : 'bg-[#220b0f] text-[#e8d9cb] hover:bg-[#2c0e14]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: sin.primary }}
                        />
                        <span className="truncate font-medium">{sk.name}</span>
                      </div>
                      <span className="font-mono-tabular text-[11px] opacity-75 shrink-0">
                        {sk.basePower}+{sk.coinPower}×{sk.coinCount}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Quick Sin Resource Requirements & Consumption Summary */}
              <div className="bg-[#0a0607] p-2.5 rounded border border-[#2a1016] space-y-2">
                <span className="block text-[10px] font-bold text-[#facc15] uppercase tracking-wider">
                  Sin Affinity Requirements &amp; Consumption
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['wrath', 'lust', 'sloth', 'gluttony', 'gloom', 'pride', 'envy'] as const).map((aff) => {
                    const cost = currentEgo.egoCost?.[aff] ?? 0;
                    if (cost <= 0) return null;
                    const sinColor = SIN_COLORS[aff];
                    return (
                      <div key={aff} className="bg-[#16080b] p-1 rounded text-center border border-[#3b1219]">
                        <span className="block text-[9px] text-[#cbb5a2] capitalize">{aff}</span>
                        <span className="text-xs font-mono font-bold text-[#fef08a]">{cost}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Form and Billboard for E.G.O skill (EXACT SAME with additional Sin Resource Costs) */}
            {renderSkillForm(
              currentEgo,
              updateCurrentEgo,
              () => handleDeleteEgoSkill(currentEgo.id),
              false,
              true
            )}
          </div>
        )
      )}

      {/* TAB: E.G.O CUTSCENE THEATER (Exact same as Keyframe Animations tab + Customizable Backdrop & Floor + Add VFX) */}
      {activeTab === 'ego_cutscene' && (
        egoSkillIds.length === 0 || !currentEgo ? (
          <div className="rounded bg-[#16080b] p-8 border border-[#2a1016] text-center space-y-4 max-w-lg mx-auto my-12">
            <Sparkles className="w-12 h-12 text-amber-400 mx-auto" />
            <h3 className="text-base font-bold text-[#facc15]">No E.G.O Skills Available</h3>
            <p className="text-xs text-[#cbb5a2]">
              Create an E.G.O skill in the E.G.O Skills &amp; Costs tab to customize its victory cutscene backdrop, floor plane, and animations.
            </p>
            <button
              type="button"
              onClick={handleAddEgoSkill}
              className="px-4 py-2 rounded text-xs font-bold bg-[#eab308] text-[#080607] hover:bg-[#facc15] inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Create Custom E.G.O
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="bg-[#16080b] p-3.5 rounded border border-[#2a1016] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#facc15] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  E.G.O Cutscene Theater (Customizable Backdrop &amp; Keyframe Animations)
                </h2>
                <p className="text-xs text-[#cbb5a2]">
                  Customize the 2.5D cutscene backdrop, atmospheric lighting, floor perspective, and VFX for <span className="text-[#fef08a] font-semibold">{currentEgo.name}</span>.
                </p>
              </div>

              {/* E.G.O Skill Selector Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {egoSkillIds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedEgoSkillId(id)}
                    className={`px-2.5 py-1 rounded text-xs font-bold transition-colors whitespace-nowrap ${
                      selectedEgoSkillId === id
                        ? 'bg-[#eab308] text-[#080607]'
                        : 'bg-[#220b0f] text-[#d8c7b8] hover:text-[#fef08a]'
                    }`}
                  >
                    {egoSkillsMap[id]?.name ?? id}
                  </button>
                ))}
              </div>
            </div>

            {/* Comprehensive Customizable Backdrop, Floor & VFX Studio */}
            <div className="bg-[#16080b] p-4 rounded border border-[#2a1016] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2a1016] pb-2">
                <h3 className="text-xs font-bold text-[#facc15] uppercase tracking-wide flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Cutscene Stage &amp; Backdrop Customizer: {currentEgo.name}
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCutscenePreviewFlash(true);
                      setTimeout(() => setCutscenePreviewFlash(false), 900);
                    }}
                    className="px-2.5 py-1 rounded text-xs font-semibold bg-[#3b1219] hover:bg-[#4f1922] text-[#fef08a] border border-[#facc15]/30 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Play className="w-3 h-3 text-[#facc15]" /> Test Backdrop Flash
                  </button>
                </div>
              </div>

              {/* Live Cutscene Stage Preview */}
              <div
                className="relative rounded overflow-hidden bg-[#0a0507] h-48 sm:h-64 border border-[#3b1219] flex items-center justify-center select-none"
                style={{ perspective: '1000px' }}
              >
                {/* Backdrop Layer */}
                {currentEgo.egoCutscene?.backdropUrl ? (
                  <img
                    src={currentEgo.egoCutscene.backdropUrl}
                    alt="Custom E.G.O backdrop"
                    className="absolute inset-0 w-full h-full object-cover transition-all duration-200"
                    style={{
                      opacity: currentEgo.egoCutscene?.backdropOpacity ?? 0.8,
                      filter: `blur(${currentEgo.egoCutscene?.backdropBlur ?? 0}px) brightness(${currentEgo.egoCutscene?.backdropBrightness ?? 1})`,
                    }}
                  />
                ) : (
                  <div
                    className="absolute inset-0 transition-all duration-200"
                    style={{
                      background:
                        currentEgo.egoCutscene?.backdropStyle ||
                        `radial-gradient(circle at 50% 40%, ${SIN_COLORS[currentEgo.affinity]?.primary || '#ef4444'}44 0%, #17060b 60%, #060304 100%)`,
                      opacity: currentEgo.egoCutscene?.backdropOpacity ?? 0.8,
                      filter: `blur(${currentEgo.egoCutscene?.backdropBlur ?? 0}px) brightness(${currentEgo.egoCutscene?.backdropBrightness ?? 1})`,
                    }}
                  />
                )}

                {/* Atmospheric Color Tint Overlay */}
                {currentEgo.egoCutscene?.backdropTint && (
                  <div
                    className="absolute inset-0 pointer-events-none transition-all duration-200"
                    style={{
                      backgroundColor: currentEgo.egoCutscene.backdropTint,
                      opacity: currentEgo.egoCutscene.backdropTintOpacity ?? 0.45,
                      mixBlendMode: 'color',
                    }}
                  />
                )}

                {/* Dark Vignette Overlay */}
                <div className="absolute inset-0 bg-gradient-to-b from-[#080607]/60 via-transparent to-[#080607]/85 pointer-events-none" />

                {/* 2.5D Tilted Floor Plane */}
                <div
                  className="pointer-events-none absolute inset-x-[-20%] bottom-[-35%] h-[75%] origin-bottom"
                  style={{
                    transform: 'rotateX(62deg)',
                    transformStyle: 'preserve-3d',
                  }}
                >
                  {currentEgo.egoCutscene?.floorUrl ? (
                    <img
                      src={currentEgo.egoCutscene.floorUrl}
                      alt="Custom floor"
                      className="w-full h-full object-cover"
                      style={{ opacity: currentEgo.egoCutscene?.floorOpacity ?? 0.8 }}
                    />
                  ) : (
                    <div
                      className="w-full h-full arena-floor-grid bg-gradient-to-t from-[#1f0a0e]/80 via-[#120608]/55 to-transparent"
                      style={{ opacity: currentEgo.egoCutscene?.floorOpacity ?? 0.7 }}
                    />
                  )}
                </div>

                {/* Simulated Fighter Sprites & VFX */}
                <div className="relative z-10 flex items-center justify-center gap-16 pointer-events-none">
                  {/* Attacker (Winner) */}
                  <div
                    className={`flex flex-col items-center transition-transform duration-300 ${
                      cutscenePreviewFlash ? 'scale-110 -translate-y-2' : ''
                    }`}
                  >
                    <div
                      className="w-16 h-20 rounded bg-[#2a0e14] border border-[#facc15]/50 flex items-center justify-center overflow-hidden shadow-lg shadow-[#facc15]/20"
                      style={{
                        transform: `scale(${currentEgo.egoCutscene?.attackerSprite?.scale ?? 1.15}) ${
                          currentEgo.egoCutscene?.attackerSprite?.flipX ? 'scaleX(-1)' : ''
                        }`,
                      }}
                    >
                      {currentEgo.egoCutscene?.attackerSprite?.customImageUrl || draftSprite?.customImageUrl ? (
                        <img
                          src={currentEgo.egoCutscene?.attackerSprite?.customImageUrl || draftSprite?.customImageUrl}
                          alt="Attacker preview"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <Flame className="w-8 h-8 text-[#facc15]" />
                      )}
                    </div>
                    <span className="text-[10px] font-bold text-[#fef08a] mt-1 bg-[#0a0607]/80 px-1.5 py-0.5 rounded">
                      Attacker
                    </span>
                  </div>

                  {/* VFX Impact Overlay */}
                  {currentEgo.egoCutscene?.vfx?.customImageUrl && (
                    <div
                      className={`absolute pointer-events-none transition-all duration-200 ${
                        cutscenePreviewFlash ? 'scale-125 opacity-100' : 'opacity-85'
                      }`}
                      style={{
                        transform: `scale(${currentEgo.egoCutscene?.vfx?.scale ?? 1.25}) ${
                          currentEgo.egoCutscene?.vfx?.flipX ? 'scaleX(-1)' : ''
                        }`,
                      }}
                    >
                      <img
                        src={currentEgo.egoCutscene?.vfx?.customImageUrl}
                        alt="E.G.O VFX"
                        className="max-h-24 max-w-28 object-contain"
                      />
                    </div>
                  )}

                  {/* Target (Loser) */}
                  <div className="flex flex-col items-center opacity-70">
                    <div
                      className={`w-14 h-18 rounded bg-[#16080b] border border-[#f87171]/40 flex items-center justify-center overflow-hidden transition-transform duration-200 ${
                        cutscenePreviewFlash ? 'translate-x-3 rotate-6' : ''
                      }`}
                      style={{
                        transform: `scale(${currentEgo.egoCutscene?.targetSprite?.scale ?? 1}) ${
                          currentEgo.egoCutscene?.targetSprite?.flipX ? 'scaleX(-1)' : ''
                        }`,
                      }}
                    >
                      <span className="text-xs text-[#fca5a5] font-bold">Target</span>
                    </div>
                    <span className="text-[10px] text-[#fca5a5] mt-1 bg-[#0a0607]/80 px-1.5 py-0.5 rounded">
                      Defeated
                    </span>
                  </div>
                </div>

                {/* Flash effect on preview test */}
                {cutscenePreviewFlash && (
                  <div className="absolute inset-0 bg-white/35 pointer-events-none animate-pulse" />
                )}

                {/* Cutscene Title Overlay in Preview */}
                <div className="absolute top-2 left-3 right-3 flex items-center justify-between text-[11px] font-bold text-[#fef08a] bg-[#080607]/75 backdrop-blur px-2.5 py-1 rounded border border-[#3b1219] pointer-events-none">
                  <span>E.G.O AWAKENING · {currentEgo.name}</span>
                  <span className="text-[10px] text-[#cbb5a2] capitalize">{currentEgo.affinity} Affinity</span>
                </div>
              </div>

              {/* Customizer Controls Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pt-2">
                {/* Panel 1: Backdrop Image & URL */}
                <div className="bg-[#0a0607] p-3 rounded border border-[#3b1219] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#facc15] flex items-center gap-1.5">
                      <ImagePlus className="w-3.5 h-3.5 text-amber-400" /> Custom Backdrop Image
                    </label>
                    {currentEgo.egoCutscene?.backdropUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          const nextCutscene = {
                            ...(currentEgo.egoCutscene || {}),
                            backdropUrl: undefined,
                            backdropName: undefined,
                          };
                          updateCurrentEgo({ egoCutscene: nextCutscene });
                        }}
                        className="text-[11px] text-[#fca5a5] hover:text-[#fecaca] underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        const nextCutscene = {
                          ...(currentEgo.egoCutscene || {}),
                          backdropUrl: reader.result as string,
                          backdropName: file.name,
                        };
                        updateCurrentEgo({ egoCutscene: nextCutscene });
                      };
                      reader.readAsDataURL(file);
                    }}
                    className="w-full text-xs text-[#cbb5a2] file:mr-2 file:py-1 file:px-2.5 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-[#eab308] file:text-[#080607] hover:file:bg-[#facc15] cursor-pointer"
                  />

                  {/* Backdrop URL Input */}
                  <div className="space-y-1">
                    <span className="text-[10px] text-[#cbb5a2]">Or Paste Image URL</span>
                    <input
                      type="url"
                      placeholder="https://example.com/backdrop.png"
                      value={currentEgo.egoCutscene?.backdropUrl && !currentEgo.egoCutscene.backdropUrl.startsWith('data:') ? currentEgo.egoCutscene.backdropUrl : ''}
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        const nextCutscene = {
                          ...(currentEgo.egoCutscene || {}),
                          backdropUrl: val || undefined,
                          backdropName: val ? 'Custom URL' : undefined,
                        };
                        updateCurrentEgo({ egoCutscene: nextCutscene });
                      }}
                      className="w-full px-2 py-1 rounded bg-[#16080b] text-xs text-[#f5ebd6] border border-[#2a1016] placeholder:text-[#5c4a3f] focus:outline-none focus:border-[#eab308]"
                    />
                  </div>

                  {/* Atmospheric Theme Presets when no image */}
                  <div className="space-y-1 pt-1">
                    <span className="text-[10px] text-[#cbb5a2]">Atmospheric Themes</span>
                    <div className="grid grid-cols-2 gap-1 max-h-24 overflow-y-auto pr-0.5">
                      {BACKDROP_ATMOSPHERES.map((atm) => {
                        const isSelected = (currentEgo.egoCutscene?.backdropStyle ?? '') === atm.style;
                        return (
                          <button
                            key={atm.id}
                            type="button"
                            onClick={() => {
                              const nextCutscene = {
                                ...(currentEgo.egoCutscene || {}),
                                backdropStyle: atm.style || undefined,
                              };
                              updateCurrentEgo({ egoCutscene: nextCutscene });
                            }}
                            className={`px-2 py-1 rounded text-[10px] font-medium text-left truncate flex items-center gap-1.5 transition-colors ${
                              isSelected
                                ? 'bg-[#3b1219] text-[#fef08a] ring-1 ring-[#eab308]'
                                : 'bg-[#16080b] text-[#cbb5a2] hover:bg-[#220b0f] hover:text-[#f5ebd6]'
                            }`}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: atm.color || '#eab308' }}
                            />
                            <span className="truncate">{atm.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Panel 2: Visual Sliders (Opacity, Blur, Brightness, Tint) */}
                <div className="bg-[#0a0607] p-3 rounded border border-[#3b1219] space-y-2.5">
                  <label className="text-xs font-semibold text-[#facc15] flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-amber-400" /> Backdrop Visual Tuning
                  </label>

                  {/* Opacity */}
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[11px] text-[#cbb5a2]">
                      <span>Backdrop Opacity</span>
                      <span className="font-mono text-[#fef08a]">
                        {Math.round((currentEgo.egoCutscene?.backdropOpacity ?? 0.8) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={currentEgo.egoCutscene?.backdropOpacity ?? 0.8}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateCurrentEgo({
                          egoCutscene: {
                            ...(currentEgo.egoCutscene || {}),
                            backdropOpacity: val,
                          },
                        });
                      }}
                      className="w-full accent-[#eab308]"
                    />
                  </div>

                  {/* Atmospheric Blur */}
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[11px] text-[#cbb5a2]">
                      <span>Depth Blur</span>
                      <span className="font-mono text-[#fef08a]">
                        {currentEgo.egoCutscene?.backdropBlur ?? 0}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={16}
                      step={1}
                      value={currentEgo.egoCutscene?.backdropBlur ?? 0}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        updateCurrentEgo({
                          egoCutscene: {
                            ...(currentEgo.egoCutscene || {}),
                            backdropBlur: val,
                          },
                        });
                      }}
                      className="w-full accent-[#eab308]"
                    />
                  </div>

                  {/* Brightness */}
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[11px] text-[#cbb5a2]">
                      <span>Backdrop Brightness</span>
                      <span className="font-mono text-[#fef08a]">
                        {Math.round((currentEgo.egoCutscene?.backdropBrightness ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={1.5}
                      step={0.05}
                      value={currentEgo.egoCutscene?.backdropBrightness ?? 1}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateCurrentEgo({
                          egoCutscene: {
                            ...(currentEgo.egoCutscene || {}),
                            backdropBrightness: val,
                          },
                        });
                      }}
                      className="w-full accent-[#eab308]"
                    />
                  </div>

                  {/* Color Tint & Intensity */}
                  <div className="space-y-1 pt-1 border-t border-[#2a1016]">
                    <div className="flex items-center justify-between text-[11px] text-[#cbb5a2]">
                      <span>Atmospheric Tint</span>
                      {currentEgo.egoCutscene?.backdropTint && (
                        <button
                          type="button"
                          onClick={() => {
                            updateCurrentEgo({
                              egoCutscene: {
                                ...(currentEgo.egoCutscene || {}),
                                backdropTint: undefined,
                              },
                            });
                          }}
                          className="text-[10px] text-[#fca5a5] hover:text-[#fecaca]"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {(['wrath', 'lust', 'sloth', 'gluttony', 'gloom', 'pride', 'envy'] as const).map((aff) => {
                        const colorHex = SIN_COLORS[aff].primary;
                        const isTint = currentEgo.egoCutscene?.backdropTint === colorHex;
                        return (
                          <button
                            key={aff}
                            type="button"
                            onClick={() => {
                              updateCurrentEgo({
                                egoCutscene: {
                                  ...(currentEgo.egoCutscene || {}),
                                  backdropTint: isTint ? undefined : colorHex,
                                },
                              });
                            }}
                            className={`w-5 h-5 rounded-full border transition-transform ${
                              isTint ? 'scale-125 border-white ring-2 ring-amber-400' : 'border-transparent hover:scale-110'
                            }`}
                            style={{ backgroundColor: colorHex }}
                            title={`Tint with ${aff}`}
                          />
                        );
                      })}
                      <input
                        type="color"
                        value={currentEgo.egoCutscene?.backdropTint || '#ef4444'}
                        onChange={(e) => {
                          updateCurrentEgo({
                            egoCutscene: {
                              ...(currentEgo.egoCutscene || {}),
                              backdropTint: e.target.value,
                            },
                          });
                        }}
                        className="w-6 h-6 rounded cursor-pointer border border-[#3b1219] bg-transparent"
                        title="Pick custom tint color"
                      />
                    </div>

                    {currentEgo.egoCutscene?.backdropTint && (
                      <div className="space-y-0.5 pt-1">
                        <div className="flex justify-between text-[10px] text-[#cbb5a2]">
                          <span>Tint Strength</span>
                          <span className="font-mono text-[#fef08a]">
                            {Math.round((currentEgo.egoCutscene?.backdropTintOpacity ?? 0.45) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={0.9}
                          step={0.05}
                          value={currentEgo.egoCutscene?.backdropTintOpacity ?? 0.45}
                          onChange={(e) => {
                            updateCurrentEgo({
                              egoCutscene: {
                                ...(currentEgo.egoCutscene || {}),
                                backdropTintOpacity: parseFloat(e.target.value),
                              },
                            });
                          }}
                          className="w-full accent-[#eab308]"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Panel 3: 2.5D Floor & VFX Overlay */}
                <div className="bg-[#0a0607] p-3 rounded border border-[#3b1219] space-y-3">
                  {/* Floor Controls */}
                  <div className="space-y-1.5 border-b border-[#2a1016] pb-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-[#facc15] flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-amber-400" /> 2.5D Cutscene Floor
                      </label>
                      {currentEgo.egoCutscene?.floorUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            updateCurrentEgo({
                              egoCutscene: {
                                ...(currentEgo.egoCutscene || {}),
                                floorUrl: undefined,
                                floorName: undefined,
                              },
                            });
                          }}
                          className="text-[11px] text-[#fca5a5] hover:text-[#fecaca] underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          updateCurrentEgo({
                            egoCutscene: {
                              ...(currentEgo.egoCutscene || {}),
                              floorUrl: reader.result as string,
                              floorName: file.name,
                            },
                          });
                        };
                        reader.readAsDataURL(file);
                      }}
                      className="w-full text-xs text-[#cbb5a2] file:mr-2 file:py-0.5 file:px-2 file:rounded file:border-0 file:text-[11px] file:font-semibold file:bg-[#eab308] file:text-[#080607] hover:file:bg-[#facc15] cursor-pointer"
                    />

                    <div className="space-y-0.5 pt-1">
                      <div className="flex justify-between text-[11px] text-[#cbb5a2]">
                        <span>Floor Opacity</span>
                        <span className="font-mono text-[#fef08a]">
                          {Math.round((currentEgo.egoCutscene?.floorOpacity ?? 0.8) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={1}
                        step={0.05}
                        value={currentEgo.egoCutscene?.floorOpacity ?? 0.8}
                        onChange={(e) => {
                          updateCurrentEgo({
                            egoCutscene: {
                              ...(currentEgo.egoCutscene || {}),
                              floorOpacity: parseFloat(e.target.value),
                            },
                          });
                        }}
                        className="w-full accent-[#eab308]"
                      />
                    </div>
                  </div>

                  {/* VFX Controls */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-[#facc15] flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" /> VFX Overlay (PNG/GIF)
                      </label>
                      {currentEgo.egoCutscene?.vfx?.customImageUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            updateCurrentEgo({
                              egoCutscene: {
                                ...(currentEgo.egoCutscene || {}),
                                vfx: undefined,
                              },
                            });
                          }}
                          className="text-[11px] text-[#fca5a5] hover:text-[#fecaca] underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          updateCurrentEgo({
                            egoCutscene: {
                              ...(currentEgo.egoCutscene || {}),
                              vfx: {
                                scale: 1.25,
                                flipX: false,
                                customImageUrl: reader.result as string,
                                customImageName: file.name,
                              },
                            },
                          });
                        };
                        reader.readAsDataURL(file);
                      }}
                      className="w-full text-xs text-[#cbb5a2] file:mr-2 file:py-0.5 file:px-2 file:rounded file:border-0 file:text-[11px] file:font-semibold file:bg-[#eab308] file:text-[#080607] hover:file:bg-[#facc15] cursor-pointer"
                    />

                    {currentEgo.egoCutscene?.vfx?.customImageUrl && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex-1 space-y-0.5">
                          <span className="text-[10px] text-[#cbb5a2]">VFX Scale: {(currentEgo.egoCutscene?.vfx?.scale ?? 1.25).toFixed(1)}x</span>
                          <input
                            type="range"
                            min={0.5}
                            max={2.5}
                            step={0.1}
                            value={currentEgo.egoCutscene?.vfx?.scale ?? 1.25}
                            onChange={(e) => {
                              const s = parseFloat(e.target.value);
                              updateCurrentEgo({
                                egoCutscene: {
                                  ...(currentEgo.egoCutscene || {}),
                                  vfx: {
                                    ...(currentEgo.egoCutscene?.vfx || { scale: 1.25, flipX: false }),
                                    scale: s,
                                  },
                                },
                              });
                            }}
                            className="w-full accent-[#eab308]"
                          />
                        </div>
                        <label className="text-[11px] text-[#cbb5a2] flex items-center gap-1 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={Boolean(currentEgo.egoCutscene?.vfx?.flipX)}
                            onChange={(e) => {
                              updateCurrentEgo({
                                egoCutscene: {
                                  ...(currentEgo.egoCutscene || {}),
                                  vfx: {
                                    ...(currentEgo.egoCutscene?.vfx || { scale: 1.25, flipX: false }),
                                    flipX: e.target.checked,
                                  },
                                },
                              });
                            }}
                            className="rounded bg-[#16080b] accent-[#eab308]"
                          />
                          Flip X
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Keyframe Animation Editor (Exact same as Animations tab) */}
            <AnimationKeyframeEditor
              config={config}
              onUpdateConfig={onSaveConfig}
            />
          </div>
        )
      )}

      {/* Tab: Passives Maker */}
      {activeTab === 'passives' && (
        <PassivesMakerPanel
          config={draftConfig}
          availableStatuses={availableStatuses}
          onCommitConfig={commitConfig}
        />
      )}

      {/* Tab: Keyframe Animations */}
      {activeTab === 'animations' && (
        <AnimationKeyframeEditor
          config={config}
          onUpdateConfig={onSaveConfig}
        />
      )}

      {/* Tab: Custom Status Effect Studio */}
      {activeTab === 'custom_status' && (
        <CustomStatusStudio
          config={config}
          onUpdateConfig={onSaveConfig}
        />
      )}

      {/* Tab: Sprites & Arena Media Studio */}
      {activeTab === 'sprites' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-5 rounded bg-[#16080b] p-4 space-y-3">
            <div>
              <label className="block text-xs text-[#cbb5a2] mb-1">
                Select Combatant Sprite
              </label>
              <select
                value={selectedPlayer?.id ?? ''}
                onChange={(e) => setSelectedPlayerId(e.target.value)}
                className="w-full px-3 py-1.5 rounded bg-[#0a0607] text-xs text-[#f5ebd6] focus:outline-none"
              >
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.id === yourPlayerId ? '(You)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded bg-[#0a0607] p-4 flex flex-col items-center justify-center min-h-[170px] gap-3">
              <FighterSprite
                sprite={draftSprite}
                name={selectedPlayer?.name}
                teamColor={selectedPlayer?.teamColor}
                size={110}
              />
              <div className="flex items-center gap-4 text-xs text-[#e8d9cb]">
                <label className="inline-flex items-center gap-2">
                  Scale {draftSprite.scale.toFixed(2)}×
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={draftSprite.scale}
                    onChange={(e) =>
                      commitSprite({
                        ...draftSprite,
                        scale: Number(e.target.value),
                      })
                    }
                    className="w-24 accent-[#eab308]"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftSprite.flipX}
                    onChange={(e) =>
                      commitSprite({
                        ...draftSprite,
                        flipX: e.target.checked,
                      })
                    }
                    className="accent-[#eab308]"
                  />
                  Flip
                </label>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 rounded bg-[#16080b] p-4 space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-[#facc15]">
                  {profileMode === 'juggernaut'
                    ? 'Juggernaut Sprite Upload'
                    : 'Combatant Sprite Upload'}
                </h3>
                {profileMode === 'juggernaut' && selectedPlayer && (
                  <button
                    type="button"
                    onClick={() =>
                      commitSprite(
                        structuredClone(
                          normalSprites?.[selectedPlayer.id] ?? selectedPlayer.sprite
                        )
                      )
                    }
                    className="px-2.5 py-1 rounded bg-[#290e13] hover:bg-[#3b141b] text-[11px] font-medium text-[#fef08a] inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" />
                    Copy Normal Sprite
                  </button>
                )}
              </div>
              <p className="text-xs text-[#cbb5a2]">
                {profileMode === 'juggernaut'
                  ? 'Upload any PNG, WebP, SVG, GIF, or short video clip used whenever this combatant is the Juggernaut.'
                  : "Upload any PNG, WebP, SVG, GIF, or short video clip for this combatant's idle sprite."}
              </p>
              <label className="flex flex-col items-center justify-center gap-1.5 p-5 rounded bg-[#220b0f] hover:bg-[#301016] cursor-pointer transition-colors">
                <Upload className="w-5 h-5 text-[#facc15]" />
                <span className="text-xs font-medium text-[#f5ebd6]">
                  {draftSprite.customImageName
                    ? `Uploaded: ${draftSprite.customImageName}`
                    : 'Choose Combatant Sprite (Image / GIF / Video)'}
                </span>
                <input
                  type="file"
                  accept="image/*,video/mp4,video/webm"
                  onChange={handleUploadSpriteImage}
                  className="hidden"
                />
              </label>

              {draftSprite.customImageUrl && (
                <button
                  type="button"
                  onClick={() =>
                    commitSprite({
                      ...draftSprite,
                      customImageUrl: undefined,
                      customImageName: undefined,
                      mediaKind: undefined,
                    })
                  }
                  className="px-3 py-1.5 rounded text-xs text-[#fecaca] bg-[#450a0a] inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Sprite Media
                </button>
              )}
            </div>

            <div className="pt-2 space-y-3">
              <div className="space-y-2">
                <h3 className="font-display text-base font-semibold text-[#facc15]">
                  Arena 2.5D Backdrop &amp; Floor PNGs
                </h3>
                <p className="text-xs text-[#cbb5a2]">
                  Upload a far background PNG and a ground floor PNG. Hold left or right click inside the arena to pan and tilt the 2.5D camera.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded bg-[#0a0607] p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#fef08a]">
                      <span>Backdrop PNG (Sky / Far Wall)</span>
                      {draftConfig.arenaBackgroundUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            commitConfig({
                              ...draftConfig,
                              arenaBackgroundUrl: undefined,
                              arenaBackgroundName: undefined,
                            })
                          }
                          className="text-[11px] text-[#fca5a5] hover:text-[#fecaca]"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="h-20 rounded bg-[#16080b] flex items-center justify-center overflow-hidden">
                      {draftConfig.arenaBackgroundUrl ? (
                        <img
                          src={draftConfig.arenaBackgroundUrl}
                          alt="Arena backdrop preview"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[11px] text-[#7c5d57]">
                          Default Atmospheric Backdrop
                        </span>
                      )}
                    </div>
                    <label className="w-full px-3 py-1.5 rounded bg-[#220b0f] hover:bg-[#301016] text-xs font-medium text-[#f5ebd6] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors truncate">
                      <ImagePlus className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
                      <span className="truncate">
                        {draftConfig.arenaBackgroundName || 'Upload Backdrop PNG'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadArenaBackground}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="rounded bg-[#0a0607] p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#fef08a]">
                      <span>2.5D Floor PNG (Ground Plane)</span>
                      {draftConfig.arenaFloorUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            commitConfig({
                              ...draftConfig,
                              arenaFloorUrl: undefined,
                              arenaFloorName: undefined,
                            })
                          }
                          className="text-[11px] text-[#fca5a5] hover:text-[#fecaca]"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="h-20 rounded bg-[#16080b] flex items-center justify-center overflow-hidden relative">
                      {draftConfig.arenaFloorUrl ? (
                        <img
                          src={draftConfig.arenaFloorUrl}
                          alt="Arena 2.5D floor preview"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                          style={{ transform: 'perspective(220px) rotateX(45deg) scale(1.2)' }}
                        />
                      ) : (
                        <div className="w-full h-full arena-floor-grid opacity-70 flex items-center justify-center">
                          <span className="text-[11px] text-[#cbb5a2] bg-[#0a0607]/80 px-2 py-0.5 rounded">
                            Default 2.5D Floor Grid
                          </span>
                        </div>
                      )}
                    </div>
                    <label className="w-full px-3 py-1.5 rounded bg-[#220b0f] hover:bg-[#301016] text-xs font-medium text-[#f5ebd6] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors truncate">
                      <ImagePlus className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
                      <span className="truncate">
                        {draftConfig.arenaFloorName || 'Upload Floor PNG'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadArenaFloor}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 space-y-2">
              <h3 className="font-display text-base font-semibold text-[#facc15]">
                Attack VFX PNGs (Optional)
              </h3>
              <p className="text-xs text-[#cbb5a2]">
                Built-in attack VFX are disabled. Upload transparent PNGs for Slash, Pierce, or Blunt hits to display during winner attack cutscenes.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(['slash', 'pierce', 'blunt'] as const).map((atkType) => {
                  const vfx = draftConfig.attackVfx?.[atkType] ?? {
                    scale: 1,
                    flipX: false,
                  };
                  return (
                    <div
                      key={atkType}
                      className="rounded bg-[#0a0607] p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-[#fef08a] capitalize">
                        <span>{atkType} VFX</span>
                        {vfx.customImageUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              updateGlobalAttackVfx(atkType, {
                                customImageUrl: undefined,
                                customImageName: undefined,
                              })
                            }
                            className="text-[11px] text-[#fca5a5] hover:text-[#fecaca]"
                            title={`Remove ${atkType} VFX`}
                          >
                            Clear
                          </button>
                        )}
                      </div>

                      <div className="h-16 rounded bg-[#16080b] flex items-center justify-center overflow-hidden">
                        {vfx.customImageUrl ? (
                          <img
                            src={vfx.customImageUrl}
                            alt={`${atkType} VFX PNG`}
                            referrerPolicy="no-referrer"
                            className="max-h-14 max-w-full object-contain"
                            style={{
                              transform: `scale(${vfx.scale || 1}) scaleX(${vfx.flipX ? -1 : 1})`,
                            }}
                          />
                        ) : (
                          <span className="text-[11px] text-[#7c5d57]">
                            No VFX PNG
                          </span>
                        )}
                      </div>

                      <label className="w-full py-1.5 px-2 rounded bg-[#220b0f] hover:bg-[#301016] text-[11px] font-medium text-[#f5ebd6] flex items-center justify-center gap-1.5 cursor-pointer truncate">
                        <Upload className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
                        <span className="truncate">
                          {vfx.customImageName || 'Upload PNG'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/*"
                          onChange={(e) => handleUploadGlobalAttackVfx(atkType, e)}
                          className="hidden"
                        />
                      </label>

                      {vfx.customImageUrl && (
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#cbb5a2]">
                          <label className="flex items-center gap-1 flex-1 min-w-0">
                            <span>{vfx.scale.toFixed(1)}×</span>
                            <input
                              type="range"
                              min={0.5}
                              max={2}
                              step={0.1}
                              value={vfx.scale}
                              onChange={(e) =>
                                updateGlobalAttackVfx(atkType, {
                                  scale: Number(e.target.value),
                                })
                              }
                              className="w-full accent-[#eab308]"
                            />
                          </label>
                          <label className="inline-flex items-center gap-1 shrink-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={vfx.flipX}
                              onChange={(e) =>
                                updateGlobalAttackVfx(atkType, {
                                  flipX: e.target.checked,
                                })
                              }
                              className="accent-[#eab308]"
                            />
                            Flip
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Skill Media (Sprites, VFX & SFX) */}
      {activeTab === 'skill_media' && currentSkill && (() => {
        const previewSprite: SpriteConfig =
          previewSkillSpriteActive && currentSkill.skillSprite.customImageUrl
            ? {
                customImageUrl: currentSkill.skillSprite.customImageUrl,
                customImageName: currentSkill.skillSprite.customImageName,
                mediaKind: currentSkill.skillSprite.mediaKind,
                scale: currentSkill.skillSprite.scale,
                flipX: currentSkill.skillSprite.flipX,
              }
            : selectedPlayer?.sprite ?? draftSprite;

        const resolvedPreviewVfx = currentSkill.attackVfx?.customImageUrl
          ? currentSkill.attackVfx
          : skillUsesAttackType(currentSkill) &&
              draftConfig.attackVfx?.[currentSkill.attackType]?.customImageUrl
            ? draftConfig.attackVfx[currentSkill.attackType]
            : undefined;

        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-4 rounded bg-[#16080b] p-4 space-y-3">
              <div>
                <label className="block text-xs text-[#cbb5a2] mb-1">
                  Editing Skill Sprite, VFX &amp; SFX
                </label>
                <select
                  value={selectedSkillId}
                  onChange={(e) => {
                    setSelectedSkillId(e.target.value);
                    setSfxTarget('skill');
                  }}
                  className="w-full px-3 py-1.5 rounded bg-[#0a0607] text-xs text-[#f5ebd6] focus:outline-none"
                >
                  {skillIds.map((id) => (
                    <option key={id} value={id}>
                      {draftConfig.skills[id].name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative rounded bg-[#0a0607] min-h-[155px] flex flex-col items-center justify-center gap-1.5 overflow-hidden p-3">
                <div className="relative flex items-center justify-center">
                  <FighterSprite
                    sprite={previewSprite}
                    name={selectedPlayer?.name}
                    teamColor={selectedPlayer?.teamColor}
                    size={96}
                    animState={previewSkillSpriteActive ? 'attack' : 'idle'}
                  />
                  {previewSkillSpriteActive && resolvedPreviewVfx?.customImageUrl && (
                    <img
                      src={resolvedPreviewVfx.customImageUrl}
                      alt="Attack VFX preview"
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 m-auto w-28 h-28 object-contain pointer-events-none z-20 transition-transform duration-150"
                      style={{
                        transform: `scale(${resolvedPreviewVfx.scale || 1}) scaleX(${resolvedPreviewVfx.flipX ? -1 : 1})`,
                      }}
                    />
                  )}
                </div>
                <span className="text-[11px] text-[#cbb5a2]">
                  {previewSkillSpriteActive
                    ? currentSkill.skillSprite.customImageUrl
                      ? 'Showing Skill Attack Sprite'
                      : 'No Skill Sprite Uploaded (Using Base Sprite)'
                    : 'Idle Base Sprite'}
                </span>
              </div>

              <button
                type="button"
                onClick={triggerSkillMediaPreview}
                className="w-full py-2 px-3 rounded bg-[#eab308] hover:bg-[#facc15] text-[#080607] font-semibold text-xs inline-flex items-center justify-center gap-2"
              >
                <Play className="w-3.5 h-3.5" />
                Test Skill Sprite &amp; VFX + SFX
              </button>

              <div className="pt-1 space-y-1.5">
                <div className="text-xs text-[#cbb5a2]">
                  Audio Slot Selection
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  {(
                    [
                      { id: 'skill', label: 'Skill Hit' },
                      { id: 'coinFlip', label: 'Clash Audio' },
                      { id: 'coinBreak', label: 'Coin Shatter' },
                      { id: 'clashWin', label: 'Clash Win' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSfxTarget(item.id)}
                      className={`py-1.5 px-2 rounded font-medium ${
                        sfxTarget === item.id
                          ? 'bg-[#eab308] text-[#080607]'
                          : 'bg-[#220b0f] text-[#e8d9cb]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-4 rounded bg-[#16080b] p-4 space-y-3">
              <h3 className="font-display text-base font-semibold text-[#facc15]">
                Skill Attack Sprite
              </h3>

              <p className="text-xs text-[#cbb5a2]">
                Upload a sprite image, GIF, or clip for this skill. During clashes and attacks, the combatant&apos;s sprite switches to this uploaded media.
              </p>

              <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded bg-[#220b0f] hover:bg-[#301016] cursor-pointer transition-colors">
                <Upload className="w-5 h-5 text-[#facc15]" />
                <span className="text-xs text-[#f5ebd6] font-medium text-center">
                  {currentSkill.skillSprite.customImageName ||
                    'Upload Skill Sprite (PNG / GIF / WebP / MP4)'}
                </span>
                <input
                  type="file"
                  accept="image/*,video/mp4,video/webm"
                  onChange={handleUploadSkillSpriteMedia}
                  className="hidden"
                />
              </label>

              {currentSkill.skillSprite.customImageUrl && (
                <button
                  type="button"
                  onClick={() =>
                    updateCurrentSkill({
                      skillSprite: {
                        ...currentSkill.skillSprite,
                        customImageUrl: undefined,
                        customImageName: undefined,
                        mediaKind: undefined,
                      },
                    })
                  }
                  className="px-3 py-1.5 rounded text-xs text-[#fecaca] bg-[#450a0a] inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Skill Sprite
                </button>
              )}

              <div>
                <label className="block text-xs text-[#cbb5a2] mb-1">
                  Sprite Scale ({currentSkill.skillSprite.scale.toFixed(2)}×)
                </label>
                <input
                  type="range"
                  min={0.6}
                  max={1.8}
                  step={0.05}
                  value={currentSkill.skillSprite.scale}
                  onChange={(e) =>
                    updateCurrentSkill({
                      skillSprite: {
                        ...currentSkill.skillSprite,
                        scale: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-[#eab308]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#e8d9cb] cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentSkill.skillSprite.flipX}
                  onChange={(e) =>
                    updateCurrentSkill({
                      skillSprite: {
                        ...currentSkill.skillSprite,
                        flipX: e.target.checked,
                      },
                    })
                  }
                  className="accent-[#eab308]"
                />
                Flip Skill Sprite Horizontally
              </label>

              <div>
                <label className="block text-xs text-[#cbb5a2] mb-1">
                  Preview Swap Duration ({currentSkill.skillSprite.durationMs ?? 480} ms)
                </label>
                <input
                  type="range"
                  min={250}
                  max={1500}
                  step={25}
                  value={currentSkill.skillSprite.durationMs ?? 480}
                  onChange={(e) =>
                    updateCurrentSkill({
                      skillSprite: {
                        ...currentSkill.skillSprite,
                        durationMs: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-[#eab308]"
                />
              </div>

              <div className="pt-2 border-t border-[#2a1014] space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-[#facc15]">
                    Skill Attack VFX PNG (Optional)
                  </h4>
                  {currentSkill.attackVfx?.customImageUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        updateCurrentSkill({
                          attackVfx: {
                            ...(currentSkill.attackVfx ?? { scale: 1, flipX: false }),
                            customImageUrl: undefined,
                            customImageName: undefined,
                          },
                        })
                      }
                      className="text-[11px] text-[#fca5a5] hover:text-[#fecaca]"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[#cbb5a2]">
                  {skillUsesAttackType(currentSkill)
                    ? `Overrides the ${currentSkill.attackType} VFX PNG for this skill when attacking.`
                    : 'Optional custom VFX PNG for this defense skill.'}
                </p>
                <label className="w-full py-2 px-3 rounded bg-[#220b0f] hover:bg-[#301016] text-xs text-[#f5ebd6] font-medium flex items-center justify-center gap-2 cursor-pointer truncate">
                  <Upload className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
                  <span className="truncate">
                    {currentSkill.attackVfx?.customImageName || 'Upload Attack VFX PNG'}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/*"
                    onChange={handleUploadSkillAttackVfx}
                    className="hidden"
                  />
                </label>

                {currentSkill.attackVfx?.customImageUrl && (
                  <div className="flex items-center justify-between gap-2 text-xs text-[#cbb5a2]">
                    <label className="flex items-center gap-1.5 flex-1">
                      <span>Scale {(currentSkill.attackVfx.scale ?? 1).toFixed(1)}×</span>
                      <input
                        type="range"
                        min={0.5}
                        max={2}
                        step={0.1}
                        value={currentSkill.attackVfx.scale ?? 1}
                        onChange={(e) =>
                          updateCurrentSkill({
                            attackVfx: {
                              ...(currentSkill.attackVfx ?? { scale: 1, flipX: false }),
                              scale: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-[#eab308]"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(currentSkill.attackVfx.flipX)}
                        onChange={(e) =>
                          updateCurrentSkill({
                            attackVfx: {
                              ...(currentSkill.attackVfx ?? { scale: 1, flipX: false }),
                              flipX: e.target.checked,
                            },
                          })
                        }
                        className="accent-[#eab308]"
                      />
                      Flip
                    </label>
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 rounded bg-[#16080b] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-[#facc15]">
                  Sound Effect
                </h3>
                <button
                  type="button"
                  disabled={!activeSfx.customAudioDataUrl}
                  onClick={() => playSfx(activeSfx)}
                  className="px-2.5 py-1 rounded text-xs font-semibold bg-[#290e13] text-[#fef08a] disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" /> Play
                </button>
              </div>

              <p className="text-xs text-[#cbb5a2]">
                Upload an MP3, WAV, or OGG sound effect for this target.
              </p>

              <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded bg-[#220b0f] hover:bg-[#301016] cursor-pointer transition-colors">
                <Upload className="w-5 h-5 text-[#facc15]" />
                <span className="text-xs text-[#f5ebd6] font-medium text-center">
                  {activeSfx.customFileName || 'Upload MP3 / WAV / OGG Audio'}
                </span>
                <input
                  type="file"
                  accept="audio/*"
                  onChange={handleUploadAudio}
                  className="hidden"
                />
              </label>

              {activeSfx.customAudioDataUrl && (
                <button
                  type="button"
                  onClick={() =>
                    updateActiveSfx({
                      customAudioDataUrl: undefined,
                      customFileName: undefined,
                    })
                  }
                  className="px-3 py-1.5 rounded text-xs text-[#fecaca] bg-[#450a0a] inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Audio Clip
                </button>
              )}

              <div>
                <label className="block text-xs text-[#cbb5a2] mb-1">
                  Volume ({Math.round(activeSfx.volume * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={activeSfx.volume}
                  onChange={(e) =>
                    updateActiveSfx({ volume: Number(e.target.value) })
                  }
                  className="w-full accent-[#eab308]"
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* Tab: Conditional BGM Rules */}
      {activeTab === 'conditional_music' && (
        <div className="bg-[#16080b] rounded p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#facc15] flex items-center gap-2">
                <Music className="w-4 h-4" />
                Conditional BGM Rules
              </h2>
              <p className="text-xs text-[#cbb5a2]">
                Rules evaluate in order during active matches (first matching enabled rule wins) and override Arena BGM until the condition ends or match finishes.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {bgmState.isPreviewing && (
                <button
                  type="button"
                  onClick={() => bgmEngine.stopPreview()}
                  className="px-3 py-1.5 rounded bg-[#450a0a] hover:bg-[#7f1d1d] text-[#fef08a] font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                  Stop Preview
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const rules = draftConfig.conditionalMusicRules ?? [];
                  const firstSkillId = Object.keys(draftConfig.skills)[0] ?? 'slot_skill_1';
                  const firstPassiveId = draftConfig.passives?.[0]?.id ?? '';
                  const firstUpgradeId = Object.keys(SUPPLY_UPGRADES)[0] ?? 'vitality_pack';
                  const defaultTrack = ALL_BGM_TRACKS[0];
                  const newRule: ConditionalMusicRule = {
                    id: `music_rule_${Date.now().toString(36)}`,
                    name: 'Climax Battle Theme',
                    enabled: true,
                    conditionType: 'hp_below_pct',
                    threshold: 35,
                    status: availableStatuses[0] ?? 'burn',
                    skillId: firstSkillId,
                    passiveId: firstPassiveId,
                    upgradeId: firstUpgradeId,
                    subject: 'any',
                    trackName: defaultTrack.name,
                    audioDataUrl: defaultTrack.url,
                  };
                  commitConfig({ ...draftConfig, conditionalMusicRules: [...rules, newRule] });
                }}
                className="px-3 py-1.5 rounded bg-[#eab308] hover:bg-[#facc15] text-[#080607] font-semibold text-xs cursor-pointer"
              >
                + Add Rule
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {(draftConfig.conditionalMusicRules ?? []).length === 0 ? (
              <div className="p-6 text-center rounded bg-[#0a0607] text-xs text-[#888]">
                No conditional BGM rules added yet. Click "+ Add Rule" to trigger custom tracks when skills unlock, passives activate, statuses stack, or HP/turn thresholds are reached.
              </div>
            ) : (
              (draftConfig.conditionalMusicRules ?? []).map((rule, idx) => {
                const allRules = draftConfig.conditionalMusicRules ?? [];
                const isSkillTrigger =
                  rule.conditionType === 'has_skill' ||
                  rule.conditionType === 'skill_in_hand' ||
                  rule.conditionType === 'skill_slotted' ||
                  rule.conditionType === 'skill_used';
                const isPassiveTrigger =
                  rule.conditionType === 'has_passive' ||
                  rule.conditionType === 'passive_active';
                const isUpgradeTrigger = rule.conditionType === 'has_upgrade';
                const isStatusTrigger =
                  rule.conditionType === 'status_threshold' ||
                  rule.conditionType === 'status_count_threshold';
                const isRoomTrigger =
                  rule.conditionType === 'turn_min' ||
                  rule.conditionType === 'round_min';
                const hasNumericThreshold =
                  rule.conditionType === 'hp_below_pct' ||
                  rule.conditionType === 'hp_above_pct' ||
                  rule.conditionType === 'sp_below' ||
                  rule.conditionType === 'sp_above' ||
                  rule.conditionType === 'status_threshold' ||
                  rule.conditionType === 'status_count_threshold' ||
                  rule.conditionType === 'turn_min' ||
                  rule.conditionType === 'round_min';

                const thresholdLabel =
                  rule.conditionType === 'hp_below_pct'
                    ? 'HP % <='
                    : rule.conditionType === 'hp_above_pct'
                      ? 'HP % >='
                      : rule.conditionType === 'sp_below'
                        ? 'SP <='
                        : rule.conditionType === 'sp_above'
                          ? 'SP >='
                          : rule.conditionType === 'status_threshold'
                            ? 'Potency >='
                            : rule.conditionType === 'status_count_threshold'
                              ? 'Count >='
                              : rule.conditionType === 'turn_min'
                                ? 'Turn >='
                                : rule.conditionType === 'round_min'
                                  ? 'Round >='
                                  : 'Threshold';

                const isRuleActiveNow = bgmState.activeConditionalRuleId === rule.id;
                const isPresetTrack = ALL_BGM_TRACKS.some((t) => t.url === rule.audioDataUrl);
                const isPreviewingThis =
                  bgmState.isPreviewing && bgmState.previewTrackUrl === rule.audioDataUrl;

                const updateRule = (patch: Partial<ConditionalMusicRule>) => {
                  const next = [...allRules];
                  next[idx] = { ...next[idx], ...patch };
                  commitConfig({ ...draftConfig, conditionalMusicRules: next });
                };

                const moveRule = (dir: -1 | 1) => {
                  const targetIdx = idx + dir;
                  if (targetIdx < 0 || targetIdx >= allRules.length) return;
                  const next = [...allRules];
                  const [moved] = next.splice(idx, 1);
                  next.splice(targetIdx, 0, moved);
                  commitConfig({ ...draftConfig, conditionalMusicRules: next });
                };

                return (
                  <div
                    key={rule.id}
                    className={`p-3 rounded bg-[#0a0607] border space-y-3 ${
                      isRuleActiveNow
                        ? 'border-[#eab308]'
                        : rule.enabled === false
                          ? 'border-[#231014] opacity-65'
                          : 'border-[#2c1116]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                        <label
                          className="inline-flex items-center gap-1.5 text-[11px] text-[#cbb5a2] cursor-pointer shrink-0"
                          title="Enable or disable this BGM rule"
                        >
                          <input
                            type="checkbox"
                            checked={rule.enabled !== false}
                            onChange={(e) => updateRule({ enabled: e.target.checked })}
                            className="accent-[#eab308] cursor-pointer"
                          />
                          <span>On</span>
                        </label>
                        <input
                          type="text"
                          value={rule.name}
                          onChange={(e) => updateRule({ name: e.target.value })}
                          className="flex-1 px-2.5 py-1.5 rounded bg-[#16080b] text-xs text-[#f5ebd6] font-semibold focus:outline-none focus:ring-1 focus:ring-[#eab308]"
                          placeholder="Rule Name (e.g. Boss Phase 2, Awakening, E.G.O Theme)"
                        />
                        {isRuleActiveNow && (
                          <span className="px-2 py-0.5 rounded bg-[#eab308] text-[#080607] text-[10px] font-bold whitespace-nowrap">
                            ACTIVE
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveRule(-1)}
                          title="Move Higher Priority"
                          className="p-1.5 rounded bg-[#16080b] hover:bg-[#2a1014] disabled:opacity-30 text-[#cbb5a2] cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === allRules.length - 1}
                          onClick={() => moveRule(1)}
                          title="Move Lower Priority"
                          className="p-1.5 rounded bg-[#16080b] hover:bg-[#2a1014] disabled:opacity-30 text-[#cbb5a2] cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isPreviewingThis) bgmEngine.stopPreview();
                            const next = allRules.filter((_, i) => i !== idx);
                            commitConfig({ ...draftConfig, conditionalMusicRules: next });
                          }}
                          className="px-2.5 py-1.5 rounded bg-[#450a0a] hover:bg-[#7f1d1d] text-[#fca5a5] text-xs font-semibold cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-[#cbb5a2] mb-1">
                          Condition Trigger
                        </label>
                        <select
                          value={rule.conditionType}
                          onChange={(e) => {
                            const nextType = e.target.value as ConditionalMusicConditionType;
                            let defaultThr = rule.threshold;
                            if (nextType === 'hp_below_pct' || nextType === 'hp_above_pct') {
                              defaultThr = rule.threshold ?? 50;
                            } else if (nextType === 'sp_below') {
                              defaultThr = rule.threshold ?? -10;
                            } else if (nextType === 'sp_above') {
                              defaultThr = rule.threshold ?? 20;
                            } else if (
                              nextType === 'status_threshold' ||
                              nextType === 'status_count_threshold'
                            ) {
                              defaultThr = Math.max(1, rule.threshold ?? 5);
                            } else if (nextType === 'turn_min' || nextType === 'round_min') {
                              defaultThr = Math.max(1, rule.threshold ?? 2);
                            }
                            updateRule({
                              conditionType: nextType,
                              threshold: defaultThr,
                              status: rule.status ?? availableStatuses[0] ?? 'burn',
                              skillId: rule.skillId ?? Object.keys(draftConfig.skills)[0] ?? '',
                              passiveId: rule.passiveId ?? draftConfig.passives?.[0]?.id ?? '',
                              upgradeId: rule.upgradeId ?? Object.keys(SUPPLY_UPGRADES)[0] ?? 'vitality_pack',
                            });
                          }}
                          className="w-full px-2.5 py-1.5 rounded bg-[#16080b] text-xs text-[#f5ebd6] focus:outline-none cursor-pointer"
                        >
                          <optgroup label="Skills & Combat">
                            <option value="has_skill">Skill Unlocked / Acquired</option>
                            <option value="skill_in_hand">Skill Drawn in Hand</option>
                            <option value="skill_slotted">Skill Slotted This Turn</option>
                            <option value="skill_used">Skill Used in Combat</option>
                          </optgroup>
                          <optgroup label="Passives & Upgrades">
                            <option value="has_passive">Passive Equipped &amp; Condition Met</option>
                            <option value="passive_active">Passive Active Right Now</option>
                            <option value="has_upgrade">Draft Supply Upgrade Gained</option>
                          </optgroup>
                          <optgroup label="HP, Sanity & Statuses">
                            <option value="hp_below_pct">HP Below % (&lt;=)</option>
                            <option value="hp_above_pct">HP Above % (&gt;=)</option>
                            <option value="sp_below">SP Below (&lt;=)</option>
                            <option value="sp_above">SP Above (&gt;=)</option>
                            <option value="status_threshold">Status Potency &gt;=</option>
                            <option value="status_count_threshold">Status Count &gt;=</option>
                          </optgroup>
                          <optgroup label="Match Milestones & States">
                            <option value="turn_min">Turn Reached &gt;=</option>
                            <option value="round_min">Round Reached &gt;=</option>
                            <option value="combatant_staggered">Combatant Staggered</option>
                            <option value="combatant_defeated">Combatant Defeated</option>
                          </optgroup>
                        </select>
                      </div>

                      {!isRoomTrigger && (
                        <div>
                          <label className="block text-[11px] text-[#cbb5a2] mb-1">
                            Target Combatant
                          </label>
                          <select
                            value={rule.subject ?? 'any'}
                            onChange={(e) => updateRule({ subject: e.target.value as 'self' | 'any' })}
                            className="w-full px-2.5 py-1.5 rounded bg-[#16080b] text-xs text-[#f5ebd6] focus:outline-none cursor-pointer"
                          >
                            <option value="any">Any Combatant</option>
                            <option value="self">Local Player (Self)</option>
                          </select>
                        </div>
                      )}

                      {isSkillTrigger && (
                        <div>
                          <label className="block text-[11px] text-[#cbb5a2] mb-1">
                            Required Skill
                          </label>
                          <select
                            value={rule.skillId ?? Object.keys(draftConfig.skills)[0] ?? ''}
                            onChange={(e) => updateRule({ skillId: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded bg-[#16080b] text-xs text-[#f5ebd6] focus:outline-none cursor-pointer"
                          >
                            {Object.values(draftConfig.skills).map((sk) => {
                              const condHint = formatSkillAppearCondition(
                                sk.appearCondition,
                                draftConfig.customStatuses
                              );
                              return (
                                <option key={sk.id} value={sk.id}>
                                  {sk.name} (T{sk.tier}{condHint ? ` · ${condHint}` : ''})
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      )}

                      {isPassiveTrigger && (
                        <div>
                          <label className="block text-[11px] text-[#cbb5a2] mb-1">
                            Required Passive
                          </label>
                          <select
                            value={rule.passiveId ?? draftConfig.passives?.[0]?.id ?? ''}
                            onChange={(e) => updateRule({ passiveId: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded bg-[#16080b] text-xs text-[#f5ebd6] focus:outline-none cursor-pointer"
                          >
                            {(draftConfig.passives ?? []).length === 0 ? (
                              <option value="">(Create a Passive in Passives Tab)</option>
                            ) : (
                              (draftConfig.passives ?? []).map((pass) => (
                                <option key={pass.id} value={pass.id}>
                                  {pass.name} (
                                  {pass.conditionType === 'always'
                                    ? 'Always'
                                    : pass.conditionType.replace(/_/g, ' ')}
                                  )
                                </option>
                              ))
                            )}
                          </select>
                        </div>
                      )}

                      {isUpgradeTrigger && (
                        <div>
                          <label className="block text-[11px] text-[#cbb5a2] mb-1">
                            Required Draft Upgrade
                          </label>
                          <select
                            value={rule.upgradeId ?? Object.keys(SUPPLY_UPGRADES)[0] ?? 'vitality_pack'}
                            onChange={(e) => updateRule({ upgradeId: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded bg-[#16080b] text-xs text-[#f5ebd6] focus:outline-none cursor-pointer"
                          >
                            {Object.values(SUPPLY_UPGRADES).map((upg) => (
                              <option key={upg.id} value={upg.id}>
                                {upg.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {isStatusTrigger && (
                        <div>
                          <label className="block text-[11px] text-[#cbb5a2] mb-1">
                            Status Key
                          </label>
                          <select
                            value={rule.status ?? availableStatuses[0] ?? 'burn'}
                            onChange={(e) => updateRule({ status: e.target.value as StatusKey })}
                            className="w-full px-2.5 py-1.5 rounded bg-[#16080b] text-xs text-[#f5ebd6] focus:outline-none cursor-pointer"
                          >
                            {availableStatuses.map((st) => {
                              const label =
                                STATUS_META[st]?.label ?? draftConfig.customStatuses?.[st]?.name ?? st;
                              return (
                                <option key={st} value={st}>
                                  {label}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      )}

                      {hasNumericThreshold && (
                        <div>
                          <label className="block text-[11px] text-[#cbb5a2] mb-1">
                            {thresholdLabel}
                          </label>
                          <input
                            type="number"
                            value={rule.threshold ?? 30}
                            onChange={(e) => updateRule({ threshold: Number(e.target.value) })}
                            className="w-full px-2.5 py-1.5 rounded bg-[#16080b] text-xs text-[#f5ebd6] font-mono-tabular focus:outline-none"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] text-[#cbb5a2] mb-1">
                          Track Selection
                        </label>
                        <div className="flex items-center gap-1.5">
                          <select
                            value={isPresetTrack ? rule.audioDataUrl : '__custom__'}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__custom__') return;
                              const found = ALL_BGM_TRACKS.find((t) => t.url === val);
                              updateRule({
                                audioDataUrl: val,
                                trackName: found?.name ?? 'Custom Track',
                              });
                            }}
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#16080b] text-xs text-[#f5ebd6] focus:outline-none cursor-pointer"
                          >
                            {!isPresetTrack && (
                              <option value="__custom__">
                                Custom: {rule.trackName || 'Uploaded Track'}
                              </option>
                            )}
                            {ALL_BGM_TRACKS.map((t) => (
                              <option key={t.url} value={t.url}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              if (isPreviewingThis) {
                                bgmEngine.stopPreview();
                              } else {
                                bgmEngine.playPreviewTrack(
                                  rule.audioDataUrl,
                                  rule.trackName || rule.name
                                );
                              }
                            }}
                            title={isPreviewingThis ? 'Stop Preview' : 'Preview Track'}
                            className={`px-2 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                              isPreviewingThis
                                ? 'bg-[#7f1d1d] text-[#fef08a]'
                                : 'bg-[#290e13] hover:bg-[#3b141b] text-[#facc15]'
                            }`}
                          >
                            {isPreviewingThis ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-[#1e0b0f]">
                      <div className="flex-1">
                        <label className="block text-[11px] text-[#cbb5a2] mb-1">
                          Or Upload Custom MP3 / Audio File ({rule.trackName || 'None'})
                        </label>
                        <input
                          type="file"
                          accept="audio/*,.mp3,.wav,.ogg,.m4a"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const sizeMb = file.size / (1024 * 1024);
                            if (sizeMb > 2.5) {
                              setBgmUploadWarning((prev) => ({
                                ...prev,
                                [rule.id]: `File is ${sizeMb.toFixed(1)} MB — large uploads may exceed browser localStorage or multiplayer sync limits.`,
                              }));
                            } else {
                              setBgmUploadWarning((prev) => {
                                const copy = { ...prev };
                                delete copy[rule.id];
                                return copy;
                              });
                            }
                            const reader = new FileReader();
                            reader.onload = () => {
                              const dataUrl = reader.result as string;
                              updateRule({
                                trackName: file.name,
                                audioDataUrl: dataUrl,
                              });
                            };
                            reader.readAsDataURL(file);
                          }}
                          className="w-full text-xs text-[#cbb5a2] file:mr-3 file:py-1 file:px-3 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-[#eab308] file:text-[#080607] hover:file:bg-[#facc15] cursor-pointer"
                        />
                        {bgmUploadWarning[rule.id] && (
                          <p className="text-[11px] text-[#fbbf24] mt-1">
                            {bgmUploadWarning[rule.id]}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
