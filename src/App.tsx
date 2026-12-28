'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GameModeId, GamePhase, HotPursuitRole, HudSnapshot, ModeResultSummary, SaveDataV1 } from './core/types';
import { decodeBuildCode } from './core/customize';
import { BayshoreWorld } from './core/world';
import { StreetlineGameEngine } from './engine/gameEngine';
import { loadSaveData, persistSaveData, resetSaveData } from './storage';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { TitleScreen } from './ui/TitleScreen';
import { Hud } from './ui/Hud';
import { Garage } from './ui/Garage';
import { MapOverlay } from './ui/MapOverlay';
import { PauseModal, ResultModal } from './ui/PauseModal';

function StreetlineShell() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<StreetlineGameEngine | null>(null);
  const phaseRef = useRef<GamePhase>('title');

  const [save, setSave] = useState<SaveDataV1>(() => loadSaveData());
  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [world, setWorld] = useState<BayshoreWorld | null>(null);
  const [result, setResult] = useState<ModeResultSummary | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const applySave = useCallback((next: SaveDataV1, rebuildMesh = false) => {
    setSave(next);
    persistSaveData(next);
    engineRef.current?.updateSave(next, rebuildMesh);
  }, []);

  const handleOpenGarage = useCallback(() => {
    setPhase('garage');
    engineRef.current?.setPhase('garage');
  }, []);

  const handleOpenMap = useCallback(() => {
    setPhase((prev) => {
      const next = prev === 'map' ? 'playing' : 'map';
      engineRef.current?.setPhase(next);
      return next;
    });
  }, []);

  const handleTogglePause = useCallback(() => {
    setPhase((prev) => {
      const next = prev === 'paused' ? 'playing' : 'paused';
      engineRef.current?.setPhase(next);
      return next;
    });
  }, []);

  // Mount WebGL2 engine once cleanly outside React HUD reconciliation
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    let initialSave = loadSaveData();

    // Check optional shareable URL hash build import (#build=SL1:...)
    if (typeof window !== 'undefined' && window.location.hash.includes('build=')) {
      const decoded = decodeBuildCode(window.location.hash);
      if (decoded) {
        initialSave = {
          ...initialSave,
          customizations: {
            ...initialSave.customizations,
            [decoded.vehicleId]: decoded.customization,
          },
        };
        persistSaveData(initialSave);
      }
    }

    setSave(initialSave);

    const engine = new StreetlineGameEngine(el, initialSave, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onResult: (summary) => {
        setResult(summary);
        setPhase('result');
      },
      onSaveChanged: (next) => {
        setSave(next);
        persistSaveData(next);
      },
      onOpenGarage: handleOpenGarage,
      onOpenMap: handleOpenMap,
      onTogglePause: handleTogglePause,
    });
    engineRef.current = engine;
    setWorld(engine.world);

    const autostart =
      typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostart') === '1';

    if (autostart) {
      engine.startFreeRoam();
      setPhase('playing');
      document.body.dataset.state = 'playing';
    } else {
      engine.setPhase('title');
      setPhase('title');
      document.body.dataset.state = 'title';
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleOpenGarage, handleOpenMap, handleTogglePause]);

  // Title Enter/Space quick-start handshake
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phaseRef.current === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        engineRef.current?.startFreeRoam();
        setPhase('playing');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleLaunchMode = (
    mode: GameModeId,
    options?: {
      courseId?: string;
      sideBetRival?: string | null;
      sideBetAmount?: number;
      hotPursuitRole?: HotPursuitRole;
    }
  ) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setResult(null);
    engineRef.current?.startMode(mode, options);
    setPhase('playing');
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0c0e12]">
      {/* Isolated WebGL2 Canvas Mount */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {/* Title Screen */}
      {phase === 'title' && hud && (
        <TitleScreen
          bankedCash={save.bankedCash}
          vehicleName={hud.vehicleName}
          tier={hud.tier}
          pi={hud.pi}
          onFreeRoam={() => handleLaunchMode('freeRoam')}
          onPlayEvent={() => {
            setPhase('map');
            engineRef.current?.setPhase('map');
          }}
          onGarage={handleOpenGarage}
          onLockdown={() => handleLaunchMode('lockdown')}
        />
      )}

      {/* Active Gameplay HUD */}
      {phase === 'playing' && hud && world && (
        <Hud
          hud={hud}
          world={world}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onToggleCloaked={() => engineRef.current?.toggleCloakedTags()}
          onToggleSpeedUnit={() => engineRef.current?.toggleSpeedUnit()}
          onOpenMap={() => {
            setPhase('map');
            engineRef.current?.setPhase('map');
          }}
          onTogglePause={() => {
            setPhase('paused');
            engineRef.current?.setPhase('paused');
          }}
          onResetCar={() => engineRef.current?.resetPlayerVehicle()}
          onOpenGarage={handleOpenGarage}
          onTouchInput={(patch) => engineRef.current?.setTouchInput(patch)}
        />
      )}

      {/* Garage Studio Turntable */}
      {phase === 'garage' && (
        <Garage
          save={save}
          onUpdateSave={applySave}
          onPreviewRev={(ex) => engineRef.current?.audio.previewRev(ex)}
          onClose={() => {
            engineRef.current?.setPhase('playing');
            setPhase('playing');
          }}
        />
      )}

      {/* Full-City Map & All 7 Modes Overlay */}
      {phase === 'map' && (
        <MapOverlay
          save={save}
          onLaunchMode={handleLaunchMode}
          onUpdateSave={(next) => applySave(next, false)}
          onResetSave={() => {
            const fresh = resetSaveData();
            applySave(fresh, true);
          }}
          onClose={() => {
            const next: GamePhase = hud?.mode === 'freeRoam' ? 'playing' : 'playing';
            engineRef.current?.setPhase(next);
            setPhase(next);
          }}
        />
      )}

      {/* Pause Modal */}
      {phase === 'paused' && (
        <PauseModal
          onResume={() => {
            engineRef.current?.setPhase('playing');
            setPhase('playing');
          }}
          onRestart={() => {
            engineRef.current?.restartCurrentEvent();
            setPhase('playing');
          }}
          onGarage={handleOpenGarage}
          onMap={() => {
            setPhase('map');
            engineRef.current?.setPhase('map');
          }}
          onTitle={() => {
            engineRef.current?.setPhase('title');
            setPhase('title');
          }}
        />
      )}

      {/* Event Result / Victory / Busted / Extracted Modal */}
      {phase === 'result' && result && (
        <ResultModal
          summary={result}
          onPlayAgain={() => {
            setResult(null);
            engineRef.current?.restartCurrentEvent();
            setPhase('playing');
          }}
          onFreeRoam={() => handleLaunchMode('freeRoam')}
          onGarage={handleOpenGarage}
          onMap={() => {
            setPhase('map');
            engineRef.current?.setPhase('map');
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StreetlineShell />
    </ErrorBoundary>
  );
}
