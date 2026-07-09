// Template di configurazione per Briscola Web
// Copia questo file in config.js e modifica i campi con i tuoi URL.

window.BRISCOLA_CONFIG = {
  // Cloudflare Worker endpoint per la sincronizzazione (POST /state.snapshot)
  // Imposta l'URL del tuo Worker quando è pronto. Lascia vuoto per non sincronizzare.
  syncUrl: "",

  // URL pubblico GET per il file dashboard.json su Cloudflare R2
  backupUrl: "https://pub-047738f8bf18441fa40075486161r2.dev/dashboard.json",
};
