# ⚡ Éclair — quiz en direct

Éclair est une appli web de quiz en direct : l'animateur projette les questions sur un grand écran, les joueurs répondent depuis leur téléphone, sans compte ni application à installer.

## Fonctionnalités

- **Compte animateur** : inscription et connexion par e-mail et mot de passe (mots de passe chiffrés avec bcrypt).
- **Éditeur de quiz** : titre, description, image de couverture ; questions avec image, 2 à 6 réponses, **une ou plusieurs bonnes réponses**, temps de réponse (5 s à 2 min) et points normaux, doublés ou nuls. Duplication, réordonnancement, brouillons.
- **Lancement d'une partie** : un **QR code** et un **code à 6 chiffres** s'affichent. Les joueurs scannent ou vont sur `/jouer`, tapent un pseudo et c'est parti.
- **Partie en temps réel** (WebSocket) : compte à rebours, chrono, nombre de réponses reçues, correction avec statistiques, classement après chaque question, **podium final** animé.
- **Points** : jusqu'à 1 000 points par question (2 000 en mode double). Plus on répond vite, plus on marque : 100 % des points en répondant tout de suite, 50 % à la dernière seconde, 0 si c'est faux.
  Pour les questions à plusieurs bonnes réponses, le crédit est partiel : `(bonnes cochées − mauvaises cochées) / nombre de bonnes réponses`.
- **Mascottes** : en salle d'attente, chaque joueur habille sa petite mascotte (couleur, forme, yeux, bouche, chapeau, lunettes, nœud papillon…). Elles apparaissent en direct sur le grand écran, dans le classement et sur le podium.
- **Génération de QCM par l'IA** : à partir d'un **cours en PDF** ou d'un **thème**, Claude (l'IA d'Anthropic) écrit un quiz complet (nombre de questions, de réponses, difficulté, temps et choix multiples réglables), qu'on relit ensuite dans l'éditeur.
- Reconnexion automatique d'un joueur qui recharge la page ou perd le réseau, exclusion d'un joueur depuis la salle d'attente, mode plein écran.

## Version Windows : rien à installer

1. Télécharge **[Eclair.exe](https://github.com/LoltonicxD/Quizz/releases/latest/download/Eclair.exe)** (environ 90 Mo, page de la version : [Releases](https://github.com/LoltonicxD/Quizz/releases)).
2. Range-le dans un dossier à toi (par exemple `Documents\Eclair`) et double-clique dessus.
3. La première fois, Windows peut afficher « Windows a protégé votre ordinateur » : clique sur **Informations complémentaires** puis **Exécuter quand même** (l'exécutable n'est pas signé par un éditeur payant).
4. Quand le pare-feu Windows le demande, **autorise l'accès sur les réseaux privés** : sinon les téléphones ne pourront pas se connecter.
5. Une fenêtre noire s'ouvre et Éclair s'affiche dans ton navigateur. **Laisse la fenêtre noire ouverte** pendant la partie, ferme-la pour arrêter.

Les comptes, quiz et images sont enregistrés dans `%APPDATA%\Eclair` (par exemple `C:\Users\toi\AppData\Roaming\Eclair`), **toujours au même endroit**, quel que soit le dossier d'où tu lances `Eclair.exe`. Le chemin s'affiche dans la fenêtre noire et dans **Réglages**. Pour mettre à jour, télécharge simplement la nouvelle version : tes données sont conservées.

Les versions précédentes rangeaient les données dans un dossier `eclair-data` à côté de l'exe. Au démarrage, Éclair les récupère automatiquement s'il trouve ce dossier à côté de l'exe, dans Téléchargements, sur le Bureau ou dans Documents (un fichier `DEPLACE.txt` est alors ajouté dans l'ancien dossier). Si ton ancien dossier `eclair-data` est ailleurs, déplace-le à côté de `Eclair.exe` puis relance.

L'exécutable est reconstruit et publié automatiquement à chaque modification de la branche `main` (workflow « Version Windows »). Pour le construire toi-même : `npm install` puis `npm run build:exe`, le fichier arrive dans `dist/Eclair.exe`.

## Lancer l'appli avec Node.js

