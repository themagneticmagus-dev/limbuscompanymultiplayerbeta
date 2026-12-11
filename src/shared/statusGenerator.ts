import type {
  CustomStatusAction,
  CustomStatusBehavior,
  CustomStatusDefinition,
  CustomStatusTrigger,
  StatusVisualEffect,
  StatusVisualEffectType,
} from './gameTypes.ts';

/**
 * Safely evaluates arithmetic formulas using potency and count variables,
 * supporting +, -, *, /, parentheses, unary minus, and min(a,b)/max(a,b) without eval.
 */
export function evaluateCustomStatusFormula(
  formula: string,
  potency: number,
  count: number
): number {
  if (!formula || typeof formula !== 'string') return 0;

  let expr = formula
    .trim()
    .toLowerCase()
    .replace(/math\.min/g, 'min')
    .replace(/math\.max/g, 'max')
    .replace(/math\.floor/g, 'floor')
    .replace(/math\.round/g, 'round')
    .replace(/\bpotency\b/g, String(potency))
    .replace(/\bcount\b/g, String(count));

  let pos = 0;

  const skipWs = () => {
    while (pos < expr.length && /\s/.test(expr[pos])) pos++;
  };

  const parseExpression = (): number => {
    let val = parseTerm();
    skipWs();
    while (pos < expr.length && (expr[pos] === '+' || expr[pos] === '-')) {
      const op = expr[pos++];
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
      skipWs();
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parseFactor();
    skipWs();
    while (pos < expr.length && (expr[pos] === '*' || expr[pos] === '/')) {
      const op = expr[pos++];
      const rhs = parseFactor();
      if (op === '*') {
        val *= rhs;
      } else {
        val = rhs !== 0 ? val / rhs : 0;
      }
      skipWs();
    }
    return val;
  };

  const parseFactor = (): number => {
    skipWs();
    if (pos >= expr.length) return 0;

    if (expr[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (expr[pos] === '-') {
      pos++;
      return -parseFactor();
    }

    if (expr[pos] === '(') {
      pos++;
      const inner = parseExpression();
      skipWs();
      if (expr[pos] === ')') pos++;
      return inner;
    }

    // Function calls like min(a, b), max(a, b), floor(a), round(a)
    const fnMatch = expr.slice(pos).match(/^(min|max|floor|round)\s*\(/);
    if (fnMatch) {
      const fnName = fnMatch[1];
      pos += fnMatch[0].length;
      const args: number[] = [];
      args.push(parseExpression());
      skipWs();
      while (pos < expr.length && expr[pos] === ',') {
        pos++;
        args.push(parseExpression());
        skipWs();
      }
      if (expr[pos] === ')') pos++;
      if (fnName === 'min') return Math.min(...args);
      if (fnName === 'max') return Math.max(...args);
      if (fnName === 'floor') return Math.floor(args[0] ?? 0);
      if (fnName === 'round') return Math.round(args[0] ?? 0);
    }

    const numMatch = expr.slice(pos).match(/^\d+(\.\d+)?/);
    if (numMatch) {
      pos += numMatch[0].length;
      return parseFloat(numMatch[0]);
    }

    pos++;
    return 0;
  };

  try {
    const result = parseExpression();
    return Number.isFinite(result) ? result : potency;
  } catch {
    const fallbackNum = parseFloat(expr);
    return Number.isFinite(fallbackNum) ? fallbackNum : potency;
  }
}

function extractFormulaFromClause(clause: string, defaultFormula = 'potency'): string {
  const c = clause.toLowerCase();

  // "potency * 2", "2 * potency", "2x potency", "double potency"
  const multRight = c.match(/\b(potency|count)\s*(?:\*|x|times)\s*(\d+(?:\.\d+)?)/);
  if (multRight) return `${multRight[1]} * ${multRight[2]}`;

  const multLeft = c.match(/(\d+(?:\.\d+)?)\s*(?:\*|x|times)?\s*(potency|count)\b/);
  if (multLeft) return `${multLeft[2]} * ${multLeft[1]}`;

  if (c.includes('double potency') || c.includes('twice potency')) return 'potency * 2';
  if (c.includes('half potency')) return 'potency / 2';
  if (c.includes('double count')) return 'count * 2';

  // "10% per potency", "10 per potency", "5 per count"
  const perMatch = c.match(/(\d+(?:\.\d+)?)\s*%?\s*(?:per|each|for every)\s*(potency|count|stack)/);
  if (perMatch) {
    const unit = perMatch[2] === 'count' ? 'count' : 'potency';
    return `${unit} * ${perMatch[1]}`;
  }

  // "potency + count"
  if (c.includes('potency') && c.includes('count') && (c.includes('+') || c.includes('plus'))) {
    return 'potency + count';
  }

  // Explicit percentage: "+25%", "25%"
  const pctMatch = c.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pctMatch) return pctMatch[1];

  // Explicit number: "deals 12 damage", "lose 4 sp", "+3 clash power"
  const numMatch = c.match(/(?:by|for|deals?|takes?|loses?|gains?|heals?|restores?|grants?|adds?|inflicts?|reduce(?:s)?(?: by)?|increases?(?: by)?|\+|-)\s*(\d+(?:\.\d+)?)/);
  if (numMatch) return numMatch[1];

  const anyNum = c.match(/\b(\d+(?:\.\d+)?)\b/);
  if (anyNum && !c.includes('count -') && !c.includes('decay')) {
    return anyNum[1];
  }

  if (c.includes('count') && !c.includes('count -') && !c.includes('consume') && !c.includes('reduce count')) {
    return 'count';
  }

  return defaultFormula;
}

function detectTrigger(clause: string, defaultTrigger: CustomStatusTrigger): CustomStatusTrigger {
  const c = clause.toLowerCase();
  if (c.includes('turn start') || c.includes('start of turn') || c.includes('round start') || c.includes('combat start')) {
    return 'turn_start';
  }
  if (c.includes('turn end') || c.includes('end of turn') || c.includes('each turn') || c.includes('every turn')) {
    return 'turn_end';
  }
  if (c.includes('clash win') || c.includes('win a clash') || c.includes('wins clash') || c.includes('winning clash')) {
    return 'on_clash_win';
  }
  if (c.includes('clash lose') || c.includes('lose a clash') || c.includes('loses clash') || c.includes('losing clash')) {
    return 'on_clash_lose';
  }
  if (c.includes('coin flip') || c.includes('flipping a coin') || c.includes('flips an offensive') || c.includes('bleed')) {
    return 'on_coin_flip';
  }
  if (
    c.includes('when struck') ||
    c.includes('when hit') ||
    c.includes('on hit taken') ||
    c.includes('getting hit') ||
    c.includes('takes damage') ||
    c.includes('being hit') ||
    c.includes('when attacked')
  ) {
    return 'on_hit_taken';
  }
  if (
    c.includes('when hitting') ||
    c.includes('on hit') ||
    c.includes('lands a hit') ||
    c.includes('attacking') ||
    c.includes('deals damage')
  ) {
    return 'on_hit_given';
  }
  return defaultTrigger;
}

/**
 * Multi-clause semantic rule parser for custom status effects (client fallback / instant mode).
 */
export function parseCustomStatusPromptLocally(
  prompt: string,
  customName?: string,
  iconUrl?: string,
  iconName?: string,
  categoryHint?: 'auto' | 'positive' | 'negative'
): CustomStatusDefinition {
  const fullLower = prompt.toLowerCase();
  const title = (customName || '').trim() || extractStatusName(prompt);
  const id =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || `custom_${Date.now().toString(36)}`;

  const hasNegativeWords =
    fullLower.includes('damage') ||
    fullLower.includes('dmg') ||
    fullLower.includes('drain') ||
    fullLower.includes('lose') ||
    fullLower.includes('reduce') ||
    fullLower.includes('fragile') ||
    fullLower.includes('weak') ||
    fullLower.includes('less power') ||
    fullLower.includes('power down') ||
    fullLower.includes('burn') ||
    fullLower.includes('bleed') ||
    fullLower.includes('poison') ||
    fullLower.includes('bind') ||
    fullLower.includes('paralyze');

  const hasPositiveWords =
    fullLower.includes('buff') ||
    fullLower.includes('heal') ||
    fullLower.includes('restore') ||
    fullLower.includes('shield') ||
    fullLower.includes('barrier') ||
    fullLower.includes('protection') ||
    fullLower.includes('less damage') ||
    fullLower.includes('power up') ||
    fullLower.includes('gain sp') ||
    fullLower.includes('haste');

  const isPositive =
    categoryHint === 'positive'
      ? true
      : categoryHint === 'negative'
        ? false
        : hasPositiveWords && !hasNegativeWords;

  let color = isPositive ? '#10b981' : '#ef4444';
  if (fullLower.includes('frost') || fullLower.includes('ice') || fullLower.includes('cold') || fullLower.includes('chill')) color = '#38bdf8';
  else if (fullLower.includes('fire') || fullLower.includes('burn') || fullLower.includes('flame') || fullLower.includes('heat')) color = '#f97316';
  else if (fullLower.includes('poison') || fullLower.includes('acid') || fullLower.includes('venom') || fullLower.includes('toxin')) color = '#84cc16';
  else if (fullLower.includes('shadow') || fullLower.includes('void') || fullLower.includes('dark') || fullLower.includes('abyss')) color = '#a855f7';
  else if (fullLower.includes('lightning') || fullLower.includes('shock') || fullLower.includes('electric') || fullLower.includes('charge')) color = '#facc15';

  // Split into sentence/clause segments (preserve "potency and count" within a clause)
  const clauses = prompt
    .replace(/\b(potency)\s+and\s+(count)\b/gi, '$1 & $2')
    .split(/(?:\.|;|\n|\bthen\b|,\s*(?:and|also|plus)\b)/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const behaviors: CustomStatusBehavior[] = [];
  let lastTrigger: CustomStatusTrigger = 'turn_end';

  for (const rawClause of clauses) {
    const c = rawClause.toLowerCase();
    const trigger = detectTrigger(c, lastTrigger);
    lastTrigger = trigger;

    const consumeMatch = c.match(/(?:consume|reduce count(?: by)?|count\s*-)\s*(\d+)/);
    const consumeCount = consumeMatch
      ? parseInt(consumeMatch[1], 10)
      : trigger === 'on_hit_taken' || trigger === 'on_coin_flip' || trigger === 'turn_end'
        ? 1
        : 0;

    let matchedAny = false;

    // 1. Speed modification (Haste / Bind)
    if (c.includes('speed') || c.includes('haste') || c.includes('bind') || c.includes('slower') || c.includes('faster')) {
      const isNeg = c.includes('reduce') || c.includes('lose') || c.includes('minus') || c.includes('bind') || c.includes('slower') || c.includes('-');
      const rawF = extractFormulaFromClause(c, 'potency');
      const formula = isNeg && !rawF.startsWith('-') ? `-${rawF}` : rawF;
      behaviors.push({
        trigger: 'turn_start',
        action: 'modify_speed',
        target: 'bearer',
        valueFormula: formula,
        consumeCount: 0,
        consumePotency: 0,
        description: `At turn start, modifies Speed by ${formula}.`,
      });
      matchedAny = true;
    }

    // 2. Clash power / Base power / Coin power
    if (c.includes('clash power')) {
      const isNeg = c.includes('down') || c.includes('reduce') || c.includes('lose') || c.includes('minus') || c.includes('less') || c.includes('-');
      const rawF = extractFormulaFromClause(c, 'potency');
      const formula = isNeg && !rawF.startsWith('-') ? `-${rawF}` : rawF;
      behaviors.push({
        trigger: c.includes('clash') ? 'turn_start' : trigger,
        action: 'modify_clash_power',
        target: 'bearer',
        valueFormula: formula,
        consumeCount: 0,
        consumePotency: 0,
        description: `Modifies Clash Power by ${formula}.`,
      });
      matchedAny = true;
    } else if (c.includes('coin power')) {
      const isNeg = c.includes('down') || c.includes('reduce') || c.includes('lose') || c.includes('minus') || c.includes('less') || c.includes('-');
      const rawF = extractFormulaFromClause(c, '1');
      const formula = isNeg && !rawF.startsWith('-') ? `-${rawF}` : rawF;
      behaviors.push({
        trigger: trigger === 'turn_end' ? 'turn_start' : trigger,
        action: 'modify_coin_power',
        target: 'bearer',
        valueFormula: formula,
        consumeCount: 0,
        consumePotency: 0,
        description: `Modifies Coin Power by ${formula}.`,
      });
      matchedAny = true;
    } else if (c.includes('base power') || c.includes('attack power') || c.includes('skill power')) {
      const isNeg = c.includes('down') || c.includes('reduce') || c.includes('lose') || c.includes('minus') || c.includes('less') || c.includes('-');
      const rawF = extractFormulaFromClause(c, 'potency');
      const formula = isNeg && !rawF.startsWith('-') ? `-${rawF}` : rawF;
      behaviors.push({
        trigger: trigger === 'turn_end' ? 'turn_start' : trigger,
        action: 'modify_base_power',
        target: 'bearer',
        valueFormula: formula,
        consumeCount: 0,
        consumePotency: 0,
        description: `Modifies Base Power by ${formula}.`,
      });
      matchedAny = true;
    }

    // 3. Damage % modifiers (Fragile / Protection / Vulnerability / Damage boost)
    if (c.includes('%') || c.includes('fragile') || c.includes('protection') || c.includes('more damage') || c.includes('less damage') || c.includes('damage taken')) {
      const isLess = c.includes('less') || c.includes('reduce') || c.includes('protection') || c.includes('resist');
      const rawF = extractFormulaFromClause(c, 'potency * 10');
      const formula = isLess && !rawF.startsWith('-') ? `-${rawF}` : rawF;
      const dmgTrigger: CustomStatusTrigger =
        c.includes('deal') && !c.includes('taken') ? 'on_hit_given' : 'on_hit_taken';
      behaviors.push({
        trigger: dmgTrigger,
        action: 'modify_damage_pct',
        target: 'bearer',
        valueFormula: formula,
        consumeCount: c.includes('consume') ? consumeCount : 0,
        consumePotency: 0,
        description:
          dmgTrigger === 'on_hit_taken'
            ? `Modifies incoming damage by ${formula}%.`
            : `Modifies damage dealt by ${formula}%.`,
      });
      matchedAny = true;
    }

    // 4. Shield
    if (c.includes('shield') || c.includes('barrier')) {
      const formula = extractFormulaFromClause(c, 'potency');
      behaviors.push({
        trigger: trigger === 'on_hit_taken' ? 'turn_start' : trigger,
        action: 'gain_shield',
        target: 'bearer',
        valueFormula: formula,
        consumeCount: 0,
        consumePotency: 0,
        description: `Grants ${formula} Shield on ${trigger}.`,
      });
      matchedAny = true;
    }

    // 5. Heal HP
    if (c.includes('heal') || c.includes('restore hp') || c.includes('regain hp') || c.includes('regen')) {
      const formula = extractFormulaFromClause(c, 'potency');
      behaviors.push({
        trigger,
        action: 'heal_hp',
        target: 'bearer',
        valueFormula: formula,
        consumeCount,
        consumePotency: 0,
        description: `Restores ${formula} HP on ${trigger}.`,
      });
      matchedAny = true;
    }

    // 6. SP Drain / Gain
    if (c.includes('sp') || c.includes('sanity')) {
      const isGain = c.includes('gain') || c.includes('restore') || c.includes('recover') || c.includes('heal') || c.includes('+');
      const formula = extractFormulaFromClause(c, 'potency');
      const act: CustomStatusAction = isGain ? 'gain_sp' : 'damage_sp';
      behaviors.push({
        trigger,
        action: act,
        target: c.includes('attacker') || c.includes('opponent') ? 'opponent' : 'bearer',
        valueFormula: formula,
        consumeCount: 0,
        consumePotency: 0,
        description: `${isGain ? 'Gains' : 'Loses'} ${formula} SP on ${trigger}.`,
      });
      matchedAny = true;
    }

    // 7. Tremor Burst
    if (c.includes('tremor burst') || c.includes('stagger')) {
      behaviors.push({
        trigger,
        action: 'tremor_burst',
        target: 'bearer',
        valueFormula: '1',
        consumeCount: 1,
        consumePotency: 0,
        description: `Triggers Tremor Burst on ${trigger}.`,
      });
      matchedAny = true;
    }

    // 8. HP Damage (Burn / Bleed / Poison / Reflect / Extra damage)
    if (
      !matchedAny &&
      (c.includes('damage') || c.includes('dmg') || c.includes('hurt') || c.includes('burn') || c.includes('bleed') || c.includes('poison') || c.includes('reflect') || c.includes('thorns'))
    ) {
      const isReflect = c.includes('reflect') || c.includes('attacker') || c.includes('opponent') || c.includes('thorns');
      const formula = extractFormulaFromClause(c, 'potency');
      behaviors.push({
        trigger,
        action: 'damage_hp',
        target: isReflect ? 'opponent' : 'bearer',
        valueFormula: formula,
        consumeCount,
        consumePotency: 0,
        description: `Deals ${formula} HP damage to ${isReflect ? 'attacker' : 'bearer'} on ${trigger}.`,
      });
      matchedAny = true;
    }
  }

  if (behaviors.length === 0) {
    behaviors.push({
      trigger: 'turn_end',
      action: isPositive ? 'heal_hp' : 'damage_hp',
      target: 'bearer',
      valueFormula: 'potency',
      consumeCount: 1,
      consumePotency: 0,
      description: isPositive
        ? 'Restores HP equal to potency at turn end; count -1.'
        : 'Deals HP damage equal to potency at turn end; count -1.',
    });
  }

  let auraType: StatusVisualEffectType = 'aura_glow';
  if (fullLower.includes('fire') || fullLower.includes('burn') || fullLower.includes('flame') || fullLower.includes('ember') || fullLower.includes('heat')) {
    auraType = 'flames';
  } else if (fullLower.includes('lightning') || fullLower.includes('shock') || fullLower.includes('electric') || fullLower.includes('spark') || fullLower.includes('charge')) {
    auraType = 'sparks';
  } else if (fullLower.includes('frost') || fullLower.includes('ice') || fullLower.includes('cold') || fullLower.includes('chill') || fullLower.includes('mist')) {
    auraType = 'frost_mist';
  } else if (fullLower.includes('shadow') || fullLower.includes('void') || fullLower.includes('dark') || fullLower.includes('abyss') || fullLower.includes('smoke') || fullLower.includes('curse')) {
    auraType = 'shadow_smoke';
  } else if (fullLower.includes('ring') || fullLower.includes('orbit') || fullLower.includes('shield') || fullLower.includes('barrier') || fullLower.includes('rune')) {
    auraType = 'orbit_rings';
  }

  const readableSummary =
    behaviors.length > 0
      ? behaviors.map((b) => b.description).join(' ')
      : prompt.trim() || `${title} custom status effect.`;

  return {
    id,
    name: title,
    category: isPositive ? 'positive' : 'negative',
    color,
    iconUrl,
    iconName,
    visualEffect: {
      type: auraType,
      color,
      intensity: 1,
    },
    summary: readableSummary,
    decayPerTurn: 1,
    maxPotency: 99,
    maxCount: 99,
    behaviors,
  };
}

function extractStatusName(prompt: string): string {
  const words = prompt.trim().split(/\s+/);
  if (words.length <= 3 && words[0]) {
    return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
  const match = prompt.match(/(?:called|named|name is|title)\s+["']?([A-Za-z0-9_ -]{2,24})["']?/i);
  if (match) return match[1].trim();
  return 'Custom Status';
}

export async function generateCustomStatusWithAI(
  prompt: string,
  options?: {
    customName?: string;
    iconUrl?: string;
    iconName?: string;
    categoryHint?: 'positive' | 'negative' | 'auto';
    visualEffect?: StatusVisualEffect;
  }
): Promise<{
  status: CustomStatusDefinition;
  source: 'gemini' | 'local_fallback';
  warning?: string;
}> {
  let warningMsg: string | undefined;

  try {
    const res = await fetch('/api/generate-custom-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        statusName: options?.customName,
        iconName: options?.iconName || options?.customName,
        categoryHint: options?.categoryHint,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data && data.statusDefinition) {
        const def: CustomStatusDefinition = data.statusDefinition;
        if (options?.customName && options.customName.trim()) {
          def.name = options.customName.trim();
        }
        if (options?.iconUrl) {
          def.iconUrl = options.iconUrl;
          def.iconName = options.iconName;
        }
        if (options?.visualEffect && options.visualEffect.type !== 'none') {
          def.visualEffect = {
            ...(def.visualEffect ?? {}),
            ...options.visualEffect,
          };
        } else if (!def.visualEffect) {
          def.visualEffect = {
            type: 'aura_glow',
            color: def.color,
            intensity: 1,
          };
        }
        return { status: def, source: 'gemini' };
      }
    } else {
      const errData = await res.json().catch(() => ({}));
      warningMsg = errData?.error || `Server returned ${res.status}`;
    }
  } catch (err) {
    warningMsg = err instanceof Error ? err.message : 'Network error';
  }

  const localDef = parseCustomStatusPromptLocally(
    prompt,
    options?.customName,
    options?.iconUrl,
    options?.iconName,
    options?.categoryHint
  );
  if (options?.visualEffect) {
    localDef.visualEffect = options.visualEffect;
  }
  return { status: localDef, source: 'local_fallback', warning: warningMsg };
}
