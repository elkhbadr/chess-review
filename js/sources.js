// Public games from Chess.com and Lichess.
export const MODES = {
  chesscom: ['rapid', 'blitz', 'bullet', 'daily'],
  lichess: ['rapid', 'blitz', 'bullet', 'classical', 'correspondence'],
};

async function get(url, options) {
  const r = await fetch(url, options);
  if (r.status === 404) throw new Error('Username not found.');
  if (r.status === 429) throw new Error('Too many requests, try again in a minute.');
  if (!r.ok) throw new Error(`Error ${r.status}`);
  return r;
}

export async function chesscom(user, mode, max) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}`;
  const { archives } = await (await get(`${base}/games/archives`)).json();
  const games = [];
  // Newest month first; stop after 36 months so a rarely played mode doesn't loop forever.
  for (let i = archives.length - 1; i >= Math.max(0, archives.length - 36) && games.length < max; i--) {
    const month = await (await get(archives[i])).json();
    games.push(...month.games
      .filter((g) => g.rules === 'chess' && g.pgn && (!mode || g.time_class === mode))
      .reverse());
  }
  return games.slice(0, max).map((g) => ({ pgn: g.pgn, mode: g.time_class, date: new Date(g.end_time * 1000) }));
}

export async function lichess(user, mode, max) {
  const params = new URLSearchParams({ max, pgnInJson: true, clocks: true });
  if (mode) params.set('perfType', mode === 'bullet' ? 'ultraBullet,bullet' : mode);
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(user)}?${params}`;
  const text = await (await get(url, { headers: { Accept: 'application/x-ndjson' } })).text();
  return text.trim().split('\n').filter(Boolean).map(JSON.parse)
    .filter((g) => ['standard', 'fromPosition'].includes(g.variant))
    .map((g) => ({ pgn: g.pgn, mode: g.speed, date: new Date(g.createdAt) }));
}
