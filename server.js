const fs = require('fs');
const path = require('path');
const express = require('express');
const dotenv = require('dotenv');

// Load .env and optional .env.local (for UI-saved API keys)
dotenv.config({ path: path.join(__dirname, '.env') });
dotenv.config({ path: path.join(__dirname, '.env.local'), override: true });

const {
  LOL_TIERS,
  LOL_DIVISIONS,
  LOL_TIER_LABELS,
  VAL_TIERS,
  VAL_DIVISIONS,
  VAL_TIER_LABELS,
  lolToPoints,
  valToPoints,
  computePlayerMetrics
} = require('./src/ranks');
const { createSeedData } = require('./src/seedData');
const { verifyRiotApiKey, syncPlayerFromApis } = require('./src/riotClient');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_PATH = path.join(__dirname, 'data', 'challenge.json');
const ENV_LOCAL_PATH = path.join(__dirname, '.env.local');

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function getApiKeys() {
  return {
    riotApiKey: (process.env.RIOT_API_KEY || '').trim(),
    henrikApiKey: (process.env.HENRIK_API_KEY || '').trim(),
    riotKeyUpdatedAt: (process.env.RIOT_KEY_UPDATED_AT || '').trim() || null
  };
}

function maskKey(key) {
  if (!key) return null;
  if (key.length <= 10) return '••••••••';
  return `${key.slice(0, 6)}••••••${key.slice(-4)}`;
}

