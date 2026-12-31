'use client';

import React, { useState } from 'react';
import { X, Car, Gauge, Sliders, Palette, Sparkles, Volume2, Share2, Check, Copy } from 'lucide-react';
import {
  BodyKitStyle,
  BurstChimePack,
  PaintFinish,
  RimStyle,
  SaveDataV1,
  SpoilerStyle,
  TireCompound,
  UpgradeLevels,
  VehicleCustomization,
  VfxTagPreset,
  WrapLayer,
} from '../core/types';
import {
  TIRE_COSTS,
  UPGRADE_COSTS,
  VEHICLE_CATALOG,
  computeEffectiveStats,
  createDefaultCustomization,
  decodeBuildCode,
  encodeBuildCode,
  getVehicleSpec,
  samplePowerCurve,
} from '../core/customize';
import { ThemeToggle } from './ThemeToggle';
import { TuningBench } from './TuningBench';
import { LiveryStudio } from './LiveryStudio';

type GarageTab = 'rides' | 'perf' | 'tuning' | 'body' | 'paint' | 'livery' | 'tags' | 'exhaust' | 'share';

let wrapLayerSeq = 1;

interface GarageProps {
  save: SaveDataV1;
  onUpdateSave: (next: SaveDataV1, rebuildMesh: boolean) => void;
  onPreviewRev: (exhaust: VehicleCustomization['exhaust']) => void;
  onClose: () => void;
}

