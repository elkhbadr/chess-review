// Récupération des parties publiques Chess.com et Lichess.
async function get(url, options) {
  const r = await fetch(url, options);
  if (r.status === 404) throw new Error('Pseudo introuvable.');
  if (r.status === 429) throw new Error('Trop de requêtes, réessaie dans une minute.');
  if (!r.ok) throw new Error(`Erreur ${r.status}`);
  return r;
}

export async function chessCom(user, max = 30) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}`;
  const { archives } = await (await get(`${base}/games/archives`)).json();
  const games = [];
  for (let i = archives.length - 1; i >= 0 && games.length < max; i--) {
    const month = await (await get(archives[i])).json();
    games.push(...month.games.filter((g) => g.rules === 'chess' && g.pgn).reverse());
  }
  return games.slice(0, max).map((g) => ({ pgn: g.pgn, type: g.time_class, date: new Date(g.end_time * 1000) }));
}

export async function lichess(user, max = 30) {
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${max}&pgnInJson=true`;
  const text = await (await get(url, { headers: { Accept: 'application/x-ndjson' } })).text();
  return text.trim().split('\n').filter(Boolean).map(JSON.parse)
    .filter((g) => ['standard', 'fromPosition'].includes(g.variant))
    .map((g) => ({ pgn: g.pgn, type: g.speed, date: new Date(g.createdAt) }));
}
