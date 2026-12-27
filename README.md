# Game Review

Unlimited "Game Review"-style chess analysis. Stockfish runs in the browser; there is no server.

## Deploy
100% static, no build step: GitHub Pages, Netlify, Cloudflare Pages or Vercel.
Local run: `python3 -m http.server 8000`, then open http://localhost:8000.

## Features
- Chess.com / Lichess import by username, filtered by game mode; PGN paste or file
- Move classification, accuracy, evaluation graph, opening name
- Clocks and time spent on each move (when the PGN contains clock data)
- Variations: play a move on the board and the engine analyzes it live
- Shortcuts: left/right (moves), up/down (start/end), f (flip)

## Engine
Lite (2 MB) or Full (99 MB, stronger), both single-threaded. Top 3 moves are shown.
The estimated Elo is a rough heuristic (centipawn loss, blended with the player's rating).

## Code
- `js/review.js`: classification thresholds and accuracy
- `js/clock.js`: clock parsing
- `js/sources.js`: Chess.com and Lichess APIs
- `js/engine.js`: Stockfish options
- `js/app.js`: interface

## Limits
Thresholds are our own, so ratings differ from Chess.com's. No Chess960 or variants.
Manual promotion always picks a queen. Daily games show no time per move.

GPL-3.0 (Stockfish, chessground).
