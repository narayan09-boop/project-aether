import * as THREE from 'three';
import type { BuildingCollider, QualityLevel } from '../core/Types';

interface TrafficCar {
  axis: 'x' | 'z';
  lanePos: number;
  coord: number;
  speed: number;
  y: number;
}

export class EnvironmentManager {
  readonly group = new THREE.Group();
  readonly colliders: BuildingCollider[] = [];

  private sunLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyMat: THREE.ShaderMaterial;
  private glassWindowMat: THREE.MeshStandardMaterial;
  private cloudGroup = new THREE.Group();
  private trafficMesh: THREE.InstancedMesh | null = null;
  private trafficCars: TrafficCar[] = [];
  private beaconMat: THREE.MeshBasicMaterial;
  private dummy = new THREE.Object3D();
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;

    // Generate procedural IBL environment map for metallic PBR reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(
      new THREE.SphereGeometry(50, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x8db9e6, side: THREE.BackSide }),
    );
    envScene.add(envSky);
    const envGround = new THREE.Mesh(
      new THREE.CircleGeometry(45, 24),
      new THREE.MeshBasicMaterial({ color: 0x3b4452 }),
    );
    envGround.rotation.x = -Math.PI / 2;
    envGround.position.y = -4;
    envScene.add(envGround);
    const envSun = new THREE.Mesh(
      new THREE.SphereGeometry(4, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff5e0 }),
    );
    envSun.position.set(18, 28, 12);
    envScene.add(envSun);
    const envTarget = pmrem.fromScene(envScene, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.9;
    pmrem.dispose();

    // Sky dome shader
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color(0x1f4e8c) },
        uHorizon: { value: new THREE.Color(0x9fc5e8) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
        uSunColor: { value: new THREE.Color(0xfff1d6) },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldDir;
        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          col += uSunColor * (pow(sunDot, 16.0) * 0.28 + pow(sunDot, 220.0) * 1.1);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(2200, 32, 18), this.skyMat);
    this.group.add(skyDome);

    // Lighting
    this.hemiLight = new THREE.HemisphereLight(0xd2e8ff, 0x4b5563, 1.35);
    this.group.add(this.hemiLight);

    this.fillLight = new THREE.DirectionalLight(0xaad0ff, 0.75);
    this.fillLight.position.set(-220, 180, -180);
    this.group.add(this.fillLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4e0, 2.8);
    this.sunLight.position.set(220, 360, 180);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 1100;
    const d = 260;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    scene.fog = new THREE.FogExp2(0x9fc5e8, 0.00072);

    this.beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });

    // Procedural materials
    const windowTex = this.createWindowTexture();
    this.glassWindowMat = new THREE.MeshStandardMaterial({
      map: windowTex,
      emissiveMap: windowTex,
      emissive: new THREE.Color(0xa6d4ff),
      emissiveIntensity: 0.25,
      metalness: 0.78,
      roughness: 0.18,
    });

    this.buildTerrainAndWater();
    this.buildCityGrid();
    this.buildBridge();
    this.buildMountains();
    this.buildClouds();
    this.buildTraffic();

    scene.add(this.group);
  }

  applyQuality(level: QualityLevel): void {
    if (level === 'low') {
      this.sunLight.castShadow = false;
      this.cloudGroup.visible = false;
      if (this.trafficMesh) this.trafficMesh.count = 35;
    } else if (level === 'medium') {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.cloudGroup.visible = true;
      if (this.trafficMesh) this.trafficMesh.count = 75;
    } else {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.cloudGroup.visible = true;
      if (this.trafficMesh) this.trafficMesh.count = this.trafficCars.length;
    }
  }

  update(dt: number, playerPos: THREE.Vector3, timeOfDayHours: number, timeS: number): void {
    // Keep directional shadow frustum centered near player
    this.sunLight.target.position.set(playerPos.x, 0, playerPos.z);
    this.sunLight.target.updateMatrixWorld();

    // Update sun arc based on timeOfDayHours (0..24)
    const sunAngle = ((timeOfDayHours - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(sunAngle);
    const sunX = Math.cos(sunAngle) * 0.72;
    const sunZ = 0.42;
    const sunDir = new THREE.Vector3(sunX, sunY, sunZ).normalize();

    this.sunLight.position
      .copy(playerPos)
      .addScaledVector(sunDir.clone().setY(Math.max(0.15, sunDir.y)), 420);
    this.skyMat.uniforms.uSunDir.value.copy(sunDir);

    const dayFactor = THREE.MathUtils.clamp((sunY + 0.15) / 0.65, 0, 1);
    const goldenFactor = THREE.MathUtils.clamp(1 - Math.abs(sunY) * 3.5, 0, 1);

    const zenithDay = new THREE.Color(0x1b4e8f);
    const zenithNight = new THREE.Color(0x060b18);
    const horizonDay = new THREE.Color(0x9fc4e6);
    const horizonGolden = new THREE.Color(0xe68d62);
    const horizonNight = new THREE.Color(0x101a2e);

    const zenith = zenithNight.clone().lerp(zenithDay, dayFactor);
    const horizon = horizonNight
      .clone()
      .lerp(horizonDay, dayFactor)
      .lerp(horizonGolden, goldenFactor * 0.65);

    this.skyMat.uniforms.uZenith.value.copy(zenith);
    this.skyMat.uniforms.uHorizon.value.copy(horizon);
    this.sunLight.intensity = THREE.MathUtils.lerp(0.3, 2.8, dayFactor);
    this.fillLight.intensity = THREE.MathUtils.lerp(0.25, 0.85, dayFactor);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.45, 1.35, dayFactor);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.35, 0.95, dayFactor);
    this.glassWindowMat.emissiveIntensity = THREE.MathUtils.lerp(1.15, 0.12, dayFactor);

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(horizon);
    }

    // Pulse aircraft warning beacons
    const pulse = 0.5 + 0.5 * Math.sin(timeS * 4.2);
    this.beaconMat.color.setRGB(0.4 + 0.6 * pulse, 0.08, 0.08);

    // Drift cloud deck gently
    for (let i = 0; i < this.cloudGroup.children.length; i++) {
      const c = this.cloudGroup.children[i];
      c.position.x += dt * (2.5 + (i % 3) * 0.8);
      if (c.position.x > 1400) c.position.x = -1400;
    }

    // Advance instanced traffic
    if (this.trafficMesh) {
      const activeCount = this.trafficMesh.count;
      for (let i = 0; i < activeCount; i++) {
        const car = this.trafficCars[i];
        car.coord += car.speed * dt;
        if (car.coord > 520) car.coord = -520;
        if (car.coord < -520) car.coord = 520;

        if (car.axis === 'x') {
          this.dummy.position.set(car.coord, car.y, car.lanePos);
          this.dummy.rotation.set(0, car.speed > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
        } else {
          this.dummy.position.set(car.lanePos, car.y, car.coord);
          this.dummy.rotation.set(0, car.speed > 0 ? 0 : Math.PI, 0);
        }
        this.dummy.updateMatrix();
        this.trafficMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.trafficMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private buildTerrainAndWater(): void {
    const roadTex = this.createAsphaltTexture();
    const groundMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.85,
      metalness: 0.1,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1800, 2200), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(-480, 0, 0);
    ground.receiveShadow = true;
    this.group.add(ground);

    // Waterfront promenade wall
    const seawall = new THREE.Mesh(
      new THREE.BoxGeometry(8, 3, 2200),
      new THREE.MeshStandardMaterial({ color: 0x454c57, roughness: 0.85 }),
    );
    seawall.position.set(420, -0.5, 0);
    seawall.receiveShadow = true;
    this.group.add(seawall);

    // Bay water east of x = 420
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0f2d46,
      metalness: 0.85,
      roughness: 0.16,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 3400), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(1620, -1.8, 0);
    this.group.add(water);

    // Central Park greenway (x: -360..-170, z: -120..120)
    const park = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 230),
      new THREE.MeshStandardMaterial({ color: 0x264b2c, roughness: 0.95 }),
    );
    park.rotation.x = -Math.PI / 2;
    park.position.set(-270, 0.04, 0);
    park.receiveShadow = true;
    this.group.add(park);

    // Park reflecting pond
    const pond = new THREE.Mesh(
      new THREE.CircleGeometry(32, 24),
      new THREE.MeshStandardMaterial({ color: 0x1a4866, metalness: 0.85, roughness: 0.12 }),
    );
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(-270, 0.07, 0);
    this.group.add(pond);

    // Instanced trees in park
    const treeCount = 80;
    const crownGeo = new THREE.ConeGeometry(3.2, 8.5, 7);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x24542d, roughness: 0.9 });
    const trees = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
    let idx = 0;
    for (let i = 0; i < treeCount; i++) {
      const tx = -345 + ((i * 53) % 150);
      const tz = -105 + ((i * 89) % 210);
      if (Math.hypot(tx + 270, tz) < 40) continue;
      this.dummy.position.set(tx, 4.5, tz);
      const s = 0.8 + (i % 4) * 0.22;
      this.dummy.scale.set(s, s, s);
      this.dummy.rotation.set(0, i * 0.7, 0);
      this.dummy.updateMatrix();
      trees.setMatrixAt(idx++, this.dummy.matrix);
    }
    trees.count = idx;
    trees.castShadow = true;
    this.group.add(trees);
    this.dummy.scale.set(1, 1, 1);
  }

  private buildCityGrid(): void {
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x3b424d,
      roughness: 0.85,
      metalness: 0.15,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x6c7788,
      roughness: 0.38,
      metalness: 0.75,
    });
    const industrialMat = new THREE.MeshStandardMaterial({
      color: 0x4b4640,
      roughness: 0.82,
      metalness: 0.35,
    });
    const helipadMat = new THREE.MeshStandardMaterial({
      map: this.createHelipadTexture(),
      roughness: 0.7,
    });

    // Deterministic seeded layout across 9x9 blocks
    let seed = 1337;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const blockStep = 84;
    for (let gx = -5; gx <= 4; gx++) {
      for (let gz = -5; gz <= 5; gz++) {
        const cx = gx * blockStep;
        const cz = gz * blockStep;

        // Keep spawn plaza (0, 120), main avenue (x=0, z=0), and Central Park open
        if (Math.abs(cx) < 28 && Math.abs(cz - 120) < 42) continue;
        if (cx >= -370 && cx <= -170 && cz >= -130 && cz <= 130) continue;
        if (cx > 395) continue;

        const distFromCore = Math.hypot(cx, cz);
        let district: BuildingCollider['district'] = 'commercial';
        if (distFromCore < 220) district = 'core';
        else if (cx < -220 && cz > 180) district = 'industrial';
        else if (distFromCore > 380) district = 'residential';

        const subCount = district === 'core' ? 1 : 2;
        for (let s = 0; s < subCount; s++) {
          const offsetX = subCount === 2 ? (s === 0 ? -16 : 16) : 0;
          const offsetZ = subCount === 2 ? (rand() - 0.5) * 14 : 0;
          const bx = cx + offsetX;
          const bz = cz + offsetZ;

          let width = 26 + rand() * 18;
          let depth = 26 + rand() * 18;
          let height = 28 + rand() * 45;

          if (district === 'core') {
            width = 34 + rand() * 18;
            depth = 34 + rand() * 18;
            height = 95 + rand() * 150;
          } else if (district === 'industrial') {
            width = 28 + rand() * 14;
            depth = 24 + rand() * 14;
            height = 14 + rand() * 20;
          } else if (district === 'residential') {
            width = 20 + rand() * 12;
            depth = 20 + rand() * 12;
            height = 16 + rand() * 30;
          }

          const mat =
            district === 'industrial'
              ? industrialMat
              : district === 'core' || rand() > 0.45
                ? this.glassWindowMat
                : concreteMat;

          const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
          mesh.position.set(bx, height / 2, bz);
          mesh.castShadow = district === 'core' || height > 40;
          mesh.receiveShadow = true;
          this.group.add(mesh);

          this.colliders.push({
            id: `b_${gx}_${gz}_${s}`,
            minX: bx - width / 2,
            maxX: bx + width / 2,
            minY: 0,
            maxY: height,
            minZ: bz - depth / 2,
            maxZ: bz + depth / 2,
            district,
          });

          // Rooftop helipads & spires on core towers
          if (district === 'core' && height > 120) {
            const padSize = Math.min(width, depth) * 0.62;
            const pad = new THREE.Mesh(
              new THREE.PlaneGeometry(padSize, padSize),
              helipadMat,
            );
            pad.rotation.x = -Math.PI / 2;
            pad.position.set(bx, height + 0.08, bz);
            this.group.add(pad);

            if (height > 175) {
              const spire = new THREE.Mesh(
                new THREE.CylinderGeometry(0.2, 0.7, 26, 8),
                steelMat,
              );
              spire.position.set(bx + width * 0.32, height + 13, bz + depth * 0.32);
              this.group.add(spire);

              const beacon = new THREE.Mesh(
                new THREE.SphereGeometry(0.65, 8, 8),
                this.beaconMat,
              );
              beacon.position.set(bx + width * 0.32, height + 26.2, bz + depth * 0.32);
              this.group.add(beacon);
            }
          }
        }
      }
    }

    // Landmark Aether Spire near core plaza
    const landmarkH = 265;
    const landmark = new THREE.Mesh(
      new THREE.BoxGeometry(44, landmarkH, 44),
      this.glassWindowMat,
    );
    landmark.position.set(0, landmarkH / 2, -84);
    landmark.castShadow = true;
    landmark.receiveShadow = true;
    this.group.add(landmark);

    const crownPad = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), helipadMat);
    crownPad.rotation.x = -Math.PI / 2;
    crownPad.position.set(0, landmarkH + 0.1, -84);
    this.group.add(crownPad);

    this.colliders.push({
      id: 'aether_spire',
      minX: -22,
      maxX: 22,
      minY: 0,
      maxY: landmarkH,
      minZ: -106,
      maxZ: -62,
      district: 'core',
    });
  }

  private buildBridge(): void {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x768396,
      metalness: 0.75,
      roughness: 0.35,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x2b3038,
      roughness: 0.85,
    });

    // Harbor Bridge spanning x = 420 .. 940 at z = 0, elevation y = 26
    const deckLen = 540;
    const deckW = 26;
    const deckY = 26;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 3, deckW), deckMat);
    deck.position.set(680, deckY - 1.5, 0);
    deck.receiveShadow = true;
    this.group.add(deck);

    this.colliders.push({
      id: 'harbor_bridge_deck',
      minX: 680 - deckLen / 2,
      maxX: 680 + deckLen / 2,
      minY: deckY - 3,
      maxY: deckY,
      minZ: -deckW / 2,
      maxZ: deckW / 2,
      district: 'bridge',
    });

    // Twin suspension pylons
    for (const px of [560, 800]) {
      for (const pz of [-13, 13]) {
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(5, 118, 5), steelMat);
        pylon.position.set(px, 56, pz);
        pylon.castShadow = true;
        this.group.add(pylon);

        this.colliders.push({
          id: `bridge_pylon_${px}_${pz}`,
          minX: px - 2.5,
          maxX: px + 2.5,
          minY: -2,
          maxY: 115,
          minZ: pz - 2.5,
          maxZ: pz + 2.5,
          district: 'bridge',
        });
      }
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(4, 5, 31), steelMat);
      crossBeam.position.set(px, 108, 0);
      this.group.add(crossBeam);
    }
  }

  private buildMountains(): void {
    const mountainMat = new THREE.MeshStandardMaterial({
      color: 0x394454,
      roughness: 0.95,
      flatShading: true,
    });

    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      if (Math.cos(angle) > 0.35) continue; // Keep ocean horizon open on east side
      const radius = 1350 + (i % 3) * 140;
      const h = 190 + (i % 5) * 65;
      const r = 180 + (i % 4) * 45;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mountainMat);
      peak.position.set(Math.cos(angle) * radius, h / 2 - 8, Math.sin(angle) * radius);
      peak.rotation.y = i * 0.9;
      this.group.add(peak);
    }
  }

  private buildClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xf4f8ff,
      roughness: 1.0,
      transparent: true,
      opacity: 0.72,
    });
    for (let i = 0; i < 42; i++) {
      const cluster = new THREE.Group();
      const puffs = 3 + (i % 3);
      for (let p = 0; p < puffs; p++) {
        const puff = new THREE.Mesh(
          new THREE.BoxGeometry(55 + p * 18, 14 + (p % 2) * 8, 42 + p * 12),
          cloudMat,
        );
        puff.position.set((p - 1) * 32, (p % 2) * 5, (p % 3 - 1) * 18);
        cluster.add(puff);
      }
      cluster.position.set(
        -1200 + ((i * 211) % 2400),
        340 + ((i * 47) % 220),
        -1100 + ((i * 313) % 2200),
      );
      this.cloudGroup.add(cluster);
    }
    this.group.add(this.cloudGroup);
  }

  private buildTraffic(): void {
    const lanes = [-168, -84, 0, 84, 168, 252];
    for (const lane of lanes) {
      for (let k = 0; k < 10; k++) {
        const dir = k % 2 === 0 ? 1 : -1;
        this.trafficCars.push({
          axis: 'x',
          lanePos: lane + dir * 3.5,
          coord: -500 + k * 105,
          speed: dir * (14 + (k % 3) * 4),
          y: 0.75,
        });
        this.trafficCars.push({
          axis: 'z',
          lanePos: lane + dir * 3.5,
          coord: -500 + k * 105,
          speed: dir * (14 + ((k + 1) % 3) * 4),
          y: 0.75,
        });
      }
    }

    const carGeo = new THREE.BoxGeometry(1.9, 1.15, 4.2);
    const carMat = new THREE.MeshStandardMaterial({
      color: 0x8ea0b8,
      metalness: 0.75,
      roughness: 0.25,
    });
    this.trafficMesh = new THREE.InstancedMesh(carGeo, carMat, this.trafficCars.length);
    this.trafficMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.trafficMesh);
  }

  private createWindowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#182230';
      ctx.fillRect(0, 0, 256, 512);
      for (let y = 8; y < 512; y += 20) {
        for (let x = 8; x < 256; x += 24) {
          const lit = ((x * 13 + y * 7) % 11) > 4;
          ctx.fillStyle = lit ? '#86bfe8' : '#233246';
          ctx.fillRect(x, y, 16, 12);
        }
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 8);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createAsphaltTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#363c46';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#56606e';
      ctx.lineWidth = 5;
      ctx.strokeRect(2, 2, 252, 252);
      ctx.strokeStyle = '#9aa3b0';
      ctx.setLineDash([12, 12]);
      ctx.beginPath();
      ctx.moveTo(128, 0);
      ctx.lineTo(128, 256);
      ctx.moveTo(0, 128);
      ctx.lineTo(256, 128);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(22, 26);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createHelipadTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#2c323b';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#d9b44a';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(128, 128, 96, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#e5eef8';
      ctx.fillRect(86, 70, 18, 116);
      ctx.fillRect(152, 70, 18, 116);
      ctx.fillRect(86, 118, 84, 20);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
