import type {
  CustomStatusDefinition,
  GraphicsQuality,
  PlayerState,
  SpriteConfig,
  StatusVisualEffect,
} from '../shared/gameTypes.ts';

export interface ActiveStatusAura {
  id: string;
  name?: string;
  color: string;
  visualEffect: StatusVisualEffect;
}

export function collectPlayerActiveAuras(
  player: Pick<PlayerState, 'statuses' | 'alive'> | null | undefined,
  ...statusMaps: Array<Record<string, CustomStatusDefinition> | undefined>
): ActiveStatusAura[] {
  if (!player || !player.alive || !player.statuses) return [];
  const merged: Record<string, CustomStatusDefinition> = {};
  for (const m of statusMaps) {
    if (m) Object.assign(merged, m);
  }
  const result: ActiveStatusAura[] = [];
  for (const [key, stack] of Object.entries(player.statuses)) {
    if (!stack || (stack.potency <= 0 && stack.count <= 0)) continue;
    const def = merged[key];
    if (def?.visualEffect && def.visualEffect.type !== 'none') {
      result.push({
        id: def.id || key,
        name: def.name,
        color: def.visualEffect.color || def.color || '#a855f7',
        visualEffect: def.visualEffect,
      });
    }
  }
  return result;
}

interface FighterSpriteProps {
  sprite: SpriteConfig;
  name?: string;
  teamColor?: string;
  facing?: 'left' | 'right';
  animState?: 'idle' | 'attack' | 'hit' | 'staggered' | 'dead';
  size?: number;
  activeAuras?: ActiveStatusAura[];
  lowLagMode?: boolean;
  graphicsQuality?: GraphicsQuality;
}

