import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Upload,
  Plus,
  Trash2,
  CheckCircle2,
  Code2,
  ShieldAlert,
  Flame,
  Zap,
  Swords,
  Shield,
  RotateCcw,
  FastForward,
  AlertTriangle,
  Pencil,
} from 'lucide-react';
import {
  CustomStatusAction,
  CustomStatusBehavior,
  CustomStatusDefinition,
  CustomStatusTrigger,
  GameConfig,
  StatusVisualEffect,
  StatusVisualEffectType,
} from '../shared/gameTypes.ts';
import {
  evaluateCustomStatusFormula,
  generateCustomStatusWithAI,
} from '../shared/statusGenerator.ts';
import { FighterSprite } from './FighterSprite.tsx';

interface CustomStatusStudioProps {
  config: GameConfig;
  onUpdateConfig: (nextConfig: GameConfig) => void;
  isMobile?: boolean;
}

interface SandboxFighter {
  name: string;
  hp: number;
  maxHp: number;
  shield: number;
  sp: number;
  potency: number;
  count: number;
  speed: number;
}

const COLOR_OPTIONS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#84cc16',
  '#10b981',
  '#06b6d4',
  '#38bdf8',
  '#6366f1',
  '#a855f7',
  '#ec4899',
];

const TRIGGER_OPTIONS: Array<{ value: CustomStatusTrigger; label: string }> = [
  { value: 'turn_start', label: 'Turn Start' },
  { value: 'turn_end', label: 'Turn End' },
  { value: 'on_hit_given', label: 'On Hit Given' },
  { value: 'on_hit_taken', label: 'On Hit Taken' },
  { value: 'on_coin_flip', label: 'On Coin Flip' },
  { value: 'on_clash_win', label: 'On Clash Win' },
  { value: 'on_clash_lose', label: 'On Clash Lose' },
];

const ACTION_OPTIONS: Array<{ value: CustomStatusAction; label: string }> = [
  { value: 'damage_hp', label: 'Deal HP Damage' },
  { value: 'heal_hp', label: 'Heal HP' },
  { value: 'damage_sp', label: 'Drain SP' },
  { value: 'gain_sp', label: 'Gain SP' },
  { value: 'gain_shield', label: 'Gain Shield' },
  { value: 'modify_base_power', label: 'Modify Base Power' },
  { value: 'modify_coin_power', label: 'Modify Coin Power' },
  { value: 'modify_clash_power', label: 'Modify Clash Power' },
  { value: 'modify_damage_pct', label: 'Modify Damage %' },
  { value: 'modify_speed', label: 'Modify Speed' },
  { value: 'tremor_burst', label: 'Tremor Burst' },
];

function createInitialSandboxFighter(name: string): SandboxFighter {
  return {
    name,
    hp: 150,
    maxHp: 150,
    shield: 0,
    sp: 0,
    potency: 0,
    count: 0,
    speed: 4,
  };
}

