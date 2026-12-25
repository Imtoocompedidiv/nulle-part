/**
 * Place names. Each drainage basin speaks one of the four languages of
 * Switzerland, so the language border follows the watershed as it often does
 * in the Alps. Names spread from one feature to the next: the hut takes the
 * name of the glacier, which took it from the peak above.
 */
import { hypot } from "./math.ts";
import type { Place, PlaceKind } from "./places.ts";
import { Random } from "./random.ts";
import type { River } from "./water.ts";

export type Tongue = "roh" | "fra" | "gsw" | "ita";

interface Speech {
  heads: string[];
  joints: string[];
  village: string[];
  water: string[];
  /** Words that can stand in for an invented root, already declined after "of". */
  common: string[];
  /** Turns a root into a name for a kind of feature. */
  forms: Partial<Record<PlaceKind, [string, number][]>>;
  river: [string, number][];
  brook: [string, number][];
}

const FRA: Speech = {
  heads: "Ar Or Er Cha Cho Cor Mar Mor Ver Vau Bre Bru Gry Cré Tré Fré Sa So Lu Le Ma Mo Nan Ran Ro Sei Vi Vo Al Au Ba Bo Da Do Fi Ga Gi Jo Ju La Lo Mi Ni No Pa Ri Sem Sio Ta Tor Va Ve Zi É Dro Plo Tzé".split(" "),
  joints: "b ch d g l ll m n nd nt r rd rg rm rs rt rv s ss st v vr bl gn lv mb ns z".split(" "),
  village: "ens az oz ex ier ières ey on and asse ine inges ettaz ollaz avaz eyres inaz ossens".split(" "),
  water: "onne ance ière ène aze ogne ure ine".split(" "),
  common: ["de l'Aigle", "du Midi", "des Chamois", "du Vent", "de la Fenêtre", "du Loup", "des Chèvres", "des Dames", "du Diable", "de l'Épervier", "des Marmottes", "du Tonnerre", "de la Lune", "des Quatre Heures", "du Pendu", "de la Demoiselle", "du Contrebandier", "de Minuit", "des Morts", "de l'Écho"],
  forms: {
    town: [["$", 1]],
    village: [["$", 8], ["$-la-Ville", 0.4], ["Saint-@", 1]],
    hamlet: [["Les $s", 1.6], ["La $", 1.4], ["Le $", 1], ["Praz-$", 1], ["Plan-$", 1], ["Chez-les-$", 0.6], ["$", 3]],
    farm: [["La $", 1], ["Le $", 1], ["Les $s", 1], ["Creux %", 0.4]],
    hut: [["Cabane %", 4], ["Refuge %", 1]],
    peak: [["Pointe %", 3], ["Aiguille %", 1.4], ["Dent %", 1.4], ["Tête %", 1.3], ["Bec %", 1], ["Mont $", 1.2], ["Le $", 0.7], ["Pigne %", 0.5], ["Rocs %", 0.5], ["La $", 0.5]],
    pass: [["Col %", 5], ["Fenêtre %", 1], ["Pas %", 1], ["Collet %", 0.6]],
    lake: [["Lac %", 5], ["Lac Noir", 0.4], ["Lac Bleu", 0.3]],
    glacier: [["Glacier %", 1]],
    alp: [["Alpage %", 1.2], ["La Chaux %", 0.8], ["Les $es", 1], ["Le Tsalet %", 0.4], ["Montagne %", 1], ["Plan %", 0.8]],
    wood: [["Bois %", 2], ["Forêt %", 1], ["La Joux %", 1], ["Bois Noir", 0.5]],
    valley: [["Val %", 3], ["Vallon %", 1]],
  },
  river: [["La $", 3], ["Le $", 1]],
  brook: [["Nant %", 1], ["Torrent %", 2], ["Ruisseau %", 1]],
};

