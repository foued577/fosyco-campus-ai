import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** Premier chemin existant (dépendances installées dans le dossier de l'app ou à la racine du dépôt) */
const pkgDir = (name: string) => [resolve(here, 'node_modules', name), resolve(here, '../../node_modules', name)].find(existsSync);

/**
 * Moteurs WebAssembly de la voix Piper dans le navigateur, servis par notre propre domaine
 * (aucun CDN tiers) : ONNX Runtime 1.18 et le phonémiseur Piper (espeak-ng).
 */
function piperRuntime(): Plugin {
  const files: [string, string, string][] = [
    ['onnxruntime-web', 'dist/ort-wasm.wasm', 'tts/ort/ort-wasm.wasm'],
    ['onnxruntime-web', 'dist/ort-wasm-simd.wasm', 'tts/ort/ort-wasm-simd.wasm'],
    ['onnxruntime-web', 'dist/ort-wasm-threaded.wasm', 'tts/ort/ort-wasm-threaded.wasm'],
    ['onnxruntime-web', 'dist/ort-wasm-simd-threaded.wasm', 'tts/ort/ort-wasm-simd-threaded.wasm'],
    ['@diffusionstudio/piper-wasm', 'build/piper_phonemize.wasm', 'tts/piper/piper_phonemize.wasm'],
    ['@diffusionstudio/piper-wasm', 'build/piper_phonemize.data', 'tts/piper/piper_phonemize.data'],
  ];
  let outDir = 'dist';
  return {
    name: 'fosyco-piper-runtime',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    closeBundle() {
      for (const [pkg, from, to] of files) {
        const dir = pkgDir(pkg);
        if (!dir) throw new Error(`Dépendance introuvable pour la voix Piper : ${pkg}`);
        const dest = resolve(outDir, to);
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(resolve(dir, from), dest);
      }
    },
  };
}

/**
 * Correctifs de piper-tts-web 1.0.5 (le build échoue si le code attendu n'est plus trouvé) :
 * 1. Locuteur et débit réglables (globalThis.__FOSYCO_PIPER_SPEAKER / __FOSYCO_PIPER_LENGTH, posés par
 *    src/lib/piperLocal.ts) : voix masculine du modèle multi-locuteurs fr_FR-mls-medium.
 * 2. Phonémiseur (espeak-ng, 18 Mo de données) créé une seule fois : la bibliothèque en recréait un à
 *    chaque phrase, d'où un délai avant chaque phrase et une mémoire qui grossissait tout l'entretien.
 *    Sa sortie est synchrone (callMain) : le destinataire est fixé juste avant chaque appel.
 */
export const PIPER_PATCHES: [string, string, string][] = [
  ['choix du locuteur', 'const speakerId = 0;', 'const speakerId = globalThis.__FOSYCO_PIPER_SPEAKER ?? 0;'],
  ['réglage du débit', 'const lengthScale = __privateGet(this, _modelConfig).inference.length_scale;',
    'const lengthScale = __privateGet(this, _modelConfig).inference.length_scale * (globalThis.__FOSYCO_PIPER_LENGTH ?? 1);'],
  ['création du phonémiseur', 'const module = await __privateGet(this, _createPiperPhonemize).call(this, {',
    'const module = await (globalThis.__FOSYCO_PHONEMIZER ??= __privateGet(this, _createPiperPhonemize).call(this, {'],
  ['sortie du phonémiseur', 'resolve(JSON.parse(data).phoneme_ids);', 'globalThis.__FOSYCO_PHONEMIZE_DONE?.(JSON.parse(data).phoneme_ids);'],
  ['appel du phonémiseur', '    });\n    module.callMain([', '    }));\n    globalThis.__FOSYCO_PHONEMIZE_DONE = resolve;\n    module.callMain(['],
];
export function patchPiper(code: string) {
  for (const [what, from, to] of PIPER_PATCHES) {
    if (code.split(from).length !== 2) throw new Error(`piper-tts-web : ${what} introuvable, vérifier la mise à jour de la bibliothèque`);
    code = code.replace(from, to);
  }
  return code;
}
function piperSpeakerPatch(): Plugin {
  return {
    name: 'fosyco-piper-patch',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('piper-tts-web') || !id.endsWith('piper-tts-web.js')) return null;
      return patchPiper(code);
    },
  };
}

export default defineConfig({
  plugins: [piperSpeakerPatch(), react(), tailwindcss(), piperRuntime()],
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:4000', changeOrigin: false } } },
  build: { chunkSizeWarningLimit: 900 },
  // Fil de la voix Piper (src/lib/piperWorker.ts) : format ES (imports à la demande) et même correctif
  worker: { format: 'es', plugins: () => [piperSpeakerPatch()] },
  // Bibliothèque chargée à la demande : pas de pré-optimisation qui casserait l'import dynamique d'ONNX Runtime
  optimizeDeps: { exclude: ['@mintplex-labs/piper-tts-web', 'onnxruntime-web'] },
});