export const CustomStatusStudio: React.FC<CustomStatusStudioProps> = ({
  config,
  onUpdateConfig,
}) => {
  const customStatuses = config.customStatuses || {};
  const customList = Object.values(customStatuses);

  const [statusName, setStatusName] = useState('');
  const [descriptionPrompt, setDescriptionPrompt] = useState('');
  const [selectedColor, setSelectedColor] = useState('#ef4444');
  const [category, setCategory] = useState<'auto' | 'negative' | 'positive'>('auto');
  const [iconDataUrl, setIconDataUrl] = useState<string | undefined>(undefined);
  const [iconFileName, setIconFileName] = useState<string | undefined>(undefined);
  const [auraType, setAuraType] = useState<StatusVisualEffectType | 'auto'>('auto');
  const [auraIntensity, setAuraIntensity] = useState<number>(1);
  const [auraCustomUrl, setAuraCustomUrl] = useState<string | undefined>(undefined);
  const [auraCustomName, setAuraCustomName] = useState<string | undefined>(undefined);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedStatus, setGeneratedStatus] = useState<CustomStatusDefinition | null>(null);
  const [generationSource, setGenerationSource] = useState<'gemini' | 'local_fallback' | null>(null);
  const [generationWarning, setGenerationWarning] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);

  // Test Dummy Sandbox State
  const [selectedTestStatusId, setSelectedTestStatusId] = useState<string>('');
  const [tester, setTester] = useState<SandboxFighter>(() => createInitialSandboxFighter('Tester'));
  const [dummy, setDummy] = useState<SandboxFighter>(() => createInitialSandboxFighter('Test Dummy'));
  const [applyPotency, setApplyPotency] = useState(4);
  const [applyCount, setApplyCount] = useState(3);
  const [dummyBasePower, setDummyBasePower] = useState(5);
  const [dummyCoinPower, setDummyCoinPower] = useState(3);
  const [dummyCoinCount, setDummyCoinCount] = useState(2);
  const [sandboxTurn, setSandboxTurn] = useState(1);
  const [sandboxLogs, setSandboxLogs] = useState<string[]>([
    'Sandbox ready. Apply a status to Test Dummy or Tester and run attacks, clashes, or turns.',
  ]);

  const activeTestStatus: CustomStatusDefinition | null =
    (selectedTestStatusId === '__preview__' && generatedStatus
      ? generatedStatus
      : customStatuses[selectedTestStatusId]) ||
    generatedStatus ||
    customList[0] ||
    null;

  useEffect(() => {
    if (generatedStatus) {
      setSelectedTestStatusId('__preview__');
    } else if (!selectedTestStatusId && customList[0]) {
      setSelectedTestStatusId(customList[0].id);
    }
  }, [generatedStatus, customList.length]);

  const appendLogs = (entries: string[]) => {
    if (entries.length === 0) return;
    setSandboxLogs((prev) => [...entries, ...prev].slice(0, 40));
  };

  const handleIconUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIconFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setIconDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAuraUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAuraCustomName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAuraCustomUrl(reader.result);
        setAuraType('custom_image');
        if (generatedStatus) {
          setGeneratedStatus({
            ...generatedStatus,
            visualEffect: {
              type: 'custom_image',
              color: selectedColor || generatedStatus.color,
              intensity: auraIntensity,
              customVfxUrl: reader.result,
              customVfxName: file.name,
            },
          });
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGenerate = async () => {
    if (!descriptionPrompt.trim()) {
      setNotification('Please enter a description of how the status works.');
      setTimeout(() => setNotification(null), 3000);
      return;
    }

    setIsGenerating(true);
    setNotification(null);
    setGenerationWarning(null);

    try {
      const explicitVfx: StatusVisualEffect | undefined =
        auraType === 'auto'
          ? undefined
          : {
              type: auraType,
              color: selectedColor,
              intensity: auraIntensity,
              ...(auraType === 'custom_image' && auraCustomUrl
                ? { customVfxUrl: auraCustomUrl, customVfxName: auraCustomName }
                : {}),
            };

      const result = await generateCustomStatusWithAI(descriptionPrompt, {
        customName: statusName.trim() || undefined,
        iconUrl: iconDataUrl,
        iconName: iconFileName,
        categoryHint: category,
        visualEffect: explicitVfx,
      });

      const resolvedColor = selectedColor || result.status.color;
      const finalVfx: StatusVisualEffect = explicitVfx
        ? { ...explicitVfx, color: resolvedColor }
        : {
            type: result.status.visualEffect?.type ?? 'aura_glow',
            color: resolvedColor,
            intensity: auraIntensity,
          };

      const finalDef: CustomStatusDefinition = {
        ...result.status,
        color: resolvedColor,
        iconUrl: iconDataUrl || result.status.iconUrl,
        iconName: iconFileName || result.status.iconName,
        visualEffect: finalVfx,
      };

      setGeneratedStatus(finalDef);
      setGenerationSource(result.source);
      setGenerationWarning(result.warning || null);
      setSelectedTestStatusId('__preview__');
    } catch (err) {
      console.error(err);
      setNotification('Generation failed. Please try again.');
      setTimeout(() => setNotification(null), 3500);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleImportToList = (statusToImport?: CustomStatusDefinition) => {
    const target = statusToImport || generatedStatus;
    if (!target) return;

    const sanitizedName = target.name.trim() || 'Custom Status';
    const sanitizedId =
      (target.id || sanitizedName)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || `custom_${Date.now().toString(36)}`;

    const normalized: CustomStatusDefinition = {
      ...target,
      id: sanitizedId,
      name: sanitizedName,
      decayPerTurn: Math.max(0, Math.round(target.decayPerTurn ?? 1)),
      maxPotency: Math.max(1, Math.round(target.maxPotency ?? 99)),
      maxCount: Math.max(1, Math.round(target.maxCount ?? 99)),
      behaviors: target.behaviors.map((b) => ({
        ...b,
        target: b.target === 'opponent' ? 'opponent' : 'bearer',
        valueFormula: b.valueFormula.trim() || 'potency',
        consumeCount: Math.max(0, Math.round(b.consumeCount || 0)),
        consumePotency: Math.max(0, Math.round(b.consumePotency || 0)),
        description:
          b.description.trim() ||
          `${b.trigger}: ${b.action} (${b.valueFormula || 'potency'})`,
      })),
    };

    const nextStatuses = {
      ...(config.customStatuses || {}),
      [normalized.id]: normalized,
    };

    onUpdateConfig({
      ...config,
      customStatuses: nextStatuses,
    });

    setGeneratedStatus(normalized);
    setSelectedTestStatusId(normalized.id);
    setNotification(`Saved "${normalized.name}" into your status effects list!`);
    setTimeout(() => setNotification(null), 3500);
  };

  const handleCreateBlankEditable = () => {
    const cleanName = statusName.trim() || 'Custom Status';
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || `custom_${Date.now().toString(36)}`;
    const cat = category === 'positive' ? 'positive' : 'negative';
    const vfxType: StatusVisualEffectType =
      auraType === 'auto' ? 'aura_glow' : auraType;

    setGeneratedStatus({
      id: slug,
      name: cleanName,
      category: cat,
      color: selectedColor,
      iconUrl: iconDataUrl,
      iconName: iconFileName,
      visualEffect: {
        type: vfxType,
        color: selectedColor,
        intensity: auraIntensity,
        ...(vfxType === 'custom_image' && auraCustomUrl
          ? { customVfxUrl: auraCustomUrl, customVfxName: auraCustomName }
          : {}),
      },
      summary:
        descriptionPrompt.trim() ||
        'Editable custom status effect. Configure rules below before saving.',
      decayPerTurn: 1,
      maxPotency: 99,
      maxCount: 99,
      behaviors: [
        {
          trigger: 'turn_end',
          action: cat === 'positive' ? 'heal_hp' : 'damage_hp',
          target: 'bearer',
          valueFormula: 'potency',
          consumeCount: 1,
          consumePotency: 0,
          description:
            cat === 'positive'
              ? 'At Turn End, heals Potency HP and consumes 1 Count.'
              : 'At Turn End, deals Potency HP damage and consumes 1 Count.',
        },
      ],
    });
    setGenerationSource('local_fallback');
    setGenerationWarning(null);
    setSelectedTestStatusId('__preview__');
  };

  const handleEditExistingStatus = (st: CustomStatusDefinition) => {
    setStatusName(st.name);
    setSelectedColor(st.color);
    setCategory(st.category);
    setDescriptionPrompt(st.summary);
    setIconDataUrl(st.iconUrl);
    setIconFileName(st.iconName);
    if (st.visualEffect) {
      setAuraType(st.visualEffect.type);
      setAuraIntensity(st.visualEffect.intensity ?? 1);
      setAuraCustomUrl(st.visualEffect.customVfxUrl);
      setAuraCustomName(st.visualEffect.customVfxName);
    }
    setGeneratedStatus(JSON.parse(JSON.stringify(st)) as CustomStatusDefinition);
    setSelectedTestStatusId('__preview__');
    setNotification(`Loaded "${st.name}" into the editor boxes. Edit & click Save to update.`);
    setTimeout(() => setNotification(null), 3500);
  };

  const handleUpdateBehavior = (
    idx: number,
    patch: Partial<CustomStatusBehavior>
  ) => {
    if (!generatedStatus) return;
    const nextBehaviors = generatedStatus.behaviors.map((b, i) =>
      i === idx ? { ...b, ...patch } : b
    );
    setGeneratedStatus({ ...generatedStatus, behaviors: nextBehaviors });
  };

  const handleAddBehavior = () => {
    if (!generatedStatus) return;
    const newBeh: CustomStatusBehavior = {
      trigger: 'on_hit_taken',
      action: generatedStatus.category === 'positive' ? 'gain_shield' : 'damage_hp',
      target: 'bearer',
      valueFormula: 'potency',
      consumeCount: 1,
      consumePotency: 0,
      description: 'Custom behavior rule.',
    };
    setGeneratedStatus({
      ...generatedStatus,
      behaviors: [...generatedStatus.behaviors, newBeh],
    });
  };

  const handleRemoveBehavior = (idx: number) => {
    if (!generatedStatus) return;
    setGeneratedStatus({
      ...generatedStatus,
      behaviors: generatedStatus.behaviors.filter((_, i) => i !== idx),
    });
  };

  const handleDeleteStatus = (id: string) => {
    const nextStatuses = { ...(config.customStatuses || {}) };
    delete nextStatuses[id];

    onUpdateConfig({
      ...config,
      customStatuses: nextStatuses,
    });
    if (selectedTestStatusId === id) {
      setSelectedTestStatusId(generatedStatus ? '__preview__' : '');
    }
  };

  const applyDamageWithShield = (f: SandboxFighter, dmg: number): { blocked: number; hpLost: number } => {
    const raw = Math.max(0, Math.round(dmg));
    const blocked = Math.min(f.shield, raw);
    f.shield = Math.max(0, f.shield - blocked);
    const hpLost = Math.min(f.hp, raw - blocked);
    f.hp = Math.max(0, f.hp - hpLost);
    return { blocked, hpLost };
  };

  const runSandboxBehaviors = (
    trigger: CustomStatusDefinition['behaviors'][number]['trigger'],
    bearer: SandboxFighter,
    opponent: SandboxFighter,
    logs: string[],
    damageAccumulator?: { dmgPctDelta: number; baseMod: number; coinMod: number; clashMod: number; speedMod: number }
  ) => {
    if (!activeTestStatus || (bearer.potency <= 0 && bearer.count <= 0)) return;
    for (const beh of activeTestStatus.behaviors) {
      if (beh.trigger !== trigger) continue;
      const val = evaluateCustomStatusFormula(beh.valueFormula, bearer.potency, bearer.count);
      const rounded = Math.round(val);
      const recipient = beh.target === 'opponent' ? opponent : bearer;

      if (beh.action === 'damage_hp' && rounded > 0) {
        const res = applyDamageWithShield(recipient, rounded);
        logs.push(
          `[${activeTestStatus.name} · ${trigger}] ${recipient.name} took ${res.hpLost} HP dmg${res.blocked > 0 ? ` (${res.blocked} blocked)` : ''}`
        );
      } else if (beh.action === 'heal_hp' && rounded > 0) {
        recipient.hp = Math.min(recipient.maxHp, recipient.hp + rounded);
        logs.push(`[${activeTestStatus.name} · ${trigger}] ${recipient.name} healed +${rounded} HP`);
      } else if (beh.action === 'damage_sp' && rounded > 0) {
        recipient.sp = Math.max(-45, Math.min(45, recipient.sp - rounded));
        logs.push(`[${activeTestStatus.name} · ${trigger}] ${recipient.name} lost -${rounded} SP`);
      } else if (beh.action === 'gain_sp' && rounded > 0) {
        recipient.sp = Math.max(-45, Math.min(45, recipient.sp + rounded));
        logs.push(`[${activeTestStatus.name} · ${trigger}] ${recipient.name} gained +${rounded} SP`);
      } else if (beh.action === 'gain_shield' && rounded > 0) {
        recipient.shield += rounded;
        logs.push(`[${activeTestStatus.name} · ${trigger}] ${recipient.name} gained +${rounded} Shield`);
      } else if (beh.action === 'modify_damage_pct' && damageAccumulator) {
        damageAccumulator.dmgPctDelta += val;
        logs.push(
          `[${activeTestStatus.name} · ${trigger}] ${bearer.name} damage modifier ${val >= 0 ? '+' : ''}${Math.round(val)}%`
        );
      } else if (beh.action === 'modify_base_power' && damageAccumulator) {
        damageAccumulator.baseMod += rounded;
      } else if (beh.action === 'modify_coin_power' && damageAccumulator) {
        damageAccumulator.coinMod += rounded;
      } else if (beh.action === 'modify_clash_power' && damageAccumulator) {
        damageAccumulator.clashMod += rounded;
      } else if (beh.action === 'modify_speed' && damageAccumulator) {
        damageAccumulator.speedMod += rounded;
      } else if (beh.action === 'tremor_burst') {
        logs.push(`[${activeTestStatus.name} · ${trigger}] Tremor Burst triggered on ${recipient.name}!`);
      }

      if (beh.consumeCount > 0) {
        bearer.count = Math.max(0, bearer.count - beh.consumeCount);
        if (bearer.count <= 0) bearer.potency = 0;
      }
      if (beh.consumePotency > 0) {
        bearer.potency = Math.max(0, bearer.potency - beh.consumePotency);
        if (bearer.potency <= 0) bearer.count = 0;
      }
    }
  };

  const handleApplyTo = (who: 'dummy' | 'tester') => {
    if (!activeTestStatus) return;
    const addP = Math.max(0, applyPotency);
    const addC = Math.max(0, applyCount);
    if (addP === 0 && addC === 0) return;
    const setter = who === 'dummy' ? setDummy : setTester;
    setter((prev) => ({
      ...prev,
      potency: prev.potency + addP,
      count: prev.count + addC,
    }));
    appendLogs([
      `Applied ${activeTestStatus.name} +${addP} Potency / +${addC} Count to ${who === 'dummy' ? 'Test Dummy' : 'Tester'}.`,
    ]);
  };

  const handleSandboxAttack = (attackerRole: 'dummy' | 'tester') => {
    const nextTester = { ...tester };
    const nextDummy = { ...dummy };
    const atk = attackerRole === 'dummy' ? nextDummy : nextTester;
    const def = attackerRole === 'dummy' ? nextTester : nextDummy;
    const logs: string[] = [];

    const atkPowerMod = { dmgPctDelta: 0, baseMod: 0, coinMod: 0, clashMod: 0, speedMod: 0 };
    if (activeTestStatus) {
      for (const beh of activeTestStatus.behaviors) {
        if (
          (beh.trigger === 'turn_start' || beh.trigger === 'on_coin_flip') &&
          (atk.potency > 0 || atk.count > 0)
        ) {
          const val = Math.round(evaluateCustomStatusFormula(beh.valueFormula, atk.potency, atk.count));
          if (beh.action === 'modify_base_power') atkPowerMod.baseMod += val;
          if (beh.action === 'modify_coin_power') atkPowerMod.coinMod += val;
        }
      }
    }

    let running = Math.max(1, dummyBasePower + atkPowerMod.baseMod);
    const coinP = dummyCoinPower + atkPowerMod.coinMod;
    const coins = Math.max(1, dummyCoinCount);
    let totalHpDmg = 0;

    for (let c = 0; c < coins; c++) {
      const heads = Math.random() < Math.max(0.05, Math.min(0.95, 0.5 + atk.sp * 0.01));
      if (heads) running += coinP;

      runSandboxBehaviors('on_coin_flip', atk, def, logs);

      const atkDmgMod = { dmgPctDelta: 0, baseMod: 0, coinMod: 0, clashMod: 0, speedMod: 0 };
      const defDmgMod = { dmgPctDelta: 0, baseMod: 0, coinMod: 0, clashMod: 0, speedMod: 0 };
      runSandboxBehaviors('on_hit_given', atk, def, logs, atkDmgMod);
      runSandboxBehaviors('on_hit_taken', def, atk, logs, defDmgMod);

      const dmgMult = Math.max(0.1, 1 + (atkDmgMod.dmgPctDelta + defDmgMod.dmgPctDelta) / 100);
      const coinDmg = Math.max(1, Math.round(Math.max(1, running) * dmgMult));
      const res = applyDamageWithShield(def, coinDmg);
      totalHpDmg += res.hpLost;
      logs.push(
        `Coin ${c + 1} (${heads ? 'Heads' : 'Tails'}): ${atk.name} hits ${def.name} for ${res.hpLost} HP${res.blocked > 0 ? ` (${res.blocked} shielded)` : ''}.`
      );
    }

    if (def.hp <= 0) {
      logs.push(`${def.name} reached 0 HP (auto-revived to 150 HP for continued dummy testing).`);
      def.hp = def.maxHp;
    }
    if (atk.hp <= 0) {
      logs.push(`${atk.name} reached 0 HP (auto-revived to 150 HP for continued testing).`);
      atk.hp = atk.maxHp;
    }

    logs.unshift(`--- ${atk.name} attacked ${def.name} (${totalHpDmg} total HP dmg) ---`);
    setTester(nextTester);
    setDummy(nextDummy);
    appendLogs(logs);
  };

  const handleSandboxClash = () => {
    const nextTester = { ...tester };
    const nextDummy = { ...dummy };
    const logs: string[] = [];

    const getMods = (f: SandboxFighter) => {
      let base = 0;
      let coin = 0;
      let clash = 0;
      if (activeTestStatus && (f.potency > 0 || f.count > 0)) {
        for (const b of activeTestStatus.behaviors) {
          const val = Math.round(evaluateCustomStatusFormula(b.valueFormula, f.potency, f.count));
          if (b.action === 'modify_base_power') base += val;
          if (b.action === 'modify_coin_power') coin += val;
          if (b.action === 'modify_clash_power') clash += val;
        }
      }
      return { base, coin, clash };
    };

    const tMod = getMods(nextTester);
    const dMod = getMods(nextDummy);

    const rollSide = (f: SandboxFighter, m: { base: number; coin: number; clash: number }) => {
      let p = dummyBasePower + m.base + m.clash;
      const headsChance = Math.max(0.05, Math.min(0.95, 0.5 + f.sp * 0.01));
      for (let i = 0; i < Math.max(1, dummyCoinCount); i++) {
        if (Math.random() < headsChance) p += dummyCoinPower + m.coin;
      }
      return p;
    };

    const testerRoll = rollSide(nextTester, tMod);
    const dummyRoll = rollSide(nextDummy, dMod);
    const testerWon = testerRoll >= dummyRoll;
    const winner = testerWon ? nextTester : nextDummy;
    const loser = testerWon ? nextDummy : nextTester;

    logs.push(
      `Clash Roll: Tester ${testerRoll} vs Test Dummy ${dummyRoll} -> ${winner.name} wins!`
    );

    runSandboxBehaviors('on_clash_win', winner, loser, logs);
    runSandboxBehaviors('on_clash_lose', loser, winner, logs);

    winner.sp = Math.min(45, winner.sp + 10);
    loser.sp = Math.max(-45, loser.sp - 8);

    const atkDmgMod = { dmgPctDelta: 0, baseMod: 0, coinMod: 0, clashMod: 0, speedMod: 0 };
    const defDmgMod = { dmgPctDelta: 0, baseMod: 0, coinMod: 0, clashMod: 0, speedMod: 0 };
    runSandboxBehaviors('on_hit_given', winner, loser, logs, atkDmgMod);
    runSandboxBehaviors('on_hit_taken', loser, winner, logs, defDmgMod);

    const winPower = testerWon ? testerRoll : dummyRoll;
    const mult = Math.max(0.1, 1 + (atkDmgMod.dmgPctDelta + defDmgMod.dmgPctDelta) / 100);
    const dmg = Math.max(1, Math.round(winPower * mult));
    const dmgRes = applyDamageWithShield(loser, dmg);

    logs.push(
      `${winner.name} strikes ${loser.name} for ${dmgRes.hpLost} HP${dmgRes.blocked > 0 ? ` (${dmgRes.blocked} shielded)` : ''}.`
    );

    if (loser.hp <= 0) loser.hp = loser.maxHp;
    if (winner.hp <= 0) winner.hp = winner.maxHp;

    setTester(nextTester);
    setDummy(nextDummy);
    appendLogs(logs);
  };

  const handleSandboxAdvanceTurn = () => {
    const nextTester = { ...tester };
    const nextDummy = { ...dummy };
    const logs: string[] = [`=== Turn ${sandboxTurn} End -> Turn ${sandboxTurn + 1} Start ===`];

    for (const [f, opp] of [
      [nextDummy, nextTester],
      [nextTester, nextDummy],
    ] as const) {
      runSandboxBehaviors('turn_end', f, opp, logs);
      const decay = activeTestStatus?.decayPerTurn ?? 1;
      if (decay > 0 && f.count > 0) {
        f.count = Math.max(0, f.count - decay);
        if (f.count <= 0) f.potency = 0;
        logs.push(`${f.name}: Turn decay (-${decay} Count -> ${f.potency}/${f.count}).`);
      }

      const startMods = { dmgPctDelta: 0, baseMod: 0, coinMod: 0, clashMod: 0, speedMod: 0 };
      runSandboxBehaviors('turn_start', f, opp, logs, startMods);
      f.speed = Math.max(1, 4 + startMods.speedMod);
      if (startMods.speedMod !== 0) {
        logs.push(`${f.name}: Turn start Speed adjusted to ${f.speed}.`);
      }
      if (f.hp <= 0) {
        logs.push(`${f.name} reached 0 HP (auto-revived to 150 HP for sandbox).`);
        f.hp = f.maxHp;
      }
    }

    setTester(nextTester);
    setDummy(nextDummy);
    setSandboxTurn((t) => t + 1);
    appendLogs(logs);
  };

  const handleResetSandbox = () => {
    setTester(createInitialSandboxFighter('Tester'));
    setDummy(createInitialSandboxFighter('Test Dummy'));
    setSandboxTurn(1);
    setSandboxLogs(['Sandbox reset.']);
  };

  return (
    <div className="space-y-5 text-zinc-100">
      {/* Header Banner */}
      <div className="p-4 rounded-xl bg-gradient-to-r from-purple-950/60 via-zinc-900 to-amber-950/40 border border-purple-800/40 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-purple-600/30 text-purple-400 border border-purple-500/40">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-wide uppercase text-zinc-100">
              Custom Status Effect Studio
            </h2>
            <p className="text-xs text-zinc-400">
              Write your custom status effect mechanics, upload a PNG icon, compile it with AI, and test it live against the Dummy below.
            </p>
          </div>
        </div>
      </div>

      {notification && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-purple-950/80 border border-purple-500/60 text-purple-200 text-sm">
          <CheckCircle2 className="w-4 h-4 text-purple-400 shrink-0" />
          <span>{notification}</span>
        </div>
      )}

      {/* Main Form Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column: Input Form */}
        <div className="lg:col-span-7 space-y-4 bg-zinc-900/80 border border-zinc-800 p-4 md:p-5 rounded-xl">
          <div className="border-b border-zinc-800 pb-3">
            <h3 className="text-sm font-semibold tracking-wide text-zinc-200 uppercase flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" /> Status Definition
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block mb-1">
                Status Name
              </label>
              <input
                type="text"
                value={statusName}
                onChange={(e) => setStatusName(e.target.value)}
                placeholder="Enter status name"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-purple-500"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as 'auto' | 'positive' | 'negative')}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-purple-500"
              >
                <option value="auto">Auto-detect from behavior</option>
                <option value="negative">Debuff (Negative)</option>
                <option value="positive">Buff (Positive)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block mb-1">
              Status Function / Rules
            </label>
            <textarea
              rows={5}
              value={descriptionPrompt}
              onChange={(e) => setDescriptionPrompt(e.target.value)}
              placeholder="Describe how this status effect functions in battle..."
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg p-3 text-sm text-zinc-100 focus:outline-none focus:border-purple-500 font-sans"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block mb-1">
                Upload Custom PNG Icon
              </label>
              <div className="flex items-center gap-3">
                <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer transition-colors shrink-0">
                  <Upload className="w-4 h-4 text-purple-400" />
                  <span>Choose PNG</span>
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    onChange={handleIconUpload}
                    className="hidden"
                  />
                </label>
                {iconDataUrl ? (
                  <div className="flex items-center gap-2">
                    <img
                      src={iconDataUrl}
                      alt="Icon Preview"
                      className="w-9 h-9 rounded object-contain bg-zinc-950 border border-zinc-700 p-0.5"
                    />
                    <span className="text-xs text-zinc-400 truncate max-w-[120px]">
                      {iconFileName || 'custom_icon.png'}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-zinc-500">Optional PNG icon</span>
                )}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block mb-1">
                Theme Color
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {COLOR_OPTIONS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setSelectedColor(col)}
                    className={`w-6 h-6 rounded-full border transition-transform ${
                      selectedColor === col ? 'scale-125 border-white ring-2 ring-purple-400' : 'border-transparent hover:scale-110'
                    }`}
                    style={{ backgroundColor: col }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Visual Effect / Aura Configuration */}
          <div className="p-3 rounded-lg bg-zinc-950/90 border border-purple-900/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-purple-300 uppercase tracking-wider">
                Fighter Visual Effect / Aura
              </span>
              <span className="text-[11px] font-mono-tabular text-zinc-400">
                Intensity {auraIntensity.toFixed(1)}×
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <select
                  value={auraType}
                  onChange={(e) => {
                    const nextType = e.target.value as StatusVisualEffectType | 'auto';
                    setAuraType(nextType);
                    if (generatedStatus && nextType !== 'auto') {
                      setGeneratedStatus({
                        ...generatedStatus,
                        visualEffect: {
                          type: nextType,
                          color: generatedStatus.color,
                          intensity: auraIntensity,
                          ...(nextType === 'custom_image' && auraCustomUrl
                            ? { customVfxUrl: auraCustomUrl, customVfxName: auraCustomName }
                            : {}),
                        },
                      });
                    }
                  }}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                >
                  <option value="auto">Auto-pick Aura from Description</option>
                  <option value="aura_glow">Glowing Energy Aura</option>
                  <option value="flames">Blazing Flames / Embers</option>
                  <option value="sparks">Crackling Lightning Sparks</option>
                  <option value="orbit_rings">Orbiting Rune Rings</option>
                  <option value="frost_mist">Frost Mist &amp; Shards</option>
                  <option value="shadow_smoke">Dark Shadow Smoke</option>
                  <option value="custom_image">Custom Uploaded Aura PNG / GIF</option>
                  <option value="none">No Aura Visual Effect</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0.4}
                  max={1.8}
                  step={0.1}
                  value={auraIntensity}
                  onChange={(e) => {
                    const nextInt = Number(e.target.value);
                    setAuraIntensity(nextInt);
                    if (generatedStatus?.visualEffect) {
                      setGeneratedStatus({
                        ...generatedStatus,
                        visualEffect: {
                          ...generatedStatus.visualEffect,
                          intensity: nextInt,
                        },
                      });
                    }
                  }}
                  className="flex-1 accent-purple-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-medium text-zinc-200 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-purple-400" />
                <span>Upload Aura PNG / GIF</span>
                <input
                  type="file"
                  accept="image/png,image/webp,image/gif,image/jpeg"
                  onChange={handleAuraUpload}
                  className="hidden"
                />
              </label>
              {auraCustomUrl && (
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-300">
                  <img
                    src={auraCustomUrl}
                    alt="Aura preview"
                    className="w-7 h-7 rounded object-contain bg-zinc-900 border border-zinc-700"
                  />
                  <span className="truncate max-w-[140px]">{auraCustomName || 'aura.png'}</span>
                </div>
              )}
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleGenerate}
              className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-purple-600 via-indigo-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-bold tracking-wide uppercase text-sm flex items-center justify-center gap-2 shadow-lg shadow-purple-950/50 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
              <span>{isGenerating ? 'Compiling Status Code with AI...' : 'Generate with AI'}</span>
            </button>
            <button
              type="button"
              onClick={handleCreateBlankEditable}
              className="py-3 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 font-semibold uppercase text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 text-amber-400" />
              <span>Manual Boxes</span>
            </button>
          </div>
        </div>

        {/* Right Column: Compiled Preview */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-zinc-900/80 border border-zinc-800 p-4 md:p-5 rounded-xl space-y-4">
            <div className="border-b border-zinc-800 pb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold tracking-wide text-zinc-200 uppercase flex items-center gap-2">
                <Code2 className="w-4 h-4 text-purple-400" /> Compiled Status Preview
              </h3>
              {generatedStatus && (
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-purple-900/50 border border-purple-700/50 text-purple-300">
                  {generationSource === 'gemini' ? 'Gemini AI Compiled' : 'Local Rule Parser'}
                </span>
              )}
            </div>

            {generationWarning && (
              <div className="flex items-start gap-2 p-2.5 rounded bg-amber-950/60 border border-amber-700/50 text-amber-200 text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>AI server note: {generationWarning}. Compiled locally as fallback.</span>
              </div>
            )}

            {generatedStatus ? (
              <div className="space-y-4">
                <div
                  className="p-3.5 rounded-lg border bg-zinc-950 space-y-3"
                  style={{ borderColor: `${generatedStatus.color}60` }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-12 h-12 rounded-lg flex items-center justify-center shrink-0 border"
                      style={{
                        backgroundColor: `${generatedStatus.color}20`,
                        borderColor: generatedStatus.color,
                      }}
                    >
                      {generatedStatus.iconUrl ? (
                        <img
                          src={generatedStatus.iconUrl}
                          alt={generatedStatus.name}
                          className="w-8 h-8 object-contain"
                        />
                      ) : (
                        <Flame className="w-6 h-6" style={{ color: generatedStatus.color }} />
                      )}
                    </div>

                    <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] uppercase tracking-wider text-zinc-400 block mb-0.5">
                          Name (Editable)
                        </label>
                        <input
                          type="text"
                          value={generatedStatus.name}
                          onChange={(e) =>
                            setGeneratedStatus({
                              ...generatedStatus,
                              name: e.target.value,
                            })
                          }
                          className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs font-bold text-zinc-100 focus:outline-none focus:border-purple-500"
                        />
                      </div>
                      <div className="flex gap-1.5">
                        <div className="flex-1">
                          <label className="text-[10px] uppercase tracking-wider text-zinc-400 block mb-0.5">
                            Type
                          </label>
                          <select
                            value={generatedStatus.category}
                            onChange={(e) =>
                              setGeneratedStatus({
                                ...generatedStatus,
                                category:
                                  e.target.value === 'positive' ? 'positive' : 'negative',
                              })
                            }
                            className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-100 focus:outline-none"
                          >
                            <option value="negative">Negative</option>
                            <option value="positive">Positive</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wider text-zinc-400 block mb-0.5">
                            Color
                          </label>
                          <input
                            type="color"
                            value={generatedStatus.color}
                            onChange={(e) =>
                              setGeneratedStatus({
                                ...generatedStatus,
                                color: e.target.value,
                                visualEffect: generatedStatus.visualEffect
                                  ? {
                                      ...generatedStatus.visualEffect,
                                      color: e.target.value,
                                    }
                                  : undefined,
                              })
                            }
                            className="w-8 h-7 rounded bg-zinc-900 border border-zinc-700 cursor-pointer p-0.5"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Live Fighter Aura Preview */}
                    <div className="shrink-0 flex flex-col items-center gap-1 pl-2 border-l border-zinc-800">
                      <FighterSprite
                        sprite={{ scale: 1, flipX: false }}
                        name={generatedStatus.name}
                        size={52}
                        activeAuras={
                          generatedStatus.visualEffect &&
                          generatedStatus.visualEffect.type !== 'none'
                            ? [
                                {
                                  id: generatedStatus.id,
                                  name: generatedStatus.name,
                                  color: generatedStatus.color,
                                  visualEffect: generatedStatus.visualEffect,
                                },
                              ]
                            : []
                        }
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider text-zinc-400 block mb-0.5">
                      Summary (Editable)
                    </label>
                    <textarea
                      rows={2}
                      value={generatedStatus.summary}
                      onChange={(e) =>
                        setGeneratedStatus({
                          ...generatedStatus,
                          summary: e.target.value,
                        })
                      }
                      className="w-full bg-zinc-900 border border-zinc-700 rounded px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <label className="text-zinc-400">
                      Decay / Turn
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={generatedStatus.decayPerTurn ?? 1}
                        onChange={(e) =>
                          setGeneratedStatus({
                            ...generatedStatus,
                            decayPerTurn: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="mt-0.5 w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-100 font-mono-tabular"
                      />
                    </label>
                    <label className="text-zinc-400">
                      Max Potency
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={generatedStatus.maxPotency ?? 99}
                        onChange={(e) =>
                          setGeneratedStatus({
                            ...generatedStatus,
                            maxPotency: Math.max(1, Number(e.target.value) || 99),
                          })
                        }
                        className="mt-0.5 w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-100 font-mono-tabular"
                      />
                    </label>
                    <label className="text-zinc-400">
                      Max Count
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={generatedStatus.maxCount ?? 99}
                        onChange={(e) =>
                          setGeneratedStatus({
                            ...generatedStatus,
                            maxCount: Math.max(1, Number(e.target.value) || 99),
                          })
                        }
                        className="mt-0.5 w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-100 font-mono-tabular"
                      />
                    </label>
                  </div>
                </div>

                {/* Quick Aura Switcher on Compiled Preview */}
                <div className="flex flex-wrap items-center gap-2 text-xs bg-zinc-950/70 border border-zinc-800 rounded-lg px-3 py-2">
                  <span className="text-zinc-400 font-semibold">Aura VFX:</span>
                  <select
                    value={generatedStatus.visualEffect?.type ?? 'aura_glow'}
                    onChange={(e) => {
                      const nextType = e.target.value as StatusVisualEffectType;
                      setGeneratedStatus({
                        ...generatedStatus,
                        visualEffect: {
                          ...(generatedStatus.visualEffect ?? {}),
                          type: nextType,
                          color: generatedStatus.color,
                          intensity: auraIntensity,
                          ...(nextType === 'custom_image' && auraCustomUrl
                            ? { customVfxUrl: auraCustomUrl, customVfxName: auraCustomName }
                            : {}),
                        },
                      });
                    }}
                    className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-100"
                  >
                    <option value="aura_glow">Glowing Aura</option>
                    <option value="flames">Flames / Embers</option>
                    <option value="sparks">Lightning Sparks</option>
                    <option value="orbit_rings">Orbiting Rings</option>
                    <option value="frost_mist">Frost Mist</option>
                    <option value="shadow_smoke">Shadow Smoke</option>
                    {auraCustomUrl && <option value="custom_image">Custom Aura PNG</option>}
                    <option value="none">None</option>
                  </select>
                </div>

                {/* Editable Behavior Rules */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                      Editable Behavior Rules ({generatedStatus.behaviors.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAddBehavior}
                      className="px-2 py-1 rounded bg-purple-900/60 hover:bg-purple-800 text-[11px] font-semibold text-purple-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Rule
                    </button>
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {generatedStatus.behaviors.map((beh, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded bg-zinc-950/90 border border-zinc-800 text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase text-purple-300">
                            Rule #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveBehavior(idx)}
                            className="text-zinc-500 hover:text-red-400 p-0.5 cursor-pointer"
                            title="Delete Rule"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                          <label className="text-[10px] text-zinc-400">
                            Trigger
                            <select
                              value={beh.trigger}
                              onChange={(e) =>
                                handleUpdateBehavior(idx, {
                                  trigger: e.target.value as CustomStatusTrigger,
                                })
                              }
                              className="mt-0.5 w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-1 text-[11px] text-zinc-100"
                            >
                              {TRIGGER_OPTIONS.map((t) => (
                                <option key={t.value} value={t.value}>
                                  {t.label}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="text-[10px] text-zinc-400">
                            Action
                            <select
                              value={beh.action}
                              onChange={(e) =>
                                handleUpdateBehavior(idx, {
                                  action: e.target.value as CustomStatusAction,
                                })
                              }
                              className="mt-0.5 w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-1 text-[11px] text-zinc-100"
                            >
                              {ACTION_OPTIONS.map((a) => (
                                <option key={a.value} value={a.value}>
                                  {a.label}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="text-[10px] text-zinc-400">
                            Target
                            <select
                              value={beh.target ?? 'bearer'}
                              onChange={(e) =>
                                handleUpdateBehavior(idx, {
                                  target:
                                    e.target.value === 'opponent' ? 'opponent' : 'bearer',
                                })
                              }
                              className="mt-0.5 w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-1 text-[11px] text-zinc-100"
                            >
                              <option value="bearer">Bearer (Holder)</option>
                              <option value="opponent">Opponent</option>
                            </select>
                          </label>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <label className="text-[10px] text-zinc-400 col-span-1">
                            Formula
                            <input
                              type="text"
                              value={beh.valueFormula}
                              onChange={(e) =>
                                handleUpdateBehavior(idx, { valueFormula: e.target.value })
                              }
                              placeholder="potency * 2"
                              className="mt-0.5 w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-1 text-[11px] font-mono text-amber-300"
                            />
                          </label>
                          <label className="text-[10px] text-zinc-400">
                            Consume Cnt
                            <input
                              type="number"
                              min={0}
                              value={beh.consumeCount}
                              onChange={(e) =>
                                handleUpdateBehavior(idx, {
                                  consumeCount: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="mt-0.5 w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-1 text-[11px] font-mono-tabular text-zinc-100"
                            />
                          </label>
                          <label className="text-[10px] text-zinc-400">
                            Consume Pot
                            <input
                              type="number"
                              min={0}
                              value={beh.consumePotency}
                              onChange={(e) =>
                                handleUpdateBehavior(idx, {
                                  consumePotency: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="mt-0.5 w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-1 text-[11px] font-mono-tabular text-zinc-100"
                            />
                          </label>
                        </div>

                        <div>
                          <input
                            type="text"
                            value={beh.description}
                            onChange={(e) =>
                              handleUpdateBehavior(idx, { description: e.target.value })
                            }
                            placeholder="Plain-language explanation of this rule..."
                            className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-[11px] text-zinc-300"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowCode(!showCode)}
                    className="text-xs text-purple-400 hover:text-purple-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>{showCode ? 'Hide Code' : 'View Generated Status Code'}</span>
                  </button>
                  {showCode && (
                    <pre className="mt-2 p-3 bg-black/80 rounded-lg text-[11px] font-mono text-zinc-300 overflow-x-auto max-h-40 border border-zinc-800">
                      {JSON.stringify(generatedStatus, null, 2)}
                    </pre>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleImportToList()}
                  className="w-full py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold tracking-wide uppercase text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Submit &amp; Save to Status Effects List</span>
                </button>
              </div>
            ) : (
              <div className="py-12 text-center text-zinc-500 space-y-2">
                <Sparkles className="w-8 h-8 mx-auto text-zinc-700" />
                <p className="text-xs">
                  Describe your status function on the left and click Generate to inspect compiled behaviors here.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Test Dummy Sandbox */}
      <div className="bg-zinc-900/80 border border-zinc-800 p-4 md:p-5 rounded-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold tracking-wide text-amber-300 uppercase flex items-center gap-2">
              <Swords className="w-4 h-4 text-amber-400" />
              Status Effect Test Dummy Sandbox (Turn {sandboxTurn})
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Apply your custom status to the Dummy or Tester and trigger attacks, clashes, or turns to verify mechanics before battle.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedTestStatusId}
              onChange={(e) => setSelectedTestStatusId(e.target.value)}
              className="bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none"
            >
              {generatedStatus && (
                <option value="__preview__">Preview: {generatedStatus.name}</option>
              )}
              {customList.map((st) => (
                <option key={st.id} value={st.id}>
                  Imported: {st.name}
                </option>
              ))}
              {!generatedStatus && customList.length === 0 && (
                <option value="">No custom status compiled yet</option>
              )}
            </select>
            <button
              type="button"
              onClick={handleResetSandbox}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Fighters Readout */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            {[
              { fighter: tester, role: 'tester' as const, accent: 'border-emerald-800/60' },
              { fighter: dummy, role: 'dummy' as const, accent: 'border-red-800/60' },
            ].map(({ fighter, role, accent }) => {
              const hasActiveTestStatus =
                Boolean(activeTestStatus) &&
                (fighter.potency > 0 || fighter.count > 0) &&
                Boolean(activeTestStatus?.visualEffect) &&
                activeTestStatus?.visualEffect?.type !== 'none';
              return (
                <div
                  key={role}
                  className={`p-3 rounded-lg bg-zinc-950 border ${accent} space-y-2`}
                >
                  <div className="flex items-center gap-3">
                    <FighterSprite
                      sprite={{ scale: 1, flipX: role === 'dummy' }}
                      name={fighter.name}
                      facing={role === 'dummy' ? 'left' : 'right'}
                      size={48}
                      activeAuras={
                        hasActiveTestStatus && activeTestStatus?.visualEffect
                          ? [
                              {
                                id: activeTestStatus.id,
                                name: activeTestStatus.name,
                                color: activeTestStatus.color,
                                visualEffect: activeTestStatus.visualEffect,
                              },
                            ]
                          : []
                      }
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-zinc-100">{fighter.name}</span>
                        <span className="font-mono-tabular text-xs text-zinc-400">
                          SPD {fighter.speed} · SP {fighter.sp >= 0 ? `+${fighter.sp}` : fighter.sp}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs font-mono-tabular">
                        <span className="text-red-300">
                          HP {fighter.hp}/{fighter.maxHp}
                        </span>
                        {fighter.shield > 0 && (
                          <span className="text-cyan-300 inline-flex items-center gap-1">
                            <Shield className="w-3 h-3" /> Shield {fighter.shield}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="h-2 rounded bg-zinc-900 overflow-hidden">
                    <div
                      className="h-full bg-red-600 transition-all"
                      style={{ width: `${Math.max(0, Math.min(100, (fighter.hp / fighter.maxHp) * 100))}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs font-mono-tabular">
                      {activeTestStatus ? (
                        <span style={{ color: activeTestStatus.color }}>
                          {activeTestStatus.name}: {fighter.potency} Pot / {fighter.count} Cnt
                        </span>
                      ) : (
                        <span className="text-zinc-500">No status selected</span>
                      )}
                    </span>
                    <button
                      type="button"
                      disabled={!activeTestStatus}
                      onClick={() => handleApplyTo(role)}
                      className="px-2 py-1 rounded bg-purple-700 hover:bg-purple-600 disabled:opacity-40 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      + Apply Status
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Controls + Combat Log */}
          <div className="lg:col-span-7 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs">
              <label className="block text-zinc-400">
                Potency
                <input
                  type="number"
                  min={0}
                  value={applyPotency}
                  onChange={(e) => setApplyPotency(Number(e.target.value))}
                  className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-100 font-mono-tabular"
                />
              </label>
              <label className="block text-zinc-400">
                Count
                <input
                  type="number"
                  min={0}
                  value={applyCount}
                  onChange={(e) => setApplyCount(Number(e.target.value))}
                  className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-100 font-mono-tabular"
                />
              </label>
              <label className="block text-zinc-400">
                Base Pwr
                <input
                  type="number"
                  min={0}
                  value={dummyBasePower}
                  onChange={(e) => setDummyBasePower(Number(e.target.value))}
                  className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-100 font-mono-tabular"
                />
              </label>
              <label className="block text-zinc-400">
                Coin Pwr
                <input
                  type="number"
                  value={dummyCoinPower}
                  onChange={(e) => setDummyCoinPower(Number(e.target.value))}
                  className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-100 font-mono-tabular"
                />
              </label>
              <label className="block text-zinc-400">
                Coins
                <input
                  type="number"
                  min={1}
                  value={dummyCoinCount}
                  onChange={(e) => setDummyCoinCount(Number(e.target.value))}
                  className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-100 font-mono-tabular"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleSandboxAttack('dummy')}
                className="px-3 py-2 rounded-lg bg-red-900/70 hover:bg-red-800 border border-red-700/60 text-xs font-semibold text-red-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Swords className="w-3.5 h-3.5" /> Dummy Attacks Tester
              </button>
              <button
                type="button"
                onClick={() => handleSandboxAttack('tester')}
                className="px-3 py-2 rounded-lg bg-emerald-900/70 hover:bg-emerald-800 border border-emerald-700/60 text-xs font-semibold text-emerald-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" /> Tester Attacks Dummy
              </button>
              <button
                type="button"
                onClick={handleSandboxClash}
                className="px-3 py-2 rounded-lg bg-amber-800/70 hover:bg-amber-700 border border-amber-600/60 text-xs font-semibold text-amber-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" /> Clash Dummy
              </button>
              <button
                type="button"
                onClick={handleSandboxAdvanceTurn}
                className="px-3 py-2 rounded-lg bg-indigo-900/70 hover:bg-indigo-800 border border-indigo-700/60 text-xs font-semibold text-indigo-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" /> Next Turn
              </button>
            </div>

            <div className="p-3 rounded-lg bg-black/70 border border-zinc-800 h-40 overflow-y-auto space-y-1 font-mono text-[11px] text-zinc-300">
              {sandboxLogs.map((entry, idx) => (
                <div key={idx} className={entry.startsWith('---') || entry.startsWith('===') ? 'text-amber-300 font-semibold pt-1' : ''}>
                  {entry}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Active Custom Statuses in User's Deck/Config */}
      <div className="bg-zinc-900/80 border border-zinc-800 p-4 md:p-5 rounded-xl space-y-4">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold tracking-wide text-zinc-200 uppercase flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-emerald-400" />
              Your Custom Status Effects ({customList.length})
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Available in your Skill Editor inflict dropdown and active during combat.
            </p>
          </div>
        </div>

        {customList.length === 0 ? (
          <div className="py-8 text-center text-zinc-500 text-xs">
            No custom status effects created yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {customList.map((st) => (
              <div
                key={st.id}
                className="p-3.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-zinc-700 transition-colors flex items-start gap-3 relative"
              >
                <div
                  className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border"
                  style={{
                    backgroundColor: `${st.color}20`,
                    borderColor: st.color,
                  }}
                >
                  {st.iconUrl ? (
                    <img src={st.iconUrl} alt={st.name} className="w-6 h-6 object-contain" />
                  ) : (
                    <Flame className="w-5 h-5" style={{ color: st.color }} />
                  )}
                </div>

                <div className="flex-1 min-w-0 pr-6">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-zinc-100 text-sm truncate">{st.name}</span>
                    <span
                      className="text-[9px] font-bold uppercase px-1 py-0.2 rounded"
                      style={{ backgroundColor: `${st.color}30`, color: st.color }}
                    >
                      {st.category}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 line-clamp-2 mt-0.5">{st.summary}</p>
                  <div className="flex items-center gap-2 mt-2 text-[10px] text-zinc-400">
                    <span>{st.behaviors.length} rule(s)</span>
                    <span>·</span>
                    <select
                      value={st.visualEffect?.type ?? 'none'}
                      onChange={(e) => {
                        const nextType = e.target.value as StatusVisualEffectType;
                        const updated: CustomStatusDefinition = {
                          ...st,
                          visualEffect: {
                            ...(st.visualEffect ?? {}),
                            type: nextType,
                            color: st.color,
                            intensity: st.visualEffect?.intensity ?? 1,
                          },
                        };
                        onUpdateConfig({
                          ...config,
                          customStatuses: {
                            ...(config.customStatuses || {}),
                            [st.id]: updated,
                          },
                        });
                      }}
                      className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-[10px] text-purple-300 focus:outline-none"
                      title="Change Aura Visual Effect"
                    >
                      <option value="none">Aura: None</option>
                      <option value="aura_glow">Aura: Glow</option>
                      <option value="flames">Aura: Flames</option>
                      <option value="sparks">Aura: Sparks</option>
                      <option value="orbit_rings">Aura: Rings</option>
                      <option value="frost_mist">Aura: Frost</option>
                      <option value="shadow_smoke">Aura: Shadow</option>
                      {st.visualEffect?.customVfxUrl && (
                        <option value="custom_image">Aura: Custom PNG</option>
                      )}
                    </select>
                  </div>
                </div>

                <div className="absolute top-2.5 right-2.5 flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleEditExistingStatus(st)}
                    title="Edit Status in Studio"
                    className="text-zinc-500 hover:text-amber-300 p-1 rounded hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteStatus(st.id)}
                    title="Delete Custom Status"
                    className="text-zinc-600 hover:text-red-400 p-1 rounded hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
