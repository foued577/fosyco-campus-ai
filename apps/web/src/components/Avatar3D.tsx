import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * Avatar 3D procédural (Three.js, licence MIT) — personnages originaux FoSyCo, sans modèle tiers.
 * Comportements : regard vivant (micro-saccades + suivi caméra), clignements aléatoires,
 * mouvements de tête, expressions des sourcils, synchronisation labiale sur le niveau audio réel,
 * gestes selon l'état : écoute (hochements), réflexion (regard de côté), parole (emphase, épaules).
 */
export type AvatarState = 'idle' | 'listening' | 'thinking' | 'speaking';
export interface Persona { id: string; gender: 'female' | 'male' }

const LOOKS: Record<string, { skin: number; hair: number; cloth: number; style: 'bob' | 'bun' | 'short' | 'crop'; iris: number; lips: number; beard?: boolean }> = {
  claire: { skin: 0xf1c8a8, hair: 0x7a3b1d, cloth: 0x1f6f78, style: 'bob', iris: 0x4b6b3a, lips: 0xb8605c },
  karim: { skin: 0xd4a27c, hair: 0x231a15, cloth: 0x22305e, style: 'short', iris: 0x3d2a1a, lips: 0x9c5a4e, beard: true },
  helene: { skin: 0xf3d3bd, hair: 0xb9a68a, cloth: 0x7a2840, style: 'bun', iris: 0x456a8a, lips: 0xb46468 },
  samuel: { skin: 0x7b4a2e, hair: 0x15100d, cloth: 0x2d6a4f, style: 'crop', iris: 0x2b1a10, lips: 0x6a3a2c },
};

