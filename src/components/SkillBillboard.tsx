import { RotateCw, Shield, ShieldAlert, Swords, Wind, Zap } from 'lucide-react';
import type {
  AttackType,
  CoinFlipResult,
  Skill,
  SkillBillboardStyle,
  SkillConditional,
} from '../shared/gameTypes.ts';
import {
  SIN_COLORS,
  SIN_ORDER,
  STATUS_META,
  formatJointComboSummary,
  formatSkillAppearCondition,
  skillUsesAttackType,
} from '../shared/gameConfig.ts';

interface SkillBillboardProps {
  skill: Skill;
  style: SkillBillboardStyle;
  activePower?: number;
  flips?: CoinFlipResult[];
  brokenCoins?: number;
  isWinner?: boolean | null;
  compact?: boolean;
  dense?: boolean;
}

function AttackTypeIcon({ skill }: { skill: Skill }) {
  const cat = skill.skillCategory ?? 'attack';
  if (cat === 'guard') return <Shield className="w-3 h-3 shrink-0 text-[#38bdf8]" />;
  if (cat === 'clashable_guard') {
    return <Shield className="w-3 h-3 shrink-0 text-[#22d3ee]" />;
  }
  if (cat === 'evade') return <Wind className="w-3 h-3 shrink-0 text-[#34d399]" />;
  if (cat === 'counter') return <RotateCw className="w-3 h-3 shrink-0 text-[#fb923c]" />;
  if (cat === 'clashable_counter') {
    return <RotateCw className="w-3 h-3 shrink-0 text-[#f59e0b]" />;
  }
  const type: AttackType = skill.attackType;
  if (type === 'slash') return <Swords className="w-3 h-3 shrink-0" />;
  if (type === 'pierce') return <Zap className="w-3 h-3 shrink-0" />;
  return <ShieldAlert className="w-3 h-3 shrink-0" />;
}

function formatConditionalShort(c: SkillConditional): string {
  const st = STATUS_META[c.status]?.label ?? c.status;
  const met = c.metric === 'count' ? 'Cnt' : 'Pot';
  const subj = c.subject === 'self' ? 'Self' : 'Tgt';
  const trig = c.trigger ?? 'status_threshold';

  let condPrefix = '';
  if (trig === 'status_threshold') {
    condPrefix = `${subj} ${st} ${met} ≥${c.threshold}`;
  } else {
    const trigLabel: Record<string, string> = {
      on_hit_without_cracking: 'Hit (Uncracked)',
      on_hit_cracked: 'Hit (Cracked)',
      on_reuse: 'On Reuse',
      on_heads: 'On Heads',
      on_clash_win: 'Clash Win',
      on_clash_lose: 'Clash Lose',
    };
    condPrefix =
      c.threshold > 0
        ? `${trigLabel[trig] ?? trig} + ${subj} ${st} ≥${c.threshold}`
        : trigLabel[trig] ?? trig;
  }

  let reward = '';
  switch (c.rewardType) {
    case 'bonus_base_power':
      reward = `+${c.rewardValue} Base`;
      break;
    case 'bonus_coin_power':
      reward = `+${c.rewardValue} Coin`;
      break;
    case 'bonus_clash_power':
      reward = `+${c.rewardValue} Clash`;
      break;
    case 'bonus_damage_pct':
      reward = `+${c.rewardValue}% Dmg`;
      break;
    case 'inflict_status':
      reward = `+${c.rewardValue} ${STATUS_META[c.rewardStatus ?? 'burn']?.label ?? c.rewardStatus}`;
      break;
    case 'gain_status':
      reward = `Self +${c.rewardValue} ${STATUS_META[c.rewardStatus ?? 'charge']?.label ?? c.rewardStatus}`;
      break;
    case 'tremor_burst':
      reward = `Tremor Burst ×${c.rewardValue}`;
      break;
    case 'heal_hp':
      reward = `Heal +${c.rewardValue}`;
      break;
    case 'gain_sp':
      reward = `+${c.rewardValue} SP`;
      break;
    case 'gain_shield':
      reward = `+${c.rewardValue} Shield`;
      break;
  }
  const consume = c.consumeAmount ? ` (-${c.consumeAmount})` : '';
  return `${condPrefix} → ${reward}${consume}`;
}

