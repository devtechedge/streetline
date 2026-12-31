'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Minus, Navigation, Plus, Star } from 'lucide-react';
import { SaveDataV1, WorldActivity } from '../core/types';
import { BayshoreWorld } from '../core/world';

type MapFilter = 'all' | 'stars' | 'services' | 'stunts';

interface WorldMapCanvasProps {
  world: BayshoreWorld;
  save: SaveDataV1;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  onFastTravel: (x: number, z: number) => void;
}

const DISTRICT_ZONES = [
  { name: 'DOWNTOWN', x: 0, z: 0, r: 290, fill: 'rgba(245, 208, 0, 0.08)' },
  { name: 'HILLS', x: -560, z: -420, r: 300, fill: 'rgba(255, 46, 147, 0.08)' },
  { name: 'CANALS', x: -520, z: 420, r: 280, fill: 'rgba(0, 240, 255, 0.08)' },
  { name: 'DOCKS', x: 560, z: 500, r: 300, fill: 'rgba(255, 95, 0, 0.08)' },
  { name: 'HIGHWAY', x: 560, z: -440, r: 300, fill: 'rgba(56, 189, 248, 0.08)' },
];

export function WorldMapCanvas({
  world,
  save,
  playerX,
  playerZ,
  playerHeading,
  onFastTravel,
}: WorldMapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [filter, setFilter] = useState<MapFilter>('all');
  const [zoom, setZoom] = useState(0.24);
  const [pan, setPan] = useState<{ x: number; z: number }>({ x: playerX * 0.25, z: playerZ * 0.25 });
  const [selected, setSelected] = useState<WorldActivity | null>(null);
  const [hovered, setHovered] = useState<WorldActivity | null>(null);
  const [resizeTick, setResizeTick] = useState(0);
  const dragRef = useRef<{ active: boolean; moved: boolean; x: number; y: number }>({
    active: false,
    moved: false,
    x: 0,
    y: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setResizeTick((t) => t + 1));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  const visibleActivities = useMemo(() => {
    return world.activities.filter((act) => {
      if (filter === 'stars') return act.kind === 'speedTrap' || act.kind === 'driftZone';
      if (filter === 'services') return act.kind === 'gasStation' || act.kind === 'safehouse';
      if (filter === 'stunts') return act.kind === 'billboard' || act.kind === 'crate';
      return true;
    });
  }, [world.activities, filter]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width));
    const h = Math.max(200, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#07111c';
    ctx.fillRect(0, 0, w, h);

    const toScreenX = (wx: number) => w * 0.5 + (wx - pan.x) * zoom;
    const toScreenY = (wz: number) => h * 0.5 + (wz - pan.z) * zoom;

    // Coastline Bayshore island silhouette
    ctx.fillStyle = '#0f1622';
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(toScreenX(0), toScreenY(0), 1120 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Soft district tints
    for (const d of DISTRICT_ZONES) {
      const dx = toScreenX(d.x);
      const dy = toScreenY(d.z);
      ctx.fillStyle = d.fill;
      ctx.beginPath();
      ctx.arc(dx, dy, d.r * zoom, 0, Math.PI * 2);
      ctx.fill();
    }

    // Roads
    ctx.lineCap = 'round';
    for (const seg of world.roads) {
      ctx.strokeStyle = seg.isHighway ? 'rgba(148, 163, 184, 0.72)' : 'rgba(203, 213, 225, 0.44)';
      ctx.lineWidth = Math.max(1.2, (seg.isHighway ? 16 : 11) * zoom);
      ctx.beginPath();
      ctx.moveTo(toScreenX(seg.x1), toScreenY(seg.z1));
      ctx.lineTo(toScreenX(seg.x2), toScreenY(seg.z2));
      ctx.stroke();
    }

    // District labels drawn above roads with soft dark outline
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    for (const d of DISTRICT_ZONES) {
      const dx = toScreenX(d.x);
      const dy = toScreenY(d.z) - 8;
      ctx.strokeText(d.name, dx, dy);
      ctx.fillText(d.name, dx, dy);
    }

    // Stunt ramps
    ctx.fillStyle = 'rgba(245, 208, 0, 0.55)';
    for (const ramp of world.ramps) {
      const rx = toScreenX(ramp.x);
      const rz = toScreenY(ramp.z);
      ctx.fillRect(rx - 2.5, rz - 2.5, 5, 5);
    }

    // Activities
    const starMap = save.bestActivityStars ?? {};
    for (const act of visibleActivities) {
      const ax = toScreenX(act.x);
      const ay = toScreenY(act.z);
      const isFocused = selected?.id === act.id || hovered?.id === act.id;
      const stars = starMap[act.id] ?? 0;

      if (act.kind === 'gasStation') {
        ctx.fillStyle = '#10b981';
        ctx.fillRect(ax - 5, ay - 5, 10, 10);
      } else if (act.kind === 'safehouse') {
        ctx.fillStyle = '#00f0ff';
        ctx.fillRect(ax - 6, ay - 6, 12, 12);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(ax - 6, ay - 6, 12, 12);
      } else if (act.kind === 'speedTrap') {
        ctx.fillStyle = stars === 3 ? '#00f0ff' : '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(ax, ay - 6);
        ctx.lineTo(ax + 6, ay);
        ctx.lineTo(ax, ay + 6);
        ctx.lineTo(ax - 6, ay);
        ctx.closePath();
        ctx.fill();
      } else if (act.kind === 'driftZone') {
        ctx.strokeStyle = stars === 3 ? '#00f0ff' : '#ff2e93';
        ctx.fillStyle = 'rgba(255, 46, 147, 0.28)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ax, ay, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = act.smashed ? 'rgba(148,163,184,0.28)' : act.kind === 'billboard' ? '#f5d000' : '#38bdf8';
        ctx.fillRect(ax - 2.5, ay - 2.5, 5, 5);
      }

      if (isFocused) {
        ctx.strokeStyle = '#f5d000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ax, ay, 11, 0, Math.PI * 2);
        ctx.stroke();
      }

      if ((act.kind === 'speedTrap' || act.kind === 'driftZone') && stars > 0) {
        ctx.fillStyle = '#f5d000';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★'.repeat(stars), ax, ay - 9);
      }
    }

    // Player chevron
    const px = toScreenX(playerX);
    const py = toScreenY(playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerHeading);
    ctx.fillStyle = '#f5d000';
    ctx.strokeStyle = '#08090d';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }, [world, save.bestActivityStars, visibleActivities, pan, zoom, playerX, playerZ, playerHeading, selected, hovered, resizeTick]);

  const pickActivityAt = (clientX: number, clientY: number): WorldActivity | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    let best: WorldActivity | null = null;
    let bestDist = 18;
    for (const act of visibleActivities) {
      const ax = rect.width * 0.5 + (act.x - pan.x) * zoom;
      const ay = rect.height * 0.5 + (act.z - pan.z) * zoom;
      const d = Math.hypot(ax - sx, ay - sy);
      if (d < bestDist) {
        bestDist = d;
        best = act;
      }
    }
    return best;
  };

  const activeInfo = selected ?? hovered;
  const activeStars = activeInfo ? save.bestActivityStars?.[activeInfo.id] ?? 0 : 0;
  const activeScore = activeInfo ? save.bestActivityScores?.[activeInfo.id] ?? 0 : 0;

  return (
    <div className="flex flex-col gap-3">
      {/* Filter & Zoom Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-telemetry">
        <div className="flex flex-wrap items-center gap-1">
          {([
            { id: 'all' as MapFilter, label: 'All' },
            { id: 'stars' as MapFilter, label: 'Speed & Drift' },
            { id: 'services' as MapFilter, label: 'Gas & Safe' },
            { id: 'stunts' as MapFilter, label: 'Smashables' },
          ]).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-2.5 py-1 uppercase font-display border cursor-pointer ${
                filter === f.id
                  ? 'bg-[#f5d000] text-[#0c0e12] border-[#f5d000]'
                  : 'border-white/15 text-slate-300 hover:bg-white/10'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Zoom out map"
            onClick={() => setZoom((z) => Math.max(0.14, z * 0.8))}
            className="w-7 h-7 border border-white/15 bg-black/45 flex items-center justify-center hover:border-[#00f0ff] cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Zoom in map"
            onClick={() => setZoom((z) => Math.min(0.9, z * 1.25))}
            className="w-7 h-7 border border-white/15 bg-black/45 flex items-center justify-center hover:border-[#00f0ff] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Center on player"
            onClick={() => setPan({ x: playerX, z: playerZ })}
            className="px-2 h-7 border border-white/15 bg-black/45 flex items-center gap-1 text-[10px] uppercase hover:border-[#f5d000] cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5 text-[#f5d000]" /> Me
          </button>
        </div>
      </div>

      {/* Interactive Map Canvas */}
      <div className="relative h-[320px] sm:h-[360px] w-full border border-white/15 overflow-hidden bg-[#07111c]">
        <canvas
          ref={canvasRef}
          data-testid="world-map-canvas"
          className="w-full h-full block cursor-grab active:cursor-grabbing"
          onPointerDown={(e) => {
            dragRef.current = { active: true, moved: false, x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            if (dragRef.current.active) {
              const dx = e.clientX - dragRef.current.x;
              const dy = e.clientY - dragRef.current.y;
              if (Math.hypot(dx, dy) > 2) dragRef.current.moved = true;
              dragRef.current.x = e.clientX;
              dragRef.current.y = e.clientY;
              setPan((p) => ({
                x: Math.max(-1050, Math.min(1050, p.x - dx / zoom)),
                z: Math.max(-1050, Math.min(1050, p.z - dy / zoom)),
              }));
            } else {
              setHovered(pickActivityAt(e.clientX, e.clientY));
            }
          }}
          onPointerUp={(e) => {
            if (!dragRef.current.moved) {
              const hit = pickActivityAt(e.clientX, e.clientY);
              setSelected(hit);
            }
            dragRef.current.active = false;
          }}
          onPointerLeave={() => {
            dragRef.current.active = false;
            setHovered(null);
          }}
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.max(0.14, Math.min(0.9, z * (e.deltaY > 0 ? 0.9 : 1.12))));
          }}
        />

        {/* Compact Legend */}
        <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap gap-2 bg-black/70 px-2 py-1 text-[9px] font-telemetry uppercase text-slate-300 border border-white/10">
          <span className="text-[#f59e0b]">◆ Trap</span>
          <span className="text-[#ff2e93]">● Drift</span>
          <span className="text-[#10b981]">■ Gas</span>
          <span className="text-[#00f0ff]">□ Safe</span>
        </div>

        {/* Inspector Card + Fast Travel */}
        {activeInfo && (
          <div className="absolute bottom-2 right-2 left-2 sm:left-auto sm:w-[270px] hud-panel p-3 text-xs font-telemetry">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-display text-sm uppercase text-white">{activeInfo.label}</div>
                <div className="text-[10px] text-slate-400 uppercase">{activeInfo.kind.replace(/([A-Z])/g, ' $1')}</div>
              </div>
              {(activeInfo.kind === 'speedTrap' || activeInfo.kind === 'driftZone') && (
                <div className="flex items-center gap-0.5 text-[#f5d000]">
                  {[1, 2, 3].map((n) => (
                    <Star
                      key={n}
                      className={`w-3.5 h-3.5 ${n <= activeStars ? 'fill-[#f5d000] text-[#f5d000]' : 'text-slate-600'}`}
                    />
                  ))}
                </div>
              )}
            </div>
            {activeInfo.kind === 'speedTrap' && activeInfo.targetSpeedMps && (
              <div className="mt-1.5 text-[10px] text-slate-300">
                PB: <span className="text-[#00f0ff] font-bold">{activeScore > 0 ? `${activeScore} MPH` : '—'}</span> · 3★:{' '}
                {Math.round(activeInfo.targetSpeedMps * 2.237)} MPH
              </div>
            )}
            {activeInfo.kind === 'driftZone' && activeInfo.targetDriftScore && (
              <div className="mt-1.5 text-[10px] text-slate-300">
                PB: <span className="text-[#ff2e93] font-bold">{activeScore > 0 ? `${activeScore.toLocaleString()} PTS` : '—'}</span> · 3★:{' '}
                {activeInfo.targetDriftScore.toLocaleString()} PTS
              </div>
            )}
            <button
              type="button"
              data-testid="map-fast-travel"
              onClick={() => onFastTravel(activeInfo.x, activeInfo.z)}
              className="mt-2.5 w-full py-1.5 bg-[#00f0ff] hover:bg-[#38e8ff] text-[#0c0e12] font-display uppercase text-[11px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Navigation className="w-3.5 h-3.5" /> Fast Travel Here
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