export function Garage({ save, onUpdateSave, onPreviewRev, onClose }: GarageProps) {
  const [tab, setTab] = useState<GarageTab>('rides');
  const [buildInput, setBuildInput] = useState('');
  const [shareMsg, setShareMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [hoveredRideId, setHoveredRideId] = useState<string | null>(null);
  const [hoveredUpgrade, setHoveredUpgrade] = useState<Exclude<keyof UpgradeLevels, 'tires'> | null>(null);
  const [hoveredTires, setHoveredTires] = useState<TireCompound | null>(null);
  const [hoveredBodyKit, setHoveredBodyKit] = useState<BodyKitStyle | null>(null);
  const [showCurve, setShowCurve] = useState(false);

  const spec = getVehicleSpec(save.selectedVehicleId);
  const cust = save.customizations[spec.id] ?? createDefaultCustomization(spec);
  const stats = computeEffectiveStats(spec, cust);

  // Compute live A/B candidate stats when hovering another ride, upgrade, or tire compound
  const candidate = (() => {
    if (tab === 'rides' && hoveredRideId && hoveredRideId !== spec.id) {
      const cSpec = getVehicleSpec(hoveredRideId);
      const cCust = save.customizations[cSpec.id] ?? createDefaultCustomization(cSpec);
      return { label: cSpec.name, stats: computeEffectiveStats(cSpec, cCust) };
    }
    if (tab === 'perf' && hoveredUpgrade && cust.upgrades[hoveredUpgrade] < 4) {
      const nextCust: VehicleCustomization = {
        ...cust,
        upgrades: { ...cust.upgrades, [hoveredUpgrade]: cust.upgrades[hoveredUpgrade] + 1 },
      };
      return { label: `${hoveredUpgrade.toUpperCase()} LV${cust.upgrades[hoveredUpgrade] + 1}`, stats: computeEffectiveStats(spec, nextCust) };
    }
    if (tab === 'perf' && hoveredTires && hoveredTires !== cust.upgrades.tires) {
      const nextCust: VehicleCustomization = {
        ...cust,
        upgrades: { ...cust.upgrades, tires: hoveredTires },
      };
      return { label: hoveredTires === 'driftPro' ? 'DRIFT PRO' : hoveredTires.toUpperCase(), stats: computeEffectiveStats(spec, nextCust) };
    }
    if (tab === 'body' && hoveredBodyKit && hoveredBodyKit !== cust.bodyKit) {
      const nextCust: VehicleCustomization = { ...cust, bodyKit: hoveredBodyKit };
      return { label: `${hoveredBodyKit.toUpperCase()} KIT`, stats: computeEffectiveStats(spec, nextCust) };
    }
    return null;
  })();

  const statRows = [
    { key: 'topSpeed', label: 'SPD', cur: stats.topSpeedMps, next: candidate?.stats.topSpeedMps ?? stats.topSpeedMps, max: 115 },
    { key: 'accel', label: 'ACC', cur: stats.accel, next: candidate?.stats.accel ?? stats.accel, max: 30 },
    { key: 'handling', label: 'HND', cur: stats.handling, next: candidate?.stats.handling ?? stats.handling, max: 1.0 },
    { key: 'drift', label: 'DRF', cur: stats.driftFactor, next: candidate?.stats.driftFactor ?? stats.driftFactor, max: 1.0 },
    { key: 'brake', label: 'BRK', cur: stats.brake, next: candidate?.stats.brake ?? stats.brake, max: 45 },
    { key: 'durability', label: 'DUR', cur: stats.maxHp, next: candidate?.stats.maxHp ?? stats.maxHp, max: 185 },
  ];

  const patchCust = (patch: Partial<VehicleCustomization>, rebuild = true) => {
    const next: SaveDataV1 = {
      ...save,
      customizations: {
        ...save.customizations,
        [spec.id]: { ...cust, ...patch },
      },
    };
    onUpdateSave(next, rebuild);
  };

  const buyOrSelectRide = (id: string) => {
    const target = getVehicleSpec(id);
    if (save.ownedVehicleIds.includes(id)) {
      onUpdateSave({ ...save, selectedVehicleId: id }, true);
      return;
    }
    if (save.bankedCash < target.basePrice) return;
    onUpdateSave(
      {
        ...save,
        bankedCash: save.bankedCash - target.basePrice,
        ownedVehicleIds: [...save.ownedVehicleIds, id],
        selectedVehicleId: id,
        customizations: {
          ...save.customizations,
          [id]: save.customizations[id] ?? createDefaultCustomization(target),
        },
      },
      true
    );
  };

  const buyUpgrade = (key: Exclude<keyof UpgradeLevels, 'tires'>) => {
    const cur = cust.upgrades[key];
    if (cur >= 4) return;
    const cost = UPGRADE_COSTS[cur + 1];
    if (save.bankedCash < cost) return;
    onUpdateSave(
      {
        ...save,
        bankedCash: save.bankedCash - cost,
        customizations: {
          ...save.customizations,
          [spec.id]: {
            ...cust,
            upgrades: { ...cust.upgrades, [key]: cur + 1 },
          },
        },
      },
      false
    );
  };

  const selectTires = (tires: TireCompound) => {
    if (cust.upgrades.tires === tires) return;
    const cost = TIRE_COSTS[tires];
    if (tires !== 'street' && save.bankedCash < cost) return;
    onUpdateSave(
      {
        ...save,
        bankedCash: save.bankedCash - (tires === 'street' ? 0 : cost),
        customizations: {
          ...save.customizations,
          [spec.id]: {
            ...cust,
            upgrades: { ...cust.upgrades, tires },
          },
        },
      },
      false
    );
  };

  const addWrapLayer = (shape: WrapLayer['shape']) => {
    const layer: WrapLayer = {
      id: `w_${wrapLayerSeq++}`,
      shape,
      x: 0.5,
      y: 0.5,
      scale: 0.8,
      rotation: shape === 'slash' ? -18 : 0,
      color: cust.accentColor,
      opacity: 0.9,
    };
    patchCust({ wraps: [...cust.wraps.slice(-7), layer] }, true);
  };

  const tabs: Array<{ id: GarageTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'rides', label: 'Rides', icon: Car },
    { id: 'perf', label: 'Performance', icon: Gauge },
    { id: 'tuning', label: 'Tuning', icon: Sliders },
    { id: 'body', label: 'Body & Stance', icon: Sliders },
    { id: 'paint', label: 'Paint & Wrap', icon: Palette },
    { id: 'livery', label: 'Livery Studio', icon: Palette },
    { id: 'tags', label: 'Tags & Audio', icon: Sparkles },
    { id: 'exhaust', label: 'Exhaust', icon: Volume2 },
    { id: 'share', label: 'Share', icon: Share2 },
  ];

  const shareCode = encodeBuildCode(spec.id, cust);

  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between p-4">
      {/* Top Bar leaving center 3D turntable completely open */}
      <div className="flex items-start justify-between pointer-events-auto">
        <div className="hud-panel px-4 py-2.5 min-w-[260px]">
          <div className="font-display italic text-xl uppercase text-white leading-none">
            {spec.brand} {spec.name}
          </div>
          <div className="font-telemetry text-xs text-slate-300 mt-1">
            CLASS{' '}
            <span className="text-[#f5d000] font-bold">
              {stats.tier} {stats.pi}
              {candidate && candidate.stats.pi !== stats.pi && (
                <span className={candidate.stats.pi > stats.pi ? 'text-[#10b981] ml-1' : 'text-[#ff1f5a] ml-1'}>
                  ({candidate.stats.pi > stats.pi ? '+' : ''}{candidate.stats.pi - stats.pi})
                </span>
              )}
            </span>{' '}
            · {spec.drivetrain} · BANK{' '}
            <span className="text-[#10b981] font-bold">${save.bankedCash.toLocaleString()}</span>
          </div>
          <div className="mt-2 space-y-1">
            {statRows.map((row) => {
              const curPct = Math.max(4, Math.min(100, (row.cur / row.max) * 100));
              const nextPct = Math.max(4, Math.min(100, (row.next / row.max) * 100));
              const diff = row.next - row.cur;
              const isGain = diff > 0.005;
              const isLoss = diff < -0.005;
              return (
                <div key={row.key} className="flex items-center gap-2 text-[9px] font-telemetry">
                  <span className="w-7 text-slate-400">{row.label}</span>
                  <div className="relative flex-1 h-1.5 bg-white/10 overflow-hidden">
                    <div
                      className="absolute inset-y-0 left-0 bg-white/85"
                      style={{ width: `${Math.min(curPct, nextPct)}%` }}
                    />
                    {isGain && (
                      <div
                        className="absolute inset-y-0 bg-[#10b981]"
                        style={{ left: `${curPct}%`, width: `${nextPct - curPct}%` }}
                      />
                    )}
                    {isLoss && (
                      <div
                        className="absolute inset-y-0 bg-[#ff1f5a]"
                        style={{ left: `${nextPct}%`, width: `${curPct - nextPct}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
            {candidate && (
              <div className="text-[9px] font-telemetry text-[#00f0ff] uppercase pt-0.5">
                Comparing vs {candidate.label}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ThemeToggle />
          <button
            type="button"
            onClick={onClose}
            className="skew-accent bg-[#f5d000] hover:bg-[#ffe135] text-[#0c0e12] font-display text-sm uppercase px-5 py-2.5 cursor-pointer"
          >
            <span className="unskew-text inline-flex items-center gap-1.5">
              <X className="w-4 h-4" /> Back to Streets
            </span>
          </button>
        </div>
      </div>

      {/* Unified Bottom Dock for Garage controls (zero viewport occlusion!) */}
      <div className="hud-panel pointer-events-auto w-full max-w-[1040px] mx-auto p-3">
        {/* Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-2 mb-3 border-b border-white/10 sl-scroll">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 text-xs font-display uppercase whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active ? 'bg-[#f5d000] text-[#0c0e12]' : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab body */}
        <div className="max-h-[210px] overflow-y-auto sl-scroll pr-1">
          {tab === 'rides' && (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
              {VEHICLE_CATALOG.map((v) => {
                const owned = save.ownedVehicleIds.includes(v.id);
                const selected = save.selectedVehicleId === v.id;
                const vaulted = (save.extractedHotRides ?? []).includes(v.id);
                const canAfford = save.bankedCash >= v.basePrice;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => buyOrSelectRide(v.id)}
                    onMouseEnter={() => setHoveredRideId(v.id)}
                    onMouseLeave={() => setHoveredRideId(null)}
                    className={`text-left p-2.5 border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#f5d000] bg-[#f5d000]/15'
                        : 'border-white/12 bg-black/40 hover:border-white/35'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-telemetry">
                      <span className="text-slate-400">{v.brand}</span>
                      <span className={vaulted ? 'text-[#f5d000] font-bold' : v.isBike ? 'text-[#10b981]' : v.isHotRide ? 'text-[#00f0ff]' : 'text-slate-400'}>
                        {vaulted ? 'VAULTED' : v.isBike ? 'BIKE' : v.isHotRide ? 'HOT RIDE' : v.drivetrain}
                      </span>
                    </div>
                    <div className="font-display text-xs text-white truncate mt-0.5">{v.name}</div>
                    <div className="font-telemetry text-[11px] mt-1 font-bold">
                      {selected ? (
                        <span className="text-[#f5d000]">EQUIPPED</span>
                      ) : owned ? (
                        <span className="text-[#10b981]">SELECT</span>
                      ) : (
                        <span className={canAfford ? 'text-white' : 'text-slate-500'}>
                          ${v.basePrice.toLocaleString()}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'perf' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="grid grid-cols-2 gap-2">
                {(['engine', 'turbo', 'exhaust', 'ecu', 'suspension', 'brakes', 'drivetrain'] as const).map((key) => {
                  const lv = cust.upgrades[key];
                  const nextCost = lv < 4 ? UPGRADE_COSTS[lv + 1] : 0;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => buyUpgrade(key)}
                      onMouseEnter={() => setHoveredUpgrade(key)}
                      onMouseLeave={() => setHoveredUpgrade(null)}
                      disabled={lv >= 4 || save.bankedCash < nextCost}
                      className="flex items-center justify-between px-2.5 py-2 bg-black/45 border border-white/12 hover:border-[#f5d000] disabled:opacity-50 cursor-pointer text-left"
                    >
                      <div>
                        <div className="font-display text-[11px] uppercase text-white">{key}</div>
                        <div className="font-telemetry text-[10px] text-[#f5d000]">LV {lv}/4</div>
                      </div>
                      <div className="font-telemetry text-[11px] text-[#10b981]">
                        {lv >= 4 ? 'MAX' : `$${(nextCost / 1000).toFixed(0)}k`}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-3">
                <div>
                  <div className="flex justify-between text-xs font-telemetry mb-1">
                    <span className="text-[#00f0ff]">GRIP</span>
                    <span className="text-white">HANDLING BIAS {cust.driftBias}%</span>
                    <span className="text-[#ff2e93]">DRIFT</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={cust.driftBias}
                    onChange={(e) => patchCust({ driftBias: Number(e.target.value) }, false)}
                    className="sl-slider w-full"
                    aria-label="Grip to Drift Slider"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] font-telemetry text-slate-300 mb-1.5">
                    <span>TIRE COMPOUND</span>
                    <button
                      type="button"
                      onClick={() => setShowCurve((v) => !v)}
                      className="text-[10px] font-display uppercase px-2 py-0.5 border border-[#00f0ff]/60 text-[#00f0ff] hover:bg-[#00f0ff] hover:text-[#0c0e12] cursor-pointer"
                    >
                      {showCurve ? 'Hide Curve' : 'Power Curve'}
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['street', 'grip', 'driftPro'] as TireCompound[]).map((tr) => {
                      const active = cust.upgrades.tires === tr;
                      return (
                        <button
                          key={tr}
                          type="button"
                          onClick={() => selectTires(tr)}
                          onMouseEnter={() => setHoveredTires(tr)}
                          onMouseLeave={() => setHoveredTires(null)}
                          className={`py-2 text-xs font-display uppercase border cursor-pointer ${
                            active
                              ? 'border-[#f5d000] bg-[#f5d000] text-[#0c0e12]'
                              : 'border-white/15 bg-black/40 text-white hover:border-white/40'
                          }`}
                        >
                          {tr === 'driftPro' ? 'Drift Pro' : tr}
                          {!active && TIRE_COSTS[tr] > 0 && (
                            <span className="block text-[9px] font-telemetry text-slate-300">
                              ${TIRE_COSTS[tr].toLocaleString()}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {showCurve && (() => {
                  const basePts = samplePowerCurve(spec, cust, 16);
                  const maxVal = Math.max(
                    ...basePts.map((p) => Math.max(p.power, p.torque)),
                    100
                  );
                  const peakHp = Math.max(...basePts.map((p) => p.power));
                  const peakTq = Math.max(...basePts.map((p) => p.torque));
                  const W = 280;
                  const H = 64;
                  const toPath = (key: 'power' | 'torque', pts: typeof basePts) =>
                    pts
                      .map((p, idx) => {
                        const x = (idx / (pts.length - 1)) * W;
                        const y = H - 6 - (p[key] / maxVal) * (H - 12);
                        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ');
                  return (
                    <div className="bg-black/55 border border-white/12 p-2">
                      <div className="flex items-center justify-between text-[9px] font-telemetry mb-1">
                        <span className="text-[#f5d000]">PWR {peakHp} HP</span>
                        <span className="text-[#00f0ff]">TRQ {peakTq} NM</span>
                        <span className="text-slate-400">1.5k–REDLINE</span>
                      </div>
                      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-14 overflow-visible" role="img" aria-label="Power and torque curve">
                        <path d={toPath('torque', basePts)} fill="none" stroke="#00f0ff" strokeWidth="1.8" opacity="0.88" />
                        <path d={toPath('power', basePts)} fill="none" stroke="#f5d000" strokeWidth="2.1" />
                      </svg>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {tab === 'body' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="space-y-2">
                <div className="font-telemetry text-slate-300">BODY KIT</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['stock', 'street', 'widebody', 'track'] as BodyKitStyle[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => patchCust({ bodyKit: k })}
                      onMouseEnter={() => setHoveredBodyKit(k)}
                      onMouseLeave={() => setHoveredBodyKit(null)}
                      className={`py-1.5 font-display uppercase border cursor-pointer ${
                        cust.bodyKit === k ? 'bg-[#f5d000] text-[#0c0e12] border-[#f5d000]' : 'border-white/15 text-white'
                      }`}
                    >
                      {k}
                    </button>
                  ))}
                </div>
                <div className="font-telemetry text-slate-300 pt-1">SPOILER</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['none', 'lip', 'ducktail', 'gt', 'swan'] as SpoilerStyle[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => patchCust({ spoiler: s })}
                      className={`py-1.5 font-display uppercase border cursor-pointer ${
                        cust.spoiler === s ? 'bg-[#00f0ff] text-[#0c0e12] border-[#00f0ff]' : 'border-white/15 text-white'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-telemetry text-slate-300">RIDE HEIGHT ({cust.rideHeight.toFixed(2)}m)</div>
                <input
                  type="range"
                  min={-0.08}
                  max={0.06}
                  step={0.01}
                  value={cust.rideHeight}
                  onChange={(e) => patchCust({ rideHeight: Number(e.target.value) })}
                  className="sl-slider w-full"
                />
                <div className="font-telemetry text-slate-300">WHEEL CAMBER ({cust.camber}°)</div>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={1}
                  value={cust.camber}
                  onChange={(e) => patchCust({ camber: Number(e.target.value) })}
                  className="sl-slider w-full"
                />
                <div className="font-telemetry text-slate-300">LICENSE PLATE</div>
                <input
                  type="text"
                  maxLength={8}
                  value={cust.plateText}
                  onChange={(e) => patchCust({ plateText: e.target.value.toUpperCase() })}
                  className="w-full bg-black/60 border border-white/20 px-2.5 py-1.5 font-telemetry text-white uppercase"
                />
              </div>

              <div className="space-y-2">
                <div className="font-telemetry text-slate-300">RIMS & GLOW</div>
                <div className="grid grid-cols-3 gap-1">
                  {(['split5', 'mesh', 'turbofan', 'deepdish', 'aero'] as RimStyle[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => patchCust({ rimStyle: r })}
                      className={`py-1 text-[10px] font-display uppercase border cursor-pointer ${
                        cust.rimStyle === r ? 'bg-[#f5d000] text-[#0c0e12]' : 'border-white/15 text-white'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <label className="flex items-center gap-1.5 font-telemetry">
                    <input type="color" value={cust.rimColor} onChange={(e) => patchCust({ rimColor: e.target.value })} />
                    RIM
                  </label>
                  <label className="flex items-center gap-1.5 font-telemetry">
                    <input type="color" value={cust.caliperColor} onChange={(e) => patchCust({ caliperColor: e.target.value })} />
                    CALIPER
                  </label>
                  <label className="flex items-center gap-1.5 font-telemetry">
                    <input
                      type="checkbox"
                      checked={cust.underglowEnabled}
                      onChange={(e) => patchCust({ underglowEnabled: e.target.checked })}
                    />
                    GLOW
                  </label>
                  <input type="color" value={cust.underglowColor} onChange={(e) => patchCust({ underglowColor: e.target.value })} />
                </div>
              </div>
            </div>
          )}

          {tab === 'paint' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2.5">
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1.5 font-telemetry">
                    <input type="color" value={cust.primaryColor} onChange={(e) => patchCust({ primaryColor: e.target.value })} />
                    PRIMARY
                  </label>
                  <label className="flex items-center gap-1.5 font-telemetry">
                    <input type="color" value={cust.accentColor} onChange={(e) => patchCust({ accentColor: e.target.value })} />
                    ACCENT
                  </label>
                  <label className="flex items-center gap-1.5 font-telemetry">
                    <input type="color" value={cust.secondaryColor} onChange={(e) => patchCust({ secondaryColor: e.target.value })} />
                    TRIM
                  </label>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {(['gloss', 'matte', 'pearl', 'colorShift', 'chrome'] as PaintFinish[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => patchCust({ finish: f })}
                      className={`py-1.5 text-[10px] font-display uppercase border cursor-pointer ${
                        cust.finish === f ? 'bg-[#f5d000] text-[#0c0e12] border-[#f5d000]' : 'border-white/15 text-white'
                      }`}
                    >
                      {f === 'colorShift' ? 'Shift' : f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-telemetry text-slate-300">WRAP STAMPER ({cust.wraps.length} LAYERS)</span>
                  <button
                    type="button"
                    onClick={() => patchCust({ wraps: [] })}
                    className="text-[10px] font-telemetry text-[#ff1f5a] cursor-pointer"
                  >
                    CLEAR ALL
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['stripe', 'slash', 'chevron', 'bolt', 'block', 'circle', 'checkers'] as WrapLayer['shape'][]).map(
                    (sh) => (
                      <button
                        key={sh}
                        type="button"
                        onClick={() => addWrapLayer(sh)}
                        className="px-2.5 py-1 bg-[#1c2330] hover:bg-[#00f0ff] hover:text-black border border-white/15 font-display text-[10px] uppercase cursor-pointer"
                      >
                        + {sh}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'tags' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <div className="font-telemetry text-slate-300 mb-2">DRIVING EFFECTS / TAGS</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['kinetic', 'lightning', 'halftone', 'neonGraffiti', 'cloaked'] as VfxTagPreset[]).map((tp) => (
                    <button
                      key={tp}
                      type="button"
                      onClick={() => patchCust({ tagPreset: tp }, false)}
                      className={`py-2 font-display text-[11px] uppercase border cursor-pointer ${
                        cust.tagPreset === tp ? 'bg-[#ff2e93] text-white border-[#ff2e93]' : 'border-white/15 text-slate-200'
                      }`}
                    >
                      {tp === 'neonGraffiti' ? 'Graffiti' : tp}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="font-telemetry text-slate-300 mb-2">BURST CHIME SAMPLE PACK</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['arcade', 'phonk', 'synth', 'turbine'] as BurstChimePack[]).map((cp) => (
                    <button
                      key={cp}
                      type="button"
                      onClick={() => patchCust({ chimePack: cp }, false)}
                      className={`py-2 font-display text-[11px] uppercase border cursor-pointer ${
                        cust.chimePack === cp ? 'bg-[#00f0ff] text-[#0c0e12] border-[#00f0ff]' : 'border-white/15 text-slate-200'
                      }`}
                    >
                      {cp}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'exhaust' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center text-xs font-telemetry">
              <div className="space-y-2">
                {(['basePitch', 'harmonicRasp', 'overrunPop', 'turboFlutter'] as const).map((key) => (
                  <div key={key} className="flex items-center gap-3">
                    <span className="w-28 uppercase text-slate-300">{key.replace(/([A-Z])/g, ' $1')}</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={cust.exhaust[key]}
                      onChange={(e) =>
                        patchCust({ exhaust: { ...cust.exhaust, [key]: Number(e.target.value) } }, false)
                      }
                      className="sl-slider flex-1"
                    />
                  </div>
                ))}
              </div>
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => onPreviewRev(cust.exhaust)}
                  className="skew-accent bg-[#ff5f00] hover:bg-[#ff7a29] text-white font-display text-base uppercase px-8 py-4 cursor-pointer"
                >
                  <span className="unskew-text inline-flex items-center gap-2">
                    <Volume2 className="w-5 h-5" /> Rev Exhaust Note
                  </span>
                </button>
              </div>
            </div>
          )}

          {tab === 'tuning' && (
            <TuningBench
              spec={spec}
              customization={cust}
              onChange={(nextCust) => patchCust(nextCust, false)}
            />
          )}

          {tab === 'livery' && (
            <LiveryStudio
              customization={cust}
              onChange={(nextCust) => patchCust(nextCust, true)}
            />
          )}

          {tab === 'share' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-telemetry">
              <div className="space-y-2">
                <div className="text-slate-300">EXPORT BUILD CODE</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareCode}
                    className="flex-1 bg-black/60 border border-white/20 px-2.5 py-2 text-[11px] text-[#00f0ff]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      window.location.hash = `build=${encodeURIComponent(shareCode)}`;
                      if (navigator.clipboard?.writeText) {
                        navigator.clipboard
                          .writeText(shareCode)
                          .then(() => setShareMsg({ text: 'Copied & saved to URL hash!', tone: 'ok' }))
                          .catch(() => setShareMsg({ text: 'Saved to URL hash (clipboard blocked — copy manually)', tone: 'ok' }));
                      } else {
                        setShareMsg({ text: 'Saved to URL hash (copy code manually)', tone: 'ok' });
                      }
                    }}
                    className="px-3 bg-[#f5d000] text-[#0c0e12] font-display uppercase inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-slate-300">IMPORT BUILD CODE</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Paste SL1:... code"
                    value={buildInput}
                    onChange={(e) => setBuildInput(e.target.value)}
                    className="flex-1 bg-black/60 border border-white/20 px-2.5 py-2 text-[11px] text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const decoded = decodeBuildCode(buildInput);
                      if (!decoded) {
                        setShareMsg({ text: 'Invalid build code — expected SL1:...', tone: 'err' });
                        return;
                      }
                      onUpdateSave(
                        {
                          ...save,
                          selectedVehicleId: save.ownedVehicleIds.includes(decoded.vehicleId)
                            ? decoded.vehicleId
                            : save.selectedVehicleId,
                          customizations: {
                            ...save.customizations,
                            [decoded.vehicleId]: decoded.customization,
                          },
                        },
                        true
                      );
                      setShareMsg({ text: `Imported ${decoded.vehicleId} build!`, tone: 'ok' });
                    }}
                    className="px-3 bg-[#10b981] text-[#0c0e12] font-display uppercase inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" /> Apply
                  </button>
                </div>
                {shareMsg && (
                  <div className={shareMsg.tone === 'ok' ? 'text-[#10b981] font-bold' : 'text-[#ff1f5a] font-bold'}>
                    {shareMsg.text}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
