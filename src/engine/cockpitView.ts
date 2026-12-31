import * as THREE from 'three';
import { SpeedUnit, VehicleState } from '../core/types';

/**
 * First-person drivable cockpit rig attached directly to the active player camera frame.
 * Features:
 *  - Archetype-styled dashboard cowl, A-pillars, stitched steering wheel & shifter lever
 *  - Live high-DPI <canvas> digital/analog instrument cluster (speed, RPM, gear, boost, 4-corner tire temps)
 *  - Animated dual windshield wipers sweeping procedural rain streaks off curved glass
 *  - Live 20 Hz WebGLRenderTarget rear-view mirror (skipped cleanly on software GL / low quality)
 */
export class CockpitController {
  public readonly group = new THREE.Group();
  private readonly wheelPivot = new THREE.Group();
  private readonly shifterPivot = new THREE.Group();
  private readonly wiperL = new THREE.Group();
  private readonly wiperR = new THREE.Group();
  private readonly glassMat: THREE.ShaderMaterial;
  private readonly clusterCanvas: HTMLCanvasElement;
  private readonly clusterCtx: CanvasRenderingContext2D | null;
  private readonly clusterTex: THREE.CanvasTexture;
  private readonly mirrorTarget: THREE.WebGLRenderTarget | null;
  private readonly mirrorCamera = new THREE.PerspectiveCamera(46, 3.2, 1.2, 220);
  private readonly mirrorMesh: THREE.Mesh;
  private mirrorAccum = 0;
  private clusterAccum = 0;
  private wiperPhase = 0;
  private lastGear = 1;
  private shiftKick = 0;
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  constructor(isSoftwareGl: boolean) {
    this.group.visible = false;

    const dashMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#0f131a', roughness: 0.78, metalness: 0.14 }));
    const trimMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.42, metalness: 0.65 }));
    const accentMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#00f0ff' }));

    // Sculpted dashboard cowl
    const dash = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.78, 0.28, 0.50)), dashMat);
    dash.position.set(0, -0.35, -0.68);
    this.group.add(dash);

    // Subtle cyan ambient dash strip
    const ledStrip = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.56, 0.01, 0.014)), accentMat);
    ledStrip.position.set(0, -0.21, -0.60);
    this.group.add(ledStrip);

    // Slim top headliner strip + slanted A-pillars framing windshield cleanly
    const headliner = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.66, 0.07, 0.14)), dashMat);
    headliner.position.set(0, 0.365, -0.55);
    const pillarGeo = this.trackGeo(new THREE.BoxGeometry(0.062, 0.80, 0.08));
    const pL = new THREE.Mesh(pillarGeo, dashMat);
    pL.position.set(-0.79, 0.11, -0.62);
    pL.rotation.set(0.30, 0, -0.18);
    const pR = new THREE.Mesh(pillarGeo, dashMat);
    pR.position.set(0.79, 0.11, -0.62);
    pR.rotation.set(0.30, 0, 0.18);
    this.group.add(headliner, pL, pR);

    // Cluster binnacle hood housing so screen feels recessed in dash
    const binnacle = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.50, 0.195, 0.04)), dashMat);
    binnacle.position.set(0, -0.125, -0.625);
    binnacle.rotation.x = -0.14;
    this.group.add(binnacle);

    // High-DPI live instrument cluster screen (framed clearly ABOVE the steering wheel rim)
    this.clusterCanvas = document.createElement('canvas');
    this.clusterCanvas.width = 512;
    this.clusterCanvas.height = 192;
    this.clusterCtx = this.clusterCanvas.getContext('2d');
    this.clusterTex = new THREE.CanvasTexture(this.clusterCanvas);
    this.clusterTex.colorSpace = THREE.SRGBColorSpace;
    const screenMat = this.trackMat(new THREE.MeshBasicMaterial({ map: this.clusterTex, toneMapped: false }));
    const screen = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.46, 0.172)), screenMat);
    screen.position.set(0, -0.125, -0.60);
    screen.rotation.x = -0.14;
    this.group.add(screen);

    // Rotating steering wheel with 12-o'clock yellow stripe positioned below the digital cluster
    this.wheelPivot.position.set(0, -0.325, -0.44);
    this.wheelPivot.rotation.x = -0.32;
    const rim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.132, 0.017, 10, 32)), dashMat);
    const hub = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.03, 14)), trimMat);
    hub.rotation.x = Math.PI / 2;
    const spokeL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.10, 0.02, 0.02)), trimMat);
    spokeL.position.set(-0.07, -0.01, 0);
    const spokeR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.10, 0.02, 0.02)), trimMat);
    spokeR.position.set(0.07, -0.01, 0);
    const spokeB = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.022, 0.10, 0.02)), trimMat);
    spokeB.position.set(0, -0.072, 0);
    const topBand = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.024, 0.038, 0.04)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: '#f5d000' }))
    );
    topBand.position.set(0, 0.132, 0);
    this.wheelPivot.add(rim, hub, spokeL, spokeR, spokeB, topBand);
    this.group.add(this.wheelPivot);

    // Center console shifter lever tucked low-right clear of HUD speedometer
    this.shifterPivot.position.set(0.28, -0.39, -0.50);
    const rod = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.008, 0.009, 0.15, 8)), trimMat);
    rod.position.y = 0.075;
    const knob = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.022, 10, 8)), dashMat);
    knob.position.y = 0.155;
    this.shifterPivot.add(rod, knob);
    this.group.add(this.shifterPivot);

    // Dual animated windshield wipers
    const bladeGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.014, 0.012));
    const bladeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#05070a', roughness: 0.6 }));
    const wMeshL = new THREE.Mesh(bladeGeo, bladeMat);
    wMeshL.position.set(0.23, 0, 0);
    this.wiperL.position.set(-0.56, -0.19, -0.68);
    this.wiperL.add(wMeshL);
    const wMeshR = new THREE.Mesh(bladeGeo, bladeMat);
    wMeshR.position.set(0.23, 0, 0);
    this.wiperR.position.set(-0.02, -0.19, -0.68);
    this.wiperR.add(wMeshR);
    this.group.add(this.wiperL, this.wiperR);

    // Windshield wet rain streak shader layer
    this.glassMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uRain: { value: 0 },
        uWiperAngle: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uRain;
        uniform float uWiperAngle;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          if (uRain < 0.03) discard;
          vec2 uv = vUv * vec2(26.0, 14.0);
          uv.y += uTime * 2.4;
          vec2 cell = floor(uv);
          vec2 f = fract(uv) - 0.5;
          float n = hash(cell);
          float drop = smoothstep(0.22, 0.05, length(f * vec2(1.0, 0.65))) * step(0.76, n);
          // Wipe cleared arc near left/center windshield
          float sweep = abs(vUv.x - (0.2 + sin(uWiperAngle) * 0.25));
          float cleared = smoothstep(0.08, 0.28, sweep);
          float alpha = drop * uRain * 0.34 * cleared;
          gl_FragColor = vec4(0.86, 0.94, 1.0, alpha);
        }
      `,
    });
    this.mats.push(this.glassMat);
    const glass = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.62, 0.62)), this.glassMat);
    glass.position.set(0, 0.1, -0.71);
    this.group.add(glass);

    // Live rear-view mirror mounted cleanly off headliner (20 Hz render target on GPU WebGL)
    this.mirrorTarget = isSoftwareGl ? null : new THREE.WebGLRenderTarget(320, 100);
    const mirrorStem = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.022, 0.08, 0.022)), dashMat);
    mirrorStem.position.set(0, 0.33, -0.53);
    const mirrorHousing = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.36, 0.102, 0.028)), trimMat);
    mirrorHousing.position.set(0, 0.285, -0.52);
    const mirrorMat = this.trackMat(
      this.mirrorTarget
        ? new THREE.MeshBasicMaterial({ map: this.mirrorTarget.texture, toneMapped: false })
        : new THREE.MeshBasicMaterial({ color: '#1b2738' })
    );
    this.mirrorMesh = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.336, 0.084)), mirrorMat);
    this.mirrorMesh.position.set(0, 0.285, -0.504);
    this.group.add(mirrorStem, mirrorHousing, this.mirrorMesh);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  public update(
    dt: number,
    simTime: number,
    camera: THREE.Camera,
    player: VehicleState,
    speedUnit: SpeedUnit,
    rainDensity: number,
    underCover: boolean,
    heat: number
  ): void {
    this.group.position.copy(camera.position);
    this.group.quaternion.copy(camera.quaternion);

    // Rotate steering wheel smoothly matching input steer
    this.wheelPivot.rotation.z = -player.steerAngle * 3.1;

    // Flick shifter on gear transitions
    if (player.gear !== this.lastGear) {
      this.shiftKick = 1.0;
      this.lastGear = player.gear;
    }
    this.shiftKick = Math.max(0, this.shiftKick - dt * 5.2);
    this.shifterPivot.rotation.x = Math.sin(this.shiftKick * Math.PI) * 0.28;

    // Animate windshield wipers while raining outside cover
    const activeRain = underCover ? 0 : rainDensity;
    this.glassMat.uniforms.uTime.value = simTime;
    this.glassMat.uniforms.uRain.value = activeRain;
    if (activeRain > 0.08) {
      this.wiperPhase += dt * (2.6 + activeRain * 2.8);
      const ang = 0.08 + Math.abs(Math.sin(this.wiperPhase)) * 1.18;
      this.wiperL.rotation.z = ang;
      this.wiperR.rotation.z = ang;
      this.glassMat.uniforms.uWiperAngle.value = this.wiperPhase;
    } else {
      this.wiperL.rotation.z *= 0.85;
      this.wiperR.rotation.z *= 0.85;
    }

    // Update high-DPI instrument cluster ~30 Hz
    this.clusterAccum += dt;
    if (this.clusterAccum >= 0.033 && this.clusterCtx) {
      this.clusterAccum = 0;
      this.drawCluster(player, speedUnit, heat);
    }
  }

  public renderMirrorIfNeeded(
    dt: number,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    player: VehicleState
  ): void {
    if (!this.group.visible || !this.mirrorTarget) return;
    this.mirrorAccum += dt;
    if (this.mirrorAccum < 0.05) return; // 20 Hz mirror refresh
    this.mirrorAccum = 0;

    const prevVis = this.group.visible;
    this.group.visible = false;
    const prevTarget = renderer.getRenderTarget();

    // Place mirror camera behind the driver headrest looking back over the decklid
    const fx = -Math.sin(player.heading);
    const fz = -Math.cos(player.heading);
    this.mirrorCamera.position.set(player.x - fx * 0.6, player.y + 1.55, player.z - fz * 0.6);
    this.mirrorCamera.lookAt(player.x - fx * 36, player.y + 1.1, player.z - fz * 36);
    // Flip horizontal scale via mirrorMesh uv isn't needed if UV mirrors or negative X
    this.mirrorMesh.scale.x = -1;

    renderer.setRenderTarget(this.mirrorTarget);
    renderer.render(scene, this.mirrorCamera);
    renderer.setRenderTarget(prevTarget);
    this.group.visible = prevVis;
  }

  private drawCluster(player: VehicleState, unit: SpeedUnit, heat: number): void {
    const ctx = this.clusterCtx;
    if (!ctx) return;
    const w = this.clusterCanvas.width;
    const h = this.clusterCanvas.height;
    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, w, h);

    // Subtle bezel border
    ctx.strokeStyle = heat > 0 ? '#ff2e93' : '#00f0ff';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // RPM arc bar across top
    const bars = 24;
    const lit = Math.round(player.rpm * bars);
    for (let i = 0; i < bars; i++) {
      ctx.fillStyle = i < lit ? (i > 19 ? '#ff1f5a' : i > 14 ? '#f5d000' : '#00f0ff') : '#162032';
      ctx.fillRect(28 + i * 19, 18, 14, 18);
    }

    // Speed readout
    const spd = Math.round(Math.abs(player.speed) * (unit === 'mph' ? 2.237 : 3.6));
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'italic bold 76px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(spd), w * 0.44, 126);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(unit.toUpperCase(), w * 0.44, 158);

    // Gear digit
    ctx.fillStyle = '#f5d000';
    ctx.font = 'italic bold 64px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(player.gear === 0 ? 'R' : String(player.gear), w * 0.72, 122);
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 14px monospace';
    ctx.fillText('GEAR', w * 0.72, 152);

    // Boost bar gauge
    const boost = player.boostBar ?? 0;
    ctx.fillStyle = '#00f0ff';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${boost.toFixed(1)} BAR`, 28, 72);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(28, 82, 86, 12);
    ctx.fillStyle = boost > 1.2 ? '#ff2e93' : '#00f0ff';
    ctx.fillRect(28, 82, Math.min(86, boost * 42), 12);

    // 4-corner tire temp mini-map
    const corners = player.corners;
    const coords = [[416, 62], [452, 62], [416, 108], [452, 108]];
    for (let i = 0; i < 4; i++) {
      const c = corners?.[i];
      const temp = c?.tempC ?? 65;
      ctx.fillStyle = c?.blown
        ? '#ff1f5a'
        : temp > 110
          ? '#ff5f00'
          : temp > 72
            ? '#10b981'
            : '#38bdf8';
      ctx.fillRect(coords[i][0], coords[i][1], 24, 34);
    }

    // Nitrous bar along bottom
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(28, 168, w - 56, 12);
    ctx.fillStyle = '#00f0ff';
    ctx.fillRect(28, 168, (w - 56) * Math.max(0, Math.min(1, player.nitrous.standard / 100)), 12);

    this.clusterTex.needsUpdate = true;
  }

  public dispose(): void {
    this.clusterTex.dispose();
    this.mirrorTarget?.dispose();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.geos.length = 0;
    this.mats.length = 0;
  }
}
