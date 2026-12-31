'use client';

import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { GameModeId, GamePhase, HotPursuitRole, HudSnapshot, ModeResultSummary, SaveDataV1 } from './core/types';
import { decodeBuildCode } from './core/customize';
import { BayshoreWorld } from './core/world';
import { StreetlineGameEngine } from './engine/gameEngine';
import { loadSaveData, persistSaveData, resetSaveData } from './storage';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { TitleScreen } from './ui/TitleScreen';
import { Hud } from './ui/Hud';
import { PauseModal, ResultModal } from './ui/PauseModal';

const Garage = lazy(() => import('./ui/Garage').then((m) => ({ default: m.Garage })));
const MapOverlay = lazy(() => import('./ui/MapOverlay').then((m) => ({ default: m.MapOverlay })));
const PhotoModeOverlay = lazy(() => import('./ui/PhotoModeOverlay').then((m) => ({ default: m.PhotoModeOverlay })));

function StreetlineShell() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<StreetlineGameEngine | null>(null);
  const phaseRef = useRef<GamePhase>('title');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const [save, setSave] = useState<SaveDataV1>(() => loadSaveData());
  const saveRef = useRef<SaveDataV1>(save);
  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [world, setWorld] = useState<BayshoreWorld | null>(null);
  const [result, setResult] = useState<ModeResultSummary | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [photoState, setPhotoState] = useState({
    fov: 44,
    tiltDeg: 0,
    exposureBias: 0,
    vignette: true,
    letterbox: false,
    grid: false,
    headlights: true,
  });

  const recordingSupported =
    typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';

  const handleCapturePhoto = useCallback((): boolean => {
    const dataUrl = engineRef.current?.capturePhotoDataUrl();
    if (!dataUrl) return false;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `streetline-photo-${Date.now()}.png`;
    a.click();
    return true;
  }, []);

  const handleToggleRecord = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    const canvas = engineRef.current?.getCanvas();
    if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') return;
    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `streetline-clip-${Date.now()}.webm`;
          a.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        }
        stream.getTracks().forEach((t) => t.stop());
      };
      recorder.start();
      recorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      setIsRecording(false);
    }
  }, []);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  const applySave = useCallback((next: SaveDataV1, rebuildMesh = false) => {
    setSave(next);
    persistSaveData(next);
    engineRef.current?.updateSave(next, rebuildMesh);
  }, []);

  const handleImportBuildCode = useCallback(
    (code: string): boolean => {
      const decoded = decodeBuildCode(code);
      if (!decoded) return false;
      const cur = saveRef.current;
      const next: SaveDataV1 = {
        ...cur,
        selectedVehicleId: cur.ownedVehicleIds.includes(decoded.vehicleId)
          ? decoded.vehicleId
          : cur.selectedVehicleId,
        customizations: {
          ...cur.customizations,
          [decoded.vehicleId]: decoded.customization,
        },
      };
      applySave(next, true);
      setPhase('garage');
      engineRef.current?.setPhase('garage');
      return true;
    },
    [applySave]
  );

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

    if (typeof window !== 'undefined' && window.location.hash.includes('ghost=')) {
      const m = window.location.hash.match(/ghost=([^&]+)/);
      if (m?.[1]) engine.importGhostCode(decodeURIComponent(m[1]));
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleOpenGarage, handleOpenMap, handleTogglePause]);

  // Live URL hash build-code (#build=SL1:...) and ghost challenge (#ghost=G1:...) imports
  useEffect(() => {
    const onHashChange = () => {
      if (typeof window === 'undefined') return;
      if (window.location.hash.includes('build=')) {
        handleImportBuildCode(window.location.hash);
      }
      if (window.location.hash.includes('ghost=')) {
        const m = window.location.hash.match(/ghost=([^&]+)/);
        if (m?.[1]) engineRef.current?.importGhostCode(decodeURIComponent(m[1]));
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [handleImportBuildCode]);

  // Title Enter/Space quick-start handshake (ignore text inputs such as Paste Build Code)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') return;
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
      isQualifier?: boolean;
      isGrand?: boolean;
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
          onImportBuildCode={handleImportBuildCode}
        />
      )}

      {/* Active Gameplay HUD */}
      {phase === 'playing' && hud && world && !hud.photoModeActive && (
        <Hud
          hud={hud}
          world={world}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onToggleCloaked={() => engineRef.current?.toggleCloakedTags()}
          onToggleSpeedUnit={() => engineRef.current?.toggleSpeedUnit()}
          onToggleMinimalHud={() => engineRef.current?.toggleMinimalHud()}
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
          onReplayTogglePause={() => engineRef.current?.setReplayPaused(!(hud.replayPaused ?? false))}
          onReplaySpeed={(speed) => engineRef.current?.setReplaySpeed(speed)}
          onReplayScrub={(norm) => engineRef.current?.scrubReplay(norm)}
          onReplayCamera={(mode) => engineRef.current?.setReplayCamera(mode)}
          onReplayToggleLetterbox={() => engineRef.current?.toggleReplayLetterbox()}
          onReplayExit={() => engineRef.current?.exitReplay()}
        />
      )}

      {/* Interactive Photo Mode Overlay */}
      {phase === 'playing' && hud?.photoModeActive && (
        <Suspense fallback={null}>
          <PhotoModeOverlay
            fov={photoState.fov}
            tiltDeg={photoState.tiltDeg}
            exposureBias={photoState.exposureBias}
            vignette={photoState.vignette}
            letterbox={photoState.letterbox}
            grid={photoState.grid}
            headlights={photoState.headlights}
            timeOfDay={hud.timeOfDay}
            weather={hud.weatherPreset ?? 'clear'}
            onOrbit={(dx, dy) => engineRef.current?.orbitPhotoMode(dx, dy)}
            onZoom={(d) => engineRef.current?.zoomPhotoMode(d)}
            onPatch={(patch) => {
              setPhotoState((prev) => ({ ...prev, ...patch }));
              engineRef.current?.patchPhotoMode(patch);
            }}
            onTimeOfDay={(tod) => engineRef.current?.setTimeOfDay(tod)}
            onWeather={(w) => engineRef.current?.setWeather(w)}
            onCapture={() => {
              handleCapturePhoto();
            }}
            onExit={() => engineRef.current?.exitPhotoMode()}
          />
        </Suspense>
      )}

      {/* Garage Studio Turntable */}
      {phase === 'garage' && (
        <Suspense fallback={null}>
          <Garage
            save={save}
            onUpdateSave={applySave}
            onPreviewRev={(ex) => engineRef.current?.audio.previewRev(ex)}
            onClose={() => {
              engineRef.current?.setPhase('playing');
              setPhase('playing');
            }}
          />
        </Suspense>
      )}

      {/* Full-City Map & All 7 Modes Overlay */}
      {phase === 'map' && (
        <Suspense fallback={null}>
          <MapOverlay
            save={save}
            world={world}
            playerX={hud?.playerX ?? 0}
            playerZ={hud?.playerZ ?? 42}
            playerHeading={hud?.playerHeading ?? 0}
            onFastTravel={(x, z) => {
              engineRef.current?.fastTravelTo(x, z);
              setPhase('playing');
            }}
            onLaunchMode={handleLaunchMode}
            onUpdateSave={(next) => applySave(next, false)}
            onResetSave={() => {
              const fresh = resetSaveData();
              applySave(fresh, true);
            }}
            onGamepadBindingsChange={(bindings) => engineRef.current?.setGamepadBindings(bindings)}
            onImportGhostCode={(code) => engineRef.current?.importGhostCode(code) ?? false}
            onClose={() => {
              const next: GamePhase = hud?.mode === 'freeRoam' ? 'playing' : 'playing';
              engineRef.current?.setPhase(next);
              setPhase(next);
            }}
          />
        </Suspense>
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
          onEnterPhotoMode={() => {
            engineRef.current?.setPhase('playing');
            engineRef.current?.enterPhotoMode();
            const st = engineRef.current?.getPhotoModeState();
            if (st) {
              setPhotoState({
                fov: st.fov,
                tiltDeg: st.tiltDeg,
                exposureBias: st.exposureBias,
                vignette: st.vignette,
                letterbox: st.letterbox,
                grid: Boolean(st.grid),
                headlights: st.headlights ?? true,
              });
            }
            setPhase('playing');
          }}
          onEnterReplay={() => {
            engineRef.current?.setPhase('playing');
            engineRef.current?.enterReplay();
            setPhase('playing');
          }}
          replayAvailable={(hud?.replayDuration ?? 0) > 0.5}
          onCapturePhoto={handleCapturePhoto}
          isRecording={isRecording}
          recordingSupported={recordingSupported}
          onToggleRecord={handleToggleRecord}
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
