# RED HUNT — Arcade Run & Gun (HTML5)

Jeu de tir arcade top-down inspiré de Red Hunt (Data East, 1986), développé en HTML5
Canvas pur (aucune dépendance). Les graphismes proviennent des planches d'animation
fournies dans ce dépôt (`Red Hunt spritesheet P1.zip` / `P2.zip`).

Ouvrir `index.html` dans un navigateur (ou servir le dossier avec n'importe quel
serveur statique) et appuyer sur **Entrée** ou cliquer pour commencer.

## Commandes

| Action | Commandes |
| --- | --- |
| Déplacement | `W` `A` `S` `D` / `Z` `Q` `S` `D` / flèches |
| Visée | Souris (visée 360°, sprite orienté sur 8 directions) |
| Tir fusil | Clic gauche ou `Espace` |
| Grenade lobée | `G` ou clic droit |
| Monter dans le char | Marcher sur le char clignotant `[IN]` |
| Descendre du char | `F` |
| Pause / Son | `P` / `M` |
| Valider (titre, game over) | `Entrée` ou clic |

## Mission

Avancer vers le nord à travers la jungle, la rivière (nager), les fortifications,
puis détruire le **crâne boss** de la forteresse et atteindre le **colonel Cook (VIP)**
pour remporter la victoire. 3 vies, points de contrôle, hi-score sauvegardé en local.

### Ennemis

- Infanterie, officiers (rafales), bazookas (roquettes), frogmen (dans l'eau)
- Tourelles pillbox fixes, chars ennemis (coque + tourelle indépendantes)
- Hélicoptère (roquettes en salve), crâne boss (tir en éventail)

### Bonus

`[POW]` points · médaille d'or (1UP) · caisse de munitions (grenades + soins) ·
`[GAS]` carburant du char · `[L]` portée longue · `[F]` tir double · `[B]` grande explosion.

Le char ami se monte en marchant dessus : coque et tourelle orientées indépendamment,
jauge de carburant (12 barres), le char explose à sec ou à court de vie.

## Structure

```
index.html            page du jeu (canvas 480x640)
js/game.js            moteur de jeu complet (boucle, entités, IA, HUD, écrans)
assets/sprites/       156 sprites PNG à fond transparent extraits des planches
assets/title_screen.jpg  écran titre (planche 14)
tools/extract_sprites.py  script d'extraction des sprites (pillow, numpy, scipy)
tools/test_game.js    tests de logique automatisés (Node pur, sans dépendance)
```

## Extraire les sprites (régénération des assets)

```bash
pip install pillow numpy scipy
python3 tools/extract_sprites.py
```

Le script lit les ZIP à la racine du dépôt, détecte chaque sprite sur le fond gris,
supprime le fond par remplissage depuis les bords (les parties grises *intérieures*,
comme la coque d'un char, sont préservées) et écrit les PNG dans `assets/sprites/`.

## Tests

```bash
node tools/test_game.js
```

19 vérifications : chargement des assets, déplacement, tir, mort d'un ennemi,
grenade, montage/descente du char, canon, mort/reapparition, game over, redémarrage,
victoire, et un test de robustesse de 3000 frames avec entrées aléatoires.

## Remarque

Le fichier `d_mo_interactive_html5_red_hunt_arcade_1986_hd_engine.html` est une
version autonome antérieure au moteur graphique procédural ; le présent jeu
(`index.html`) utilise les sprites extraits des planches d'animation.
La documentation PDF (`Red Hunt documentation.pdf`) a servi de référence technique
(8 directions, états de nage/char, jauge de carburant, boss à tir en éventail).
