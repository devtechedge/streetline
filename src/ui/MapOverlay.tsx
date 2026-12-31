'use client';

import React, { useEffect, useState } from 'react';
import { X, Flag, Flame, Shield, Sun, Sunset, Moon, Zap, Trophy, CheckCircle2, Settings, RotateCcw, Gamepad2, Map as MapIcon, Star } from 'lucide-react';
import { GameModeId, GraphicsQuality, HotPursuitRole, RadioStationId, SaveDataV1, TimeOfDay, WeatherPreset } from '../core/types';
import { COP_XP_PER_RANK, RIVAL_SIDE_BETS, claimContract, claimSpeedPassTier, getCopRankFromXp, getSpeedPassReward, hasBeatenAllRivals, startNewSeason } from '../core/economy';
import { getCopRankPerks } from '../core/activities';
import { BayshoreWorld } from '../core/world';
import {
  GAMEPAD_ACTIONS,
  GamepadAction,
  GamepadBindings,
  MAX_GAMEPAD_BUTTON_INDEX,
  formatGamepadButton,
  loadGamepadBindings,
  resetGamepadBindings,
  saveGamepadBindings,
} from '../core/gamepad';
import { ThemeToggle } from './ThemeToggle';
import { WorldMapCanvas } from './WorldMapCanvas';

type MapTab = 'events' | 'world' | 'contracts' | 'pass' | 'settings';

interface MapOverlayProps {
  save: SaveDataV1;
  world?: BayshoreWorld | null;
  playerX?: number;
  playerZ?: number;
  playerHeading?: number;
  onFastTravel?: (x: number, z: number) => void;
  onLaunchMode: (
    mode: GameModeId,
    options?: {
      courseId?: string;
      sideBetRival?: string | null;
      sideBetAmount?: number;
      hotPursuitRole?: HotPursuitRole;
      isQualifier?: boolean;
      isGrand?: boolean;
    }
  ) => void;
  onUpdateSave: (next: SaveDataV1) => void;
  onResetSave: () => void;
  onGamepadBindingsChange?: (bindings: GamepadBindings) => void;
  onImportGhostCode?: (code: string) => boolean;
  onClose: () => void;
}

