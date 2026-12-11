import { Plus, Shield, Sparkles, Trash2 } from 'lucide-react';
import type {
  AttackType,
  CombatPassive,
  GameConfig,
  PassiveConditionType,
  PassiveEffectType,
  PassiveStatusTrigger,
  StatusKey,
} from '../shared/gameTypes.ts';
import {
  DEFAULT_RESISTANCES,
  STATUS_META,
  formatPassiveEffectSummary,
  getResistanceTag,
  isStatusPassiveEffectType,
} from '../shared/gameConfig.ts';

interface PassivesMakerPanelProps {
  config: GameConfig;
  availableStatuses: StatusKey[];
  onCommitConfig: (nextConfig: GameConfig) => void;
}

const CONDITION_LABELS: Array<{ id: PassiveConditionType; label: string }> = [
  { id: 'always', label: 'Always Active' },
  { id: 'status_threshold', label: 'Status ≥ Threshold' },
  { id: 'hp_below_pct', label: 'HP ≤ % Threshold' },
  { id: 'hp_above_pct', label: 'HP ≥ % Threshold' },
  { id: 'sp_above', label: 'SP ≥ Threshold' },
  { id: 'sp_below', label: 'SP ≤ Threshold' },
];

const EFFECT_LABELS: Array<{ id: PassiveEffectType; label: string }> = [
  { id: 'on_hit_inflict_status', label: 'On Hit: Inflict Status on Target' },
  { id: 'on_hit_gain_status', label: 'On Hit: Gain Status on Self' },
  { id: 'on_hit_tremor_burst', label: 'On Hit: Trigger Tremor Burst' },
  { id: 'on_hit_taken_inflict_status', label: 'When Hit: Inflict Status on Attacker' },
  { id: 'on_clash_win_inflict_status', label: 'Clash Win: Inflict Status on Target' },
  { id: 'on_clash_win_gain_status', label: 'Clash Win: Gain Status on Self' },
  { id: 'turn_start_gain_status', label: 'Turn Start: Gain Status on Self' },
  { id: 'turn_start_inflict_status', label: 'Turn Start: Inflict Status on Enemies' },
  { id: 'turn_end_gain_status', label: 'Turn End: Gain Status on Self' },
  { id: 'bonus_base_power', label: '+ Base Power' },
  { id: 'bonus_coin_power', label: '+ Coin Power' },
  { id: 'bonus_clash_power', label: '+ Clash Power' },
  { id: 'bonus_damage_pct', label: '+ Damage Dealt %' },
  { id: 'unbreakable_bonus_dmg_pct', label: '+ Unbreakable Cracked Damage %' },
  { id: 'damage_reduction_pct', label: 'Incoming Damage Reduction %' },
  { id: 'on_clash_win_heal_hp', label: 'On Clash Win: Heal HP' },
  { id: 'on_clash_win_gain_sp', label: 'On Clash Win: Gain SP' },
  { id: 'turn_start_gain_shield', label: 'Turn Start: Gain Shield' },
  { id: 'turn_start_heal_hp', label: 'Turn Start: Heal HP' },
  { id: 'turn_start_gain_sp', label: 'Turn Start: Gain SP' },
];

const STATUS_TRIGGER_LABELS: Array<{ id: PassiveStatusTrigger; label: string }> = [
  { id: 'on_hit', label: 'On Hit' },
  { id: 'on_clash_win', label: 'On Clash Win' },
  { id: 'when_hit', label: 'When Hit' },
  { id: 'turn_start', label: 'Turn Start' },
  { id: 'turn_end', label: 'Turn End' },
];

