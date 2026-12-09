# Lumen

**Un assistant vocal pour votre ordinateur, dont le cerveau est Claude Code.**
Vous parlez, Lumen vous écoute (Whisper en local), réfléchit et travaille avec Claude Code (fichiers, code, projets, web, votre écran), vous répond à voix haute et montre ce qu'il fabrique en direct : code qui s'écrit, scènes animées, 3D, aperçus.

> 🇬🇧 Lumen is a French-first voice desktop assistant (Electron) whose brain is Claude Code. Windows only. Install it from the Releases page or run it from source (see below).

## Démonstration

Demande vocale : *« Fais une présentation sur les réseaux de neurones. »* Lumen répond « C'est parti », puis fabrique et anime le schéma pendant qu'il explique.

![Lumen dessine un réseau de neurones](assets/demo-reseau-neurones.png)

## Fonctionnalités

- **Voix en entrée et en sortie** : reconnaissance vocale locale (Whisper large-v3-turbo sur la carte graphique via DirectML, ou sur le processeur) et voix neuronales Microsoft, avec sous-titres synchronisés mot à mot.
- **Mains libres** : micro toujours ouvert avec détection de la parole ; vous pouvez couper Lumen à tout moment (« top », « stop »), lui ne vous coupe jamais.
- **Claude Code comme cerveau** : une session Claude Code persistante (votre mémoire, votre CLAUDE.md, vos compétences et connecteurs), ou un mode léger plus économe.
- **Affichage en direct** : un kit d'animation (titres, étapes, compteurs, courbes, frises, 3D avec three.js) piloté par le modèle via un serveur MCP ; un « dessinateur » fabrique les visuels riches pendant que Lumen parle.
- **Contrôle de l'ordinateur** (Windows) : captures d'écran, souris, clavier, avec un orbe flottant qui vole là où il agit. Dès que vous touchez la souris ou le clavier, il vous rend la main.
- **Réflexes instantanés et gratuits** : musique (YouTube), touches multimédia, volume, ouverture d'applications et de sites, sans appeler Claude.
- **Standardiste Gemini (facultatif)** : Gemini Flash-Lite répond tout de suite à la discussion et aux questions de compréhension, fait les recherches web et les dessins gratuitement ; Claude n'est appelé que pour agir.
- **Recherche web gratuite** : DuckDuckGo et Open-Meteo (météo), résumés par Gemini, avec leur source.
- **Maîtrise des crédits** : détail du coût de chaque message (relecture du cache, nouveau contenu, réécritures et leur cause, réponse, sous-agents) et garde-fou qui arrête Claude si une demande ou une conversation coûte trop cher.
- **Moteurs interchangeables** : Claude Code aujourd'hui, OpenAI Codex CLI pris en charge ; tout client MCP peut piloter l'affichage.

## Prérequis

