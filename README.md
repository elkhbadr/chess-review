# Revue de partie

Analyse de parties d'échecs façon « Game Review », illimitée : Stockfish tourne
dans le navigateur, il n'y a aucun serveur.

## Lancer en local
    python3 -m http.server 8000
Puis ouvrir http://localhost:8000 (ouvrir `index.html` en double-clic ne marche pas).

## Mettre en ligne
Site 100 % statique : GitHub Pages, Netlify, Cloudflare Pages ou Vercel, sans build.

## Fonctions
- Import Chess.com / Lichess par pseudo, PGN collé ou fichier `.pgn`
- Classification des coups, précision, courbe d'évaluation, nom de l'ouverture
- Variantes : joue un coup sur l'échiquier, le moteur analyse en direct
- Raccourcis : ← → (coups), ↑ ↓ (début/fin), f (retourner)

## Où modifier
- `js/review.js` : seuils de classification et calcul de précision
- `js/engine.js` : options Stockfish
- `js/app.js` : interface

## Limites
Les seuils sont les nôtres : les notes diffèrent de celles de Chess.com.
Pas de Chess960 ni de variantes. La promotion manuelle donne toujours une dame.

Licence GPL-3.0 (Stockfish, chessground).
