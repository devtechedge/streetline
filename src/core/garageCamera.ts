/**
 * Pure showroom camera framing for the Garage turntable.
 * Zero DOM, React, or Three.js imports so placement invariants are unit-testable.
 */

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface GarageVehicleFootprint {
  length: number;
  width: number;
  height: number;
}

export interface GarageCameraPose {
  position: Vec3Like;
  lookAt: Vec3Like;
  fov: number;
}

export const GARAGE_CAMERA_FOV = 42;
// Target vertical NDC for the car's visual center. On a 900px viewport this lands near
// y = 324px, centered between the top header (ends ~88px) and the bottom dock (starts ~575px).
export const GARAGE_TARGET_NDC_Y = 0.28;

function sub(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3Like, b: Vec3Like): Vec3Like {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(v: Vec3Like): Vec3Like {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * NDC Y (+1 top, -1 bottom) of a world point relative to a camera looking at lookAt.
 */
export function garageNdcY(point: Vec3Like, camPos: Vec3Like, lookAt: Vec3Like, fovDeg: number): number {
  const forward = normalize(sub(lookAt, camPos));
  const right = normalize(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const v = sub(point, camPos);
  const depth = dot(v, forward);
  if (depth <= 0.001) return -Infinity;
  const tanHalf = Math.tan((fovDeg * Math.PI) / 360);
  return dot(v, up) / depth / tanHalf;
}

export function computeGarageCameraPose(
  footprint: GarageVehicleFootprint,
  orbitAngle: number,
  aspect = 16 / 9,
  fovDeg = GARAGE_CAMERA_FOV
): GarageCameraPose {
  const safeAspect = Math.max(0.3, aspect);
  const halfDiag = Math.hypot(footprint.length, footprint.width) * 0.5;
  const tanHalf = Math.tan((fovDeg * Math.PI) / 360);

  // Minimum radius keeps the whole footprint inside a centered ~46% horizontal column for wide screens,
  // and scales outward on portrait phones so length never clips horizontally.
  const baseRadius = Math.max(8.4, halfDiag * 3.2);
  const widthRadius = halfDiag / (tanHalf * safeAspect * 0.46);
  const radius = Math.max(baseRadius, widthRadius);

  const camY = footprint.height * 0.45 + Math.max(1.4, footprint.length * 0.32);
  const cx = Math.sin(orbitAngle) * radius;
  const cz = Math.cos(orbitAngle) * radius;

  // Bisection on lookY so the car's visual center projects exactly to GARAGE_TARGET_NDC_Y.
  // Lower lookY pitches the camera down, lifting the car higher in frame.
  const centerPoint = { x: 0, y: footprint.height * 0.45, z: 0 };
  let lo = -20;
  let hi = 20;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) * 0.5;
    const ndc = garageNdcY(centerPoint, { x: cx, y: camY, z: cz }, { x: 0, y: mid, z: 0 }, fovDeg);
    if (ndc > GARAGE_TARGET_NDC_Y) {
      // Point is too high on screen: raise lookAt to tilt camera up and pull it down.
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const lookY = (lo + hi) * 0.5;

  return {
    position: { x: cx, y: camY, z: cz },
    lookAt: { x: 0, y: lookY, z: 0 },
    fov: fovDeg,
  };
}
