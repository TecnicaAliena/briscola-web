# Briscola in 5 – Web Editor & Report PDF

Web app mobile-first per il gruppo "Briscola in 5" che permette di:

- Gestire giornate/serate di gioco con inserimento mano ultra-rapido
- Calcolare i punteggi automaticamente secondo le regole ufficiali
- Generare report PDF giornalieri (tabella cumulativa)
- Sincronizzare i dati con un backend Cloudflare R2 + Worker
- Accedere alla dashboard in solo lettura da qualsiasi browser

## Come iniziare

### 1. Clone e setup locale

```bash
git clone https://github.com/marcobri/briscola-web.git
cd briscola-web/Briscola/briscola-web-editor
```

Non serve Node, npm o build tools: è un'applicazione puramente client-side (HTML/CSS/JS).

### 2. Configura `config.js`

Copia `config-sample.js` in `config.js` e inserisci i tuoi URL:

```javascript
const CONFIG = {
  // Cloudflare Worker endpoint per scrittura dati (sincronizzazione)
  syncUrl: 'https://briscola-sync.tuodominio.workers.dev/api/sync',

  // URL pubblico del file dashboard.json su Cloudflare R2  
  backupUrl: 'https://briscola-dashboard.tuodominio.r2.dev/dashboard.json',
};
```

- **syncUrl**: il tuo Cloudflare Worker che accetta POST con `application/json` nel body. Riceve `state.snapshot` completo.
- **backupUrl**: l'URL pubblico (GET) del file `dashboard.json` su R2. L'app lo legge in sola lettura all'avvio.

### 3. Apri in browser

Basta aprire `index.html` in un browser moderno o servire con qualsiasi web server statico:

```bash
# Con Python
python -m http.server 8080

# Oppure con PHP
php -S localhost:8080
```

## Deploy su GitHub Pages

### Passo 1 – Crea il repo (fallo tu via UI)

Il repo `marcobri/briscola-web` deve già esistere. Se non esiste, crealo manualmente:
1. Vai a https://github.com/new
2. Nome repo: `briscola-web`
3. Pubblico
4. NON inizializzare con README (lo includiamo nel clone)

### Passo 2 – Push

```bash
cd briscola-web/Briscola/briscola-web-editor
git init
git add .
git commit -m "Initial commit: Briscola web editor + PDF export"
git branch -M main
git remote add origin https://github.com/marcobri/briscola-web.git
git push -u origin main
```

### Passo 3 – GitHub Actions

Il file `.github/workflows/deploy.yml` (incluso nel repo) è già configurato per il deploy automatico su GitHub Pages. Basta abilitare GitHub Pages:

1. Vai su **Settings → Pages** del repo
2. Source: **"GitHub Actions"**
3. Il workflow nella branch `gh-pages` farà il resto

Oppure il workflow usa l'action ufficiale:
- `jameswily/static-deploy-action@v2` con target `GITHUB_PAGES`
- Deploy automatico su ogni push a `main`
- URL finale: `https://marcobri.github.io/briscola-web/`

## Struttura del progetto

```
briscola-web-editor/
├── index.html      # UI principale (admin dashboard + modal)
├── app.js          # Logica JS (scoring, stato, rendering, PDF)
├── styles.css      # Stile mobile-first
├── config-sample.js # Template configurazione (copia come config.js)
├── config.js       # Configurazione URL (non committare se contiene dati sensibili)
└── .github/
    └── workflows/
        └── deploy.yml  # GitHub Actions per deploy su Pages
```

## Funzionalità PDF

Il report PDF generato include:

- **Titolo** + data giornata + titolo personalizzato
- **Classifica** della giornata (ordinata per punti)
- **Tabella cumulativa**: una riga per ogni mano, una colonna per ogni presente (ordine di ingresso)
  - Celle vuote finché il giocatore non ha giocato la prima mano
  - Ultima riga "TOTALE"
  - Righe colorate: verde = positivo, rosso = negativo
- **Righe moltiplicate** se il moltiplicatore della giornata è >1 (Eventi / Venerdì)
- **Elenco mani**: meta di ogni mano (#n, fascia, chiamante, socio, esito, volata)
- **Layout landscape** automatico per >5 partecipanti
- **Nomi troncati** con ellipsis "..." nelle colonne

## Sincronizzazione dati

### Cloudflare Worker (scrittura)

Il Worker riceve via POST il `state.snapshot` completo dell'app e lo salva su R2 come `dashboard.json`.

Setup:
1. Crea un Cloudflare Worker
2. Configura una variabile d'ambiente o binding R2 sul bucket `briscola-dashboard`
3. Il handler deve accettare JSON nel body e scrivere sul file `dashboard.json`
4. Inserisci l'URL del Worker in `config.js` come `syncUrl`

### Cloudflare R2 (lettura)

1. Bucket pubblico `briscola-dashboard` con file `dashboard.json`
2. L'app carica il JSON all'avvio tramite `backupUrl` GET se c'è connessione
3. Se la richiesta fallisce, l'app parte con stato vuoto e permette di caricare da file o sincronizzare

## Regole punteggio Briscola in 5

| Fasce Chiamata | Valore base | Socio win/lost | Altri win/lost | In mano win/lost |
|-----------------|-------------|----------------|----------------|-------------------|
| NORMALE (61-69) | 2           | ±1             | ∓1             | ±4 / ∓1          |
| 70 (70-79)      | 4           | ±2             | ∓2             | ±8 / ∓2          |
| 80 (80-89)      | 6           | ±3             | ∓3             | ±12 / ∓3         |
| 90 (90-99)      | 8           | ±4             | ∓4             | ±16 / ∓4         |

Se **Volata** = Sì: raddoppia il valore base.
Se **Esito** = Persa: inverte i segni per tutti.

## License

MIT
