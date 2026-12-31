import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CameraMode, DistrictId, GraphicsQuality, TimeOfDay } from '../core/types';
import {
  GARAGE_CAMERA_FOV,
  GarageVehicleFootprint,
  computeGarageCameraPose,
} from '../core/garageCamera';
import { createSkyEnvironmentMap } from './proceduralTextures';

export function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

interface SkyPalette {
  zenith: string;
  mid: string;
  horizon: string;
  fog: string;
  fogDensity: number;
  sunDir: THREE.Vector3;
  sunColor: string;
  sunIntensity: number;
  cloudTint: string;
  cloudLit: string;
  starIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiInt: number;
  keyColor: string;
  keyInt: number;
  keyPos: THREE.Vector3;
  fillColor: string;
  fillInt: number;
  rimColor: string;
  rimInt: number;
  exposure: number;
  bloomStrength: number;
}

function getSkyPalette(tod: TimeOfDay): SkyPalette {
  switch (tod) {
    case 'day':
      return {
        zenith: '#1a4c96',
        mid: '#5a9be0',
        horizon: '#dce8f5',
        fog: '#bfd3e8',
        fogDensity: 0.00058,
        sunDir: new THREE.Vector3(0.45, 0.52, -0.72).normalize(),
        sunColor: '#fff6e0',
        sunIntensity: 1.0,
        cloudTint: '#b9cde2',
        cloudLit: '#ffffff',
        starIntensity: 0.0,
        hemiSky: '#cfe4ff',
        hemiGround: '#323740',
        hemiInt: 1.15,
        keyColor: '#fff2d8',
        keyInt: 2.8,
        keyPos: new THREE.Vector3(140, 210, -180),
        fillColor: '#90b8e8',
        fillInt: 0.55,
        rimColor: '#e2ecff',
        rimInt: 0.35,
        exposure: 1.0,
        bloomStrength: 0.22,
      };
    case 'night':
      return {
        zenith: '#03060f',
        mid: '#0b1428',
        horizon: '#282342',
        fog: '#151828',
        fogDensity: 0.00092,
        sunDir: new THREE.Vector3(0.35, 0.42, -0.84).normalize(),
        sunColor: '#cfe4ff',
        sunIntensity: 0.85,
        cloudTint: '#111827',
        cloudLit: '#4b5578',
        starIntensity: 1.0,
        hemiSky: '#3b5180',
        hemiGround: '#0e1118',
        hemiInt: 0.65,
        keyColor: '#bcd6ff',
        keyInt: 1.35,
        keyPos: new THREE.Vector3(110, 170, -190),
        fillColor: '#ff9b62',
        fillInt: 0.38,
        rimColor: '#7ca8db',
        rimInt: 0.42,
        exposure: 1.16,
        bloomStrength: 0.52,
      };
    case 'blackout':
      return {
        zenith: '#040207',
        mid: '#150a18',
        horizon: '#551832',
        fog: '#1d0d1a',
        fogDensity: 0.00125,
        sunDir: new THREE.Vector3(-0.32, 0.14, -0.94).normalize(),
        sunColor: '#ff5270',
        sunIntensity: 0.9,
        cloudTint: '#140812',
        cloudLit: '#992248',
        starIntensity: 0.55,
        hemiSky: '#6e2845',
        hemiGround: '#0c080c',
        hemiInt: 0.55,
        keyColor: '#ffa6b4',
        keyInt: 1.15,
        keyPos: new THREE.Vector3(-120, 80, -210),
        fillColor: '#4e6fa8',
        fillInt: 0.32,
        rimColor: '#ff4268',
        rimInt: 0.48,
        exposure: 1.18,
        bloomStrength: 0.62,
      };
    case 'sunset':
    default:
      return {
        zenith: '#111b3a',
        mid: '#4a3560',
        horizon: '#e87846',
        fog: '#4e3548',
        fogDensity: 0.0009,
        sunDir: new THREE.Vector3(0.32, 0.135, -0.94).normalize(),
        sunColor: '#ffd499',
        sunIntensity: 1.18,
        cloudTint: '#362742',
        cloudLit: '#ffaa6b',
        starIntensity: 0.08,
        hemiSky: '#9880b8',
        hemiGround: '#1a1c26',
        hemiInt: 0.88,
        keyColor: '#ffc288',
        keyInt: 1.95,
        keyPos: new THREE.Vector3(120, 74, -240),
        fillColor: '#6d8ac4',
        fillInt: 0.52,
        rimColor: '#a6c4e8',
        rimInt: 0.36,
        exposure: 1.02,
        bloomStrength: 0.38,
      };
  }
}

