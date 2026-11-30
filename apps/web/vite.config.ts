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
 * piper-tts-web force le locuteur 0 des modèles multi-locuteurs. On rend ce choix réglable
 * (globalThis.__FOSYCO_PIPER_SPEAKER, posé par src/lib/piperLocal.ts) pour utiliser une voix
 * masculine du modèle fr_FR-mls-medium. Le build échoue si le code attendu n'est plus trouvé.
 */
function piperSpeakerPatch(): Plugin {
  const needle = 'const speakerId = 0;';
  return {
    name: 'fosyco-piper-speaker',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('piper-tts-web') || !id.endsWith('piper-tts-web.js')) return null;
      if (!code.includes(needle)) throw new Error('piper-tts-web : choix du locuteur introuvable, vérifier la mise à jour de la bibliothèque');
      const speed = 'const lengthScale = __privateGet(this, _modelConfig).inference.length_scale;';
      if (!code.includes(speed)) throw new Error('piper-tts-web : réglage du débit introuvable, vérifier la mise à jour de la bibliothèque');
      return code.replace(needle, 'const speakerId = globalThis.__FOSYCO_PIPER_SPEAKER ?? 0;')
        .replace(speed, 'const lengthScale = __privateGet(this, _modelConfig).inference.length_scale * (globalThis.__FOSYCO_PIPER_LENGTH ?? 1);');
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
