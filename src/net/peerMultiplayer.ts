import Peer, { type DataConnection, type PeerJSOption } from 'peerjs';
import type {
  ClientToServerMessage,
  CombatResolutionPacket,
  GameConfig,
  GameMode,
  RoomState,
  ServerToClientMessage,
  SpriteConfig,
} from '../shared/gameTypes.ts';
import {
  BOT_RESISTANCE_ARCHETYPES,
  DEFAULT_RESISTANCES,
  SUPPLY_UPGRADES,
  buildTurnHand,
  canAffordEgoCost,
  clampConfigToBalance,
  clampResistancesToBalance,
  createEmptySinResources,
  createEmptyStatuses,
  createInitialGameConfig,
  createInitialJuggernautConfig,
  createStarterDeckIds,
  getPlayerConfig,
  getSkillFromConfig,
  isSkillAppearConditionMet,
} from '../shared/gameConfig.ts';
import {
  assignBotTurnChoices,
  createPlayer,
  preparePlanningTurn,
  resolveSimultaneousCombat,
} from '../shared/clashEngine.ts';
import {
  applyJuggernautRoleSetup,
  applySurvivorRoleSetup,
  arePlayersOpponents,
  calculateOneVsAllRewards,
  isOneVsAllRoom,
  isPlayerJuggernaut,
} from '../shared/juggernautKit.ts';
import { estimateResolutionPlaybackMs } from '../shared/cutsceneTimeline.ts';

const PEER_ROOM_PREFIX = 'clm-room-';

// Redundant STUN server pool for reliable mobile cellular & NAT traversal
const PEER_OPTIONS: PeerJSOption = {
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun3.l.google.com:19302' },
      { urls: 'stun:stun4.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
    iceCandidatePoolSize: 10,
  },
};


export type NetworkRole = 'none' | 'host' | 'guest';

export type NetworkStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'error';

export interface JoinRoomParams {
  roomId: string;
  playerName: string;
  clientId: string;
  desiredPlayers?: number;
  gameMode?: GameMode;
  sprite?: SpriteConfig;
  customConfig?: GameConfig;
  juggernautConfig?: GameConfig;
  juggernautSprite?: SpriteConfig;
}

export interface PeerMultiplayerCallbacks {
  onStatusChange: (status: NetworkStatus, role: NetworkRole) => void;
  onState: (room: RoomState, yourPlayerId: string) => void;
  onCombatResolved: (resolution: CombatResolutionPacket, room: RoomState) => void;
  onError: (message: string) => void;
}

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 12);
  return cleaned || 'LIMBUS1';
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function roomCodeToHostPeerId(roomId: string): string {
  return `${PEER_ROOM_PREFIX}${normalizeRoomCode(roomId)}`;
}

function createInitialRoom(
  roomId: string,
  desiredPlayers = 4,
  gameMode: GameMode = 'ffa'
): RoomState {
  const safeCount = Math.max(2, Math.min(8, desiredPlayers));
  return {
    roomId,
    name: `Arena ${roomId}`,
    round: 1,
    turn: 1,
    maxRounds: 3,
    phase: 'LOBBY',
    gameMode,
    selectedJuggernautId: null,
    juggernautId: null,
    winningSide: null,
    prepEndsAt: null,
    targetPlayerCount: safeCount,
    players: [],
    config: createInitialGameConfig(),
    playerConfigs: {},
    juggernautConfigs: {},
    juggernautSprites: {},
    normalSprites: {},
    lastResolution: null,
    draftChoicesPicked: {},
    draftOptionsByPlayer: {},
  };
}

function findLastBotIndex(players: RoomState['players']): number {
  for (let i = players.length - 1; i >= 0; i--) {
    if (players[i].isBot) return i;
  }
  return -1;
}

function syncBotsToTarget(room: RoomState): void {
  const target = Math.max(2, Math.min(8, room.targetPlayerCount));
  while (room.players.length < target) {
    const idx = room.players.length;
    const botNum = room.players.filter((p) => p.isBot).length + 1;
    const bot = createPlayer({
      id: `bot_${room.roomId}_${idx}_${Date.now().toString(36)}`,
      name: `Combatant ${botNum} (Bot)`,
      index: idx,
      isBot: true,
      isHost: false,
      config: room.config,
    });
    room.players.push(bot);
  }
  while (room.players.length > target) {
    const botIdx = findLastBotIndex(room.players);
    if (botIdx === -1) break;
    const [removed] = room.players.splice(botIdx, 1);
    if (removed && room.selectedJuggernautId === removed.id) {
      room.selectedJuggernautId = null;
    }
  }
}

function resetPlayersForNewRound(room: RoomState): void {
  for (const p of room.players) {
    p.hp = p.maxHp;
    p.shield = 0;
    p.sp = 0;
    p.staggered = false;
    p.staggerThreshold = Math.round(p.maxHp * 0.45);
    p.alive = true;
    p.statuses = createEmptyStatuses();
    p.sinResources = createEmptySinResources();
  }
}

function parsePacket<T>(raw: unknown): T | null {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  if (raw && typeof raw === 'object') {
    return raw as T;
  }
  return null;
}

export class PeerMultiplayerClient {
  private callbacks: PeerMultiplayerCallbacks;
  private peer: Peer | null = null;
  private role: NetworkRole = 'none';
  private status: NetworkStatus = 'idle';
  private localClientId = '';
  private destroyed = false;
  private intentionalLeave = false;
  private lastJoinParams: JoinRoomParams | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectionTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private lastActivityTime = Date.now();
  private disconnectGraceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  // Host-only authoritative room state & guest connections
  private hostRoom: RoomState | null = null;
  private activeResolution: CombatResolutionPacket | null = null;
  private combatSkipVotes = new Set<string>();
  private combatTimer: ReturnType<typeof setTimeout> | null = null;
  private prepTimer: ReturnType<typeof setTimeout> | null = null;
  private connectionsByPlayerId = new Map<string, DataConnection>();
  private playerIdByPeerId = new Map<string, string>();

  // Guest-only connection to host
  private hostConnection: DataConnection | null = null;

  constructor(callbacks: PeerMultiplayerCallbacks) {
    this.callbacks = callbacks;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private handleOnline = () => {
    if (this.destroyed || this.intentionalLeave) return;
    if (this.role === 'host') {
      if (this.peer && this.peer.disconnected && !this.peer.destroyed) {
        try {
          this.peer.reconnect();
        } catch {
          // Will retry on next heartbeat
        }
      }
      this.broadcastHostState();
    } else if (this.role === 'guest') {
      if (!this.hostConnection || !this.hostConnection.open) {
        this.attemptGuestReconnect();
      }
    }
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === 'visible' && !this.destroyed && !this.intentionalLeave) {
      if (this.role === 'host') {
        if (this.peer && this.peer.disconnected && !this.peer.destroyed) {
          try {
            this.peer.reconnect();
          } catch {
            // Ignore
          }
        }
        this.broadcastHostState();
      } else if (this.role === 'guest') {
        if (!this.hostConnection || !this.hostConnection.open) {
          this.attemptGuestReconnect();
        } else {
          this.lastActivityTime = Date.now();
          try {
            this.hostConnection.send(
              JSON.stringify({ type: 'net:ping', timestamp: Date.now() })
            );
          } catch {
            // Channel may have closed during sleep
            this.attemptGuestReconnect();
          }
        }
      }
    }
  };

