import * as THREE from 'three';
import type { BuildingCollider } from '../core/Types';

export interface CollisionResult {
  grounded: boolean;
  surfaceName: string;
  impactSpeed: number;
}

export class PhysicsSystem {
  private colliders: BuildingCollider[] = [];
  private readonly worldRadius = 1150;
  private readonly maxAltitude = 900;
  private readonly playerRadius = 0.55;
  private readonly playerHeight = 1.95;

  setColliders(colliders: BuildingCollider[]): void {
    this.colliders = colliders;
  }

  getColliders(): readonly BuildingCollider[] {
    return this.colliders;
  }

  getGroundElevation(x: number, _z: number): number {
    // Waterfront harbor bay lies east of x = 420
    if (x > 420) {
      return -1.8;
    }
    return 0;
  }

  resolveCharacter(
    position: THREE.Vector3,
    velocity: THREE.Vector3,
    dt: number,
  ): CollisionResult {
    // Integrate position
    position.addScaledVector(velocity, dt);

    // Keep within city airspace bounds with soft boundary pushback
    const distSq = position.x * position.x + position.z * position.z;
    if (distSq > this.worldRadius * this.worldRadius) {
      const dist = Math.sqrt(distSq);
      const nx = position.x / dist;
      const nz = position.z / dist;
      position.x = nx * this.worldRadius;
      position.z = nz * this.worldRadius;
      const outward = velocity.x * nx + velocity.z * nz;
      if (outward > 0) {
        velocity.x -= nx * outward;
        velocity.z -= nz * outward;
      }
    }

    if (position.y > this.maxAltitude) {
      position.y = this.maxAltitude;
      if (velocity.y > 0) velocity.y = 0;
    }

    let grounded = false;
    let surfaceName = 'Street Level';
    let impactSpeed = 0;

    const r = this.playerRadius;
    const h = this.playerHeight;

    // Resolve against nearby AABB colliders (buildings & bridge deck)
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (
        position.x + r <= b.minX ||
        position.x - r >= b.maxX ||
        position.z + r <= b.minZ ||
        position.z - r >= b.maxZ
      ) {
        continue;
      }

      if (position.y >= b.maxY + 0.15 || position.y + h <= b.minY) {
        continue;
      }

      // Check landing on rooftop / deck first when descending onto top surface
      const overlapTop = b.maxY - position.y;
      if (overlapTop >= -0.05 && overlapTop <= 1.25 && velocity.y <= 2.0) {
        if (velocity.y < -0.5) {
          impactSpeed = Math.max(impactSpeed, Math.abs(velocity.y));
        }
        position.y = b.maxY;
        if (velocity.y < 0) velocity.y = 0;
        grounded = true;
        surfaceName =
          b.district === 'bridge' ? 'Harbor Bridge Deck' : `${b.district} Rooftop`;
        continue;
      }

      // Otherwise resolve horizontal penetration along shallowest axis
      const penLeft = position.x + r - b.minX;
      const penRight = b.maxX - (position.x - r);
      const penFront = position.z + r - b.minZ;
      const penBack = b.maxZ - (position.z - r);

      const minPen = Math.min(penLeft, penRight, penFront, penBack);
      if (minPen === penLeft) {
        position.x = b.minX - r;
        if (velocity.x > 0) {
          impactSpeed = Math.max(impactSpeed, Math.abs(velocity.x));
          velocity.x = 0;
        }
      } else if (minPen === penRight) {
        position.x = b.maxX + r;
        if (velocity.x < 0) {
          impactSpeed = Math.max(impactSpeed, Math.abs(velocity.x));
          velocity.x = 0;
        }
      } else if (minPen === penFront) {
        position.z = b.minZ - r;
        if (velocity.z > 0) {
          impactSpeed = Math.max(impactSpeed, Math.abs(velocity.z));
          velocity.z = 0;
        }
      } else {
        position.z = b.maxZ + r;
        if (velocity.z < 0) {
          impactSpeed = Math.max(impactSpeed, Math.abs(velocity.z));
          velocity.z = 0;
        }
      }
    }

    // Ground / sea floor check
    const floorY = this.getGroundElevation(position.x, position.z);
    if (position.y <= floorY) {
      if (velocity.y < -0.5) {
        impactSpeed = Math.max(impactSpeed, Math.abs(velocity.y));
      }
      position.y = floorY;
      if (velocity.y < 0) velocity.y = 0;
      grounded = true;
      surfaceName = floorY < 0 ? 'Harbor Waterline' : 'Metro Avenue';
    }

    return { grounded, surfaceName, impactSpeed };
  }

  sweepCamera(
    target: THREE.Vector3,
    desiredCamPos: THREE.Vector3,
    margin = 0.45,
  ): THREE.Vector3 {
    const dir = new THREE.Vector3().subVectors(desiredCamPos, target);
    const maxDist = dir.length();
    if (maxDist < 0.001) return desiredCamPos.clone();
    dir.divideScalar(maxDist);

    let bestT = 1.0;

    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      const t = this.rayIntersectAABB(
        target,
        dir,
        maxDist,
        b.minX - margin,
        b.minY - margin,
        b.minZ - margin,
        b.maxX + margin,
        b.maxY + margin,
        b.maxZ + margin,
      );
      if (t !== null && t < bestT) {
        bestT = t;
      }
    }

    const out = target.clone().addScaledVector(dir, maxDist * Math.max(0.22, bestT));
    const groundAtCam = this.getGroundElevation(out.x, out.z) + 0.55;
    if (out.y < groundAtCam) out.y = groundAtCam;
    return out;
  }

  raycastWorld(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist = 180,
  ): { point: THREE.Vector3; hitLabel: string } {
    const normDir = dir.clone().normalize();
    let bestDist = maxDist;
    let hitLabel = 'Airspace Waypoint';

    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      const t = this.rayIntersectAABB(
        origin,
        normDir,
        maxDist,
        b.minX,
        b.minY,
        b.minZ,
        b.maxX,
        b.maxY,
        b.maxZ,
      );
      if (t !== null) {
        const dist = t * maxDist;
        if (dist < bestDist && dist > 1.5) {
          bestDist = dist;
          hitLabel = b.district === 'bridge' ? 'Harbor Bridge' : `${b.district} Structure`;
        }
      }
    }

    // Check ground plane intersection (y = 0)
    if (normDir.y < -0.01 && origin.y > 0.2) {
      const groundT = -origin.y / normDir.y;
      if (groundT > 1.5 && groundT < bestDist) {
        bestDist = groundT;
        hitLabel = 'Metro Surface';
      }
    }

    return {
      point: origin.clone().addScaledVector(normDir, bestDist),
      hitLabel,
    };
  }

  private rayIntersectAABB(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): number | null {
    let tmin = 0;
    let tmax = maxDist;

    const axes: [number, number, number, number][] = [
      [origin.x, dir.x, minX, maxX],
      [origin.y, dir.y, minY, maxY],
      [origin.z, dir.z, minZ, maxZ],
    ];

    for (const [o, d, mn, mx] of axes) {
      if (Math.abs(d) < 1e-6) {
        if (o < mn || o > mx) return null;
      } else {
        let t1 = (mn - o) / d;
        let t2 = (mx - o) / d;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) return null;
      }
    }

    if (tmin <= 0 || tmin >= maxDist) return null;
    return tmin / maxDist;
  }
}