const GSW: Speech = {
  heads: "Ander Bär Brun Dürr Eister Fäl Galm Grim Gurt Birch Sand Stein Furgg Blatt Gams Rot Schwarz Wyss Grüen Läng Breit Tann Lauch Mett Ober Nider Rieder Schilt Ruef Wang Zmutt Hohl Chalt Chrumm Spil Schön Trift Weng Äbi Üss Gibel Holder Imsch Jeizi Lerch Mälch Nessel Räms Salz Tschamp Wichel Ziter".split(" "),
  joints: [""],
  village: "matt ried wald egg boden brunn stetten ingen gaden bühl schwand rüti".split(" "),
  water: "bach a graben wasser".split(" "),
  common: ["Adler", "Mittag", "Wild", "Geiss", "Hexen", "Toten", "Heiden", "Chilch", "Murmel", "Mond", "Donner", "Jeger", "Wolfs", "Zwölfi"],
  forms: {
    town: [["$~", 1]],
    village: [["$~", 6], ["Sankt @", 0.6]],
    hamlet: [["Uf der $egg", 0.7], ["Im $grund", 0.8], ["Zum $", 0.5], ["$bode", 1], ["$~", 3], ["$mätteli", 0.8]],
    farm: [["$hof", 1], ["$weid", 1], ["$stafel", 1]],
    hut: [["$hütte", 1]],
    peak: [["$horn", 5], ["$stock", 1.6], ["$spitz", 1.2], ["$grat", 0.6], ["$fluh", 1], ["$hubel", 0.5]],
    pass: [["$joch", 2], ["$lücke", 1.4], ["$pass", 1.6], ["$furgge", 1]],
    lake: [["$see", 4], ["$seewli", 1]],
    glacier: [["$gletscher", 3], ["$firn", 1]],
    alp: [["$alp", 3], ["$alpji", 1], ["$läger", 1], ["$stafel", 1]],
    wood: [["$wald", 3], ["$holz", 1]],
    valley: [["$tal", 3], ["$tälli", 1]],
  },
  river: [["$bach", 1], ["$a", 0.6], ["$wasser", 0.4]],
  brook: [["$bach", 2], ["$graben", 1]],
};

const ITA: Speech = {
  heads: "Ar Ber Bru Cal Cam Cer Cor Fra Gor Gru Lo Ma Mer Mo Na Or Pra So Sor Tre Va Ver Vo Al Bo Ca Do Lu Mon Ro Sa Sca Si Tor Vi Bri Cro Dra Gna Pon".split(" "),
  joints: "b d g gn l ll m n nd ng r rd rn rz s sc ss st t v z cc nt".split(" "),
  village: "asco engo ate ogno ino ione ona asca olo ago edo iasca".split(" "),
  water: "ina asca era obbia ana enza".split(" "),
  common: ["dell'Aquila", "del Lupo", "del Diavolo", "dei Camosci", "della Luna", "del Vento", "delle Streghe", "del Prete", "dell'Uomo", "di Mezzodì", "della Forca", "dei Morti"],
  forms: {
    town: [["$", 1]],
    village: [["$", 7], ["San @", 1]],
    hamlet: [["Monti di $", 1.4], ["Piano di $", 1], ["$", 3], ["Cà di $", 0.7], ["Ronco", 0.3]],
    farm: [["Corte di $", 1], ["Cascina $", 1]],
    hut: [["Capanna $", 1]],
    peak: [["Pizzo %", 3], ["Cima %", 3], ["Poncione %", 1.2], ["Monte $", 1.2], ["Corona %", 0.5], ["Madone %", 0.7]],
    pass: [["Passo %", 3], ["Bocchetta %", 2]],
    lake: [["Lago %", 4], ["Lago Nero", 0.4], ["Laghetto %", 0.6]],
    glacier: [["Ghiacciaio %", 1], ["Vedretta %", 0.5]],
    alp: [["Alpe %", 4], ["Corte %", 1]],
    wood: [["Bosco %", 2], ["Faggeta %", 0.4]],
    valley: [["Val $", 3], ["Valle %", 1.2]],
  },
  river: [["La $", 2], ["Il $", 0.6]],
  brook: [["Ri %", 1.5], ["Riale %", 1]],
};