export function PassivesMakerPanel({
  config,
  availableStatuses,
  onCommitConfig,
}: PassivesMakerPanelProps) {
  const passives = config.passives ?? [];
  const res = config.playerResistances ?? DEFAULT_RESISTANCES;

  const getStatusLabel = (st: string) =>
    STATUS_META[st]?.label ?? config.customStatuses?.[st]?.name ?? st;

  const updatePassives = (nextPassives: CombatPassive[]) => {
    onCommitConfig({
      ...config,
      passives: nextPassives,
    });
  };

  const handleAddPassive = () => {
    const defaultStatus = availableStatuses[0] ?? 'burn';
    const next: CombatPassive = {
      id: `passive_${Date.now().toString(36)}`,
      name: `Combat Passive ${passives.length + 1}`,
      description: 'Grants status effects and combat bonuses in battle.',
      enabled: true,
      conditionType: 'always',
      conditionValue: 0,
      conditionStatus: defaultStatus,
      conditionSubject: 'self',
      conditionMetric: 'potency',
      effectType: 'on_hit_inflict_status',
      effectValue: 2,
      effectCount: 1,
      effectStatus: defaultStatus,
      attackTypeFilter: 'all',
    };
    updatePassives([...passives, next]);
  };

  const handleUpdate = (idx: number, patch: Partial<CombatPassive>) => {
    const next = passives.map((p, i) => (i === idx ? { ...p, ...patch } : p));
    updatePassives(next);
  };

  const handleDelete = (idx: number) => {
    updatePassives(passives.filter((_, i) => i !== idx));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Left: Passives Builder List */}
      <div className="lg:col-span-8 rounded bg-[#16080b] p-3.5 sm:p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c1116] pb-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[#facc15] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#facc15]" />
              Combat Passives Maker ({passives.length})
            </h3>
            <p className="text-xs text-[#cbb5a2]">
              Build combat passives with status effects, status thresholds, and power bonuses. Active passives apply automatically in battle and show in fighter previews.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddPassive}
            className="px-3 py-1.5 rounded text-xs font-semibold bg-[#eab308] hover:bg-[#facc15] text-[#080607] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> New Passive
          </button>
        </div>

        {passives.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#a88b7f]">
            No passives created yet. Click &quot;New Passive&quot; to build passives with status effects for your loadout.
          </div>
        ) : (
          <div className="space-y-3">
            {passives.map((p, idx) => {
              const isStatusMain = isStatusPassiveEffectType(p.effectType);
              const attached = p.statusEffect;
              return (
                <div
                  key={p.id}
                  className={`rounded bg-[#0a0607] p-3 space-y-2.5 border ${
                    p.enabled === false ? 'border-[#2c1116] opacity-60' : 'border-[#3b151a]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={p.enabled !== false}
                        onChange={(e) => handleUpdate(idx, { enabled: e.target.checked })}
                        title="Enable or disable passive"
                        className="accent-[#eab308] cursor-pointer"
                      />
                      <input
                        type="text"
                        value={p.name}
                        maxLength={36}
                        onChange={(e) => handleUpdate(idx, { name: e.target.value })}
                        className="flex-1 min-w-0 px-2.5 py-1 rounded bg-[#16080b] text-xs font-semibold text-[#fef08a] focus:outline-none focus:ring-1 focus:ring-[#eab308]"
                        placeholder="Passive name"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(idx)}
                      className="text-xs text-[#fca5a5] hover:text-[#fecaca] inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[#2a0c11] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>

                  <input
                    type="text"
                    value={p.description}
                    maxLength={140}
                    onChange={(e) => handleUpdate(idx, { description: e.target.value })}
                    className="w-full px-2.5 py-1 rounded bg-[#16080b] text-xs text-[#e8d9cb] focus:outline-none"
                    placeholder="Passive flavor / summary text shown in previews"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
                    <div className="sm:col-span-4">
                      <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                        Trigger Condition
                      </label>
                      <select
                        value={p.conditionType}
                        onChange={(e) =>
                          handleUpdate(idx, {
                            conditionType: e.target.value as PassiveConditionType,
                          })
                        }
                        className="w-full px-2 py-1.5 rounded bg-[#220b0f] text-[#f5ebd6]"
                      >
                        {CONDITION_LABELS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {p.conditionType === 'status_threshold' && (
                      <>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            Check On
                          </label>
                          <select
                            value={p.conditionSubject ?? 'self'}
                            onChange={(e) =>
                              handleUpdate(idx, {
                                conditionSubject: e.target.value as 'self' | 'target',
                              })
                            }
                            className="w-full px-2 py-1.5 rounded bg-[#220b0f] text-[#f5ebd6]"
                          >
                            <option value="self">Self</option>
                            <option value="target">Target</option>
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            Condition Status
                          </label>
                          <select
                            value={p.conditionStatus ?? 'burn'}
                            onChange={(e) =>
                              handleUpdate(idx, { conditionStatus: e.target.value as StatusKey })
                            }
                            className="w-full px-2 py-1.5 rounded bg-[#220b0f] text-[#f5ebd6]"
                          >
                            {availableStatuses.map((st) => (
                              <option key={st} value={st}>
                                {getStatusLabel(st)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-1">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            Stat
                          </label>
                          <select
                            value={p.conditionMetric ?? 'potency'}
                            onChange={(e) =>
                              handleUpdate(idx, {
                                conditionMetric: e.target.value as 'potency' | 'count',
                              })
                            }
                            className="w-full px-1.5 py-1.5 rounded bg-[#220b0f] text-[#f5ebd6]"
                          >
                            <option value="potency">Pot</option>
                            <option value="count">Cnt</option>
                          </select>
                        </div>
                      </>
                    )}

                    {p.conditionType !== 'always' && (
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                          Threshold
                        </label>
                        <input
                          type="number"
                          min={-45}
                          max={100}
                          value={p.conditionValue ?? 0}
                          onChange={(e) =>
                            handleUpdate(idx, { conditionValue: Number(e.target.value) })
                          }
                          className="w-full px-2 py-1.5 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                        />
                      </div>
                    )}

                    <div className="sm:col-span-5">
                      <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                        Passive Effect
                      </label>
                      <select
                        value={p.effectType}
                        onChange={(e) => {
                          const nextType = e.target.value as PassiveEffectType;
                          handleUpdate(idx, {
                            effectType: nextType,
                            effectStatus: p.effectStatus ?? availableStatuses[0] ?? 'burn',
                            effectCount: p.effectCount ?? 1,
                          });
                        }}
                        className="w-full px-2 py-1.5 rounded bg-[#220b0f] text-[#facc15]"
                      >
                        {EFFECT_LABELS.map((ef) => (
                          <option key={ef.id} value={ef.id}>
                            {ef.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                        {isStatusMain ? 'Potency' : 'Amount'}
                      </label>
                      <input
                        type="number"
                        min={isStatusMain ? 0 : undefined}
                        value={p.effectValue}
                        onChange={(e) =>
                          handleUpdate(idx, { effectValue: Number(e.target.value) })
                        }
                        className="w-full px-2 py-1.5 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                      />
                    </div>

                    {isStatusMain && (
                      <>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            Count
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={p.effectCount ?? 1}
                            onChange={(e) =>
                              handleUpdate(idx, { effectCount: Number(e.target.value) })
                            }
                            className="w-full px-2 py-1.5 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            Status Effect
                          </label>
                          <select
                            value={p.effectStatus ?? 'burn'}
                            onChange={(e) =>
                              handleUpdate(idx, { effectStatus: e.target.value as StatusKey })
                            }
                            className="w-full px-2 py-1.5 rounded bg-[#220b0f] text-[#f5ebd6]"
                          >
                            {availableStatuses.map((st) => (
                              <option key={st} value={st}>
                                {getStatusLabel(st)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}

                    <div className="sm:col-span-3">
                      <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                        Attack Filter
                      </label>
                      <select
                        value={p.attackTypeFilter ?? 'all'}
                        onChange={(e) =>
                          handleUpdate(idx, {
                            attackTypeFilter: e.target.value as 'all' | AttackType,
                          })
                        }
                        className="w-full px-2 py-1.5 rounded bg-[#220b0f] text-[#f5ebd6]"
                      >
                        <option value="all">All Types</option>
                        <option value="slash">Slash Only</option>
                        <option value="pierce">Pierce Only</option>
                        <option value="blunt">Blunt Only</option>
                      </select>
                    </div>
                  </div>

                  {/* Optional Attached Status Effect (works on any passive) */}
                  <div className="pt-2 border-t border-[#261015] space-y-2">
                    <label className="inline-flex items-center gap-2 text-[11px] text-[#fde68a] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(attached?.enabled)}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          handleUpdate(idx, {
                            statusEffect: {
                              enabled,
                              trigger: attached?.trigger ?? 'on_hit',
                              target: attached?.target ?? 'target',
                              status: attached?.status ?? availableStatuses[0] ?? 'burn',
                              potency: attached?.potency ?? 2,
                              count: attached?.count ?? 1,
                            },
                          });
                        }}
                        className="accent-[#f97316]"
                      />
                      <span>Attach Additional Status Effect</span>
                    </label>

                    {attached?.enabled && (
                      <div className="grid grid-cols-2 sm:grid-cols-12 gap-1.5 text-xs bg-[#14070a] p-2 rounded">
                        <div className="sm:col-span-3">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            When
                          </label>
                          <select
                            value={attached.trigger}
                            onChange={(e) =>
                              handleUpdate(idx, {
                                statusEffect: {
                                  ...attached,
                                  trigger: e.target.value as PassiveStatusTrigger,
                                },
                              })
                            }
                            className="w-full px-1.5 py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                          >
                            {STATUS_TRIGGER_LABELS.map((tr) => (
                              <option key={tr.id} value={tr.id}>
                                {tr.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            Recipient
                          </label>
                          <select
                            value={attached.target}
                            onChange={(e) =>
                              handleUpdate(idx, {
                                statusEffect: {
                                  ...attached,
                                  target: e.target.value as 'self' | 'target',
                                },
                              })
                            }
                            className="w-full px-1.5 py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                          >
                            <option value="target">Target</option>
                            <option value="self">Self</option>
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            Status
                          </label>
                          <select
                            value={attached.status}
                            onChange={(e) =>
                              handleUpdate(idx, {
                                statusEffect: {
                                  ...attached,
                                  status: e.target.value as StatusKey,
                                },
                              })
                            }
                            className="w-full px-1.5 py-1 rounded bg-[#220b0f] text-[#f5ebd6]"
                          >
                            {availableStatuses.map((st) => (
                              <option key={st} value={st}>
                                {getStatusLabel(st)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            Potency
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={attached.potency}
                            onChange={(e) =>
                              handleUpdate(idx, {
                                statusEffect: {
                                  ...attached,
                                  potency: Number(e.target.value),
                                },
                              })
                            }
                            className="w-full px-1.5 py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] text-[#cbb5a2] mb-0.5">
                            Count
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={attached.count}
                            onChange={(e) =>
                              handleUpdate(idx, {
                                statusEffect: {
                                  ...attached,
                                  count: Number(e.target.value),
                                },
                              })
                            }
                            className="w-full px-1.5 py-1 rounded bg-[#220b0f] text-[#f5ebd6] font-mono-tabular"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Live Resistance & Passives Card Preview */}
      <div className="lg:col-span-4 rounded bg-[#16080b] p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center gap-2 border-b border-[#2c1116] pb-2.5">
          <Shield className="w-4 h-4 text-[#facc15]" />
          <h3 className="font-display text-sm font-semibold text-[#facc15]">
            Fighter Resistance &amp; Passives Preview
          </h3>
        </div>

        <div>
          <div className="text-[11px] font-semibold text-[#cbb5a2] mb-1.5">
            Resistances
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-xs">
            {(['slash', 'pierce', 'blunt'] as const).map((atk) => {
              const mult = res[atk] ?? 1;
              const tag = getResistanceTag(mult);
              return (
                <div
                  key={atk}
                  className={`rounded px-2 py-1.5 text-center ${
                    tag.tone === 'weak'
                      ? 'bg-[#3b0f14] text-[#fca5a5]'
                      : tag.tone === 'resist'
                        ? 'bg-[#0c2330] text-[#7dd3fc]'
                        : 'bg-[#220b0f] text-[#e8d9cb]'
                  }`}
                >
                  <div className="capitalize text-[10px]">{atk}</div>
                  <div className="font-mono-tabular font-bold">{tag.label}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <div className="text-[11px] font-semibold text-[#cbb5a2] mb-1.5">
            Active Passives ({passives.filter((p) => p.enabled !== false).length})
          </div>
          {passives.filter((p) => p.enabled !== false).length === 0 ? (
            <div className="text-xs text-[#a88b7f] bg-[#0a0607] rounded p-2.5">
              No active passives.
            </div>
          ) : (
            <div className="space-y-1.5">
              {passives
                .filter((p) => p.enabled !== false)
                .map((p) => (
                  <div key={p.id} className="rounded bg-[#0a0607] p-2.5 space-y-1">
                    <div className="text-xs font-semibold text-[#fef08a] truncate">
                      {p.name}
                    </div>
                    <div className="font-mono-tabular text-[11px] text-[#34d399]">
                      {formatPassiveEffectSummary(p, config.customStatuses)}
                    </div>
                    {p.description && (
                      <p className="text-[11px] text-[#cbb5a2] leading-snug">
                        {p.description}
                      </p>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

