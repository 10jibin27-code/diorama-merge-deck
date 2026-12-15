// ─────────────────────────────────────────────────────────────
// 절차적 로우폴리 미니어처 — 외부 GLB 없이도 도는 기본 모델.
// 모든 유닛은 `assetKey`를 가지며, 같은 키의 GLB(나노바나나→Tripo/Meshy)가
// 준비되면 Diorama.setModelSource()로 1:1 교체된다. (설계서 §11 파이프라인)
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import type { EnemyKind, Family } from '../game/types';
import { FAMILIES, TIER_NAMES } from '../game/data';

const mat = (color: number, opts: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.18, flatShading: true, ...opts });

const glow = (color: number, intensity = 1.4) =>
  new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.3,
    metalness: 0,
    flatShading: true,
  });

const TIER_RING = [0x000000, 0x9fb4d8, 0x8de3ff, 0xc9a6ff, 0xffc95a, 0xff7be5];
export const STAT_TIER_LABEL = TIER_NAMES;

/** 유닛 모델의 3D 자산 키 (GLB 파일명과 동일) */
export function unitAssetKey(family: Family, tier: number): string {
  return `unit_${family}_t${tier}`;
}

function pedestal(tier: number): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.6, 0.14, 8), mat(0x1d1830, { roughness: 0.8 }));
  base.position.y = 0.07;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.028, 6, 24), glow(TIER_RING[tier], 0.9 + tier * 0.35));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.16;
  g.add(ring);
  if (tier >= 4) {
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.018, 6, 24), glow(TIER_RING[tier], 1.8));
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.22;
    g.add(ring2);
    g.userData.ring2 = ring2;
  }
  return g;
}

function crown(tier: number): THREE.Mesh {
  const c = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.22, 0.12, 6, 1, true),
    glow(0xffd76a, 1.6),
  );
  c.position.y = 0.78;
  c.name = 'crown';
  void tier;
  return c;
}

function bodyBlade(tier: number): THREE.Group {
  const g = new THREE.Group();
  const col = FAMILIES.blade.color;
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.32), mat(col));
  torso.position.y = 0.46;
  torso.castShadow = true;
  g.add(torso);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.28), mat(FAMILIES.blade.accent, { metalness: 0.45 }));
  head.position.y = 0.86;
  head.castShadow = true;
  g.add(head);
  const crest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.3), glow(0xffb27a, 1.1));
  crest.position.y = 1.0;
  g.add(crest);
  const sword = new THREE.Group();
  const bladeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.86, 0.05), glow(0xfff1d0, 0.8));
  bladeMesh.position.y = 0.43;
  sword.add(bladeMesh);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.08), mat(0xffd27a, { metalness: 0.7 }));
  sword.add(guard);
  sword.position.set(0.34, 0.44, 0.04);
  sword.rotation.z = -0.35;
  sword.name = 'weapon';
  g.add(sword);
  const cape = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.5, 4), mat(0x8a2b2b));
  cape.position.set(0, 0.42, -0.2);
  cape.rotation.x = 0.12;
  g.add(cape);
  if (tier >= 3) g.add(crown(tier));
  return g;
}

function bodyArrow(tier: number): THREE.Group {
  const g = new THREE.Group();
  const col = FAMILIES.arrow.color;
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.5, 6), mat(col));
  torso.position.y = 0.42;
  torso.castShadow = true;
  g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), mat(FAMILIES.arrow.accent));
  head.position.y = 0.76;
  g.add(head);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.3, 6), mat(0x2f7a45));
  hat.position.y = 0.94;
  hat.castShadow = true;
  g.add(hat);
  const bow = new THREE.Group();
  const limb = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.022, 5, 14, Math.PI * 1.15), mat(0xd9c48a, { metalness: 0.5 }));
  limb.rotation.z = -0.5;
  bow.add(limb);
  const string = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.44, 0.006), glow(0xccffcc, 0.6));
  string.position.x = -0.2;
  bow.add(string);
  bow.position.set(0.3, 0.46, 0.12);
  bow.name = 'weapon';
  g.add(bow);
  const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.36, 6), mat(0x4a3a22));
  quiver.position.set(-0.16, 0.5, -0.2);
  quiver.rotation.z = 0.3;
  g.add(quiver);
  if (tier >= 3) g.add(crown(tier));
  return g;
}

