// Les « Zappies » : petites mascottes d'Éclair que chaque joueur personnalise.
// Fichier partagé : utilisé par le navigateur (window.Mascot) et par le serveur (validation).
(function (root) {
  const COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#748ffc', '#b197fc', '#f783ac', '#adb5bd'];

  const OPTIONS = {
    color: { label: 'Couleur', names: ['Tomate', 'Orange', 'Citron', 'Pomme', 'Menthe', 'Ciel', 'Myrtille', 'Lilas', 'Bonbon', 'Galet'] },
    body: { label: 'Forme', names: ['Boule', 'Pavé', 'Fantôme', 'Goutte'] },
    eyes: { label: 'Yeux', names: ['Ronds', 'Joyeux', 'Endormis', 'Étoiles', 'Grands', 'Clin d’œil'] },
    mouth: { label: 'Bouche', names: ['Sourire', 'Rire', 'Surpris', 'Langue', 'Dents de lapin'] },
    hat: { label: 'Chapeau', names: ['Aucun', 'Fête', 'Couronne', 'Casquette', 'Sorcier', 'Haut-de-forme', 'Bonnet', 'Viking', 'Chef', 'Cow-boy'] },
    face: { label: 'Visage', names: ['Aucun', 'Lunettes', 'Lunettes de soleil', 'Moustache', 'Masque de héros', 'Monocle', 'Nez de clown'] },
    neck: { label: 'Cou', names: ['Aucun', 'Nœud papillon', 'Écharpe', 'Collier de fleurs', 'Cravate', 'Médaille'] },
  };
  const KEYS = Object.keys(OPTIONS);

  function count(key) {
    return OPTIONS[key].names.length;
  }

  function clean(input) {
    const out = {};
    for (const k of KEYS) {
      const v = Number(input && input[k]);
      out[k] = Number.isInteger(v) && v >= 0 && v < count(k) ? v : 0;
    }
    return out;
  }

  function random() {
    const out = {};
    for (const k of KEYS) out[k] = Math.floor(Math.random() * count(k));
    // Un peu moins d'accessoires partout pour que ça reste lisible.
    if (Math.random() < 0.4) out.face = 0;
    if (Math.random() < 0.4) out.neck = 0;
    return out;
  }

  function shade(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const c = (s) => Math.max(0, Math.min(255, ((n >> s) & 255) + amount));
    return '#' + ((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0');
  }

  function star(cx, cy, r, fill) {
    let d = '';
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const rr = i % 2 ? r * 0.45 : r;
      d += (i ? 'L' : 'M') + (cx + Math.cos(a) * rr).toFixed(1) + ',' + (cy + Math.sin(a) * rr).toFixed(1);
    }
    return `<path d="${d}Z" fill="${fill}"/>`;
  }

  const INK = '#1b1340';

  const BODIES = [
    (f, s) => `<ellipse cx="60" cy="80" rx="40" ry="38" fill="${f}" stroke="${s}" stroke-width="3"/>`,
    (f, s) => `<rect x="22" y="43" width="76" height="74" rx="24" fill="${f}" stroke="${s}" stroke-width="3"/>`,
    (f, s) => `<path d="M22,118 V80 a38,38 0 0 1 76,0 V118 l-12.7,-7 -12.7,7 -12.7,-7 -12.7,7 -12.7,-7 z" fill="${f}" stroke="${s}" stroke-width="3" stroke-linejoin="round"/>`,
    (f, s) => `<path d="M60,38 C78,56 99,70 99,90 a39,28 0 0 1 -78,0 C21,70 42,56 60,38z" fill="${f}" stroke="${s}" stroke-width="3"/>`,
  ];

  const eyeRound = (x) => `<circle cx="${x}" cy="74" r="9" fill="#fff"/><circle cx="${x + 1.5}" cy="75" r="4.5" fill="${INK}"/>`;
  const eyeArc = (x) => `<path d="M${x - 6},77 q6,-9 12,0" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`;
  const EYES = [
    () => eyeRound(46) + eyeRound(74),
    () => eyeArc(46) + eyeArc(74),
    () => [46, 74].map((x) => `<path d="M${x - 7},74 q7,6 14,0" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`).join(''),
    () => star(46, 74, 9, INK) + star(74, 74, 9, INK),
    () => [46, 74].map((x) => `<circle cx="${x}" cy="73" r="11.5" fill="#fff"/><circle cx="${x + 1}" cy="74" r="6.5" fill="${INK}"/><circle cx="${x + 3.5}" cy="71" r="2.2" fill="#fff"/>`).join(''),
    () => eyeRound(46) + `<path d="M67,75 h14" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`,
  ];

  const MOUTHS = [
    () => `<path d="M51,89 q9,9 18,0" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`,
    () => `<path d="M47,87 q13,17 26,0 z" fill="${INK}"/><path d="M53,93 q7,5 14,0 q-7,-4 -14,0z" fill="#ff8fab"/>`,
    () => `<ellipse cx="60" cy="91" rx="5" ry="6.5" fill="${INK}"/>`,
    () => `<path d="M50,88 q10,8 20,0" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/><path d="M56,92 q4,10 8,0z" fill="#ff8fab" stroke="${INK}" stroke-width="1.5"/>`,
    () => `<path d="M50,88 q10,8 20,0" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/><rect x="55.5" y="91" width="4.5" height="6" rx="1" fill="#fff" stroke="${INK}" stroke-width="1.2"/><rect x="60" y="91" width="4.5" height="6" rx="1" fill="#fff" stroke="${INK}" stroke-width="1.2"/>`,
  ];

  const HATS = [
    () => '',
    () => `<path d="M42,48 L60,6 L78,48 z" fill="#ffd43b" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M47,36 L73,36 M52,24 L68,24" stroke="#ff6b6b" stroke-width="4"/><circle cx="60" cy="7" r="6" fill="#ff6b6b" stroke="${INK}" stroke-width="2"/>`,
    () => `<path d="M36,46 L36,22 L48,34 L60,16 L72,34 L84,22 L84,46 z" fill="#ffd43b" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><circle cx="60" cy="38" r="4" fill="#ff6b6b"/><circle cx="45" cy="40" r="3" fill="#4dabf7"/><circle cx="75" cy="40" r="3" fill="#69db7c"/>`,
    () => `<path d="M30,50 a30,26 0 0 1 60,0 z" fill="#4263eb" stroke="${INK}" stroke-width="2.5"/><path d="M86,49 q22,0 26,6 q-14,3 -28,0z" fill="#364fc7" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><circle cx="60" cy="25" r="3.5" fill="#fff"/>`,
    () => `<ellipse cx="60" cy="47" rx="40" ry="8" fill="#5f3dc4" stroke="${INK}" stroke-width="2.5"/><path d="M38,45 Q52,30 56,4 Q66,20 82,45 z" fill="#7048e8" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>${star(62, 30, 6, '#ffd43b')}`,
    () => `<ellipse cx="60" cy="47" rx="34" ry="6" fill="#212529" stroke="${INK}" stroke-width="2"/><rect x="40" y="6" width="40" height="41" rx="3" fill="#343a40" stroke="${INK}" stroke-width="2.5"/><rect x="40" y="35" width="40" height="7" fill="#e03131"/>`,
    () => `<path d="M28,52 a32,30 0 0 1 64,0 z" fill="#e03131" stroke="${INK}" stroke-width="2.5"/><rect x="26" y="44" width="68" height="11" rx="5.5" fill="#fff" stroke="${INK}" stroke-width="2.5"/><circle cx="60" cy="20" r="7" fill="#fff" stroke="${INK}" stroke-width="2.5"/>`,
    () => `<path d="M34,26 Q18,22 14,4 Q30,10 40,22z" fill="#f1f3f5" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M86,26 Q102,22 106,4 Q90,10 80,22z" fill="#f1f3f5" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M28,52 a32,32 0 0 1 64,0 z" fill="#868e96" stroke="${INK}" stroke-width="2.5"/><rect x="26" y="45" width="68" height="8" rx="4" fill="#ffd43b" stroke="${INK}" stroke-width="2"/>`,
    () => `<rect x="40" y="30" width="40" height="18" fill="#fff" stroke="${INK}" stroke-width="2.5"/><circle cx="44" cy="24" r="11" fill="#fff" stroke="${INK}" stroke-width="2.5"/><circle cx="60" cy="16" r="13" fill="#fff" stroke="${INK}" stroke-width="2.5"/><circle cx="76" cy="24" r="11" fill="#fff" stroke="${INK}" stroke-width="2.5"/><rect x="42" y="28" width="36" height="10" fill="#fff"/>`,
    () => `<path d="M14,46 q46,16 92,0 q-6,8 -46,10 q-40,-2 -46,-10z" fill="#a0522d" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M38,48 Q36,18 50,20 Q60,26 70,20 Q84,18 82,48 z" fill="#b5651d" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M38,42 Q60,48 82,42 v-5 Q60,43 38,37z" fill="#5c2e0e"/>`,
  ];

  const FACES = [
    () => '',
    () => `<g fill="none" stroke="${INK}" stroke-width="3"><circle cx="46" cy="74" r="12"/><circle cx="74" cy="74" r="12"/><path d="M58,73 q2,-3 4,0"/><path d="M34,72 l-10,-4 M86,72 l10,-4"/></g>`,
    () => `<path d="M32,67 h24 v8 q0,9 -12,9 q-12,0 -12,-9z M64,67 h24 v8 q0,9 -12,9 q-12,0 -12,-9z" fill="${INK}"/><path d="M56,70 h8" stroke="${INK}" stroke-width="3"/><path d="M36,70 l6,0" stroke="#fff" stroke-width="2" opacity=".6"/>`,
    () => `<path d="M60,85 q-8,-6 -18,-1 q-4,2 -7,-1 q4,9 14,7 q7,-1 11,-5 q4,4 11,5 q10,2 14,-7 q-3,3 -7,1 q-10,-5 -18,1z" fill="#5c3b1e"/>`,
    () => `<path fill-rule="evenodd" d="M24,66 q36,-8 72,0 q2,10 -4,16 q-32,4 -64,0 q-6,-6 -4,-16z M38,74 a7,5 0 1 0 14,0 a7,5 0 1 0 -14,0z M68,74 a7,5 0 1 0 14,0 a7,5 0 1 0 -14,0z" fill="#e03131" stroke="${INK}" stroke-width="2"/><path d="M96,70 l10,-6 M96,74 l11,2" stroke="#e03131" stroke-width="3" stroke-linecap="round"/>`,
    () => `<circle cx="74" cy="74" r="12" fill="none" stroke="#f08c00" stroke-width="3"/><path d="M85,79 q8,10 2,24" fill="none" stroke="#f08c00" stroke-width="1.8"/>`,
    () => `<circle cx="60" cy="83" r="7" fill="#fa5252" stroke="${INK}" stroke-width="2"/><circle cx="58" cy="81" r="2" fill="#fff" opacity=".8"/>`,
  ];

  const NECKS = [
    () => '',
    () => `<path d="M60,108 L46,100 L46,116 z M60,108 L74,100 L74,116 z" fill="#e03131" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><circle cx="60" cy="108" r="4.5" fill="#c92a2a" stroke="${INK}" stroke-width="2"/>`,
    () => `<path d="M26,100 q34,10 68,0 v10 q-34,10 -68,0z" fill="#4dabf7" stroke="${INK}" stroke-width="2.5"/><path d="M74,106 l6,18 l10,-3 l-6,-16z" fill="#4dabf7" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M34,103 v8 M46,105 v8 M58,106 v8 M70,105 v8" stroke="#fff" stroke-width="3"/>`,
    () => [30, 40, 50, 60, 70, 80, 90].map((x, i) => `<circle cx="${x}" cy="${102 + Math.round(Math.sin((i / 6) * Math.PI) * 6)}" r="5.5" fill="${['#f783ac', '#ffd43b', '#fff', '#f783ac', '#ffd43b', '#fff', '#f783ac'][i]}" stroke="${INK}" stroke-width="1.8"/>`).join(''),
    () => `<path d="M54,100 h12 l-3,6 l7,22 l-10,8 l-10,-8 l7,-22z" fill="#1971c2" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M57,114 l8,-3 M56,121 l10,-3" stroke="#ffd43b" stroke-width="2.5"/>`,
    () => `<path d="M44,98 l16,16 l16,-16" fill="none" stroke="#e03131" stroke-width="6"/><circle cx="60" cy="116" r="9" fill="#ffd43b" stroke="${INK}" stroke-width="2.5"/>${star(60, 116, 5, '#f08c00')}`,
  ];

  /** Renvoie le SVG (texte) d'une mascotte. */
  function svg(avatar, size = 96) {
    const a = clean(avatar);
    const fill = COLORS[a.color];
    const stroke = shade(fill, -70);
    const feet = a.body === 2 ? '' : `<ellipse cx="44" cy="118" rx="10" ry="6" fill="${shade(fill, -30)}" stroke="${stroke}" stroke-width="2.5"/><ellipse cx="76" cy="118" rx="10" ry="6" fill="${shade(fill, -30)}" stroke="${stroke}" stroke-width="2.5"/>`;
    return `<svg class="mascot" viewBox="0 0 120 130" width="${size}" height="${size * 1.083}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${feet}${BODIES[a.body](fill, stroke)}
      <ellipse cx="60" cy="100" rx="21" ry="11" fill="#fff" opacity=".22"/>
      <circle cx="35" cy="88" r="5.5" fill="#ff8fab" opacity=".55"/><circle cx="85" cy="88" r="5.5" fill="#ff8fab" opacity=".55"/>
      ${NECKS[a.neck]()}${EYES[a.eyes]()}${MOUTHS[a.mouth]()}${FACES[a.face]()}${HATS[a.hat]()}
    </svg>`;
  }

  const api = { OPTIONS, KEYS, COLORS, count, clean, random, svg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Mascot = api;
})(typeof window !== 'undefined' ? window : globalThis);
