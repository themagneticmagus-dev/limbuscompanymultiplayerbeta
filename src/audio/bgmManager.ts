import { useEffect, useState } from 'react';
import type {
  ConditionalMusicRule,
  RoomState,
  StatusKey,
} from '../shared/gameTypes.ts';
import {
  canAffordEgoCost,
  getPlayerConfig,
  getSkillFromConfig,
  isPassiveConditionMet,
  isSkillAppearConditionMet,
} from '../shared/gameConfig.ts';

export interface BgmTrack {
  name: string;
  url: string;
}

export const LOBBY_TRACKS: BgmTrack[] = [
  {
    name: 'Cut Your Rings',
    url: '/assets/aistudio/9-16._Cut_Your_Rings_f3d3a211.mp3',
  },
  {
    name: 'Thumbs Down',
    url: '/assets/aistudio/9-12._Thumbs_Down_0fd35fd9.mp3',
  },
  {
    name: 'Backstreets Story Theme',
    url: '/assets/aistudio/1-12._Backstreets_Story_Theme_bd9788d3.mp3',
  },
  {
    name: 'Mephistopheles Story Theme',
    url: '/assets/aistudio/1-06._Mephistopheles_Story_Theme_f6177322.mp3',
  },
];

export const ARENA_TRACKS: BgmTrack[] = [
  {
    name: 'Canto VII Boss Battle 1',
    url: '/assets/aistudio/7-38._Canto_VII_Boss_Battle_1_Theme_27582af4.mp3',
  },
  {
    name: 'Canto VII Boss Battle 3',
    url: '/assets/aistudio/7-41._Canto_VII_Boss_Battle_3_Theme_801f16af.mp3',
  },
  {
    name: 'Canto VII Boss Battle 4',
    url: '/assets/aistudio/7-42._Canto_VII_Boss_Battle_4_Theme_cacd7ecc.mp3',
  },
  {
    name: 'Canto VIII Boss 1 Battle Theme 2',
    url: '/assets/aistudio/8-33._Canto_VIII_Boss_1_Battle_Theme_2_1979430b.mp3',
  },
  {
    name: 'Canto VIII Boss 2 Battle Theme',
    url: '/assets/aistudio/8-35._Canto_VIII_Boss_2_Battle_Theme_6b49c011.mp3',
  },
  {
    name: 'Canto IX Boss 1 Battle Theme 2',
    url: '/assets/aistudio/9-25._Canto_IX_Boss_1_Battle_Theme_2_f4aea532.mp3',
  },
  {
    name: 'Canto IX Boss 3 Battle Theme 2',
    url: '/assets/aistudio/9-28._Canto_IX_Boss_3_Battle_Theme_2_7a4db17f.mp3',
  },
  {
    name: 'Canto IX Boss 6 Battle Theme',
    url: '/assets/aistudio/9-33._Canto_IX_Boss_6_Battle_Theme__1__110ad682.mp3',
  },
  {
    name: 'Canto X Boss 4 Battle Theme 1',
    url: '/assets/aistudio/10-39._Canto_X_Boss_4_Battle_Theme_1_71781414.mp3',
  },
  {
    name: 'Canto X Boss 5 Battle Theme 2',
    url: '/assets/aistudio/10-43._Canto_X_Boss_5_Battle_Theme_2_8735dedd.mp3',
  },
];

export const ALL_BGM_TRACKS: BgmTrack[] = [...ARENA_TRACKS, ...LOBBY_TRACKS];

export type BgmMode = 'lobby' | 'arena' | 'conditional';

export interface BgmState {
  mode: BgmMode;
  currentTrackName: string;
  currentTrackUrl: string;
  isPlaying: boolean;
  volume: number;
  isAutoplayBlocked: boolean;
  activeConditionalRuleId: string | null;
  isPreviewing: boolean;
  previewTrackUrl: string | null;
}

function normalizeAudioUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (trimmed.startsWith('/public/assets')) {
    return trimmed.replace('/public/assets', '/assets');
  }
  return trimmed;
}