function getInitials(name?: string): string {
  if (!name) return 'C';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function StatusAuraOverlay({
  auras,
  lowLagMode = false,
}: {
  auras: ActiveStatusAura[];
  lowLagMode?: boolean;
}) {
  if (!auras || auras.length === 0) return null;

  // Render up to 3 layered auras cleanly so dense stacks stay legible
  const visible = auras.slice(0, 3);

  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      {visible.map((aura, idx) => {
        const vfx = aura.visualEffect;
        const color = vfx.color || aura.color || '#a855f7';
        const intensity = Math.max(0.3, Math.min(1.8, vfx.intensity ?? 1));
        const baseOpacity = Math.min(0.95, 0.52 * intensity);
        const scaleStyle = { transform: `scale(${1.05 + idx * 0.08})` };

        if (lowLagMode) {
          return (
            <div
              key={`${aura.id}-${idx}`}
              className="absolute inset-[-12%] rounded-full"
              style={{
                background: `radial-gradient(circle, ${color}38 0%, ${color}14 55%, transparent 74%)`,
                boxShadow: `0 0 ${Math.round(14 * intensity)}px ${color}55`,
              }}
            />
          );
        }

        if (vfx.type === 'custom_image' && vfx.customVfxUrl) {
          return (
            <img
              key={`${aura.id}-${idx}`}
              src={vfx.customVfxUrl}
              alt={aura.name ? `${aura.name} aura` : 'Status aura'}
              referrerPolicy="no-referrer"
              className="absolute inset-[-22%] w-[144%] h-[144%] max-w-none object-contain animate-aura-pulse z-0"
              style={{ opacity: Math.min(0.95, 0.75 * intensity) }}
            />
          );
        }

        if (vfx.type === 'flames') {
          return (
            <div
              key={`${aura.id}-${idx}`}
              className="absolute inset-[-18%] z-0"
              style={scaleStyle}
            >
              <div
                className="absolute inset-0 rounded-full animate-aura-pulse"
                style={{
                  background: `radial-gradient(circle at 50% 62%, ${color}52 0%, ${color}20 50%, transparent 75%)`,
                  opacity: baseOpacity,
                }}
              />
              <svg
                viewBox="0 0 100 100"
                className="absolute inset-0 w-full h-full animate-aura-rise"
                style={{ opacity: Math.min(1, 0.85 * intensity) }}
              >
                <path
                  d="M22 86 C16 66, 26 52, 20 34 C30 44, 34 58, 30 78 Z"
                  fill={color}
                  fillOpacity="0.55"
                />
                <path
                  d="M50 92 C36 68, 42 42, 50 14 C58 42, 64 68, 50 92 Z"
                  fill={color}
                  fillOpacity="0.45"
                />
                <path
                  d="M78 86 C84 66, 74 52, 80 34 C70 44, 66 58, 70 78 Z"
                  fill={color}
                  fillOpacity="0.55"
                />
                <circle cx="28" cy="24" r="2.2" fill="#fef08a" />
                <circle cx="72" cy="26" r="2" fill="#fef08a" />
                <circle cx="50" cy="10" r="2.4" fill={color} />
              </svg>
            </div>
          );
        }

        if (vfx.type === 'sparks') {
          return (
            <div
              key={`${aura.id}-${idx}`}
              className="absolute inset-[-18%] z-0"
              style={scaleStyle}
            >
              <div
                className="absolute inset-[8%] rounded-full animate-aura-pulse"
                style={{
                  boxShadow: `0 0 ${Math.round(18 * intensity)}px ${color}88, inset 0 0 ${Math.round(12 * intensity)}px ${color}44`,
                  border: `1.5px solid ${color}77`,
                }}
              />
              <svg
                viewBox="0 0 100 100"
                className="absolute inset-0 w-full h-full animate-aura-flicker"
              >
                <polyline
                  points="14,38 26,28 21,20 34,12"
                  fill="none"
                  stroke={color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points="86,36 74,26 80,18 66,11"
                  fill="none"
                  stroke={color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points="18,74 28,66 22,58 32,52"
                  fill="none"
                  stroke="#fef08a"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <polyline
                  points="82,74 72,66 78,58 68,52"
                  fill="none"
                  stroke="#fef08a"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          );
        }

        if (vfx.type === 'orbit_rings') {
          return (
            <div
              key={`${aura.id}-${idx}`}
              className="absolute inset-[-20%] z-0"
              style={scaleStyle}
            >
              <svg
                viewBox="0 0 100 100"
                className="w-full h-full animate-aura-spin"
                style={{ opacity: Math.min(1, 0.85 * intensity) }}
              >
                <circle
                  cx="50"
                  cy="50"
                  r="43"
                  fill="none"
                  stroke={color}
                  strokeWidth="2"
                  strokeDasharray="10 6 3 6"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="35"
                  fill="none"
                  stroke={color}
                  strokeOpacity="0.55"
                  strokeWidth="1.2"
                  strokeDasharray="4 5"
                />
                <circle cx="50" cy="7" r="3.2" fill={color} />
                <circle cx="50" cy="93" r="3.2" fill={color} />
              </svg>
            </div>
          );
        }

        if (vfx.type === 'frost_mist') {
          return (
            <div
              key={`${aura.id}-${idx}`}
              className="absolute inset-[-18%] z-0"
              style={scaleStyle}
            >
              <div
                className="absolute inset-0 rounded-full animate-aura-pulse"
                style={{
                  background: `radial-gradient(circle, ${color}40 0%, ${color}1a 52%, transparent 74%)`,
                  boxShadow: `0 0 ${Math.round(16 * intensity)}px ${color}66`,
                }}
              />
              <svg
                viewBox="0 0 100 100"
                className="absolute inset-0 w-full h-full animate-aura-rise"
              >
                <polygon points="20,26 24,18 28,26 24,34" fill="#e0f2fe" fillOpacity="0.85" />
                <polygon points="76,24 80,16 84,24 80,32" fill={color} fillOpacity="0.85" />
                <polygon points="15,66 19,59 23,66 19,73" fill={color} fillOpacity="0.75" />
                <polygon points="80,68 84,61 88,68 84,75" fill="#e0f2fe" fillOpacity="0.8" />
              </svg>
            </div>
          );
        }

        if (vfx.type === 'shadow_smoke') {
          return (
            <div
              key={`${aura.id}-${idx}`}
              className="absolute inset-[-20%] z-0"
              style={scaleStyle}
            >
              <div
                className="absolute inset-0 rounded-full animate-aura-flicker"
                style={{
                  background: `radial-gradient(circle, rgba(8,4,12,0.75) 18%, ${color}4a 52%, transparent 76%)`,
                  boxShadow: `0 0 ${Math.round(20 * intensity)}px ${color}77`,
                }}
              />
              <svg
                viewBox="0 0 100 100"
                className="absolute inset-0 w-full h-full animate-aura-spin"
                style={{ animationDuration: '9s', opacity: 0.75 }}
              >
                <path
                  d="M50 8 C72 10, 88 28, 88 50 C76 34, 62 24, 50 24 Z"
                  fill={color}
                  fillOpacity="0.4"
                />
                <path
                  d="M50 92 C28 90, 12 72, 12 50 C24 66, 38 76, 50 76 Z"
                  fill={color}
                  fillOpacity="0.4"
                />
              </svg>
            </div>
          );
        }

        // Default 'aura_glow'
        return (
          <div
            key={`${aura.id}-${idx}`}
            className="absolute inset-[-16%] rounded-full animate-aura-pulse z-0"
            style={{
              ...scaleStyle,
              background: `radial-gradient(circle, ${color}4d 0%, ${color}24 48%, transparent 74%)`,
              boxShadow: `0 0 ${Math.round(22 * intensity)}px ${color}88`,
              border: `1.5px solid ${color}66`,
            }}
          />
        );
      })}
    </div>
  );
}

export function FighterSprite({
  sprite,
  name,
  facing = 'right',
  animState = 'idle',
  size = 96,
  activeAuras,
  lowLagMode = false,
  graphicsQuality,
}: FighterSpriteProps) {
  const mirror = (facing === 'left') !== Boolean(sprite.flipX);
  const resolvedQuality: GraphicsQuality =
    graphicsQuality ?? (lowLagMode ? 'low' : 'high');
  const effectiveLowLag = resolvedQuality === 'low';
  const glowBoost =
    resolvedQuality === 'ultra' ? 1.55 : resolvedQuality === 'high' ? 1.2 : 0.85;

  const opacityClass = animState === 'dead' ? 'opacity-30 grayscale' : 'opacity-100';
  const scaleTransform = `scale(${sprite.scale || 1}) scaleX(${mirror ? -1 : 1})`;

  const primaryAura = animState !== 'dead' ? activeAuras?.[0] : undefined;
  const primaryGlowStyle = primaryAura
    ? {
        filter: `drop-shadow(0 0 ${Math.round(
          6 * glowBoost * (primaryAura.visualEffect.intensity ?? 1)
        )}px ${primaryAura.visualEffect.color || primaryAura.color})`,
      }
    : resolvedQuality === 'ultra'
      ? { filter: 'drop-shadow(0 6px 12px rgba(0, 0, 0, 0.72))' }
      : resolvedQuality === 'high'
        ? { filter: 'drop-shadow(0 4px 8px rgba(0, 0, 0, 0.55))' }
        : undefined;

  if (sprite.customImageUrl) {
    return (
      <div
        className={`relative flex items-center justify-center select-none transition-transform duration-200 ${opacityClass}`}
        style={{ width: size, height: size }}
      >
        {animState !== 'dead' && activeAuras && activeAuras.length > 0 && (
          <StatusAuraOverlay auras={activeAuras} lowLagMode={effectiveLowLag} />
        )}
        {sprite.mediaKind === 'video' ? (
          <video
            src={sprite.customImageUrl}
            autoPlay
            loop
            muted
            playsInline
            className="relative z-10 w-full h-full object-contain"
            style={{ transform: scaleTransform, ...primaryGlowStyle }}
          />
        ) : (
          <img
            src={sprite.customImageUrl}
            alt={name || 'Combatant sprite'}
            referrerPolicy="no-referrer"
            className="relative z-10 w-full h-full object-contain"
            style={{ transform: scaleTransform, ...primaryGlowStyle }}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative flex items-center justify-center select-none transition-transform duration-200 ${opacityClass}`}
      style={{ width: size, height: size }}
    >
      {animState !== 'dead' && activeAuras && activeAuras.length > 0 && (
        <StatusAuraOverlay auras={activeAuras} lowLagMode={effectiveLowLag} />
      )}
      <div
        className="relative z-10 w-[80%] h-[80%] rounded bg-[#2a0e13] flex flex-col items-center justify-center gap-0.5"
        style={{
          transform: `scale(${sprite.scale || 1})`,
          ...(primaryAura
            ? {
                boxShadow: `0 0 ${Math.round(14 * glowBoost)}px ${
                  primaryAura.visualEffect.color || primaryAura.color
                }88`,
                border: `1px solid ${primaryAura.visualEffect.color || primaryAura.color}`,
              }
            : resolvedQuality === 'ultra' || resolvedQuality === 'high'
              ? { boxShadow: '0 8px 18px rgba(0,0,0,0.65)' }
              : {}),
        }}
      >
        <span className="font-display text-lg font-semibold text-[#facc15]">
          {getInitials(name)}
        </span>
        <span className="text-[10px] text-[#cbb5a2]">No Sprite</span>
      </div>
    </div>
  );
}
