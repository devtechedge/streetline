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
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { HudSnapshot, InputState, ReplayCameraMode } from '../core/types';
import { BayshoreWorld } from '../core/world';

interface HudProps {
  hud: HudSnapshot;
  world: BayshoreWorld;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onToggleCloaked: () => void;
  onToggleSpeedUnit: () => void;
  onToggleMinimalHud: () => void;
  onOpenMap: () => void;
  onTogglePause: () => void;
  onResetCar: () => void;
  onOpenGarage: () => void;
  onTouchInput: (patch: Partial<InputState>) => void;
  onReplayTogglePause?: () => void;
  onReplaySpeed?: (speed: number) => void;
  onReplayScrub?: (norm: number) => void;
  onReplayCamera?: (mode: ReplayCameraMode) => void;
  onReplayToggleLetterbox?: () => void;
  onReplayExit?: () => void;
}

export const Hud = React.memo(function Hud({
  hud,
  world,
  onToggleMute,
  onCycleCamera,
  onToggleCloaked,
  onToggleSpeedUnit,
  onToggleMinimalHud,
  onOpenMap,
  onTogglePause,
  onResetCar,
  onOpenGarage,
  onTouchInput,
  onReplayTogglePause,
  onReplaySpeed,
  onReplayScrub,
  onReplayCamera,
  onReplayToggleLetterbox,
  onReplayExit,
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
      } else if (b.kind === 'speedTrap') {
        ctx.fillStyle = hud.colorblindSafe ? '#fbbf24' : '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(bx, bz - 4);
        ctx.lineTo(bx + 4, bz);
        ctx.lineTo(bx, bz + 4);
        ctx.lineTo(bx - 4, bz);
        ctx.closePath();
        ctx.fill();
      } else if (b.kind === 'driftZone') {
        ctx.strokeStyle = hud.colorblindSafe ? '#e879f9' : '#ff2e93';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(bx, bz, 3.8, 0, Math.PI * 2);
        ctx.stroke();
      } else if (b.kind === 'billboard' || b.kind === 'crate') {
        ctx.fillStyle = b.kind === 'billboard' ? 'rgba(245,208,0,0.8)' : 'rgba(56,189,248,0.8)';
        ctx.fillRect(bx - 1.5, bz - 1.5, 3, 3);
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
  const cb = hud.colorblindSafe;
  const dangerHex = cb ? '#f97316' : '#ff1f5a';
  const okHex = cb ? '#38bdf8' : '#10b981';
  const accentHex = cb ? '#fbbf24' : '#f5d000';
  const coolHex = cb ? '#c084fc' : '#00f0ff';
  const highSpeedRatio = Math.max(0, Math.min(1, (hud.speedMph - 72) / 95));
  const speedLineOpacity = hud.burstActiveTier > 0 ? Math.max(highSpeedRatio, 0.42) : highSpeedRatio * 0.45;
  const minimal = hud.minimalHud;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Subtle radial speed-lines overlay at high speed / burst */}
      {!minimal && speedLineOpacity > 0.04 && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-150"
          style={{
            opacity: speedLineOpacity,
            background: `repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0) 0deg, rgba(255,255,255,0) 6deg, ${hud.burstActiveTier > 0 ? 'rgba(0,240,255,0.28)' : 'rgba(255,255,255,0.16)'} 6.6deg, rgba(255,255,255,0) 7.4deg)`,
            WebkitMaskImage: 'radial-gradient(circle at 50% 50%, transparent 46%, black 92%)',
            maskImage: 'radial-gradient(circle at 50% 50%, transparent 46%, black 92%)',
          }}
        />
      )}

      {/* Subtle corner photo-frame brackets in Minimal HUD mode */}
      {minimal && (
        <>
          <div className="fixed top-4 left-4 w-6 h-6 border-t-2 border-l-2 border-white/35 pointer-events-none" />
          <div className="fixed bottom-4 left-4 w-6 h-6 border-b-2 border-l-2 border-white/35 pointer-events-none" />
          <div className="fixed bottom-4 right-4 w-6 h-6 border-b-2 border-r-2 border-white/35 pointer-events-none" />
        </>
      )}

      {/* Big dramatic 3-2-1 race start countdown overlay positioned cleanly above car roof */}
      {!minimal && ev?.countdownSec !== undefined && ev.countdownSec > 0.05 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="-mt-36 flex flex-col items-center">
            <div className="text-7xl md:text-8xl font-black italic tracking-tighter text-[#f5d000] drop-shadow-[0_4px_24px_rgba(245,208,0,0.65)]">
              {Math.ceil(ev.countdownSec)}
            </div>
            <div className="mt-1 px-3 py-0.5 bg-black/75 text-[11px] font-bold tracking-[0.26em] uppercase text-white">
              {ev.mode === 'dragRace' ? 'HOLD THROTTLE IN TARGET ZONE' : 'GET READY'}
            </div>
          </div>
        </div>
      )}

      {/* Next checkpoint distance badge + live Ghost split delta */}
      {!minimal && ev?.nextCheckpointDist !== undefined && (ev.countdownSec ?? 0) <= 0.05 && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 flex items-center gap-2">
          <div className="px-3 py-1 bg-black/65 border-b-2 border-[#f5d000] flex items-center gap-2 text-xs font-extrabold tracking-widest uppercase">
            <span style={{ color: accentHex }}>NEXT</span>
            <span className="text-white tabular-nums">{ev.nextCheckpointDist}m</span>
          </div>
          {hud.splitDeltaSec !== undefined && hud.splitDeltaSec !== null && (
            <div
              data-testid="split-delta-badge"
              className="px-2.5 py-1 bg-black/75 border-b-2 text-xs font-telemetry font-bold tabular-nums"
              style={{
                borderColor: hud.splitDeltaSec <= 0 ? (cb ? '#38bdf8' : '#00f0ff') : (cb ? '#f97316' : '#ff1f5a'),
                color: hud.splitDeltaSec <= 0 ? (cb ? '#38bdf8' : '#00f0ff') : (cb ? '#f97316' : '#ff1f5a'),
              }}
            >
              {hud.splitDeltaSec <= 0 ? `${hud.splitDeltaSec.toFixed(2)}s` : `+${hud.splitDeltaSec.toFixed(2)}s`}
            </div>
          )}
        </div>
      )}

      {/* Live Drift Zone Activity Score Banner */}
      {!minimal && hud.driftZoneLabel && !hud.replayActive && (
        <div
          data-testid="drift-zone-banner"
          className="fixed top-28 left-1/2 -translate-x-1/2 hud-panel px-4 py-1.5 border-b-2 border-[#ff2e93] text-center min-w-[200px]"
        >
          <div className="text-[10px] font-display uppercase text-[#ff2e93]">{hud.driftZoneLabel}</div>
          <div className="text-sm font-telemetry font-bold text-white tabular-nums">
            {(hud.driftZoneScore ?? 0).toLocaleString()}
            {hud.driftZoneTarget ? (
              <span className="text-slate-400 text-[10px] ml-1">/ {hud.driftZoneTarget.toLocaleString()} PTS</span>
            ) : null}
          </div>
        </div>
      )}

      {/* Wrong-Way Warning Banner */}
      {!minimal && hud.wrongWay && !hud.replayActive && (
        <div className="fixed top-28 left-1/2 -translate-x-1/2 px-5 py-1.5 bg-[#ff1f5a]/90 border border-white/40 text-white font-display italic text-base uppercase tracking-[0.2em] animate-pulse">
          Wrong Way
        </div>
      )}

      {/* Transient Radio Station Toast [KeyN] */}
      {hud.radioToast && (
        <div
          data-testid="radio-toast"
          className="fixed top-24 right-2 sm:top-16 sm:right-4 px-2.5 sm:px-3 py-1 hud-panel border-l-2 border-[#00f0ff] text-[10px] sm:text-[11px] font-telemetry uppercase tracking-wider text-white max-w-[68vw] truncate"
        >
          FM · {hud.radioToast.replace(/^RADIO\s*·\s*/i, '')}
        </div>
      )}

      {/* Slipstream Drafting Active Badge */}
      {!minimal && hud.slipstreamActive && !hud.replayActive && (
        <div
          data-testid="slipstream-badge"
          className="fixed bottom-36 right-4 px-2.5 py-0.5 bg-[#00f0ff]/20 border border-[#00f0ff]/75 text-[10px] font-display uppercase tracking-widest text-[#00f0ff]"
        >
          Slipstream +
        </div>
      )}

      {/* Active Weather Pill (only when non-clear) */}
      {!minimal && hud.weatherActive && hud.weatherActive !== 'clear' && (
        <div className="fixed top-24 left-4 px-2 py-0.5 bg-black/65 border border-white/15 text-[10px] font-telemetry uppercase tracking-wider text-[#38bdf8]">
          {hud.weatherActive}
        </div>
      )}

      {/* Hood camera windshield frame edge + subtle wet specular streak overlay */}
      {hud.cameraMode === 'hood' && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: 'inset 0 28px 60px rgba(6,10,16,0.45), inset 0 -18px 40px rgba(6,10,16,0.5)',
            background:
              hud.timeOfDay === 'night' || hud.timeOfDay === 'blackout'
                ? 'repeating-linear-gradient(108deg, rgba(160,220,255,0) 0px, rgba(160,220,255,0) 72px, rgba(160,220,255,0.035) 74px, rgba(160,220,255,0) 76px)'
                : undefined,
          }}
        />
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

      {/* Critical low HP peripheral vignette */}
      {!minimal && hpPct < 30 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: cb
              ? `inset 0 0 110px rgba(249, 115, 22, ${(30 - hpPct) / 45})`
              : `inset 0 0 110px rgba(255, 31, 90, ${(30 - hpPct) / 45})`,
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
      {!minimal && (
        <div
          className="fixed top-0 left-0 w-[340px] h-[140px] pointer-events-none"
          style={{ background: 'radial-gradient(ellipse at top left, rgba(8,10,15,0.62) 0%, rgba(8,10,15,0) 72%)' }}
        />
      )}
      {/* TOP LEFT: Heat 1-5, Cash, District & Pursuit Bar */}
      {!minimal && (
      <div className="fixed top-4 left-4 flex flex-col gap-1.5 max-w-[290px]">
        <div className="flex items-center gap-3 font-telemetry hud-text-stroke">
          <div className="flex items-center gap-1" aria-label={`Heat level ${hud.heat}`}>
            {[1, 2, 3, 4, 5].map((lvl) => (
              <Flame
                key={lvl}
                className={`w-4 h-4 ${lvl <= hud.heat ? '' : 'text-white/25'}`}
                style={
                  lvl <= hud.heat
                    ? { color: lvl >= 4 ? dangerHex : accentHex, fill: lvl >= 4 ? dangerHex : accentHex }
                    : undefined
                }
              />
            ))}
          </div>
          <span className={`text-xs font-bold text-slate-100 ${hud.heat === 0 ? 'hidden sm:inline' : ''}`}>
            {hud.heat > 0 ? `HEAT ${hud.heat}` : 'CLEAN'}
          </span>
        </div>

        <div className="flex items-baseline gap-3 font-telemetry hud-text-stroke">
          <span className="text-base font-bold" style={{ color: okHex }}>
            ${hud.bankedCash.toLocaleString()}
          </span>
          {hud.unbankedCash > 0 && (
            <span className="text-xs font-bold" style={{ color: accentHex }}>
              +${hud.unbankedCash.toLocaleString()} AT RISK
            </span>
          )}
        </div>

        <div className="text-[11px] font-telemetry text-slate-200/90 hud-text-stroke">
          {hud.districtName} · {hud.tier} {hud.pi}
        </div>

        {/* Pursuit / Cooldown / Bust progress bars */}
        {hud.pursuitFsm === 'pursuit' && (
          <div className="bg-black/75 border px-2.5 py-1.5 text-[10px] font-telemetry uppercase" style={{ borderColor: `${dangerHex}b3` }}>
            <div className="flex justify-between font-bold mb-1" style={{ color: dangerHex }}>
              <span>{hud.chopperSpot ? 'CHOPPER LOCK' : 'IN PURSUIT'}</span>
              {hud.bustProgress > 0 && <span>BUSTING {Math.round(hud.bustProgress * 100)}%</span>}
            </div>
            <div className="h-1.5 bg-white/15 w-full overflow-hidden">
              <div
                className="h-full"
                style={{ width: `${Math.max(10, hud.bustProgress * 100)}%`, backgroundColor: dangerHex }}
              />
            </div>
          </div>
        )}
        {hud.pursuitFsm === 'cooldown' && (
          <div className="bg-black/75 border px-2.5 py-1.5 text-[10px] font-telemetry uppercase" style={{ borderColor: `${coolHex}b3` }}>
            <div className="font-bold mb-1" style={{ color: coolHex }}>COOLDOWN · ESCAPING</div>
            <div className="h-1.5 bg-white/15 w-full overflow-hidden">
              <div
                className="h-full"
                style={{ width: `${hud.cooldownProgress * 100}%`, backgroundColor: coolHex }}
              />
            </div>
          </div>
        )}
      </div>
      )}

      {/* TOP CENTER: Active Event Objective Strip */}
      {!minimal && ev && (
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
      {!minimal && ev?.mode === 'dragRace' && ev.dragRpmZone && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 w-[300px] hud-panel p-2.5">
          <div className="flex justify-between text-[10px] font-telemetry text-slate-300 mb-1">
            <span>GEAR {hud.gear} · {Math.round(ev.dragDistance ?? 0)}/{Math.round(ev.dragTotalDistance ?? 402)}m</span>
            <span>HEAT {Math.round(ev.dragHeat ?? 0)}%</span>
          </div>
          <div className="relative h-4 bg-white/10 overflow-hidden">
            <div
              className="absolute top-0 bottom-0 opacity-65"
              style={{
                left: `${ev.dragRpmZone[0] * 100}%`,
                width: `${(ev.dragRpmZone[1] - ev.dragRpmZone[0]) * 100}%`,
                backgroundColor: okHex,
              }}
            />
            <div
              className="absolute top-0 bottom-0 w-1.5"
              style={{ left: `${Math.min(98, hud.rpm * 100)}%`, backgroundColor: accentHex }}
            />
          </div>
        </div>
      )}

      {/* TOP RIGHT: Compact Icon Utility Controls */}
      <div className="fixed top-3 sm:top-4 right-2 sm:right-4 flex items-center gap-1 sm:gap-1.5 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            onToggleMinimalHud();
            e.currentTarget.blur();
          }}
          aria-label={minimal ? 'Show Full HUD' : 'Toggle Minimal HUD'}
          title={minimal ? 'Show Full HUD [H]' : 'Minimal / Photo HUD [H]'}
          className={`w-7 h-7 sm:w-9 sm:h-9 hud-panel flex items-center justify-center cursor-pointer ${
            minimal ? 'text-[#f5d000]' : 'text-white hover:text-[#f5d000]'
          }`}
        >
          {minimal ? <Maximize2 className="w-4 h-4" /> : <Minimize2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            onToggleCloaked();
            e.currentTarget.blur();
          }}
          aria-label="Toggle Cloaked Effects"
          title="Toggle Street Art Tags"
          className="w-7 h-7 sm:w-9 sm:h-9 hud-panel flex items-center justify-center text-white hover:text-[#f5d000] cursor-pointer"
        >
          {hud.cloakedTags ? <EyeOff className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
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
          className="w-7 h-7 sm:w-9 sm:h-9 hud-panel flex items-center justify-center text-white hover:text-[#00f0ff] cursor-pointer"
        >
          <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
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
          className="w-7 h-7 sm:w-9 sm:h-9 hud-panel flex items-center justify-center text-white hover:text-[#f5d000] cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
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
          className="w-7 h-7 sm:w-9 sm:h-9 hud-panel flex items-center justify-center text-white hover:text-[#f5d000] cursor-pointer"
        >
          {hud.muted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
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
          className="w-7 h-7 sm:w-9 sm:h-9 hud-panel flex items-center justify-center text-[#00f0ff] hover:text-white cursor-pointer"
        >
          <MapIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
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
          className="w-7 h-7 sm:w-9 sm:h-9 hud-panel flex items-center justify-center text-[#f5d000] hover:text-white cursor-pointer"
        >
          <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>
      </div>

      {/* Combo Popups (upper mid-left to keep center clear!) */}
      {!minimal && (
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
      )}

      {/* Proximity Safehouse Quick Entry */}
      {!minimal && hud.nearSafehouse && (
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
      {!minimal && (
      <div className="fixed bottom-4 left-4 flex flex-col gap-2">
        <div className="flex items-end gap-2">
          <canvas
            ref={mapCanvasRef}
            width={156}
            height={118}
            className="block rounded-sm w-[128px] h-[97px] sm:w-[156px] sm:h-[118px]"
            aria-label="Bayshore Tactical Minimap"
          />
          <div className="flex flex-col gap-1 pointer-events-auto">
            {[
              { slot: hud.tech[0], key: '1', icon: Crosshair, name: 'SPK' },
              { slot: hud.tech[1], key: '2', icon: Zap, name: 'EMP' },
              { slot: hud.tech[2], key: '3', icon: Shield, name: 'ESF' },
            ].map(({ slot, key, icon: Icon, name }) => {
              const ready = slot.cooldown <= 0;
              const pct = ready ? 1 : Math.max(0, Math.min(1, 1 - slot.cooldown / Math.max(0.01, slot.maxCooldown)));
              const r = 17;
              const circ = 2 * Math.PI * r;
              const dashOffset = circ * (1 - pct);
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
                  className={`relative hud-panel w-11 h-10 flex flex-col items-center justify-center text-[9px] font-telemetry cursor-pointer overflow-hidden ${
                    ready ? '' : 'text-slate-500'
                  }`}
                  style={ready ? { color: coolHex } : undefined}
                >
                  <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 44 40">
                    <circle cx="22" cy="20" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="2" />
                    <circle
                      cx="22"
                      cy="20"
                      r={r}
                      fill="none"
                      stroke={ready ? coolHex : accentHex}
                      strokeWidth="2"
                      strokeDasharray={circ}
                      strokeDashoffset={dashOffset}
                      strokeLinecap="round"
                    />
                  </svg>
                  <Icon className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10 leading-none">{ready ? `[${key}]` : `${Math.ceil(slot.cooldown)}s`}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="w-[128px] sm:w-[156px]">
          <div className="flex justify-between text-[10px] font-telemetry hud-text-stroke mb-0.5">
            <span style={hud.punctured ? { color: dangerHex, fontWeight: 700 } : undefined} className={hud.punctured ? '' : 'text-slate-300'}>
              {hud.punctured ? 'TIRES FLAT' : hud.esfActive ? 'ESF ACTIVE' : 'CHASSIS'}
            </span>
            <span className="text-white">{hud.hp}/{hud.maxHp}</span>
          </div>
          <div className="h-1.5 bg-black/70 border border-white/15 overflow-hidden">
            <div
              className="h-full"
              style={{ width: `${hpPct}%`, backgroundColor: hpPct < 35 ? dangerHex : okHex }}
            />
          </div>
        </div>
      </div>
      )}

      {/* Subtle bottom-right corner readability scrim for bright sunset road specular */}
      {!minimal && (
        <div
          className="fixed bottom-0 right-0 w-[320px] h-[180px] pointer-events-none"
          style={{ background: 'radial-gradient(ellipse at bottom right, rgba(8,10,15,0.68) 0%, rgba(8,10,15,0) 74%)' }}
        />
      )}

      {/* BOTTOM RIGHT: Speedometer, Gear, Tach & Dual Nitrous / 3-Tier Burst */}
      <div className={`fixed bottom-4 right-4 flex flex-col items-end gap-1.5 ${minimal ? 'opacity-85' : ''}`}>
        <div className="flex items-baseline gap-2 hud-text-stroke">
          <div className="flex flex-col items-end leading-none">
            <span className="text-[9px] font-telemetry uppercase text-slate-300 tracking-wider">
              {hud.transmissionMode === 'manual' ? 'M' : 'A'} · {hud.surfaceKind}
            </span>
            <span className="font-display italic text-2xl" style={{ color: accentHex }}>
              {hud.gear === 0 ? 'R' : hud.gear}
            </span>
          </div>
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

        {!minimal && (
          <>
            {/* Optimal RPM Shift-Light Strip */}
            <div className="w-32 sm:w-48 grid grid-cols-8 gap-0.5 h-1">
              {Array.from({ length: 8 }, (_, idx) => {
                const thresh = 0.56 + idx * 0.05;
                const lit = hud.rpm >= thresh;
                const color = idx >= 6 ? dangerHex : idx >= 4 ? accentHex : okHex;
                return (
                  <div
                    key={idx}
                    className="h-full"
                    style={{ backgroundColor: lit ? color : 'rgba(255,255,255,0.12)' }}
                  />
                );
              })}
            </div>

            {/* Tachometer Bar */}
            <div className="w-32 sm:w-48 h-2 bg-black/75 border border-white/15 overflow-hidden skew-accent">
              <div
                className="h-full"
                style={{ width: `${Math.min(100, hud.rpm * 100)}%`, backgroundColor: hud.rpm > 0.88 ? dangerHex : '#ffffff' }}
              />
            </div>

            {/* 3-Tier Burst Nitrous [E] */}
            <div className="w-32 sm:w-48 flex flex-col gap-0.5">
              <div className="flex justify-between text-[10px] font-telemetry hud-text-stroke">
                <span style={{ color: accentHex }}>BURST [E]</span>
                <span
                  className={hud.burstTier > 0 ? 'font-bold' : 'text-slate-400'}
                  style={
                    hud.burstTier === 3
                      ? { color: coolHex }
                      : hud.burstTier === 2
                        ? { color: '#ff5f00' }
                        : hud.burstTier === 1
                          ? { color: accentHex }
                          : undefined
                  }
                >
                  {hud.burstTier > 0 ? `TIER ${hud.burstTier} READY` : `${Math.round(hud.burstCharge)}%`}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 h-2.5 skew-accent">
                {[0, 1, 2].map((seg) => {
                  const fill = Math.max(0, Math.min(100, hud.burstCharge - seg * 100));
                  const col = seg === 2 ? coolHex : seg === 1 ? '#ff5f00' : accentHex;
                  return (
                    <div key={seg} className="bg-black/75 border border-white/15 overflow-hidden">
                      <div className="h-full" style={{ width: `${fill}%`, backgroundColor: col }} />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Standard Nitrous [Shift] */}
            <div className="w-32 sm:w-48">
              <div className="flex justify-between text-[10px] font-telemetry hud-text-stroke mb-0.5">
                <span style={{ color: coolHex }}>NITROUS [SHIFT]</span>
                <span className="text-slate-300">{hud.nitrous}%</span>
              </div>
              <div className="h-2 bg-black/75 border border-white/15 overflow-hidden skew-accent">
                <div className="h-full" style={{ width: `${hud.nitrous}%`, backgroundColor: coolHex }} />
              </div>
            </div>

            {/* Compact 4-Corner Tire Thermals, Boost Bar & Assist Indicator */}
            <div className="hidden sm:flex items-center gap-2.5 text-[9px] font-telemetry hud-text-stroke pt-0.5">
              <div className="flex items-center gap-1" title="Tire Temperatures (FL/FR/RL/RR)">
                {(hud.cornerTemps ?? [60, 60, 60, 60]).map((temp, idx) => {
                  const blown = hud.cornerBlown?.[idx] ?? false;
                  const col = blown ? '#ff1f5a' : temp > 110 ? '#ff5f00' : temp > 72 ? '#10b981' : '#38bdf8';
                  return (
                    <span
                      key={idx}
                      className="w-2.5 h-3.5 inline-block border border-white/25"
                      style={{ backgroundColor: col }}
                    />
                  );
                })}
              </div>
              <span className="text-cyan-300 font-bold">{(hud.boostBar ?? 0).toFixed(1)} BAR</span>
              <span className="text-slate-400 uppercase">{hud.assistPreset ?? 'sport'}</span>
            </div>
          </>
        )}
      </div>

      {/* Tactical Dispatch Radio Callout Banner */}
      {!minimal && hud.radioCallout && (
        <div
          data-testid="dispatch-callout"
          className="fixed top-20 left-1/2 -translate-x-1/2 px-4 py-1.5 hud-panel border border-[#ff1f5a]/70 text-[11px] font-telemetry uppercase tracking-wider text-white"
        >
          <span className="text-[#ff1f5a] font-bold mr-2">● BPD</span>
          {hud.radioCallout}
        </div>
      )}

      {/* Stealth / Tunnel Status Pill */}
      {!minimal && (hud.inTunnel || hud.stealthActive || hud.lightsOff) && (
        <div className="fixed top-28 left-4 flex items-center gap-1.5 text-[10px] font-telemetry uppercase">
          {hud.inTunnel && (
            <span className="px-2 py-0.5 bg-amber-500/85 text-black font-bold">TUNNEL</span>
          )}
          {hud.lightsOff && (
            <span className="px-2 py-0.5 bg-slate-900/90 border border-white/25 text-slate-300 font-bold">LIGHTS OFF [L]</span>
          )}
          {hud.stealthActive && (
            <span className="px-2 py-0.5 bg-[#10b981]/90 text-black font-bold">STEALTH</span>
          )}
        </div>
      )}

      {/* Optional Cinema Letterbox Bars in Replay Mode */}
      {hud.replayActive && hud.replayLetterbox && (
        <>
          <div className="pointer-events-none fixed inset-x-0 top-0 h-11 bg-black/95" />
          <div className="pointer-events-none fixed inset-x-0 bottom-0 h-11 bg-black/95" />
        </>
      )}

      {/* Compact Action Replay Bar with Camera Presets */}
      {hud.replayActive && (
        <div
          data-testid="replay-bar"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[min(94vw,600px)] hud-panel p-2.5 pointer-events-auto flex flex-col gap-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-telemetry uppercase">
            <span className="text-[#00f0ff] font-bold">
              Replay · {((hud.replayProgress ?? 0) * (hud.replayDuration ?? 0)).toFixed(1)}s / {(hud.replayDuration ?? 0).toFixed(1)}s
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {(['chase', 'heli', 'trackside', 'hood'] as ReplayCameraMode[]).map((cam) => (
                <button
                  key={cam}
                  type="button"
                  onClick={() => onReplayCamera?.(cam)}
                  className={`px-1.5 py-0.5 border cursor-pointer ${
                    (hud.replayCamera ?? 'chase') === cam
                      ? 'bg-[#00f0ff] text-[#0c0e12] border-[#00f0ff] font-bold'
                      : 'border-white/20 text-slate-300'
                  }`}
                >
                  {cam === 'trackside' ? 'Track' : cam}
                </button>
              ))}
              <button
                type="button"
                onClick={() => onReplayToggleLetterbox?.()}
                className={`px-1.5 py-0.5 border cursor-pointer ${
                  hud.replayLetterbox ? 'border-[#f5d000] text-[#f5d000]' : 'border-white/20 text-slate-300'
                }`}
              >
                21:9
              </button>
              <button
                type="button"
                onClick={() => onReplayTogglePause?.()}
                className="px-2 py-0.5 border border-white/20 text-white hover:border-[#f5d000] cursor-pointer"
              >
                {hud.replayPaused ? 'Play' : 'Pause'}
              </button>
              {[0.25, 0.5, 1].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onReplaySpeed?.(spd)}
                  className={`px-1.5 py-0.5 border cursor-pointer ${
                    (hud.replaySpeed ?? 1) === spd
                      ? 'bg-[#f5d000] text-[#0c0e12] border-[#f5d000] font-bold'
                      : 'border-white/20 text-slate-300'
                  }`}
                >
                  {spd}x
                </button>
              ))}
              <button
                type="button"
                data-testid="exit-replay"
                onClick={() => onReplayExit?.()}
                className="px-2 py-0.5 bg-[#ff1f5a] text-white font-bold cursor-pointer"
              >
                Exit
              </button>
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.005}
            value={hud.replayProgress ?? 0}
            aria-label="Replay Timeline"
            onChange={(e) => onReplayScrub?.(Number(e.target.value))}
            className="sl-slider w-full"
          />
        </div>
      )}

      {/* Responsive On-Screen Touch Controls (placed cleanly above bottom HUD dock on small screens) */}
      {!hud.replayActive && (
        <div className="fixed bottom-44 left-3 right-3 flex justify-between pointer-events-none sm:hidden">
          <div className="flex gap-1.5 pointer-events-auto">
            <button
              type="button"
              aria-label="Steer Left"
              onPointerDown={() => onTouchInput({ steer: -Math.min(1.4, Math.max(0.5, hud.touchSensitivity ?? 1)) })}
              onPointerUp={() => onTouchInput({ steer: 0 })}
              onPointerCancel={() => onTouchInput({ steer: 0 })}
              className="w-11 h-12 hud-panel font-display text-lg text-white active:bg-[#f5d000] active:text-black"
            >
              ◀
            </button>
            <button
              type="button"
              aria-label="Steer Right"
              onPointerDown={() => onTouchInput({ steer: Math.min(1.4, Math.max(0.5, hud.touchSensitivity ?? 1)) })}
              onPointerUp={() => onTouchInput({ steer: 0 })}
              onPointerCancel={() => onTouchInput({ steer: 0 })}
              className="w-11 h-12 hud-panel font-display text-lg text-white active:bg-[#f5d000] active:text-black"
            >
              ▶
            </button>
            <button
              type="button"
              aria-label="Handbrake"
              data-testid="touch-handbrake"
              onPointerDown={() => onTouchInput({ handbrake: true })}
              onPointerUp={() => onTouchInput({ handbrake: false })}
              onPointerCancel={() => onTouchInput({ handbrake: false })}
              className="w-10 h-12 hud-panel border border-[#ff5f00]/70 font-display text-[10px] text-[#ff5f00] uppercase active:bg-[#ff5f00] active:text-black"
            >
              HB
            </button>
          </div>
          <div className="flex gap-1.5 pointer-events-auto">
            <button
              type="button"
              aria-label="Burst Nitrous"
              onPointerDown={() => onTouchInput({ burstJustPressed: true })}
              className="w-11 h-12 bg-[#f5d000] text-black font-display text-xs uppercase"
            >
              BST
            </button>
            <button
              type="button"
              aria-label="Brake"
              onPointerDown={() => onTouchInput({ brake: 1 })}
              onPointerUp={() => onTouchInput({ brake: 0 })}
              onPointerCancel={() => onTouchInput({ brake: 0 })}
              className="w-11 h-12 bg-[#ff1f5a]/85 text-white font-display text-xs uppercase"
            >
              BRK
            </button>
            <button
              type="button"
              aria-label="Gas"
              onPointerDown={() => onTouchInput({ throttle: 1 })}
              onPointerUp={() => onTouchInput({ throttle: 0 })}
              onPointerCancel={() => onTouchInput({ throttle: 0 })}
              className="w-12 h-12 bg-[#10b981] text-black font-display text-xs uppercase"
            >
              GAS
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