const ROH: Speech = {
  heads: "Ar Bar Bre Cra Cuo Dar Fal Flim Gri Lar Lu Mar Mu Nal Pla Prà Ra Sa Scha Sil Sta Tar Tra Tschie Tu Ur Val Ver Vna Zer Suo Ru Guar Fuo Cha Bui".split(" "),
  joints: "d f g gl gn l m n nt r rd rn s sch ss st tg tsch v z ss".split(" "),
  village: "in ez uns era atsch un aus ein eis uoz anz uns una ers".split(" "),
  water: "ina era untsch ella anca".split(" "),
  common: ["da l'Evla", "dal Luf", "da la Glüna", "dals Chamuotschs", "da Mezdi", "dal Diavel", "da la Stria", "dal Vent", "da la Mort", "dal Chatschader"],
  forms: {
    town: [["$", 1]],
    village: [["$", 7], ["Sogn @", 0.8]],
    hamlet: [["$", 3], ["Sur $", 1], ["Plaun $", 1], ["$ Dadaint", 0.7], ["$ Dadora", 0.7], ["Pradatsch", 0.2]],
    farm: [["Acla $", 1], ["Plan $", 1]],
    hut: [["Chamanna %", 1]],
    peak: [["Piz $", 6], ["Piz %", 1.2], ["Muot %", 0.8], ["Crap $", 0.9], ["Corn $", 0.5]],
    pass: [["Fuorcla $", 3], ["Pass %", 1.6]],
    lake: [["Lai %", 3], ["Lai Nair", 0.4], ["Lajet %", 0.8]],
    glacier: [["Vadret %", 1]],
    alp: [["Alp $", 4], ["Munt $", 1]],
    wood: [["God %", 2], ["Uaul $", 0.6]],
    valley: [["Val $", 1]],
  },
  river: [["Ova %", 1], ["Aua %", 0.6]],
  brook: [["Ova %", 1], ["Dragun %", 0.5]],
};

const SPEECH: Record<Tongue, Speech> = { fra: FRA, gsw: GSW, ita: ITA, roh: ROH };
const SAINTS: Record<Tongue, string[]> = {
  fra: ["Aurin", "Bérold", "Clairon", "Évrard", "Guérin", "Ismond", "Loyer", "Orsin", "Sévier", "Théodore"],
  gsw: ["Aldo", "Beatus", "Gerold", "Niklaus", "Ursmar", "Wendel"],
  ita: ["Abbondio", "Carpoforo", "Gottardo", "Materno", "Vittore", "Zeno"],
  roh: ["Bistgaun", "Gion", "Luzi", "Placi", "Risch", "Valentin"],
};

const VOWEL = /^[AEIOUYÉÈÊÂÎHaeiouyéèêâîh]/;

function of(tongue: Tongue, root: string): string {
  if (tongue === "fra") return VOWEL.test(root) ? `d'${root}` : `de ${root}`;
  if (tongue === "ita") return `di ${root}`;
  return VOWEL.test(root) ? `d'${root}` : `da ${root}`;
}

export interface Named { tongueOf(basin: number): Tongue; title: string; sheet: number }

