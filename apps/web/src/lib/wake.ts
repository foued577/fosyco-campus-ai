/**
 * Réveil anticipé du serveur (offre gratuite Render : mise en veille après 15 min sans visite).
 * Dès l'ouverture du site, une requête légère réveille l'API pendant que la page s'affiche et que
 * l'utilisateur saisit ses identifiants : la connexion ne subit plus l'attente du démarrage (≈ 1 min).
 * Une seule fois par onglet et par tranche de 10 minutes ; aucune donnée envoyée.
 */
const KEY = 'fosyco.wake';
export function wakeServer() {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < 10 * 60_000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch { /* stockage indisponible : on réveille quand même */ }
  // Le relais Cloudflare patiente jusqu'à 90 s pendant le démarrage : la requête suffit à réveiller l'API.
  fetch('/api/health', { cache: 'no-store', credentials: 'omit', keepalive: true }).catch(() => {});
}