| | |
|---|---|
| Système | **Windows 10 ou 11** (le contrôle de l'ordinateur et DirectML n'existent que sous Windows) |
| Claude Code | installé et connecté (`claude`), avec un abonnement Claude Pro/Max ou un accès API |
| Micro | n'importe lequel |
| Carte graphique | facultative : une carte DirectX 12 accélère Whisper (sinon processeur, plus lent) |
| Disque | ~2 Go (le modèle Whisper se télécharge au premier lancement) |
| Internet | nécessaire pour les voix (synthèse Edge en ligne) et pour Claude |
| Node.js | **20 ou plus**, seulement pour lancer depuis le code source (l'installateur contient tout) |
| Facultatif | clé Google AI Studio (standardiste Gemini), OpenAI Codex CLI |

## Installation

### Le plus simple : l'installateur

1. Installez [Claude Code](https://claude.com/claude-code) et connectez-vous une fois (`claude` dans un terminal).
2. Téléchargez **`Lumen Setup x.y.z.exe`** depuis la page [Releases](../../releases) et lancez-le. Il s'installe pour l'utilisateur courant (sans droits administrateur), avec un raccourci sur le bureau et dans le menu Démarrer.
   L'installateur n'est pas encore signé : Windows SmartScreen peut afficher « Windows a protégé votre ordinateur » → **Informations complémentaires → Exécuter quand même**.
3. Facultatif : ouvrez le menu **LUMEN** → **Clé Gemini** et collez une clé gratuite [Google AI Studio](https://aistudio.google.com). Gemini répond alors gratuitement aux questions simples, aux recherches web et aux dessins ; Claude ne sert plus que pour le vrai travail.

Lumen **se met à jour tout seul** : les nouvelles versions sont téléchargées en arrière-plan depuis la page Releases et installées à la fermeture (ou tout de suite avec la pastille « Mise à jour prête · redémarrer »).

Vos données (réglages, clé Gemini, créations, modèle Whisper) sont dans `%APPDATA%\Lumen` et sont conservées d'une mise à jour à l'autre.

### Depuis le code source

```bash
git clone <ce dépôt>
cd lumen
npm install
npm start          # ou double-clic sur Lumen.bat
```

Depuis le code source, les données restent dans le dossier du projet : le modèle Whisper va dans `models/` au premier lancement (quelques minutes), la clé Gemini facultative dans `.secrets.json` (copiez `.secrets.example.json`, ou passez par le menu). Ces fichiers sont ignorés par git.

### Publier une nouvelle version (mainteneurs)

```bash
npm version patch                 # 2.0.0 → 2.0.1 (commit + tag)
set GH_TOKEN=<jeton GitHub avec le droit « repo »>
npm run release                   # construit dist/Lumen Setup x.y.z.exe et le publie avec latest.yml dans les Releases GitHub
git push --follow-tags
```

`npm run dist` construit l'installateur en local sans rien publier. La mise à jour automatique lit les Releases GitHub de ce dépôt : le dépôt (ou au moins ses Releases) doit être public pour que les autres reçoivent les mises à jour.

## Utilisation

- **Espace** (fenêtre active) ou **Ctrl+Maj+Espace** (partout) : ouvre le micro, même touche pour envoyer. **Échap** interrompt.
- Le mode mains libres s'active dans l'interface.
- Le menu **LUMEN** (en haut à gauche) regroupe l'état, les réglages (moteur, cerveau, modèle, voix, clé Gemini), la consommation et le détail des coûts.
- À la voix :
  - « passe en Opus » : le travail en cours est confié à un sous-agent Opus (la conversation garde son modèle, donc son cache) ; « passe en Sonnet » / « passe en Haiku » change le modèle ;
  - « passe en mode léger » / « repasse en cerveau complet » change de cerveau ;
  - « désactive Gemini » / « réactive Gemini » coupe ou rallume le standardiste ;
  - « continue » relance un travail arrêté par le garde-fou, « débloque » lève le plafond de la conversation.
- Ce que Lumen fabrique pour vous arrive dans `workspace/`.

## Économie de crédits

Chaque message envoyé à Claude lui fait relire toute la conversation. Lumen limite donc ce qui part chez Claude et ce qui l'oblige à tout réécrire :

- les réflexes et le standardiste Gemini traitent gratuitement tout ce qui n'exige pas d'agir ;
- le modèle de la conversation ne change jamais à la voix (Opus passe par un sous-agent), une conversation n'est reprise que si son cache est encore chaud (moins de 55 min), et le résumé automatique se déclenche à 100 000 jetons ;
- le garde-fou (réglable dans `config.json`, clé `budget`) arrête Claude si une demande dépasse 4 % de la fenêtre de 5 heures ou 30 actions, et ne l'appelle plus si la conversation dépasse 20 % ou la fenêtre 85 % ;
- après chaque message, une ligne indique son coût et sa répartition ; le menu donne le détail pour toute la conversation.

## Architecture

```
Micro ─► Whisper local (src/stt.js) ─► texte ─► réflexes (src/reflex.js, src/quick.js)
                                                   │
                                                   ▼
                     standardiste (src/front.js, Gemini facultatif) ─► recherche web (src/websearch.js)
                                                   │
                                                   ▼
                        connecteur de moteurs (src/engines/ : claude.js, codex.js)
                                                   │  chaque moteur reçoit le serveur MCP « lumen »
                                                   ▼
        src/mcp/lumen-mcp.js — scene · draw · view · plan · step · preview · clear
                                ecran · cliquer · taper · touches · defiler · glisser
                                musique · ouvrir · media · recherche_web · gemini
                                carte · noter (graphe de connaissances local des projets)
                                                   │ HTTP local (jeton)
                                                   ▼
            Interface (renderer/) : orbe, atelier en direct, kit d'animation (renderer/stage/)
                                                   ▲
                      voix neuronale Microsoft + minutage des mots (src/tts.js)
```

Suivi de consommation : `src/usage.js`. Garde-fou et détail des coûts : `main.js`.

### Ajouter un moteur

Créez `src/engines/monmoteur.js` en suivant l'interface décrite en tête de `src/engines/index.js` (createSession → send / interrupt / close, événements normalisés), puis enregistrez-le dans ce fichier.

### Kit d'animation

`renderer/stage/kit.js` fournit des blocs modulaires. Le modèle compose une scène avec l'outil MCP `scene` :

```js
J.scene({ layout: 'split' }, [
  J.title('Ton site prend forme', { kicker: 'Étape 2' }),
  J.flow(['Maquette', 'HTML', 'Style'], { active: 2, at: 0.6 }),
  J.counter(3, { suffix: ' fichiers', at: 1.2 }),
]);
```

Ajoutez un bloc avec `J.module('nom', (el, arg, opts, J) => { … })` dans kit.js et documentez-le dans `src/scene-doc.js`.

### Style d'illustration préféré

L'utilisateur préfère nettement les **illustrations 2D plates** à la 3D (validé le 8 déc. 2026 sur la présentation des réseaux de neurones) :

- style affiche vectorielle soignée, « faite main » : formes arrondies, aplats de couleurs douces, contours fins ;
- légères ombres portées décalées façon **papier découpé**, fond clair (crème) ;
- animations douces (signaux qui circulent, éléments qui s'allument), boucle lente ;
- 3D seulement si elle est demandée explicitement.

## Sécurité

Lumen peut contrôler votre ordinateur. Des garde-fous intégrés l'obligent à demander à voix haute avant d'envoyer, publier, acheter, payer, supprimer, installer, désinstaller ou toucher aux réglages de sécurité, et il ne tape jamais de mot de passe ni de code bancaire. Relisez `src/prompt.js` et adaptez-les à vos besoins. Utilisation à vos risques.

## Licence

[MIT](LICENSE)
