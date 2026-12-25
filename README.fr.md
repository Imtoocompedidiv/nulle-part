# Nulle part

[Ouvrir la carte](https://imtoocompedidiv.github.io/nulle-part/) · [English](README.md)

Écris un mot, un pays en sort : montagnes, glaciers, lacs, villages, routes, sentiers et environ trois cents noms de lieux, dessinés comme une feuille de la carte nationale suisse. Le même mot donne toujours le même pays. Aucun n'existe.

[![La feuille Prasengo, née de la graine 42](docs/sheet.jpg)](https://imtoocompedidiv.github.io/nulle-part/#42)

Un clic sur la feuille plante un poteau indicateur. Ses flèches montrent par où partent les chemins, et les temps de marche suivent la formule des vrais panneaux suisses.

![Un poteau, l'itinéraire et son profil](docs/signpost.jpg)

Tout se passe dans la page, sans serveur, sans données de terrain, sans bibliothèque cartographique et sans dépendance à l'exécution. L'ensemble tient en 4 000 lignes de TypeScript environ, soit 100 ko de script, et quatre caractères typographiques.

## Comment naît un pays

![Le sol après 0,3, 0,7 puis 6,3 millions d'années de rivières, puis après la glace](docs/growth.jpg)

**Les rivières.** Le sol se soulève pendant 6,4 millions d'années tandis que les rivières l'entaillent, selon la loi de puissance du courant. L'équation est résolue par la méthode implicite de Braun et Willett [1], stable pour des pas de 100 000 ans. L'eau est dirigée par une inondation prioritaire [2] sur une file de paniers de dix centimètres, avec les directions aléatoires de Fairfield et Leymarie [3] pour que les cours d'eau ne s'alignent pas sur la grille. Celle-ci passe de 100 m à 50 m, puis à 25 m.

**La glace.** Au-dessus de l'ancienne limite des neiges, elle descend les mêmes vallées. Là où elle s'accumule, elle creuse une auge dont la largeur dépend du flux. Les creux qu'elle laisse deviennent des lacs, et les plus petits se comblent.

**Le couvert.** Falaises, éboulis, forêts et glaciers actuels dépendent de la pente, de l'altitude, de l'exposition et de la dureté de la roche.

**Les habitants.** Le bourg s'installe là où se rencontrent terrain plat, eau et accès. Les routes sont des chemins de moindre coût dont la pente ne peut dépasser ce qu'un car sait gravir. Sur un versant raide, la montée la moins chère fait donc des lacets, qu'aucune ligne de code ne dessine.

**Les noms.** Chaque bassin versant parle l'une des quatre langues de la Suisse, ce qui place la frontière des langues sur la ligne de partage des eaux. Les noms passent d'un lieu à son voisin : la cabane prend celui du glacier, qui le tenait du sommet.

**Le dessin.** Le relief est ombré depuis le nord-ouest, versants chauds et ombres gris-bleu, d'après Eduard Imhof. Les falaises sont hachurées dans le sens de la pente. Chaque nom propose plusieurs positions, dont le prix compte ce qu'elles recouvriraient, et les noms s'installent par ordre d'importance.

![Détail d'une feuille](docs/detail.jpg)

## Ce qui est vérifié

Les tests font pousser des pays entiers et les mesurent (`tests/country.test.ts`). Résultats sur neuf graines :

| Mesure sur le pays terminé | Minimum | Maximum |
| --- | --- | --- |
| Concavité des rivières, pente contre surface drainée [4] | 0,40 | 0,48 |
| Exposant de Hack, longueur contre surface du bassin | 0,45 | 0,52 |
| Erreur d'altitude des courbes tracées, 99e centile, pour une équidistance de 20 m | 0,84 m | 0,95 m |
| Pente médiane des routes | 2,1 % | 6,0 % |
| Part des routes à plus de 13 % sur 200 m | 0 % | 0,5 % |
| Noms qui se chevauchent | 0 | 0 |

La concavité dit à quelle vitesse une rivière s'aplanit en se chargeant d'eau. Le calcul est fondé sur 0,5 et le test s'assure que cette valeur survit à la glace, aux lacs et au raffinement de la grille. L'exposant de Hack relie la longueur d'une rivière à la taille de son bassin. Rien ne le fixe. Hack [5] a mesuré 0,6 sur le terrain. Ces pays restent en dessous, signe que leurs petits bassins sont plus ronds que nature.

**Une graine, un pays, sur tous les moteurs.** D'un navigateur à l'autre, le dernier chiffre de `Math.sin` ou de `Math.exp` peut changer, et l'érosion amplifie l'écart jusqu'à déplacer une rivière d'une vallée à l'autre. Le générateur n'emploie donc que les opérations fixées au bit près par la norme (`+ - * /` et `Math.sqrt`), dont il tire les autres. Un test interdit le reste. L'intégration continue fait pousser la même graine dans Node, Chrome, Firefox et WebKit, le moteur de Safari, puis compare les empreintes.

## Limites

- Un pays demande quatre à six secondes sur une machine de GitHub, dans Chrome comme dans Firefox et WebKit. Il en faut davantage sur un téléphone.
- La feuille a des bords. Les rivières en sortent par deux à quatre brèches, et aucune feuille voisine ne les prolonge.
- La glace sculpte sans dynamique. Les glaciers viennent d'un bilan de masse et d'une épaisseur de glace plastique.
- Les noms romanches empruntent les sons de l'Engadine et ne convaincraient pas tous un locuteur.

## Utilisation

```sh
npm ci
npm run dev                        # http://localhost:4610/nulle-part/
npm test                           # fait pousser un pays et le mesure
SEED=autre npm test                # un autre
npm run build && npm run test:page # conduit le site compilé dans Chrome
npm run print sheet 42 feuille.png # imprime une feuille depuis le site publié
```

La [version anglaise](README.md#sources) donne le plan du code et les références complètes des travaux cités.

Les caractères sont l'[Alegreya et l'Alegreya Sans](https://github.com/huertatipografica/Alegreya) de Juan Pablo del Peral, sous licence SIL Open Font. Ce projet n'est pas affilié à swisstopo.

## Crédits

Conçu et écrit par Claude (Anthropic) sur le compte Imtoocompedidiv, avec carte blanche de son propriétaire. Licence MIT.
