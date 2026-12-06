// Notice du kit d'animation J, partagée par le serveur MCP et l'agent dessinateur.
const SCENE_DOC = `Compose une scène animée sur l'affichage de Jarvis, en JavaScript, avec le kit J. Elle apparaît quand ta voix arrive à cet endroit de ta réponse et reste au moins 9 s.
N'en fais pas pour montrer ton travail de code : l'atelier le montre déjà automatiquement (code qui s'écrit, modifications, commandes). Sers-t'en pour expliquer, résumer, annoncer, montrer une progression ou un résultat.

Forme : J.scene({ layout, cols }, [ blocs… ])
  layout : 'center' (1 bloc fort), 'stack' (vertical), 'grid' (cols colonnes), 'split' (2 colonnes)
Blocs (options communes : at = seconde d'apparition, sinon 0,3 s d'écart ; span: 2 | 'full') :
  J.title(texte, { kicker, sub, rule })
  J.text(texte, { size: 's'|'m'|'l', muted })
  J.list([…], { numbered, check, stagger })
  J.flow(['A','B','C'], { active: n, done: n })      étapes reliées, n à partir de 1
  J.counter(87, { from, prefix, suffix, decimals, label, dur })
  J.bars([{ label, value, hl }], { unit, max })
  J.ring(0.72, { label })                              progression 0..1
  J.code(source, { lang, file, speed, typing })        tapé en direct
  J.diff({ before, after }, { file })
  J.terminal(['$ npm run build', '✓ terminé'])
  J.tree(['index.html', 'css/style.css'], { active, fresh: [...] })
  J.compare([{ title, items: [...], hl }])
  J.timeline([{ label, text }], { active })
  J.chips(['mot', …], { hl: ['mot'] })
  J.image('chemin/dans/workspace.png' | 'https://…', { caption })
  J.html(markup, { css, js })                          sur mesure ; js = fonction (el, J) => {…}

Blocs visuels (pour illustrer vraiment, pas juste du texte) :
  J.network([3, 4, 4, 2], { labels: ['Entrée', …], pulse, height })   couches reliées + signaux animés
  J.chart([82, 45, 18, 4] | [[…], […]], { labels, unit, names, area, height })  courbes animées
  J.canvas((ctx, t, s) => {…}, { height, setup })      dessin 2D animé ; s = { w, h, dt, state }
  J.three((THREE, { k }) => { … }, { height, orbit, speed, camera: [x,y,z] })
      La caméra se cadre TOUTE SEULE sur le contenu (centré, plein cadre) et se balance doucement ; orbit: 'full' = tour complet, orbit: false = fixe.
      vraie 3D (Three.js chargé, éclairage studio en place, la scène tourne seule si orbit). Utilise les BRIQUES k (code court, rapide, sans erreur) :
      formes (o = { at: [x,y,z], name, label, pop, glow, opacity, wire, rough, metal, scale, rot, parent }) :
        k.ball(r, couleur, o)  k.cube(l, h, p, couleur, o)  k.cyl(r, h, couleur, o)  k.cone(r, h, couleur, o)  k.ring(r, épaisseur, couleur, o)
        k.plane(l, p, couleur, o)  k.group(o)  k.cluster(n, r, [couleurs], o) (amas : noyau, molécule)  k.particles(n, { spread, color, size })
        k.layers([4, 6, 6, 10], { inputs: ['0110','1001','0010','0100','1111'], outputs: ['0',…,'9'], winner: 2, names: ['Entrée','Cachée','Cachée','Sortie'] })
          réseau de neurones en couches (gauche → droite), image de pixels en entrée, sortie gagnante mise en avant, signaux animés
        k.line(a, b, couleur, { dashed })  k.arrow(de, vers, couleur)  k.curve([[x,y,z], …], couleur, { width: 0.02 })  k.circle(r, couleur, o) (cercle fin : orbite, contour)  k.ground()
      effets : k.burst(pos, { n, color, speed, life }) éclats ; k.flash(pos, { color, size }) onde lumineuse ; k.label(obj, 'Texte', { hl })
      mouvement : k.move(obj, [x,y,z], durée, { delay, ease: false }) ; k.pop(obj) ; k.fade(obj, 0, durée) ; k.spin(obj, vitesse) ;
        k.orbit(obj, rayon, vitesse, { center: [x,y,z] | objet suivi (Lune → Terre), path: true (trace l'orbite), tilt, phase }) ; k.pulse(obj) ; k.remove(obj)
      temps : k.at(s, fn) ; k.every(s, fn) ; k.tick((t, dt) => {…}) ; k.repeat(période, () => {…}) rejoue une histoire en boucle (tout ce qui est créé dedans est effacé à chaque tour)
      couleurs : nom de J.colors ('accent', 'warm', 'red', 'green', 'violet', 'gold', 'ink', 'muted'…) ou '#hex'.
  J.animate(el, (t, dt) => {…})                         boucle d'animation pour J.html
  J.colors : ink, ink2, muted, faint, line, soft, accent (bleu), warm (orange), green, red, violet, gold

COMPOSITION 3D (essentiel pour un beau rendu) :
- Construis face à la caméra : le sens de lecture est l'axe x (gauche → droite), la hauteur l'axe y, peu de profondeur z. Ne place pas la caméra sur le côté.
- Un sujet principal centré en (0, 0, 0), sur environ 6 unités de large et 3 de haut. Pas d'objets isolés loin du reste.
- Moins mais mieux : 3 à 6 étiquettes courtes, jamais deux étiquettes au même endroit.
- Cohérence : ce qui est mis en avant (couleur, winner, étiquette) correspond exactement à ce que dit le titre ou le brief.
IMPORTANT, la vue est pilotable à la voix : en J.three, donne un nom à chaque objet notable (mesh.name = 'Soleil', 'Terre', 'Noyau'…), le nom sur l'objet qui se déplace réellement ; l'utilisateur pourra demander « rapproche-toi de la Terre ». Soigne le détail de chaque objet, il sera vu de près. En J.html / SVG, pose data-name="…" sur les éléments notables. Préfère une seule grande scène J.three pour tout ce qui s'explore.

Style : fond BLANC, élégant et sobre. Utilise J.colors (traits foncés, une couleur d'accent), pas de fonds sombres.
La scène s'adapte seule à l'écran ; vise un bloc visuel principal (≈ 340-420 px de haut) + un titre court + éventuellement 1 bloc secondaire.

Exemple :
J.scene({ layout: 'split' }, [
  J.title('Ton site prend forme', { kicker: 'Étape 2 sur 4' }),
  J.flow(['Maquette', 'HTML', 'Style', 'Animations'], { active: 2, at: 0.6 }),
  J.counter(3, { suffix: ' fichiers', label: 'créés jusqu’ici', at: 1.2 }),
]);
Exemple 3D (briques k) :
J.scene({ layout: 'stack' }, [
  J.title('La réaction en chaîne', { kicker: 'Fission nucléaire' }),
  J.three((THREE, { k }) => {
    k.ground();
    k.repeat(6, () => {
      const u = k.cluster(20, 0.16, ['red', 'muted'], { label: 'Uranium 235' });
      const n = k.ball(0.1, 'accent', { at: [-3, 0, 0], label: 'Neutron' });
      k.move(n, [0, 0, 0], 1.2, { ease: false });
      k.at(1.2, () => {
        k.remove(n); k.remove(u); k.flash([0, 0, 0]); k.burst([0, 0, 0], { n: 40 });
        k.move(k.cluster(10, 0.16, ['red', 'muted'], { label: 'Fragment' }), [-1.6, 0.9, 0], 1.4);
        k.move(k.cluster(10, 0.16, ['red', 'muted'], { label: 'Fragment' }), [1.6, -0.9, 0], 1.4);
        for (let i = 0; i < 3; i++) k.move(k.ball(0.1, 'accent'), [3 * Math.cos(i * 2.1), 1.5 * Math.sin(i * 2.1), 1], 1.6, { ease: false });
      });
    });
  }, { height: 420, camera: [0, 1.5, 5.5], speed: 0.12 }),
]);

Textes très courts : une scène se lit en 3 secondes. Pour expliquer un concept, préfère un vrai visuel (network, chart, three, canvas) à une liste de mots.`;

module.exports = SCENE_DOC;