export function SkillBillboard({
  skill,
  style,
  activePower,
  flips,
  brokenCoins = 0,
  isWinner = null,
  compact = false,
  dense = false,
}: SkillBillboardProps) {
  const sin = SIN_COLORS[skill.affinity];
  const displayPower =
    activePower !== undefined
      ? activePower
      : skill.basePower + Math.max(0, skill.coinPower) * skill.coinCount;

  const coinArray = Array.from({ length: skill.coinCount });
  const cat = skill.skillCategory ?? 'attack';

  return (
    <div
      className={`rounded overflow-hidden transition-transform duration-150 ${
        isWinner === true
          ? 'ring-2 ring-[#facc15]'
          : isWinner === false
            ? 'opacity-60'
            : ''
      }`}
      style={{
        backgroundColor: style.backgroundColor || '#220b0f',
        color: style.textColor || '#fef08a',
        transform: `scale(${compact ? style.scale * 0.92 : style.scale})`,
        boxShadow:
          style.glowIntensity > 0
            ? `0 0 ${Math.round(style.glowIntensity * 18)}px ${sin.primary}44`
            : undefined,
      }}
    >
      {style.showAffinityBar && (
        <div
          className="h-0.5 w-full"
          style={{ backgroundColor: sin.primary }}
        />
      )}

      <div className={`${dense ? 'px-2 py-1' : 'px-2.5 py-1.5'} flex items-center justify-between gap-2 bg-black/25`}>
        <div className="flex items-center gap-1.5 min-w-0">
          <span style={{ color: sin.primary }}>
            <AttackTypeIcon skill={skill} />
          </span>
          <span className="text-xs font-semibold truncate">{skill.name}</span>
          {skill.isEgo && (
            <span
              className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded shrink-0 tracking-wider"
              style={{
                backgroundColor: `${sin.primary}38`,
                color: '#fef08a',
                border: `1px solid ${sin.primary}99`,
              }}
            >
              E.G.O
            </span>
          )}
          {cat !== 'attack' && (
            <span
              className={`text-[9px] font-bold uppercase px-1 rounded shrink-0 ${
                cat === 'guard'
                  ? 'bg-[#0c4a6e] text-[#7dd3fc]'
                  : cat === 'clashable_guard'
                    ? 'bg-[#164e63] text-[#67e8f9] ring-1 ring-[#22d3ee]/40'
                    : cat === 'evade'
                      ? 'bg-[#064e3b] text-[#6ee7b7]'
                      : cat === 'clashable_counter'
                        ? 'bg-[#78350f] text-[#fde68a] ring-1 ring-[#f59e0b]/40'
                        : 'bg-[#7c2d12] text-[#fdba74]'
              }`}
            >
              {cat === 'clashable_guard'
                ? 'Clash Guard'
                : cat === 'clashable_counter'
                  ? 'Clash Counter'
                  : cat}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span
            className="font-mono-tabular text-sm font-bold leading-none"
            style={{ color: activePower !== undefined ? '#fde047' : '#facc15' }}
          >
            {displayPower}
          </span>
        </div>
      </div>

      <div className={dense ? 'px-2 py-1.5 space-y-1' : 'px-2.5 py-1.5 space-y-1'}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center flex-wrap gap-1 min-w-0">
            {coinArray.map((_, idx) => {
              const coinCfg = skill.coinConfigs?.[idx];
              const isUnbreakable = Boolean(coinCfg?.unbreakable);
              const isReusable = Boolean(coinCfg?.reusable);
              const isBroken = idx >= skill.coinCount - brokenCoins;
              const flip = flips?.[idx];
              const isHeads = flip ? flip.isHeads : null;

              const shapeClass =
                style.coinShape === 'circle'
                  ? 'rounded-full'
                  : style.coinShape === 'diamond'
                    ? 'rotate-45 rounded-[2px] scale-90'
                    : 'rounded-sm';

              let coinBg = isUnbreakable
                ? 'bg-[#b91c1c] text-white ring-1 ring-[#f87171]'
                : 'bg-[#3b151a] text-[#fde68a]';

              if (isBroken) {
                coinBg = isUnbreakable
                  ? 'bg-[#450a0a] text-[#fca5a5] ring-1 ring-[#ef4444]'
                  : 'bg-[#12080a] text-[#6b474b] line-through opacity-40';
              } else if (isHeads === true) {
                coinBg = isUnbreakable
                  ? 'bg-[#ef4444] text-white ring-2 ring-[#fef08a] animate-coin-spin'
                  : 'bg-[#eab308] text-[#080607] animate-coin-spin';
              } else if (isHeads === false) {
                coinBg = isUnbreakable
                  ? 'bg-[#7f1d1d] text-[#fecaca] ring-1 ring-[#ef4444]'
                  : 'bg-[#14090b] text-[#a88b7f]';
              }

              const coinSizeClass =
                dense || skill.coinCount > 5
                  ? 'w-3.5 h-3.5 text-[8px]'
                  : 'w-4 h-4 text-[9px]';

              const titleParts = [
                isUnbreakable ? 'Unbreakable Coin (Red)' : 'Normal Coin',
                isReusable ? `Reusable ×${coinCfg?.maxReuses ?? 1}` : '',
                isBroken ? (isUnbreakable ? 'Cracked (Still Fires!)' : 'Shattered') : '',
              ].filter(Boolean);

              return (
                <div
                  key={idx}
                  className={`relative ${coinSizeClass} flex items-center justify-center font-mono-tabular font-bold shrink-0 ${shapeClass} ${coinBg}`}
                  title={titleParts.join(' · ')}
                >
                  {isBroken && !isUnbreakable
                    ? '×'
                    : isBroken && isUnbreakable
                      ? '!'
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

          {style.showFormula && (
            <span className="font-mono-tabular text-[10px] whitespace-nowrap shrink-0 opacity-80">
              {skill.basePower} {skill.coinPower >= 0 ? `+${skill.coinPower}` : skill.coinPower} × {skill.coinCount}
            </span>
          )}
        </div>

        {style.showEffects && !compact && (
          <div className="space-y-0.5 text-[10px] opacity-85 leading-tight">
            {skill.isEgo &&
              skill.egoCost &&
              SIN_ORDER.some((s) => (skill.egoCost?.[s] ?? 0) > 0) && (
                <div className="flex items-center flex-wrap gap-1 pb-0.5">
                  <span className="text-[9px] uppercase tracking-wider text-[#fde68a]/80 font-bold">
                    Cost:
                  </span>
                  {SIN_ORDER.map((sKey) => {
                    const amt = skill.egoCost?.[sKey] ?? 0;
                    if (amt <= 0) return null;
                    const sCol = SIN_COLORS[sKey];
                    return (
                      <span
                        key={sKey}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-mono-tabular font-bold"
                        style={{
                          backgroundColor: `${sCol.primary}30`,
                          color: '#fef08a',
                          border: `1px solid ${sCol.primary}88`,
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: sCol.primary }}
                        />
                        {sCol.label} ×{amt}
                      </span>
                    );
                  })}
                </div>
              )}
            <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5">
              <span>{sin.label}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">
                {cat === 'attack'
                  ? skill.attackType
                  : cat === 'clashable_guard'
                    ? 'Clash Guard'
                    : cat === 'clashable_counter'
                      ? `Clash Counter (${skill.attackType})`
                      : cat === 'counter'
                        ? `Counter (${skill.attackType})`
                        : skillUsesAttackType(skill)
                          ? `${cat} (${skill.attackType})`
                          : cat}
              </span>
              {(skill.attackWeight ?? 1) > 1 && (
                <span>
                  <span aria-hidden="true">· </span>
                  <span className="text-[#f97316] font-semibold">
                    Wt ×{skill.attackWeight}
                  </span>
                </span>
              )}
              {skill.effects.statusApplications.map((app, i) => {
                const meta = STATUS_META[app.status] ?? { label: app.status, color: '#a855f7' };
                const coinTag =
                  app.coinIndex !== undefined ? `C${app.coinIndex + 1} ` : 'All ';
                return (
                  <span key={i} className="inline-flex items-center gap-1">
                    <span aria-hidden="true">·</span>
                    <span style={{ color: meta.color }}>
                      {coinTag}
                      {app.target === 'self' ? 'Self ' : ''}
                      {meta.label} +{app.potency}/{app.count}
                    </span>
                  </span>
                );
              })}
              {skill.effects.tremorBurst ? (
                <span>
                  <span aria-hidden="true">· </span>
                  <span className="text-[#facc15]">
                    Tremor Burst ×{skill.effects.tremorBurst}
                  </span>
                </span>
              ) : null}
              {skill.effects.healOnHit ? (
                <span>
                  <span aria-hidden="true">· </span>
                  <span className="text-[#4ade80]">
                    Heal +{skill.effects.healOnHit}
                  </span>
                </span>
              ) : null}
              {skill.effects.onClashWinSp ? (
                <span>
                  <span aria-hidden="true">· </span>
                  <span className="text-[#38bdf8]">
                    Clash Win +{skill.effects.onClashWinSp} SP
                  </span>
                </span>
              ) : null}
              {(skill.effects.supportApplications ?? []).map((sup, i) => {
                const coinTag =
                  sup.coinIndex !== undefined ? `C${sup.coinIndex + 1} ` : 'All ';
                const label =
                  sup.kind === 'heal_hp'
                    ? `+${sup.amount} HP`
                    : sup.kind === 'gain_shield'
                      ? `+${sup.amount} Shield`
                      : `+${sup.amount} SP`;
                return (
                  <span key={`sup-${i}`} className="inline-flex items-center gap-1">
                    <span aria-hidden="true">·</span>
                    <span
                      style={{
                        color:
                          sup.kind === 'heal_hp'
                            ? '#4ade80'
                            : sup.kind === 'gain_shield'
                              ? '#22d3ee'
                              : '#38bdf8',
                      }}
                    >
                      {coinTag}
                      {sup.target === 'self' ? 'Self ' : 'Tgt '}
                      {label}
                    </span>
                  </span>
                );
              })}
            </div>

            {skill.conditionals && skill.conditionals.length > 0 && (
              <div className="text-[10px] text-[#fde68a]/90 leading-tight truncate">
                {skill.conditionals.map((c) => formatConditionalShort(c)).join(' · ')}
              </div>
            )}

            {skill.appearCondition && skill.appearCondition.type !== 'always' && (
              <div className="text-[10px] text-[#7dd3fc] font-medium leading-tight truncate">
                Only appears: {formatSkillAppearCondition(skill.appearCondition)}
              </div>
            )}

            {skill.jointCombo && skill.jointCombo.mode !== 'none' && (
              <div className="text-[10px] text-[#d8b4fe] font-medium leading-tight truncate">
                {formatJointComboSummary(skill.jointCombo)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
