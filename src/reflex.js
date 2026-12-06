// Réflexes sans cerveau : les commandes simples (musique, pause, volume, ouvrir…) sont reconnues ici
// et exécutées tout de suite, SANS appeler Claude (coût nul, instantané).
// Prudence : une phrase n'est prise que si elle est entièrement une commande simple ; au moindre doute → le cerveau.

const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();

// formules de politesse et d'introduction autour de la commande
const PRE = "(?:(?:ok|bon|alors|vas-y|allez|hey|lumen|talebot|jarvis)[ ,]+)*(?:(?:est-ce que )?(?:tu peux|peux-tu|tu pourrais|pourrais-tu)(?: me)? )?";
const POST = "(?:[ ,]+(?:s'il te plait|s'il vous plait|stp|svp|merci|maintenant|tout de suite|vite|steuplait))*";
const whole = (core) => new RegExp('^' + PRE + core + POST + '[ .!?]*$');

const MEDIA = [
  [whole("(?:mets |fais )?(?:la )?pause(?: la musique| la video)?|(?:mets |fais )?pause|arrete (?:la musique|la video|le son)|stoppe la musique"), 'pause', 1, 'En pause.'],
  [whole("(?:reprends|relance|remets|continue) (?:la musique|la video|la lecture)|play|lecture"), 'pause', 1, "C'est reparti."],
  [whole("(?:musique |chanson |video |titre |morceau )?suivant(?:e)?|passe (?:a la )?(?:musique |chanson |video )?suivante?|(?:la )?(?:musique|chanson|video) d'apres|next"), 'suivant', 1, 'Suivante.'],
  [whole("(?:musique |chanson |video |titre )?precedent(?:e)?|reviens a la (?:musique|chanson|video) d'avant|(?:la )?(?:musique|chanson) d'avant"), 'precedent', 1, 'Précédente.'],
  [whole("(?:mets |monte )?(?:le son |le volume )?(?:a fond|au max(?:imum)?|a plein volume)|plein volume|volume (?:a fond|max(?:imum)?)"), 'volume+', 50, 'À fond.'],
  [whole("monte (?:le son|le volume)(?: un peu)?|(?:un peu )?plus fort|augmente (?:le son|le volume)|volume plus"), 'volume+', 5, 'Plus fort.'],
  [whole("baisse (?:le son|le volume)(?: un peu)?|(?:un peu )?moins fort|diminue (?:le son|le volume)|volume moins"), 'volume-', 5, 'Moins fort.'],
  [whole("coupe le son|mets en sourdine|sourdine|mute|remets le son"), 'muet', 1, "C'est fait."],
];

// « mets / joue / lance … » + un vrai indice musical (sinon « lance le déploiement » partirait sur YouTube)
const PLAY = "(?:mets|met|joue|lance|passe|fais(?: moi)? ecouter|j'ai envie d'ecouter|je veux ecouter)(?:-moi| moi)?";
const CUE = "(?:de la musique|une musique|la musique|une chanson|la chanson|un son|le son|un morceau|le morceau|le titre|un titre|l'album|la playlist|une playlist|le clip|un clip)";
const MUSIC = [
  whole(PLAY + ' ' + CUE + "(?: (?:de|du|des|d'|sur|pour|qui|style|genre|type)\\b ?(.+?))?(?: sur youtube)?"), // mets la musique de Vice City / mets de la musique chill
  whole("(?:joue|fais(?: moi)? ecouter|je veux ecouter|j'ai envie d'ecouter) (.+?)(?: sur youtube)?"),            // joue Daft Punk
  whole("(?:mets|lance|passe)(?:-moi| moi)? (.+?) sur youtube"),                                                  // mets Djadja sur YouTube
];
const NOT_MUSIC = /\b(avec|moi|toi|nous|jeu|partie|mode|serveur|deploiement|deploie|projet|code|jour|bot|test|commande|programme|script|fichier|site|appli|application|ordinateur|pc|alarme|minuteur|rappel)\b/;

const OPEN = whole("(?:ouvre|ouvrir|lance|demarre)(?:-moi| moi)? (?:l'application |l'appli |le site |le logiciel |la page )?(.+?)");

const SAY_MUSIC = ["C'est parti.", 'Ça joue.', 'Voilà.'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function match(raw) {
  // retire la note « [L'utilisateur t'a coupé…] » éventuelle
  const text = String(raw).replace(/^\[[\s\S]*?\]\s*/, '');
  const t = fold(text);
  if (!t || t.split(' ').length > 14) return null;
  for (const [re, touche, fois, reply] of MEDIA) if (re.test(t)) return { kind: 'media', args: { touche, fois }, reply };
  for (const re of MUSIC) {
    const m = t.match(re);
    if (!m) continue;
    let q = (m[1] || '').replace(/^(?:la|le|les|du|de la|des|un|une)\s+/, '').trim();
    if (q && NOT_MUSIC.test(q)) return null;
    // la requête garde l'orthographe d'origine (accents, majuscules) quand on la retrouve dans le texte
    if (q) { const i = fold(text).indexOf(q); if (i >= 0 && text.length === fold(text).length) q = text.slice(i, i + q.length); }
    return { kind: 'musique', args: { query: q || 'musique chill mix' }, reply: pick(SAY_MUSIC) };
  }
  const o = t.match(OPEN);
  if (o) {
    const c = o[1].trim().replace(/^(?:la |le |les |l'|mon |ma |mes )/, '');
    if (c.split(' ').length <= 4 && !NOT_MUSIC.test(c.replace(/\b(site|appli|application)\b/g, ''))) return { kind: 'ouvrir', args: { cible: c }, reply: "C'est ouvert." };
  }
  return null;
}

module.exports = { match };
