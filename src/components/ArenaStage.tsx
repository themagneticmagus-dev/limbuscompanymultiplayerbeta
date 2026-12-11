import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  Crown,
  Eye,
  EyeOff,
  GripVertical,
  Info,
  RotateCcw,
  Shield,
  ShieldAlert,
  Skull,
  Swords,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type {
  CombatResolutionPacket,
  GameConfig,
  GraphicsQuality,
  PlayerState,
  RoomState,
  StatusKey,
} from '../shared/gameTypes.ts';
import {
  calculateClashOddsPreview,
  computeSimultaneousPairings,
  getSkillClashBounds,
  type ClashVerdict,
} from '../shared/clashEngine.ts';
import {
  DEFAULT_RESISTANCES,
  SIN_COLORS,
  SIN_ORDER,
  STATUS_META,
  canAffordEgoCost,
  formatPassiveEffectSummary,
  formatSkillAppearCondition,
  getPlayerConfig,
  getResistanceTag,
  getSkillFromConfig,
  isJointComboConditionMet,
  isSkillAppearConditionMet,
  normalizeSinResources,
} from '../shared/gameConfig.ts';
import {
  arePlayersOpponents,
  isOneVsAllRoom,
  isPlayerJuggernaut,
} from '../shared/juggernautKit.ts';
import { ClashCutsceneTheater } from './ClashCutsceneTheater.tsx';
import { FighterSprite, collectPlayerActiveAuras } from './FighterSprite.tsx';
import { SkillBillboard } from './SkillBillboard.tsx';

export interface SlotAssistConfig {
  assistPartnerId: string | null;
  assistSkillId: string | null;
  assistTargetPlayerId: string | null;
}

interface ArenaStageProps {
  room: RoomState;
  yourPlayerId: string;
  activeResolution: CombatResolutionPacket | null;
  muted: boolean;
  onToggleMute: () => void;
  onUpdateSlot: (
    slotIndex: 0 | 1,
    selectedSkillId: string | null,
    targetPlayerId: string | null,
    targetSlotIndex: 0 | 1 | null,
    extraTargets?: Array<{ playerId: string; slotIndex: 0 | 1 }>,
    assistConfig?: SlotAssistConfig
  ) => void;
  onSetReady: (ready: boolean) => void;
  onSkipCombat?: () => void;
  onOpenEditor: (
    tab:
      | 'skills'
      | 'ego_skills'
      | 'ego_cutscene'
      | 'sprites'
      | 'animations'
      | 'custom_status'
      | 'skill_media'
      | 'passives'
      | 'conditional_music'
  ) => void;
}

interface SlotCoord {
  x: number;
  y: number;
}

type DragPayload =
  | {
      kind: 'hand_skill';
      skillId: string;
      handIdx: number;
      skillName: string;
      powerLabel: string;
      sinColor: string;
      startX: number;
      startY: number;
      curX: number;
      curY: number;
      active: boolean;
    }
  | {
      kind: 'slot_target';
      slotIndex: 0 | 1;
      startX: number;
      startY: number;
      curX: number;
      curY: number;
      active: boolean;
    };

type HoverDropTarget =
  | { kind: 'enemy'; playerId: string; slotIndex: 0 | 1 | null }
  | { kind: 'my_slot'; slotIndex: 0 | 1 }
  | null;

const STATUS_ORDER: StatusKey[] = [
  'burn',
  'bleed',
  'tremor',
  'rupture',
  'sinking',
  'poise',
  'charge',
];

function hitTestDropTarget(
  clientX: number,
  clientY: number,
  dragKind: DragPayload['kind']
): HoverDropTarget {
  const el = document.elementFromPoint(clientX, clientY);
  if (!el) return null;

  const enemySlotEl = el.closest<HTMLElement>('[data-drop-enemy-slot]');
  if (enemySlotEl) {
    const playerId = enemySlotEl.dataset.playerId;
    const rawSlot = Number(enemySlotEl.dataset.dropEnemySlot);
    if (playerId && (rawSlot === 0 || rawSlot === 1)) {
      return { kind: 'enemy', playerId, slotIndex: rawSlot };
    }
  }

  const enemyCardEl = el.closest<HTMLElement>('[data-drop-enemy-id]');
  if (enemyCardEl) {
    const playerId = enemyCardEl.dataset.dropEnemyId;
    if (playerId) {
      return { kind: 'enemy', playerId, slotIndex: null };
    }
  }

  if (dragKind === 'hand_skill') {
    const mySlotEl = el.closest<HTMLElement>('[data-drop-my-slot]');
    if (mySlotEl) {
      const rawSlot = Number(mySlotEl.dataset.dropMySlot);
      if (rawSlot === 0 || rawSlot === 1) {
        return { kind: 'my_slot', slotIndex: rawSlot };
      }
    }
  }

  return null;
}