class BgmEngine {
  private audio: HTMLAudioElement | null = null;
  private mode: BgmMode = 'lobby';
  private lastBaseMode: 'lobby' | 'arena' = 'lobby';
  private currentTrack: BgmTrack = LOBBY_TRACKS[2]; // Default to Backstreets Story Theme
  private isPlaying = false;
  private volume = 0.38;
  private isAutoplayBlocked = false;
  private activeConditionalRuleId: string | null = null;
  private activeConditionalTrackUrl: string | null = null;
  private activeConditionalRuleName: string | null = null;
  private isPreviewing = false;
  private previewTrackUrl: string | null = null;
  private lastRoom: RoomState | null = null;
  private lastPlayerId = '';
  private lastTrackIndex: Record<string, number> = { lobby: -1, arena: -1 };
  private listeners = new Set<(state: BgmState) => void>();
  private interactionHandlersAttached = false;
  private isSwitchingTrack = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.attachInteractionListeners();
    }
  }

  private initAudioIfNeeded(): HTMLAudioElement {
    if (!this.audio && typeof Audio !== 'undefined') {
      const a = new Audio();
      a.preload = 'auto';
      a.volume = this.volume;

      a.onended = () => {
        this.handleTrackEnded();
      };

      a.onerror = (e) => {
        console.warn(
          '[BGM Engine] Track error encountered while loading:',
          this.currentTrack.url,
          e
        );
        this.isPlaying = false;
        this.isSwitchingTrack = false;
        if (this.isPreviewing) {
          this.isPreviewing = false;
          this.previewTrackUrl = null;
        }
        this.notify();

        setTimeout(() => {
          if (this.mode === 'conditional') {
            this.activeConditionalRuleId = null;
            this.activeConditionalTrackUrl = null;
            this.activeConditionalRuleName = null;
            this.playRandomTrack(this.lastBaseMode);
          } else {
            this.playNextTrack();
          }
        }, 500);
      };

      this.audio = a;
    }
    return this.audio!;
  }

  private attachInteractionListeners() {
    if (this.interactionHandlersAttached || typeof window === 'undefined') return;
    this.interactionHandlersAttached = true;

    const handleUnlock = () => {
      this.isAutoplayBlocked = false;
      this.resume();
    };

    const events = ['pointerdown', 'touchstart', 'click', 'keydown'];
    for (const ev of events) {
      window.addEventListener(ev, handleUnlock, { passive: true });
      document.addEventListener(ev, handleUnlock, { passive: true });
    }
  }

  private notify() {
    const state = this.getState();
    for (const listener of this.listeners) {
      listener(state);
    }
  }

  public getState(): BgmState {
    return {
      mode: this.mode,
      currentTrackName: this.currentTrack.name,
      currentTrackUrl: this.currentTrack.url,
      isPlaying: this.isPlaying,
      volume: this.volume,
      isAutoplayBlocked: this.isAutoplayBlocked,
      activeConditionalRuleId: this.activeConditionalRuleId,
      isPreviewing: this.isPreviewing,
      previewTrackUrl: this.previewTrackUrl,
    };
  }

  public subscribe(listener: (state: BgmState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setVolume(val: number) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.audio) {
      this.audio.volume = this.volume;
    }
    this.notify();
  }

  public unlockAudio() {
    this.isAutoplayBlocked = false;
    this.resume();
  }

  public resume() {
    const audio = this.initAudioIfNeeded();
    if (!audio.src) {
      this.playRandomTrack(this.lastBaseMode);
      return;
    }

    audio
      .play()
      .then(() => {
        this.isPlaying = true;
        this.isAutoplayBlocked = false;
        this.notify();
      })
      .catch((err) => {
        if (err.name === 'NotAllowedError') {
          this.isAutoplayBlocked = true;
        }
        this.isPlaying = false;
        this.notify();
      });
  }

  public pause() {
    if (this.audio) {
      this.audio.pause();
    }
    this.isPlaying = false;
    this.notify();
  }

  private handleTrackEnded() {
    if (this.mode === 'conditional' || this.isPreviewing) {
      if (this.audio) {
        this.audio.currentTime = 0;
        this.audio
          .play()
          .then(() => {
            this.isPlaying = true;
            this.notify();
          })
          .catch(() => {});
      }
    } else {
      this.playRandomTrack(this.lastBaseMode);
    }
  }

  public playTrack(track: BgmTrack, loop = false, mode: BgmMode = this.mode) {
    const normalizedUrl = normalizeAudioUrl(track.url);
    if (!normalizedUrl) return;

    const audio = this.initAudioIfNeeded();
    this.mode = mode;
    this.currentTrack = { ...track, url: normalizedUrl };
    this.isSwitchingTrack = true;

    audio.loop = loop;

    if (audio.src !== normalizedUrl && !audio.src.endsWith(normalizedUrl)) {
      audio.src = normalizedUrl;
      audio.load();
    }

    audio
      .play()
      .then(() => {
        this.isPlaying = true;
        this.isAutoplayBlocked = false;
        this.isSwitchingTrack = false;
        this.notify();
      })
      .catch((err) => {
        this.isSwitchingTrack = false;
        if (err.name === 'NotAllowedError') {
          this.isAutoplayBlocked = true;
        } else if (err.name !== 'AbortError') {
          console.warn('[BGM Engine] Play failed:', err);
        }
        this.isPlaying = false;
        this.notify();
      });
  }

  public playPreviewTrack(url: string, name: string) {
    const normalizedUrl = normalizeAudioUrl(url);
    if (!normalizedUrl) return;
    this.isPreviewing = true;
    this.previewTrackUrl = normalizedUrl;
    this.activeConditionalRuleId = null;
    this.activeConditionalTrackUrl = null;
    this.activeConditionalRuleName = null;
    this.playTrack({ name: `Preview: ${name}`, url: normalizedUrl }, true, 'conditional');
  }

  public stopPreview() {
    if (!this.isPreviewing) return;
    this.isPreviewing = false;
    this.previewTrackUrl = null;
    this.mode = this.lastBaseMode;
    this.playRandomTrack(this.lastBaseMode);
    if (this.lastRoom) {
      this.syncWithGameState(this.lastRoom, this.lastPlayerId);
    } else {
      this.notify();
    }
  }

  public playRandomTrack(mode: 'lobby' | 'arena') {
    const pool = mode === 'arena' ? ARENA_TRACKS : LOBBY_TRACKS;
    if (pool.length === 0) return;

    let idx = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && idx === this.lastTrackIndex[mode]) {
      idx = (idx + 1) % pool.length;
    }
    this.lastTrackIndex[mode] = idx;
    const track = pool[idx];
    this.lastBaseMode = mode;
    this.activeConditionalRuleId = null;
    this.activeConditionalTrackUrl = null;
    this.activeConditionalRuleName = null;
    this.playTrack(track, false, mode);
  }

  public playNextTrack(forcedMode?: BgmMode) {
    const targetMode = forcedMode ?? this.mode;
    if (targetMode === 'conditional') {
      if (this.audio) {
        this.audio.currentTime = 0;
        this.audio.play().catch(() => {});
      }
      return;
    }
    this.playRandomTrack(targetMode);
  }

  private collectRules(room: RoomState | null, yourPlayerId: string): ConditionalMusicRule[] {
    if (!room) return [];
    const seen = new Set<string>();
    const combined: ConditionalMusicRule[] = [];

    const activeRoleRules = yourPlayerId
      ? getPlayerConfig(room, yourPlayerId).conditionalMusicRules ?? []
      : [];
    const personalRules =
      yourPlayerId && room.playerConfigs?.[yourPlayerId]?.conditionalMusicRules
        ? room.playerConfigs[yourPlayerId].conditionalMusicRules
        : [];
    const roomRules = room.config?.conditionalMusicRules ?? [];

    for (const rule of [...activeRoleRules, ...(personalRules ?? []), ...roomRules]) {
      if (!rule || !rule.id || seen.has(rule.id)) continue;
      seen.add(rule.id);
      if (rule.enabled === false) continue;
      if (!normalizeAudioUrl(rule.audioDataUrl)) continue;
      combined.push(rule);
    }

    return combined;
  }

  private evaluateRule(
    rule: ConditionalMusicRule,
    room: RoomState,
    yourPlayerId: string
  ): boolean {
    const hasThreshold =
      rule.threshold !== undefined && Number.isFinite(Number(rule.threshold));
    const thr = hasThreshold ? Number(rule.threshold) : 0;

    if (rule.conditionType === 'turn_min') {
      return room.turn >= (hasThreshold ? thr : 2);
    }

    if (rule.conditionType === 'round_min') {
      return room.round >= (hasThreshold ? thr : 2);
    }

    const candidates =
      rule.subject === 'self'
        ? room.players.filter((p) => p.id === yourPlayerId)
        : room.players;

    return candidates.some((p) => {
      if (rule.conditionType === 'combatant_defeated') {
        return !p.alive;
      }

      if (!p.alive) return false;

      switch (rule.conditionType) {
        case 'hp_below_pct': {
          const hpPct = p.maxHp > 0 ? (p.hp / p.maxHp) * 100 : 100;
          return hpPct <= (hasThreshold ? thr : 50);
        }
        case 'hp_above_pct': {
          const hpPct = p.maxHp > 0 ? (p.hp / p.maxHp) * 100 : 0;
          return hpPct >= (hasThreshold ? thr : 50);
        }
        case 'sp_below':
          return p.sp <= thr;
        case 'sp_above':
          return p.sp >= (hasThreshold ? thr : 15);
        case 'status_threshold': {
          if (!rule.status) return false;
          const st = p.statuses?.[rule.status as StatusKey];
          return (st?.potency ?? 0) >= (hasThreshold ? thr : 1);
        }
        case 'status_count_threshold': {
          if (!rule.status) return false;
          const st = p.statuses?.[rule.status as StatusKey];
          return (st?.count ?? 0) >= (hasThreshold ? thr : 1);
        }
        case 'has_skill': {
          if (!rule.skillId) return false;
          const inHand = p.turnHand?.includes(rule.skillId);
          const inSlots = p.slots?.some(
            (s) =>
              s.selectedSkillId === rule.skillId ||
              s.assistSkillId === rule.skillId
          );
          if (inHand || inSlots) return true;
          const pCfg = p.isBot ? room.config : getPlayerConfig(room, p.id);
          const skillDef = getSkillFromConfig(pCfg, rule.skillId);
          if (!skillDef) return false;
          if (skillDef.isEgo) {
            return (
              canAffordEgoCost(p.sinResources, skillDef.egoCost) &&
              isSkillAppearConditionMet(skillDef, p, room.players, room.turn)
            );
          }
          if (!p.deck?.includes(rule.skillId)) return false;
          return isSkillAppearConditionMet(
            skillDef,
            p,
            room.players,
            room.turn
          );
        }
        case 'skill_in_hand':
          return Boolean(rule.skillId && p.turnHand?.includes(rule.skillId));
        case 'skill_slotted':
          return Boolean(
            rule.skillId &&
              p.slots?.some(
                (s) =>
                  s.selectedSkillId === rule.skillId ||
                  s.assistSkillId === rule.skillId
              )
          );
        case 'skill_used': {
          if (!rule.skillId || !room.lastResolution?.encounters) return false;
          return room.lastResolution.encounters.some(
            (enc) =>
              (enc.leftPlayerId === p.id && enc.leftSkillId === rule.skillId) ||
              (enc.rightPlayerId === p.id && enc.rightSkillId === rule.skillId) ||
              (enc.jointInitiatorPlayerId === p.id &&
                enc.jointInitiatorSkillId === rule.skillId)
          );
        }
        case 'has_passive':
        case 'passive_active': {
          if (!rule.passiveId) return false;
          const pCfg = p.isBot ? null : getPlayerConfig(room, p.id);
          const passiveList =
            p.passives && p.passives.length > 0
              ? p.passives
              : pCfg?.passives ?? [];
          const passive = passiveList.find(
            (item) => item.id === rule.passiveId && item.enabled !== false
          );
          if (!passive) return false;
          if (
            passive.conditionType === 'status_threshold' &&
            passive.conditionSubject === 'target'
          ) {
            const opponents = room.players.filter(
              (o) => o.alive && o.id !== p.id
            );
            return opponents.some((opp) =>
              isPassiveConditionMet(passive, p, opp)
            );
          }
          return isPassiveConditionMet(passive, p, null);
        }
        case 'has_upgrade':
          return Boolean(
            rule.upgradeId && p.upgrades?.includes(rule.upgradeId)
          );
        case 'combatant_staggered':
          return Boolean(p.staggered);
        default:
          return false;
      }
    });
  }

  /**
   * Synchronize BGM playback mode with real-time game state:
   * 1. Collects conditional rules from the local player config & shared room config.
   * 2. Evaluates rules during active arena phases (PLANNING / COMBAT / ROGUELIKE_DRAFT).
   * 3. Switches seamlessly to the matched conditional track and loops, or reverts cleanly.
   */
  public syncWithGameState(room: RoomState | null, yourPlayerId: string) {
    this.lastRoom = room;
    this.lastPlayerId = yourPlayerId;

    const isArena = Boolean(
      room && room.phase !== 'LOBBY' && room.phase !== 'VICTORY'
    );
    const targetBaseMode: 'lobby' | 'arena' = isArena ? 'arena' : 'lobby';
    this.lastBaseMode = targetBaseMode;

    if (this.isPreviewing) {
      return;
    }

    // 1. Evaluate Conditional Music Rules during an active match
    const rules = isArena ? this.collectRules(room, yourPlayerId) : [];
    let matchedRule: ConditionalMusicRule | null = null;

    if (rules.length > 0 && room) {
      for (const rule of rules) {
        if (this.evaluateRule(rule, room, yourPlayerId)) {
          matchedRule = rule;
          break;
        }
      }
    }

    // 2. Apply Conditional Rule vs Base Mode
    if (matchedRule) {
      const normalizedUrl = normalizeAudioUrl(matchedRule.audioDataUrl);
      const displayName =
        matchedRule.name?.trim() || matchedRule.trackName || 'Event Theme';
      if (
        this.mode !== 'conditional' ||
        this.activeConditionalRuleId !== matchedRule.id ||
        this.activeConditionalTrackUrl !== normalizedUrl ||
        this.activeConditionalRuleName !== displayName
      ) {
        this.activeConditionalRuleId = matchedRule.id;
        this.activeConditionalTrackUrl = normalizedUrl;
        this.activeConditionalRuleName = displayName;

        this.playTrack(
          {
            name: displayName,
            url: normalizedUrl,
          },
          true,
          'conditional'
        );
      }
      return;
    }

    // No conditional rule active
    if (this.mode === 'conditional') {
      this.activeConditionalRuleId = null;
      this.activeConditionalTrackUrl = null;
      this.activeConditionalRuleName = null;
      this.playRandomTrack(targetBaseMode);
      return;
    }

    // Ensure mode matches base game phase
    if (this.mode !== targetBaseMode) {
      this.playRandomTrack(targetBaseMode);
    } else if (!this.isPlaying && !this.isAutoplayBlocked && !this.isSwitchingTrack) {
      this.resume();
    }
  }
}

export const bgmEngine = new BgmEngine();

/**
 * Custom React Hook for live BGM state
 */
export function useBgmState(): BgmState {
  const [state, setState] = useState<BgmState>(() => bgmEngine.getState());

  useEffect(() => {
    return bgmEngine.subscribe(setState);
  }, []);

  return state;
}
