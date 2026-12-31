import { createDriftZoneTracker, stepDriftZoneActivity } from '../core/activities';
import { addHeat } from '../core/ai';
import { addSpeedPassXp, bankSessionCash, incrementContract, recordActivityStars } from '../core/economy';
import { addBurstCharge } from '../core/nitrous';
import { PursuitSystemState, SaveDataV1, VehicleState } from '../core/types';
import { BayshoreWorld, computeActivityStars } from '../core/world';
import { LinkupState, recordLinkupSmash } from '../core/modes/linkup';
import { TakeoverState, awardTakeoverPoints } from '../core/modes/takeover';
import { ProceduralAudioEngine } from './audio';
import { CityMeshBundle } from './cityMesh';
import { StreetlineRenderer } from './renderer';
import { StreetArtVfxSystem } from './vfx';

export interface ActivityCallbacks {
  pushPopup: (label: string, value: string | undefined, color: string) => void;
  onSaveChanged: (save: SaveDataV1) => void;
}

/**
 * Evaluates Bayshore world activities: Gas Station repair bays, Safehouse cash banking,
 * Smashables (billboards/crates), Speed Traps (1-3★), and Drift Zones (live accumulator + 1-3★).
 */
export class ActivityTracker {
  private lastSpeedTrapHit: Record<string, number> = {};
  private driftZone = createDriftZoneTracker();
  public activeDriftLabel: string | null = null;
  public activeDriftScore = 0;
  public activeDriftTarget = 0;

  public resetDriftZone(): void {
    this.driftZone = createDriftZoneTracker();
    this.activeDriftLabel = null;
    this.activeDriftScore = 0;
    this.activeDriftTarget = 0;
  }