function bodyArcane(tier: number): THREE.Group {
  const g = new THREE.Group();
  const robe = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.68, 6), mat(0x4b2e86));
  robe.position.y = 0.36;
  robe.castShadow = true;
  g.add(robe);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 0), glow(FAMILIES.arcane.color, 1.8));
  core.position.y = 0.82;
  core.name = 'core';
  g.add(core);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.014, 5, 26), glow(0xd9c2ff, 1.4));
  halo.rotation.x = Math.PI / 2.4;
  halo.position.y = 0.84;
  halo.name = 'halo';
  g.add(halo);
  const staff = new THREE.Group();
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.86, 5), mat(0x2b1f45));
  rod.position.y = 0.3;
  staff.add(rod);
  const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), glow(0xc9a6ff, 1.6));
  tip.position.y = 0.8;
  staff.add(tip);
  staff.position.set(0.34, 0.2, 0.02);
  staff.rotation.z = 0.18;
  staff.name = 'weapon';
  g.add(staff);
  if (tier >= 3) g.add(crown(tier));
  return g;
}

function bodyAegis(tier: number): THREE.Group {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.54, 0.36), mat(FAMILIES.aegis.color, { metalness: 0.55 }));
  torso.position.y = 0.5;
  torso.castShadow = true;
  g.add(torso);
  const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.2, 0.26, 6), mat(0xcfe9ff, { metalness: 0.75 }));
  helm.position.y = 0.88;
  g.add(helm);
  const plume = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 4), glow(0x8ecbff, 1.2));
  plume.position.y = 1.06;
  g.add(plume);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.44), mat(0x9fd0ff, { metalness: 0.8, roughness: 0.3 }));
  shield.position.set(0.36, 0.5, 0.06);
  shield.name = 'weapon';
  g.add(shield);
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.06), glow(0xffffff, 1.2));
  cross.position.set(0.405, 0.5, 0.06);
  g.add(cross);
  if (tier >= 3) g.add(crown(tier));
  return g;
}

function bodyDagger(tier: number): THREE.Group {
  const g = new THREE.Group();
  const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.66, 5), mat(0x3a3320));
  cloak.position.y = 0.35;
  cloak.castShadow = true;
  g.add(cloak);
  const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), mat(FAMILIES.dagger.accent, { metalness: 0.5 }));
  head.position.y = 0.78;
  g.add(head);
  const mask = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.1), glow(FAMILIES.dagger.color, 1.5));
  mask.position.set(0, 0.78, 0.14);
  g.add(mask);
  const daggers = new THREE.Group();
  for (const s of [-1, 1]) {
    const d = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.3, 0.045), glow(0xffe9a8, 1.1));
    d.position.set(s * 0.24, 0.42, 0.18);
    d.rotation.z = s * 0.7;
    daggers.add(d);
  }
  daggers.name = 'weapon';
  g.add(daggers);
  if (tier >= 3) g.add(crown(tier));
  return g;
}

function bodySpirit(tier: number): THREE.Group {
  const g = new THREE.Group();
  const robe = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.6, 7, 1, true), mat(FAMILIES.spirit.color, { transparent: true, opacity: 0.72 }));
  robe.position.y = 0.36;
  robe.castShadow = true;
  g.add(robe);
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 1), glow(FAMILIES.spirit.color, 2.0));
  orb.position.y = 0.84;
  orb.name = 'core';
  g.add(orb);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.012, 5, 24), glow(0xd6fffb, 1.6));
  halo.rotation.x = 1.1;
  halo.position.y = 0.84;
  halo.name = 'halo';
  g.add(halo);
  const wisps = new THREE.Group();
  for (let i = 0; i < 3; i += 1) {
    const w = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 5), glow(0xbafff8, 2));
    const a = (i / 3) * Math.PI * 2;
    w.position.set(Math.cos(a) * 0.36, 0.7 + Math.sin(a) * 0.18, Math.sin(a) * 0.36);
    wisps.add(w);
  }
  wisps.name = 'wisps';
  g.add(wisps);
  if (tier >= 3) g.add(crown(tier));
  return g;
}