  private setStatus(status: NetworkStatus, role: NetworkRole): void {
    this.status = status;
    this.role = role;
    this.callbacks.onStatusChange(status, role);
  }

  public getRole(): NetworkRole {
    return this.role;
  }

  public getStatus(): NetworkStatus {
    return this.status;
  }

  public destroy(): void {
    this.destroyed = true;
    this.intentionalLeave = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.resetInternal();
  }

  public cancelPendingConnection(): void {
    this.intentionalLeave = true;
    this.reconnectAttempts = 0;
    this.lastJoinParams = null;
    this.resetInternal();
    this.setStatus('idle', 'none');
  }

  public leaveRoom(): void {
    this.intentionalLeave = true;
    this.reconnectAttempts = 0;
    this.lastJoinParams = null;
    this.resetInternal();
    this.setStatus('idle', 'none');
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.lastActivityTime = Date.now();
    this.heartbeatTimer = setInterval(() => {
      if (this.destroyed || this.intentionalLeave) return;

      const now = Date.now();
      if (this.role === 'host') {
        for (const conn of this.connectionsByPlayerId.values()) {
          if (conn.open) {
            conn.send(JSON.stringify({ type: 'net:ping', timestamp: now }));
          }
        }
      } else if (this.role === 'guest') {
        if (this.hostConnection && this.hostConnection.open) {
          this.hostConnection.send(JSON.stringify({ type: 'net:ping', timestamp: now }));
          if (now - this.lastActivityTime > 14000) {
            this.handleUnexpectedGuestDisconnect('Cellular connection idle timeout');
          }
        }
      }
    }, 3500);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private resetInternal(): void {
    if (this.combatTimer) {
      clearTimeout(this.combatTimer);
      this.combatTimer = null;
    }
    if (this.prepTimer) {
      clearTimeout(this.prepTimer);
      this.prepTimer = null;
    }

    if (this.connectionTimeoutTimer) {
      clearTimeout(this.connectionTimeoutTimer);
      this.connectionTimeoutTimer = null;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.stopHeartbeat();

    for (const timer of this.disconnectGraceTimers.values()) {
      clearTimeout(timer);
    }
    this.disconnectGraceTimers.clear();

    if (this.hostConnection) {
      try {
        this.hostConnection.close();
      } catch {
        // Ignore close error
      }
      this.hostConnection = null;
    }

    for (const conn of this.connectionsByPlayerId.values()) {
      try {
        conn.close();
      } catch {
        // Ignore close error
      }
    }
    this.connectionsByPlayerId.clear();
    this.playerIdByPeerId.clear();
    this.hostRoom = null;
    this.activeResolution = null;
    this.combatSkipVotes.clear();

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore destroy error
      }
      this.peer = null;
    }
  }

  public hostRoomSession(params: JoinRoomParams): void {
    this.intentionalLeave = false;
    this.lastJoinParams = params;
    this.reconnectAttempts = 0;
    this.startAsHost(params, false);
  }

  public joinRoomSession(params: JoinRoomParams): void {
    this.intentionalLeave = false;
    this.lastJoinParams = params;
    this.reconnectAttempts = 0;
    this.startAsGuest(params);
  }

  public joinOrHostRoomSession(params: JoinRoomParams): void {
    this.intentionalLeave = false;
    this.lastJoinParams = params;
    this.reconnectAttempts = 0;
    this.startAsHost(params, true);
  }

  private startAsHost(params: JoinRoomParams, fallbackToGuestOnTaken: boolean): void {
    this.resetInternal();
    this.destroyed = false;
    this.localClientId = params.clientId;
    const cleanRoomId = normalizeRoomCode(params.roomId);
    const hostPeerId = roomCodeToHostPeerId(cleanRoomId);

    this.setStatus('connecting', 'host');

    this.connectionTimeoutTimer = setTimeout(() => {
      if (this.status === 'connecting' && this.role === 'host') {
        this.resetInternal();
        this.setStatus('idle', 'none');
        this.callbacks.onError(
          `Hosting timed out for room "${cleanRoomId}". Signaling server was slow to respond. Please try again or generate a new code.`
        );
      }
    }, 10000);

    const peer = new Peer(hostPeerId, PEER_OPTIONS);
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed || this.peer !== peer) return;
      if (this.connectionTimeoutTimer) {
        clearTimeout(this.connectionTimeoutTimer);
        this.connectionTimeoutTimer = null;
      }

      const room = createInitialRoom(
        cleanRoomId,
        params.desiredPlayers ?? 4,
        params.gameMode ?? 'ffa'
      );
      if (params.customConfig) {
        const clampedCustom = clampConfigToBalance(params.customConfig);
        room.playerConfigs = {
          [params.clientId]: clampedCustom,
        };
        room.config = {
          ...room.config,
          startingHp: clampedCustom.startingHp,
          conditionalMusicRules: clampedCustom.conditionalMusicRules,
        };
      }
      room.juggernautConfigs = {
        [params.clientId]: params.juggernautConfig
          ? clampConfigToBalance(params.juggernautConfig)
          : createInitialJuggernautConfig(),
      };
      if (params.juggernautSprite) {
        room.juggernautSprites = {
          [params.clientId]: structuredClone(params.juggernautSprite),
        };
      }
      const hostConfig = getPlayerConfig(room, params.clientId);
      const hostPlayer = createPlayer({
        id: params.clientId,
        name: params.playerName.trim().slice(0, 24) || 'Fixer 1',
        index: 0,
        isBot: false,
        isHost: true,
        config: hostConfig,
        customSprite: params.sprite,
      });
      room.players.push(hostPlayer);
      if (!room.normalSprites) room.normalSprites = {};
      room.normalSprites[hostPlayer.id] = structuredClone(hostPlayer.sprite);
      syncBotsToTarget(room);
      this.hostRoom = room;

