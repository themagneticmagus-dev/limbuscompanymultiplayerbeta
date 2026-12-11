import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '10mb' }));

  // API Route: Generate Custom Status Effect using Gemini
  app.post('/api/generate-custom-status', async (req, res) => {
    try {
      const { prompt, statusName, iconName, categoryHint } = req.body || {};

      if (!prompt || typeof prompt !== 'string') {
        res.status(400).json({ error: 'Prompt description is required' });
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(503).json({
          error: 'GEMINI_API_KEY not configured on server',
          fallbackNeeded: true,
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = `
You are an expert combat game mechanics compiler for a Limbus Company style turn-based clash battler.
Your job is to accurately translate a player's natural-language description of a custom status effect into executable CustomStatusDefinition JSON rules.

Every status on a combatant has two integer stacks: "potency" (strength/intensity) and "count" (duration/charges).

AVAILABLE TRIGGERS:
- "turn_start": Fires at the start of each turn (e.g. speed modifiers, start-of-turn shield/heal/SP regen, power buffs).
- "turn_end": Fires at the end of each turn (e.g. Burn, Poison damage-over-time, end-of-turn healing, SP drain).
- "on_hit_given": Fires whenever the bearer hits an opponent with an attack coin (e.g. lifesteal, bonus damage dealt, SP gain on hit).
- "on_hit_taken": Fires whenever the bearer is struck by an opponent's coin (e.g. Rupture bonus damage taken, Fragile +% damage taken, Protection -% damage taken, Sinking SP loss, Thorns/Reflect damage to opponent).
- "on_coin_flip": Fires whenever the bearer flips an offensive coin (e.g. Bleed dealing HP damage to bearer per flip).
- "on_clash_win": Fires when the bearer wins a clash.
- "on_clash_lose": Fires when the bearer loses a clash.

AVAILABLE ACTIONS:
- "damage_hp": Deals fixed HP damage. Set target="bearer" to hurt the status holder (default), or target="opponent" to hurt the enemy (e.g. thorns/reflect/bonus hit damage).
- "heal_hp": Restores HP to target ("bearer" default, or "opponent").
- "damage_sp": Reduces Sanity (SP) on target ("bearer" default, or "opponent").
- "gain_sp": Increases Sanity (SP) on target.
- "gain_shield": Grants Shield barrier HP to target (absorbs incoming damage).
- "modify_base_power": Modifies skill Base Power during clashes & attacks. Use positive numbers to buff (e.g. "potency", "2") or negative numbers to debuff (e.g. "-potency", "-2"). Works best on "turn_start", "on_clash_win", "on_clash_lose", or "on_hit_given".
- "modify_coin_power": Modifies skill Coin Power. Positive to buff, negative to debuff (e.g. "-1", "-potency").
- "modify_clash_power": Modifies Clash Power directly during clashes (e.g. Clash Power Up "potency", Clash Power Down "-potency").
- "modify_damage_pct": Modifies attack damage percentage. On "on_hit_taken", positive means bearer takes MORE damage (e.g. Fragile: "potency * 10" = +10% damage per potency), negative means bearer takes LESS damage (e.g. Protection: "-potency * 10" = -10% damage per potency). On "on_hit_given", positive means bearer deals MORE damage.
- "modify_speed": Modifies slot speed at turn_start (e.g. Haste: "potency", Bind: "-potency").
- "tremor_burst": Triggers Tremor Burst (raises stagger threshold by target's tremor potency).

FORMULA RULES ("valueFormula"):
- MUST be a valid arithmetic expression using ONLY numbers, "potency", "count", +, -, *, /, parentheses (), min(a,b), max(a,b).
- Examples: "potency", "count * 2", "potency * 10", "-potency", "5", "potency + count", "min(potency * 5, 30)".
- NEVER put prose or % symbols in valueFormula! For "+25% damage", use action="modify_damage_pct" and valueFormula="25". For "+10% damage per potency", use "potency * 10".

CONSUME & DECAY RULES:
- If the effect triggers per-hit or per-turn and loses 1 stack, set consumeCount: 1 (or whatever count it consumes). If it lasts all turn without consuming count on each hit (like Fragile or Protection or Clash Power Up), set consumeCount: 0 and set decayPerTurn: 1 (or 0 if permanent).
- For negative effects (damage, SP drain, debuffs, fragile, bind), set category: "negative".
- For positive effects (heal, shield, SP gain, power up, protection, haste), set category: "positive".
- Pick a vibrant, thematic hex color matching the status concept.
- Pick a matching "visualEffect" aura for fighters bearing this status ("aura_glow", "flames", "sparks", "orbit_rings", "frost_mist", "shadow_smoke", or "none").
- Carefully capture EVERY mechanic the user wrote—if they describe multiple triggers or effects, create multiple entries in "behaviors".
- Write "summary" and each behavior "description" in crisp, unambiguous, player-friendly English specifying: (1) Exact trigger timing, (2) Exact math & target (e.g., "bearer takes 10% more damage per Potency"), and (3) Stack consumption/decay (e.g., "Consumes 1 Count per trigger; decays 1 Count at Turn End").
`.trim();

      const userContent = `Status Name Hint: "${statusName || iconName || 'Auto'}"
Category Hint: "${categoryHint || 'auto'}"
User Function Description:
"${prompt}"`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: userContent,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              id: {
                type: Type.STRING,
                description: 'Lowercase alphanumeric underscore slug id.',
              },
              name: {
                type: Type.STRING,
                description: 'Clean display name of the status effect.',
              },
              category: {
                type: Type.STRING,
                description: 'Either "negative" or "positive".',
              },
              color: {
                type: Type.STRING,
                description: 'Hex color string like #38bdf8 or #ef4444.',
              },
              summary: {
                type: Type.STRING,
                description: 'Clear 1-2 sentence combat summary.',
              },
              maxPotency: { type: Type.INTEGER },
              maxCount: { type: Type.INTEGER },
              decayPerTurn: { type: Type.INTEGER },
              behaviors: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    trigger: {
                      type: Type.STRING,
                      description:
                        'One of: turn_start, turn_end, on_hit_given, on_hit_taken, on_coin_flip, on_clash_win, on_clash_lose',
                    },
                    action: {
                      type: Type.STRING,
                      description:
                        'One of: damage_hp, heal_hp, damage_sp, gain_sp, gain_shield, modify_base_power, modify_coin_power, modify_clash_power, modify_damage_pct, modify_speed, tremor_burst',
                    },
                    target: {
                      type: Type.STRING,
                      description: 'Either "bearer" or "opponent".',
                    },
                    valueFormula: {
                      type: Type.STRING,
                      description:
                        'Arithmetic formula using potency, count, numbers, +, -, *, /. E.g. "potency", "-potency * 10", "5".',
                    },
                    consumeCount: { type: Type.INTEGER },
                    consumePotency: { type: Type.INTEGER },
                    description: {
                      type: Type.STRING,
                      description: 'Plain-language rule explanation.',
                    },
                  },
                  required: [
                    'trigger',
                    'action',
                    'valueFormula',
                    'consumeCount',
                    'consumePotency',
                    'description',
                  ],
                },
              },
              visualEffect: {
                type: Type.OBJECT,
                properties: {
                  type: {
                    type: Type.STRING,
                    description:
                      'One of: aura_glow, flames, sparks, orbit_rings, frost_mist, shadow_smoke, none',
                  },
                  color: {
                    type: Type.STRING,
                    description: 'Hex aura color matching the status.',
                  },
                },
              },
            },
            required: ['id', 'name', 'category', 'color', 'summary', 'behaviors'],
          },
        },
      });

      const text = (response.text || '{}').trim();
      const parsed = JSON.parse(text);

      if (!parsed.id) {
        parsed.id = (parsed.name || 'custom_status')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '');
      }
      parsed.category = parsed.category === 'positive' ? 'positive' : 'negative';

      res.json({ success: true, statusDefinition: parsed });
    } catch (err: unknown) {
      console.error('Error generating custom status with Gemini:', err);
      const message = err instanceof Error ? err.message : 'Unknown generation failure';
      res.status(500).json({ error: message, fallbackNeeded: true });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Setup Vite dev server or static serve
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Limbus Clash dev/app server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
