// Lance le faux serveur Ollama de test pour une vérification visuelle locale UNIQUEMENT
// (environnement sans modèle IA). Ne jamais utiliser en production.
import { startFakeOllama } from './fake-ollama.js';
startFakeOllama(Number(process.argv[2] ?? 59998)).then(() => console.log('fake ollama prêt'));