      this.setStatus('connected', 'host');
      this.broadcastHostState();
      this.startHeartbeat();
    });

    peer.on('connection', (conn) => {
      if (this.destroyed || this.peer !== peer) return;
      this.attachGuestConnection(conn);
    });

    peer.on('disconnected', () => {
      if (!this.destroyed && this.peer === peer && !peer.destroyed) {
        try {
          peer.reconnect();
        } catch {
          // Will re-attempt on next heartbeat or mobile wake
        }
      }
    });

    peer.on('error', (err) => {
      if (this.destroyed || this.peer !== peer) return;
      if (this.connectionTimeoutTimer) {
        clearTimeout(this.connectionTimeoutTimer);
        this.connectionTimeoutTimer = null;
      }
      const errType = (err as { type?: string })?.type;

      if (errType === 'unavailable-id' && fallbackToGuestOnTaken) {
        this.startAsGuest(params);
        return;
      }

      if (errType === 'unavailable-id') {
        this.resetInternal();
        this.setStatus('idle', 'none');
        this.callbacks.onError(
          `Room "${cleanRoomId}" is already active or its host session is clearing. Click "Join Room" to enter it, or click "New" to host a new room.`
        );
        return;
      }

      this.setStatus('error', this.role);
      this.callbacks.onError(err.message || 'PeerJS host signaling error.');
    });
  }

  private startAsGuest(params: JoinRoomParams): void {
    this.resetInternal();
    this.destroyed = false;
    this.localClientId = params.clientId;
    const cleanRoomId = normalizeRoomCode(params.roomId);
    const hostPeerId = roomCodeToHostPeerId(cleanRoomId);

    this.setStatus('connecting', 'guest');

    this.connectionTimeoutTimer = setTimeout(() => {
      if (this.destroyed || this.intentionalLeave) return;
      if (this.status === 'connecting' && this.role === 'guest') {
        if (this.reconnectAttempts > 0 && this.reconnectAttempts < 5) {
          this.handleUnexpectedGuestDisconnect('Connection handshake timed out');
          return;
        }
        this.resetInternal();
        this.setStatus('idle', 'none');
        this.callbacks.onError(
          `Connection timed out for room "${cleanRoomId}". The host may have left or the room code may be incorrect.`
        );
      }
    }, 10000);

    const peer = new Peer(PEER_OPTIONS);
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed || this.peer !== peer) return;

      const conn = peer.connect(hostPeerId, { reliable: true });
      this.hostConnection = conn;

      conn.on('open', () => {
        if (this.destroyed || this.hostConnection !== conn) return;
        if (this.connectionTimeoutTimer) {
          clearTimeout(this.connectionTimeoutTimer);
          this.connectionTimeoutTimer = null;
        }
        this.reconnectAttempts = 0;
        this.setStatus('connected', 'guest');
        this.startHeartbeat();

        const joinMsg: ClientToServerMessage = {
          type: 'room:join',
          roomId: cleanRoomId,
          playerName: params.playerName,
          clientId: params.clientId,
          desiredPlayers: params.desiredPlayers,
          sprite: params.sprite,
          customConfig: params.customConfig,
          juggernautConfig: params.juggernautConfig,
          juggernautSprite: params.juggernautSprite,
        };
        conn.send(JSON.stringify(joinMsg));
      });

      conn.on('data', (raw) => {
        const msg = parsePacket<ServerToClientMessage>(raw);
        if (!msg) return;
        this.lastActivityTime = Date.now();

        if (msg.type === 'net:ping') {
          if (this.hostConnection?.open) {
            this.hostConnection.send(
              JSON.stringify({ type: 'net:pong', timestamp: Date.now() })
            );
          }
          return;
        }
        if (msg.type === 'net:pong') {
          return;
        }

        if (msg.type === 'room:state') {
          this.callbacks.onState(msg.room, msg.yourPlayerId);
        } else if (msg.type === 'combat:resolved') {
          this.callbacks.onCombatResolved(msg.resolution, msg.room);
        } else if (msg.type === 'room:error') {
          this.callbacks.onError(msg.message);
        }
      });

      conn.on('close', () => {
        if (this.destroyed || this.hostConnection !== conn) return;
        if (!this.intentionalLeave) {
          this.handleUnexpectedGuestDisconnect('DataChannel closed');
        } else {
          this.setStatus('idle', 'none');
        }
      });

      conn.on('error', (err) => {
        if (this.destroyed || this.hostConnection !== conn) return;
        if (!this.intentionalLeave) {
          this.handleUnexpectedGuestDisconnect(err.message || 'WebRTC error');
        }
      });
    });

    peer.on('disconnected', () => {
      if (!this.destroyed && this.peer === peer && !peer.destroyed) {
        try {
          peer.reconnect();
        } catch {
          // Ignore signaling reconnect failure
        }
      }
    });

    peer.on('error', (err) => {
      if (this.destroyed || this.peer !== peer) return;
      if (this.connectionTimeoutTimer) {
        clearTimeout(this.connectionTimeoutTimer);
        this.connectionTimeoutTimer = null;
      }
      const errType = (err as { type?: string })?.type;

      if (errType === 'peer-unavailable') {
        if (this.reconnectAttempts > 0 && this.reconnectAttempts < 5) {
          this.handleUnexpectedGuestDisconnect('Host peer unavailable');
          return;
        }
        this.resetInternal();
        this.setStatus('idle', 'none');
        this.callbacks.onError(
          `Room "${cleanRoomId}" not found. Verify the room code or ask the host to open it first.`
        );
        return;
      }

      if (!this.intentionalLeave && this.reconnectAttempts < 5) {
        this.handleUnexpectedGuestDisconnect(err.message || 'PeerJS error');
        return;
      }

      this.setStatus('error', 'none');
      this.callbacks.onError(err.message || 'PeerJS connection error.');
    });
  }

  private handleUnexpectedGuestDisconnect(reason: string): void {
    if (this.destroyed || this.intentionalLeave || this.role !== 'guest') return;
    if (!this.lastJoinParams) {
      this.setStatus('error', 'none');
      this.callbacks.onError('Disconnected from host.');
      return;
    }

    if (this.reconnectAttempts >= 5) {
      this.setStatus('error', 'none');
      this.callbacks.onError(
        `Lost connection to room "${this.lastJoinParams.roomId}" (${reason}). Check your network and re-join.`
      );
      return;
    }

    this.reconnectAttempts++;
    this.setStatus('connecting', 'guest');
    this.callbacks.onError(
      `Connection interrupted on mobile. Reconnecting to room "${this.lastJoinParams.roomId}" (${this.reconnectAttempts}/5)...`
    );

    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      if (this.destroyed || this.intentionalLeave || !this.lastJoinParams) return;
      this.attemptGuestReconnect();
    }, 1500);
  }

  private attemptGuestReconnect(): void {
    if (this.destroyed || this.intentionalLeave || !this.lastJoinParams) return;
    const params = this.lastJoinParams;

    this.stopHeartbeat();
    if (this.hostConnection) {
      try {
        this.hostConnection.close();
      } catch {
        // Ignore
      }
      this.hostConnection = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore
      }
      this.peer = null;
    }

    this.startAsGuest(params);
  }

  public send(msg: ClientToServerMessage): void {
    if (this.role === 'host') {
      this.processHostMessage(this.localClientId, msg);
      return;
    }
    if (this.role === 'guest' && this.hostConnection && this.hostConnection.open) {
      this.hostConnection.send(JSON.stringify(msg));
    }
  }

  private attachGuestConnection(conn: DataConnection): void {
    conn.on('data', (raw) => {
      const msg = parsePacket<ClientToServerMessage>(raw);
      if (!msg) {
        this.sendToGuest(conn, { type: 'room:error', message: 'Invalid packet.' });
        return;
      }

      if (msg.type === 'net:ping') {
        this.sendToGuest(conn, { type: 'net:pong', timestamp: Date.now() });
        return;
      }
      if (msg.type === 'net:pong') {
        return;
      }

      if (msg.type === 'room:join') {
        this.playerIdByPeerId.set(conn.peer, msg.clientId);
        this.connectionsByPlayerId.set(msg.clientId, conn);
        this.processHostJoin(msg, conn);
        return;
      }

      const playerId = this.playerIdByPeerId.get(conn.peer);
      if (!playerId) return;
      this.processHostMessage(playerId, msg);
    });

    const handleDisconnect = () => {
      const playerId = this.playerIdByPeerId.get(conn.peer);
      this.playerIdByPeerId.delete(conn.peer);
      if (!playerId) return;
      if (this.connectionsByPlayerId.get(playerId) === conn) {
        this.connectionsByPlayerId.delete(playerId);
      }

      const room = this.hostRoom;
      if (!room) return;
      const player = room.players.find((p) => p.id === playerId);
      if (player) {
        player.connected = false;
        this.broadcastHostState();

        // 15-second grace window on mobile before AI-slotting / auto-advancing turn without them
        if (room.phase === 'PLANNING') {
          const prevTimer = this.disconnectGraceTimers.get(playerId);
          if (prevTimer) clearTimeout(prevTimer);

          const timer = setTimeout(() => {
            this.disconnectGraceTimers.delete(playerId);
            const currentRoom = this.hostRoom;
            if (!currentRoom || currentRoom.phase !== 'PLANNING') return;
            const target = currentRoom.players.find((p) => p.id === playerId);
            if (target && !target.connected) {
              assignBotTurnChoices(currentRoom, playerId);
              this.triggerCombatIfReady();
            }
          }, 15000);
          this.disconnectGraceTimers.set(playerId, timer);
        }
      }
    };

    conn.on('close', handleDisconnect);
    conn.on('error', handleDisconnect);
  }

  private sendToGuest(conn: DataConnection, msg: ServerToClientMessage): void {
    if (conn.open) {
      conn.send(JSON.stringify(msg));
    }
  }

  private broadcastHostState(): void {
    const room = this.hostRoom;
    if (!room) return;

    const snapshot = structuredClone(room);
    this.callbacks.onState(snapshot, this.localClientId);

    for (const [playerId, conn] of this.connectionsByPlayerId.entries()) {
      this.sendToGuest(conn, {
        type: 'room:state',
        room: snapshot,
        yourPlayerId: playerId,
      });
    }
  }

  private broadcastHostCombatResolved(resolution: CombatResolutionPacket): void {
    const room = this.hostRoom;
    if (!room) return;

    const snapshot = structuredClone(room);
    const resSnapshot = structuredClone(resolution);
    this.callbacks.onCombatResolved(resSnapshot, snapshot);

    for (const conn of this.connectionsByPlayerId.values()) {
      this.sendToGuest(conn, {
        type: 'combat:resolved',
        resolution: resSnapshot,
        room: snapshot,
      });
    }
  }

  private processHostJoin(
    msg: Extract<ClientToServerMessage, { type: 'room:join' }>,
    conn: DataConnection
  ): void {
    const room = this.hostRoom;
    if (!room) return;

    if (msg.customConfig) {
      if (!room.playerConfigs) room.playerConfigs = {};
      room.playerConfigs[msg.clientId] = clampConfigToBalance(msg.customConfig);
    }
    if (!room.juggernautConfigs) room.juggernautConfigs = {};
    if (msg.juggernautConfig) {
      room.juggernautConfigs[msg.clientId] = clampConfigToBalance(msg.juggernautConfig);
    } else if (!room.juggernautConfigs[msg.clientId]) {
      room.juggernautConfigs[msg.clientId] = createInitialJuggernautConfig();
    }
    if (msg.juggernautSprite) {
      if (!room.juggernautSprites) room.juggernautSprites = {};
      room.juggernautSprites[msg.clientId] = structuredClone(msg.juggernautSprite);
    }

    const existing = room.players.find((p) => p.id === msg.clientId);
    if (existing) {
      const grace = this.disconnectGraceTimers.get(msg.clientId);
      if (grace) {
        clearTimeout(grace);
        this.disconnectGraceTimers.delete(msg.clientId);
      }
      existing.connected = true;
      existing.name = msg.playerName.trim().slice(0, 24) || existing.name;
      if (msg.sprite) {
        if (!room.normalSprites) room.normalSprites = {};
        room.normalSprites[msg.clientId] = structuredClone(msg.sprite);
        if (!isPlayerJuggernaut(room, existing) || !room.juggernautSprites?.[msg.clientId]) {
          existing.sprite = msg.sprite;
        }
      }
      if (msg.customConfig && !isPlayerJuggernaut(room, existing)) {
        const playerConfig = getPlayerConfig(room, msg.clientId);
        existing.deck = createStarterDeckIds(playerConfig);
        if (playerConfig.playerResistances) {
          existing.resistances = clampResistancesToBalance(
            playerConfig.playerResistances
          );
        }
        existing.passives = structuredClone(playerConfig.passives ?? []);
      }
    } else {
      // Prevent new players from joining once a match has started
      if (room.phase !== 'LOBBY') {
        this.playerIdByPeerId.delete(conn.peer);
        this.connectionsByPlayerId.delete(msg.clientId);
        this.sendToGuest(conn, {
          type: 'room:error',
          message: 'Match already in progress. New players cannot join until the match finishes.',
        });
        return;
      }

      if (room.players.length >= 8) {
        const botIdx = findLastBotIndex(room.players);
        if (botIdx !== -1) {
          room.players.splice(botIdx, 1);
        } else {
          this.sendToGuest(conn, {
            type: 'room:error',
            message: 'Room already has 8 human combatants.',
          });
          return;
        }
      }

      const humanIndex = room.players.filter((p) => !p.isBot).length;
      const playerConfig = room.playerConfigs?.[msg.clientId] ?? room.config;
      const newPlayer = createPlayer({
        id: msg.clientId,
        name: msg.playerName.trim().slice(0, 24) || `Fixer ${humanIndex + 1}`,
        index: room.players.length,
        isBot: false,
        isHost: false,
        config: playerConfig,
        customSprite: msg.sprite,
      });
      if (!room.normalSprites) room.normalSprites = {};
      room.normalSprites[newPlayer.id] = structuredClone(newPlayer.sprite);

      const firstBotIdx = room.players.findIndex((p) => p.isBot);
      if (firstBotIdx !== -1) {
        room.players.splice(firstBotIdx, 0, newPlayer);
      } else {
        room.players.push(newPlayer);
      }

      syncBotsToTarget(room);
    }

    this.broadcastHostState();
  }

  private processHostMessage(actorId: string, msg: ClientToServerMessage): void {
    const room = this.hostRoom;
    if (!room) return;

    if (msg.type === 'room:join') {
      if (msg.customConfig) {
        if (!room.playerConfigs) room.playerConfigs = {};
        room.playerConfigs[actorId] = clampConfigToBalance(msg.customConfig);
      }
      if (msg.juggernautConfig) {
        if (!room.juggernautConfigs) room.juggernautConfigs = {};
        room.juggernautConfigs[actorId] = clampConfigToBalance(msg.juggernautConfig);
      }
      if (msg.juggernautSprite) {
        if (!room.juggernautSprites) room.juggernautSprites = {};
        room.juggernautSprites[actorId] = structuredClone(msg.juggernautSprite);
      }
      const existing = room.players.find((p) => p.id === actorId);
      if (existing) {
        existing.connected = true;
        existing.name = msg.playerName.trim().slice(0, 24) || existing.name;
        if (msg.sprite) existing.sprite = msg.sprite;
        this.broadcastHostState();
      }
      return;
    }

    const actor = room.players.find((p) => p.id === actorId);
    if (!actor) return;

    switch (msg.type) {
      case 'room:set_player_count': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        room.targetPlayerCount = Math.max(2, Math.min(8, msg.count));
        syncBotsToTarget(room);
        this.broadcastHostState();
        break;
      }
      case 'room:set_game_mode': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        room.gameMode = msg.mode === 'one_vs_all' ? 'one_vs_all' : 'ffa';
        room.juggernautId = null;
        room.winningSide = null;
        this.broadcastHostState();
        break;
      }
      case 'room:set_juggernaut': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        if (msg.juggernautId === null) {
          room.selectedJuggernautId = null;
        } else if (room.players.some((p) => p.id === msg.juggernautId)) {
          room.selectedJuggernautId = msg.juggernautId;
        }
        this.broadcastHostState();
        break;
      }
      case 'room:add_bot': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        if (room.players.length >= 8) return;
        room.targetPlayerCount = Math.min(8, room.players.length + 1);
        syncBotsToTarget(room);
        this.broadcastHostState();
        break;
      }
      case 'room:remove_bot': {
        if (!actor.isHost || room.phase !== 'LOBBY') return;
        const idx = room.players.findIndex((p) => p.id === msg.botId && p.isBot);
        if (idx === -1 || room.players.length <= 2) return;
        room.players.splice(idx, 1);
        if (room.selectedJuggernautId === msg.botId) {
          room.selectedJuggernautId = null;
        }
        room.targetPlayerCount = Math.max(2, room.players.length);
        this.broadcastHostState();
        break;
      }
      case 'room:return_to_lobby': {
        if (!actor.isHost) return;
        if (this.combatTimer) {
          clearTimeout(this.combatTimer);
          this.combatTimer = null;
        }
        if (this.prepTimer) {
          clearTimeout(this.prepTimer);
          this.prepTimer = null;
        }
        this.activeResolution = null;
        this.combatSkipVotes.clear();
        room.phase = 'LOBBY';
        room.round = 1;
        room.turn = 1;
        room.juggernautId = null;
        room.winningSide = null;
        room.prepEndsAt = null;
        room.lastResolution = null;
        room.matchRewardsByPlayer = undefined;
        room.draftChoicesPicked = {};
        room.draftOptionsByPlayer = {};

        let botResetIdx = 0;
        for (const p of room.players) {
          p.connected = p.isBot
            ? true
            : p.id === this.localClientId || this.connectionsByPlayerId.has(p.id);
          const pCfg = p.isBot ? room.config : getPlayerConfig(room, p.id);
          const baseHp = p.isBot ? room.config.startingHp : pCfg.startingHp || room.config.startingHp;
          p.maxHp = baseHp;
          p.hp = baseHp;
          p.shield = 0;
          p.sp = 0;
          p.staggered = false;
          p.staggerThreshold = Math.round(baseHp * 0.45);
          p.alive = true;
          p.ready = false;
          p.kills = 0;
          p.damageDealt = 0;
          p.upgrades = [];
          p.role = undefined;
          p.isJuggernaut = false;
          p.statuses = createEmptyStatuses();
          p.sinResources = createEmptySinResources();
          p.turnHand = [];
          p.deck = createStarterDeckIds(pCfg);
          if (room.normalSprites?.[p.id]) {
            p.sprite = structuredClone(room.normalSprites[p.id]);
          }
          if (p.isBot) {
            p.resistances = {
              ...BOT_RESISTANCE_ARCHETYPES[
                botResetIdx % BOT_RESISTANCE_ARCHETYPES.length
              ],
            };
            p.passives = [];
            botResetIdx++;
          } else {
            p.resistances = pCfg.playerResistances
              ? clampResistancesToBalance(pCfg.playerResistances)
              : { ...DEFAULT_RESISTANCES };
            p.passives = structuredClone(pCfg.passives ?? []);
          }
        }
        syncBotsToTarget(room);
        this.broadcastHostState();
        break;
      }
      case 'room:start_match':
      case 'room:restart_match': {
        if (!actor.isHost) return;
        // Prevent duplicate concurrent match starts while already preparing/launching
        if (msg.type === 'room:start_match' && room.phase !== 'LOBBY') return;

        if (msg.type === 'room:start_match' && room.players.length < 2) {
          syncBotsToTarget(room);
        }
        if (this.combatTimer) {
          clearTimeout(this.combatTimer);
          this.combatTimer = null;
        }
        if (this.prepTimer) {
          clearTimeout(this.prepTimer);
          this.prepTimer = null;
        }
        this.activeResolution = null;
        this.combatSkipVotes.clear();

        if (!room.normalSprites) room.normalSprites = {};
        const prevJugId = room.juggernautId ?? null;
        room.round = 1;
        room.turn = 1;
        room.lastResolution = null;
        room.winningSide = null;
        room.prepEndsAt = null;
        room.matchRewardsByPlayer = undefined;
        room.draftChoicesPicked = {};
        room.draftOptionsByPlayer = {};

        // Temporarily clear juggernautId before reading base player configs
        room.juggernautId = null;

        let botCounter = 0;
        for (const p of room.players) {
          if (p.id !== prevJugId && !room.normalSprites[p.id]) {
            room.normalSprites[p.id] = structuredClone(p.sprite);
          }
          if (room.normalSprites[p.id]) {
            p.sprite = structuredClone(room.normalSprites[p.id]);
          }
          p.connected = p.isBot
            ? true
            : p.id === this.localClientId || this.connectionsByPlayerId.has(p.id);
          const pCfg = p.isBot ? room.config : getPlayerConfig(room, p.id);
          const baseHp = p.isBot ? room.config.startingHp : pCfg.startingHp || room.config.startingHp;
          p.maxHp = baseHp;
          p.hp = baseHp;
          p.shield = 0;
          p.sp = 0;
          p.staggered = false;
          p.staggerThreshold = Math.round(baseHp * 0.45);
          p.alive = true;
          p.ready = false;
          p.kills = 0;
          p.damageDealt = 0;
          p.upgrades = [];
          p.role = undefined;
          p.isJuggernaut = false;
          p.statuses = createEmptyStatuses();
          p.sinResources = createEmptySinResources();
          p.deck = createStarterDeckIds(pCfg);
          if (p.isBot) {
            p.resistances = {
              ...BOT_RESISTANCE_ARCHETYPES[
                botCounter % BOT_RESISTANCE_ARCHETYPES.length
              ],
            };
            p.passives = [];
            botCounter++;
          } else {
            p.resistances = pCfg.playerResistances
              ? clampResistancesToBalance(pCfg.playerResistances)
              : { ...DEFAULT_RESISTANCES };
            p.passives = structuredClone(pCfg.passives ?? []);
          }
        }

        if (isOneVsAllRoom(room) && room.players.length >= 2) {
          const explicitPick = room.selectedJuggernautId
            ? room.players.find((p) => p.id === room.selectedJuggernautId)
            : undefined;
          let chosenJug = explicitPick;
          if (!chosenJug) {
            const candidates =
              prevJugId && room.players.length >= 2
                ? room.players.filter((p) => p.id !== prevJugId)
                : room.players;
            const pool = candidates.length > 0 ? candidates : room.players;
            chosenJug = pool[Math.floor(Math.random() * pool.length)];
          }
          room.juggernautId = chosenJug.id;

          if (!room.juggernautConfigs) room.juggernautConfigs = {};
          if (!room.juggernautConfigs[chosenJug.id]) {
            room.juggernautConfigs[chosenJug.id] = createInitialJuggernautConfig();
          }

          for (const p of room.players) {
            const pCfg = p.isBot ? room.config : room.playerConfigs?.[p.id] ?? room.config;
            const baseHp = p.isBot
              ? room.config.startingHp
              : pCfg.startingHp || room.config.startingHp;
            if (p.id === chosenJug.id) {
              const jugCfg =
                room.juggernautConfigs[chosenJug.id] ??
                createInitialJuggernautConfig();
              const jugSprite = room.juggernautSprites?.[chosenJug.id] ?? null;
              applyJuggernautRoleSetup(p, jugCfg, jugSprite);
            } else {
              applySurvivorRoleSetup(p, baseHp, room.normalSprites?.[p.id]);
            }
          }

          room.phase = 'PREPARATION';
          room.prepEndsAt = Date.now() + 5000;
          this.broadcastHostState();

          this.prepTimer = setTimeout(() => {
            this.prepTimer = null;
            const currentRoom = this.hostRoom;
            if (!currentRoom || currentRoom.phase !== 'PREPARATION') return;
            currentRoom.prepEndsAt = null;
            currentRoom.phase = 'PLANNING';
            preparePlanningTurn(currentRoom);
            this.broadcastHostState();
          }, 5000);
        } else {
          room.phase = 'PLANNING';
          preparePlanningTurn(room);
          this.broadcastHostState();
        }
        break;
      }
      case 'turn:update_slot': {
        if (room.phase !== 'PLANNING' || !actor.alive) return;
        const slot = actor.slots[msg.slotIndex];
        if (!slot) return;

        const actorConfig = getPlayerConfig(room, actor.id);
        const sk = msg.selectedSkillId
          ? getSkillFromConfig(actorConfig, msg.selectedSkillId)
          : null;

        if (msg.selectedSkillId !== null) {
          const isNormalInHand = actor.turnHand.includes(msg.selectedSkillId);
          const isValidEgo = Boolean(
            sk?.isEgo && actorConfig.egoSkills?.[msg.selectedSkillId]
          );
          if (!isNormalInHand && !isValidEgo) {
            return;
          }
          if (isValidEgo && sk) {
            const otherSlot = actor.slots.find((s) => s.slotIndex !== msg.slotIndex);
            const otherSk = otherSlot?.selectedSkillId
              ? getSkillFromConfig(actorConfig, otherSlot.selectedSkillId)
              : undefined;
            const reserved = otherSk?.isEgo ? otherSk.egoCost : undefined;
            if (!canAffordEgoCost(actor.sinResources, sk.egoCost, reserved)) {
              return;
            }
          }
        }

        // Prevent friendly fire / self-targeting via server validation
        let validatedTargetId = msg.targetPlayerId;
        let validatedTargetSlot = msg.targetSlotIndex;
        if (validatedTargetId) {
          const tgt = room.players.find((p) => p.id === validatedTargetId);
          if (!tgt || !tgt.alive || !arePlayersOpponents(room, actor, tgt)) {
            const fallbackOpp = room.players.find(
              (p) => p.alive && arePlayersOpponents(room, actor, p)
            );
            validatedTargetId = fallbackOpp?.id ?? null;
            validatedTargetSlot = fallbackOpp ? 0 : null;
          }
        }

        const maxExtra = Math.max(0, (sk?.attackWeight ?? 1) - 1);
        const validatedExtras = (msg.extraTargets ?? [])
          .filter((ext) => {
            if (ext.playerId === validatedTargetId) return false;
            const p = room.players.find((x) => x.id === ext.playerId);
            return Boolean(p && p.alive && arePlayersOpponents(room, actor, p));
          })
          .slice(0, maxExtra);

        actor.connected = true;
        slot.selectedSkillId = msg.selectedSkillId;
        slot.targetPlayerId = validatedTargetId;
        slot.targetSlotIndex = validatedTargetSlot;
        slot.extraTargets = validatedExtras;

        if (msg.selectedSkillId === null) {
          slot.assistPartnerId = null;
          slot.assistSkillId = null;
          slot.assistTargetPlayerId = null;
        } else {
          if (msg.assistPartnerId !== undefined) {
            const partner = msg.assistPartnerId
              ? room.players.find(
                  (p) =>
                    p.id === msg.assistPartnerId &&
                    p.alive &&
                    p.id !== actor.id &&
                    (!isOneVsAllRoom(room) || !arePlayersOpponents(room, actor, p))
                )
              : undefined;
            if (partner) {
              slot.assistPartnerId = partner.id;
              const pCfg = getPlayerConfig(room, partner.id);
              const reqSkillId = msg.assistSkillId ?? slot.assistSkillId;
              const validSkill =
                reqSkillId &&
                pCfg.skills[reqSkillId] &&
                pCfg.skills[reqSkillId].skillCategory !== 'guard' &&
                pCfg.skills[reqSkillId].skillCategory !== 'evade' &&
                pCfg.skills[reqSkillId].skillCategory !== 'clashable_guard';
              if (validSkill) {
                slot.assistSkillId = reqSkillId;
              } else {
                const firstAttack = Object.values(pCfg.skills).find(
                  (s) =>
                    s.skillCategory !== 'guard' &&
                    s.skillCategory !== 'evade' &&
                    s.skillCategory !== 'clashable_guard'
                );
                slot.assistSkillId = firstAttack?.id ?? null;
              }
            } else {
              slot.assistPartnerId = null;
              slot.assistSkillId = null;
            }
          }

          if (msg.assistTargetPlayerId !== undefined) {
            const comboTarget = msg.assistTargetPlayerId
              ? room.players.find(
                  (p) =>
                    p.id === msg.assistTargetPlayerId &&
                    p.alive &&
                    p.id !== slot.assistPartnerId &&
                    arePlayersOpponents(room, actor, p)
                )
              : undefined;
            slot.assistTargetPlayerId = comboTarget ? comboTarget.id : null;
          }
        }

        actor.ready = false;
        this.broadcastHostState();
        break;
      }
      case 'turn:set_ready': {
        if (room.phase !== 'PLANNING' || !actor.alive) return;
        actor.connected = true;
        if (msg.ready) {
          const aliveOpponents = room.players.filter(
            (p) => p.alive && arePlayersOpponents(room, actor, p)
          );
          const aliveOpponentIds = new Set(aliveOpponents.map((p) => p.id));
          const actorConfig = getPlayerConfig(room, actor.id);
          let reservedCost: Partial<Record<import('../shared/gameTypes.ts').SinAffinity, number>> | undefined;
          for (const slot of actor.slots) {
            if (slot.selectedSkillId) {
              const sk = getSkillFromConfig(actorConfig, slot.selectedSkillId);
              if (sk?.isEgo) {
                if (!canAffordEgoCost(actor.sinResources, sk.egoCost, reservedCost)) {
                  slot.selectedSkillId = null;
                  continue;
                }
                const nextReserved: Partial<Record<import('../shared/gameTypes.ts').SinAffinity, number>> = {
                  ...(reservedCost ?? {}),
                };
                for (const [k, v] of Object.entries(sk.egoCost ?? {})) {
                  const sin = k as import('../shared/gameTypes.ts').SinAffinity;
                  nextReserved[sin] = (nextReserved[sin] ?? 0) + (v ?? 0);
                }
                reservedCost = nextReserved;
              }
              if (
                !slot.targetPlayerId ||
                !aliveOpponentIds.has(slot.targetPlayerId) ||
                slot.targetSlotIndex === null
              ) {
                const fallbackOpponent = aliveOpponents[0];
                if (fallbackOpponent) {
                  slot.targetPlayerId = fallbackOpponent.id;
                  slot.targetSlotIndex = slot.targetSlotIndex ?? 0;
                }
              }
              const maxExtra = Math.max(0, (sk?.attackWeight ?? 1) - 1);
              slot.extraTargets = (slot.extraTargets ?? [])
                .filter(
                  (t) =>
                    aliveOpponentIds.has(t.playerId) &&
                    t.playerId !== slot.targetPlayerId
                )
                .slice(0, maxExtra);
            }
          }
        }
        actor.ready = msg.ready;
        this.broadcastHostState();
        if (msg.ready) {
          this.triggerCombatIfReady();
        }
        break;
      }
      case 'combat:skip': {
        if (room.phase !== 'COMBAT' || !this.activeResolution) return;
        this.combatSkipVotes.add(actor.id);
        const connectedAliveHumans = room.players.filter(
          (p) => !p.isBot && p.alive && p.connected
        );
        const everyoneSkipped =
          connectedAliveHumans.length <= 1 ||
          connectedAliveHumans.every((p) => this.combatSkipVotes.has(p.id));
        if (everyoneSkipped) {
          if (this.combatTimer) {
            clearTimeout(this.combatTimer);
            this.combatTimer = null;
          }
          const res = this.activeResolution;
          this.finishCombatTransition(res);
        }
        break;
      }
      case 'draft:pick': {
        if (room.phase !== 'ROGUELIKE_DRAFT') return;
        if (room.draftChoicesPicked[actor.id]) return;

        const opts = room.draftOptionsByPlayer[actor.id];
        if (msg.skillId && opts?.skills.includes(msg.skillId)) {
          actor.deck.push(msg.skillId);
        }
        if (
          msg.upgradeId &&
          opts?.upgrades.includes(msg.upgradeId) &&
          SUPPLY_UPGRADES[msg.upgradeId]
        ) {
          const upg = SUPPLY_UPGRADES[msg.upgradeId];
          actor.upgrades.push(upg.id);
          if (upg.bonusMaxHp) {
            actor.maxHp += upg.bonusMaxHp;
            actor.hp = Math.min(actor.maxHp, actor.hp + upg.bonusMaxHp);
          }
        }
        room.draftChoicesPicked[actor.id] = true;

        const activeHumans = room.players.filter(
          (p) =>
            !p.isBot &&
            p.connected &&
            (p.alive || room.players.filter((x) => x.alive).length <= 1)
        );
        const allPicked = activeHumans.every((p) => room.draftChoicesPicked[p.id]);
        if (allPicked) {
          this.advanceAfterDraft();
        } else {
          this.broadcastHostState();
        }
        break;
      }
      case 'config:update': {
        const nextConfig = clampConfigToBalance(msg.config);
        if (!room.playerConfigs) room.playerConfigs = {};
        room.playerConfigs[actor.id] = nextConfig;
        if (actor.isHost) {
          room.config = {
            ...room.config,
            startingHp: nextConfig.startingHp,
            conditionalMusicRules: nextConfig.conditionalMusicRules,
          };
        }

        if (!isPlayerJuggernaut(room, actor)) {
          actor.deck = createStarterDeckIds(nextConfig);
          actor.resistances = clampResistancesToBalance(nextConfig.playerResistances);
          actor.passives = structuredClone(nextConfig.passives ?? []);
          if (room.phase === 'PLANNING' && !actor.ready) {
            const allSkillIds = Object.keys(nextConfig.skills);
            const unlocked = allSkillIds.filter((id) =>
              isSkillAppearConditionMet(nextConfig.skills[id], actor, room.players, room.turn)
            );
            const eligibleIds = unlocked.length > 0 ? unlocked : allSkillIds;
            const eligibleSet = new Set(eligibleIds);
            const eligibleDeck = actor.deck.filter((id) => eligibleSet.has(id));
            actor.turnHand = buildTurnHand(eligibleIds, eligibleDeck);
            for (const slot of actor.slots) {
              if (
                slot.selectedSkillId &&
                (!nextConfig.skills[slot.selectedSkillId] || !eligibleSet.has(slot.selectedSkillId))
              ) {
                slot.selectedSkillId = null;
              }
            }
          }
        }
        this.broadcastHostState();
        break;
      }
      case 'juggernaut_config:update': {
        const nextConfig = clampConfigToBalance({
          ...msg.config,
          startingHp: Math.max(100, Math.min(5000, Math.round(msg.config.startingHp || 5000))),
        });
        if (!room.juggernautConfigs) room.juggernautConfigs = {};
        room.juggernautConfigs[actor.id] = nextConfig;

        if (isPlayerJuggernaut(room, actor)) {
          if (room.phase === 'PREPARATION') {
            actor.maxHp = nextConfig.startingHp;
            actor.hp = nextConfig.startingHp;
            actor.staggerThreshold = Math.round(nextConfig.startingHp * 0.36);
          }
          actor.deck = createStarterDeckIds(nextConfig);
          actor.resistances = clampResistancesToBalance(nextConfig.playerResistances);
          actor.passives = structuredClone(nextConfig.passives ?? []);
          if (room.phase === 'PLANNING' && !actor.ready) {
            const allSkillIds = Object.keys(nextConfig.skills);
            const unlocked = allSkillIds.filter((id) =>
              isSkillAppearConditionMet(nextConfig.skills[id], actor, room.players, room.turn)
            );
            const eligibleIds = unlocked.length > 0 ? unlocked : allSkillIds;
            const eligibleSet = new Set(eligibleIds);
            const eligibleDeck = actor.deck.filter((id) => eligibleSet.has(id));
            actor.turnHand = buildTurnHand(eligibleIds, eligibleDeck);
            for (const slot of actor.slots) {
              if (
                slot.selectedSkillId &&
                (!nextConfig.skills[slot.selectedSkillId] || !eligibleSet.has(slot.selectedSkillId))
              ) {
                slot.selectedSkillId = null;
              }
            }
          }
        }
        this.broadcastHostState();
        break;
      }
      case 'player:update_sprite': {
        const target = room.players.find((p) => p.id === msg.playerId);
        if (!target) return;
        if (!room.normalSprites) room.normalSprites = {};
        room.normalSprites[target.id] = structuredClone(msg.sprite);
        if (!isPlayerJuggernaut(room, target) || !room.juggernautSprites?.[target.id]) {
          target.sprite = msg.sprite;
        }
        this.broadcastHostState();
        break;
      }
      case 'juggernaut_sprite:update': {
        const target = room.players.find((p) => p.id === msg.playerId);
        if (!target) return;
        if (!room.juggernautSprites) room.juggernautSprites = {};
        room.juggernautSprites[target.id] = structuredClone(msg.sprite);
        if (isPlayerJuggernaut(room, target)) {
          target.sprite = msg.sprite;
        }
        this.broadcastHostState();
        break;
      }
    }
  }

  private advanceAfterDraft(): void {
    const room = this.hostRoom;
    if (!room) return;

    const aliveCount = room.players.filter((p) => p.alive).length;
    if (aliveCount <= 1) {
      room.round += 1;
      room.turn = 1;
      resetPlayersForNewRound(room);
    } else {
      room.turn += 1;
    }
    room.phase = 'PLANNING';
    room.draftChoicesPicked = {};
    room.draftOptionsByPlayer = {};
    preparePlanningTurn(room);
    this.broadcastHostState();
  }

  private finishCombatTransition(resolution: CombatResolutionPacket): void {
    if (this.destroyed || !this.hostRoom || this.hostRoom.phase !== 'COMBAT') {
      return;
    }
    const currentRoom = this.hostRoom;
    this.activeResolution = null;
    this.combatSkipVotes.clear();

    if (resolution.nextPhase === 'VICTORY') {
      currentRoom.phase = 'VICTORY';
      if (isOneVsAllRoom(currentRoom)) {
        const winSide =
          resolution.winningSide ??
          (currentRoom.players.some((p) => isPlayerJuggernaut(currentRoom, p) && p.alive)
            ? 'juggernaut'
            : 'survivors');
        currentRoom.winningSide = winSide;
        currentRoom.matchRewardsByPlayer = calculateOneVsAllRewards(
          currentRoom,
          winSide
        );
      }
      this.broadcastHostState();
      return;
    }

    if (resolution.nextPhase === 'ROGUELIKE_DRAFT') {
      currentRoom.phase = 'ROGUELIKE_DRAFT';
      currentRoom.draftOptionsByPlayer = resolution.draftOptionsByPlayer;
      currentRoom.draftChoicesPicked = {};
      for (const p of currentRoom.players) {
        if (p.isBot) {
          const opts = currentRoom.draftOptionsByPlayer[p.id];
          if (opts?.skills?.[0]) {
            p.deck.push(opts.skills[0]);
          }
          if (opts?.upgrades?.[0] && SUPPLY_UPGRADES[opts.upgrades[0]]) {
            const upg = SUPPLY_UPGRADES[opts.upgrades[0]];
            p.upgrades.push(upg.id);
            if (upg.bonusMaxHp) {
              p.maxHp += upg.bonusMaxHp;
              p.hp = Math.min(p.maxHp, p.hp + upg.bonusMaxHp);
            }
          }
          currentRoom.draftChoicesPicked[p.id] = true;
        }
      }
      this.broadcastHostState();
      return;
    }

    currentRoom.turn += 1;
    currentRoom.phase = 'PLANNING';
    preparePlanningTurn(currentRoom);
    this.broadcastHostState();

    // If all human combatants have been eliminated (spectating bots finish the boss fight), auto-advance turn
    const aliveHumans = currentRoom.players.filter(
      (p) => !p.isBot && p.alive && p.connected
    );
    if (aliveHumans.length === 0) {
      setTimeout(() => {
        if (this.destroyed || !this.hostRoom || this.hostRoom.phase !== 'PLANNING') return;
        this.triggerCombatIfReady(true);
      }, 1100);
    }
  }

  private triggerCombatIfReady(allowAllBots = false): void {
    const room = this.hostRoom;
    if (!room || room.phase !== 'PLANNING') return;

    const connectedAliveHumans = room.players.filter(
      (p) => !p.isBot && p.alive && p.connected
    );
    if (connectedAliveHumans.length === 0 && !allowAllBots) return;

    const allReady = connectedAliveHumans.every((p) => p.ready);
    if (!allReady) return;

    // Ensure any disconnected human combatants still get AI-slotted fallback actions
    for (const p of room.players) {
      if (!p.isBot && p.alive && !p.connected && !p.ready) {
        assignBotTurnChoices(room, p.id);
      }
    }

    const resolution = resolveSimultaneousCombat(room);
    room.players = resolution.updatedPlayers;
    room.lastResolution = resolution;
    room.phase = 'COMBAT';
    this.activeResolution = resolution;
    this.combatSkipVotes.clear();

    this.broadcastHostCombatResolved(resolution);

    const playbackMs = estimateResolutionPlaybackMs(
      resolution,
      room.players,
      room.config,
      room.playerConfigs,
      room.juggernautConfigs
    );

    if (this.combatTimer) {
      clearTimeout(this.combatTimer);
    }

    this.combatTimer = setTimeout(() => {
      this.combatTimer = null;
      this.finishCombatTransition(resolution);
    }, playbackMs);
  }
}
