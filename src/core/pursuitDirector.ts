import { CopUnit, HeatLevel, PursuitManeuver, PursuitSystemState } from './types';

export interface PursuitDirectorState {
  maneuver: PursuitManeuver;
  maneuverTimer: number;
  radioCallout: string | null;
  radioTimer: number;
  stealthActive: boolean;
  lastHeatAnnounced: HeatLevel;
  calloutCount: number;
}

const CALLOUTS: Record<PursuitManeuver, string> = {
  NONE: '',
  PURSUIT_FOLLOW: 'DISPATCH · ALL UNITS STAY ON VISUAL',
  BOX_IN: 'DISPATCH · EXECUTE BOX-IN FORMATION',
  ROLLING_ROADBLOCK: 'DISPATCH · FORMING ROLLING ROADBLOCK',
  PIT_FLANK: 'DISPATCH · INTERCEPTOR CLEARED FOR PIT',
  INTERCEPT_AMBUSH: 'DISPATCH · AHEAD AMBUSH DEPLOYED',
  HEAVY_RAM: 'DISPATCH · RHINO ENFORCER AUTHORIZED',
  CHOPPER_OVERWATCH: 'DISPATCH · AIR-ONE ON OVERWATCH',
};

export function createPursuitDirector(): PursuitDirectorState {
  return {
    maneuver: 'NONE',
    maneuverTimer: 0,
    radioCallout: null,
    radioTimer: 0,
    stealthActive: false,
    lastHeatAnnounced: 0,
    calloutCount: 0,
  };
}

/**
 * Coordinates BPD squad maneuvers across Heat 1–5 and evaluates player stealth
 * evasion (tunnel/cover + lights-off + low speed accelerates cooldown cleanly).
 */
export function stepPursuitDirector(
  director: PursuitDirectorState,
  pursuit: PursuitSystemState,
  cops: ReadonlyArray<CopUnit>,
  underCover: boolean,
  lightsOff: boolean,
  playerSpeedMps: number,
  dt: number
): { maneuverChanged: boolean; cooldownMult: number } {
  let maneuverChanged = false;
  if (director.radioTimer > 0) {
    director.radioTimer = Math.max(0, director.radioTimer - dt);
    if (director.radioTimer <= 0) director.radioCallout = null;
  }

  // Evaluate stealth mode when player breaks cover or kills headlights at low speed/tunnel
  const hiddenSpeed = Math.abs(playerSpeedMps) < 28;
  director.stealthActive = (underCover || lightsOff) && (pursuit.fsm === 'cooldown' || (pursuit.fsm === 'pursuit' && hiddenSpeed));
  const cooldownMult = director.stealthActive
    ? (underCover && lightsOff ? 2.15 : underCover ? 1.65 : 1.38)
    : 1.0;

  if (pursuit.fsm !== 'pursuit' || pursuit.heat === 0) {
    if (director.maneuver !== 'NONE') {
      director.maneuver = 'NONE';
      director.maneuverTimer = 0;
    }
    director.lastHeatAnnounced = pursuit.heat;
    return { maneuverChanged: false, cooldownMult };
  }

  if (pursuit.heat !== director.lastHeatAnnounced) {
    director.lastHeatAnnounced = pursuit.heat;
    director.radioCallout = `DISPATCH · ESCALATING TO HEAT ${pursuit.heat}`;
    director.radioTimer = 4.0;
    director.calloutCount++;
    maneuverChanged = true;
  }

  director.maneuverTimer -= dt;
  if (director.maneuverTimer <= 0) {
    director.maneuverTimer = 9.0;
    const hasRhino = cops.some((c) => c.type === 'rhino');
    const hasInterceptor = cops.some((c) => c.type === 'interceptor');
    let next: PursuitManeuver = 'PURSUIT_FOLLOW';
    if (pursuit.heat >= 5 && pursuit.chopperBeamOnPlayer) {
      next = 'CHOPPER_OVERWATCH';
    } else if (pursuit.heat >= 4 && hasRhino) {
      next = 'HEAVY_RAM';
    } else if (cops.length >= 4) {
      next = (director.calloutCount % 2 === 0) ? 'BOX_IN' : 'ROLLING_ROADBLOCK';
    } else if (pursuit.heat >= 2 && hasInterceptor) {
      next = 'PIT_FLANK';
    } else if (pursuit.heat >= 3) {
      next = 'INTERCEPT_AMBUSH';
    }

    if (next !== director.maneuver) {
      director.maneuver = next;
      director.radioCallout = CALLOUTS[next];
      director.radioTimer = 4.2;
      director.calloutCount++;
      maneuverChanged = true;
    }
  }

  return { maneuverChanged, cooldownMult };
}