const BODY_BUILDERS: Record<Family, (tier: number) => THREE.Group> = {
  blade: bodyBlade,
  arrow: bodyArrow,
  arcane: bodyArcane,
  aegis: bodyAegis,
  dagger: bodyDagger,
  spirit: bodySpirit,
};

/** 유닛 1기 — 티어가 오르면 커지고, 금장·후광이 붙는다 */
export function makeUnit(family: Family, tier: number): THREE.Group {
  const root = new THREE.Group();
  root.userData.assetKey = unitAssetKey(family, tier);
  root.userData.family = family;
  root.userData.tier = tier;

  const ped = pedestal(tier);
  root.add(ped);

  const body = BODY_BUILDERS[family](tier);
  const scale = (0.82 + tier * 0.1) * 1.12;
  body.scale.setScalar(scale);
  root.add(body);
  root.userData.body = body;

  if (tier >= 4) {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.02, 6, 30), glow(TIER_RING[tier], 1.6));
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.9;
    halo.name = 'tierHalo';
    root.add(halo);
  }
  return root;
}

export function makeEnemy(kind: EnemyKind): THREE.Group {
  const root = new THREE.Group();
  root.userData.kind = kind;
  const isBoss = kind === 'boss';
  const scale = isBoss ? 2.0 : kind === 'tank' ? 1.5 : kind === 'fast' ? 1.0 : 1.25;
  const bodyColor = isBoss ? 0x8f2456 : kind === 'tank' ? 0x52407a : kind === 'fast' ? 0xb23a3a : 0x6a2a84;

  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.44, 0),
    mat(bodyColor, { roughness: 0.62, metalness: 0.3, emissive: 0x2a0a33, emissiveIntensity: 0.7 }),
  );
  shell.position.y = 0.5;
  shell.castShadow = true;
  shell.name = 'shell';
  root.add(shell);

  if (isBoss) {
    const inner = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 0), glow(0xff3b6b, 2.4));
    inner.position.y = 0.52;
    inner.name = 'core';
    root.add(inner);
    for (const s of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.46, 5), mat(0xffe0d0, { metalness: 0.3 }));
      horn.position.set(s * 0.24, 0.96, 0.02);
      horn.rotation.z = s * 0.45;
      horn.castShadow = true;
      root.add(horn);
    }
    const aura = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.03, 6, 34), glow(0xff2e6a, 1.8));
    aura.rotation.x = Math.PI / 2;
    aura.position.y = 0.06;
    aura.name = 'aura';
    root.add(aura);
  } else {
    const eyeMat = glow(kind === 'fast' ? 0xffd166 : 0xff5566, 2.2);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 6), eyeMat);
      eye.position.set(s * 0.15, 0.56, 0.36);
      root.add(eye);
    }
    if (kind === 'fast') {
      for (let i = 0; i < 5; i += 1) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.24, 4), mat(0x2a0f1a));
        const a = (i / 5) * Math.PI * 2;
        spike.position.set(Math.cos(a) * 0.34, 0.5 + Math.sin(a) * 0.3, Math.sin(a) * 0.1);
        spike.rotation.z = -a + Math.PI / 2;
        root.add(spike);
      }
    }
    if (kind === 'tank') {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.9), mat(0x241a36, { metalness: 0.6 }));
      plate.position.y = 0.24;
      plate.rotation.y = Math.PI / 4;
      root.add(plate);
    }
  }
  root.scale.setScalar(scale);
  return root;
}

/** 유물 카드용 3D 아이콘 (미니 오브젝트) */
export function makeRelicOrb(rarityColor: number): THREE.Group {
  const g = new THREE.Group();
  const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), glow(rarityColor, 1.8));
  g.add(orb);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.012, 5, 28), glow(rarityColor, 1.2));
  ring.rotation.x = 1.2;
  ring.name = 'ring';
  g.add(ring);
  return g;
}