Prérequis : [Node.js](https://nodejs.org) 18 ou plus récent.

```bash
npm install
npm start
```

Le terminal affiche deux adresses :

```
⚡ Éclair est lancé !
   Sur cet ordinateur : http://localhost:3000
   Sur le réseau local : http://192.168.1.42:3000  (les joueurs rejoignent via cette adresse)
```

1. Ouvre `http://localhost:3000`, clique sur **Espace animateur** et crée ton compte.
2. Crée un quiz, enregistre-le, puis clique sur **▶ Lancer**.
3. Les joueurs scannent le QR code (leur téléphone doit être sur **le même réseau Wi-Fi** que l'ordinateur), choisissent un pseudo, puis tu cliques sur **Lancer le quiz**.

Le QR code utilise automatiquement l'adresse du réseau local, même si tu as ouvert l'appli via `localhost`.

### Jouer à distance (Internet)

Pour que des joueurs hors de ton réseau puissent rejoindre, il faut héberger l'appli sur un serveur accessible en ligne (Render, Railway, Fly.io, un VPS…) ou exposer ton ordinateur avec un tunnel (`cloudflared`, `ngrok`…). Indique alors l'adresse publique pour que le QR code soit correct :

```bash
PUBLIC_URL=https://mon-quiz.exemple.fr npm start
```

## Générer des QCM avec l'IA

La génération utilise l'API Claude (modèle `claude-opus-5-5`). Il faut une **clé API**, payante à l'usage (de l'ordre de quelques centimes par quiz selon la taille du PDF) :

1. Crée un compte sur [platform.claude.com](https://platform.claude.com) et ajoute du crédit dans **Billing**.
2. Dans **API Keys**, clique sur **Create Key** et copie la clé (elle commence par `sk-ant-`).
3. Dans Éclair : **Réglages** → colle la clé → **Enregistrer la clé**.
4. Dans **Mes quiz**, clique sur **✨ Générer avec l'IA**, choisis un PDF (30 Mo / 600 pages max) ou écris un thème, puis **Générer le quiz**. Le quiz créé s'ouvre dans l'éditeur pour être relu.

La clé est enregistrée dans `data/db.json` (ou `eclair-data/db.json` à côté de l'exe), jamais dans le code ni envoyée aux joueurs. Tu peux aussi la fournir avec la variable d'environnement `ANTHROPIC_API_KEY`.

## Configuration

| Variable | Rôle | Par défaut |
| --- | --- | --- |
| `PORT` | Port HTTP | `3000` |
| `PUBLIC_URL` | Adresse utilisée dans le QR code | adresse détectée automatiquement |
| `DATA_DIR` | Dossier des données (comptes, quiz, images) | `./data` avec `npm start`, `%APPDATA%\Eclair` avec l'exe |
| `SESSION_SECRET` | Clé de signature des cookies de session | générée et enregistrée dans `data/secret` |
| `ANTHROPIC_API_KEY` | Clé API Claude utilisée si l'animateur n'en a pas enregistré dans les réglages | aucune |
| `ALLOW_REGISTRATION` | Mettre `false` pour fermer les inscriptions après avoir créé ton compte | `true` |

Les données sont stockées dans `db.json` (avec une copie de secours `db.backup.json`, utilisée automatiquement si le fichier principal est abîmé) et les images dans `uploads/` : pense à sauvegarder ce dossier. Les parties en cours sont gardées en mémoire et disparaissent si le serveur redémarre.

## Développement

```bash
npm run dev   # redémarre le serveur à chaque modification
npm test      # points, partie complète, IA, mascottes, redémarrages du serveur
npm run build:exe    # construit dist/Eclair.exe (Windows 64 bits)
npm run build:linux  # construit un exécutable Linux (à lancer depuis Linux)
```

Structure :

- `src/main.js` : point d'entrée
- `src/runtime.js` : différences entre `npm start` et l'exécutable autonome
- `scripts/build-exe.js` : construction de l'exécutable (Node.js Single Executable Application)
- `src/server.js` : serveur Express (comptes, quiz, images, QR code)
- `src/game.js` : déroulé des parties en temps réel avec Socket.IO
- `src/store.js` : stockage dans un fichier JSON
- `src/validate.js` : validation des quiz
- `src/ai.js` : génération de QCM avec l'API Claude
- `public/js/mascot.js` : dessin des mascottes (partagé entre navigateur et serveur)
- `public/` : pages web (accueil, connexion, mes quiz, éditeur, écran animateur, écran joueur)
