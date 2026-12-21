import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { useI18n } from '../lib/i18n';
import { VISEMES, isVowel } from '../lib/visemes';

/**
 * Interlocuteur 3D : personnages Microsoft Rocketbox (licence MIT, voir /avatars/LICENSE-Microsoft-Rocketbox.txt),
 * convertis en GLB compressés (≈ 0,4 à 1 Mo) avec squelette et 36 expressions faciales.
 * Comportements : posture naturelle (bras le long du corps), respiration, mouvements de tête selon l'état,
 * clignements, micro-saccades du regard, regard pensif en réflexion, léger sourire à l'écoute,
 * lèvres pilotées par le son réel : forme de la bouche selon les sons prononcés (visèmes calculés à
 * partir du texte et calés sur l'enveloppe audio), ouverture selon le volume ; gestes des mains sur les
 * mots accentués, sourcils levés sur les questions, expression concentrée en réflexion.
 */
export type AvatarState = 'idle' | 'listening' | 'thinking' | 'speaking';
export interface Persona { id: string; gender: 'female' | 'male' }

const MODELS = new Set(['claire', 'karim', 'helene', 'samuel']);
/** Formes de bouche de la parole, avec leur poids : voyelles ouvertes et consonnes surtout, peu de voyelles arrondies */
const VOWELS = ['AA_VI_10_aa', 'AA_VI_11_E', 'AA_VI_12_I', 'AA_VI_04_DD', 'AA_VI_08_nn', 'AA_VI_07_SS', 'AA_VI_13_O'];
const VOWEL_GAIN = [0.55, 0.6, 0.55, 0.6, 0.6, 0.5, 0.35];
/** Intensité de chaque visème (ordre de VISEMES) : lèvres bien fermées sur PP, formes plus discrètes ailleurs */
const VISEME_GAIN = [0.95, 0.75, 0.5, 0.55, 0.5, 0.65, 0.55, 0.5, 0.5, 0.72, 0.62, 0.58, 0.62, 0.7];

/** Os par nom, quel que soit le nettoyage des noms fait par le chargeur (« Bip01 Head » → « Bip01_Head »). */
const boneOf = (root: THREE.Object3D, name: string) => root.getObjectByName(name) ?? root.getObjectByName(name.replace(/ /g, '_')) ?? null;

