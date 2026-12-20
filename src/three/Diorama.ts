// ─────────────────────────────────────────────────────────────
// 3D 디오라마 — 아이소메트릭 미니어처 전장 + 연출(Juice)
// 고정 스텝 로직은 engine이 담당하고, 이 클래스는 state를 화면에 투영만 한다.
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import type { Family, GameEvent, GameState } from '../game/types';
import { FAMILIES } from '../game/data';
import { slotPosition } from '../game/engine';
import { createRng, type Rng } from '../game/rng';
import { makeEnemy, makeUnit, unitAssetKey } from './procModels';

const TILE_SIZE = 1.95;
const TILE_GAP = 0.12;
/** 타일 윗면(0.635) 바로 위 — 유닛 받침 바닥 높이 */
const UNIT_BASE_Y = 0.645;
// 가로: 대각선 아이소메트릭 / 세로(9:16): 정면에서 내려다봐 게이트(위)→보드→코어(아래)가 한 화면에 들어오게
// 세로 값은 390×844(노치 47·홈바 34)·360×740에서 보드가 HUD와 하단 독 사이, 게이트·코어가 화면 안에 오도록 수치 탐색한 결과
const CAM_LANDSCAPE = { pos: new THREE.Vector3(11.2, 12.6, 15.6), look: new THREE.Vector3(0, 0.9, 0.6), fov: 38 };
const CAM_PORTRAIT = { pos: new THREE.Vector3(0, 9.65, 15.74), look: new THREE.Vector3(0, 0.9, 1.75), fov: 52 };

interface UnitNode {
  group: THREE.Group;
  unitId: number;
  tier: number;
  family: Family;
  lastCd: number;
  attackAt: number;
  bobSeed: number;
  // 매 프레임 getObjectByName 트리 탐색을 피하려고 생성 시 한 번만 찾아 둔다
  halo: THREE.Object3D | undefined;
  core: THREE.Object3D | undefined;
  wisps: THREE.Object3D | undefined;
}

interface EnemyNode {
  group: THREE.Group;
  shellMat: THREE.MeshStandardMaterial | undefined;
  aura: THREE.Object3D | undefined;
}

interface Floater {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  life: number;
  maxLife: number;
  vy: number;
  active: boolean;
}

interface RingFx {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  from: number;
  to: number;
}

export interface DioramaCallbacks {
  onSlotClick?: (slot: number) => void;
}

export class Diorama {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private container: HTMLElement;
  private cb: DioramaCallbacks;
  private time = 0;

  private island = new THREE.Group();
  private tiles: THREE.Mesh[] = [];
  private tileTops: THREE.Mesh[] = [];
  private tileRings: THREE.Mesh[] = [];
  private unitRoot = new THREE.Group();
  private enemyRoot = new THREE.Group();
  private projRoot = new THREE.Group();
  private fxRoot = new THREE.Group();
  private unitNodes = new Map<number, UnitNode>();
  private enemyNodes = new Map<number, EnemyNode>();
  private projNodes = new Map<number, THREE.Mesh>();
  // 프레임 재사용 버퍼·풀 — 렌더 루프에서 new를 하지 않는다
  private seenUnits = new Set<number>();
  private seenEnemies = new Set<number>();
  private seenProj = new Set<number>();
  private projPool: THREE.Mesh[] = [];
  private projGeoSmall = new THREE.SphereGeometry(0.11, 8, 6);
  private projGeoBig = new THREE.SphereGeometry(0.16, 8, 6);
  private projMats = new Map<Family, THREE.MeshBasicMaterial>();
  private pickTargets: THREE.Object3D[] = [];
  private coreCrystal: THREE.Object3D | null = null;
  private floaters: Floater[] = [];
  private rings: RingFx[] = [];
  private particles!: ParticleField;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private hoveredSlot: number | null = null;
  private selectedSlot: number | null = null;
  private compatible = new Set<number>();
  private shake = 0;
  private lastCritShake = -10;
  /** OS '동작 줄이기' 설정이면 화면 흔들림을 끈다(멀미 방지) */
  private reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private pointerTarget = { x: 0, y: 0 };
  private baseCam = CAM_LANDSCAPE.pos.clone();
  private lookAt = CAM_LANDSCAPE.look.clone();
  private modelSources = new Map<string, string>();
  private unitModelCache = new Map<string, THREE.Object3D>();
  private disposed = false;
  private keyLight: THREE.DirectionalLight | null = null;
  private crystalLights: THREE.PointLight[] = [];
  /** 'low' = 그림자 1024·PCF, 크리스탈 라이트 끔, pixelRatio ≤1.5, 파티클 절반 */
  quality: 'high' | 'low' = 'high';
  private perfFrames = 0;
  private perfTime = 0;
  private perfChecked = false;
  /** 연출 전용 결정론 RNG — 게임 RNG 상태를 건드리지 않고, 같은 판은 같은 연출로 재현된다 */
  private fx: Rng = createRng(0xd10a3a);

  constructor(container: HTMLElement, cb: DioramaCallbacks = {}) {
    this.container = container;
    this.cb = cb;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'manipulation';

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x0a0d21, 0.016);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
    this.camera.position.copy(this.baseCam);
    this.camera.lookAt(this.lookAt);