export class StreetlineRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly isSoftwareGl: boolean;
  public readonly keyLight: THREE.DirectionalLight;
  public readonly fillLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly maxAnisotropy: number;
  public currentTimeOfDay: TimeOfDay = 'sunset';

  private readonly skyMesh: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradingPass: ShaderPass | null = null;
  private readonly envCache = new Map<TimeOfDay, THREE.Texture>();
  private envTexture: THREE.Texture | null = null;
  private elapsedTime = 0;
  private lightningGroup: THREE.Group;
  private lightningMat: THREE.LineBasicMaterial;
  private lightningTimer = 0;
  private targetCloudDensity = 0.45;

  // Per-district atmospheric grading & user toggles
  private currentDistrict: DistrictId = 'downtown';
  private readonly districtTintTarget = new THREE.Color('#fff9f0');
  private districtExposureTarget = 0.0;
  private bloomEnabled = true;
  private shadowQuality: '1024' | '2048' = '2048';
  private shakeIntensity = 1.0;
  private fovPunchEnabled = true;
  private postSpeedTarget = 0;
  private postBurstTarget = 0;
  private postDangerTarget = 0;
  private postRainLensTarget = 0;
  private readonly _lightForward = new THREE.Vector3();
  private readonly _lightRight = new THREE.Vector3();
  private readonly _lightUp = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);

  // Smooth adaptive DPR scaler (disabled on software WebGL)
  private currentQuality: GraphicsQuality = 'high';
  private maxAllowedDpr = 1.75;
  private currentDpr = 1.0;
  private frameTimeEma = 1 / 60;
  private dprAdjustAccum = 0;

  // Initial hero framing: low rear-quarter/side view looking north down the glowing sunset boulevard canyon
  private readonly camPos = new THREE.Vector3(5.6, 1.55, 48.2);
  private readonly camLook = new THREE.Vector3(-1.3, 1.15, 36.0);
  private snapNextCamera = true;
  private readonly targetPos = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  private shakeTrauma = 0;
  private garageOrbitAngle = 2.42;
  private titleOrbitAngle = 0;
  private contextLost = false;
  private onContextChange?: (lost: boolean) => void;

  constructor(container: HTMLElement, quality: GraphicsQuality, onContextChange?: (lost: boolean) => void) {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.onContextChange = onContextChange;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyQuality(quality);

    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#2a1f36');
    this.scene.fog = new THREE.FogExp2('#5e3c4c', 0.00072);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(56, w / h, 0.25, 2800);
    this.camera.position.copy(this.camPos);

    // Atmospheric photorealistic procedural sky dome with Rayleigh gradient, sun/moon glow, fBM clouds & stars
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#111b3a') },
        uMid: { value: new THREE.Color('#4a3560') },
        uHorizon: { value: new THREE.Color('#e87846') },
        uSunDir: { value: new THREE.Vector3(0.32, 0.135, -0.94).normalize() },
        uSunColor: { value: new THREE.Color('#ffd499') },
        uSunIntensity: { value: 1.35 },
        uCloudTint: { value: new THREE.Color('#362742') },
        uCloudLit: { value: new THREE.Color('#ffaa6b') },
        uStarIntensity: { value: 0.25 },
        uCloudDensity: { value: 0.45 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        uniform vec3 uCloudTint;
        uniform vec3 uCloudLit;
        uniform float uStarIntensity;
        uniform float uCloudDensity;
        uniform float uTime;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = rot * p * 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);

          // Multi-stop atmospheric scattering gradient
          vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
          sky = mix(sky, uZenith, smoothstep(0.18, 0.82, h));

          // Subtle warm horizon scattering glow towards sun/moon azimuth
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float horizonBand = exp(-h * 5.2);
          sky += uSunColor * pow(sunDot, 4.0) * horizonBand * 0.68 * uSunIntensity;
          sky += uSunColor * pow(sunDot, 22.0) * 0.45 * uSunIntensity;
          // Crisp solar/lunar disc
          float disc = smoothstep(0.9982, 0.9994, dot(dir, normalize(uSunDir)));
          sky += uSunColor * disc * 3.8 * uSunIntensity;

          // Layered drifting high-altitude clouds lit from underneath by horizon sun
          if (dir.y > 0.02) {
            vec2 cloudUv = dir.xz / (dir.y + 0.16) * 1.45;
            cloudUv += vec2(uTime * 0.008, uTime * 0.003);
            float c1 = fbm(cloudUv);
            float c2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.012, 0.0));
            float lowEdge = mix(0.54, 0.24, clamp(uCloudDensity, 0.0, 1.0));
            float highEdge = mix(0.84, 0.62, clamp(uCloudDensity, 0.0, 1.0));
            float cloudMask = smoothstep(lowEdge, highEdge, c1 * 0.72 + c2 * 0.28);
            cloudMask *= smoothstep(0.02, 0.16, dir.y) * smoothstep(0.95, 0.42, dir.y);
            float litFactor = (0.25 + 0.75 * pow(sunDot, 2.2) + (1.0 - smoothstep(0.04, 0.35, dir.y)) * 0.4) * (1.0 - uCloudDensity * 0.52);
            vec3 stormDark = mix(uCloudTint, vec3(0.07, 0.10, 0.16), smoothstep(0.55, 0.95, uCloudDensity));
            vec3 cloudCol = mix(stormDark, uCloudLit, clamp(litFactor, 0.0, 1.0));
            float cloudAlpha = mix(0.68, 0.96, clamp(uCloudDensity, 0.0, 1.0));
            sky = mix(sky, cloudCol, cloudMask * cloudAlpha);
            sky *= (1.0 - smoothstep(0.6, 0.98, uCloudDensity) * 0.28);
          }

          // Round soft twinkling stars at dusk / night (no square pixel cells!)
          if (uStarIntensity > 0.01 && dir.y > 0.08) {
            vec2 grid = dir.xz / (dir.y + 0.35) * 95.0;
            vec2 sp = floor(grid);
            vec2 fp = fract(grid) - 0.5;
            float st = hash21(sp);
            if (st > 0.986) {
              float d = length(fp);
              float starPt = smoothstep(0.24, 0.02, d);
              float tw = 0.65 + 0.35 * sin(uTime * 2.4 + st * 90.0);
              sky += vec3(0.92, 0.95, 1.0) * starPt * tw * uStarIntensity * smoothstep(0.08, 0.36, dir.y);
            }
          }

          // Below horizon softly melts into fogged horizon color
          if (dir.y < 0.0) {
            sky = mix(uHorizon * 0.72, uZenith * 0.25, smoothstep(0.0, -0.25, dir.y));
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(2200, 32, 20), this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -10;
    this.scene.add(this.skyMesh);

    // 3D branching lightning bolt over Bayshore Bay synced to storm thunderclaps
    this.lightningGroup = new THREE.Group();
    this.lightningMat = new THREE.LineBasicMaterial({
      color: '#dceeff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lightningGroup.visible = false;
    this.scene.add(this.lightningGroup);

    // Balanced cinematic 3-point lighting rig (NO blown-out neon cyan glare!)
    this.hemiLight = new THREE.HemisphereLight('#9880b8', '#1a1c26', 0.85);
    this.keyLight = new THREE.DirectionalLight('#ffbb7a', 2.65);
    this.keyLight.position.set(120, 68, -260);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 20;
    this.keyLight.shadow.camera.far = 650;
    const d = 110;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.03;

    this.fillLight = new THREE.DirectionalLight('#6d8ac4', 0.48);
    this.fillLight.position.set(-140, 120, 140);

    this.rimLight = new THREE.DirectionalLight('#a6c4e8', 0.32);
    this.rimLight.position.set(-80, 55, -210);

    this.scene.add(this.hemiLight, this.keyLight, this.keyLight.target, this.fillLight, this.rimLight);

    // GPU Post-Processing Bloom + Filmic Color Grading & Subtle Lens Vignette
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.ceil(w * 0.5)), Math.max(1, Math.ceil(h * 0.5))),
        0.34,
        0.42,
        0.94
      );
      this.composer.addPass(this.bloomPass);

      const gradingShader = {
        uniforms: {
          tDiffuse: { value: null },
          uDistrictTint: { value: new THREE.Color('#fff9f0') },
          uExposureBias: { value: 0.0 },
          uSpeedFactor: { value: 0.0 },
          uBurstAberration: { value: 0.0 },
          uDangerTension: { value: 0.0 },
          uRainLens: { value: 0.0 },
          uTime: { value: 0.0 },
          uRes: { value: new THREE.Vector2(1280, 720) },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform vec3 uDistrictTint;
          uniform float uExposureBias;
          uniform float uSpeedFactor;
          uniform float uBurstAberration;
          uniform float uDangerTension;
          uniform float uRainLens;
          uniform float uTime;
          uniform vec2 uRes;
          varying vec2 vUv;
          float lensHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          void main() {
            vec2 sampleUv = vUv;
            // Subtle raindrop-on-lens screen refraction streaked by vehicle speed
            if (uRainLens > 0.04) {
              vec2 rGrid = sampleUv * vec2(18.0, 10.0);
              rGrid.y += uTime * (1.2 + uSpeedFactor * 2.2);
              vec2 cell = floor(rGrid);
              vec2 f = fract(rGrid) - 0.5;
              float seed = lensHash(cell);
              if (seed > 0.80) {
                float dDrop = length(f * vec2(1.0, 0.72));
                float dropMask = smoothstep(0.24, 0.04, dDrop);
                sampleUv += f * dropMask * 0.012 * uRainLens;
              }
            }

            vec2 dir = sampleUv - 0.5;
            float dist = length(dir);
            float ca = (uBurstAberration * 0.0065 + uSpeedFactor * 0.0018) * dist;

            vec3 col;
            if (ca > 0.00025) {
              vec2 rUv = sampleUv - dir * ca;
              vec2 bUv = sampleUv + dir * ca;
              col.r = texture2D(tDiffuse, rUv).r;
              col.g = texture2D(tDiffuse, sampleUv).g;
              col.b = texture2D(tDiffuse, bUv).b;
            } else {
              col = texture2D(tDiffuse, sampleUv).rgb;
            }

            // Lightweight horizontal anamorphic streak flare on very bright highlights (headlights/cop bars)
            vec2 texel = 1.0 / max(vec2(320.0, 200.0), uRes);
            vec3 h1 = texture2D(tDiffuse, sampleUv + vec2(texel.x * 14.0, 0.0)).rgb;
            vec3 h2 = texture2D(tDiffuse, sampleUv - vec2(texel.x * 14.0, 0.0)).rgb;
            float b1 = max(0.0, dot(h1, vec3(0.299, 0.587, 0.114)) - 0.92);
            float b2 = max(0.0, dot(h2, vec3(0.299, 0.587, 0.114)) - 0.92);
            col += vec3(0.32, 0.65, 1.0) * (b1 + b2) * 0.22;

            // Subtle velocity radial edge streak blur at high speeds
            if (uSpeedFactor > 0.35 && dist > 0.24) {
              float blurAmt = (uSpeedFactor - 0.35) * 0.0055 * (dist - 0.24);
              vec3 rad = texture2D(tDiffuse, sampleUv - dir * blurAmt).rgb * 0.5
                       + texture2D(tDiffuse, sampleUv - dir * blurAmt * 2.0).rgb * 0.5;
              col = mix(col, rad, 0.36);
            }

            col *= (1.0 + uExposureBias);
            float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
            vec3 shadowTint = vec3(0.95, 0.97, 1.06);
            vec3 highlightTint = vec3(1.04, 1.01, 0.96);
            col *= mix(shadowTint, highlightTint, smoothstep(0.08, 0.72, luma));
            col *= mix(vec3(1.0), uDistrictTint, 0.42);
            col = mix(col, col * col * (3.0 - 2.0 * col), 0.14);

            vec2 d = dir * vec2(1.15, 1.0);
            float vigMask = smoothstep(0.42, 0.96, length(d));
            float vig = 1.0 - vigMask * (0.28 + uDangerTension * 0.2);
            vec3 tensionTint = vec3(1.0, 0.22, 0.32);
            col = mix(col * vig, col * vig + tensionTint * (vigMask * uDangerTension * 0.14), uDangerTension);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      };
      this.gradingPass = new ShaderPass(gradingShader);
      this.composer.addPass(this.gradingPass);
      this.composer.addPass(new OutputPass());
    }

    this.setTimeOfDay('sunset');
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.onContextChange?.(true);
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.onContextChange?.(false);
  };

  public isContextLost(): boolean {
    return this.contextLost;
  }

  public applyQuality(quality: GraphicsQuality): void {
    this.currentQuality = quality;
    const base = window.devicePixelRatio || 1;
    let dpr = 1;
    if (!this.isSoftwareGl) {
      if (quality === 'high') dpr = Math.min(2, base);
      else if (quality === 'medium') dpr = Math.min(1.5, base);
      else if (quality === 'low') dpr = 1;
      else dpr = Math.min(1.75, base);
    }
    this.maxAllowedDpr = dpr;
    this.currentDpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && quality !== 'low';
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    if (this.bloomPass) {
      this.bloomPass.enabled = enabled;
    }
  }

  public setShadowQuality(quality: '1024' | '2048'): void {
    if (this.shadowQuality === quality) return;
    this.shadowQuality = quality;
    const size = quality === '1024' ? 1024 : 2048;
    if (this.keyLight.shadow.mapSize.x !== size) {
      this.keyLight.shadow.mapSize.set(size, size);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  public setPostFxContext(speedMps: number, burstActive: boolean, dangerTension: number): void {
    this.postSpeedTarget = Math.max(0, Math.min(1, (Math.abs(speedMps) - 24) / 68));
    this.postBurstTarget = burstActive ? 1.0 : 0.0;
    this.postDangerTarget = Math.max(0, Math.min(1, dangerTension));
  }

  public setRainLensContext(rainDensity: number, underCover: boolean): void {
    this.postRainLensTarget = underCover ? 0 : Math.max(0, Math.min(1, rainDensity));
  }

  public setShakeIntensity(intensity: number): void {
    this.shakeIntensity = Math.max(0, Math.min(2, intensity));
  }

  public setFovPunchEnabled(enabled: boolean): void {
    this.fovPunchEnabled = enabled;
  }

  public setDistrict(district: DistrictId): void {
    if (district === this.currentDistrict) return;
    this.currentDistrict = district;
    switch (district) {
      case 'highway':
        this.districtTintTarget.set('#e8f2ff'); // crisp cool cobalt velocity
        this.districtExposureTarget = 0.03;
        break;
      case 'docks':
        this.districtTintTarget.set('#ffead2'); // industrial sodium amber
        this.districtExposureTarget = -0.02;
        break;
      case 'canals':
        this.districtTintTarget.set('#dcf7f2'); // coastal emerald-teal mist
        this.districtExposureTarget = 0.01;
        break;
      case 'hills':
        this.districtTintTarget.set('#ffe4f0'); // canyon dusk rose/magenta
        this.districtExposureTarget = 0.02;
        break;
      case 'downtown':
      default:
        this.districtTintTarget.set('#fff9f0'); // warm golden-hour boulevard
        this.districtExposureTarget = 0.0;
        break;
    }
  }

  public reportFrameTime(rawDt: number): void {
    if (this.isSoftwareGl || this.currentQuality === 'low') return;
    const clamped = Math.min(0.1, Math.max(0.004, rawDt));
    this.frameTimeEma = this.frameTimeEma * 0.92 + clamped * 0.08;
    this.dprAdjustAccum += rawDt;
    if (this.dprAdjustAccum < 1.5) return;
    this.dprAdjustAccum = 0;

    let nextDpr = this.currentDpr;
    if (this.frameTimeEma > 1 / 48 && this.currentDpr > 0.75) {
      nextDpr = Math.max(0.75, Math.round((this.currentDpr - 0.12) * 100) / 100);
    } else if (this.frameTimeEma < 1 / 57 && this.currentDpr < this.maxAllowedDpr) {
      nextDpr = Math.min(this.maxAllowedDpr, Math.round((this.currentDpr + 0.08) * 100) / 100);
    }
    if (Math.abs(nextDpr - this.currentDpr) >= 0.05) {
      this.currentDpr = nextDpr;
      this.renderer.setPixelRatio(nextDpr);
      const rect = this.renderer.domElement.getBoundingClientRect();
      if (this.composer && rect.width > 0 && rect.height > 0) {
        this.composer.setPixelRatio(nextDpr);
      }
    }
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, Math.ceil(w * 0.5)), Math.max(1, Math.ceil(h * 0.5)));
    }
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.currentTimeOfDay = tod;
    const p = getSkyPalette(tod);
    const fog = this.scene.fog as THREE.FogExp2;
    this.scene.background = new THREE.Color(p.fog);
    fog.color.set(p.fog);
    fog.density = p.fogDensity;

    this.skyMat.uniforms.uZenith.value.set(p.zenith);
    this.skyMat.uniforms.uMid.value.set(p.mid);
    this.skyMat.uniforms.uHorizon.value.set(p.horizon);
    this.skyMat.uniforms.uSunDir.value.copy(p.sunDir);
    this.skyMat.uniforms.uSunColor.value.set(p.sunColor);
    this.skyMat.uniforms.uSunIntensity.value = p.sunIntensity;
    this.skyMat.uniforms.uCloudTint.value.set(p.cloudTint);
    this.skyMat.uniforms.uCloudLit.value.set(p.cloudLit);
    this.skyMat.uniforms.uStarIntensity.value = p.starIntensity;

    this.hemiLight.color.set(p.hemiSky);
    this.hemiLight.groundColor.set(p.hemiGround);
    this.hemiLight.intensity = p.hemiInt;
    this.keyLight.color.set(p.keyColor);
    this.keyLight.intensity = p.keyInt;
    this.keyLight.position.copy(p.keyPos);
    this.fillLight.color.set(p.fillColor);
    this.fillLight.intensity = p.fillInt;
    this.rimLight.color.set(p.rimColor);
    this.rimLight.intensity = p.rimInt;
    this.renderer.toneMappingExposure = p.exposure;
    if (this.bloomPass) {
      this.bloomPass.strength = p.bloomStrength;
      this.bloomPass.enabled = this.bloomEnabled;
    }

    // Cached sky-matched PMREM environment reflections so car clearcoat mirrors the exact sky instantaneously!
    let cached = this.envCache.get(tod);
    if (!cached) {
      cached = createSkyEnvironmentMap(this.renderer, tod);
      this.envCache.set(tod, cached);
    }
    this.envTexture = cached;
    this.scene.environment = cached;
  }

  public applyWeatherAtmosphere(fogMultiplier: number, lightningFlash: number, cloudDensity = 0.45): void {
    const p = getSkyPalette(this.currentTimeOfDay);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.density = p.fogDensity * Math.max(0.8, Math.min(2.4, fogMultiplier));
    const flash = Math.max(0, Math.min(1, lightningFlash));
    this.targetCloudDensity = Math.max(0, Math.min(1, cloudDensity));
    this.hemiLight.intensity = p.hemiInt + flash * 1.4;
    this.keyLight.intensity = p.keyInt + flash * 2.2;
    this.renderer.toneMappingExposure = p.exposure + flash * 0.16;
  }

  public triggerLightningBolt(px: number, pz: number): void {
    // Clear previous segments cleanly
    while (this.lightningGroup.children.length > 0) {
      const child = this.lightningGroup.children.pop() as THREE.Line;
      child.geometry.dispose();
    }
    const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.1;
    const dist = 620 + Math.random() * 280;
    const bx = px + Math.cos(angle) * dist;
    const bz = pz + Math.sin(angle) * dist;
    const pts: THREE.Vector3[] = [];
    let cx = bx;
    let cz = bz;
    let cy = 390;
    pts.push(new THREE.Vector3(cx, cy, cz));
    const steps = 11;
    for (let i = 1; i <= steps; i++) {
      cy = 390 * (1 - i / steps);
      cx += (Math.random() - 0.5) * 44;
      cz += (Math.random() - 0.5) * 44;
      pts.push(new THREE.Vector3(cx, cy, cz));
    }
    this.lightningGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), this.lightningMat));
    // Add two secondary fork branches
    for (let b = 0; b < 2; b++) {
      const idx = 2 + Math.floor(Math.random() * 5);
      const origin = pts[idx].clone();
      const bPts = [origin];
      let fx = origin.x;
      let fy = origin.y;
      let fz = origin.z;
      for (let j = 1; j <= 4; j++) {
        fx += (Math.random() - 0.5) * 52 + (b === 0 ? 18 : -18);
        fy -= 46;
        fz += (Math.random() - 0.5) * 32;
        bPts.push(new THREE.Vector3(fx, Math.max(0, fy), fz));
      }
      this.lightningGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bPts), this.lightningMat));
    }
    this.lightningTimer = 0.34;
    this.lightningMat.opacity = 1.0;
    this.lightningGroup.visible = true;
  }

  public setPhotoExposureBias(bias: number): void {
    if (this.gradingPass) {
      this.gradingPass.uniforms.uExposureBias.value = Math.max(-0.5, Math.min(0.6, bias));
    }
  }

  public prewarmShaders(): void {
    if (this.contextLost || this.isSoftwareGl) return;
    try {
      this.renderer.compile(this.scene, this.camera);
    } catch {
      // Non-fatal on drivers that restrict early shader compile
    }
  }

  public addShake(amount: number): void {
    this.shakeTrauma = Math.min(1.0, this.shakeTrauma + amount);
  }

  public rotateGarageOrbit(deltaYaw: number): void {
    this.garageOrbitAngle += deltaYaw;
  }

  public snapCameraToNext(): void {
    this.snapNextCamera = true;
  }

  public updateCamera(
    mode: CameraMode,
    px: number,
    py: number,
    pz: number,
    heading: number,
    speed: number,
    burstActive: boolean,
    isTitle: boolean,
    isGarage: boolean,
    dt: number,
    garageFootprint?: GarageVehicleFootprint,
    velX?: number,
    velZ?: number,
    lookBack = false
  ): void {
    this.elapsedTime += dt;
    this.skyMat.uniforms.uTime.value = this.elapsedTime;
    this.skyMat.uniforms.uCloudDensity.value = THREE.MathUtils.damp(
      this.skyMat.uniforms.uCloudDensity.value as number,
      this.targetCloudDensity,
      1.8,
      dt
    );
    this.skyMesh.position.set(px, 0, pz);
    if (this.lightningTimer > 0) {
      this.lightningTimer = Math.max(0, this.lightningTimer - dt);
      const t = this.lightningTimer / 0.34;
      this.lightningMat.opacity = t * (0.65 + 0.35 * Math.sin(t * 28));
      if (this.lightningTimer <= 0) this.lightningGroup.visible = false;
    }

    // Smooth per-district color grading & velocity/burst/danger shader uniforms
    if (this.gradingPass) {
      const tintU = this.gradingPass.uniforms.uDistrictTint.value as THREE.Color;
      tintU.lerp(this.districtTintTarget, 1 - Math.exp(-2.4 * dt));
      const curBias = this.gradingPass.uniforms.uExposureBias.value as number;
      this.gradingPass.uniforms.uExposureBias.value = THREE.MathUtils.damp(
        curBias,
        this.districtExposureTarget,
        2.4,
        dt
      );
      this.gradingPass.uniforms.uSpeedFactor.value = THREE.MathUtils.damp(
        this.gradingPass.uniforms.uSpeedFactor.value as number,
        this.postSpeedTarget,
        5.0,
        dt
      );
      this.gradingPass.uniforms.uBurstAberration.value = THREE.MathUtils.damp(
        this.gradingPass.uniforms.uBurstAberration.value as number,
        this.postBurstTarget,
        8.0,
        dt
      );
      this.gradingPass.uniforms.uDangerTension.value = THREE.MathUtils.damp(
        this.gradingPass.uniforms.uDangerTension.value as number,
        this.postDangerTarget,
        4.0,
        dt
      );
      this.gradingPass.uniforms.uRainLens.value = THREE.MathUtils.damp(
        this.gradingPass.uniforms.uRainLens.value as number,
        this.postRainLensTarget,
        3.5,
        dt
      );
      this.gradingPass.uniforms.uTime.value = this.elapsedTime;
      this.gradingPass.uniforms.uRes.value.set(this.renderer.domElement.width, this.renderer.domElement.height);
    }

    // Texel-snapped shadow frustum centered near player to eliminate shadow swimming while driving
    const p = getSkyPalette(this.currentTimeOfDay);
    const mapSize = this.shadowQuality === '1024' ? 1024 : 2048;
    const texelWorld = 220 / mapSize;
    this._lightForward.copy(p.keyPos).normalize();
    this._lightRight.crossVectors(this._worldUp, this._lightForward).normalize();
    this._lightUp.crossVectors(this._lightForward, this._lightRight).normalize();

    const snapX = Math.floor((px * this._lightRight.x + py * this._lightRight.y + pz * this._lightRight.z) / texelWorld) * texelWorld;
    const snapY = Math.floor((px * this._lightUp.x + py * this._lightUp.y + pz * this._lightUp.z) / texelWorld) * texelWorld;
    const projF = px * this._lightForward.x + py * this._lightForward.y + pz * this._lightForward.z;

    const tx = this._lightRight.x * snapX + this._lightUp.x * snapY + this._lightForward.x * projF;
    const ty = this._lightRight.y * snapX + this._lightUp.y * snapY + this._lightForward.y * projF;
    const tz = this._lightRight.z * snapX + this._lightUp.z * snapY + this._lightForward.z * projF;

    this.keyLight.target.position.set(tx, ty, tz);
    this.keyLight.position.set(tx + p.keyPos.x, ty + p.keyPos.y, tz + p.keyPos.z);

    if (isTitle) {
      // Heroic low three-quarter view placing the sculpted crimson coupe cleanly to the RIGHT of the title buttons
      this.titleOrbitAngle += dt * 0.05;
      const orbit = 0.52 + Math.sin(this.titleOrbitAngle) * 0.06;
      const r = 8.6;
      this.targetPos.set(
        px - Math.sin(orbit) * r,
        py + 1.54 + Math.sin(this.titleOrbitAngle * 0.7) * 0.06,
        pz + Math.cos(orbit) * r
      );
      this.targetLook.set(px - 1.9, py + 1.06, pz - 4.5);
      const blend = this.snapNextCamera ? 1 : 1 - Math.exp(-4.0 * dt);
      this.snapNextCamera = false;
      this.camPos.lerp(this.targetPos, blend);
      this.camLook.lerp(this.targetLook, blend);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 44, 4, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (isGarage) {
      this.garageOrbitAngle += dt * 0.16;
      const footprint = garageFootprint ?? { length: 4.5, width: 1.95, height: 1.35 };
      const pose = computeGarageCameraPose(
        footprint,
        this.garageOrbitAngle,
        this.camera.aspect || 16 / 9,
        GARAGE_CAMERA_FOV
      );
      this.targetPos.set(px + pose.position.x, py + pose.position.y, pz + pose.position.z);
      this.targetLook.set(px + pose.lookAt.x, py + pose.lookAt.y, pz + pose.lookAt.z);
      if (this.snapNextCamera) {
        this.camPos.copy(this.targetPos);
        this.camLook.copy(this.targetLook);
        this.camera.fov = pose.fov;
        this.snapNextCamera = false;
      } else {
        this.camPos.lerp(this.targetPos, 1 - Math.exp(-6.0 * dt));
        this.camLook.lerp(this.targetLook, 1 - Math.exp(-7.0 * dt));
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, pose.fov, 5, dt);
      }
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.updateProjectionMatrix();
      return;
    }

    const bx = Math.sin(heading);
    const bz = Math.cos(heading);
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);

    // Velocity-aligned drift look-ahead so sweeping slides show the corner apex clearly
    let lookAheadX = -bx;
    let lookAheadZ = -bz;
    let driftLatBias = 0;
    if (velX !== undefined && velZ !== undefined && Math.abs(speed) > 8) {
      const vLen = Math.hypot(velX, velZ);
      if (vLen > 4) {
        const vxN = velX / vLen;
        const vzN = velZ / vLen;
        lookAheadX = THREE.MathUtils.lerp(-bx, vxN, 0.42);
        lookAheadZ = THREE.MathUtils.lerp(-bz, vzN, 0.42);
        driftLatBias = THREE.MathUtils.clamp((vxN * rx + vzN * rz) * 2.1, -1.8, 1.8);
      }
    }

    const aspect = this.camera.aspect || 16 / 9;
    const isPortrait = aspect < 1;
    const pScale = isPortrait ? 1 + (1 - aspect) * 0.72 : 1;
    const pLift = isPortrait ? (1 - aspect) * 2.15 : 0;

    if (lookBack) {
      this.targetPos.set(px - bx * 6.8, py + 2.2 + pLift * 0.6, pz - bz * 6.8);
      this.targetLook.set(px + bx * 22, py + 1.1, pz + bz * 22);
    } else if (mode === 'bumper') {
      this.targetPos.set(px - bx * 1.95, py + 0.74, pz - bz * 1.95);
      this.targetLook.set(px - bx * 32, py + 0.72, pz - bz * 32);
    } else if (mode === 'hood') {
      this.targetPos.set(px - bx * 0.35, py + 1.38, pz - bz * 0.35);
      this.targetLook.set(px + lookAheadX * 32, py + 1.12, pz + lookAheadZ * 32);
    } else if (mode === 'cockpit') {
      this.targetPos.set(px + bx * 0.15, py + 1.16, pz + bz * 0.15);
      this.targetLook.set(px + lookAheadX * 34, py + 1.08, pz + lookAheadZ * 34);
    } else if (mode === 'cinematicDrift') {
      this.targetPos.set(px + bx * (7.6 * pScale) + rx * (3.6 + driftLatBias * 0.45), py + 2.75 + pLift, pz + bz * (7.6 * pScale) + rz * (3.6 + driftLatBias * 0.45));
      this.targetLook.set(px + lookAheadX * 10, py + (isPortrait ? 0.25 : 1.05), pz + lookAheadZ * 10);
    } else if (mode === 'chaseFar') {
      this.targetPos.set(px + bx * (10.6 * pScale) - rx * driftLatBias * 0.35, py + 3.4 + pLift, pz + bz * (10.6 * pScale) - rz * driftLatBias * 0.35);
      this.targetLook.set(px + lookAheadX * 17, py + (isPortrait ? 0.2 : 1.1), pz + lookAheadZ * 17);
    } else {
      // Athletic low chase cam with subtle drift slip framing
      this.targetPos.set(px + bx * (7.4 * pScale) - rx * driftLatBias * 0.3, py + 2.15 + pLift, pz + bz * (7.4 * pScale) - rz * driftLatBias * 0.3);
      this.targetLook.set(px + lookAheadX * 19, py + (isPortrait ? 0.1 : 1.02), pz + lookAheadZ * 19);
    }

    const kPos = lookBack || mode === 'hood' || mode === 'bumper' ? 28 : 9.2;
    const kLook = lookBack || mode === 'hood' || mode === 'bumper' ? 32 : 13.0;
    if (this.snapNextCamera) {
      this.camPos.copy(this.targetPos);
      this.camLook.copy(this.targetLook);
      this.snapNextCamera = false;
    } else {
      this.camPos.lerp(this.targetPos, 1 - Math.exp(-kPos * dt));
      this.camLook.lerp(this.targetLook, 1 - Math.exp(-kLook * dt));
    }

    // Decaying trauma^2 camera shake scaled by accessibility shakeIntensity slider
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.2);
    const shake = this.shakeTrauma * this.shakeTrauma * 0.55 * this.shakeIntensity;
    const sx = shake > 0.001 ? (Math.random() - 0.5) * shake : 0;
    const sy = shake > 0.001 ? (Math.random() - 0.5) * shake : 0;

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook);

    // Dynamic speed FOV warp + Burst punch (respects accessibility fovPunch toggle)
    const portraitFovBoost = isPortrait ? Math.min(20, (1 - aspect) * 32) : 0;
    const targetFov = (this.fovPunchEnabled
      ? 54 + Math.min(20, Math.abs(speed) * 0.24) + (burstActive ? 9 : 0)
      : 56) + portraitFovBoost;
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
    this.camera.updateProjectionMatrix();
  }

  public render(): void {
    if (this.contextLost) return;
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public getRenderStats(): { calls: number; triangles: number; geometries: number; textures: number } {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    };
  }

  public afterDraw(cb: () => number | void, onTimer: (id: number) => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!sync) {
      const tid = window.setTimeout(() => cb(), 80);
      onTimer(tid);
      return;
    }
    const poll = () => {
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        onTimer(window.setTimeout(poll, 5));
      } else {
        gl.deleteSync(sync);
        onTimer(window.setTimeout(() => cb(), 80));
      }
    };
    onTimer(window.setTimeout(poll, 5));
  }

  public dispose(): void {
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.envCache.forEach((tex) => tex.dispose());
    this.envCache.clear();
    this.envTexture = null;
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