function CircularHpRing({
  hp,
  maxHp,
  shield,
  size,
}: {
  hp: number;
  maxHp: number;
  shield?: number;
  size: number;
}) {
  const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
  const radius = size / 2 - 4;
  const circ = 2 * Math.PI * radius;
  const strokeDashoffset = circ - (pct / 100) * circ;
  const color = pct <= 25 ? '#ef4444' : pct <= 50 ? '#f59e0b' : '#22c55e';

  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none -rotate-90 z-20"
      viewBox={`0 0 ${size} ${size}`}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="#1a0a0d"
        strokeWidth="4"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth="4"
        strokeDasharray={circ}
        strokeDashoffset={strokeDashoffset}
        strokeLinecap="round"
        className="transition-all duration-300"
      />
      {(shield ?? 0) > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius + 4}
          fill="none"
          stroke="#22d3ee"
          strokeWidth="2.5"
          strokeDasharray={circ}
          strokeDashoffset={circ * 0.2}
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function ArenaStage({
  room,
  yourPlayerId,
  activeResolution,
  muted,
  onToggleMute,
  onUpdateSlot,
  onSetReady,
  onSkipCombat,
  onOpenEditor,
}: ArenaStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [slotCoords, setSlotCoords] = useState<Record<string, SlotCoord>>({});
  const [activeSlotIndex, setActiveSlotIndex] = useState<0 | 1>(0);
  const [showAllArrows, setShowAllArrows] = useState(true);
  const [inspectedPlayerId, setInspectedPlayerId] = useState<string | null>(null);
  const [hoveredEnemySlot, setHoveredEnemySlot] = useState<{
    playerId: string;
    slotIndex: 0 | 1;
  } | null>(null);
  const [hoveredHandSkillId, setHoveredHandSkillId] = useState<string | null>(null);

  const [dragState, setDragState] = useState<DragPayload | null>(null);
  const [hoverDrop, setHoverDrop] = useState<HoverDropTarget>(null);
  const dragRef = useRef<DragPayload | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(max-width: 639px)').matches
      : false
  );

  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(() => {
    if (typeof window === 'undefined') return 'high';
    const saved = localStorage.getItem('limbus_graphics_quality');
    if (
      saved === 'low' ||
      saved === 'medium' ||
      saved === 'high' ||
      saved === 'ultra'
    ) {
      return saved;
    }
    if (localStorage.getItem('limbus_low_lag_mode') === 'true') return 'low';
    return room.config.graphicsQuality ?? 'high';
  });

  const [targetFps, setTargetFps] = useState<number>(() => {
    if (typeof window === 'undefined') return 60;
    const raw = Number(localStorage.getItem('limbus_target_fps'));
    if (raw === 30 || raw === 60 || raw === 120 || raw === 144) return raw;
    return room.config.targetFps ?? 60;
  });

  const handleChangeGraphics = (next: GraphicsQuality) => {
    setGraphicsQuality(next);
    try {
      localStorage.setItem('limbus_graphics_quality', next);
    } catch {}
  };

  const handleChangeFps = (next: number) => {
    setTargetFps(next);
    try {
      localStorage.setItem('limbus_target_fps', String(next));
    } catch {}
  };

  const lowLagMode = graphicsQuality === 'low';

  const [cameraOffset, setCameraOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [isCameraDragging, setIsCameraDragging] = useState(false);
  const camDragRef = useRef<{
    button: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const camRafRef = useRef<number | null>(null);
  const camLastFrameRef = useRef<number>(0);
  const suppressContextMenuUntilRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const me = room.players.find((p) => p.id === yourPlayerId) ?? room.players[0];
  const config: GameConfig = getPlayerConfig(room, yourPlayerId);

  const allCustomStatusMaps = useMemo(
    () => [
      room.config.customStatuses,
      config.customStatuses,
      ...Object.values(room.playerConfigs ?? {}).map((c) => c.customStatuses),
    ],
    [room.config.customStatuses, config.customStatuses, room.playerConfigs]
  );

  const isOneVsAll = isOneVsAllRoom(room);
  const juggernautPlayer = useMemo(
    () =>
      isOneVsAll
        ? room.players.find((p) => isPlayerJuggernaut(room, p)) ?? null
        : null,
    [isOneVsAll, room]
  );
  const survivorPlayers = useMemo(
    () =>
      isOneVsAll
        ? room.players.filter((p) => !isPlayerJuggernaut(room, p))
        : [],
    [isOneVsAll, room]
  );
  const aliveSurvivorsCount = useMemo(
    () => survivorPlayers.filter((p) => p.alive).length,
    [survivorPlayers]
  );

  const [prepRemainingMs, setPrepRemainingMs] = useState<number>(0);
  useEffect(() => {
    if (room.phase !== 'PREPARATION' || !room.prepEndsAt) {
      setPrepRemainingMs(0);
      return;
    }
    const updateTick = () => {
      setPrepRemainingMs(Math.max(0, (room.prepEndsAt ?? 0) - Date.now()));
    };
    updateTick();
    const id = window.setInterval(updateTick, 100);
    return () => window.clearInterval(id);
  }, [room.phase, room.prepEndsAt]);

  const { leftFlank, rightFlank } = useMemo(() => {
    if (isOneVsAll && juggernautPlayer) {
      const survivorsOrdered = [...survivorPlayers];
      const mySurvIdx = survivorsOrdered.findIndex((p) => p.id === yourPlayerId);
      if (mySurvIdx > 0) {
        const [mine] = survivorsOrdered.splice(mySurvIdx, 1);
        survivorsOrdered.unshift(mine);
      }
      return {
        leftFlank: survivorsOrdered,
        rightFlank: [juggernautPlayer],
      };
    }

    const ordered = [...room.players];
    const myIdx = ordered.findIndex((p) => p.id === yourPlayerId);
    if (myIdx > 0) {
      const [mine] = ordered.splice(myIdx, 1);
      ordered.unshift(mine);
    }
    const split = Math.ceil(ordered.length / 2);
    return {
      leftFlank: ordered.slice(0, split),
      rightFlank: ordered.slice(split),
    };
  }, [isOneVsAll, juggernautPlayer, survivorPlayers, room.players, yourPlayerId]);

  const maxFlankCount = Math.max(leftFlank.length, rightFlank.length);
  const spriteSize = isMobile
    ? maxFlankCount >= 4
      ? 26
      : 32
    : maxFlankCount >= 4
      ? 50
      : maxFlankCount === 3
        ? 60
        : 72;
  const isDenseFlank = isMobile || maxFlankCount >= 3;

  const measureSlotCoords = useCallback(() => {
    const container = stageRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    const next: Record<string, SlotCoord> = {};
    for (const [key, el] of Object.entries(slotRefs.current)) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      next[key] = {
        x: r.left - cRect.left + r.width / 2,
        y: r.top - cRect.top + r.height / 2,
      };
    }
    setSlotCoords(next);
  }, []);

  useEffect(() => {
    measureSlotCoords();
    const timer = setTimeout(measureSlotCoords, 120);
    window.addEventListener('resize', measureSlotCoords);
    window.addEventListener('scroll', measureSlotCoords, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageRef.current) {
      ro = new ResizeObserver(measureSlotCoords);
      ro.observe(stageRef.current);
    }

    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', measureSlotCoords);
      window.removeEventListener('scroll', measureSlotCoords);
      ro?.disconnect();
    };
  }, [
    measureSlotCoords,
    room.players,
    room.phase,
    activeSlotIndex,
    leftFlank.length,
    rightFlank.length,
    cameraOffset.x,
    cameraOffset.y,
  ]);

  const plannedPairings = useMemo(
    () => computeSimultaneousPairings(room.players, room),
    [room]
  );

  const selectedHandIndices = useMemo(() => {
    if (!me) return new Set<number>();
    const used = new Set<number>();
    const available = [...me.turnHand];
    for (const slot of me.slots) {
      if (!slot.selectedSkillId) continue;
      const idx = available.findIndex(
        (id, i) => id === slot.selectedSkillId && !used.has(i)
      );
      if (idx !== -1) used.add(idx);
    }
    return used;
  }, [me]);

  const resolveValidTarget = useCallback(
    (
      preferredPlayerId: string | null,
      preferredSlotIndex: 0 | 1 | null
    ): { playerId: string | null; slotIndex: 0 | 1 | null } => {
      if (!me) return { playerId: null, slotIndex: null };
      const aliveOpponents = room.players.filter(
        (p) => p.alive && arePlayersOpponents(room, me, p)
      );
      if (aliveOpponents.length === 0) {
        return { playerId: null, slotIndex: null };
      }
      const existingValid = aliveOpponents.find(
        (p) => p.id === preferredPlayerId
      );
      if (existingValid) {
        return {
          playerId: existingValid.id,
          slotIndex: preferredSlotIndex ?? 0,
        };
      }
      return { playerId: aliveOpponents[0].id, slotIndex: 0 };
    },
    [me, room]
  );

  const mySinResources = useMemo(
    () => normalizeSinResources(me?.sinResources),
    [me?.sinResources]
  );

  const getReservedEgoCostExcludingSlot = useCallback(
    (excludeSlotIdx: 0 | 1) => {
      if (!me) return undefined;
      const otherSlot = me.slots.find((s) => s.slotIndex !== excludeSlotIdx);
      if (!otherSlot?.selectedSkillId) return undefined;
      const otherSk = getSkillFromConfig(config, otherSlot.selectedSkillId);
      return otherSk?.isEgo ? otherSk.egoCost : undefined;
    },
    [me, config]
  );

  const buildExtraTargets = useCallback(
    (
      skillId: string | null,
      primaryPlayerId: string | null,
      existing: Array<{ playerId: string; slotIndex: 0 | 1 }> = []
    ): Array<{ playerId: string; slotIndex: 0 | 1 }> => {
      if (!me || !skillId || !primaryPlayerId) return [];
      const sk = getSkillFromConfig(config, skillId);
      const maxExtra = Math.max(0, (sk?.attackWeight ?? 1) - 1);
      if (maxExtra === 0) return [];

      const aliveOpponents = room.players.filter(
        (p) =>
          p.alive &&
          p.id !== primaryPlayerId &&
          arePlayersOpponents(room, me, p)
      );
      const aliveIds = new Set(aliveOpponents.map((p) => p.id));
      const kept: Array<{ playerId: string; slotIndex: 0 | 1 }> = [];
      const used = new Set<string>();

      for (const t of existing) {
        if (kept.length >= maxExtra) break;
        if (aliveIds.has(t.playerId) && !used.has(t.playerId)) {
          used.add(t.playerId);
          kept.push(t);
        }
      }
      for (const opp of aliveOpponents) {
        if (kept.length >= maxExtra) break;
        if (!used.has(opp.id)) {
          used.add(opp.id);
          kept.push({ playerId: opp.id, slotIndex: 0 });
        }
      }
      return kept;
    },
    [me, config, room]
  );

  const assignSkillToSlot = useCallback(
    (
      slotIdx: 0 | 1,
      skillId: string,
      explicitTargetId?: string | null,
      explicitTargetSlot?: 0 | 1 | null
    ) => {
      if (room.phase !== 'PLANNING' || !me || !me.alive || me.ready) return;
      const sk = getSkillFromConfig(config, skillId);
      if (sk?.isEgo) {
        const reserved = getReservedEgoCostExcludingSlot(slotIdx);
        if (!canAffordEgoCost(mySinResources, sk.egoCost, reserved)) {
          return;
        }
      }
      const currentSlot = me.slots[slotIdx];
      const resolved = explicitTargetId
        ? {
            playerId: explicitTargetId,
            slotIndex: explicitTargetSlot ?? (0 as 0 | 1),
          }
        : resolveValidTarget(
            currentSlot.targetPlayerId,
            currentSlot.targetSlotIndex
          );

      const nextExtras = buildExtraTargets(
        skillId,
        resolved.playerId,
        currentSlot.extraTargets ?? []
      );
      onUpdateSlot(
        slotIdx,
        skillId,
        resolved.playerId,
        resolved.slotIndex,
        nextExtras
      );

      const otherSlot: 0 | 1 = slotIdx === 0 ? 1 : 0;
      if (!me.slots[otherSlot].selectedSkillId) {
        setActiveSlotIndex(otherSlot);
      } else {
        setActiveSlotIndex(slotIdx);
      }
    },
    [
      room.phase,
      me,
      config,
      mySinResources,
      getReservedEgoCostExcludingSlot,
      resolveValidTarget,
      buildExtraTargets,
      onUpdateSlot,
    ]
  );

  const handlePickHandCard = (skillId: string, handIdx: number) => {
    if (Date.now() < suppressClickUntilRef.current) return;
    if (room.phase !== 'PLANNING' || !me || !me.alive || me.ready) return;
    if (handIdx >= 0 && selectedHandIndices.has(handIdx)) return;
    setHoveredHandSkillId(null);
    assignSkillToSlot(activeSlotIndex, skillId);
  };

  const handleTargetEnemySlot = useCallback(
    (enemyId: string, enemySlotIdx: 0 | 1, forSlotIndex?: 0 | 1) => {
      if (room.phase !== 'PLANNING' || !me || !me.alive || me.ready) return;
      const targetObj = room.players.find((p) => p.id === enemyId);
      if (!targetObj || !targetObj.alive || !arePlayersOpponents(room, me, targetObj)) return;
      const slotIdx = forSlotIndex ?? activeSlotIndex;
      const currentSlot = me.slots[slotIdx];
      const nextExtras = buildExtraTargets(
        currentSlot.selectedSkillId,
        enemyId,
        (currentSlot.extraTargets ?? []).filter((t) => t.playerId !== enemyId)
      );
      onUpdateSlot(
        slotIdx,
        currentSlot.selectedSkillId,
        enemyId,
        enemySlotIdx,
        nextExtras
      );
    },
    [room, me, activeSlotIndex, buildExtraTargets, onUpdateSlot]
  );

  const handleTapEnemyCard = (enemy: PlayerState) => {
    if (Date.now() < suppressClickUntilRef.current) return;
    if (room.phase !== 'PLANNING' || !me || !me.alive || me.ready) return;
    if (!enemy.alive || !arePlayersOpponents(room, me, enemy)) return;

    const currentSlot = me.slots[activeSlotIndex];
    const sk = currentSlot.selectedSkillId
      ? getSkillFromConfig(config, currentSlot.selectedSkillId) ?? null
      : null;
    const weight = Math.max(1, sk?.attackWeight ?? 1);

    if (weight > 1 && currentSlot.targetPlayerId) {
      const currentExtras = currentSlot.extraTargets ?? [];
      if (currentSlot.targetPlayerId === enemy.id) {
        const nextEnemySlot: 0 | 1 =
          currentSlot.targetSlotIndex === 0 ? 1 : 0;
        onUpdateSlot(
          activeSlotIndex,
          currentSlot.selectedSkillId,
          enemy.id,
          nextEnemySlot,
          currentExtras
        );
        return;
      }

      const alreadyExtraIdx = currentExtras.findIndex(
        (t) => t.playerId === enemy.id
      );
      if (alreadyExtraIdx !== -1) {
        const filtered = currentExtras.filter((t) => t.playerId !== enemy.id);
        onUpdateSlot(
          activeSlotIndex,
          currentSlot.selectedSkillId,
          currentSlot.targetPlayerId,
          currentSlot.targetSlotIndex,
          filtered
        );
        return;
      }

      const maxExtra = weight - 1;
      const nextExtras =
        currentExtras.length < maxExtra
          ? [...currentExtras, { playerId: enemy.id, slotIndex: 0 as const }]
          : [
              ...currentExtras.slice(0, Math.max(0, maxExtra - 1)),
              { playerId: enemy.id, slotIndex: 0 as const },
            ];
      onUpdateSlot(
        activeSlotIndex,
        currentSlot.selectedSkillId,
        currentSlot.targetPlayerId,
        currentSlot.targetSlotIndex,
        nextExtras
      );
      return;
    }

    const nextEnemySlot: 0 | 1 =
      currentSlot.targetPlayerId === enemy.id &&
      currentSlot.targetSlotIndex === 0
        ? 1
        : 0;
    handleTargetEnemySlot(enemy.id, nextEnemySlot);
  };

  const handleClearSlot = (slotIdx: 0 | 1) => {
    if (room.phase !== 'PLANNING' || !me || !me.alive || me.ready) return;
    onUpdateSlot(slotIdx, null, null, null, [], {
      assistPartnerId: null,
      assistSkillId: null,
      assistTargetPlayerId: null,
    });
    setActiveSlotIndex(slotIdx);
  };

  const handleUpdateSlotAssist = (
    slotIdx: 0 | 1,
    patch: Partial<SlotAssistConfig>
  ) => {
    if (room.phase !== 'PLANNING' || !me || !me.alive || me.ready) return;
    const slot = me.slots[slotIdx];
    if (!slot || !slot.selectedSkillId) return;

    const nextPartnerId =
      patch.assistPartnerId !== undefined
        ? patch.assistPartnerId
        : (slot.assistPartnerId ?? null);

    let nextSkillId =
      patch.assistSkillId !== undefined
        ? patch.assistSkillId
        : (slot.assistSkillId ?? null);

    let nextAssistTargetId =
      patch.assistTargetPlayerId !== undefined
        ? patch.assistTargetPlayerId
        : (slot.assistTargetPlayerId ?? slot.targetPlayerId ?? null);

    if (!nextPartnerId) {
      nextSkillId = null;
      nextAssistTargetId = null;
    } else {
      const partner = room.players.find(
        (p) =>
          p.id === nextPartnerId &&
          p.alive &&
          p.id !== me.id &&
          (!isOneVsAll || !arePlayersOpponents(room, me, p))
      );
      if (!partner) {
        onUpdateSlot(
          slotIdx,
          slot.selectedSkillId,
          slot.targetPlayerId,
          slot.targetSlotIndex,
          slot.extraTargets ?? [],
          {
            assistPartnerId: null,
            assistSkillId: null,
            assistTargetPlayerId: null,
          }
        );
        return;
      }
      const pCfg = getPlayerConfig(room, partner.id);
      const validPartnerSkills = Object.values(pCfg.skills).filter(
        (sk) =>
          sk.skillCategory !== 'guard' &&
          sk.skillCategory !== 'evade' &&
          sk.skillCategory !== 'clashable_guard'
      );
      if (!nextSkillId || !validPartnerSkills.some((sk) => sk.id === nextSkillId)) {
        nextSkillId = validPartnerSkills[0]?.id ?? null;
      }
      if (!nextAssistTargetId || nextAssistTargetId === nextPartnerId) {
        const fallbackTgt =
          slot.targetPlayerId && slot.targetPlayerId !== nextPartnerId
            ? slot.targetPlayerId
            : room.players.find(
                (p) =>
                  p.alive &&
                  p.id !== nextPartnerId &&
                  arePlayersOpponents(room, partner, p)
              )?.id ?? null;
        nextAssistTargetId = fallbackTgt;
      }
    }

    onUpdateSlot(
      slotIdx,
      slot.selectedSkillId,
      slot.targetPlayerId,
      slot.targetSlotIndex,
      slot.extraTargets ?? [],
      {
        assistPartnerId: nextPartnerId,
        assistSkillId: nextSkillId,
        assistTargetPlayerId: nextAssistTargetId,
      }
    );
  };

  const handleToggleReady = () => {
    if (room.phase !== 'PLANNING' || !me || !me.alive) return;
    if (!me.ready) {
      for (const slot of me.slots) {
        if (slot.selectedSkillId) {
          const resolved = resolveValidTarget(
            slot.targetPlayerId,
            slot.targetSlotIndex
          );
          if (
            resolved.playerId !== slot.targetPlayerId ||
            resolved.slotIndex !== slot.targetSlotIndex
          ) {
            onUpdateSlot(
              slot.slotIndex,
              slot.selectedSkillId,
              resolved.playerId,
              resolved.slotIndex,
              buildExtraTargets(
                slot.selectedSkillId,
                resolved.playerId,
                slot.extraTargets ?? []
              )
            );
          }
        }
      }
    }
    onSetReady(!me.ready);
  };

  // Unified pointer drag-and-drop listeners (works for Mouse & Mobile Touch)
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;

      const dx = e.clientX - current.startX;
      const dy = e.clientY - current.startY;
      const dist = Math.hypot(dx, dy);
      const active = current.active || dist > 8;

      const updated: DragPayload = {
        ...current,
        curX: e.clientX,
        curY: e.clientY,
        active,
      };
      dragRef.current = updated;
      setDragState(updated);

      if (active) {
        setHoverDrop(hitTestDropTarget(e.clientX, e.clientY, current.kind));
      }
    };

    const handlePointerEnd = (e: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      dragRef.current = null;

      if (current.active) {
        suppressClickUntilRef.current = Date.now() + 140;
        const drop = hitTestDropTarget(e.clientX, e.clientY, current.kind);
        if (drop && me && room.phase === 'PLANNING' && me.alive && !me.ready) {
          if (current.kind === 'hand_skill') {
            if (drop.kind === 'enemy') {
              const chosenSlot: 0 | 1 = !me.slots[activeSlotIndex].selectedSkillId
                ? activeSlotIndex
                : !me.slots[0].selectedSkillId
                  ? 0
                  : !me.slots[1].selectedSkillId
                    ? 1
                    : activeSlotIndex;
              assignSkillToSlot(
                chosenSlot,
                current.skillId,
                drop.playerId,
                drop.slotIndex ?? 0
              );
            } else if (drop.kind === 'my_slot') {
              assignSkillToSlot(drop.slotIndex, current.skillId);
            }
          } else if (current.kind === 'slot_target' && drop.kind === 'enemy') {
            setActiveSlotIndex(current.slotIndex);
            handleTargetEnemySlot(
              drop.playerId,
              drop.slotIndex ?? 0,
              current.slotIndex
            );
          }
        }
      }

      setDragState(null);
      setHoverDrop(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [
    me,
    room.phase,
    activeSlotIndex,
    assignSkillToSlot,
    handleTargetEnemySlot,
  ]);

  // 2.5D Arena Camera Drag (Left or Right mouse drag moves camera & backdrop/floor)
  useEffect(() => {
    const minFrameMs = 1000 / Math.max(15, targetFps);

    const handleCamMove = (e: PointerEvent) => {
      const drag = camDragRef.current;
      if (!drag) return;
      if (dragRef.current?.active) {
        camDragRef.current = null;
        setIsCameraDragging(false);
        return;
      }
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        setIsCameraDragging(true);
        suppressClickUntilRef.current = Date.now() + 200;
        if (drag.button === 2) {
          suppressContextMenuUntilRef.current = Date.now() + 500;
        }
      }
      if (!drag.moved) return;

      const nextX = Math.max(-160, Math.min(160, drag.originX + dx * 0.55));
      const nextY = Math.max(-80, Math.min(80, drag.originY + dy * 0.45));

      const apply = () => {
        camRafRef.current = null;
        const now = performance.now();
        if (now - camLastFrameRef.current < minFrameMs * 0.8) {
          camRafRef.current = requestAnimationFrame(apply);
          return;
        }
        camLastFrameRef.current = now;
        setCameraOffset({ x: nextX, y: nextY });
      };

      if (camRafRef.current !== null) {
        cancelAnimationFrame(camRafRef.current);
      }
      camRafRef.current = requestAnimationFrame(apply);
    };

    const handleCamEnd = () => {
      const drag = camDragRef.current;
      if (!drag) return;
      if (drag.moved) {
        suppressClickUntilRef.current = Date.now() + 180;
        if (drag.button === 2) {
          suppressContextMenuUntilRef.current = Date.now() + 300;
        }
      }
      camDragRef.current = null;
      setIsCameraDragging(false);
    };

    window.addEventListener('pointermove', handleCamMove);
    window.addEventListener('pointerup', handleCamEnd);
    window.addEventListener('pointercancel', handleCamEnd);
    return () => {
      if (camRafRef.current !== null) {
        cancelAnimationFrame(camRafRef.current);
        camRafRef.current = null;
      }
      window.removeEventListener('pointermove', handleCamMove);
      window.removeEventListener('pointerup', handleCamEnd);
      window.removeEventListener('pointercancel', handleCamEnd);
    };
  }, [targetFps]);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) return;
    if (e.button === 2) {
      e.preventDefault();
      camDragRef.current = {
        button: 2,
        startX: e.clientX,
        startY: e.clientY,
        originX: cameraOffset.x,
        originY: cameraOffset.y,
        moved: false,
      };
      return;
    }
    if (e.button === 0) {
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.closest(
          'button, input, select, a, label, [role="button"], [data-no-camera-drag="true"], [data-drop-enemy-slot], [data-drop-my-slot]'
        )
      ) {
        return;
      }
      camDragRef.current = {
        button: 0,
        startX: e.clientX,
        startY: e.clientY,
        originX: cameraOffset.x,
        originY: cameraOffset.y,
        moved: false,
      };
    }
  };

  const startHandSkillDrag = (
    e: React.PointerEvent,
    skillId: string,
    handIdx: number
  ) => {
    if (room.phase !== 'PLANNING' || !me || !me.alive || me.ready) return;
    if (handIdx >= 0 && selectedHandIndices.has(handIdx)) return;
    const sk = getSkillFromConfig(config, skillId);
    if (!sk) return;
    if (sk.isEgo) {
      const reserved = getReservedEgoCostExcludingSlot(activeSlotIndex);
      if (!canAffordEgoCost(mySinResources, sk.egoCost, reserved)) return;
    }

    const payload: DragPayload = {
      kind: 'hand_skill',
      skillId,
      handIdx,
      skillName: sk.name,
      powerLabel: `${sk.basePower} ${sk.coinPower >= 0 ? `+${sk.coinPower}` : sk.coinPower}×${sk.coinCount}`,
      sinColor: SIN_COLORS[sk.affinity].primary,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      active: false,
    };
    dragRef.current = payload;
    setDragState(payload);
  };

  const startSlotTargetDrag = (
    e: React.PointerEvent,
    slotIndex: 0 | 1,
    immediate = false
  ) => {
    if (room.phase !== 'PLANNING' || !me || !me.alive || me.ready) return;
    if (immediate) {
      e.stopPropagation();
    }
    setActiveSlotIndex(slotIndex);

    const payload: DragPayload = {
      kind: 'slot_target',
      slotIndex,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      active: immediate,
    };
    dragRef.current = payload;
    setDragState(payload);
  };

  const hasAtLeastOneSkill = Boolean(
    me &&
      me.alive &&
      (me.slots[0].selectedSkillId || me.slots[1].selectedSkillId)
  );
  const bothSlotsConfigured = Boolean(
    me &&
      me.slots[0].selectedSkillId &&
      me.slots[0].targetPlayerId &&
      me.slots[1].selectedSkillId &&
      me.slots[1].targetPlayerId
  );

  const humanReadyCount = room.players.filter(
    (p) => !p.isBot && p.alive && p.ready
  ).length;
  const humanTotalCount = room.players.filter(
    (p) => !p.isBot && p.alive
  ).length;

  const isDraggingActive = Boolean(dragState?.active);

  const renderCombatantCard = (player: PlayerState, flank: 'left' | 'right') => {
    const isMe = player.id === yourPlayerId;
    const isJug = isPlayerJuggernaut(room, player);
    const isEnemy = me ? arePlayersOpponents(room, me, player) : !isMe;
    const isAlly = !isMe && isOneVsAll && !isEnemy;
    const canTargetEnemy =
      isEnemy &&
      room.phase === 'PLANNING' &&
      player.alive &&
      Boolean(me?.alive && !me.ready);

    const isTargetedByActiveCard =
      canTargetEnemy &&
      me?.slots[activeSlotIndex].targetPlayerId === player.id;

    const isExtraTargetedByActive =
      canTargetEnemy &&
      Boolean(
        me?.slots[activeSlotIndex].extraTargets?.some(
          (t) => t.playerId === player.id
        )
      );

    const isEnemyDropHovered =
      isDraggingActive &&
      hoverDrop?.kind === 'enemy' &&
      hoverDrop.playerId === player.id;

    const animState: 'idle' | 'staggered' | 'dead' = !player.alive
      ? 'dead'
      : player.staggered
        ? 'staggered'
        : 'idle';

    const playerConfig = getPlayerConfig(room, player.id);
    const activeStatuses = Object.keys(player.statuses ?? {}).filter((k) => {
      const st = player.statuses[k];
      return Boolean(st && (st.potency > 0 || st.count > 0));
    });

    const activeAuras = collectPlayerActiveAuras(
      player,
      ...allCustomStatusMaps,
      playerConfig.customStatuses
    );

    const effectiveSpriteSize = isJug ? Math.round(spriteSize * 1.35) : spriteSize;

    return (
      <div
        key={player.id}
        data-drop-enemy-id={canTargetEnemy ? player.id : undefined}
        onClick={() => {
          if (Date.now() < suppressClickUntilRef.current) return;
          if (canTargetEnemy) handleTapEnemyCard(player);
          if (!isMe) setInspectedPlayerId(player.id);
        }}
        className={`relative flex flex-col items-center select-none cursor-pointer transition-all ${
          isEnemyDropHovered
            ? 'scale-105 filter drop-shadow-[0_0_12px_#facc15]'
            : isTargetedByActiveCard
              ? 'scale-102 filter drop-shadow-[0_0_8px_#eab308]'
              : isExtraTargetedByActive
                ? 'filter drop-shadow-[0_0_8px_#f97316]'
                : isJug && player.alive
                  ? 'filter drop-shadow-[0_0_16px_rgba(220,38,38,0.55)]'
                  : ''
        } ${!player.alive ? 'opacity-45 grayscale' : ''}`}
      >
        {/* Role & Nameplate & Speed Slots Above Fighter */}
        <div className="flex flex-col items-center gap-0.5 mb-1 z-30">
          {isOneVsAll && (
            <div
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase inline-flex items-center gap-1 ${
                !player.alive
                  ? 'bg-[#2a1014] text-[#9e857a]'
                  : isJug
                    ? 'bg-[#991b1b] text-[#fef08a] border border-[#facc15]/60'
                    : isAlly
                      ? 'bg-[#064e3b] text-[#a7f3d0] border border-[#34d399]/40'
                      : 'bg-[#172554] text-[#bae6fd] border border-[#38bdf8]/40'
              }`}
            >
              {!player.alive ? (
                <>
                  <Skull className="w-2.5 h-2.5" />
                  Eliminated
                </>
              ) : isJug ? (
                <>
                  <Crown className="w-2.5 h-2.5 text-[#facc15]" />
                  Juggernaut
                </>
              ) : isAlly ? (
                'Ally Survivor'
              ) : (
                'Survivor'
              )}
            </div>
          )}

          <div
            className={`flex items-center gap-1 px-2 py-0.5 rounded border ${
              isJug
                ? 'bg-[#2b090e]/95 border-[#facc15]/60'
                : 'bg-[#120609]/90 border-[#3b151a]'
            }`}
          >
            <span className="text-[11px] font-bold text-[#f5ebd6] truncate max-w-[100px]">
              {player.name}
            </span>
            {isMe && <span className="text-[10px] text-[#facc15] font-bold">(You)</span>}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setInspectedPlayerId(player.id);
              }}
              title="Inspect"
              className="text-[#cbb5a2] hover:text-[#facc15]"
            >
              <Info className="w-2.5 h-2.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            {player.slots.map((slot) => {
              const sKey = `${player.id}:${slot.slotIndex}`;
              const skill = slot.selectedSkillId
                ? getSkillFromConfig(playerConfig, slot.selectedSkillId) ?? null
                : null;
              const isSelectedMySlot = isMe && activeSlotIndex === slot.slotIndex;
              const isTargetedByActive =
                canTargetEnemy &&
                me &&
                me.slots[activeSlotIndex].targetPlayerId === player.id &&
                me.slots[activeSlotIndex].targetSlotIndex === slot.slotIndex;

              const sinColor = skill ? SIN_COLORS[skill.affinity].primary : '#7f1d1d';

              return (
                <button
                  key={sKey}
                  ref={(el) => {
                    slotRefs.current[sKey] = el;
                  }}
                  type="button"
                  data-drop-enemy-slot={canTargetEnemy ? slot.slotIndex : undefined}
                  data-player-id={canTargetEnemy ? player.id : undefined}
                  data-drop-my-slot={isMe ? slot.slotIndex : undefined}
                  disabled={!player.alive || room.phase !== 'PLANNING' || (isAlly && !isMe)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (Date.now() < suppressClickUntilRef.current) return;
                    if (isMe) {
                      setActiveSlotIndex(slot.slotIndex);
                    } else if (canTargetEnemy) {
                      handleTargetEnemySlot(player.id, slot.slotIndex);
                    }
                  }}
                  className={`relative px-1.5 py-0.5 rounded text-[9px] font-mono-tabular flex items-center gap-0.5 transition-colors whitespace-nowrap ${
                    isSelectedMySlot
                      ? 'bg-[#eab308] text-[#080607] font-bold'
                      : isTargetedByActive
                        ? 'bg-[#991b1b] text-[#fef08a]'
                        : 'bg-[#0c0607]/90 text-[#e8d9cb] border border-[#2c1116] hover:bg-[#381219]'
                  }`}
                >
                  <span className="opacity-75">S{slot.speed}</span>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: isSelectedMySlot ? '#080607' : sinColor }} />
                  <span className="truncate max-w-[54px]">{skill ? skill.name : `S${slot.slotIndex + 1}`}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Fighter Grounded on Floor with Circular HP Ring */}
        <div className="relative flex items-center justify-center">
          {/* Ground Shadow Ellipse */}
          <div className="absolute -bottom-2 w-3/4 h-3 bg-black/65 rounded-full blur-[3px] pointer-events-none" />

          {isJug && player.alive && (
            <div className="pointer-events-none absolute -inset-2 rounded-full border-2 border-[#dc2626]/65 shadow-[0_0_24px_rgba(220,38,38,0.5)]" />
          )}

          <div
            className="relative flex items-center justify-center"
            style={{ width: effectiveSpriteSize + 10, height: effectiveSpriteSize + 10 }}
          >
            <CircularHpRing
              hp={player.hp}
              maxHp={player.maxHp}
              shield={player.shield}
              size={effectiveSpriteSize + 10}
            />
            <FighterSprite
              sprite={player.sprite}
              name={player.name}
              teamColor={isJug ? '#dc2626' : player.teamColor}
              facing={flank === 'left' ? 'right' : 'left'}
              animState={animState}
              size={effectiveSpriteSize}
              activeAuras={activeAuras}
              graphicsQuality={graphicsQuality}
            />
          </div>
        </div>

        {/* Status Effects Strip (Icon, Potency left, Count right, No text name) */}
        {activeStatuses.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1 mt-1 z-30">
            {activeStatuses.map((key) => {
              const st = player.statuses[key];
              const baseMeta = STATUS_META[key as StatusKey];
              const customMeta =
                playerConfig.customStatuses?.[key] ??
                config.customStatuses?.[key] ??
                room.config.customStatuses?.[key] ??
                allCustomStatusMaps.find((m) => m?.[key])?.[key];
              const color = baseMeta?.color ?? customMeta?.color ?? '#c084fc';
              const summary = baseMeta?.summary ?? customMeta?.summary ?? '';
              const shortTag = (baseMeta?.label ?? customMeta?.name ?? key).replace(/\s+/g, '').slice(0, 3).toUpperCase();

              return (
                <button
                  key={key}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setInspectedPlayerId(player.id);
                  }}
                  title={`${baseMeta?.label ?? customMeta?.name ?? key} — Potency ${st.potency} / Count ${st.count}${summary ? `\n${summary}` : ''}`}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0b0608]/95 border border-[#3b151a] transition-colors hover:bg-[#1b0b0f]"
                  style={{ borderColor: `${color}88` }}
                >
                  {customMeta?.iconUrl ? (
                    <img src={customMeta.iconUrl} alt="" className="w-3.5 h-3.5 object-contain rounded-[2px] shrink-0" />
                  ) : (
                    <span
                      className="w-3.5 h-3.5 rounded-[2px] flex items-center justify-center text-[7px] font-bold text-[#080607] shrink-0"
                      style={{ backgroundColor: color }}
                    >
                      {shortTag.slice(0, 2)}
                    </span>
                  )}
                  <span className="font-mono-tabular text-[10px] font-bold text-[#fef08a] leading-none">
                    {st.potency}
                  </span>
                  <span className="text-[9px] text-[#888] leading-none">/</span>
                  <span className="font-mono-tabular text-[10px] font-semibold text-[#cbb5a2] leading-none">
                    {st.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-1.5 sm:gap-2.5 flex-1 min-h-0">
      <div className="flex items-center justify-between gap-2 px-2 py-1 sm:px-3 sm:py-1.5 rounded bg-[#16080b] shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-2.5 text-[11px] sm:text-xs text-[#e8d9cb] font-mono-tabular min-w-0 truncate">
          {isOneVsAll ? (
            <>
              <span className="px-1.5 py-0.5 rounded bg-[#991b1b] text-[#fef08a] font-bold tracking-wider uppercase text-[10px]">
                ONE VS ALL
              </span>
              <span>T{room.turn}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#6ee7b7] font-semibold">
                Survivors {aliveSurvivorsCount}/{survivorPlayers.length}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">
                {room.phase === 'PREPARATION'
                  ? `Prep ${Math.max(1, Math.ceil(prepRemainingMs / 1000))}s`
                  : room.phase === 'COMBAT'
                    ? 'Clashing'
                    : `${humanReadyCount}/${humanTotalCount} Ready`}
              </span>
            </>
          ) : (
            <>
              <span className="font-semibold text-[#facc15]">
                R{room.round}/{room.maxRounds}
              </span>
              <span aria-hidden="true">·</span>
              <span>T{room.turn}</span>
              <span aria-hidden="true">·</span>
              <span className="hidden sm:inline">Room {room.roomId}</span>
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span className="truncate">
                {room.phase === 'COMBAT'
                  ? 'Clashing'
                  : `${humanReadyCount}/${humanTotalCount} Ready`}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowAllArrows((v) => !v)}
            className="px-2 py-1 rounded text-[11px] sm:text-xs font-medium bg-[#290e13] hover:bg-[#3b141b] text-[#f5ebd6] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            {showAllArrows ? (
              <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            ) : (
              <EyeOff className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            )}
            <span className="hidden sm:inline">
              {showAllArrows ? 'All Arrows' : 'My Arrows'}
            </span>
            <span className="sm:hidden">{showAllArrows ? 'All' : 'Mine'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            className="px-2 py-1 rounded text-[11px] sm:text-xs font-medium bg-[#290e13] hover:bg-[#3b141b] text-[#f5ebd6] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            {muted ? (
              <VolumeX className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            ) : (
              <Volume2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            )}
            <span>{muted ? 'Mute' : 'SFX'}</span>
          </button>

          <label
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#290e13] text-[10px] sm:text-xs text-[#e8d9cb]"
            title="Graphics Quality Level"
          >
            <span className="hidden sm:inline text-[#cbb5a2]">GFX</span>
            <select
              value={graphicsQuality}
              onChange={(e) => handleChangeGraphics(e.target.value as GraphicsQuality)}
              className="bg-transparent text-[#facc15] font-semibold focus:outline-none cursor-pointer"
              aria-label="Graphics Quality"
            >
              <option value="low" className="bg-[#16080b]">Low</option>
              <option value="medium" className="bg-[#16080b]">Med</option>
              <option value="high" className="bg-[#16080b]">High</option>
              <option value="ultra" className="bg-[#16080b]">Ultra</option>
            </select>
          </label>

          <label
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#290e13] text-[10px] sm:text-xs text-[#e8d9cb]"
            title="Target Frame Rate (FPS)"
          >
            <span className="hidden sm:inline text-[#cbb5a2]">FPS</span>
            <select
              value={targetFps}
              onChange={(e) => handleChangeFps(Number(e.target.value))}
              className="bg-transparent text-[#fef08a] font-mono-tabular font-semibold focus:outline-none cursor-pointer"
              aria-label="Target FPS"
            >
              <option value={30} className="bg-[#16080b]">30</option>
              <option value={60} className="bg-[#16080b]">60</option>
              <option value={120} className="bg-[#16080b]">120</option>
              <option value={144} className="bg-[#16080b]">144</option>
            </select>
          </label>

          <button
            type="button"
            onClick={() => onOpenEditor('skills')}
            className="hidden sm:inline-flex px-2.5 py-1 rounded text-xs font-medium bg-[#290e13] hover:bg-[#3b141b] text-[#facc15] whitespace-nowrap shrink-0"
          >
            Edit Skills & Media
          </button>
        </div>
      </div>

      {/* Dedicated ONE VS ALL Boss Health Bar & Survivor Squad Status */}
      {isOneVsAll && juggernautPlayer && (
        <div className="rounded bg-[#140609] border border-[#7f1d1d]/70 px-2.5 py-1.5 sm:px-3.5 sm:py-2 shrink-0 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-5 h-5 rounded bg-[#991b1b] text-[#facc15] flex items-center justify-center shrink-0">
                <Crown className="w-3.5 h-3.5" />
              </span>
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#facc15]">
                Juggernaut
              </span>
              <span className="text-xs sm:text-sm font-semibold text-[#f5ebd6] truncate">
                {juggernautPlayer.name}
                {juggernautPlayer.id === yourPlayerId ? ' (You)' : ''}
              </span>
              {juggernautPlayer.staggered && juggernautPlayer.alive && (
                <span className="px-1.5 py-0.5 rounded bg-[#7f1d1d] text-[10px] font-bold text-[#fef08a]">
                  STAGGERED
                </span>
              )}
              {!juggernautPlayer.alive && (
                <span className="px-1.5 py-0.5 rounded bg-[#27272a] text-[10px] font-bold text-[#d4d4d8]">
                  DEFEATED
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 text-[11px] sm:text-xs font-mono-tabular shrink-0">
              {(juggernautPlayer.shield ?? 0) > 0 && (
                <span className="text-[#22d3ee] font-semibold">
                  +{juggernautPlayer.shield} SHD
                </span>
              )}
              <span className="text-[#f5ebd6] font-bold">
                {juggernautPlayer.hp} / {juggernautPlayer.maxHp} HP
              </span>
              <span className="text-[#cbb5a2]">
                SP {juggernautPlayer.sp >= 0 ? `+${juggernautPlayer.sp}` : juggernautPlayer.sp}
              </span>
            </div>
          </div>

          <div className="relative h-2.5 sm:h-3 w-full rounded bg-[#080405] overflow-hidden border border-[#3a1218]">
            <div
              className="h-full bg-gradient-to-r from-[#b91c1c] via-[#dc2626] to-[#facc15] transition-all duration-300"
              style={{
                width: `${Math.max(
                  0,
                  Math.min(100, (juggernautPlayer.hp / Math.max(1, juggernautPlayer.maxHp)) * 100)
                )}%`,
              }}
            />
            {juggernautPlayer.maxHp > 0 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#fef08a]/80"
                style={{
                  left: `${Math.min(
                    98,
                    Math.max(2, (juggernautPlayer.staggerThreshold / juggernautPlayer.maxHp) * 100)
                  )}%`,
                }}
                title={`Stagger Threshold: ${juggernautPlayer.staggerThreshold} HP`}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {survivorPlayers.map((surv) => {
              const pct = Math.max(
                0,
                Math.min(100, (surv.hp / Math.max(1, surv.maxHp)) * 100)
              );
              return (
                <div
                  key={surv.id}
                  className={`flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-[#0b0507] border text-[10px] font-mono-tabular ${
                    surv.alive
                      ? surv.id === yourPlayerId
                        ? 'border-[#eab308]/60 text-[#f5ebd6]'
                        : 'border-[#2d1217] text-[#e8d9cb]'
                      : 'border-[#271014] text-[#7c5d57] opacity-60'
                  }`}
                >
                  <span className="truncate max-w-[72px] font-sans font-medium">
                    {surv.name}
                    {surv.id === yourPlayerId ? ' (You)' : ''}
                  </span>
                  {surv.alive ? (
                    <>
                      <div className="w-10 h-1.5 rounded bg-[#1a0a0d] overflow-hidden">
                        <div
                          className="h-full bg-[#22c55e] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span>{surv.hp}</span>
                    </>
                  ) : (
                    <span className="text-[#fca5a5] font-semibold">KO</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Clash Odds Top GUI (Planning Phase) */}
      {room.phase === 'PLANNING' && me && me.alive && (() => {
        const mySlot = me.slots[activeSlotIndex];

        // Determine left (your) skill: dragged hand skill > hovered hand skill > active slot skill
        const isDraggingSkillToEnemy = Boolean(
          dragState?.active &&
            dragState.kind === 'hand_skill' &&
            hoverDrop?.kind === 'enemy'
        );
        const isHoveringHandSkill = Boolean(!dragState?.active && hoveredHandSkillId);
        const leftSkillId =
          isDraggingSkillToEnemy && dragState?.kind === 'hand_skill'
            ? dragState.skillId
            : isHoveringHandSkill
              ? hoveredHandSkillId
              : mySlot.selectedSkillId;
        const leftSkill = leftSkillId
          ? getSkillFromConfig(config, leftSkillId) ?? null
          : null;

        // Determine right (opponent) player & slot: drag hover > pointer hover > active slot pairing/target
        let oppPlayer: PlayerState | undefined;
        let oppSlotIdx: 0 | 1 | null = null;
        let previewSource: 'drag' | 'hover' | 'assigned' = isHoveringHandSkill
          ? 'hover'
          : 'assigned';

        if (dragState?.active && hoverDrop?.kind === 'enemy') {
          oppPlayer = room.players.find(
            (p) => p.id === hoverDrop.playerId && p.alive
          );
          oppSlotIdx = hoverDrop.slotIndex ?? 0;
          previewSource = 'drag';
        } else if (hoveredEnemySlot) {
          oppPlayer = room.players.find(
            (p) => p.id === hoveredEnemySlot.playerId && p.alive
          );
          oppSlotIdx = hoveredEnemySlot.slotIndex;
          previewSource = 'hover';
        } else {
          // Check planned clash pairing involving active slot first
          const activeClash = plannedPairings.find(
            (pair) =>
              pair.kind === 'clash' &&
              ((pair.left.playerId === me.id &&
                pair.left.slotIndex === activeSlotIndex) ||
                (pair.rightPlayerId === me.id &&
                  pair.rightSlotIndex === activeSlotIndex))
          );

          if (activeClash) {
            if (activeClash.left.playerId === me.id) {
              oppPlayer = room.players.find(
                (p) => p.id === activeClash.rightPlayerId && p.alive
              );
              oppSlotIdx = activeClash.rightSlotIndex;
            } else {
              oppPlayer = room.players.find(
                (p) => p.id === activeClash.left.playerId && p.alive
              );
              oppSlotIdx = activeClash.left.slotIndex;
            }
          } else if (mySlot.targetPlayerId) {
            oppPlayer = room.players.find(
              (p) => p.id === mySlot.targetPlayerId && p.alive
            );
            oppSlotIdx = mySlot.targetSlotIndex ?? 0;
          }
        }

        const oppSlot =
          oppPlayer && oppSlotIdx !== null ? oppPlayer.slots[oppSlotIdx] : null;
        const oppConfig = oppPlayer ? getPlayerConfig(room, oppPlayer.id) : null;
        const rightSkill =
          oppSlot?.selectedSkillId && oppConfig
            ? getSkillFromConfig(oppConfig, oppSlot.selectedSkillId) ?? null
            : null;

        const leftCat = leftSkill?.skillCategory ?? 'attack';
        const rightCat = rightSkill?.skillCategory ?? 'attack';
        const isLeftGuard = leftCat === 'guard' || leftCat === 'clashable_guard';
        const isRightOffensive =
          rightCat === 'attack' || rightCat === 'clashable_counter';

        // Check whether this matchup is an actual clash or unopposed
        let engagementKind: 'clash' | 'unopposed' | 'staggered' | 'pending' = 'pending';
        if (oppPlayer && oppSlot) {
          if (oppPlayer.staggered) {
            engagementKind = 'staggered';
          } else if (leftCat === 'counter' || rightCat === 'counter') {
            engagementKind = leftSkill ? 'unopposed' : 'pending';
          } else if (previewSource !== 'assigned') {
            const oppTargetsMe =
              oppSlot.targetPlayerId === me.id &&
              oppSlot.targetSlotIndex === activeSlotIndex;
            engagementKind =
              oppTargetsMe || mySlot.speed >= oppSlot.speed ? 'clash' : 'unopposed';
          } else {
            const planned = plannedPairings.find(
              (pair) =>
                (pair.left.playerId === me.id &&
                  pair.left.slotIndex === activeSlotIndex) ||
                (pair.kind === 'clash' &&
                  pair.rightPlayerId === me.id &&
                  pair.rightSlotIndex === activeSlotIndex)
            );
            engagementKind =
              planned?.kind === 'clash'
                ? 'clash'
                : leftSkill
                  ? 'unopposed'
                  : 'pending';
          }
        }

        const canShowClashOdds =
          Boolean(leftSkill && rightSkill && oppPlayer) &&
          leftCat !== 'counter' &&
          rightCat !== 'counter' &&
          !(leftCat === 'evade' && !isRightOffensive) &&
          !(rightCat === 'evade' && leftCat !== 'attack' && leftCat !== 'clashable_counter');

        const odds =
          canShowClashOdds && leftSkill && rightSkill && oppPlayer
            ? calculateClashOddsPreview({
                leftSkill,
                leftPlayer: me,
                rightSkill,
                rightPlayer: oppPlayer,
                balanceLimits: room.config.balanceLimits,
              })
            : null;

        const leftSoloBounds =
          !odds && leftSkill
            ? getSkillClashBounds(
                leftSkill,
                me,
                oppPlayer ?? null,
                room.config.balanceLimits
              )
            : null;

        const rightSoloBounds =
          !odds && rightSkill && oppPlayer
            ? getSkillClashBounds(
                rightSkill,
                oppPlayer,
                me,
                room.config.balanceLimits
              )
            : null;

        const leftMin = odds ? odds.leftMinPower : leftSoloBounds?.minPower ?? null;
        const leftMax = odds ? odds.leftMaxPower : leftSoloBounds?.maxPower ?? null;
        const rightMin = odds ? odds.rightMinPower : rightSoloBounds?.minPower ?? null;
        const rightMax = odds ? odds.rightMaxPower : rightSoloBounds?.maxPower ?? null;

        const verdictStyles: Record<
          ClashVerdict,
          { box: string; text: string; sub: string }
        > = {
          dominating: {
            box: 'bg-[#2c2106] border-[#facc15]/60',
            text: 'text-[#fde047]',
            sub: 'text-[#fef08a]/85',
          },
          favored: {
            box: 'bg-[#08241b] border-[#34d399]/55',
            text: 'text-[#6ee7b7]',
            sub: 'text-[#a7f3d0]/80',
          },
          neutral: {
            box: 'bg-[#221216] border-[#cbb5a2]/40',
            text: 'text-[#f5ebd6]',
            sub: 'text-[#d8c7b8]',
          },
          struggling: {
            box: 'bg-[#2d1407] border-[#fb923c]/55',
            text: 'text-[#fdba74]',
            sub: 'text-[#fed7aa]/80',
          },
          hopeless: {
            box: 'bg-[#360b11] border-[#ef4444]/60',
            text: 'text-[#fca5a5]',
            sub: 'text-[#fecaca]/80',
          },
        };

        const activeStyle =
          leftCat === 'counter'
            ? {
                box: 'bg-[#2d1407] border-[#fb923c]/55',
                text: 'text-[#fdba74]',
                sub: 'text-[#fed7aa]/85',
              }
            : isLeftGuard && !odds
              ? {
                  box: 'bg-[#08222a] border-[#22d3ee]/55',
                  text: 'text-[#67e8f9]',
                  sub: 'text-[#a5f3fc]/85',
                }
              : leftCat === 'evade' && !odds
                ? {
                    box: 'bg-[#06281e] border-[#34d399]/55',
                    text: 'text-[#6ee7b7]',
                    sub: 'text-[#a7f3d0]/85',
                  }
                : odds
                  ? verdictStyles[odds.verdict]
                  : engagementKind === 'staggered' && leftSkill
                    ? verdictStyles.dominating
                    : {
                        box: 'bg-[#1a0a0d] border-[#3a161c]',
                        text: 'text-[#cbb5a2]',
                        sub: 'text-[#9e857a]',
                      };

        const centerHeadline =
          leftCat === 'counter'
            ? 'Counter Ready'
            : odds
              ? odds.verdictLabel
              : isLeftGuard
                ? leftCat === 'clashable_guard'
                  ? 'Clash Guard'
                  : 'Guard'
                : leftCat === 'evade'
                  ? 'Evade Ready'
                  : engagementKind === 'staggered' && leftSkill
                    ? 'Dominating'
                    : !leftSkill
                      ? 'No Skill'
                      : !oppPlayer
                        ? 'No Target'
                        : 'Unopposed';

        const centerMeta =
          leftCat === 'counter'
            ? 'Activates Only After Hit'
            : odds
              ? `${odds.winPercent}% · ${
                  isLeftGuard
                    ? 'Guard (+Shield)'
                    : leftCat === 'clashable_counter'
                      ? 'Clash Counter'
                      : leftCat === 'evade'
                        ? 'Evade Dodge'
                        : engagementKind === 'clash'
                          ? 'Clash'
                          : engagementKind === 'staggered'
                            ? 'Staggered'
                            : 'Unopposed'
                }${previewSource !== 'assigned' ? ' · Preview' : ''}`
              : isLeftGuard && leftSkill
                ? 'Win Clash = +Shield (0 Dmg)'
                : leftCat === 'evade' && leftSkill
                  ? 'Dodge if Roll > Enemy'
                  : engagementKind === 'staggered' && leftSkill
                    ? '100% · Target Staggered'
                    : !leftSkill
                      ? 'Equip skill below'
                      : !oppPlayer
                        ? 'Select target'
                        : rightCat === 'counter'
                          ? 'Unopposed · Enemy Counters'
                          : leftCat === 'clashable_counter'
                            ? 'Clash Counter'
                            : 'Enemy skill hidden';

        return (
          <div className="rounded bg-[#140709] border border-[#321218] px-2 py-1 sm:px-3 sm:py-1.5 shrink-0">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 sm:gap-3">
              {/* Left Side: Your Skill + Min/Max Clash Power */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-2.5 min-w-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: leftSkill
                          ? SIN_COLORS[leftSkill.affinity].primary
                          : '#5c232b',
                      }}
                    />
                    <span className="text-[11px] sm:text-xs font-semibold text-[#f5ebd6] truncate">
                      {leftSkill ? leftSkill.name : `Your Slot ${activeSlotIndex + 1}`}
                    </span>
                  </div>
                  <div className="hidden sm:flex items-center gap-1.5 text-[10px] text-[#cbb5a2] font-mono-tabular">
                    <span>You · S{activeSlotIndex + 1}</span>
                    {leftSkill && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">
                          {leftCat === 'clashable_guard'
                            ? `${SIN_COLORS[leftSkill.affinity].label} · Clash Guard`
                            : leftCat === 'guard'
                              ? `${SIN_COLORS[leftSkill.affinity].label} · Guard`
                              : leftCat === 'evade'
                                ? `${SIN_COLORS[leftSkill.affinity].label} · Evade`
                                : leftCat === 'clashable_counter'
                                  ? `Clash Counter (${leftSkill.attackType})`
                                  : leftCat === 'counter'
                                    ? `Counter (${leftSkill.attackType})`
                                    : leftSkill.attackType}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{leftSkill.coinCount}c</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 bg-[#0b0506] border border-[#2a1014] rounded px-1.5 py-0.5 sm:px-2.5 sm:py-1 shrink-0 self-start sm:self-auto">
                  <div className="text-center leading-tight">
                    <div className="text-[8px] sm:text-[9px] text-[#a88b7f] font-mono-tabular">
                      MIN
                    </div>
                    <div className="text-xs sm:text-sm font-bold font-mono-tabular text-[#e8d9cb]">
                      {leftMin !== null ? leftMin : '—'}
                    </div>
                  </div>
                  <span className="text-[#6d454c] text-xs font-mono-tabular">/</span>
                  <div className="text-center leading-tight">
                    <div className="text-[8px] sm:text-[9px] text-[#a88b7f] font-mono-tabular">
                      MAX
                    </div>
                    <div className="text-xs sm:text-sm font-bold font-mono-tabular text-[#facc15]">
                      {leftMax !== null ? leftMax : '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Center: Clash Odds Verdict + Quick S1/S2 Switch */}
              <div
                className={`rounded border px-2 py-0.5 sm:px-3.5 sm:py-1 text-center min-w-[116px] sm:min-w-[178px] shrink-0 transition-colors ${activeStyle.box}`}
              >
                <div className="flex items-center justify-center gap-1 mb-0.5">
                  {([0, 1] as const).map((sIdx) => (
                    <button
                      key={sIdx}
                      type="button"
                      onClick={() => setActiveSlotIndex(sIdx)}
                      className={`px-1.5 py-0 rounded text-[9px] font-mono-tabular font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        activeSlotIndex === sIdx
                          ? 'bg-[#eab308] text-[#080607]'
                          : 'bg-[#0c0507]/80 text-[#cbb5a2] hover:text-[#fef08a]'
                      }`}
                    >
                      S{sIdx + 1}
                    </button>
                  ))}
                  <span
                    className={`text-[9px] sm:text-[10px] font-mono-tabular whitespace-nowrap ${activeStyle.sub}`}
                  >
                    {centerMeta}
                  </span>
                </div>
                <div
                  className={`font-display text-xs sm:text-sm font-bold tracking-tight leading-tight whitespace-nowrap ${activeStyle.text}`}
                >
                  {centerHeadline}
                </div>
              </div>

              {/* Right Side: Target / Opponent Skill + Min/Max Clash Power */}
              <div className="flex flex-col sm:flex-row-reverse sm:items-center justify-between gap-0.5 sm:gap-2.5 min-w-0">
                <div className="min-w-0 text-right">
                  <div className="flex items-center justify-end gap-1.5 min-w-0">
                    <span className="text-[11px] sm:text-xs font-semibold text-[#f5ebd6] truncate">
                      {rightSkill
                        ? rightSkill.name
                        : oppPlayer
                          ? `${oppPlayer.name} S${(oppSlotIdx ?? 0) + 1}`
                          : 'Target Skill'}
                    </span>
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: rightSkill
                          ? SIN_COLORS[rightSkill.affinity].primary
                          : '#5c232b',
                      }}
                    />
                  </div>
                  <div className="hidden sm:flex items-center justify-end gap-1.5 text-[10px] text-[#cbb5a2] font-mono-tabular">
                    {oppPlayer ? (
                      <>
                        <span className="truncate max-w-[110px]">
                          {oppPlayer.name}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>S{(oppSlotIdx ?? 0) + 1}</span>
                        {rightSkill && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{rightSkill.coinCount}c</span>
                          </>
                        )}
                      </>
                    ) : (
                      <span>No target selected</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 bg-[#0b0506] border border-[#2a1014] rounded px-1.5 py-0.5 sm:px-2.5 sm:py-1 shrink-0 self-end sm:self-auto">
                  <div className="text-center leading-tight">
                    <div className="text-[8px] sm:text-[9px] text-[#a88b7f] font-mono-tabular">
                      MIN
                    </div>
                    <div className="text-xs sm:text-sm font-bold font-mono-tabular text-[#e8d9cb]">
                      {rightMin !== null ? rightMin : '—'}
                    </div>
                  </div>
                  <span className="text-[#6d454c] text-xs font-mono-tabular">/</span>
                  <div className="text-center leading-tight">
                    <div className="text-[8px] sm:text-[9px] text-[#a88b7f] font-mono-tabular">
                      MAX
                    </div>
                    <div className="text-xs sm:text-sm font-bold font-mono-tabular text-[#f87171]">
                      {rightMax !== null ? rightMax : '—'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Main Battle Stage or Cutscene Theater */}
      {room.phase === 'COMBAT' && activeResolution ? (
        <ClashCutsceneTheater
          resolution={activeResolution}
          players={room.players}
          config={config}
          defaultConfig={room.config}
          playerConfigs={room.playerConfigs}
          juggernautConfigs={room.juggernautConfigs}
          muted={muted}
          graphicsQuality={graphicsQuality}
          targetFps={targetFps}
          onSkip={onSkipCombat}
        />
      ) : (
        <div
          ref={stageRef}
          onPointerDown={handleStagePointerDown}
          onContextMenu={(e) => {
            if (
              Date.now() < suppressContextMenuUntilRef.current ||
              camDragRef.current?.button === 2
            ) {
              e.preventDefault();
            }
            e.preventDefault();
          }}
          style={{ perspective: '1100px' }}
          className={`relative rounded overflow-hidden p-1.5 sm:p-3 bg-[#0e0608] flex-1 min-h-0 flex flex-col justify-center select-none touch-none ${
            isCameraDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          {/* 2.5D Far Backdrop Layer */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              transform: `translate3d(${cameraOffset.x * 0.35}px, ${cameraOffset.y * 0.25}px, -40px) scale(1.16)`,
            }}
          >
            {config.arenaBackgroundUrl ? (
              <>
                <img
                  src={config.arenaBackgroundUrl}
                  alt="Uploaded arena backdrop"
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-cover ${
                    graphicsQuality === 'ultra'
                      ? 'opacity-65'
                      : graphicsQuality === 'high'
                        ? 'opacity-50'
                        : 'opacity-40'
                  }`}
                />
                <div className="absolute inset-0 bg-gradient-to-b from-[#080607]/65 via-[#080607]/45 to-[#080607]/85" />
              </>
            ) : (
              <div
                className="w-full h-full"
                style={{
                  background:
                    graphicsQuality === 'low'
                      ? '#0e0608'
                      : 'radial-gradient(circle at 50% 30%, #2a0c13 0%, #120609 55%, #070405 100%)',
                }}
              />
            )}
          </div>

          {/* 2.5D Perspective Ground Floor Plane */}
          <div
            className="pointer-events-none absolute inset-x-[-15%] bottom-[-12%] h-[78%] overflow-hidden"
            style={{
              transformOrigin: '50% 100%',
              transform: `perspective(900px) rotateX(${60 - cameraOffset.y * 0.08}deg) translate3d(${cameraOffset.x * 0.72}px, ${cameraOffset.y * 0.45}px, 0) scale(1.25)`,
            }}
          >
            {config.arenaFloorUrl ? (
              <img
                src={config.arenaFloorUrl}
                alt="2.5D Arena Floor"
                referrerPolicy="no-referrer"
                className={`w-full h-full object-cover ${
                  graphicsQuality === 'ultra' ? 'opacity-85' : 'opacity-70'
                }`}
              />
            ) : (
              <div className="w-full h-full arena-floor-grid opacity-75" />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-[#080607]/90 via-transparent to-[#080607]/80" />
          </div>

          {/* High / Ultra Atmospheric Rim Vignette */}
          {(graphicsQuality === 'high' || graphicsQuality === 'ultra') && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                boxShadow:
                  graphicsQuality === 'ultra'
                    ? 'inset 0 0 90px rgba(0,0,0,0.75), inset 0 1px 0 rgba(250,204,21,0.12)'
                    : 'inset 0 0 60px rgba(0,0,0,0.65)',
              }}
            />
          )}

          {(Math.abs(cameraOffset.x) > 1 || Math.abs(cameraOffset.y) > 1) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCameraOffset({ x: 0, y: 0 });
              }}
              className="absolute top-2 right-2 z-30 px-2 py-0.5 rounded bg-[#16080b]/90 hover:bg-[#290e13] border border-[#3a161c] text-[10px] text-[#facc15] font-medium"
            >
              Reset View
            </button>
          )}

          <svg className="pointer-events-none absolute inset-0 w-full h-full z-20">
            <defs>
              <marker
                id="arrow-clash"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#facc15" />
              </marker>
              <marker
                id="arrow-onesided"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#dc2626" />
              </marker>
              <marker
                id="arrow-aoe"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#f97316" />
              </marker>
              <marker
                id="arrow-assist"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#c084fc" />
              </marker>
            </defs>

            {room.players.map((p) =>
              p.slots.map((slot) => {
                if (
                  !p.alive ||
                  !slot.targetPlayerId ||
                  slot.targetSlotIndex === null
                ) {
                  return null;
                }
                if (!showAllArrows && p.id !== yourPlayerId) return null;

                const fromKey = `${p.id}:${slot.slotIndex}`;
                const toKey = `${slot.targetPlayerId}:${slot.targetSlotIndex}`;
                const from = slotCoords[fromKey];
                const to = slotCoords[toKey];
                if (!from || !to) return null;

                const isClash = plannedPairings.some(
                  (pair) =>
                    pair.kind === 'clash' &&
                    ((pair.left.playerId === p.id &&
                      pair.left.slotIndex === slot.slotIndex) ||
                      (pair.rightPlayerId === p.id &&
                        pair.rightSlotIndex === slot.slotIndex))
                );

                const midX = (from.x + to.x) / 2;
                const midY = Math.min(from.y, to.y) - 48;
                const strokeColor = isClash ? '#facc15' : '#dc2626';

                const pConf = getPlayerConfig(room, p.id);
                const slSk = slot.selectedSkillId
                  ? getSkillFromConfig(pConf, slot.selectedSkillId) ?? null
                  : null;
                const maxExtra = Math.max(0, (slSk?.attackWeight ?? 1) - 1);
                const extraList = (slot.extraTargets ?? []).slice(0, maxExtra);

                const assistFrom = slot.assistPartnerId
                  ? slotCoords[`${slot.assistPartnerId}:0`]
                  : null;
                const assistTargetId =
                  slot.assistTargetPlayerId ?? slot.targetPlayerId;
                const assistTo = assistTargetId
                  ? slotCoords[`${assistTargetId}:0`]
                  : null;

                return (
                  <g key={`${fromKey}->${toKey}`}>
                    {lowLagMode ? (
                      <line
                        x1={from.x}
                        y1={from.y}
                        x2={to.x}
                        y2={to.y}
                        stroke={strokeColor}
                        strokeWidth={p.id === yourPlayerId ? 2.5 : 1.5}
                        strokeDasharray={isClash ? undefined : '5 4'}
                        strokeOpacity={p.id === yourPlayerId ? 0.95 : 0.45}
                        markerEnd={
                          isClash ? 'url(#arrow-clash)' : 'url(#arrow-onesided)'
                        }
                      />
                    ) : (
                      <path
                        d={`M ${from.x} ${from.y} Q ${midX} ${midY} ${to.x} ${to.y}`}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={p.id === yourPlayerId ? 2.5 : 1.5}
                        strokeDasharray={isClash ? undefined : '5 4'}
                        strokeOpacity={p.id === yourPlayerId ? 0.95 : 0.45}
                        markerEnd={
                          isClash ? 'url(#arrow-clash)' : 'url(#arrow-onesided)'
                        }
                      />
                    )}
                    {assistFrom && assistTo && (
                      <line
                        x1={assistFrom.x}
                        y1={assistFrom.y}
                        x2={assistTo.x}
                        y2={assistTo.y}
                        stroke="#c084fc"
                        strokeWidth={2}
                        strokeDasharray="4 3"
                        strokeOpacity={0.9}
                        markerEnd="url(#arrow-assist)"
                      />
                    )}
                    {extraList.map((ext) => {
                      const extTo = slotCoords[`${ext.playerId}:${ext.slotIndex}`];
                      if (!extTo) return null;
                      const extMidX = (from.x + extTo.x) / 2;
                      const extMidY = Math.min(from.y, extTo.y) - 28;
                      return lowLagMode ? (
                        <line
                          key={`${fromKey}->ext-${ext.playerId}`}
                          x1={from.x}
                          y1={from.y}
                          x2={extTo.x}
                          y2={extTo.y}
                          stroke="#f97316"
                          strokeWidth={p.id === yourPlayerId ? 1.8 : 1.2}
                          strokeDasharray="4 4"
                          strokeOpacity={p.id === yourPlayerId ? 0.85 : 0.35}
                          markerEnd="url(#arrow-aoe)"
                        />
                      ) : (
                        <path
                          key={`${fromKey}->ext-${ext.playerId}`}
                          d={`M ${from.x} ${from.y} Q ${extMidX} ${extMidY} ${extTo.x} ${extTo.y}`}
                          fill="none"
                          stroke="#f97316"
                          strokeWidth={p.id === yourPlayerId ? 1.8 : 1.2}
                          strokeDasharray="4 4"
                          strokeOpacity={p.id === yourPlayerId ? 0.85 : 0.35}
                          markerEnd="url(#arrow-aoe)"
                        />
                      );
                    })}
                    {p.id === yourPlayerId && (
                      <text
                        x={midX}
                        y={midY + 14}
                        textAnchor="middle"
                        fill={strokeColor}
                        fontSize="10"
                        fontWeight="700"
                        className="font-mono-tabular"
                      >
                        {isClash ? 'CLASH' : 'ONE-SIDED'}
                        {extraList.length > 0 ? ` +${extraList.length} AoE` : ''}
                        {slot.assistPartnerId ? ' +COMBO' : ''}
                      </text>
                    )}
                  </g>
                );
              })
            )}
          </svg>

          <div
            className="relative z-10 grid grid-cols-2 gap-1.5 sm:gap-4 lg:gap-6 items-center"
            style={{
              transform: `translate3d(${cameraOffset.x * 0.52}px, ${cameraOffset.y * 0.3}px, 0) rotateY(${cameraOffset.x * 0.03}deg) rotateX(${-cameraOffset.y * 0.03}deg)`,
            }}
          >
            <div className={isDenseFlank ? 'space-y-1 sm:space-y-1.5' : 'space-y-2.5'}>
              {leftFlank.map((p) => renderCombatantCard(p, 'left'))}
            </div>
            <div className={isDenseFlank ? 'space-y-1 sm:space-y-1.5' : 'space-y-2.5'}>
              {rightFlank.map((p) => renderCombatantCard(p, 'right'))}
            </div>
          </div>

          {room.phase === 'PREPARATION' && isOneVsAll && (
            <div className="absolute inset-0 z-40 flex items-center justify-center p-3 bg-black/55 backdrop-blur-[2px]">
              <div className="max-w-md w-full rounded-lg bg-[#14070a]/95 border border-[#eab308]/50 p-4 sm:p-5 text-center space-y-3 shadow-2xl">
                <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#facc15]">
                  ONE VS ALL · ARENA TELEPORT COMPLETE
                </div>
                <h2 className="font-display text-lg sm:text-2xl font-bold text-[#f5ebd6]">
                  {juggernautPlayer?.id === yourPlayerId
                    ? 'You Are The Juggernaut'
                    : 'You Are A Survivor'}
                </h2>
                <p className="text-xs text-[#e8d9cb] leading-relaxed">
                  {juggernautPlayer?.id === yourPlayerId
                    ? `Tower over ${survivorPlayers.length} Survivors with ${juggernautPlayer?.maxHp ?? 5000} HP and your custom Juggernaut build. Eliminate everyone to win.`
                    : `Work together with fellow Survivors to bring down ${juggernautPlayer?.name ?? 'the Juggernaut'} (${juggernautPlayer?.maxHp ?? 5000} HP).`}
                </p>
                <div className="space-y-1.5 pt-1">
                  <div className="font-mono-tabular text-sm font-bold text-[#fef08a]">
                    Match Begins In {Math.max(1, Math.ceil(prepRemainingMs / 1000))}s
                  </div>
                  <div className="h-2 w-full rounded bg-[#080405] overflow-hidden">
                    <div
                      className="h-full bg-[#eab308] transition-all duration-100"
                      style={{
                        width: `${Math.min(100, Math.max(0, (prepRemainingMs / 5000) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Planning Control Deck */}
      {room.phase === 'PLANNING' && me && (
        <div className="rounded bg-[#16080b] p-2 sm:p-3 space-y-1.5 sm:space-y-2.5 shrink-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 sm:gap-3">
            <div className="grid grid-cols-2 lg:flex lg:flex-wrap items-stretch gap-1.5 sm:gap-2 flex-1">
              {me.slots.map((slot) => {
                const skill = slot.selectedSkillId
                  ? getSkillFromConfig(config, slot.selectedSkillId) ?? null
                  : null;
                const targetPlayer = room.players.find(
                  (p) => p.id === slot.targetPlayerId
                );
                const isActive = activeSlotIndex === slot.slotIndex;
                const isSlotHovered =
                  isDraggingActive &&
                  hoverDrop?.kind === 'my_slot' &&
                  hoverDrop.slotIndex === slot.slotIndex;

                return (
                  <div
                    key={slot.slotIndex}
                    data-drop-my-slot={slot.slotIndex}
                    onPointerDown={(e) => {
                      if (e.pointerType !== 'touch') {
                        startSlotTargetDrag(e, slot.slotIndex, false);
                      }
                    }}
                    onClick={() => {
                      if (Date.now() < suppressClickUntilRef.current) return;
                      setActiveSlotIndex(slot.slotIndex);
                    }}
                    className={`cursor-pointer rounded px-2 py-1 sm:px-2.5 sm:py-1.5 lg:min-w-[225px] transition-all select-none ${
                      isSlotHovered
                        ? 'ring-2 ring-[#facc15] bg-[#3f161e]'
                        : isActive
                          ? 'bg-[#341118] ring-1 ring-[#eab308]/50'
                          : 'bg-[#220b0f] hover:bg-[#2c0e14]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                      <span className="font-semibold text-[#facc15] whitespace-nowrap">
                        {isMobile ? `S${slot.slotIndex + 1}` : `Slot ${slot.slotIndex + 1}`} · SPD {slot.speed}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {me.alive && !me.ready && (
                          <button
                            type="button"
                            onPointerDown={(e) =>
                              startSlotTargetDrag(e, slot.slotIndex, true)
                            }
                            onClick={(e) => e.stopPropagation()}
                            title="Drag to an enemy card or slot to target"
                            className="touch-none px-1.5 py-0.5 rounded bg-[#140709] hover:bg-[#4a1821] text-[#facc15] inline-flex items-center gap-1 text-[10px] font-medium cursor-grab active:cursor-grabbing"
                          >
                            <Crosshair className="w-3 h-3" />
                            Aim
                          </button>
                        )}
                        {skill && !me.ready && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleClearSlot(slot.slotIndex);
                            }}
                            className="text-[#cbb5a2] hover:text-[#fef08a] inline-flex items-center gap-0.5"
                            title="Clear slot"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span className="hidden sm:inline">Clear</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] sm:text-xs text-[#f5ebd6] font-medium truncate">
                      {skill
                        ? `${skill.name} (${skill.basePower}${skill.coinPower >= 0 ? `+${skill.coinPower}` : skill.coinPower}×${skill.coinCount}${(skill.attackWeight ?? 1) > 1 ? ` · Wt ${skill.attackWeight}` : ''})`
                        : 'Select skill below'}
                    </div>
                    <div className="text-[10px] text-[#cbb5a2] truncate">
                      {targetPlayer && slot.targetSlotIndex !== null
                        ? `→ ${targetPlayer.name} · S${slot.targetSlotIndex + 1}${
                            (skill?.attackWeight ?? 1) > 1
                              ? ` (+${Math.min(
                                  (skill?.attackWeight ?? 1) - 1,
                                  (slot.extraTargets ?? []).length
                                )}/${(skill?.attackWeight ?? 1) - 1} AoE)`
                              : ''
                          }`
                        : 'Tap enemy or drag Aim'}
                    </div>
                    {slot.assistPartnerId && (
                      <div className="text-[10px] text-[#d8b4fe] font-medium truncate">
                        + {skill?.jointCombo?.mode === 'conditional_joint' ? 'Joint' : 'Assist'}:{' '}
                        {room.players.find((p) => p.id === slot.assistPartnerId)?.name ?? 'Partner'}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between lg:justify-end gap-2 sm:gap-3 shrink-0">
              <div className="text-[11px] text-[#cbb5a2] text-left lg:text-right">
                <span>
                  {me.slots.filter((s) => Boolean(s.selectedSkillId)).length}/2 slotted
                </span>
                <span className="mx-1" aria-hidden="true">·</span>
                <span>S{activeSlotIndex + 1} active</span>
              </div>
              {!me.alive ? (
                <div className="px-3 py-1.5 rounded bg-[#260c11] text-xs font-semibold text-[#cbb5a2] whitespace-nowrap">
                  Defeated — Spectating
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!hasAtLeastOneSkill && !me.ready}
                  onClick={handleToggleReady}
                  className={`min-h-[38px] sm:min-h-[40px] px-4 py-1.5 sm:px-5 sm:py-2 rounded font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    me.ready
                      ? 'bg-[#7f1d1d] hover:bg-[#991b1b] text-[#fef08a]'
                      : hasAtLeastOneSkill
                        ? 'bg-[#eab308] hover:bg-[#facc15] text-[#080607]'
                        : 'bg-[#260c11] text-[#7c5d57] cursor-not-allowed'
                  }`}
                >
                  {me.ready ? (
                    <>
                      <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      {isMobile ? 'Ready (Cancel)' : 'Ready (Tap to Cancel)'}
                    </>
                  ) : (
                    <>
                      <Swords className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      {bothSlotsConfigured ? 'Ready & Clash' : 'Ready & Clash'}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {(() => {
            const activeSlot = me.slots[activeSlotIndex];
            const activeSlottedSkill = activeSlot?.selectedSkillId
              ? getSkillFromConfig(config, activeSlot.selectedSkillId) ?? null
              : null;
            const alivePartners = room.players.filter(
              (p) =>
                p.alive &&
                p.id !== me.id &&
                (!isOneVsAll || !arePlayersOpponents(room, me, p))
            );
            if (!activeSlot || !activeSlottedSkill || alivePartners.length === 0) {
              return null;
            }
            const selectedPartner = activeSlot.assistPartnerId
              ? alivePartners.find((p) => p.id === activeSlot.assistPartnerId)
              : undefined;
            const partnerConfig = selectedPartner
              ? getPlayerConfig(room, selectedPartner.id)
              : null;
            const partnerAttackSkills = partnerConfig
              ? Object.values(partnerConfig.skills).filter(
                  (sk) =>
                    sk.skillCategory !== 'guard' &&
                    sk.skillCategory !== 'evade' &&
                    sk.skillCategory !== 'clashable_guard'
                )
              : [];
            const comboTargets = room.players.filter(
              (p) =>
                p.alive &&
                p.id !== me.id &&
                arePlayersOpponents(room, me, p) &&
                (!selectedPartner || p.id !== selectedPartner.id)
            );
            const activeAssistTarget =
              room.players.find(
                (p) =>
                  p.id ===
                  (activeSlot.assistTargetPlayerId ?? activeSlot.targetPlayerId)
              ) ?? null;
            const jointCondEval = isJointComboConditionMet(
              activeSlottedSkill.jointCombo,
              me,
              activeAssistTarget
            );
            const isJointMode =
              activeSlottedSkill.jointCombo?.mode === 'conditional_joint';

            return (
              <div className="rounded bg-[#1b0912] border border-[#4c1d95]/50 px-2 py-1.5 flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px]">
                <span className="font-semibold text-[#d8b4fe] whitespace-nowrap">
                  {isJointMode
                    ? `S${activeSlotIndex + 1} Joint Combo:`
                    : `S${activeSlotIndex + 1} Assist Attack:`}
                </span>

                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular whitespace-nowrap ${
                    jointCondEval.met
                      ? 'bg-[#064e3b] text-[#6ee7b7]'
                      : 'bg-[#451a03] text-[#fde68a]'
                  }`}
                >
                  {jointCondEval.reason}
                </span>

                <select
                  disabled={me.ready}
                  value={activeSlot.assistPartnerId ?? ''}
                  onChange={(e) =>
                    handleUpdateSlotAssist(activeSlotIndex, {
                      assistPartnerId: e.target.value || null,
                    })
                  }
                  className="px-2 py-1 rounded bg-[#0a0607] text-[#f5ebd6] focus:outline-none disabled:opacity-50"
                  title="Pick who performs the Assist Attack / Joint Combo"
                >
                  <option value="">No Partner Selected</option>
                  {alivePartners.map((p) => (
                    <option key={p.id} value={p.id}>
                      Partner: {p.name}
                    </option>
                  ))}
                </select>

                {selectedPartner && (
                  <>
                    <select
                      disabled={me.ready}
                      value={activeSlot.assistSkillId ?? ''}
                      onChange={(e) =>
                        handleUpdateSlotAssist(activeSlotIndex, {
                          assistSkillId: e.target.value || null,
                        })
                      }
                      className="px-2 py-1 rounded bg-[#0a0607] text-[#fef08a] focus:outline-none disabled:opacity-50 max-w-[190px]"
                      title="Pick which skill the partner uses"
                    >
                      {partnerAttackSkills.map((sk) => (
                        <option key={sk.id} value={sk.id}>
                          Skill: {sk.name} ({sk.basePower}
                          {sk.coinPower >= 0 ? `+${sk.coinPower}` : sk.coinPower}×
                          {sk.coinCount})
                        </option>
                      ))}
                    </select>

                    {comboTargets.length > 0 && (
                      <select
                        disabled={me.ready}
                        value={
                          activeSlot.assistTargetPlayerId ??
                          activeSlot.targetPlayerId ??
                          comboTargets[0]?.id ??
                          ''
                        }
                        onChange={(e) =>
                          handleUpdateSlotAssist(activeSlotIndex, {
                            assistTargetPlayerId: e.target.value || null,
                          })
                        }
                        className="px-2 py-1 rounded bg-[#0a0607] text-[#fca5a5] focus:outline-none disabled:opacity-50"
                        title="Pick which target to team up on"
                      >
                        {comboTargets.map((t) => (
                          <option key={t.id} value={t.id}>
                            Hit Target: {t.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </>
                )}
              </div>
            );
          })()}

          {/* Sin Affinity Resources & Turn Hand */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center flex-wrap gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#fde68a]">
                Sin Resources:
              </span>
              {SIN_ORDER.map((sinKey) => {
                const sCol = SIN_COLORS[sinKey];
                const totalAmt = mySinResources[sinKey] ?? 0;
                const reservedAmt = me.slots.reduce((sum, sl) => {
                  const sk = sl.selectedSkillId
                    ? getSkillFromConfig(config, sl.selectedSkillId)
                    : undefined;
                  return sum + (sk?.isEgo ? sk.egoCost?.[sinKey] ?? 0 : 0);
                }, 0);
                const netAmt = Math.max(0, totalAmt - reservedAmt);
                return (
                  <span
                    key={sinKey}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0c0507] border text-[10px] font-mono-tabular"
                    style={{ borderColor: `${sCol.primary}66` }}
                    title={`${sCol.label}: ${totalAmt}${reservedAmt > 0 ? ` (${reservedAmt} queued for E.G.O)` : ''}`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: sCol.primary }}
                    />
                    <span className="text-[#e8d9cb] hidden sm:inline">
                      {sCol.label}
                    </span>
                    <span className="font-bold text-[#fef08a]">
                      {reservedAmt > 0 ? `${netAmt}/${totalAmt}` : totalAmt}
                    </span>
                  </span>
                );
              })}
            </div>
            <span className="hidden sm:inline text-[11px] text-[#cbb5a2]">
              Use non-E.G.O skills to gain +1 Sin Resource · Tap or drag skills to Slot/Enemy
            </span>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-0.5 sm:grid sm:grid-cols-3 lg:grid-cols-5 sm:gap-2 sm:overflow-x-visible sm:max-h-[260px] sm:overflow-y-auto sm:pr-1 sm:pb-0">
            {me.turnHand.map((skillId, idx) => {
              const skill = config.skills[skillId];
              if (!skill) return null;
              const isUsed = selectedHandIndices.has(idx);
              const canDrag = !isUsed && !me.ready && me.alive;

              return (
                <div
                  key={`${skillId}-${idx}`}
                  onMouseEnter={() => {
                    if (canDrag) setHoveredHandSkillId(skillId);
                  }}
                  onMouseLeave={() => {
                    setHoveredHandSkillId((prev) => (prev === skillId ? null : prev));
                  }}
                  onPointerDown={(e) => {
                    if (e.pointerType !== 'touch' && canDrag) {
                      startHandSkillDrag(e, skillId, idx);
                    }
                  }}
                  onClick={() => handlePickHandCard(skillId, idx)}
                  role="button"
                  tabIndex={canDrag ? 0 : -1}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handlePickHandCard(skillId, idx);
                    }
                  }}
                  className={`relative w-[132px] shrink-0 sm:w-auto sm:shrink text-left transition-transform select-none rounded ${
                    isUsed
                      ? 'opacity-35 scale-[0.97] cursor-not-allowed'
                      : 'hover:-translate-y-0.5 cursor-pointer'
                  }`}
                >
                  <SkillBillboard
                    skill={skill}
                    style={config.billboardStyle}
                    compact={isMobile}
                    dense={true}
                  />
                  {canDrag && (
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        startHandSkillDrag(e, skillId, idx);
                      }}
                      onClick={(e) => e.stopPropagation()}
                      title="Drag onto an enemy or slot"
                      className="touch-none mt-1 px-2 py-0.5 sm:py-1 rounded bg-[#220b0f] hover:bg-[#381219] text-[10px] text-[#cbb5a2] flex items-center justify-center gap-1 cursor-grab active:cursor-grabbing"
                    >
                      <GripVertical className="w-3 h-3 text-[#facc15]" />
                      {isMobile ? 'Drag' : 'Drag to Target'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Always-Available E.G.O Skills Bar */}
          {(() => {
            const egoList = Object.values(config.egoSkills ?? {});
            if (egoList.length === 0) return null;
            const reservedForActive = getReservedEgoCostExcludingSlot(activeSlotIndex);

            return (
              <div className="pt-1.5 border-t border-[#2c1116] space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px]">
                  <span className="font-bold uppercase tracking-wider text-[#facc15]">
                    E.G.O Resonance (Always Available)
                  </span>
                  <span className="text-[#cbb5a2] hidden sm:inline">
                    Costs Sin Affinity Resources · Winning a clash unleashes the E.G.O Cutscene
                  </span>
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-0.5 sm:grid sm:grid-cols-3 lg:grid-cols-5 sm:gap-2 sm:overflow-x-visible">
                  {egoList.map((egoSkill) => {
                    const conditionOk = isSkillAppearConditionMet(
                      egoSkill,
                      me,
                      room.players,
                      room.turn
                    );
                    const affordable = canAffordEgoCost(
                      mySinResources,
                      egoSkill.egoCost,
                      reservedForActive
                    );
                    const canUseEgo =
                      conditionOk && affordable && !me.ready && me.alive;

                    const missingCostLabels = SIN_ORDER.map((sKey) => {
                      const need = egoSkill.egoCost?.[sKey] ?? 0;
                      const have =
                        (mySinResources[sKey] ?? 0) -
                        (reservedForActive?.[sKey] ?? 0);
                      const diff = need - have;
                      return diff > 0 ? `${SIN_COLORS[sKey].label} ×${diff}` : null;
                    }).filter(Boolean) as string[];

                    return (
                      <div
                        key={egoSkill.id}
                        onMouseEnter={() => {
                          if (canUseEgo) setHoveredHandSkillId(egoSkill.id);
                        }}
                        onMouseLeave={() => {
                          setHoveredHandSkillId((prev) =>
                            prev === egoSkill.id ? null : prev
                          );
                        }}
                        onPointerDown={(e) => {
                          if (e.pointerType !== 'touch' && canUseEgo) {
                            startHandSkillDrag(e, egoSkill.id, -1);
                          }
                        }}
                        onClick={() => {
                          if (canUseEgo) {
                            handlePickHandCard(egoSkill.id, -1);
                          }
                        }}
                        role="button"
                        tabIndex={canUseEgo ? 0 : -1}
                        onKeyDown={(e) => {
                          if (canUseEgo && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            handlePickHandCard(egoSkill.id, -1);
                          }
                        }}
                        className={`relative w-[142px] shrink-0 sm:w-auto sm:shrink text-left transition-transform select-none rounded ring-1 ${
                          canUseEgo
                            ? 'ring-[#facc15]/60 hover:-translate-y-0.5 cursor-pointer'
                            : 'ring-[#3b151a] opacity-55 cursor-not-allowed'
                        }`}
                      >
                        <SkillBillboard
                          skill={egoSkill}
                          style={config.billboardStyle}
                          compact={isMobile}
                          dense={true}
                        />
                        {canUseEgo ? (
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              startHandSkillDrag(e, egoSkill.id, -1);
                            }}
                            onClick={(e) => e.stopPropagation()}
                            title="Drag E.G.O onto an enemy or slot"
                            className="touch-none mt-1 px-2 py-0.5 sm:py-1 rounded bg-[#3b1218] hover:bg-[#4c171f] text-[10px] text-[#fef08a] flex items-center justify-center gap-1 cursor-grab active:cursor-grabbing"
                          >
                            <GripVertical className="w-3 h-3 text-[#facc15]" />
                            {isMobile ? 'Drag E.G.O' : 'Drag E.G.O to Target'}
                          </div>
                        ) : (
                          <div className="mt-1 px-1.5 py-0.5 rounded bg-[#110608] text-[9px] font-mono-tabular text-[#fca5a5] truncate text-center">
                            {!conditionOk
                              ? formatSkillAppearCondition(
                                  egoSkill.appearCondition,
                                  config.customStatuses
                                ) ?? 'Locked'
                              : missingCostLabels.length > 0
                                ? `Need ${missingCostLabels.join(', ')}`
                                : 'Unavailable'}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {(() => {
            const lockedSkills = Object.values(config.skills).filter(
              (sk) =>
                sk.appearCondition &&
                sk.appearCondition.type !== 'always' &&
                !isSkillAppearConditionMet(sk, me, room.players, room.turn)
            );
            if (lockedSkills.length === 0) return null;
            return (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#260c11] text-[10px] text-[#94a3b8]">
                <span className="font-semibold text-[#7dd3fc]">
                  Conditional Locked ({lockedSkills.length}):
                </span>
                {lockedSkills.map((sk) => (
                  <span
                    key={sk.id}
                    className="px-1.5 py-0.5 rounded bg-[#0c1d28] border border-[#1e3a4c] text-[#bae6fd]"
                  >
                    {sk.name} ({formatSkillAppearCondition(sk.appearCondition, config.customStatuses)})
                  </span>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* Floating Drag Ghost & Live Targeting Arc */}
      {dragState && dragState.active && (
        <>
          {dragState.kind === 'slot_target' && (
            <svg className="fixed inset-0 w-full h-full pointer-events-none z-50">
              <defs>
                <marker
                  id="live-drag-arrow"
                  viewBox="0 0 10 10"
                  refX="7"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#facc15" />
                </marker>
              </defs>
              <line
                x1={dragState.startX}
                y1={dragState.startY}
                x2={dragState.curX}
                y2={dragState.curY}
                stroke="#facc15"
                strokeWidth="3"
                strokeDasharray="6 4"
                markerEnd="url(#live-drag-arrow)"
              />
            </svg>
          )}

          {dragState.kind === 'hand_skill' && (
            <div
              className="fixed z-50 pointer-events-none px-3 py-2 rounded bg-[#220b0f]/95 ring-2 ring-[#facc15] shadow-lg text-xs text-[#fef08a] max-w-[200px]"
              style={{
                left: dragState.curX,
                top: dragState.curY - 36,
                transform: 'translate(-50%, -50%)',
              }}
            >
              <div className="flex items-center gap-1.5 font-semibold truncate">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: dragState.sinColor }}
                />
                <span className="truncate">{dragState.skillName}</span>
              </div>
              <div className="font-mono-tabular text-[10px] text-[#cbb5a2]">
                {dragState.powerLabel} ·{' '}
                {hoverDrop?.kind === 'enemy'
                  ? 'Drop to slot & target'
                  : hoverDrop?.kind === 'my_slot'
                    ? `Drop into Slot ${hoverDrop.slotIndex + 1}`
                    : 'Drag to enemy or slot'}
              </div>
            </div>
          )}
        </>
      )}

      {/* Opponent Preview Modal (Resistances + Skills) */}
      {(() => {
        const inspected = inspectedPlayerId
          ? room.players.find((p) => p.id === inspectedPlayerId)
          : null;
        if (!inspected) return null;

        const oppConfig = getPlayerConfig(room, inspected.id);
        const oppRes = inspected.resistances ?? DEFAULT_RESISTANCES;
        const oppSkills = [
          ...Object.values(oppConfig.skills),
          ...Object.values(oppConfig.egoSkills ?? {}),
        ];
        const oppPassives = (inspected.passives ?? oppConfig.passives ?? []).filter(
          (p) => p.enabled !== false
        );
        const activeStatuses = Object.keys(inspected.statuses ?? {}).filter((k) => {
          const st = inspected.statuses[k];
          return Boolean(st && (st.potency > 0 || st.count > 0));
        });
        const canQuickTarget =
          room.phase === 'PLANNING' &&
          inspected.id !== yourPlayerId &&
          inspected.alive &&
          Boolean(me && arePlayersOpponents(room, me, inspected) && me.alive && !me.ready);

        return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4"
            onClick={() => setInspectedPlayerId(null)}
          >
            <div
              className="w-full max-w-2xl max-h-[86vh] rounded bg-[#140709] ring-1 ring-[#3b151a] shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-3.5 py-2.5 bg-[#1b090c] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FighterSprite
                    sprite={inspected.sprite}
                    name={inspected.name}
                    teamColor={inspected.teamColor}
                    size={42}
                    activeAuras={collectPlayerActiveAuras(
                      inspected,
                      ...allCustomStatusMaps,
                      oppConfig.customStatuses
                    )}
                    graphicsQuality={graphicsQuality}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-sm sm:text-base font-semibold text-[#facc15] truncate">
                        {inspected.name}
                      </h3>
                      <span className="text-[11px] font-mono-tabular text-[#cbb5a2]">
                        {inspected.isBot ? 'Bot' : 'Player'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[#e8d9cb] flex flex-wrap items-center gap-x-1.5">
                      <span>
                        HP {inspected.hp}/{inspected.maxHp}
                      </span>
                      {(inspected.shield ?? 0) > 0 && (
                        <span className="text-[#22d3ee] font-semibold">
                          · SHD {inspected.shield}
                        </span>
                      )}
                      <span>· Stg {inspected.staggerThreshold} · SP</span>
                      <span
                        className={
                          inspected.sp >= 0 ? 'text-[#fde047]' : 'text-[#f87171]'
                        }
                      >
                        {inspected.sp >= 0 ? `+${inspected.sp}` : inspected.sp}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setInspectedPlayerId(null)}
                  className="p-1.5 rounded bg-[#260c11] hover:bg-[#381219] text-[#f5ebd6]"
                  aria-label="Close opponent preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="p-3 sm:p-4 space-y-3 overflow-y-auto flex-1">
                {/* Weak / Resist Types */}
                <div>
                  <div className="text-[11px] font-semibold text-[#cbb5a2] mb-1.5">
                    Damage Resistances
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['slash', 'pierce', 'blunt'] as const).map((atkType) => {
                      const mult = oppRes[atkType] ?? 1;
                      const info = getResistanceTag(mult);
                      const toneCls =
                        info.tone === 'weak'
                          ? 'bg-[#3b0f14] text-[#fca5a5] ring-1 ring-[#ef4444]/40'
                          : info.tone === 'resist'
                            ? 'bg-[#0c2330] text-[#7dd3fc] ring-1 ring-[#38bdf8]/40'
                            : 'bg-[#220b0f] text-[#e8d9cb]';
                      return (
                        <div
                          key={atkType}
                          className={`rounded px-2.5 py-2 flex items-center justify-between gap-1.5 ${toneCls}`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {atkType === 'slash' ? (
                              <Swords className="w-3.5 h-3.5 shrink-0" />
                            ) : atkType === 'pierce' ? (
                              <Zap className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span className="text-xs font-semibold capitalize truncate">
                              {atkType}
                            </span>
                          </div>
                          <span className="font-mono-tabular text-xs font-bold shrink-0">
                            {info.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Combat Passives */}
                <div>
                  <div className="text-[11px] font-semibold text-[#cbb5a2] mb-1.5">
                    Combat Passives ({oppPassives.length})
                  </div>
                  {oppPassives.length === 0 ? (
                    <div className="rounded bg-[#0e0608] px-2.5 py-2 text-xs text-[#a88b7f]">
                      No active combat passives.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {oppPassives.map((p) => (
                        <div
                          key={p.id}
                          className="rounded bg-[#0e0608] border border-[#2c1116] px-2.5 py-2 space-y-0.5"
                        >
                          <div className="text-xs font-semibold text-[#fef08a] truncate">
                            {p.name}
                          </div>
                          <div className="text-[10px] font-mono-tabular text-[#34d399]">
                            {formatPassiveEffectSummary(p, oppConfig.customStatuses)}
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

                {/* Active Statuses */}
                {activeStatuses.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tabular bg-[#0e0608] rounded px-2.5 py-1.5">
                    {activeStatuses.map((k) => {
                      const st = inspected.statuses[k];
                      const baseMeta = STATUS_META[k as StatusKey];
                      const customMeta =
                        oppConfig.customStatuses?.[k] ??
                        config.customStatuses?.[k] ??
                        room.config.customStatuses?.[k];
                      const label = baseMeta?.label ?? customMeta?.name ?? k;
                      const color = baseMeta?.color ?? customMeta?.color ?? '#c084fc';
                      return (
                        <span key={k} style={{ color }}>
                          {label} {st.potency}/{st.count}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Slotted Skills This Turn */}
                <div>
                  <div className="text-[11px] font-semibold text-[#cbb5a2] mb-1.5">
                    Current Turn Slots
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {inspected.slots.map((sl) => {
                      const sk = sl.selectedSkillId
                        ? getSkillFromConfig(oppConfig, sl.selectedSkillId) ?? null
                        : null;
                      return (
                        <div
                          key={sl.slotIndex}
                          className="rounded bg-[#0e0608] px-2.5 py-1.5 text-xs flex items-center justify-between gap-2"
                        >
                          <span className="font-mono-tabular text-[#facc15] font-semibold shrink-0">
                            S{sl.slotIndex + 1} · SPD {sl.speed}
                          </span>
                          <span className="text-[#f5ebd6] truncate">
                            {sk ? sk.name : 'Unassigned'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* All Skills in Opponent Kit */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-semibold text-[#cbb5a2]">
                      Skills in Loadout ({oppSkills.length})
                    </span>
                    <span className="text-[10px] text-[#a88b7f]">
                      Click a slot button to clash that slot
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {oppSkills.map((sk) => (
                      <SkillBillboard
                        key={sk.id}
                        skill={sk}
                        style={oppConfig.billboardStyle}
                        dense={true}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="px-3.5 py-2 bg-[#1b090c] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5">
                  {canQuickTarget && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          handleTargetEnemySlot(inspected.id, 0, 0);
                          setActiveSlotIndex(0);
                          setInspectedPlayerId(null);
                        }}
                        className="px-2.5 py-1.5 rounded text-xs font-semibold bg-[#290e13] hover:bg-[#381219] text-[#fef08a] whitespace-nowrap"
                      >
                        Target w/ Slot 1
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleTargetEnemySlot(inspected.id, 0, 1);
                          setActiveSlotIndex(1);
                          setInspectedPlayerId(null);
                        }}
                        className="px-2.5 py-1.5 rounded text-xs font-semibold bg-[#290e13] hover:bg-[#381219] text-[#fef08a] whitespace-nowrap"
                      >
                        Target w/ Slot 2
                      </button>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedPlayerId(null)}
                  className="px-3.5 py-1.5 rounded text-xs font-semibold bg-[#eab308] hover:bg-[#facc15] text-[#080607] whitespace-nowrap"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