  public step(
    dt: number,
    simTime: number,
    world: BayshoreWorld,
    player: VehicleState,
    save: SaveDataV1,
    pursuit: PursuitSystemState,
    city: CityMeshBundle,
    renderer: StreetlineRenderer,
    vfx: StreetArtVfxSystem,
    audio: ProceduralAudioEngine,
    takeover: TakeoverState | null,
    linkup: LinkupState | null,
    burstMult: number,
    cb: ActivityCallbacks
  ): void {
    let saveDirty = false;

    for (let i = 0; i < world.activities.length; i++) {
      const act = world.activities[i];
      const d = Math.hypot(act.x - player.x, act.z - player.z);
      if (act.kind === 'gasStation' && d < act.radius) {
        if (player.hp < player.maxHp || player.puncturedTimer > 0) {
          player.hp = player.maxHp;
          player.puncturedTimer = 0;
          player.nitrous.standard = 100;
          cb.pushPopup('REPAIRED!', 'FULL HP & NITROUS', '#10b981');
          audio.playBurstChime(1, 'arcade');
        }
        if (pursuit.fsm === 'cooldown' && !pursuit.gasStationUsedThisCooldown.includes(act.id)) {
          pursuit.gasStationUsedThisCooldown.push(act.id);
          pursuit.cooldownTimer += pursuit.cooldownDuration * 0.4;
          cb.pushPopup('COOLING DOWN', '-40% TIMER', '#00f0ff');
        }
      } else if (act.kind === 'safehouse' && d < act.radius && pursuit.fsm !== 'pursuit' && save.unbankedCash > 0) {
        const banked = bankSessionCash(save, 0);
        cb.pushPopup('CASH BANKED!', `+$${banked.toLocaleString()}`, '#10b981');
        audio.playBurstChime(2, 'arcade');
        saveDirty = true;
      } else if ((act.kind === 'billboard' || act.kind === 'crate') && !act.smashed && d < act.radius + 1.8) {
        act.smashed = true;
        const m = city.smashMeshes.get(act.id);
        if (m) m.visible = false;
        addBurstCharge(player.nitrous, 52, 'smash', burstMult);
        save.unbankedCash += 500;
        addHeat(pursuit, 12);
        renderer.addShake(0.28);
        audio.playCrash(0.55);
        vfx.emitImpactSparks(act.x, 1.2, act.z, 18);
        vfx.emitDebris(act.x, 0.8, act.z, act.kind === 'crate' ? '#ea580c' : '#38bdf8', 14);
        cb.pushPopup('SMASHED!', '+$500', '#ff2e93');
        incrementContract(save, 'smashables', 1);
        if (takeover) awardTakeoverPoints(takeover, 1500, 1);
        if (linkup) recordLinkupSmash(linkup);
      } else if (act.kind === 'speedTrap' && d < act.radius && Math.abs(player.speed) > 25) {
        const last = this.lastSpeedTrapHit[act.id] ?? 0;
        if (simTime - last > 8) {
          this.lastSpeedTrapHit[act.id] = simTime;
          const speedMps = Math.abs(player.speed);
          const mph = Math.round(speedMps * 2.237);
          const stars = computeActivityStars(act, speedMps);
          const isNewStar = stars > 0 && recordActivityStars(save, act.id, stars);
          const prevScore = save.bestActivityScores?.[act.id] ?? 0;
          const isNewScore = mph > prevScore;
          if (isNewScore) {
            save.bestActivityScores = { ...(save.bestActivityScores ?? {}), [act.id]: mph };
          }
          const cash = mph * (12 + stars * 6);
          save.unbankedCash += cash;
          if (stars > 0) addSpeedPassXp(save, 60 * stars);
          const starStr = stars > 0 ? ` ${'★'.repeat(stars)}` : '';
          cb.pushPopup(
            isNewStar || isNewScore ? `NEW PB${starStr}` : `SPEED TRAP${starStr}`,
            `${mph} MPH · +$${cash}`,
            stars === 3 ? '#00f0ff' : '#ff5f00'
          );
          if (stars !== 0) audio.playStarChime(stars);
          else audio.playBeep(880, 0.14);
          if (isNewStar || isNewScore) saveDirty = true;
        }
      }
    }

    // Live Drift Zone accumulator & 1-3 star completion
    const dz = stepDriftZoneActivity(
      this.driftZone,
      world.activities,
      player.x,
      player.z,
      player.speed,
      player.driftAngleDeg,
      player.drifting,
      dt
    );
    if (dz.completed && dz.activity) {
      const prevScore = save.bestActivityScores?.[dz.activity.id] ?? 0;
      const isNewScore = dz.score > prevScore;
      if (isNewScore) {
        save.bestActivityScores = { ...(save.bestActivityScores ?? {}), [dz.activity.id]: dz.score };
      }
      const isNewStar = dz.stars > 0 && recordActivityStars(save, dz.activity.id, dz.stars);
      const cash = Math.round(dz.score * 0.45 + dz.stars * 850);
      save.unbankedCash += cash;
      if (dz.stars > 0) addSpeedPassXp(save, 85 * dz.stars);
      const starStr = dz.stars > 0 ? ` ${'★'.repeat(dz.stars)}` : '';
      cb.pushPopup(
        isNewStar || isNewScore ? `DRIFT PB${starStr}` : `DRIFT ZONE${starStr}`,
        `${dz.score.toLocaleString()} PTS · +$${cash}`,
        dz.stars === 3 ? '#00f0ff' : '#ff2e93'
      );
      if (dz.stars !== 0) audio.playStarChime(dz.stars);
      else audio.playBeep(760, 0.12);
      this.activeDriftLabel = null;
      this.activeDriftScore = 0;
      this.activeDriftTarget = 0;
      if (isNewStar || isNewScore) saveDirty = true;
    } else if (dz.activity) {
      this.activeDriftLabel = dz.activity.label;
      this.activeDriftScore = dz.score;
      this.activeDriftTarget = dz.activity.targetDriftScore ?? 2500;
    } else {
      this.activeDriftLabel = null;
      this.activeDriftScore = 0;
      this.activeDriftTarget = 0;
    }

    if (saveDirty) {
      cb.onSaveChanged({ ...save });
    }
  }
}