export function MapOverlay({
  save,
  world,
  playerX = 0,
  playerZ = 42,
  playerHeading = 0,
  onFastTravel,
  onLaunchMode,
  onUpdateSave,
  onResetSave,
  onGamepadBindingsChange,
  onImportGhostCode,
  onClose,
}: MapOverlayProps) {
  const [tab, setTab] = useState<MapTab>('events');
  const [selectedBet, setSelectedBet] = useState<string>('');
  const [hpRole, setHpRole] = useState<HotPursuitRole>(save.hotPursuitRole);
  const [padBindings, setPadBindings] = useState<GamepadBindings>(() => loadGamepadBindings());
  const [listeningAction, setListeningAction] = useState<GamepadAction | null>(null);
  const [listeningKey, setListeningKey] = useState<'shiftUpKey' | 'shiftDownKey' | null>(null);
  const [ghostInput, setGhostInput] = useState('');
  const [ghostMsg, setGhostMsg] = useState('');

  useEffect(() => {
    if (!listeningKey) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setListeningKey(null);
        return;
      }
      onUpdateSave({
        ...save,
        settings: { ...save.settings, [listeningKey]: e.code },
      });
      setListeningKey(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listeningKey, save, onUpdateSave]);

  useEffect(() => {
    if (listeningKey || listeningAction) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [listeningKey, listeningAction, onClose]);

  useEffect(() => {
    if (!listeningAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        setListeningAction(null);
      }
    };
    window.addEventListener('keydown', onKey);
    let rafId = 0;
    const poll = () => {
      const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads?.[0];
      if (pad) {
        const pressedIdx = pad.buttons.findIndex((btn) => btn?.pressed || (btn?.value ?? 0) > 0.65);
        if (pressedIdx >= 0 && pressedIdx <= MAX_GAMEPAD_BUTTON_INDEX) {
          const next = saveGamepadBindings({ ...padBindings, [listeningAction]: pressedIdx });
          setPadBindings(next);
          onGamepadBindingsChange?.(next);
          setListeningAction(null);
          return;
        }
      }
      rafId = window.requestAnimationFrame(poll);
    };
    rafId = window.requestAnimationFrame(poll);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.cancelAnimationFrame(rafId);
    };
  }, [listeningAction, padBindings, onGamepadBindingsChange]);

  const formatKeyCode = (code: string) =>
    code.startsWith('Key') ? code.slice(3) : code.replace('Bracket', '');

  const duplicateButtons = (() => {
    const counts = new Map<number, number>();
    for (const { id } of GAMEPAD_ACTIONS) {
      counts.set(padBindings[id], (counts.get(padBindings[id]) ?? 0) + 1);
    }
    const dups = new Set<number>();
    for (const [btn, count] of counts) {
      if (count > 1) dups.add(btn);
    }
    return dups;
  })();

  const activeBet = RIVAL_SIDE_BETS.find((b) => b.id === selectedBet);

  const events: Array<{
    mode: GameModeId;
    courseId?: string;
    title: string;
    district: string;
    reward: string;
    tag: string;
    accent: string;
  }> = [
    { mode: 'streetRace', courseId: 'street_circuit', title: 'Neon Loop Circuit', district: 'Downtown', reward: '$16k', tag: 'STREET', accent: '#f5d000' },
    { mode: 'streetRace', courseId: 'street_sprint', title: 'Bayshore Ring Sprint', district: 'Highway', reward: '$22k', tag: 'SPRINT', accent: '#f5d000' },
    { mode: 'takeover', courseId: 'takeover_docks', title: 'Harbor Takeover', district: 'Docks', reward: '$14k', tag: 'STUNT', accent: '#ff5f00' },
    { mode: 'dragRace', courseId: 'drag_quarter', title: 'Quarter-Mile Drag', district: 'Central Blvd', reward: '$15k', tag: 'VOL.7', accent: '#00f0ff' },
    { mode: 'dragRace', courseId: 'drag_half', title: 'Half-Mile Overdrive', district: 'Central Blvd', reward: '$24k', tag: 'VOL.7', accent: '#00f0ff' },
    { mode: 'driftPro', courseId: 'drift_hills', title: 'Touge Drift Pro', district: 'Hills', reward: '$18.5k', tag: 'VOL.7', accent: '#ff2e93' },
    { mode: 'linkup', courseId: 'linkup_chaos', title: 'Bayshore Linkup Riot', district: 'Docks', reward: '$28k', tag: 'CO-OP', accent: '#ff5f00' },
    { mode: 'hotPursuit', courseId: 'hot_pursuit', title: 'Hot Pursuit Run', district: 'Highway', reward: '$25k', tag: 'VOL.8', accent: '#38bdf8' },
    { mode: 'lockdown', title: 'Lockdown Extraction', district: 'All Bayshore', reward: 'HOT RIDE', tag: 'VOL.9', accent: '#ff1f5a' },
  ];

  const handleClaimContract = (id: string) => {
    const clone: SaveDataV1 = { ...save, contracts: save.contracts.map((c) => ({ ...c })) };
    if (claimContract(clone, id) > 0) onUpdateSave(clone);
  };

  const handleClaimTier = (tier: number) => {
    const clone: SaveDataV1 = { ...save, claimedPassTiers: [...save.claimedPassTiers] };
    if (claimSpeedPassTier(clone, tier) > 0) onUpdateSave(clone);
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4">
      <div className="hud-panel w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/12">
          <div>
            <h2 className="font-display italic text-2xl text-white uppercase leading-none">
              Bayshore Map & Events
            </h2>
            <div className="text-xs font-telemetry text-slate-300 mt-1">
              WEEK {save.weekNumber}/4 · DAY {save.weekDay}/7 ({save.weekDay === 7 ? 'QUALIFIER' : 'THE GRAND PREP'}) · BANK{' '}
              <span className="text-[#10b981] font-bold">${save.bankedCash.toLocaleString()}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Map"
              className="w-9 h-9 bg-white/10 hover:bg-[#f5d000] hover:text-[#0c0e12] flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1 px-3 sm:px-5 py-2 border-b border-white/10 bg-black/30">
          {[
            { id: 'events' as MapTab, label: '7 Modes & Races', shortLabel: 'Events', icon: Flag },
            ...(world ? [{ id: 'world' as MapTab, label: 'World Map', shortLabel: 'Map', icon: MapIcon }] : []),
            { id: 'contracts' as MapTab, label: 'Contracts', shortLabel: 'Contracts', icon: CheckCircle2 },
            { id: 'pass' as MapTab, label: `Speed Pass T${save.speedPassTier}`, shortLabel: `Pass T${save.speedPassTier}`, icon: Trophy },
            { id: 'settings' as MapTab, label: 'Settings', shortLabel: 'Settings', icon: Settings },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-display uppercase inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === t.id ? 'bg-[#f5d000] text-[#0c0e12]' : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">{t.shortLabel}</span>
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            );
          })}

          {/* Day / Sunset / Night Quick Switch */}
          <div className="ml-auto flex items-center gap-0.5 shrink-0">
            {([
              { id: 'day' as TimeOfDay, icon: Sun, label: 'Day' },
              { id: 'sunset' as TimeOfDay, icon: Sunset, label: 'Sunset' },
              { id: 'night' as TimeOfDay, icon: Moon, label: 'Night' },
            ]).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                aria-label={`Set time to ${label}`}
                onClick={() =>
                  onUpdateSave({
                    ...save,
                    settings: { ...save.settings, timeOfDay: id },
                  })
                }
                className={`w-8 h-8 flex items-center justify-center cursor-pointer ${
                  save.settings.timeOfDay === id ? 'bg-[#00f0ff] text-[#0c0e12]' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto sl-scroll flex-1">
          {tab === 'world' && world && (
            <WorldMapCanvas
              world={world}
              save={save}
              playerX={playerX}
              playerZ={playerZ}
              playerHeading={playerHeading}
              onFastTravel={(x, z) => {
                onFastTravel?.(x, z);
                onClose();
              }}
            />
          )}

          {tab === 'events' && (
            <div className="space-y-4">
              {/* Career Progress Strip: Cop Rank, Activity Stars & Extracted Hot Rides */}
              {(() => {
                const copRank = getCopRankFromXp(save.copRankXp);
                const copXpInto = (save.copRankXp ?? 0) % COP_XP_PER_RANK;
                const perks = getCopRankPerks(copRank);
                const starValues = Object.values(save.bestActivityStars ?? {});
                const totalStars = starValues.reduce((acc, v) => acc + Math.max(0, Math.min(3, v)), 0);
                const maxStars = world ? world.activities.filter((a) => a.kind === 'speedTrap' || a.kind === 'driftZone').length * 3 : 54;
                const vaulted = save.extractedHotRides?.length ?? 0;
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-telemetry">
                    <div className="bg-black/45 border border-[#00f0ff]/30 px-3 py-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[#00f0ff] font-display uppercase">Cop Rank {copRank}</span>
                        <span className="text-slate-400">{copXpInto}/{COP_XP_PER_RANK} XP</span>
                      </div>
                      <div className="h-1 bg-white/10 mt-1">
                        <div className="h-full bg-[#00f0ff]" style={{ width: `${(copXpInto / COP_XP_PER_RANK) * 100}%` }} />
                      </div>
                      <div className="text-[9px] text-[#10b981] mt-1">
                        {perks.badge}{perks.empCooldownMult < 1 ? ` · EMP -${Math.round((1 - perks.empCooldownMult) * 100)}% CD` : ''}
                      </div>
                    </div>
                    <div className="bg-black/45 border border-[#f5d000]/30 px-3 py-2 flex items-center justify-between">
                      <div>
                        <div className="text-[#f5d000] font-display uppercase flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 fill-[#f5d000]" /> Activity Stars
                        </div>
                        <div className="text-[9px] text-slate-400">Speed Traps & Drift Zones</div>
                      </div>
                      <span className="text-base font-bold text-white" data-testid="map-stars-count">
                        {totalStars}/{maxStars}
                      </span>
                    </div>
                    <div className="bg-black/45 border border-[#ff2e93]/30 px-3 py-2 flex items-center justify-between">
                      <div>
                        <div className="text-[#ff2e93] font-display uppercase">Vaulted Rides</div>
                        <div className="text-[9px] text-slate-400">Lockdown Extractions</div>
                      </div>
                      <span className="text-base font-bold text-white">{vaulted}</span>
                    </div>
                  </div>
                );
              })()}
              {/* Career Qualifier / Week 4 The Grand Finale Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-[#f5d000]/15 via-black/50 to-[#ff1f5a]/15 p-3 border border-[#f5d000]/35 text-xs font-telemetry">
                <div>
                  <div className="font-display text-sm uppercase text-[#f5d000]">
                    {save.grandWon
                      ? `Season ${save.seasonCount ?? 1} Champion · The Grand Won`
                      : save.weekNumber >= 4
                        ? `Week 4: The Grand · Stage ${(save.grandStage ?? 0) + 1}/3`
                        : `Week ${save.weekNumber} Qualifier · Day ${save.weekDay}/7`}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    {save.grandWon
                      ? `Qualifiers won: ${save.qualifiersWon} · ${hasBeatenAllRivals(save) ? 'All 5 Rivals Defeated' : 'Beat remaining rivals for rematches'}`
                      : save.weekNumber >= 4
                        ? 'Win 3 consecutive Grand stages for 2.2x payout & season crown.'
                        : '1.5x payout multi-rival showdown advances directly to next week.'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {save.grandWon ? (
                    <button
                      type="button"
                      onClick={() => {
                        const clone: SaveDataV1 = { ...save, contracts: save.contracts.map((c) => ({ ...c })) };
                        startNewSeason(clone);
                        onUpdateSave(clone);
                      }}
                      className="px-3 py-1.5 bg-[#f5d000] text-[#0c0e12] font-display uppercase text-xs cursor-pointer"
                    >
                      Start Season {(save.seasonCount ?? 1) + 1}
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="launch-qualifier"
                      onClick={() =>
                        onLaunchMode('streetRace', {
                          courseId: save.weekNumber >= 4 ? 'street_sprint' : 'street_circuit',
                          isQualifier: save.weekNumber < 4,
                          isGrand: save.weekNumber >= 4,
                        })
                      }
                      className="px-3.5 py-1.5 bg-[#f5d000] text-[#0c0e12] font-display uppercase text-xs cursor-pointer"
                    >
                      {save.weekNumber >= 4 ? `Play Grand Stage ${(save.grandStage ?? 0) + 1}` : 'Launch Qualifier'}
                    </button>
                  )}
                </div>
              </div>

              {/* Role & Side-Bet bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-black/40 p-3 border border-white/10 text-xs font-telemetry">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#00f0ff]" />
                  <span className="text-slate-300">HOT PURSUIT ROLE:</span>
                  {(['racer', 'cop'] as HotPursuitRole[]).map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setHpRole(role)}
                      className={`px-3 py-1 uppercase font-display cursor-pointer ${
                        hpRole === role ? 'bg-[#00f0ff] text-[#0c0e12]' : 'bg-white/10 text-white'
                      }`}
                    >
                      {role}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <Flame className="w-4 h-4 text-[#f5d000]" />
                  <span className="text-slate-300">SIDE-BET:</span>
                  <select
                    aria-label="Select rival side-bet"
                    value={selectedBet}
                    onChange={(e) => setSelectedBet(e.target.value)}
                    className="bg-[#12161d] border border-white/20 px-2 py-1 text-white max-w-[240px]"
                  >
                    <option value="">None</option>
                    {RIVAL_SIDE_BETS.map((b) => {
                      const cantAfford = save.bankedCash < b.wager;
                      const rec = save.rivalStats?.[b.name];
                      const recLabel = rec ? ` · ${rec.wins}W-${rec.losses}L` : '';
                      return (
                        <option key={b.id} value={b.id} disabled={cantAfford}>
                          {b.name} · {b.car} (${b.wager.toLocaleString()}){recLabel}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {events.map((ev) => (
                  <button
                    key={`${ev.mode}_${ev.courseId ?? 'x'}`}
                    type="button"
                    onClick={() =>
                      onLaunchMode(ev.mode, {
                        courseId: ev.courseId,
                        sideBetRival: ev.mode === 'streetRace' && activeBet ? activeBet.name : null,
                        sideBetAmount: ev.mode === 'streetRace' && activeBet ? activeBet.wager : 0,
                        hotPursuitRole: hpRole,
                      })
                    }
                    className="text-left p-3.5 bg-black/45 border border-white/14 hover:border-[#f5d000] transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center justify-between text-[10px] font-telemetry mb-1">
                      <span style={{ color: ev.accent }} className="font-bold">
                        {ev.tag}
                      </span>
                      <span className="text-slate-400">{ev.district}</span>
                    </div>
                    <div className="font-display text-base uppercase text-white group-hover:text-[#f5d000]">
                      {ev.title}
                    </div>
                    <div className="flex items-center justify-between mt-2 font-telemetry text-xs">
                      <span className="text-[#10b981] font-bold">{ev.reward}</span>
                      <span className="text-slate-300 inline-flex items-center gap-1">
                        <Zap className="w-3 h-3 text-[#f5d000]" /> Launch
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'contracts' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {save.contracts.map((c) => {
                const done = c.progress >= c.target;
                return (
                  <div key={c.id} className="p-3.5 bg-black/45 border border-white/12 flex flex-col justify-between gap-2">
                    <div>
                      <div className="flex justify-between items-baseline">
                        <span className="font-display text-sm uppercase text-white">{c.title}</span>
                        <span className="font-telemetry text-xs text-[#10b981]">
                          ${c.rewardCash.toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">{c.description}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-2 bg-white/10">
                        <div
                          className="h-full bg-[#f5d000]"
                          style={{ width: `${Math.min(100, (c.progress / c.target) * 100)}%` }}
                        />
                      </div>
                      <span className="font-telemetry text-[11px] text-white">
                        {c.progress}/{c.target}
                      </span>
                      {done && !c.claimed ? (
                        <button
                          type="button"
                          onClick={() => handleClaimContract(c.id)}
                          className="px-3 py-1 bg-[#10b981] text-[#0c0e12] font-display text-[10px] uppercase cursor-pointer"
                        >
                          Claim
                        </button>
                      ) : c.claimed ? (
                        <span className="font-telemetry text-[10px] text-slate-500">CLAIMED</span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'pass' && (
            <div>
              <div className="text-xs font-telemetry text-slate-300 mb-3">
                SPEED PASS TIER <span className="text-[#f5d000] font-bold">{save.speedPassTier}/30</span> · XP{' '}
                {save.speedPassXp.toLocaleString()}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                {Array.from({ length: 15 }, (_, idx) => idx + 1).map((tier) => {
                  const reward = getSpeedPassReward(tier);
                  const unlocked = save.speedPassTier >= tier;
                  const claimed = save.claimedPassTiers.includes(tier);
                  return (
                    <div
                      key={tier}
                      className={`p-2.5 border text-xs font-telemetry ${
                        unlocked ? 'border-[#f5d000]/70 bg-[#f5d000]/10' : 'border-white/10 bg-black/35 opacity-65'
                      }`}
                    >
                      <div className="font-display text-white">TIER {tier}</div>
                      <div className="text-[10px] text-slate-300 truncate">{reward.label}</div>
                      <div className="text-[#10b981] font-bold mt-1">${reward.cash.toLocaleString()}</div>
                      {unlocked && !claimed ? (
                        <button
                          type="button"
                          onClick={() => handleClaimTier(tier)}
                          className="w-full mt-1.5 py-1 bg-[#f5d000] text-[#0c0e12] font-display text-[10px] uppercase cursor-pointer"
                        >
                          Claim
                        </button>
                      ) : claimed ? (
                        <div className="text-[10px] text-slate-400 mt-1">CLAIMED</div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'settings' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs font-telemetry">
              <div className="space-y-3">
                <div>
                  <div className="text-slate-300 mb-1">GRAPHICS QUALITY</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['auto', 'low', 'medium', 'high'] as GraphicsQuality[]).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => onUpdateSave({ ...save, settings: { ...save.settings, graphics: g } })}
                        className={`py-2 uppercase font-display border cursor-pointer ${
                          save.settings.graphics === g ? 'bg-[#f5d000] text-[#0c0e12]' : 'border-white/15 text-white'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-slate-300 mb-1">SPEED UNIT</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['mph', 'kmh'] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => onUpdateSave({ ...save, settings: { ...save.settings, speedUnit: u } })}
                          className={`py-2 uppercase font-display border cursor-pointer ${
                            save.settings.speedUnit === u ? 'bg-[#00f0ff] text-[#0c0e12]' : 'border-white/15 text-white'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-300 mb-1">TRANSMISSION</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['auto', 'manual'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          data-testid={`transmission-${mode}`}
                          onClick={() =>
                            onUpdateSave({ ...save, settings: { ...save.settings, transmissionMode: mode } })
                          }
                          className={`py-2 uppercase font-display border cursor-pointer ${
                            save.settings.transmissionMode === mode
                              ? 'bg-[#f5d000] text-[#0c0e12]'
                              : 'border-white/15 text-white'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="remap-shiftUpKey"
                    onClick={() => setListeningKey(listeningKey === 'shiftUpKey' ? null : 'shiftUpKey')}
                    className={`flex items-center justify-between px-2.5 py-2 border cursor-pointer ${
                      listeningKey === 'shiftUpKey'
                        ? 'bg-[#f5d000] text-[#0c0e12] border-[#f5d000]'
                        : 'bg-black/45 border-white/15 text-white hover:border-[#f5d000]'
                    }`}
                  >
                    <span className="text-[10px]">SHIFT UP</span>
                    <span className="font-display text-xs">
                      {listeningKey === 'shiftUpKey' ? 'PRESS...' : formatKeyCode(save.settings.shiftUpKey)}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="remap-shiftDownKey"
                    onClick={() => setListeningKey(listeningKey === 'shiftDownKey' ? null : 'shiftDownKey')}
                    className={`flex items-center justify-between px-2.5 py-2 border cursor-pointer ${
                      listeningKey === 'shiftDownKey'
                        ? 'bg-[#f5d000] text-[#0c0e12] border-[#f5d000]'
                        : 'bg-black/45 border-white/15 text-white hover:border-[#f5d000]'
                    }`}
                  >
                    <span className="text-[10px]">SHIFT DOWN</span>
                    <span className="font-display text-xs">
                      {listeningKey === 'shiftDownKey' ? 'PRESS...' : formatKeyCode(save.settings.shiftDownKey)}
                    </span>
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    data-testid="toggle-fovPunch"
                    onClick={() =>
                      onUpdateSave({
                        ...save,
                        settings: { ...save.settings, fovPunch: !save.settings.fovPunch },
                      })
                    }
                    className={`py-2 px-1.5 text-[10px] font-display uppercase border cursor-pointer ${
                      save.settings.fovPunch ? 'bg-[#00f0ff] text-[#0c0e12] border-[#00f0ff]' : 'border-white/15 text-slate-300'
                    }`}
                  >
                    FOV Punch: {save.settings.fovPunch ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-bloom"
                    onClick={() =>
                      onUpdateSave({
                        ...save,
                        settings: { ...save.settings, bloomEnabled: !save.settings.bloomEnabled },
                      })
                    }
                    className={`py-2 px-1.5 text-[10px] font-display uppercase border cursor-pointer ${
                      save.settings.bloomEnabled ? 'bg-[#00f0ff] text-[#0c0e12] border-[#00f0ff]' : 'border-white/15 text-slate-300'
                    }`}
                  >
                    Bloom: {save.settings.bloomEnabled ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-shadows"
                    onClick={() =>
                      onUpdateSave({
                        ...save,
                        settings: {
                          ...save.settings,
                          shadowQuality: (save.settings.shadowQuality ?? '2048') === '2048' ? '1024' : '2048',
                        },
                      })
                    }
                    className={`py-2 px-1.5 text-[10px] font-display uppercase border cursor-pointer ${
                      (save.settings.shadowQuality ?? '2048') === '2048'
                        ? 'bg-[#00f0ff] text-[#0c0e12] border-[#00f0ff]'
                        : 'border-white/15 text-slate-300'
                    }`}
                  >
                    Shadows: {save.settings.shadowQuality ?? '2048'}
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-colorblind"
                    onClick={() =>
                      onUpdateSave({
                        ...save,
                        settings: { ...save.settings, colorblindSafe: !save.settings.colorblindSafe },
                      })
                    }
                    className={`py-2 px-1.5 text-[10px] font-display uppercase border cursor-pointer ${
                      save.settings.colorblindSafe ? 'bg-[#f5d000] text-[#0c0e12] border-[#f5d000]' : 'border-white/15 text-slate-300'
                    }`}
                  >
                    CB Safe: {save.settings.colorblindSafe ? 'On' : 'Off'}
                  </button>
                </div>
                <div>
                  <div className="text-slate-300 mb-1">WEATHER</div>
                  <div className="grid grid-cols-5 gap-1">
                    {([
                      { id: 'clear' as WeatherPreset, label: 'Clear' },
                      { id: 'overcast' as WeatherPreset, label: 'Cld' },
                      { id: 'rain' as WeatherPreset, label: 'Rain' },
                      { id: 'storm' as WeatherPreset, label: 'Storm' },
                      { id: 'auto' as WeatherPreset, label: 'Auto' },
                    ]).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        data-testid={`weather-preset-${w.id}`}
                        onClick={() =>
                          onUpdateSave({
                            ...save,
                            settings: { ...save.settings, weather: w.id },
                          })
                        }
                        className={`py-2 uppercase font-display text-[10px] border cursor-pointer ${
                          (save.settings.weather ?? 'clear') === w.id
                            ? 'bg-[#f5d000] text-[#0c0e12] border-[#f5d000]'
                            : 'border-white/15 text-white'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-slate-300 mb-1">RADIO STATION [N]</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {([
                      { id: 'synth' as RadioStationId, label: 'Synth' },
                      { id: 'phonk' as RadioStationId, label: 'Phonk' },
                      { id: 'breakbeat' as RadioStationId, label: 'Breaks' },
                      { id: 'off' as RadioStationId, label: 'Off' },
                    ]).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        data-testid={`radio-station-${st.id}`}
                        onClick={() =>
                          onUpdateSave({
                            ...save,
                            settings: { ...save.settings, radioStation: st.id },
                          })
                        }
                        className={`py-2 uppercase font-display text-[10px] border cursor-pointer ${
                          (save.settings.radioStation ?? 'synth') === st.id
                            ? 'bg-[#00f0ff] text-[#0c0e12] border-[#00f0ff]'
                            : 'border-white/15 text-white'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex justify-between mb-1">
                    <span>MASTER VOLUME</span>
                    <span>{Math.round(save.settings.masterVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={save.settings.masterVolume}
                    onChange={(e) =>
                      onUpdateSave({
                        ...save,
                        settings: { ...save.settings, masterVolume: Number(e.target.value) },
                      })
                    }
                    className="sl-slider w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span>MUSIC VOLUME</span>
                    <span>{Math.round(save.settings.musicVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={save.settings.musicVolume}
                    onChange={(e) =>
                      onUpdateSave({
                        ...save,
                        settings: { ...save.settings, musicVolume: Number(e.target.value) },
                      })
                    }
                    className="sl-slider w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span>SFX VOLUME</span>
                    <span>{Math.round((save.settings.sfxVolume ?? 0.85) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={save.settings.sfxVolume ?? 0.85}
                    data-testid="sfx-volume-slider"
                    aria-label="SFX Volume"
                    onChange={(e) =>
                      onUpdateSave({
                        ...save,
                        settings: { ...save.settings, sfxVolume: Number(e.target.value) },
                      })
                    }
                    className="sl-slider w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span>TOUCH STEER SENSITIVITY</span>
                    <span>{Math.round((save.settings.touchSensitivity ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.4}
                    step={0.05}
                    value={save.settings.touchSensitivity ?? 1}
                    aria-label="Touch Steering Sensitivity"
                    onChange={(e) =>
                      onUpdateSave({
                        ...save,
                        settings: { ...save.settings, touchSensitivity: Number(e.target.value) },
                      })
                    }
                    className="sl-slider w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span>CAMERA SHAKE</span>
                    <span>{Math.round((save.settings.shakeIntensity ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={save.settings.shakeIntensity ?? 1}
                    onChange={(e) =>
                      onUpdateSave({
                        ...save,
                        settings: { ...save.settings, shakeIntensity: Number(e.target.value) },
                      })
                    }
                    className="sl-slider w-full"
                    aria-label="Camera Shake Intensity"
                  />
                </div>
                {onImportGhostCode && (
                  <div>
                    <div className="text-slate-300 mb-1">GHOST CHALLENGE IMPORT (G1:...)</div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        data-testid="ghost-import-input"
                        value={ghostInput}
                        onChange={(e) => {
                          setGhostInput(e.target.value);
                          setGhostMsg('');
                        }}
                        placeholder="Paste G1:... code"
                        className="flex-1 bg-black/50 border border-white/20 px-2 py-1.5 text-[11px] text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const ok = onImportGhostCode(ghostInput);
                          setGhostMsg(ok ? 'Ghost loaded!' : 'Invalid G1: code');
                          if (ok) setGhostInput('');
                        }}
                        className="px-3 py-1.5 bg-[#00f0ff] text-[#0c0e12] font-display text-[10px] uppercase cursor-pointer"
                      >
                        Load
                      </button>
                    </div>
                    {ghostMsg && <div className="text-[10px] text-[#00f0ff] mt-1">{ghostMsg}</div>}
                  </div>
                )}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={onResetSave}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#ff1f5a]/25 border border-[#ff1f5a] text-[#ff1f5a] hover:bg-[#ff1f5a] hover:text-white font-display uppercase cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset Save Progress
                  </button>
                </div>
              </div>

              <div className="md:col-span-2 pt-3 border-t border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="inline-flex items-center gap-1.5 text-slate-300 font-display uppercase text-xs">
                    <Gamepad2 className="w-4 h-4 text-[#00f0ff]" /> Gamepad Button Remap
                    {duplicateButtons.size > 0 && (
                      <span className="ml-2 px-2 py-0.5 text-[9px] bg-[#ff5f00]/25 border border-[#ff5f00] text-[#ff9f50]">
                        Duplicate binding
                      </span>
                    )}
                    {listeningAction && (
                      <span className="ml-2 text-[10px] text-[#f5d000]">Press gamepad button (Esc to cancel)</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = resetGamepadBindings();
                      setPadBindings(next);
                      onGamepadBindingsChange?.(next);
                      setListeningAction(null);
                    }}
                    className="px-2.5 py-1 text-[10px] font-display uppercase border border-white/15 hover:bg-white/10 cursor-pointer"
                  >
                    Reset Defaults
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {GAMEPAD_ACTIONS.map(({ id, label }) => {
                    const isListening = listeningAction === id;
                    const isDup = duplicateButtons.has(padBindings[id]);
                    return (
                      <div
                        key={id}
                        className={`flex items-center justify-between gap-2 bg-black/45 border px-2.5 py-1.5 ${
                          isDup ? 'border-[#ff5f00]/80' : 'border-white/10'
                        }`}
                      >
                        <span className="text-[11px] truncate">{label}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            data-testid={`remap-${id}`}
                            onClick={() => setListeningAction(isListening ? null : id)}
                            className={`px-2 py-1 text-[10px] font-display uppercase border cursor-pointer ${
                              isListening
                                ? 'bg-[#f5d000] text-[#0c0e12] border-[#f5d000]'
                                : isDup
                                  ? 'bg-[#ff5f00]/20 text-[#ffb070] border-[#ff5f00]'
                                  : 'bg-black/60 text-[#00f0ff] border-white/15 hover:border-[#f5d000]'
                            }`}
                          >
                            {isListening ? 'Press btn...' : formatGamepadButton(padBindings[id])}
                          </button>
                          <button
                            type="button"
                            aria-label={`Cycle ${label} button`}
                            onClick={() => {
                              const nextIdx = (padBindings[id] + 1) % (MAX_GAMEPAD_BUTTON_INDEX + 1);
                              const next = saveGamepadBindings({ ...padBindings, [id]: nextIdx });
                              setPadBindings(next);
                              onGamepadBindingsChange?.(next);
                            }}
                            className="px-1.5 py-1 text-[10px] border border-white/15 hover:bg-white/10 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
