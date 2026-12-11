import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Crown,
  RotateCcw,
  Shield,
  Skull,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { RoomState } from '../shared/gameTypes.ts';
import { SUPPLY_UPGRADES, getPlayerConfig } from '../shared/gameConfig.ts';
import {
  calculateOneVsAllRewards,
  getExpForNextLevel,
  isOneVsAllRoom,
  isPlayerJuggernaut,
  loadFixerProgression,
  recordOneVsAllMatchReward,
  type FixerProgression,
} from '../shared/juggernautKit.ts';
import { SkillBillboard } from './SkillBillboard.tsx';

interface RoguelikeOverlayProps {
  room: RoomState;
  yourPlayerId: string;
  onDraftPick: (payload: { skillId?: string; upgradeId?: string }) => void;
  onRestartMatch: () => void;
  onReturnToLobby: () => void;
}

export function RoguelikeOverlay({
  room,
  yourPlayerId,
  onDraftPick,
  onRestartMatch,
  onReturnToLobby,
}: RoguelikeOverlayProps) {
  const me = room.players.find((p) => p.id === yourPlayerId);
  const isHost = Boolean(me?.isHost);
  const myConfig = getPlayerConfig(room, yourPlayerId);
  const myDraft = room.draftOptionsByPlayer[yourPlayerId];
  const alreadyPicked = Boolean(room.draftChoicesPicked[yourPlayerId]);

  const isOneVsAll = isOneVsAllRoom(room);
  const winningSide =
    room.winningSide ??
    (room.players.some((p) => isPlayerJuggernaut(room, p) && p.alive)
      ? 'juggernaut'
      : 'survivors');
  const rewardMap =
    room.phase === 'VICTORY' && isOneVsAll
      ? room.matchRewardsByPlayer ?? calculateOneVsAllRewards(room, winningSide)
      : null;

  const [progression, setProgression] = useState<FixerProgression>(() =>
    loadFixerProgression()
  );
  const [leveledUp, setLeveledUp] = useState(false);

  useEffect(() => {
    if (room.phase !== 'VICTORY' || !isOneVsAll || !rewardMap || !me) return;
    const myReward = rewardMap[me.id];
    if (!myReward) return;
    const matchKey = `${room.roomId}_t${room.turn}_j${room.juggernautId ?? 'none'}_${winningSide}_${myReward.damageDealt}`;
    const res = recordOneVsAllMatchReward(matchKey, myReward);
    setProgression(res.progression);
    if (res.leveledUp) {
      setLeveledUp(true);
    }
  }, [
    room.phase,
    isOneVsAll,
    rewardMap,
    me,
    room.roomId,
    room.turn,
    room.juggernautId,
    winningSide,
  ]);

  if (room.phase === 'ROGUELIKE_DRAFT') {
    return (
      <div className="rounded bg-[#16080b] p-2.5 sm:p-4 space-y-2.5 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base sm:text-xl font-semibold text-[#facc15]">
              Roguelike Supply Draft
            </h2>
            <p className="text-[11px] sm:text-xs text-[#cbb5a2] mt-0.5">
              Pick 1 skill or 1 combat upgrade before the next turn.
            </p>
          </div>
          {alreadyPicked && (
            <div className="inline-flex items-center gap-1.5 text-xs text-[#facc15] font-medium">
              <Check className="w-4 h-4" />
              Locked — Waiting
            </div>
          )}
        </div>

        {!alreadyPicked && myDraft ? (
          <div className="space-y-2.5 sm:space-y-4">
            <div>
              <h3 className="text-[11px] sm:text-xs font-semibold text-[#cbb5a2] mb-1.5 sm:mb-2">
                Draft a Skill into Your Deck
              </h3>
              <div className="flex gap-2 overflow-x-auto pb-0.5 md:grid md:grid-cols-3 md:gap-3 md:overflow-visible md:pb-0">
                {myDraft.skills.map((skillId) => {
                  const skill = myConfig.skills[skillId];
                  if (!skill) return null;
                  return (
                    <button
                      key={skillId}
                      type="button"
                      onClick={() => onDraftPick({ skillId })}
                      className="w-[210px] shrink-0 md:w-auto md:shrink text-left p-1.5 sm:p-2 rounded bg-[#220b0f] hover:bg-[#311016] transition-colors"
                    >
                      <SkillBillboard
                        skill={skill}
                        style={myConfig.billboardStyle}
                        dense={true}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="text-[11px] sm:text-xs font-semibold text-[#cbb5a2] mb-1.5 sm:mb-2">
                Or Claim a Combat Upgrade
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-3">
                {myDraft.upgrades.map((upgradeId) => {
                  const upg = SUPPLY_UPGRADES[upgradeId];
                  if (!upg) return null;
                  return (
                    <button
                      key={upgradeId}
                      type="button"
                      onClick={() => onDraftPick({ upgradeId })}
                      className="text-left p-2.5 sm:p-3 rounded bg-[#220b0f] hover:bg-[#311016] transition-colors flex items-start gap-2"
                    >
                      <Sparkles className="w-4 h-4 text-[#facc15] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-[#facc15]">
                          {upg.name}
                        </div>
                        <div className="text-[11px] text-[#cbb5a2] mt-0.5">
                          {upg.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="text-xs sm:text-sm text-[#e8d9cb] py-4 sm:py-6 text-center">
            {me?.alive
              ? 'Your selection has been recorded. Waiting for remaining combatants...'
              : 'You were defeated this round; advancing once survivors finish drafting...'}
          </div>
        )}
      </div>
    );
  }

  if (room.phase === 'VICTORY' && isOneVsAll && rewardMap) {
    const juggernaut = room.players.find((p) => isPlayerJuggernaut(room, p));
    const rewardsList = Object.values(rewardMap).sort((a, b) => {
      if (a.won !== b.won) return a.won ? -1 : 1;
      if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
      return b.kills - a.kills;
    });
    const myReward = me ? rewardMap[me.id] : undefined;
    const isJuggernautWin = winningSide === 'juggernaut';
    const nextLvlExp = getExpForNextLevel(progression.level);

    return (
      <div className="rounded bg-[#16080b] border border-[#3b151a] p-4 sm:p-6 text-center space-y-4">
        <div
          className={`inline-flex items-center justify-center w-12 h-12 rounded-full ${
            isJuggernautWin
              ? 'bg-[#7f1d1d] text-[#facc15] ring-2 ring-[#facc15]/60'
              : 'bg-[#064e3b] text-[#6ee7b7] ring-2 ring-[#34d399]/60'
          }`}
        >
          {isJuggernautWin ? (
            <Crown className="w-6 h-6" />
          ) : (
            <Shield className="w-6 h-6" />
          )}
        </div>

        <div className="space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#cbb5a2]">
            ONE VS ALL · MATCH CONCLUDED (TURN {room.turn})
          </div>
          <h2
            className={`font-display text-xl sm:text-3xl font-bold ${
              isJuggernautWin ? 'text-[#f87171]' : 'text-[#6ee7b7]'
            }`}
          >
            {isJuggernautWin ? 'JUGGERNAUT VICTORY' : 'SURVIVOR VICTORY'}
          </h2>
          <p className="text-xs sm:text-sm text-[#e8d9cb]">
            {isJuggernautWin
              ? `${juggernaut?.name ?? 'The Juggernaut'} eliminated every Survivor in the arena.`
              : `The Survivors cooperated and felled ${juggernaut?.name ?? 'the Juggernaut'}!`}
          </p>
        </div>

        {myReward && (
          <div
            className={`max-w-2xl mx-auto rounded px-3.5 py-2.5 border flex flex-wrap items-center justify-between gap-2 text-left ${
              myReward.won
                ? 'bg-[#08241b]/80 border-[#34d399]/50'
                : 'bg-[#2a0c12]/80 border-[#f87171]/40'
            }`}
          >
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#facc15]">
                Your Outcome: {myReward.won ? 'VICTORY' : 'DEFEAT'} ·{' '}
                {myReward.role === 'juggernaut' ? 'Juggernaut' : 'Survivor'}
              </div>
              <div className="text-xs text-[#f5ebd6] font-mono-tabular mt-0.5">
                +{myReward.expGained} EXP · +{myReward.lunacyGained} Lunacy ·{' '}
                {myReward.titleBadge}
              </div>
            </div>
            <div className="text-right font-mono-tabular">
              <div className="text-xs font-bold text-[#fef08a]">
                Fixer Lv.{progression.level}
                {leveledUp ? ' (LEVEL UP!)' : ''}
              </div>
              <div className="text-[10px] text-[#cbb5a2]">
                {progression.exp}/{nextLvlExp} EXP · {progression.lunacy} Total Lunacy
              </div>
            </div>
          </div>
        )}

        <div className="max-w-3xl mx-auto grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
          {rewardsList.map((r) => {
            const isMe = r.playerId === yourPlayerId;
            return (
              <div
                key={r.playerId}
                className={`px-3 py-2 rounded border flex items-center justify-between gap-2 ${
                  isMe
                    ? 'bg-[#2a1016] border-[#eab308]/60'
                    : 'bg-[#220b0f] border-[#321218]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase inline-flex items-center gap-1 ${
                        r.role === 'juggernaut'
                          ? 'bg-[#991b1b] text-[#fef08a]'
                          : 'bg-[#064e3b] text-[#a7f3d0]'
                      }`}
                    >
                      {r.role === 'juggernaut' ? (
                        <Crown className="w-2.5 h-2.5" />
                      ) : (
                        <Shield className="w-2.5 h-2.5" />
                      )}
                      {r.role}
                    </span>
                    <span className="text-xs font-semibold text-[#f5ebd6] truncate">
                      {r.playerName}
                      {isMe ? ' (You)' : ''}
                    </span>
                    {!r.survived && (
                      <span className="text-[10px] text-[#fca5a5] inline-flex items-center gap-0.5">
                        <Skull className="w-2.5 h-2.5" /> KO
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#cbb5a2] font-mono-tabular mt-0.5">
                    {r.kills} KOs · {r.damageDealt} Damage · {r.titleBadge}
                  </div>
                </div>
                <div className="text-right font-mono-tabular shrink-0">
                  <div className="text-xs font-bold text-[#facc15]">
                    +{r.expGained} EXP
                  </div>
                  <div className="text-[10px] text-[#d8b4fe]">
                    +{r.lunacyGained} Lunacy
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {isHost ? (
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onReturnToLobby}
              className="min-h-[40px] sm:min-h-[44px] px-5 py-2 rounded bg-[#290e13] hover:bg-[#3b141b] border border-[#eab308]/40 text-[#fef08a] font-semibold text-xs inline-flex items-center gap-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Return to Lobby
            </button>
            <button
              type="button"
              onClick={onRestartMatch}
              className="min-h-[40px] sm:min-h-[44px] px-5 py-2 rounded bg-[#eab308] hover:bg-[#facc15] text-[#080607] font-semibold text-xs inline-flex items-center gap-2"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {room.selectedJuggernautId
                ? 'Play Again'
                : 'Play Again (New Juggernaut)'}
            </button>
          </div>
        ) : (
          <div className="text-xs text-[#cbb5a2] pt-1">
            Waiting for Host to return everyone to Lobby or start another ONE VS ALL match...
          </div>
        )}
      </div>
    );
  }

  if (room.phase === 'VICTORY') {
    const sorted = [...room.players].sort(
      (a, b) => b.kills - a.kills || b.damageDealt - a.damageDealt
    );
    const champion = sorted[0];

    return (
      <div className="rounded bg-[#16080b] p-3.5 sm:p-5 text-center space-y-3 sm:space-y-4">
        <div className="inline-flex items-center justify-center w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-[#2a0e14] text-[#facc15]">
          <Trophy className="w-4 h-4 sm:w-5 sm:h-5" />
        </div>
        <div>
          <h2 className="font-display text-lg sm:text-2xl font-semibold text-[#facc15]">
            {champion ? `${champion.name} Claims the Arena` : 'Match Concluded'}
          </h2>
          <p className="text-[11px] sm:text-xs text-[#cbb5a2] mt-0.5">
            All {room.maxRounds} roguelike rounds have concluded.
          </p>
        </div>

        <div className="max-w-2xl mx-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2.5 text-left">
          {sorted.map((p, idx) => (
            <div
              key={p.id}
              className="px-2.5 py-1.5 sm:px-3 sm:py-2 rounded bg-[#220b0f] flex items-center justify-between"
            >
              <div>
                <div className="text-xs font-semibold text-[#f5ebd6]">
                  {idx + 1}. {p.name}
                </div>
                <div className="text-[10px] sm:text-[11px] text-[#cbb5a2] font-mono-tabular">
                  {p.kills} KOs · {p.damageDealt} Damage
                </div>
              </div>
              <span className="text-[11px] sm:text-xs font-mono-tabular text-[#facc15]">
                {p.upgrades.length} Upgrades
              </span>
            </div>
          ))}
        </div>

        {isHost && (
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onReturnToLobby}
              className="min-h-[40px] sm:min-h-[44px] px-5 py-2 rounded bg-[#290e13] hover:bg-[#3b141b] text-[#fef08a] font-semibold text-xs inline-flex items-center gap-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Return to Lobby
            </button>
            <button
              type="button"
              onClick={onRestartMatch}
              className="min-h-[40px] sm:min-h-[44px] px-5 py-2 rounded bg-[#eab308] hover:bg-[#facc15] text-[#080607] font-semibold text-xs inline-flex items-center gap-2"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Play Again
            </button>
          </div>
        )}
      </div>
    );
  }

  return null;
}