function loadDatabase() {
  try {
    if (fs.existsSync(DATA_PATH)) {
      const raw = fs.readFileSync(DATA_PATH, 'utf8');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('Error reading challenge.json, regenerating seed:', err.message);
  }
  const seeded = createSeedData();
  saveDatabase(seeded);
  return seeded;
}

function saveDatabase(db) {
  fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
  fs.writeFileSync(DATA_PATH, JSON.stringify(db, null, 2), 'utf8');
}

let db = loadDatabase();
let syncInProgress = false;

function recordHistorySnapshot(labelOverride = null) {
  const snapshots = {};
  for (const p of db.players) {
    const m = computePlayerMetrics(p, db.challenge.scoringMode);
    snapshots[p.id] = {
      lolDelta: m.lolDelta,
      valDelta: m.valDelta
    };
  }

  const lastPoint = db.history[db.history.length - 1];
  const changed =
    !lastPoint ||
    db.players.some((p) => {
      const prev = lastPoint.snapshots?.[p.id];
      const cur = snapshots[p.id];
      return !prev || prev.lolDelta !== cur.lolDelta || prev.valDelta !== cur.valDelta;
    });

  if (changed || labelOverride) {
    const now = new Date();
    const label =
      labelOverride ||
      now.toLocaleTimeString('es-CO', {
        hour: '2-digit',
        minute: '2-digit'
      });
    db.history.push({
      timestamp: now.toISOString(),
      label,
      snapshots
    });
    if (db.history.length > 40) {
      db.history = [db.history[0], ...db.history.slice(-39)];
    }
  }
}

function buildStatePayload() {
  const { riotApiKey, henrikApiKey, riotKeyUpdatedAt } = getApiKeys();
  const scoringMode = db.challenge.scoringMode || 'combined';
  const riotKeyExpiresAt = riotKeyUpdatedAt
    ? new Date(new Date(riotKeyUpdatedAt).getTime() + 24 * 60 * 60 * 1000).toISOString()
    : null;

  const enrichedPlayers = db.players.map((p) => ({
    ...p,
    metrics: computePlayerMetrics(p, scoringMode)
  }));

  const generalLeaderboard = [...enrichedPlayers].sort(
    (a, b) =>
      b.metrics.totalClimb - a.metrics.totalClimb ||
      b.metrics.totalWinrate - a.metrics.totalWinrate
  );

  const lolLeaderboard = enrichedPlayers
    .filter((p) => p.metrics.playsLol)
    .sort(
      (a, b) =>
        b.metrics.lolDelta - a.metrics.lolDelta ||
        (b.metrics.lolCurrentPts || 0) - (a.metrics.lolCurrentPts || 0)
    );

  const valLeaderboard = enrichedPlayers
    .filter((p) => p.metrics.playsVal)
    .sort(
      (a, b) =>
        b.metrics.valDelta - a.metrics.valDelta ||
        (b.metrics.valCurrentPts || 0) - (a.metrics.valCurrentPts || 0)
    );

  const sortedMatches = [...(db.matches || [])]
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .slice(0, 24);

  return {
    challenge: db.challenge,
    players: enrichedPlayers,
    leaderboards: {
      general: generalLeaderboard.map((p) => p.id),
      lol: lolLeaderboard.map((p) => p.id),
      val: valLeaderboard.map((p) => p.id)
    },
    history: db.history,
    matches: sortedMatches,
    lastGlobalSyncAt: db.lastGlobalSyncAt,
    apiStatus: {
      hasRiotKey: Boolean(riotApiKey),
      maskedRiotKey: maskKey(riotApiKey),
      riotKeyUpdatedAt,
      riotKeyExpiresAt,
      hasHenrikKey: Boolean(henrikApiKey),
      maskedHenrikKey: maskKey(henrikApiKey),
      syncInProgress,
      autoSyncMinutes: db.challenge.autoSyncMinutes || 5
    },
    catalog: {
      lolTiers: LOL_TIERS,
      lolDivisions: LOL_DIVISIONS,
      lolTierLabels: LOL_TIER_LABELS,
      valTiers: VAL_TIERS,
      valDivisions: VAL_DIVISIONS,
      valTierLabels: VAL_TIER_LABELS
    }
  };
}

app.get('/api/state', (_req, res) => {
  res.json(buildStatePayload());
});

app.put('/api/challenge', (req, res) => {
  const { name, subtitle, startDate, endDate, scoringMode, prizePool, autoSyncMinutes } = req.body || {};
  if (typeof name === 'string' && name.trim()) db.challenge.name = name.trim();
  if (typeof subtitle === 'string') db.challenge.subtitle = subtitle.trim();
  if (typeof startDate === 'string' && startDate) db.challenge.startDate = startDate;
  if (typeof endDate === 'string' && endDate) db.challenge.endDate = endDate;
  if (scoringMode === 'combined' || scoringMode === 'best_game') {
    db.challenge.scoringMode = scoringMode;
  }
  if (typeof prizePool === 'string') db.challenge.prizePool = prizePool.trim();
  if (Number.isFinite(Number(autoSyncMinutes))) {
    db.challenge.autoSyncMinutes = Math.max(1, Math.min(60, Number(autoSyncMinutes)));
  }
  saveDatabase(db);
  res.json({ ok: true, state: buildStatePayload() });
});

app.put('/api/players/:id', (req, res) => {
  const player = db.players.find((p) => p.id === req.params.id);
  if (!player) {
    return res.status(404).json({ ok: false, error: 'Jugador no encontrado.' });
  }

  const body = req.body || {};
  if (typeof body.name === 'string' && body.name.trim()) player.name = body.name.trim();
  if (typeof body.riotId === 'string' && body.riotId.trim()) {
    if (player.riotId !== body.riotId.trim()) {
      player.puuid = null; // Force fresh PUUID lookup if Riot ID changed
    }
    player.riotId = body.riotId.trim();
  }
  if (typeof body.roleTag === 'string') player.roleTag = body.roleTag.trim();
  if (typeof body.avatar === 'string' && body.avatar.trim()) player.avatar = body.avatar.trim();
  if (typeof body.color === 'string' && body.color.trim()) player.color = body.color.trim();
  if (['both', 'lol', 'val'].includes(body.gamesMode)) player.gamesMode = body.gamesMode;
  if (typeof body.lolPlatform === 'string') player.lolPlatform = body.lolPlatform.toLowerCase();
  if (typeof body.valRegion === 'string') player.valRegion = body.valRegion.toLowerCase();

  if (body.lol) {
    if (body.lol.initial) player.lol.initial = { ...player.lol.initial, ...body.lol.initial };
    if (body.lol.current) player.lol.current = { ...player.lol.current, ...body.lol.current };
    if (typeof body.lol.wins === 'number') player.lol.wins = Math.max(0, body.lol.wins);
    if (typeof body.lol.losses === 'number') player.lol.losses = Math.max(0, body.lol.losses);
    if (typeof body.lol.mainChamp === 'string') player.lol.mainChamp = body.lol.mainChamp.trim();

    const curPts = lolToPoints(player.lol.current);
    const peakPts = lolToPoints(player.lol.peak);
    if (curPts !== null && (peakPts === null || curPts > peakPts)) {
      player.lol.peak = { ...player.lol.current };
    }
  }

  if (body.val) {
    if (body.val.initial) player.val.initial = { ...player.val.initial, ...body.val.initial };
    if (body.val.current) player.val.current = { ...player.val.current, ...body.val.current };
    if (typeof body.val.wins === 'number') player.val.wins = Math.max(0, body.val.wins);
    if (typeof body.val.losses === 'number') player.val.losses = Math.max(0, body.val.losses);
    if (typeof body.val.mainAgent === 'string') player.val.mainAgent = body.val.mainAgent.trim();

    const curPts = valToPoints(player.val.current);
    const peakPts = valToPoints(player.val.peak);
    if (curPts !== null && (peakPts === null || curPts > peakPts)) {
      player.val.peak = { ...player.val.current };
    }
  }

  recordHistorySnapshot();
  saveDatabase(db);
  res.json({ ok: true, state: buildStatePayload() });
});

app.post('/api/players/:id/lock-baseline', (req, res) => {
  const player = db.players.find((p) => p.id === req.params.id);
  if (!player) {
    return res.status(404).json({ ok: false, error: 'Jugador no encontrado.' });
  }
  player.lol.initial = { ...player.lol.current };
  player.lol.peak = { ...player.lol.current };
  player.val.initial = { ...player.val.current };
  player.val.peak = { ...player.val.current };
  recordHistorySnapshot();
  saveDatabase(db);
  res.json({ ok: true, state: buildStatePayload() });
});

app.post('/api/reset-history', (_req, res) => {
  for (const p of db.players) {
    p.lol.initial = { ...p.lol.current };
    p.lol.peak = { ...p.lol.current };
    p.val.initial = { ...p.val.current };
    p.val.peak = { ...p.val.current };
    p.streak = 0;
  }
  const zeroSnapshots = {};
  for (const p of db.players) {
    zeroSnapshots[p.id] = { lolDelta: 0, valDelta: 0 };
  }
  db.history = [
    {
      timestamp: new Date().toISOString(),
      label: 'Inicio',
      snapshots: zeroSnapshots
    }
  ];
  db.matches = db.matches.filter((m) => m.source !== 'demo');
  db.challenge.isDemoData = false;
  db.challenge.startDate = new Date().toISOString().slice(0, 10);
  saveDatabase(db);
  res.json({ ok: true, state: buildStatePayload() });
});

app.post('/api/matches/manual', (req, res) => {
  const { playerId, game, character, win, kda, delta, detail, newRank } = req.body || {};
  const player = db.players.find((p) => p.id === playerId);
  if (!player) {
    return res.status(404).json({ ok: false, error: 'Jugador no encontrado.' });
  }
  if (!['lol', 'val'].includes(game)) {
    return res.status(400).json({ ok: false, error: 'Juego inválido.' });
  }

  const isWin = Boolean(win);
  const numericDelta = Number(delta || (isWin ? 20 : -18));

  if (game === 'lol') {
    if (isWin) player.lol.wins = Number(player.lol.wins || 0) + 1;
    else player.lol.losses = Number(player.lol.losses || 0) + 1;
    if (character) player.lol.mainChamp = character;
    if (newRank && newRank.tier) {
      player.lol.current = {
        tier: newRank.tier,
        division: newRank.division || 'IV',
        lp: Number(newRank.lp || 0)
      };
    }
    const curPts = lolToPoints(player.lol.current);
    const peakPts = lolToPoints(player.lol.peak);
    if (curPts !== null && (peakPts === null || curPts > peakPts)) {
      player.lol.peak = { ...player.lol.current };
    }
  } else {
    if (isWin) player.val.wins = Number(player.val.wins || 0) + 1;
    else player.val.losses = Number(player.val.losses || 0) + 1;
    if (character) player.val.mainAgent = character;
    if (newRank && newRank.tier) {
      player.val.current = {
        tier: newRank.tier,
        division: Number(newRank.division || 1),
        rr: Number(newRank.rr || 0)
      };
    }
    const curPts = valToPoints(player.val.current);
    const peakPts = valToPoints(player.val.peak);
    if (curPts !== null && (peakPts === null || curPts > peakPts)) {
      player.val.peak = { ...player.val.current };
    }
  }

  if (isWin) {
    player.streak = player.streak >= 0 ? player.streak + 1 : 1;
  } else {
    player.streak = player.streak <= 0 ? player.streak - 1 : -1;
  }

  db.matches.unshift({
    id: `manual_${Date.now()}`,
    playerId: player.id,
    game,
    character: character || (game === 'lol' ? player.lol.mainChamp : player.val.mainAgent) || 'Partida',
    win: isWin,
    kda: kda || '-',
    delta: numericDelta,
    detail: detail || (game === 'lol' ? 'SoloQ' : 'Competitivo'),
    timestamp: new Date().toISOString(),
    source: 'manual'
  });

  recordHistorySnapshot();
  saveDatabase(db);
  res.json({ ok: true, state: buildStatePayload() });
});

app.post('/api/settings/keys', async (req, res) => {
  const { riotApiKey, henrikApiKey, syncNow } = req.body || {};
  const current = getApiKeys();

  const nextRiot =
    typeof riotApiKey === 'string' ? riotApiKey.trim() : current.riotApiKey;
  const nextHenrik =
    typeof henrikApiKey === 'string' ? henrikApiKey.trim() : current.henrikApiKey;

  let verificationMessage = 'Configuración guardada.';
  let nextUpdatedAt = current.riotKeyUpdatedAt;

  if (typeof riotApiKey === 'string' && riotApiKey.trim()) {
    const check = await verifyRiotApiKey(nextRiot);
    if (!check.valid) {
      return res.status(400).json({
        ok: false,
        error: check.error
      });
    }
    nextUpdatedAt = new Date().toISOString();
    verificationMessage = 'Riot API Key del día verificada y activada por 24 horas.';
  }

  process.env.RIOT_API_KEY = nextRiot;
  process.env.HENRIK_API_KEY = nextHenrik;
  if (nextUpdatedAt) process.env.RIOT_KEY_UPDATED_AT = nextUpdatedAt;

  const lines = [];
  if (nextRiot) lines.push(`RIOT_API_KEY=${nextRiot}`);
  if (nextHenrik) lines.push(`HENRIK_API_KEY=${nextHenrik}`);
  if (nextUpdatedAt) lines.push(`RIOT_KEY_UPDATED_AT=${nextUpdatedAt}`);
  fs.writeFileSync(ENV_LOCAL_PATH, lines.join('\n') + '\n', { mode: 0o600 });

  let syncSummary = null;
  if (syncNow && (nextRiot || nextHenrik)) {
    syncSummary = await runSync(null);
  }

  res.json({
    ok: true,
    message: verificationMessage,
    syncSummary,
    state: buildStatePayload()
  });
});

async function runSync(targetPlayerId = null) {
  const keys = getApiKeys();
  if (!keys.riotApiKey && !keys.henrikApiKey) {
    return {
      ok: false,
      error:
        'Aún no hay una Riot API Key configurada. Abre "Configurar Reto y API" para conectar tu clave RGAPI de developer.riotgames.com.'
    };
  }

  if (syncInProgress) {
    return { ok: false, error: 'Ya hay una sincronización en curso.' };
  }

  syncInProgress = true;
  const results = [];
  try {
    const targets = targetPlayerId
      ? db.players.filter((p) => p.id === targetPlayerId)
      : db.players;

    const existingMatchIds = new Set((db.matches || []).map((m) => m.id));

    for (const player of targets) {
      const prevMetrics = computePlayerMetrics(player, db.challenge.scoringMode);
      const outcome = await syncPlayerFromApis(player, keys);
      const nextMetrics = computePlayerMetrics(player, db.challenge.scoringMode);

      if (!outcome.ok && outcome.error) {
        player.syncError = outcome.error;
      }

      if (Array.isArray(outcome.discoveredMatches)) {
        // Attach LP/RR delta to the newest match if rank changed during this sync
        const lolDiff = nextMetrics.lolDelta - prevMetrics.lolDelta;
        const valDiff = nextMetrics.valDelta - prevMetrics.valDelta;

        outcome.discoveredMatches.forEach((m, idx) => {
          if (!existingMatchIds.has(m.id)) {
            if (idx === 0 && m.game === 'lol' && lolDiff !== 0) m.delta = lolDiff;
            if (idx === 0 && m.game === 'val' && valDiff !== 0) m.delta = valDiff;
            db.matches.push(m);
            existingMatchIds.add(m.id);
          }
        });
      }

      results.push({
        playerId: player.id,
        name: player.name,
        riotId: player.riotId,
        ...outcome
      });
    }

    if (results.some((r) => r.ok)) {
      // Remove demo matches once real API matches arrive
      if (db.matches.some((m) => m.source === 'riot_api' || m.source === 'valorant_api')) {
        db.matches = db.matches.filter((m) => m.source !== 'demo');
      }
      db.lastGlobalSyncAt = new Date().toISOString();
      recordHistorySnapshot();
      saveDatabase(db);
    } else {
      saveDatabase(db);
    }

    return {
      ok: results.some((r) => r.ok),
      results
    };
  } finally {
    syncInProgress = false;
  }
}

app.post('/api/sync', async (_req, res) => {
  const summary = await runSync(null);
  const status = summary.ok ? 200 : 400;
  res.status(status).json({
    ...summary,
    state: buildStatePayload()
  });
});

app.post('/api/sync/:playerId', async (req, res) => {
  const summary = await runSync(req.params.playerId);
  const status = summary.ok ? 200 : 400;
  res.status(status).json({
    ...summary,
    state: buildStatePayload()
  });
});

// Background automatic polling every minute (checks against autoSyncMinutes)
setInterval(async () => {
  const { riotApiKey, henrikApiKey } = getApiKeys();
  if (!riotApiKey && !henrikApiKey) return;
  if (syncInProgress) return;

  const intervalMs = (db.challenge.autoSyncMinutes || 5) * 60 * 1000;
  const lastSyncMs = db.lastGlobalSyncAt ? new Date(db.lastGlobalSyncAt).getTime() : 0;
  if (Date.now() - lastSyncMs >= intervalMs) {
    try {
      await runSync(null);
    } catch (err) {
      console.error('Auto-sync error:', err.message);
    }
  }
}, 60 * 1000);

app.listen(PORT, () => {
  console.log(`InfanteChallenge running on http://localhost:${PORT}`);
});