export function Avatar3D({ persona, state, level, viseme, question, onError }: {
  persona: Persona; state: AvatarState; level: () => number;
  /** Visème en cours (indice dans VISEMES, -1 repos, -2 inconnu) */
  viseme?: () => number;
  /** La phrase prononcée est une question */
  question?: () => boolean;
  onError: () => void;
}) {
  const { t } = useI18n();
  const mount = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state); stateRef.current = state;
  const levelRef = useRef(level); levelRef.current = level;
  const visemeRef = useRef(viseme); visemeRef.current = viseme;
  const questionRef = useRef(question); questionRef.current = question;
  // Rappel d'erreur gardé en référence : la scène n'est construite qu'une fois par interlocuteur.
  const onErrorRef = useRef(onError); onErrorRef.current = onError;
  const [progress, setProgress] = useState<number | null>(0);

  useEffect(() => {
    const el = mount.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch { onErrorRef.current(); return; }
    let disposed = false;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Téléphones et appareils modestes : résolution plus basse et 30 images/s hors parole (batterie, chaleur)
    const lowPower = window.matchMedia('(max-width: 640px), (pointer: coarse)').matches
      || (navigator.hardwareConcurrency ?? 8) <= 4 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowPower ? 1.5 : 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    // Le canevas suit la taille de son cadre (sinon il s'affiche à sa taille en pixels et déborde)
    Object.assign(renderer.domElement.style, { width: '100%', height: '100%', display: 'block' });
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;
    const camera = new THREE.PerspectiveCamera(24, 1, 0.05, 20);
    scene.add(new THREE.HemisphereLight(0xfff4ea, 0x22304f, 0.55));
    const key = new THREE.DirectionalLight(0xfff0e2, 2.1); scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.7); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xa9b8ff, 1.6); scene.add(rim);

    // État de l'animation
    const meshes: THREE.SkinnedMesh[] = [];
    type Rig = { bone: THREE.Bone; base: THREE.Quaternion; baseW: THREE.Quaternion; invBaseW: THREE.Quaternion };
    const rig: Record<string, Rig | null> = {};
    const fwd = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3(1, 0, 0);
    const headPos = new THREE.Vector3();
    const armOut: Record<'L' | 'R', number> = { L: 1, R: -1 };
    let ready = false;

    const setMorph = (name: string, value: number) => {
      for (const m of meshes) {
        const i = m.morphTargetDictionary?.[name];
        if (i !== undefined && m.morphTargetInfluences) m.morphTargetInfluences[i] = value;
      }
    };

    const placeCamera = () => {
      const w = el.clientWidth || 1, h = el.clientHeight || 1;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      if (!ready) return;
      // Cadrage « buste » : visage dans le tiers supérieur, épaules visibles ; plus large sur écran étroit.
      // headPos = milieu des yeux. Hauteur de champ visée : 0,58 m (0,75 m en portrait).
      const frameH = camera.aspect < 0.8 ? 0.84 : 0.68;
      const target = headPos.clone().addScaledVector(up, -0.17);
      const dist = frameH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.position.copy(target).addScaledVector(fwd, dist).addScaledVector(up, 0.02);
      camera.lookAt(target);
      key.position.copy(target).addScaledVector(fwd, 1.2).addScaledVector(right, 0.9).addScaledVector(up, 0.8);
      fill.position.copy(target).addScaledVector(fwd, 1.0).addScaledVector(right, -1.2);
      rim.position.copy(target).addScaledVector(fwd, -1.0).addScaledVector(right, -0.6).addScaledVector(up, 0.9);
      key.target.position.copy(target); fill.target.position.copy(target); rim.target.position.copy(target);
      key.target.updateMatrixWorld(); fill.target.updateMatrixWorld(); rim.target.updateMatrixWorld();
    };
    const ro = new ResizeObserver(placeCamera); ro.observe(el); placeCamera();

    /** Oriente un os pour que son segment (os → enfant) pointe dans une direction donnée (repère monde). */
    const aim = (bone: THREE.Object3D | null, child: THREE.Object3D | null, dir: THREE.Vector3) => {
      if (!bone || !child || !bone.parent) return;
      bone.updateWorldMatrix(true, true);
      const a = bone.getWorldPosition(new THREE.Vector3()), b = child.getWorldPosition(new THREE.Vector3());
      const delta = new THREE.Quaternion().setFromUnitVectors(b.sub(a).normalize(), dir.clone().normalize());
      const parentW = bone.parent.getWorldQuaternion(new THREE.Quaternion());
      const boneW = bone.getWorldQuaternion(new THREE.Quaternion());
      bone.quaternion.copy(parentW.invert().multiply(delta.multiply(boneW)));
      bone.updateWorldMatrix(false, true);
    };

    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const id = MODELS.has(persona.id) ? persona.id : persona.gender === 'male' ? 'karim' : 'claire';
    loader.load(`/avatars/${id}.glb`, (gltf) => {
      if (disposed) return;
      const model = gltf.scene;
      model.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
          const m = o as THREE.SkinnedMesh;
          m.frustumCulled = false;
          meshes.push(m);
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats as THREE.MeshStandardMaterial[]) {
            // Cheveux et cils (cartes à opacité) : fondu doux, dessinés après le visage, sans écrire la
            // profondeur (une découpe nette laissait voir le bord rougeâtre des cartes de cils)
            if (mat.transparent) { mat.depthWrite = false; mat.alphaTest = 0.02; mat.side = THREE.DoubleSide; m.renderOrder = 2; }
            mat.envMapIntensity = 0.8;
          }
        }
      });
      scene.add(model);
      model.updateMatrixWorld(true);

      // Repère du visage : milieu des yeux (le pivot de l'os de la tête est à la base du crâne)
      const head = boneOf(model, 'Bip01 Head'), nose = boneOf(model, 'Bip01 MNose');
      const eyes = [boneOf(model, 'Bip01 LEye'), boneOf(model, 'Bip01 REye')].filter(Boolean) as THREE.Object3D[];
      const faceCenter = () => {
        if (eyes.length) { headPos.set(0, 0, 0); for (const e of eyes) headPos.add(e.getWorldPosition(new THREE.Vector3())); headPos.divideScalar(eyes.length); }
        else head?.getWorldPosition(headPos);
      };
      faceCenter();
      if (nose) {
        const n = nose.getWorldPosition(new THREE.Vector3()).sub(head ? head.getWorldPosition(new THREE.Vector3()) : headPos); n.y = 0;
        if (n.lengthSq() > 1e-8) fwd.copy(n.normalize());
      }
      right.crossVectors(up, fwd).normalize();

      // Posture : bras le long du corps, coudes légèrement fléchis
      for (const side of ['L', 'R'] as const) {
        const s = side === 'L' ? 1 : -1;
        const upper = boneOf(model, `Bip01 ${side} UpperArm`), fore = boneOf(model, `Bip01 ${side} Forearm`), hand = boneOf(model, `Bip01 ${side} Hand`);
        // Le côté « gauche » du personnage : on vérifie de quel côté se trouve réellement l'épaule
        const sh = upper?.getWorldPosition(new THREE.Vector3()).sub(headPos).dot(right) ?? s;
        const out = Math.sign(sh) || s;
        aim(upper, fore, right.clone().multiplyScalar(out * 0.2).addScaledVector(up, -1).addScaledVector(fwd, 0.04));
        aim(fore, hand, right.clone().multiplyScalar(out * 0.06).addScaledVector(up, -0.82).addScaledVector(fwd, 0.4));
      }
      model.updateMatrixWorld(true);
      for (const side of ['L', 'R'] as const) {
        const upper = boneOf(model, `Bip01 ${side} UpperArm`);
        armOut[side] = Math.sign(upper?.getWorldPosition(new THREE.Vector3()).sub(headPos).dot(right) ?? (side === 'L' ? 1 : -1)) || 1;
      }
      for (const name of ['Bip01 Spine2', 'Bip01 Neck', 'Bip01 Head', 'Bip01 L UpperArm', 'Bip01 R UpperArm', 'Bip01 L Forearm', 'Bip01 R Forearm', 'Bip01 L Hand', 'Bip01 R Hand', 'Bip01 L Clavicle', 'Bip01 R Clavicle']) {
        const b = boneOf(model, name) as THREE.Bone | null;
        if (!b) { rig[name] = null; continue; }
        const baseW = b.getWorldQuaternion(new THREE.Quaternion());
        rig[name] = { bone: b, base: b.quaternion.clone(), baseW, invBaseW: baseW.clone().invert() };
      }
      faceCenter();
      ready = true; placeCamera(); setProgress(null);
    }, (e) => { if (e.total) setProgress(e.loaded / e.total); }, () => { if (!disposed) onErrorRef.current(); });

    /** Petite rotation exprimée dans le repère du personnage (tangage, lacet, roulis), appliquée à l'os. */
    const qW = new THREE.Quaternion(), qL = new THREE.Quaternion();
    const pose = (r: Rig | null, pitch: number, yaw: number, roll: number) => {
      if (!r) return;
      // Rotations autour des axes du personnage : droite (tangage), haut (lacet), avant (roulis)
      qW.setFromAxisAngle(right, pitch);
      qW.multiply(qL.setFromAxisAngle(up, yaw));
      qW.multiply(qL.setFromAxisAngle(fwd, roll));
      qL.copy(r.invBaseW).multiply(qW).multiply(r.baseW);
      r.bone.quaternion.copy(r.base).multiply(qL);
    };

    let blinkT = 1 + Math.random() * 2, blink = 0;
    let sacT = 0; const gaze = new THREE.Vector2(), gazeTo = new THREE.Vector2();
    let vowel = 0, vowelT = 0, open = 0, raf = 0, prev = performance.now(), nodT = 0;
    // Énergie de la voix : « act » suit la parole lentement (gestes), « beat » marque les syllabes accentuées
    let act = 0, avg = 0;
    const vowelW = new Float32Array(VOWELS.length);
    const visW = new Float32Array(VISEMES.length);
    // Gestes : impulsion par main (0..1) déclenchée sur les syllabes accentuées, avec un temps de repos
    const gest = { L: 0, R: 0 }, gestT = { L: 0, R: 0 }, gestKind = { L: 0, R: 0 };
    let gestCool = 1.5, nextSide: 'L' | 'R' = 'R', brow = 0, tilt = 0, focus = 0;

    let frameNo = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (lowPower && stateRef.current !== 'speaking' && (frameNo++ & 1)) return;
      const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
      if (!ready) { renderer.render(scene, camera); return; }
      const t = now / 1000, st = stateRef.current;
      const lvl = st === 'speaking' ? Math.min(1, levelRef.current()) : 0;

      // Clignements
      blinkT -= dt;
      if (blinkT <= 0) { blink = 1; blinkT = (st === 'thinking' ? 1.6 : 2.4) + Math.random() * 3.2; }
      blink = Math.max(0, blink - dt * 8);
      const lid = blink > 0 ? Math.sin(blink * Math.PI) : 0;
      setMorph('AK_09_EyeBlinkLeft', lid); setMorph('AK_10_EyeBlinkRight', lid);

      // Regard : micro-saccades ; en réflexion, vers le haut et sur le côté
      sacT -= dt;
      if (sacT <= 0) {
        sacT = 0.7 + Math.random() * 1.6;
        if (st === 'thinking') gazeTo.set(0.55, 0.5);
        else gazeTo.set((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.25);
      }
      gaze.lerp(gazeTo, Math.min(1, dt * 14));
      const gx = gaze.x, gy = gaze.y;
      setMorph('AK_15_EyeLookOutLeft', Math.max(0, gx)); setMorph('AK_14_EyeLookInRight', Math.max(0, gx));
      setMorph('AK_13_EyeLookInLeft', Math.max(0, -gx)); setMorph('AK_16_EyeLookOutRight', Math.max(0, -gx));
      setMorph('AK_17_EyeLookUpLeft', Math.max(0, gy)); setMorph('AK_18_EyeLookUpRight', Math.max(0, gy));
      setMorph('AK_11_EyeLookDownLeft', Math.max(0, -gy)); setMorph('AK_12_EyeLookDownRight', Math.max(0, -gy));

      // Sourcils et sourire selon l'état
      const listening = st === 'listening' ? 1 : 0;
      setMorph('AK_03_BrowInnerUp', st === 'thinking' ? 0.12 : listening * 0.12 + lvl * 0.06 + brow * 0.18);
      setMorph('AK_44_MouthSmileLeft', listening * 0.22 + (st === 'idle' ? 0.1 : 0));
      setMorph('AK_45_MouthSmileRight', listening * 0.22 + (st === 'idle' ? 0.1 : 0));

      // Lèvres : ouverture suivant le niveau audio réel
      open += (lvl - open) * Math.min(1, dt * 22);
      const vis = st === 'speaking' ? (visemeRef.current?.() ?? -2) : -1;
      if (vis !== -2) {
        // Forme de la bouche selon le son prononcé (voix naturelle) : voyelles modulées par le volume,
        // consonnes tenues (lèvres fermées sur « m/b/p » même à faible volume)
        for (let i = 0; i < VISEMES.length; i++) {
          const target = i === vis ? (isVowel(i) ? 0.35 + Math.min(1, open * 1.4) * 0.65 : 0.85) * VISEME_GAIN[i] : 0;
          visW[i] += (target - visW[i]) * Math.min(1, dt * 26);
          setMorph(VISEMES[i], visW[i]);
        }
        for (let i = 0; i < VOWELS.length; i++) vowelW[i] = 0;
        const closed = vis === 0 ? 1 : 0;
        setMorph('AK_25_JawOpen', open * 0.18 * (1 - closed));
        setMorph('AA_VI_00_Sil', vis < 0 ? 1 - Math.min(1, open * 2) : 0);
      } else {
        // Voix du système (pas d'accès au son) : formes variées au rythme des mots
        for (let i = 0; i < VISEMES.length; i++) { visW[i] += (0 - visW[i]) * Math.min(1, dt * 18); setMorph(VISEMES[i], visW[i]); }
        vowelT -= dt;
        if (vowelT <= 0) { vowel = Math.floor(Math.random() * VOWELS.length); vowelT = 0.08 + Math.random() * 0.08; }
        for (let i = 0; i < VOWELS.length; i++) {
          vowelW[i] += ((i === vowel ? open : 0) - vowelW[i]) * Math.min(1, dt * 18);
          setMorph(VOWELS[i], vowelW[i] * VOWEL_GAIN[i]);
        }
        setMorph('AK_25_JawOpen', open * 0.18);
        setMorph('AA_VI_00_Sil', 1 - Math.min(1, open * 2));
      }

      // Expressions : sourcils levés sur une question, regard concentré en réflexion
      const q = st === 'speaking' && Boolean(questionRef.current?.());
      brow += ((q ? 1 : 0) - brow) * Math.min(1, dt * 3);
      tilt += ((q ? 1 : 0) - tilt) * Math.min(1, dt * 2);
      focus += ((st === 'thinking' ? 1 : 0) - focus) * Math.min(1, dt * 2.5);
      setMorph('AK_04_BrowOuterUpLeft', brow * 0.3); setMorph('AK_05_BrowOuterUpRight', brow * 0.3);
      setMorph('AK_01_BrowDownLeft', focus * 0.22); setMorph('AK_02_BrowDownRight', focus * 0.22);
      setMorph('AK_19_EyeSquintLeft', focus * 0.18); setMorph('AK_20_EyeSquintRight', focus * 0.18);
      setMorph('AK_27_MouthClose', focus * 0.12);

      // Tête et buste : respiration, hochements d'écoute, emphase en parole
      if (!reduce) {
        nodT += dt;
        const breathe = Math.sin(t * 1.35) * 0.012;
        const nod = st === 'listening' ? Math.max(0, Math.sin(nodT * 1.7)) ** 6 * 0.08 : 0;
        act += (lvl - act) * Math.min(1, dt * (lvl > act ? 6 : 1.6));
        avg += (lvl - avg) * Math.min(1, dt * 3);
        const beat = Math.max(0, lvl - avg) * 0.09; // accent : la tête « appuie » sur les syllabes fortes
        const talk = act * Math.sin(t * 2.1) * 0.02 + beat;
        // Gestes des mains sur les syllabes accentuées (alternance des mains, pauses entre deux gestes)
        gestCool -= dt;
        if (st === 'speaking' && gestCool <= 0 && lvl - avg > 0.16 && act > 0.25) {
          const side = nextSide; nextSide = side === 'L' ? 'R' : 'L';
          if (Math.random() < 0.35) { gestT.L = 1; gestT.R = 1; gestKind.L = gestKind.R = 1; } // geste des deux mains, paumes ouvertes
          else { gestT[side] = 1; gestKind[side] = Math.random() < 0.5 ? 0 : 1; }
          gestCool = 1.4 + Math.random() * 1.8;
        }
        // Page de contrôle qualité : geste maintenu pour vérifier la pose
        const qaHold = (window as { __FOSYCO_QA_GESTURE?: number }).__FOSYCO_QA_GESTURE;
        if (qaHold) { gestT.L = gestT.R = 1; gestKind.L = gestKind.R = qaHold === 2 ? 1 : 0; }
        for (const side of ['L', 'R'] as const) {
          gestT[side] = Math.max(0, gestT[side] - dt * (st === 'speaking' ? 0.9 : 2.5));
          gest[side] += (gestT[side] - gest[side]) * Math.min(1, dt * (gestT[side] > gest[side] ? 5 : 2.2));
          const g = gest[side], out = armOut[side], open = gestKind[side];
          // Avant-bras levé vers l'avant ; « paume ouverte » : main tournée vers l'extérieur
          // (lacet négatif côté extérieur = la main revient devant le buste)
          pose(rig[`Bip01 ${side} UpperArm`], -g * 0.22, -out * g * 0.12, out * g * 0.03);
          pose(rig[`Bip01 ${side} Forearm`], -g * (1.15 + Math.sin(t * 3.1 + (side === 'L' ? 0 : 1.3)) * 0.06), -out * g * (0.55 - open * 0.25), 0);
          pose(rig[`Bip01 ${side} Hand`], g * 0.1, out * g * open * 0.3, -out * g * (0.15 + open * 0.35));
          pose(rig[`Bip01 ${side} Clavicle`], 0, 0, out * (tilt * 0.035 + breathe * 0.5));
        }
        pose(rig['Bip01 Spine2'], breathe, act * Math.sin(t * 0.8) * 0.02, 0);
        pose(rig['Bip01 Neck'], nod * 0.4 + Math.sin(t * 0.6) * 0.012, Math.sin(t * 0.37) * 0.03, 0);
        pose(rig['Bip01 Head'], nod * 0.6 + talk + (st === 'thinking' ? -0.05 : 0),
          Math.sin(t * 0.45) * 0.045 + gx * 0.08 + act * Math.sin(t * 1.05) * 0.03,
          Math.sin(t * 0.29) * 0.02 + (st === 'thinking' ? 0.06 : st === 'listening' ? -0.035 : 0) + tilt * 0.05);
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);

    // Perte du contexte GPU : 3 s pour une restauration avant de passer en mode vocal
    let lostTimer: ReturnType<typeof setTimeout> | undefined;
    const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); lostTimer = setTimeout(() => onErrorRef.current(), 3000); };
    const onRestored = () => { clearTimeout(lostTimer); raf = requestAnimationFrame(tick); };
    renderer.domElement.addEventListener('webglcontextlost', onLost);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf); ro.disconnect(); clearTimeout(lostTimer);
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
          for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.alphaMap, mat.emissiveMap]) tex?.dispose();
          mat.dispose();
        }
      });
      envTex.dispose(); pmrem.dispose();
      renderer.dispose(); renderer.forceContextLoss(); el.removeChild(renderer.domElement);
    };
  }, [persona.id, persona.gender]);

  return (
    <div className="relative h-full w-full" aria-hidden="true">
      <div ref={mount} className="h-full w-full" />
      {progress !== null && (
        <div className="absolute inset-0 grid place-items-center text-sm text-paper/80">
          {t('room.avatar.loading')}{progress > 0 ? ` ${Math.round(progress * 100)} %` : ''}
        </div>
      )}
    </div>
  );
}
