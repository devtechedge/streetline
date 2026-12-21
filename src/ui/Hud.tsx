'use client';

import React, { useEffect, useRef } from 'react';
import {
  Camera,
  EyeOff,
  Eye,
  Map as MapIcon,
  Pause,
  Volume2,
  VolumeX,
  RotateCcw,
  Shield,
  Zap,
  Crosshair,
  Flame,
} from 'lucide-react';
import { HudSnapshot, InputState } from '../core/types';
import { BayshoreWorld } from '../core/world';

interface HudProps {
  hud: HudSnapshot;
  world: BayshoreWorld;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onToggleCloaked: () => void;
  onToggleSpeedUnit: () => void;
  onOpenMap: () => void;
  onTogglePause: () => void;
  onResetCar: () => void;
  onOpenGarage: () => void;
  onTouchInput: (patch: Partial<InputState>) => void;
}

export function Hud({
  hud,
  world,
  onToggleMute,
  onCycleCamera,
  onToggleCloaked,
  onToggleSpeedUnit,
  onOpenMap,
  onTogglePause,
  onResetCar,
  onOpenGarage,
  onTouchInput,
}: HudProps) {
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Draw tactical minimap on canvas (roads, cops + vision cones, rivals, lockups, truck, EMP zone)
  useEffect(() => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const scale = 0.125;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(10, 13, 18, 0.88)';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2, h / 2);

    // Draw Bayshore road segments relative to player
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
    ctx.lineCap = 'round';
    for (const seg of world.roads) {
      ctx.lineWidth = seg.isHighway ? 4 : 2.6;
      ctx.beginPath();
      ctx.moveTo((seg.x1 - hud.playerX) * scale, (seg.z1 - hud.playerZ) * scale);
      ctx.lineTo((seg.x2 - hud.playerX) * scale, (seg.z2 - hud.playerZ) * scale);
      ctx.stroke();
    }

    // Active race route polyline highlight
    const route = hud.activeEvent?.routeWaypoints;
    if (route && route.length >= 2) {
      ctx.strokeStyle = 'rgba(245, 208, 0, 0.92)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      route.forEach((pt, i) => {
        const px = (pt.x - hud.playerX) * scale;
        const pz = (pt.z - hud.playerZ) * scale;
        if (i === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      });
      if (hud.activeEvent?.routeIsLoop) ctx.closePath();
      ctx.stroke();

      // Highlight active next checkpoint dot
      const nIdx = hud.activeEvent?.nextWaypointIndex ?? 0;
      const nWp = route[nIdx % route.length];
      if (nWp) {
        const nx = (nWp.x - hud.playerX) * scale;
        const nz = (nWp.z - hud.playerZ) * scale;
        ctx.fillStyle = '#f5d000';
        ctx.beginPath();
        ctx.arc(nx, nz, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // EMP Lockdown zone circle
    if (hud.activeEvent?.lockdownZoneRadius && hud.activeEvent.lockdownZoneCenter) {
      const cx = (hud.activeEvent.lockdownZoneCenter.x - hud.playerX) * scale;
      const cz = (hud.activeEvent.lockdownZoneCenter.z - hud.playerZ) * scale;
      ctx.strokeStyle = '#ff1f5a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cz, hud.activeEvent.lockdownZoneRadius * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Blips
    for (const b of hud.blips) {
      const bx = (b.x - hud.playerX) * scale;
      const bz = (b.z - hud.playerZ) * scale;
      if (Math.abs(bx) > w * 0.56 || Math.abs(bz) > h * 0.56) continue;

      if (b.kind === 'cop') {
        // Vision cone
        if (b.heading !== undefined) {
          ctx.fillStyle = b.alert ? 'rgba(255,31,90,0.32)' : 'rgba(56,189,248,0.2)';
          ctx.beginPath();
          ctx.moveTo(bx, bz);
          ctx.arc(bx, bz, 16, -b.heading - Math.PI / 2 - 0.5, -b.heading - Math.PI / 2 + 0.5);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = b.alert ? '#ff1f5a' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(bx, bz, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.kind === 'gas') {
        ctx.fillStyle = '#10b981';
        ctx.fillRect(bx - 3, bz - 3, 6, 6);
      } else if (b.kind === 'safehouse') {
        ctx.fillStyle = '#00f0ff';
        ctx.fillRect(bx - 3.5, bz - 3.5, 7, 7);
      } else if (b.kind === 'rival') {
        ctx.fillStyle = b.color ?? '#ff2e93';
        ctx.beginPath();
        ctx.arc(bx, bz, 3.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.kind === 'checkpoint') {
        ctx.strokeStyle = '#f5d000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, bz, 5, 0, Math.PI * 2);
        ctx.stroke();
      } else if (b.kind === 'lockup' || b.kind === 'lockupFree') {
        ctx.fillStyle = b.kind === 'lockupFree' ? '#10b981' : '#ff5f00';
        ctx.fillRect(bx - 4, bz - 4, 8, 8);
      } else if (b.kind === 'truck') {
        ctx.fillStyle = '#00f0ff';
        ctx.beginPath();
        ctx.arc(bx, bz, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Player chevron arrow in center
    ctx.rotate(-hud.playerHeading);
    ctx.fillStyle = '#f5d000';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
    ctx.strokeStyle = 'rgba(245, 208, 0, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
  }, [hud, world.roads]);

  const speedVal = hud.speedUnit === 'mph' ? hud.speedMph : hud.speedKmh;
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const ev = hud.activeEvent;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Big dramatic 3-2-1 race start countdown overlay positioned cleanly above car roof */}
      {ev?.countdownSec !== undefined && ev.countdownSec > 0.05 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="-mt-36 flex flex-col items-center">
            <div className="text-7xl md:text-8xl font-black italic tracking-tighter text-[#f5d000] drop-shadow-[0_4px_24px_rgba(245,208,0,0.65)]">
              {Math.ceil(ev.countdownSec)}
            </div>
            <div className="mt-1 px-3 py-0.5 bg-black/75 text-[11px] font-bold tracking-[0.26em] uppercase text-white">
              {ev.mode === 'dragRace' ? 'HOLD THROTTLE IN GREEN' : 'GET READY'}
            </div>
          </div>
        </div>
      )}

      {/* Next checkpoint distance badge */}
      {ev?.nextCheckpointDist !== undefined && (ev.countdownSec ?? 0) <= 0.05 && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 px-3 py-1 bg-black/65 border-b-2 border-[#f5d000] flex items-center gap-2 text-xs font-extrabold tracking-widest uppercase">
          <span className="text-[#f5d000]">NEXT</span>
          <span className="text-white tabular-nums">{ev.nextCheckpointDist}m</span>
        </div>
      )}

      {/* EMP glitch screen edge vignette */}
      {hud.empGlitch > 0.08 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 90px rgba(0, 240, 255, ${hud.empGlitch * 0.55})`,
          }}
        />
      )}

      {/* Critical low HP red peripheral vignette */}
      {hpPct < 30 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 110px rgba(255, 31, 90, ${(30 - hpPct) / 45})`,
          }}
        />
      )}

      {/* WebGL Context Lost Banner */}
      {hud.contextLost && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 bg-[#ff1f5a] text-white px-4 py-2 text-xs font-display uppercase pointer-events-auto">
          WebGL Context Lost — Restoring Graphics
        </div>
      )}

      {/* Subtle top-left corner readability scrim for bright downtown facades */}
      <div
        className="fixed top-0 left-0 w-[340px] h-[140px] pointer-events-none"
        style={{ background: 'radial-gradient(ellipse at top left, rgba(8,10,15,0.62) 0%, rgba(8,10,15,0) 72%)' }}
      />
      {/* TOP LEFT: Heat 1-5, Cash, District & Pursuit Bar */}
      <div className="fixed top-4 left-4 flex flex-col gap-1.5 max-w-[290px]">
        <div className="flex items-center gap-3 font-telemetry hud-text-stroke">
          <div className="flex items-center gap-1" aria-label={`Heat level ${hud.heat}`}>
            {[1, 2, 3, 4, 5].map((lvl) => (
              <Flame
                key={lvl}
                className={`w-4 h-4 ${
                  lvl <= hud.heat
                    ? lvl >= 4
                      ? 'text-[#ff1f5a] fill-[#ff1f5a]'
                      : 'text-[#f5d000] fill-[#f5d000]'
                    : 'text-white/25'
                }`}
              />
            ))}
          </div>
          <span className="text-xs font-bold text-slate-100">
            {hud.heat > 0 ? `HEAT ${hud.heat}` : 'CLEAN'}
          </span>
        </div>

        <div className="flex items-baseline gap-3 font-telemetry hud-text-stroke">
          <span className="text-base font-bold text-[#10b981]">
            ${hud.bankedCash.toLocaleString()}
          </span>
          {hud.unbankedCash > 0 && (
            <span className="text-xs font-bold text-[#f5d000]">
              +${hud.unbankedCash.toLocaleString()} AT RISK
            </span>
          )}
        </div>

        <div className="text-[11px] font-telemetry text-slate-200/90 hud-text-stroke">
          {hud.districtName} · {hud.tier} {hud.pi}
        </div>

        {/* Pursuit / Cooldown / Bust progress bars */}
        {hud.pursuitFsm === 'pursuit' && (
          <div className="bg-black/75 border border-[#ff1f5a]/70 px-2.5 py-1.5 text-[10px] font-telemetry uppercase">
            <div className="flex justify-between text-[#ff1f5a] font-bold mb-1">
              <span>{hud.chopperSpot ? 'CHOPPER LOCK' : 'IN PURSUIT'}</span>
              {hud.bustProgress > 0 && <span>BUSTING {Math.round(hud.bustProgress * 100)}%</span>}
            </div>
            <div className="h-1.5 bg-white/15 w-full overflow-hidden">
              <div
                className="h-full bg-[#ff1f5a]"
                style={{ width: `${Math.max(10, hud.bustProgress * 100)}%` }}
              />
            </div>
          </div>
        )}
        {hud.pursuitFsm === 'cooldown' && (
          <div className="bg-black/75 border border-[#00f0ff]/70 px-2.5 py-1.5 text-[10px] font-telemetry uppercase">
            <div className="text-[#00f0ff] font-bold mb-1">COOLDOWN · ESCAPING</div>
            <div className="h-1.5 bg-white/15 w-full overflow-hidden">
              <div
                className="h-full bg-[#00f0ff]"
                style={{ width: `${hud.cooldownProgress * 100}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* TOP CENTER: Active Event Objective Strip */}
      {ev && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 hud-panel px-4 py-2 text-center min-w-[230px]">
          <div className="flex items-center justify-center gap-3 font-telemetry text-[11px] text-slate-300">
            <span className="font-display text-white uppercase tracking-wide">{ev.title}</span>
            <span className="text-[#f5d000] font-bold">{Math.ceil(ev.timerSec)}s</span>
          </div>
          <div className="font-telemetry text-xs font-bold text-[#00f0ff] mt-0.5">
            {ev.objective}
          </div>
          <div className="flex items-center justify-center gap-4 mt-1 font-telemetry text-xs">
            {ev.position !== undefined && ev.totalRacers !== undefined && (
              <span className="text-white font-bold">
                POS {ev.position}/{ev.totalRacers}
              </span>
            )}
            {ev.score !== undefined && (
              <span className="text-[#f5d000] font-bold">
                {ev.score.toLocaleString()} PTS {ev.combo && ev.combo > 1 ? `· x${ev.combo}` : ''}
              </span>
            )}
            {ev.carriedHotRide && (
              <span className="text-[#10b981] font-bold">HOT RIDE SECURED</span>
            )}
          </div>
          {ev.extractionClaimProgress !== undefined && ev.extractionClaimProgress > 0 && (
            <div className="mt-1.5 h-1.5 bg-white/15 w-full">
              <div
                className="h-full bg-[#00f0ff]"
                style={{ width: `${ev.extractionClaimProgress * 100}%` }}
              />
            </div>
          )}
          {ev.dragShiftFeedback && (
            <div className="text-xs font-display text-[#f5d000] mt-1">{ev.dragShiftFeedback}</div>
          )}
        </div>
      )}

      {/* Drag Race RPM Launch Green-Zone Bar */}
      {ev?.mode === 'dragRace' && ev.dragRpmZone && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 w-[300px] hud-panel p-2.5">
          <div className="flex justify-between text-[10px] font-telemetry text-slate-300 mb-1">
            <span>GEAR {hud.gear} · {Math.round(ev.dragDistance ?? 0)}/{Math.round(ev.dragTotalDistance ?? 402)}m</span>
            <span>HEAT {Math.round(ev.dragHeat ?? 0)}%</span>
          </div>
          <div className="relative h-4 bg-white/10 overflow-hidden">
            <div
              className="absolute top-0 bottom-0 bg-[#10b981]/55"
              style={{
                left: `${ev.dragRpmZone[0] * 100}%`,
                width: `${(ev.dragRpmZone[1] - ev.dragRpmZone[0]) * 100}%`,
              }}
            />
            <div
              className="absolute top-0 bottom-0 w-1.5 bg-[#f5d000]"
              style={{ left: `${Math.min(98, hud.rpm * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* TOP RIGHT: Compact Icon Utility Controls */}
      <div className="fixed top-4 right-4 flex items-center gap-1.5 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            onToggleCloaked();
            e.currentTarget.blur();
          }}
          aria-label="Toggle Cloaked Effects"
          title="Toggle Street Art Tags"
          className="w-9 h-9 hud-panel flex items-center justify-center text-white hover:text-[#f5d000] cursor-pointer"
        >
          {hud.cloakedTags ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            onCycleCamera();
            e.currentTarget.blur();
          }}
          aria-label="Switch Camera"
          title="Camera [C]"
          className="w-9 h-9 hud-panel flex items-center justify-center text-white hover:text-[#00f0ff] cursor-pointer"
        >
          <Camera className="w-4 h-4" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            onResetCar();
            e.currentTarget.blur();
          }}
          aria-label="Reset Vehicle"
          title="Reset [R]"
          className="w-9 h-9 hud-panel flex items-center justify-center text-white hover:text-[#f5d000] cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            onToggleMute();
            e.currentTarget.blur();
          }}
          aria-label={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
          title="Mute"
          className="w-9 h-9 hud-panel flex items-center justify-center text-white hover:text-[#f5d000] cursor-pointer"
        >
          {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            onOpenMap();
            e.currentTarget.blur();
          }}
          aria-label="Open City Map"
          title="Map [M]"
          className="w-9 h-9 hud-panel flex items-center justify-center text-[#00f0ff] hover:text-white cursor-pointer"
        >
          <MapIcon className="w-4 h-4" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            onTogglePause();
            e.currentTarget.blur();
          }}
          aria-label="Pause Game"
          title="Pause [Esc]"
          className="w-9 h-9 hud-panel flex items-center justify-center text-[#f5d000] hover:text-white cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>
      </div>

      {/* Combo Popups (upper mid-left to keep center clear!) */}
      <div className="fixed top-36 left-4 flex flex-col gap-1.5 pointer-events-none">
        {hud.popups.map((p) => (
          <div
            key={p.id}
            className="skew-accent font-display text-sm italic uppercase hud-text-stroke"
            style={{ color: p.color, opacity: Math.max(0, 1 - p.age / p.ttl) }}
          >
            <span className="unskew-text inline-block">
              {p.label} {p.value ? <span className="text-white text-xs ml-1">{p.value}</span> : null}
            </span>
          </div>
        ))}
      </div>

      {/* Proximity Safehouse Quick Entry */}
      {hud.nearSafehouse && (
        <div className="fixed bottom-48 left-1/2 -translate-x-1/2 pointer-events-auto">
          <button
            type="button"
            onClick={onOpenGarage}
            className="skew-accent bg-[#00f0ff] text-[#0c0e12] font-display text-xs uppercase px-5 py-2 cursor-pointer"
          >
            <span className="unskew-text">Enter {hud.nearSafehouse}</span>
          </button>
        </div>
      )}

      {/* BOTTOM LEFT: Tactical Minimap + Health + Pursuit Tech [1/2/3] */}
      <div className="fixed bottom-4 left-4 flex flex-col gap-2">
        <div className="flex items-end gap-2">
          <canvas
            ref={mapCanvasRef}
            width={156}
            height={118}
            className="block rounded-sm"
            aria-label="Bayshore Tactical Minimap"
          />
          <div className="flex flex-col gap-1 pointer-events-auto">
            {[
              { slot: hud.tech[0], key: '1', icon: Crosshair, name: 'SPK' },
              { slot: hud.tech[1], key: '2', icon: Zap, name: 'EMP' },
              { slot: hud.tech[2], key: '3', icon: Shield, name: 'ESF' },
            ].map(({ slot, key, icon: Icon, name }) => {
              const ready = slot.cooldown <= 0;
              return (
                <button
                  key={name}
                  type="button"
                  tabIndex={-1}
                  onClick={() =>
                    onTouchInput({
                      techJustPressed: {
                        spikeStrip: key === '1',
                        emp: key === '2',
                        esf: key === '3',
                      },
                    })
                  }
                  aria-label={`Activate ${name}`}
                  className={`hud-panel w-11 h-9 flex flex-col items-center justify-center text-[9px] font-telemetry cursor-pointer ${
                    ready ? 'text-[#00f0ff]' : 'text-slate-500'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{ready ? `[${key}]` : `${Math.ceil(slot.cooldown)}s`}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="w-[156px]">
          <div className="flex justify-between text-[10px] font-telemetry hud-text-stroke mb-0.5">
            <span className={hud.punctured ? 'text-[#ff1f5a] font-bold' : 'text-slate-300'}>
              {hud.punctured ? 'TIRES FLAT' : hud.esfActive ? 'ESF ACTIVE' : 'CHASSIS'}
            </span>
            <span className="text-white">{hud.hp}/{hud.maxHp}</span>
          </div>
          <div className="h-1.5 bg-black/70 border border-white/15 overflow-hidden">
            <div
              className={`h-full ${hpPct < 35 ? 'bg-[#ff1f5a]' : 'bg-[#10b981]'}`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* BOTTOM RIGHT: Speedometer, Gear, Tach & Dual Nitrous / 3-Tier Burst */}
      <div className="fixed bottom-4 right-4 flex flex-col items-end gap-1.5">
        <div className="flex items-baseline gap-2 hud-text-stroke">
          <span className="font-display italic text-2xl text-[#f5d000]">
            {hud.gear === 0 ? 'R' : hud.gear}
          </span>
          <span className="font-display italic text-5xl leading-none text-white font-telemetry">
            {speedVal}
          </span>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              onToggleSpeedUnit();
              e.currentTarget.blur();
            }}
            className="text-xs font-telemetry uppercase text-slate-300 hover:text-[#f5d000] pointer-events-auto cursor-pointer"
          >
            {hud.speedUnit}
          </button>
        </div>

        {/* Tachometer Bar */}
        <div className="w-48 h-2 bg-black/75 border border-white/15 overflow-hidden skew-accent">
          <div
            className={`h-full ${hud.rpm > 0.88 ? 'bg-[#ff1f5a]' : 'bg-white'}`}
            style={{ width: `${Math.min(100, hud.rpm * 100)}%` }}
          />
        </div>

        {/* 3-Tier Burst Nitrous [E] */}
        <div className="w-48 flex flex-col gap-0.5">
          <div className="flex justify-between text-[10px] font-telemetry hud-text-stroke">
            <span className="text-[#f5d000]">BURST [E]</span>
            <span
              className={
                hud.burstTier === 3
                  ? 'text-[#00f0ff] font-bold'
                  : hud.burstTier === 2
                    ? 'text-[#ff5f00] font-bold'
                    : hud.burstTier === 1
                      ? 'text-[#f5d000] font-bold'
                      : 'text-slate-400'
              }
            >
              {hud.burstTier > 0 ? `TIER ${hud.burstTier} READY` : `${Math.round(hud.burstCharge)}%`}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 h-2.5 skew-accent">
            {[0, 1, 2].map((seg) => {
              const fill = Math.max(0, Math.min(100, hud.burstCharge - seg * 100));
              const col = seg === 2 ? '#00f0ff' : seg === 1 ? '#ff5f00' : '#f5d000';
              return (
                <div key={seg} className="bg-black/75 border border-white/15 overflow-hidden">
                  <div className="h-full" style={{ width: `${fill}%`, backgroundColor: col }} />
                </div>
              );
            })}
          </div>
        </div>

        {/* Standard Nitrous [Shift] */}
        <div className="w-48">
          <div className="flex justify-between text-[10px] font-telemetry hud-text-stroke mb-0.5">
            <span className="text-[#00f0ff]">NITROUS [SHIFT]</span>
            <span className="text-slate-300">{hud.nitrous}%</span>
          </div>
          <div className="h-2 bg-black/75 border border-white/15 overflow-hidden skew-accent">
            <div className="h-full bg-[#00f0ff]" style={{ width: `${hud.nitrous}%` }} />
          </div>
        </div>
      </div>

      {/* Responsive On-Screen Touch Controls (visible on small touch screens) */}
      <div className="fixed bottom-32 left-4 right-4 flex justify-between pointer-events-none sm:hidden">
        <div className="flex gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label="Steer Left"
            onPointerDown={() => onTouchInput({ steer: -1 })}
            onPointerUp={() => onTouchInput({ steer: 0 })}
            onPointerCancel={() => onTouchInput({ steer: 0 })}
            className="w-12 h-12 hud-panel font-display text-lg text-white active:bg-[#f5d000] active:text-black"
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Steer Right"
            onPointerDown={() => onTouchInput({ steer: 1 })}
            onPointerUp={() => onTouchInput({ steer: 0 })}
            onPointerCancel={() => onTouchInput({ steer: 0 })}
            className="w-12 h-12 hud-panel font-display text-lg text-white active:bg-[#f5d000] active:text-black"
          >
            ▶
          </button>
        </div>
        <div className="flex gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label="Burst Nitrous"
            onPointerDown={() => onTouchInput({ burstJustPressed: true })}
            className="w-12 h-12 bg-[#f5d000] text-black font-display text-xs uppercase"
          >
            BST
          </button>
          <button
            type="button"
            aria-label="Brake"
            onPointerDown={() => onTouchInput({ brake: 1 })}
            onPointerUp={() => onTouchInput({ brake: 0 })}
            className="w-12 h-12 bg-[#ff1f5a]/85 text-white font-display text-xs uppercase"
          >
            BRK
          </button>
          <button
            type="button"
            aria-label="Gas"
            onPointerDown={() => onTouchInput({ throttle: 1 })}
            onPointerUp={() => onTouchInput({ throttle: 0 })}
            className="w-14 h-12 bg-[#10b981] text-black font-display text-xs uppercase"
          >
            GAS
          </button>
        </div>
      </div>
    </div>
  );
}