export function nameEverything(seed: string, places: Place[], rivers: River[], basinOf: Int32Array): Named {
  const r = new Random(seed, "names");
  const order = r.shuffle<Tongue>(["fra", "gsw", "ita", "roh"]);
  const tongueOf = (basin: number): Tongue => order[((basin % 4) + 4) % 4]!;
  const used = new Set<string>();
  const coined = new Set<string>();
  const rootOf = new Map<Place, string>();

  const coin = (t: Tongue, ends: string[]): string => {
    const s = SPEECH[t];
    for (;;) {
      let w = r.pick(s.heads);
      if (t !== "gsw") {
        // A closed syllable takes a plain consonant after it; an open one may take a cluster.
        const closed = !VOWEL.test(w[w.length - 1]!);
        w += r.pick(closed ? s.joints.filter((j) => /^[bcdgtvz]$/.test(j)) : s.joints);
        if (r.chance(0.16)) w += r.pick(["a", "e", "i", "o"]) + r.pick(s.joints.filter((j) => j.length === 1));
        w += r.pick(ends);
        w = w.replace(/([aeiou])\1/g, "$1").replace(/^É(?=[^aeiouyéè]{2})/, "E").replace(/c(?=[ei])/g, t === "fra" ? "c" : "ch");
        if (w.length > 10 || /(.)\1\1|[^aeiouyéèêâîü]{4}/i.test(w)) continue;
      }
      // German roots are plain words that recur from one compound to the next.
      if (t === "gsw" || !coined.has(w)) { coined.add(w); return w; }
    }
  };
  const dress = (t: Tongue, kind: PlaceKind | "river" | "brook", root: string): string => {
    const s = SPEECH[t];
    const forms = kind === "river" ? s.river : kind === "brook" ? s.brook : s.forms[kind] ?? [["$", 1]];
    // "du Diable" can follow "Pointe", never "La".
    const phrase = root.includes(" ") || root.includes("'");
    let form = r.weighted(phrase ? forms.filter(([f]) => !/^((La|Le|Les|Il) )?\$/.test(f)) : forms);
    if (/^Les \$(s|es)$/.test(form)) root = root.replace(/(?:ens|e?[sxz]|e)$/, "").replace(form.endsWith("es") ? /[aeiouy]+$/ : /[sxz]$/, "");
    if (form.startsWith("La $") && t === "fra" && VOWEL.test(root)) form = "L'$";
    if (form.startsWith("Le $") && t === "fra" && VOWEL.test(root)) form = "L'$";
    if (/^(La|Il) \$/.test(form) && t === "ita" && VOWEL.test(root)) form = "L'$";
    const saint = r.pick(SAINTS[t]);
    const name = form
      .replace("%", phrase ? root : of(t, root))
      .replace("$", root)
      .replace("~", r.pick(s.village))
      .replace("@", saint);
    return name.replace(/(.)\1\1/g, "$1$1").replace(/^San (?=[AEIOU])/, "Sant'");
  };
  const unique = (make: () => string): string => {
    let name = make();
    for (let k = 0; k < 30 && used.has(name); k++) name = make();
    used.add(name);
    return name;
  };
  const lend = (p: Place, kinds: PlaceKind[], reach: number): string | null => {
    let best: string | null = null, bd = reach;
    for (const [q, root] of rootOf) {
      if (q.basin !== p.basin || !kinds.includes(q.kind)) continue;
      const d = hypot(q.x - p.x, q.y - p.y);
      if (d < bd) { bd = d; best = root; }
    }
    return best;
  };
  const baptise = (p: Place, from: PlaceKind[], reach: number, p0: number, ends = SPEECH[tongueOf(p.basin)].village): void => {
    const t = tongueOf(p.basin);
    let root = r.chance(p0) ? lend(p, from, reach) : null;
    if (!root) root = r.chance(p.kind === "peak" ? 0.3 : 0.12) && p.kind !== "town" && p.kind !== "village" && p.kind !== "hamlet" && p.kind !== "farm" ? r.pick(SPEECH[t].common) : coin(t, ends);
    let phrase = root;
    p.name = unique(() => {
      const name = dress(t, p.kind, phrase);
      if (used.has(name)) phrase = coin(t, ends);
      return name;
    });
    rootOf.set(p, phrase);
  };
  const by = (kind: PlaceKind): Place[] => places.filter((p) => p.kind === kind).sort((a, b) => b.rank - a.rank);

  for (const p of [...by("town"), ...by("village")]) baptise(p, [], 0, 0);
  for (const p of by("lake")) baptise(p, ["town", "village"], 2600, p.size > 4e5 ? 0.6 : 0.2);
  const peaks = by("peak");
  peaks.forEach((p) => {
    const twin = peaks.find((q) => q.name && q.basin === p.basin && hypot(q.x - p.x, q.y - p.y) < 900 && !/Grand|Petit|Gross|Chli|Pitschen|Pizzo Piccolo/.test(q.name));
    const t = tongueOf(p.basin);
    if (twin && r.chance(0.55)) {
      const small = { fra: "Petite ", gsw: "Chlis ", ita: "", roh: "" }[t];
      const tail = { fra: "", gsw: "", ita: " Piccolo", roh: " Pitschen" }[t];
      const base = twin.name;
      const masculine = /^(Mont|Bec|Pigne|Rocs|Le)\b/.test(base);
      if (t === "fra" && /^(Pointe|Aiguille|Dent|Tête|Bec|Mont|Pigne)/.test(base)) p.name = (masculine ? "Petit " : small) + base;
      else if (t === "gsw" && base.endsWith("horn")) p.name = small + base;
      else if (tail && /^(Pizzo|Poncione|Monte|Piz)\b/.test(base)) p.name = base + tail;
      if (p.name && !used.has(p.name)) { used.add(p.name); rootOf.set(p, rootOf.get(twin)!); return; }
      p.name = "";
    }
    baptise(p, ["lake"], 1500, 0.15);
  });
  for (const p of by("glacier")) baptise(p, ["peak"], 2600, 0.85);
  for (const p of by("hut")) baptise(p, ["glacier", "peak", "lake"], 2400, 0.75);
  for (const p of by("alp")) baptise(p, ["peak", "lake", "hut"], 1700, 0.35);
  for (const p of by("pass")) baptise(p, ["alp", "peak", "glacier"], 1900, 0.5);
  for (const p of by("hamlet")) {
    const t = tongueOf(p.basin), root = r.chance(0.28) ? lend(p, ["village", "town"], 2300) : null;
    if (root) {
      const above = places.filter((q) => (q.kind === "village" || q.kind === "town") && rootOf.get(q) === root)[0];
      const higher = above ? p.z > above.z : true;
      const base = above?.name ?? root;
      const name = { fra: base + (higher ? "-d'en-Haut" : "-d'en-Bas"), gsw: (higher ? "Ober" : "Nider") + base.toLowerCase(), ita: base + (higher ? " Sopra" : " Sotto"), roh: base + (higher ? " Sura" : " Sut") }[t];
      if (!used.has(name) && !base.startsWith("Sankt")) { used.add(name); p.name = name; rootOf.set(p, root); continue; }
    }
    baptise(p, [], 0, 0);
  }
  for (const p of by("wood")) baptise(p, ["alp", "hamlet", "village"], 1800, 0.55);
  for (const p of by("farm")) baptise(p, [], 0, 0);

  // Large rivers have names of their own; torrents borrow from the slopes they drain.
  for (const river of [...rivers].sort((a, b) => b.drains[b.drains.length - 1]! - a.drains[a.drains.length - 1]!)) {
    const mouth = river.cells[Math.floor(river.cells.length / 2)]!, basin = basinOf[mouth]!, t = tongueOf(basin);
    const large = river.drains[river.drains.length - 1]! > 16;
    if (river.length < 1100) continue;
    if (large) {
      const root = coin(t, SPEECH[t].water);
      river.name = unique(() => dress(t, "river", root));
      if (river.length > 6000) river.valley = dress(t, "valley", root);
      continue;
    }
    const i = 2 * Math.floor(river.points.length / 6);
    const probe = { x: river.points[i]!, y: river.points[i + 1]!, basin, kind: "alp" } as Place;
    let root = lend(probe, ["alp", "lake", "glacier", "hut", "hamlet", "peak"], 1700) ?? coin(t, SPEECH[t].village);
    river.name = unique(() => { const n = dress(t, "brook", root); if (used.has(n)) root = coin(t, SPEECH[t].village); return n; });
  }

  const big = by("lake").find((l) => l.size > 9e5);
  const head = by("town")[0] ?? by("village")[0] ?? by("peak")[0];
  return { tongueOf, title: r.chance(0.3) && big ? big.name : head?.name ?? "Terra incognita", sheet: 1000 + r.int(400) };
}
