import { RoadblockDef, VehicleState } from '../core/types';
import { stepRoadblockCollisions } from '../core/ai';
import { ProceduralAudioEngine } from './audio';
import { StreetArtVfxSystem } from './vfx';

export interface PursuitCueCallbacks {
  onPopup: (label: string, value: string | undefined, color: string) => void;
  onShake: (amount: number) => void;
}

/**
 * Coordinates tactical pursuit cues, police dispatch chatter blips,
 * and roadblock breach/impact feedback outside the monolithic game loop.
 */
export class PursuitCoordinator {
  private lastHeat = 0;
  private lastChopperActive = false;
  private lastRoadblockCount = 0;

  public reset(): void {
    this.lastHeat = 0;
    this.lastChopperActive = false;
    this.lastRoadblockCount = 0;
  }

  public syncAudioCues(
    heat: number,
    chopperActive: boolean,
    roadblockCount: number,
    audio: ProceduralAudioEngine,
    cbs: PursuitCueCallbacks
  ): void {
    if (heat > this.lastHeat && heat >= 2) {
      audio.playDispatchChatter('heat');
      cbs.onPopup(`HEAT ${heat}`, 'BPD ESCALATION', heat >= 4 ? '#ff1f5a' : '#f5d000');
    }
    this.lastHeat = heat;

    if (chopperActive && !this.lastChopperActive) {
      audio.playDispatchChatter('chopper');
      cbs.onPopup('CHOPPER INBOUND', 'FIND COVER', '#ff1f5a');
    }
    this.lastChopperActive = chopperActive;

    if (roadblockCount > this.lastRoadblockCount) {
      audio.playDispatchChatter('roadblock');
      cbs.onPopup('ROADBLOCK AHEAD', 'AIM FOR GAP', '#ff5f00');
    }
    this.lastRoadblockCount = roadblockCount;
  }

  public handleRoadblockCollisions(
    roadblocks: RoadblockDef[],
    player: VehicleState,
    audio: ProceduralAudioEngine,
    vfx: StreetArtVfxSystem,
    cbs: PursuitCueCallbacks
  ): number {
    const hits = stepRoadblockCollisions(roadblocks, player);
    let maxHitStop = 0;
    for (const hit of hits) {
      if (hit.breachedGap) {
        audio.playCrash(0.45);
        vfx.emitDebris(player.x, 0.8, player.z, '#f5d000', 12);
        vfx.emitImpactSparks(player.x, 0.6, player.z, 10);
        cbs.onShake(0.28);
        cbs.onPopup('ROADBLOCK BREACH!', 'CLEAN GAP', '#f5d000');
      } else {
        audio.playCrash(Math.min(1, hit.impactStrength / 32));
        vfx.emitImpactSparks(player.x, 0.9, player.z, 18);
        vfx.emitDebris(player.x, 0.9, player.z, '#ff5f00', 10);
        cbs.onShake(Math.min(0.75, hit.impactStrength * 0.025));
        cbs.onPopup('BARRIER IMPACT!', '-HP', '#ff1f5a');
        if (hit.impactStrength > 18) maxHitStop = 0.036;
      }
    }
    return maxHitStop;
  }
}