export function Avatar3D({ persona, state, level, onError }: { persona: Persona; state: AvatarState; level: () => number; onError: () => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state); stateRef.current = state;
  const levelRef = useRef(level); levelRef.current = level;
  // Rappel d'erreur gardé en référence : la scène WebGL ne doit être construite qu'une fois par
  // interlocuteur, pas à chaque rendu du parent (sinon les contextes WebGL s'accumulent et le
  // navigateur finit par en supprimer un, ce qui désactivait l'avatar en cours d'entretien).
  const onErrorRef = useRef(onError); onErrorRef.current = onError;

  useEffect(() => {
    const el = mount.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch { onErrorRef.current(); return; }
    const look = LOOKS[persona.id] ?? LOOKS.claire;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
    camera.position.set(0, -0.35, 5.0);
    camera.lookAt(0, -0.5, 0);
    scene.add(new THREE.HemisphereLight(0xfff4ea, 0x2a3558, 1.25));
    const key = new THREE.DirectionalLight(0xfff0e0, 2.4); key.position.set(1.8, 2.2, 3.2); scene.add(key);
    const fill = new THREE.DirectionalLight(0xffd9c2, 0.6); fill.position.set(-2.5, 0.2, 2.5); scene.add(fill);
    const rim = new THREE.DirectionalLight(0x9aa8ff, 1.4); rim.position.set(-2.2, 1.8, -2.5); scene.add(rim);

    const mat = (color: number, rough = 0.6, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
    const skin = mat(look.skin, 0.62);
    const skinShade = mat(new THREE.Color(look.skin).multiplyScalar(0.86).getHex(), 0.65);
    const hairM = mat(look.hair, 0.75);
    const cloth = mat(look.cloth, 0.9);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: [number, number, number] = [0, 0, 0], s: [number, number, number] = [1, 1, 1]) => {
      const o = new THREE.Mesh(g, m); o.position.set(...p); o.scale.set(...s); return o;
    };

    // --- Visage sculpté : une seule surface continue obtenue en déformant une sphère ---
    const g2 = (dx: number, dy: number, sx: number, sy: number) => Math.exp(-((dx * dx) / sx + (dy * dy) / sy));
    const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const sculpt = (v: THREE.Vector3, female: boolean) => {
      let x = v.x * 0.4, y = v.y * 0.52, z = v.z * 0.45;
      if (y < 0) { const k = Math.pow(-y / 0.52, 1.4); x *= 1 - (female ? 0.36 : 0.3) * k; z *= 1 - 0.12 * k; }
      if (z < 0) z *= 1.08;
      const front = smooth(0.05, 0.3, z);
      let d = 0;
      d += 0.06 * g2(x, y + 0.1, 0.0011, 0.007) * front;             // arête du nez
      d += 0.04 * g2(x, y + 0.145, 0.0035, 0.0016) * front;             // pointe du nez
      d += (female ? 0.012 : 0.022) * g2(Math.abs(x) - 0.13, y - 0.12, 0.012, 0.0015) * front; // arcade
      d -= 0.035 * g2(Math.abs(x) - 0.145, y - 0.05, 0.0028, 0.0022) * front;                 // orbites
      d += 0.022 * g2(Math.abs(x) - 0.2, y + 0.09, 0.006, 0.004) * front;                     // pommettes
      d += 0.018 * g2(x, y + 0.255, 0.006, 0.0012) * front;             // lèvres
      d += 0.028 * g2(x, y + 0.43, 0.004, 0.003) * front;               // menton
      const n = new THREE.Vector3(x, y, z).normalize();
      return new THREE.Vector3(x + n.x * d, y + n.y * d, z + n.z * d);
    };
    const sculpted = (geo: THREE.BufferGeometry, female: boolean, scale = 1) => {
      const pos = geo.attributes.position; const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).normalize(); const r = sculpt(v, female).multiplyScalar(scale); pos.setXYZ(i, r.x, r.y, r.z); }
      geo.computeVertexNormals(); return geo;
    };
    const female = persona.gender === 'female';

    // Buste
    const body = new THREE.Group(); scene.add(body);
    body.add(mesh(new THREE.SphereGeometry(1, 48, 32), cloth, [0, -2.0, -0.15], [female ? 1.12 : 1.3, 0.95, 0.62]));
    body.add(mesh(new THREE.CylinderGeometry(female ? 0.15 : 0.18, female ? 0.19 : 0.23, 0.75, 32), skinShade, [0, -1.02, -0.06]));
    const shirt = mesh(new THREE.ConeGeometry(0.2, 0.36, 3, 1, true), mat(0xe9e6df, 0.85), [0, -1.2, 0.36]); shirt.rotation.set(-0.35, Math.PI, Math.PI); body.add(shirt);
    for (const side of [-1, 1]) { const lapel = mesh(new THREE.BoxGeometry(0.15, 0.5, 0.04), mat(new THREE.Color(look.cloth).multiplyScalar(0.78).getHex(), 0.9), [side * 0.16, -1.28, 0.39]); lapel.rotation.set(-0.32, 0, side * 0.35); body.add(lapel); }

    // Tête (pivot au cou)
    const head = new THREE.Group(); head.position.set(0, -0.86, 0); body.add(head);
    const face = new THREE.Group(); face.position.set(0, 0.6, 0.02); head.add(face);
    const skull = new THREE.Mesh(sculpted(new THREE.SphereGeometry(1, 128, 96), female), skin); face.add(skull);
    for (const sx of [-1, 1]) face.add(mesh(new THREE.SphereGeometry(0.07, 20, 20), skinShade, [sx * 0.385, -0.02, -0.02], [0.4, 1, 0.75]));

    // Position exacte sur la surface du visage (lancer de rayon depuis l'avant)
    const ray = new THREE.Raycaster(); skull.updateMatrixWorld(true);
    const surf = (x: number, y: number) => { const o = skull.localToWorld(new THREE.Vector3(x, y, 2)); ray.set(o, new THREE.Vector3(0, 0, -1)); const h = ray.intersectObject(skull)[0]; return h ? skull.worldToLocal(h.point.clone()).z : 0.4; };

    // Cheveux : coque épousant le crâne, inclinée vers l'arrière pour dégager le front
    // Cheveux : même forme sculptée que le crâne (légèrement agrandie), découpée selon une ligne d'implantation
    const hairGeo = (scale: number, keep: (d: THREE.Vector3) => boolean) => {
      const src = new THREE.SphereGeometry(1, 128, 96).toNonIndexed();
      const p = src.attributes.position; const out: number[] = []; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (let i = 0; i < p.count; i += 3) {
        a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
        const centroid = a.clone().add(b).add(c).divideScalar(3).normalize();
        if (!keep(centroid)) continue;
        for (const v of [a, b, c]) { const r = sculpt(v.clone().normalize(), female).multiplyScalar(scale); out.push(r.x, r.y, r.z); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); g.computeVertexNormals(); return g;
    };
    const lowBack = look.style === 'bob' ? -0.62 : look.style === 'crop' ? -0.12 : -0.3;
    const frontLine = look.style === 'crop' ? 0.66 : look.style === 'bob' ? 0.5 : 0.58;
    face.add(new THREE.Mesh(hairGeo(look.style === 'crop' ? 1.018 : 1.05, (d) =>
      d.y > frontLine - 0.18 * Math.abs(d.x) ||                       // dessus, ligne frontale arrondie
      (d.z < 0.28 - (look.style === 'bob' ? 0 : 0.1) && d.y > lowBack) // côtés et arrière
    ), hairM));
    if (look.style === 'bob') {
      const fringe = mesh(new THREE.SphereGeometry(0.26, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), hairM, [0.07, 0.31, 0.28], [1.15, 0.28, 0.62]); fringe.rotation.set(0.75, 0, -0.28); face.add(fringe);
    } else if (look.style === 'bun') {
      face.add(mesh(new THREE.SphereGeometry(0.15, 32, 32), hairM, [0, 0.38, -0.36]));
    }
    if (look.beard) {
      const b = new THREE.Mesh(sculpted(new THREE.SphereGeometry(1, 96, 48, 0, Math.PI * 2, Math.PI * 0.66, Math.PI * 0.34), female, 1.02), mat(look.hair, 0.95));
      face.add(b);
    }

    // Yeux en amande logés dans les orbites
    const eyeWhite = mat(0xf2efe9, 0.3); const irisM = mat(look.iris, 0.35); const pupilM = mat(0x080808, 0.2);
    const mkEye = (x: number) => {
      const zf = surf(x, 0.05);
      const g = new THREE.Group(); g.position.set(x, 0.05, zf - 0.035); face.add(g);
      g.add(mesh(new THREE.SphereGeometry(0.05, 32, 32), eyeWhite, [0, 0, 0], [1.2, 0.85, 0.85]));
      const iris = new THREE.Group(); g.add(iris);
      iris.add(mesh(new THREE.SphereGeometry(0.029, 24, 24), irisM, [0, 0, 0.034], [1, 1, 0.45]));
      iris.add(mesh(new THREE.SphereGeometry(0.014, 16, 16), pupilM, [0, 0, 0.045], [1, 1, 0.4]));
      iris.add(mesh(new THREE.SphereGeometry(0.0055, 8, 8), mat(0xffffff, 0.1, { emissive: 0xffffff, emissiveIntensity: 0.8 }), [0.009, 0.01, 0.05]));
      const lid = mesh(new THREE.SphereGeometry(0.057, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), skin, [0, 0, 0], [1.2, 0.95, 0.9]); lid.rotation.x = -0.85; g.add(lid);
      const lowLid = mesh(new THREE.SphereGeometry(0.056, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), skin, [0, 0, 0], [1.2, 0.6, 0.88]); lowLid.rotation.x = Math.PI + 1.0; g.add(lowLid);
      if (female) { const lash = mesh(new THREE.TorusGeometry(0.055, 0.004, 6, 24, Math.PI), mat(0x15100d, 0.8), [0, 0.006, 0.02], [1.2, 0.8, 1]); g.add(lash); }
      const bz = surf(x, 0.135);
      const brow = mesh(new THREE.CapsuleGeometry(female ? 0.009 : 0.013, 0.09, 4, 12), mat(look.hair, 0.85), [0, 0.085, bz - zf + 0.04]); brow.rotation.z = Math.PI / 2 + (x < 0 ? -0.1 : 0.1); g.add(brow);
      return { iris, lid, brow, side: x < 0 ? -1 : 1 };
    };
    const eyes = [mkEye(-0.14), mkEye(0.14)];

    // Bouche posée sur la surface des lèvres
    const mouth = new THREE.Group(); mouth.position.set(0, -0.255, surf(0, -0.255) - 0.012); face.add(mouth);
    const cavity = mesh(new THREE.SphereGeometry(0.055, 24, 16), mat(0x3a1515, 0.9), [0, 0, -0.004], [1.25, 0.08, 0.45]); mouth.add(cavity);
    const teeth = mesh(new THREE.BoxGeometry(0.08, 0.016, 0.01), mat(0xf5f2ea, 0.4), [0, 0.006, 0.004]); mouth.add(teeth);
    const upper = mesh(new THREE.CapsuleGeometry(0.012, 0.085, 6, 16), mat(look.lips, 0.5), [0, 0.009, 0.012]); upper.rotation.z = Math.PI / 2; mouth.add(upper);
    const lower = mesh(new THREE.CapsuleGeometry(female ? 0.017 : 0.015, 0.075, 6, 16), mat(look.lips, 0.5), [0, -0.011, 0.01]); lower.rotation.z = Math.PI / 2; mouth.add(lower);
    teeth.visible = false;

    // Animation
    let blinkT = 1 + Math.random() * 3, blink = 0;
    let gaze = new THREE.Vector2(), gazeTarget = new THREE.Vector2(), sacT = 0;
    let nodT = 0, mouthOpen = 0, raf = 0, t0 = performance.now();
    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
      const t = now / 1000; const st = stateRef.current;
      const lvl = st === 'speaking' ? levelRef.current() : 0;

      // Clignements (plus fréquents en réflexion)
      blinkT -= dt;
      if (blinkT <= 0) { blink = 1; blinkT = (st === 'thinking' ? 1.5 : 2.5) + Math.random() * 3.5; }
      blink = Math.max(0, blink - dt * 7);
      const lidOpen = blink > 0 ? Math.abs(Math.sin(blink * Math.PI)) : 0;
      for (const e of eyes) e.lid.rotation.x = -0.85 + lidOpen * 0.85 + (st === 'listening' ? -0.05 : st === 'thinking' ? 0.08 : 0);

      // Regard : micro-saccades ; en réflexion, regard vers le haut sur le côté
      sacT -= dt;
      if (sacT <= 0) {
        sacT = 0.6 + Math.random() * 1.8;
        gazeTarget = st === 'thinking' ? new THREE.Vector2(0.35 + Math.random() * 0.2, 0.3) : new THREE.Vector2((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.15);
      }
      gaze.lerp(gazeTarget, Math.min(1, dt * 12));
      for (const e of eyes) e.iris.rotation.set(-gaze.y * 0.5, gaze.x * 0.6, 0);

      // Sourcils : levés en écoute / pendant l'emphase
      const browLift = st === 'listening' ? 0.008 : st === 'thinking' ? 0.014 : lvl * 0.018;
      for (const e of eyes) {
        e.brow.position.y = 0.085 + browLift * (st === 'thinking' && e.side > 0 ? 0.3 : 1);
        e.brow.rotation.z = Math.PI / 2 + e.side * 0.12 + (st === 'thinking' && e.side < 0 ? -0.12 : 0);
      }

      // Bouche (lissage du niveau audio)
      mouthOpen += ((st === 'speaking' ? Math.min(1, lvl * 1.4) : 0) - mouthOpen) * Math.min(1, dt * 18);
      cavity.scale.y = 0.08 + mouthOpen * 0.75; teeth.visible = mouthOpen > 0.2;
      upper.position.y = 0.008 + mouthOpen * 0.016; lower.position.y = -0.012 - mouthOpen * 0.045;
      const smile = st === 'listening' ? 0.08 : 0.02;
      upper.scale.x = lower.scale.x = 1 + smile;

      if (!reduce) {
        // Tête : respiration, hochements d'écoute, emphase en parole
        nodT += dt;
        const nod = st === 'listening' ? Math.max(0, Math.sin(nodT * 1.6)) ** 6 * 0.09 : 0;
        const talk = st === 'speaking' ? Math.sin(t * 2.3) * 0.04 + lvl * 0.04 : 0;
        head.rotation.x = Math.sin(t * 0.7) * 0.02 + nod + talk * 0.5 + (st === 'thinking' ? -0.06 : 0);
        head.rotation.y = Math.sin(t * 0.43) * 0.06 + gaze.x * 0.25 + (st === 'speaking' ? Math.sin(t * 1.1) * 0.05 : 0);
        head.rotation.z = Math.sin(t * 0.31) * 0.025 + (st === 'thinking' ? 0.07 : st === 'listening' ? -0.04 : 0);
        body.position.y = Math.sin(t * 1.4) * 0.006;
        body.rotation.y = st === 'speaking' ? Math.sin(t * 0.9) * 0.04 : 0;
        body.scale.x = 1 + (st === 'speaking' ? lvl * 0.01 : 0);
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    // Perte du contexte GPU (veille, pilote, onglet en arrière-plan) : on laisse 3 s au navigateur
    // pour le restaurer avant de basculer en mode vocal.
    let lostTimer: ReturnType<typeof setTimeout> | undefined;
    const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); lostTimer = setTimeout(() => onErrorRef.current(), 3000); };
    const onRestored = () => { clearTimeout(lostTimer); raf = requestAnimationFrame(tick); };
    renderer.domElement.addEventListener('webglcontextlost', onLost);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); clearTimeout(lostTimer);
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      scene.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      renderer.dispose(); renderer.forceContextLoss(); el.removeChild(renderer.domElement);
    };
  }, [persona.id]);

  return <div ref={mount} className="h-full w-full" aria-hidden="true" />;
}