    this.unitRoot.name = 'unitRoot';
    this.enemyRoot.name = 'enemyRoot';
    this.projRoot.name = 'projRoot';
    this.buildSky();
    this.buildLights();
    this.buildIsland();
    this.buildBoard();
    this.buildDecor();
    this.buildCauseway();

    this.scene.add(this.island, this.unitRoot, this.enemyRoot, this.projRoot, this.fxRoot);
    this.particles = new ParticleField(this.fxRoot, this.fx);
    this.buildFloaters();
    this.buildRings();

    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('resize', this.resize);
    this.resize();

    // ?quality=low|high 로 강제 가능(QA). 아니면 저사양 기기는 처음부터 low, 나머지는 첫 프레임 측정 후 자동 판단
    const forced = new URLSearchParams(window.location.search).get('quality');
    if (forced === 'low' || forced === 'high') this.perfChecked = true;
    if (forced === 'low' || (forced !== 'high' && isLowEndDevice())) this.setQuality('low');
  }

  /** 저사양 모드 전환 — 한 번 low로 내려가면 세션 동안 유지한다 */
  setQuality(q: 'high' | 'low') {
    if (q === this.quality || q === 'high') return;
    this.quality = q;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    if (this.keyLight) {
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
    for (const l of this.crystalLights) l.visible = false;
    this.particles.budget = 0.5;
    this.resize();
  }

  /** 워밍업 60프레임 이후 180프레임 평균이 45fps 미만이면 low로 내린다 */
  private measurePerf(dtRaw: number) {
    if (this.perfChecked) return;
    this.perfFrames += 1;
    if (this.perfFrames <= 60) return;
    this.perfTime += dtRaw;
    if (this.perfFrames < 240) return;
    this.perfChecked = true;
    if (this.perfTime / 180 > 1 / 45) this.setQuality('low');
  }

  // ── 무대 ────────────────────────────────────────────────────
  private buildSky() {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(120, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          top: { value: new THREE.Color(0x05070f) },
          mid: { value: new THREE.Color(0x1b1f4a) },
          bottom: { value: new THREE.Color(0x3a1f5c) },
        },
        vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `
          uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vPos;
          void main(){
            float h = normalize(vPos).y;
            vec3 c = mix(bottom, mid, smoothstep(-0.35, 0.25, h));
            c = mix(c, top, smoothstep(0.2, 0.95, h));
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    );
    this.scene.add(sky);

    const starGeo = new THREE.BufferGeometry();
    const count = 420;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const r = 60 + this.fx.next() * 40;
      const theta = this.fx.next() * Math.PI * 2;
      const phi = Math.acos(this.fx.next() * 0.9 + 0.05);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.8 + 4;
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xcfd8ff, size: 0.55, sizeAttenuation: true, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    this.scene.add(stars);
  }

  private buildLights() {
    this.scene.add(new THREE.HemisphereLight(0x9fc0ff, 0x241a38, 1.05));
    const key = new THREE.DirectionalLight(0xffe9c9, 2.6);
    key.position.set(9, 16, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 46;
    key.shadow.camera.left = -14;
    key.shadow.camera.right = 14;
    key.shadow.camera.top = 14;
    key.shadow.camera.bottom = -14;
    key.shadow.bias = -0.0012;
    key.shadow.normalBias = 0.02;
    this.scene.add(key);
    this.keyLight = key;

    const rim = new THREE.DirectionalLight(0x7ea8ff, 1.1);
    rim.position.set(-10, 8, -12);
    this.scene.add(rim);

    const warm = new THREE.PointLight(0xff7a3d, 26, 26, 2);
    warm.position.set(-7.5, 4.2, 6.5);
    this.scene.add(warm);

    const cool = new THREE.PointLight(0x53e5ff, 22, 24, 2);
    cool.position.set(7.5, 3.4, -6);
    this.scene.add(cool);
  }

  private buildIsland() {
    const topMat = new THREE.MeshStandardMaterial({ color: 0x2f4f3c, roughness: 0.92, metalness: 0.02, flatShading: true });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(7.8, 7.35, 1.1, 14, 1), topMat);
    top.position.y = -0.55;
    top.receiveShadow = true;
    top.castShadow = true;
    this.island.add(top);

    const soil = new THREE.Mesh(
      new THREE.CylinderGeometry(7.35, 4.4, 2.4, 12, 1),
      new THREE.MeshStandardMaterial({ color: 0x3b2f4d, roughness: 1, flatShading: true }),
    );
    soil.position.y = -2.25;
    soil.castShadow = true;
    this.island.add(soil);

    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(4.4, 4.2, 9),
      new THREE.MeshStandardMaterial({ color: 0x241d33, roughness: 1, flatShading: true }),
    );
    tip.position.y = -5.5;
    tip.rotation.y = 0.3;
    this.island.add(tip);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(7.72, 0.075, 6, 64),
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x6b5bff, emissiveIntensity: 1.5, roughness: 0.4 }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.02;
    this.island.add(rim);

    // 보드 받침 플랫폼
    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(4.35, 4.55, 0.42, 8, 1),
      new THREE.MeshStandardMaterial({ color: 0x1b1730, roughness: 0.65, metalness: 0.35, flatShading: true }),
    );
    platform.position.y = 0.18;
    platform.rotation.y = Math.PI / 8;
    platform.castShadow = true;
    platform.receiveShadow = true;
    this.island.add(platform);

    const platformRim = new THREE.Mesh(
      new THREE.TorusGeometry(4.42, 0.04, 5, 48),
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffc95a, emissiveIntensity: 1.1 }),
    );
    platformRim.rotation.x = Math.PI / 2;
    platformRim.position.y = 0.4;
    this.island.add(platformRim);
  }

  private buildBoard() {
    for (let slot = 0; slot < 9; slot += 1) {
      const { x, z } = slotPosition(slot);
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE, 0.26, TILE_SIZE),
        new THREE.MeshStandardMaterial({ color: 0x241c3d, roughness: 0.6, metalness: 0.3, flatShading: true }),
      );
      tile.position.set(x, 0.5, z);
      tile.receiveShadow = true;
      tile.castShadow = true;
      tile.userData.slot = slot;
      this.island.add(tile);
      this.tiles.push(tile);

      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(TILE_SIZE - TILE_GAP, TILE_SIZE - TILE_GAP),
        new THREE.MeshStandardMaterial({
          color: 0x120e22,
          emissive: 0x2a1f4d,
          emissiveIntensity: 0.35,
          roughness: 0.35,
          metalness: 0.1,
          transparent: true,
          opacity: 0.96,
        }),
      );
      top.rotation.x = -Math.PI / 2;
      top.position.set(x, 0.635, z);
      top.userData.slot = slot;
      this.island.add(top);
      this.tileTops.push(top);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.66, 0.75, 6),
        new THREE.MeshBasicMaterial({ color: 0x6f5bff, transparent: true, opacity: 0.32, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.rotation.z = Math.PI / 6;
      ring.position.set(x, 0.645, z);
      this.island.add(ring);
      this.tileRings.push(ring);
    }
    this.pickTargets = [...this.tileTops, ...this.tiles];
  }

  private buildDecor() {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x4a4460, roughness: 0.95, flatShading: true });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7d5a, roughness: 0.85, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1, flatShading: true });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: 0x8b6bff,
      emissiveIntensity: 1.5,
      roughness: 0.25,
      flatShading: true,
    });

    const treeSpots: [number, number, number][] = [
      [-6.1, 0, -3.4],
      [-6.6, 0, 1.6],
      [6.2, 0, -1.2],
      [5.6, 0, 4.2],
      [-4.4, 0, 5.2],
    ];
    for (const [x, , z] of treeSpots) {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.1, 5), trunkMat);
      trunk.position.y = 0.55;
      trunk.castShadow = true;
      g.add(trunk);
      for (let i = 0; i < 3; i += 1) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.95 - i * 0.2, 1.0, 7), leafMat);
        cone.position.y = 1.25 + i * 0.52;
        cone.castShadow = true;
        g.add(cone);
      }
      g.position.set(x, 0, z);
      g.rotation.y = this.fx.next() * Math.PI;
      g.scale.setScalar(0.85 + this.fx.next() * 0.35);
      this.island.add(g);
    }

    const crystalSpots: [number, number][] = [
      [5.1, -5.2],
      [-5.6, -5.4],
      [2.2, -6.3],
    ];
    for (const [x, z] of crystalSpots) {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), crystalMat);
      c.position.set(x, 0.72, z);
      c.rotation.y = this.fx.next();
      c.scale.set(1, 1.7, 1);
      c.castShadow = true;
      this.island.add(c);
      const light = new THREE.PointLight(0x9d7bff, 6, 6, 2);
      light.position.set(x, 1.2, z);
      this.island.add(light);
      this.crystalLights.push(light);
    }

    for (let i = 0; i < 9; i += 1) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 + this.fx.next() * 0.2, 0), rockMat);
      const a = (i / 9) * Math.PI * 2 + 0.3;
      const r = 7.0 + this.fx.next() * 0.5;
      rock.position.set(Math.cos(a) * r, 0.18, Math.sin(a) * r);
      rock.rotation.set(this.fx.next(), this.fx.next(), this.fx.next());
      rock.castShadow = true;
      this.island.add(rock);
    }

    // 코어 크리스탈(방어 대상) — 보드 뒤쪽
    const core = new THREE.Group();
    const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), crystalMat);
    coreGem.position.y = 1.0;
    coreGem.castShadow = true;
    core.add(coreGem);
    const coreRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.035, 5, 30),
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x53e5ff, emissiveIntensity: 1.6 }),
    );
    coreRing.rotation.x = 1.2;
    core.add(coreRing);
    core.position.set(0, 0.35, 4.6);
    core.name = 'coreCrystal';
    this.island.add(core);
    this.coreCrystal = core;
  }

  private buildCauseway() {
    const stone = new THREE.MeshStandardMaterial({ color: 0x2a2440, roughness: 0.9, metalness: 0.12, flatShading: true });
    const lane = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.5, 6.4), stone);
    lane.position.set(0, 0.05, -7.4);
    lane.receiveShadow = true;
    lane.castShadow = true;
    this.island.add(lane);

    for (let i = 0; i < 4; i += 1) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.08, 1.3), stone);
      slab.position.set(0, 0.32, -5.5 - i * 2.0);
      slab.receiveShadow = true;
      this.island.add(slab);
    }

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.0, 6.4), stone);
      rail.position.set(side * 5.3, 0.75, -7.4);
      rail.castShadow = true;
      this.island.add(rail);
      for (let i = 0; i < 3; i += 1) {
        const lamp = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 8, 6),
          new THREE.MeshStandardMaterial({ color: 0x000000, emissive: side > 0 ? 0x53e5ff : 0xff7a3d, emissiveIntensity: 2.4 }),
        );
        lamp.position.set(side * 5.3, 1.35, -5.8 - i * 2.8);
        this.island.add(lamp);
      }
    }
    const gate = new THREE.Mesh(
      new THREE.TorusGeometry(2.1, 0.17, 8, 30, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff2e6a, emissiveIntensity: 1.6 }),
    );
    gate.position.set(0, 0.4, -10.6);
    this.island.add(gate);
    const portal = new THREE.Mesh(
      new THREE.CircleGeometry(2.0, 24, 0, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0xff2e6a, transparent: true, opacity: 0.16, side: THREE.DoubleSide }),
    );
    portal.position.set(0, 0.42, -10.6);
    this.island.add(portal);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 2.2, 0.36), stone);
      pillar.position.set(side * 2.1, 1.1, -10.6);
      pillar.castShadow = true;
      this.island.add(pillar);
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff7a3d, emissiveIntensity: 2.2 }),
      );
      cap.position.set(side * 2.1, 2.32, -10.6);
      this.island.add(cap);
    }
  }

  // ── 연출 풀 ─────────────────────────────────────────────────
  private buildFloaters() {
    for (let i = 0; i < 26; i += 1) {
      const canvas = document.createElement('canvas');
      // 4:1 캔버스 — 'WAVE CLEAR'·'OVERDRIVE' 같은 긴 문구가 잘리지 않게 가로 여유를 둔다
      canvas.width = 512;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false }),
      );
      sprite.visible = false;
      sprite.scale.set(4.8, 1.2, 1);
      sprite.renderOrder = 20;
      this.fxRoot.add(sprite);
      this.floaters.push({ sprite, canvas, ctx, texture, life: 0, maxLife: 1, vy: 1, active: false });
    }
  }

  private buildRings() {
    for (let i = 0; i < 12; i += 1) {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.6, 0.78, 24),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.fxRoot.add(mesh);
      this.rings.push({ mesh, life: 0, maxLife: 0.4, from: 1, to: 2 });
    }
  }

  private spawnFloater(text: string, x: number, y: number, z: number, color: string, big: boolean) {
    const f = this.floaters.find((it) => !it.active) ?? this.floaters[0];
    f.active = true;
    f.life = 0;
    f.maxLife = big ? 1.1 : 0.8;
    f.vy = big ? 2.2 : 1.7;
    f.ctx.clearRect(0, 0, f.canvas.width, f.canvas.height);
    const lineWidth = big ? 10 : 7;
    let size = big ? 74 : 53;
    f.ctx.font = `bold ${size}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    // 캔버스 폭을 넘는 문구는 글자 크기를 줄여 맞춘다(외곽선 두께만큼 여백)
    const maxWidth = f.canvas.width - lineWidth * 2;
    const measured = f.ctx.measureText(text).width;
    if (measured > maxWidth) {
      size = Math.floor((size * maxWidth) / measured);
      f.ctx.font = `bold ${size}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    }
    f.ctx.textAlign = 'center';
    f.ctx.textBaseline = 'middle';
    f.ctx.lineWidth = lineWidth;
    f.ctx.strokeStyle = 'rgba(6,4,16,0.92)';
    f.ctx.strokeText(text, f.canvas.width / 2, f.canvas.height / 2);
    f.ctx.fillStyle = color;
    f.ctx.fillText(text, f.canvas.width / 2, f.canvas.height / 2);
    f.texture.needsUpdate = true;
    f.sprite.position.set(x, y, z);
    f.sprite.material.opacity = 1;
    f.sprite.scale.set(big ? 6.4 : 4.6, big ? 1.6 : 1.15, 1);
    f.sprite.visible = true;
  }

  private spawnRing(x: number, y: number, z: number, color: number, from = 0.6, to = 3.2) {
    const r = this.rings.find((it) => it.life <= 0) ?? this.rings[0];
    r.life = r.maxLife;
    r.from = from;
    r.to = to;
    r.mesh.position.set(x, y, z);
    (r.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
    (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85;
    r.mesh.scale.setScalar(from);
    r.mesh.visible = true;
  }

  burst(x: number, y: number, z: number, color: number, count = 16, power = 3) {
    this.particles.burst(x, y, z, color, count, power);
  }

  shakeBy(power: number) {
    if (this.reduceMotion) return;
    this.shake = Math.min(1.25, this.shake + power);
  }

  // ── 이벤트 → 연출 ───────────────────────────────────────────
  handleEvent(ev: GameEvent) {
    switch (ev.type) {
      case 'hit': {
        const col = FAMILIES[ev.family].cssColor;
        const label = ev.amount >= 1000 ? `${(ev.amount / 1000).toFixed(1)}K` : `${Math.round(ev.amount)}`;
        const big = ev.crit || ev.amount >= 600;
        this.spawnFloater(
          ev.crit ? `${label}!` : label,
          ev.x + (this.fx.next() - 0.5) * 0.6,
          1.62,
          ev.z,
          ev.crit ? '#ffd76a' : col,
          big,
        );
        this.burst(ev.x, 1.05, ev.z, FAMILIES[ev.family].color, ev.crit ? 20 : 8, ev.crit ? 4 : 2.2);
        if (ev.crit) {
          this.spawnRing(ev.x, 0.5, ev.z, FAMILIES[ev.family].color, 0.4, 2.2);
          // 치명타 흔들림도 0.25초에 한 번 — 연타 시 흔들림이 상한(1.25)에 붙어 있지 않게
          if (this.time - this.lastCritShake >= 0.25) {
            this.shakeBy(0.1);
            this.lastCritShake = this.time;
          }
        }
        break;
      }
      case 'kill': {
        const boss = ev.kind === 'boss';
        this.burst(ev.x, 0.9, ev.z, boss ? 0xff2e6a : 0x9a6bff, boss ? 70 : 18, boss ? 8 : 3.2);
        this.spawnRing(ev.x, 0.4, ev.z, boss ? 0xff2e6a : 0x8a6bff, 0.5, boss ? 6 : 2.6);
        this.spawnFloater(`+${ev.gold}G`, ev.x, 2.15, ev.z, '#ffd76a', false);
        this.shakeBy(boss ? 0.5 : 0.06);
        break;
      }
      case 'coreHit': {
        this.spawnFloater(`-${Math.round(ev.amount)}`, 0, 2.1, 4.6, '#ff5d7a', true);
        this.burst(0, 1.4, 4.6, 0xff2e6a, 24, 4);
        this.shakeBy(0.28);
        break;
      }
      case 'merge': {
        const p = slotPosition(ev.slot);
        this.spawnRing(p.x, 0.68, p.z, 0xffd76a, 0.4, 3.4);
        this.burst(p.x, 0.95, p.z, FAMILIES[ev.family].color, 34, 4.6);
        this.spawnFloater(`T${ev.tier}`, p.x, 2.2, p.z, '#ffe9a8', true);
        this.shakeBy(0.14);
        break;
      }
      case 'summon': {
        const p = slotPosition(ev.slot);
        this.spawnRing(p.x, 0.68, p.z, FAMILIES[ev.family].color, 0.3, 2.4);
        this.burst(p.x, 0.9, p.z, FAMILIES[ev.family].color, 16, 2.8);
        break;
      }
      case 'overdrive': {
        const p = slotPosition(ev.slot);
        this.spawnRing(p.x, 0.5, p.z, 0xff7be5, 0.5, 7);
        this.burst(p.x, 1.1, p.z, 0xff7be5, 80, 7.5);
        this.spawnFloater('OVERDRIVE', p.x, 2.6, p.z, '#ff7be5', true);
        this.shakeBy(0.6);
        break;
      }
      case 'combo': {
        this.spawnFloater(`연쇄 ×${ev.chain}`, 0, 3.4, 1.0, '#6ff0e6', true);
        this.spawnRing(0, 0.5, 1.0, 0x6ff0e6, 0.6, 4.5);
        break;
      }
      case 'waveStart': {
        this.spawnFloater(ev.isBoss ? `BOSS ${ev.wave}` : `WAVE ${ev.wave}`, 0, 2.1, -3.6, ev.isBoss ? '#ff5d7a' : '#a8f0ff', true);
        this.shakeBy(ev.isBoss ? 0.45 : 0.18);
        break;
      }
      case 'waveClear': {
        this.spawnFloater('WAVE CLEAR', 0, 3.6, 1.2, '#7ef08c', true);
        this.burst(0, 1.2, 1.2, 0x7ef08c, 40, 5);
        break;
      }
      case 'coreDead': {
        this.shakeBy(1.2);
        this.burst(0, 1.2, 4.6, 0xff2e6a, 120, 9);
        break;
      }
      case 'victory': {
        for (let i = 0; i < 5; i += 1) {
          window.setTimeout(() => {
            this.burst((this.fx.next() - 0.5) * 8, 2 + this.fx.next() * 2, (this.fx.next() - 0.5) * 8, 0xffd76a, 50, 6);
          }, i * 220);
        }
        break;
      }
      default:
        break;
    }
  }

  setSelection(slot: number | null, compatible: number[]) {
    this.selectedSlot = slot;
    this.compatible = new Set(compatible);
  }

  // ── 프레임 갱신 ─────────────────────────────────────────────
  update(state: GameState, dtRaw: number) {
    if (this.disposed) return;
    const dt = Math.min(dtRaw, 0.05);
    this.time += dt;
    this.measurePerf(dtRaw);

    // 섬이 출렁일 때 유닛·적·투사체도 같은 높이로 따라가야 타일에서 뜨거나 파묻히지 않는다
    const islandY = Math.sin(this.time * 0.55) * 0.07;
    this.island.position.y = islandY;
    this.unitRoot.position.y = islandY;
    this.enemyRoot.position.y = islandY;
    this.projRoot.position.y = islandY;
    if (this.coreCrystal) this.coreCrystal.rotation.y += dt * 0.6;

    this.syncUnits(state, dt);
    this.syncEnemies(state, dt);
    this.syncProjectiles(state);
    this.updateTiles(state);
    this.updateFx(dt);
    this.updateCamera(dt);

    this.renderer.render(this.scene, this.camera);
  }

  private buildUnitMesh(family: Family, tier: number): THREE.Group {
    const key = unitAssetKey(family, tier);
    const cached = this.unitModelCache.get(key);
    if (cached) {
      const clone = cached.clone(true);
      const wrap = new THREE.Group();
      wrap.add(clone);
      return wrap;
    }
    return makeUnit(family, tier);
  }

  private syncUnits(state: GameState, dt: number) {
    const seen = this.seenUnits;
    seen.clear();
    for (let slot = 0; slot < 9; slot += 1) {
      const unit = state.board[slot];
      if (!unit) continue;
      seen.add(unit.id);
      let node = this.unitNodes.get(unit.id);
      if (!node || node.tier !== unit.tier || node.family !== unit.family) {
        if (node) {
          this.unitRoot.remove(node.group);
          disposeObject(node.group);
        }
        const group = this.buildUnitMesh(unit.family, unit.tier);
        const p = slotPosition(slot);
        group.position.set(p.x, UNIT_BASE_Y, p.z);
        group.userData.slot = slot;
        this.unitRoot.add(group);
        const body = group.userData.body as THREE.Group | undefined;
        node = {
          group,
          unitId: unit.id,
          tier: unit.tier,
          family: unit.family,
          lastCd: 1,
          attackAt: -10,
          bobSeed: this.fx.next() * 6.28,
          halo: group.getObjectByName('tierHalo'),
          core: body?.getObjectByName('core'),
          wisps: body?.getObjectByName('wisps'),
        };
        this.unitNodes.set(unit.id, node);
      }
      const p = slotPosition(slot);
      node.group.userData.slot = slot;
      node.group.position.x = THREE.MathUtils.damp(node.group.position.x, p.x, 14, dt);
      node.group.position.z = THREE.MathUtils.damp(node.group.position.z, p.z, 14, dt);
      // 받침 바닥이 타일 윗면(0.635) 아래로 내려가지 않게 위쪽으로만 0~0.05 띄운다
      const bob = (Math.sin(this.time * 2.1 + node.bobSeed) + 1) * 0.025;
      node.group.position.y = UNIT_BASE_Y + bob;

      if (unit.cd > node.lastCd + 0.0005) node.attackAt = this.time;
      node.lastCd = unit.cd;

      const since = this.time - node.attackAt;
      const punch = since >= 0 && since < 0.16 ? Math.sin((since / 0.16) * Math.PI) : 0;
      node.group.scale.setScalar(1 + punch * 0.11);
      node.group.rotation.x = -punch * 0.16;

      if (node.halo) node.halo.rotation.z += dt * 1.4;
      if (node.core) node.core.rotation.y += dt * 2.2;
      if (node.wisps) node.wisps.rotation.y += dt * 1.8;
    }
    // Map 순회 중 현재 항목 delete는 명세상 안전 — 복사 배열을 만들지 않는다
    for (const [id, node] of this.unitNodes) {
      if (!seen.has(id)) {
        this.unitRoot.remove(node.group);
        disposeObject(node.group);
        this.unitNodes.delete(id);
      }
    }
  }

  private syncEnemies(state: GameState, dt: number) {
    const seen = this.seenEnemies;
    seen.clear();
    const auraScale = 1 + Math.sin(this.time * 3) * 0.06;
    for (const enemy of state.enemies) {
      seen.add(enemy.id);
      let node = this.enemyNodes.get(enemy.id);
      if (!node) {
        const group = makeEnemy(enemy.kind);
        group.userData.enemyId = enemy.id;
        this.enemyRoot.add(group);
        const shell = group.getObjectByName('shell') as THREE.Mesh | undefined;
        node = {
          group,
          shellMat: shell ? (shell.material as THREE.MeshStandardMaterial) : undefined,
          aura: group.getObjectByName('aura'),
        };
        if (node.shellMat) node.shellMat.emissive.setHex(0xffffff);
        this.enemyNodes.set(enemy.id, node);
      }
      const bob = Math.sin(this.time * 6 + enemy.id) * 0.06;
      node.group.position.set(enemy.x, 0.34 + bob, enemy.z);
      node.group.rotation.y = Math.PI + Math.sin(this.time * 4 + enemy.id) * 0.08;
      if (node.shellMat) node.shellMat.emissiveIntensity = Math.max(0, enemy.hitFlash) * 1.6;
      if (node.aura) {
        node.aura.rotation.z += dt * 1.6;
        node.aura.scale.setScalar(auraScale);
      }
    }
    for (const [id, node] of this.enemyNodes) {
      if (!seen.has(id)) {
        this.enemyRoot.remove(node.group);
        disposeObject(node.group);
        this.enemyNodes.delete(id);
      }
    }
  }

  private projMaterial(family: Family): THREE.MeshBasicMaterial {
    let m = this.projMats.get(family);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: FAMILIES[family].color, transparent: true, opacity: 0.95 });
      this.projMats.set(family, m);
    }
    return m;
  }

  private syncProjectiles(state: GameState) {
    const seen = this.seenProj;
    seen.clear();
    for (const p of state.projectiles) {
      seen.add(p.id);
      let mesh = this.projNodes.get(p.id);
      if (!mesh) {
        // 공유 지오메트리·계열별 공유 머티리얼 + 메시 풀 — 발사마다 GPU 버퍼를 새로 올리지 않는다
        mesh = this.projPool.pop() ?? new THREE.Mesh(this.projGeoSmall, this.projMaterial(p.family));
        mesh.geometry = p.family === 'arcane' ? this.projGeoBig : this.projGeoSmall;
        mesh.material = this.projMaterial(p.family);
        mesh.visible = true;
        if (!mesh.parent) this.projRoot.add(mesh);
        this.projNodes.set(p.id, mesh);
      }
      const k = Math.min(1, p.t / Math.max(0.001, p.travel));
      const x = THREE.MathUtils.lerp(p.fromX, p.tx, k);
      const z = THREE.MathUtils.lerp(p.fromZ, p.tz, k);
      mesh.position.set(x, 1.0 + Math.sin(k * Math.PI) * 0.4, z);
      const s = 1 + Math.sin(this.time * 30 + p.id) * 0.15;
      mesh.scale.setScalar(s);
    }
    for (const [id, mesh] of this.projNodes) {
      if (!seen.has(id)) {
        mesh.visible = false;
        this.projPool.push(mesh);
        this.projNodes.delete(id);
      }
    }
  }

  private updateTiles(state: GameState) {
    const pulse = 0.5 + Math.sin(this.time * 4) * 0.5;
    for (let slot = 0; slot < 9; slot += 1) {
      const unit = state.board[slot];
      const topMat = this.tileTops[slot].material as THREE.MeshStandardMaterial;
      const ringMat = this.tileRings[slot].material as THREE.MeshBasicMaterial;
      const selected = this.selectedSlot === slot;
      const compatible = this.compatible.has(slot);
      const hovered = this.hoveredSlot === slot;

      if (unit) {
        const fam = FAMILIES[unit.family];
        topMat.emissive.setHex(fam.color);
        topMat.emissiveIntensity = 0.18 + unit.tier * 0.06 + (selected ? 0.35 : 0) + (hovered ? 0.1 : 0);
        ringMat.color.setHex(fam.color);
        ringMat.opacity = 0.28 + unit.tier * 0.08;
      } else {
        topMat.emissive.setHex(compatible ? 0xffd76a : 0x2a1f4d);
        topMat.emissiveIntensity = compatible ? 0.35 + pulse * 0.55 : 0.28 + (hovered ? 0.25 : 0);
        ringMat.color.setHex(compatible ? 0xffd76a : 0x6f5bff);
        ringMat.opacity = compatible ? 0.55 + pulse * 0.4 : 0.24 + (hovered ? 0.3 : 0);
      }
      if (selected) {
        ringMat.color.setHex(0xffffff);
        ringMat.opacity = 0.65 + pulse * 0.35;
      }
      const scale = selected ? 1.03 : hovered ? 1.015 : 1;
      this.tileTops[slot].scale.setScalar(scale);
      this.tileRings[slot].scale.setScalar(selected ? 1.04 + pulse * 0.04 : 1);
    }
  }

  private updateFx(dt: number) {
    for (const f of this.floaters) {
      if (!f.active) continue;
      f.life += dt;
      const k = f.life / f.maxLife;
      if (k >= 1) {
        f.active = false;
        f.sprite.visible = false;
        continue;
      }
      f.sprite.position.y += f.vy * dt;
      f.sprite.position.x += Math.sin(f.life * 8) * dt * 0.25;
      f.sprite.material.opacity = 1 - Math.pow(k, 2.2);
    }
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const k = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.from, r.to, k));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k);
      if (r.life <= 0) r.mesh.visible = false;
    }
    this.particles.update(dt);
  }

  private updateCamera(dt: number) {
    const px = this.pointerTarget.x;
    const py = this.pointerTarget.y;
    const targetX = this.baseCam.x + px * 1.6;
    const targetY = this.baseCam.y - py * 0.9;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, targetX, 3.2, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetY, 3.2, dt);
    this.camera.position.z = this.baseCam.z;

    if (this.shake > 0.001) {
      this.shake = Math.max(0, this.shake - dt * 2.6);
      const amp = this.shake * 0.32;
      this.camera.position.x += (this.fx.next() - 0.5) * amp;
      this.camera.position.y += (this.fx.next() - 0.5) * amp;
      this.camera.position.z += (this.fx.next() - 0.5) * amp * 0.6;
    }
    this.camera.lookAt(this.lookAt);
  }

  // ── 입력 ────────────────────────────────────────────────────
  private setPointer(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerTarget.x = this.pointer.x;
    this.pointerTarget.y = this.pointer.y;
  }

  private pick(): number | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const tileHits = this.raycaster.intersectObjects(this.pickTargets, false);
    if (tileHits.length > 0) return tileHits[0].object.userData.slot as number;
    const unitHits = this.raycaster.intersectObjects(this.unitRoot.children, true);
    if (unitHits.length > 0) {
      let o: THREE.Object3D | null = unitHits[0].object;
      while (o && o.userData.slot === undefined) o = o.parent;
      if (o) return o.userData.slot as number;
    }
    return null;
  }

  private onPointerDown = (e: PointerEvent) => {
    this.setPointer(e);
    const slot = this.pick();
    if (slot !== null) this.cb.onSlotClick?.(slot);
  };

  private onPointerMove = (e: PointerEvent) => {
    this.setPointer(e);
    this.hoveredSlot = this.pick();
    this.renderer.domElement.style.cursor = this.hoveredSlot !== null ? 'pointer' : 'default';
  };

  private onPointerLeave = () => {
    this.hoveredSlot = null;
    this.pointerTarget.x = 0;
    this.pointerTarget.y = 0;
  };

  resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const preset = w / h < 0.85 ? CAM_PORTRAIT : CAM_LANDSCAPE;
    this.baseCam.copy(preset.pos);
    this.lookAt.copy(preset.look);
    this.camera.fov = preset.fov;
    this.camera.updateProjectionMatrix();
  };

  /** 준비된 GLB가 있으면 절차적 메시 대신 사용 (나노바나나 → GLB 파이프라인) */
  async setModelSource(key: string, url: string) {
    this.modelSources.set(key, url);
    try {
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = false;
        }
      });
      this.unitModelCache.set(key, gltf.scene);
      for (const [, node] of [...this.unitNodes.entries()]) {
        this.unitRoot.remove(node.group);
        disposeObject(node.group);
      }
      this.unitNodes.clear();
    } catch (err) {
      console.warn(`[diorama] GLB 로드 실패, 절차적 메시 유지: ${key}`, err);
    }
  }

  dispose() {
    this.disposed = true;
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('resize', this.resize);
    disposeObject(this.scene);
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

function isLowEndDevice(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 8;
  const mem = nav.deviceMemory ?? 8;
  return cores <= 4 || mem <= 4;
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
    else m?.dispose();
  });
}

// ── 파티클 필드 (가산 혼합) ────────────────────────────────────
class ParticleField {
  private points: THREE.Points;
  private positions: Float32Array;
  private colors: Float32Array;
  private data: { vx: number; vy: number; vz: number; life: number; max: number; r: number; g: number; b: number }[] = [];
  private cursor = 0;
  private count = 700;
  private tmpColor = new THREE.Color();
  /** 저사양 모드에서 0.5 — 버스트당 파티클 수 배율 */
  budget = 1;

  private fx: Rng;

  constructor(parent: THREE.Object3D, fx: Rng) {
    this.fx = fx;
    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(this.count * 3);
    this.colors = new Float32Array(this.count * 3);
    for (let i = 0; i < this.count; i += 1) {
      this.positions[i * 3 + 1] = -999;
      this.data.push({ vx: 0, vy: 0, vz: 0, life: 0, max: 1, r: 0, g: 0, b: 0 });
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.24,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    parent.add(this.points);
  }

  burst(x: number, y: number, z: number, color: number, count: number, power: number) {
    const c = this.tmpColor.setHex(color);
    const n = Math.max(1, Math.round(count * this.budget));
    for (let i = 0; i < n; i += 1) {
      const idx = this.cursor % this.count;
      this.cursor += 1;
      const d = this.data[idx];
      const theta = this.fx.next() * Math.PI * 2;
      const phi = Math.acos(this.fx.next() * 1.6 - 0.6);
      const speed = power * (0.35 + this.fx.next() * 0.9);
      d.vx = Math.sin(phi) * Math.cos(theta) * speed;
      d.vz = Math.sin(phi) * Math.sin(theta) * speed;
      d.vy = Math.abs(Math.cos(phi)) * speed * 1.15 + 0.6;
      d.life = 0.45 + this.fx.next() * 0.55;
      d.max = d.life;
      d.r = c.r;
      d.g = c.g;
      d.b = c.b;
      this.positions[idx * 3] = x;
      this.positions[idx * 3 + 1] = y;
      this.positions[idx * 3 + 2] = z;
      this.colors[idx * 3] = c.r;
      this.colors[idx * 3 + 1] = c.g;
      this.colors[idx * 3 + 2] = c.b;
    }
  }

  update(dt: number) {
    const geo = this.points.geometry;
    for (let i = 0; i < this.count; i += 1) {
      const d = this.data[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      const k = Math.max(0, d.life / d.max);
      d.vy -= 9.5 * dt;
      this.positions[i * 3] += d.vx * dt;
      this.positions[i * 3 + 1] += d.vy * dt;
      this.positions[i * 3 + 2] += d.vz * dt;
      if (this.positions[i * 3 + 1] < 0.2) {
        this.positions[i * 3 + 1] = 0.2;
        d.vy = Math.abs(d.vy) * 0.32;
        d.vx *= 0.6;
        d.vz *= 0.6;
      }
      this.colors[i * 3] = d.r * k;
      this.colors[i * 3 + 1] = d.g * k;
      this.colors[i * 3 + 2] = d.b * k;
      if (d.life <= 0) this.positions[i * 3 + 1] = -999;
    }
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}
