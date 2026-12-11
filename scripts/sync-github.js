const fs = require('fs');
const path = require('path');
const { lolToPoints, valToPoints, computePlayerMetrics } = require('../src/ranks');
const { createSeedData } = require('../src/seedData');
const { OPGG_MCP_ENDPOINT, syncPlayerFromOpgg } = require('../src/opggClient');

const DATA_PATH = path.join(__dirname, '..', 'data', 'challenge.json');
const PUBLIC_DATA_PATH = path.join(__dirname, '..', 'public', 'data', 'challenge.json');

function loadDb() {
  if (fs.existsSync(DATA_PATH)) {
    return JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  }
  return createSeedData();
}

function saveDb(db) {
  fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
  fs.mkdirSync(path.dirname(PUBLIC_DATA_PATH), { recursive: true });
  const serialized = JSON.stringify(db, null, 2) + '\n';
  fs.writeFileSync(DATA_PATH, serialized, 'utf8');
  fs.writeFileSync(PUBLIC_DATA_PATH, serialized, 'utf8');
}

function buildInitialHistoryFromOpgg(db, perPlayerHist) {
  const startDate = db.challenge.startDate || new Date().toISOString().slice(0, 10);
  const startIso = `${startDate}T12:00:00.000Z`;
  const nowIso = new Date().toISOString();

  // Collect all real milestone dates (YYYY-MM-DD) from OP.GG lp_histories & Valorant matches
  const dateSet = new Set([startDate]);
  for (const pid of Object.keys(perPlayerHist)) {
    for (const pt of perPlayerHist[pid].lol || []) {
      const d = pt.timestamp.slice(0, 10);
      if (d >= startDate) dateSet.add(d);
    }
    for (const pt of perPlayerHist[pid].val || []) {
      const d = pt.timestamp.slice(0, 10);
      if (d >= startDate) dateSet.add(d);
    }
  }
  const todayStr = nowIso.slice(0, 10);
  dateSet.add(todayStr);

  const sortedDates = [...dateSet].sort();
  const points = [];

  for (let i = 0; i < sortedDates.length; i++) {
    const day = sortedDates[i];
    const endOfDayMs = new Date(`${day}T23:59:59.999Z`).getTime();
    const isStart = i === 0;
    const isToday = day === todayStr;

    const snapshots = {};
    for (const p of db.players) {
      if (isStart) {
        snapshots[p.id] = { lolDelta: 0, valDelta: 0 };
        continue;
      }
      if (isToday) {
        const m = computePlayerMetrics(p, db.challenge.scoringMode);
        snapshots[p.id] = { lolDelta: m.lolDelta, valDelta: m.valDelta };
        continue;
      }

      const initLolPts = lolToPoints(p.lol?.initial);
      const initValPts = valToPoints(p.val?.initial);

      const lolPtsUpToDay = (perPlayerHist[p.id]?.lol || []).filter(
        (h) => new Date(h.timestamp).getTime() <= endOfDayMs
      );
      const valPtsUpToDay = (perPlayerHist[p.id]?.val || []).filter(
        (h) => new Date(h.timestamp).getTime() <= endOfDayMs
      );

      let lolDelta = 0;
      if (initLolPts !== null && lolPtsUpToDay.length > 0) {
        const cur = lolToPoints(lolPtsUpToDay[lolPtsUpToDay.length - 1].rank);
        if (cur !== null) lolDelta = cur - initLolPts;
      }

      let valDelta = 0;
      if (initValPts !== null && valPtsUpToDay.length > 0) {
        const cur = valToPoints(valPtsUpToDay[valPtsUpToDay.length - 1].rank);
        if (cur !== null) valDelta = cur - initValPts;
      }

      snapshots[p.id] = { lolDelta, valDelta };
    }

    const dt = new Date(`${day}T12:00:00.000Z`);
    const label = isStart
      ? `Inicio (${dt.toLocaleDateString('es-CO', { day: '2-digit', month: 'short' })})`
      : isToday
        ? 'Hoy'
        : dt.toLocaleDateString('es-CO', { day: '2-digit', month: 'short' });

    points.push({
      timestamp: isStart ? startIso : isToday ? nowIso : dt.toISOString(),
      label,
      snapshots
    });
  }

  return points;
}

async function main() {
  const db = loadDb();
  const attemptAt = new Date().toISOString();
  db.syncStatus = {
    source: 'OP.GG MCP',
    endpoint: OPGG_MCP_ENDPOINT,
    lastAttemptAt: attemptAt,
    lastSuccessAt: db.syncStatus?.lastSuccessAt || db.lastGlobalSyncAt || null,
    error: null
  };

  const existingMatchIds = new Set((db.matches || []).map((m) => m.id));
  let anyUpdated = false;
  const errors = [];
  const perPlayerHist = {};

  for (const player of db.players) {
    const prevMetrics = computePlayerMetrics(player, db.challenge.scoringMode);
    const outcome = await syncPlayerFromOpgg(player, { startDate: db.challenge.startDate });
    const nextMetrics = computePlayerMetrics(player, db.challenge.scoringMode);

    perPlayerHist[player.id] = {
      lol: outcome.lolHistoryPoints || [],
      val: outcome.valHistoryPoints || []
    };

    if (outcome.ok) {
      anyUpdated = true;
      console.log(`✓ OP.GG MCP sincronizado: ${player.name} (${player.riotId})`);
    } else {
      const errMsg = outcome.error || (outcome.warnings && outcome.warnings[0]) || 'sin cambios';
      errors.push(`${player.name}: ${errMsg}`);
      console.warn(`⚠ No se pudo sincronizar ${player.name}: ${errMsg}`);
    }

    if (Array.isArray(outcome.warnings) && outcome.warnings.length > 0) {
      outcome.warnings.forEach((w) => console.log(`  ℹ ${w}`));
    }

    if (Array.isArray(outcome.discoveredMatches)) {
      const newLol = outcome.discoveredMatches.filter((m) => m.game === 'lol' && !existingMatchIds.has(m.id));
      const newVal = outcome.discoveredMatches.filter((m) => m.game === 'val' && !existingMatchIds.has(m.id));

      const lolDiff = nextMetrics.lolDelta - prevMetrics.lolDelta;
      const valDiff = nextMetrics.valDelta - prevMetrics.valDelta;
      if (newLol.length === 1 && lolDiff !== 0) {
        newLol[0].delta = lolDiff;
      }
      if (newVal.length === 1 && valDiff !== 0) {
        newVal[0].delta = valDiff;
      }

      for (const m of [...newLol, ...newVal]) {
        db.matches.push(m);
        existingMatchIds.add(m.id);
      }
    }
  }

  db.matches = (db.matches || []).filter((m) => m.source !== 'demo');
  db.challenge.isDemoData = false;

  if (anyUpdated) {
    const syncedAt = new Date().toISOString();
    db.lastGlobalSyncAt = syncedAt;
    db.syncStatus.lastSuccessAt = syncedAt;
    db.syncStatus.error = null;

    if (!Array.isArray(db.history) || db.history.length <= 1) {
      db.history = buildInitialHistoryFromOpgg(db, perPlayerHist);
    } else {
      const snapshots = {};
      for (const p of db.players) {
        const m = computePlayerMetrics(p, db.challenge.scoringMode);
        snapshots[p.id] = { lolDelta: m.lolDelta, valDelta: m.valDelta };
      }
      const lastPoint = db.history[db.history.length - 1];
      const changed =
        !lastPoint ||
        db.players.some((p) => {
          const prev = lastPoint.snapshots?.[p.id];
          const cur = snapshots[p.id];
          return !prev || prev.lolDelta !== cur.lolDelta || prev.valDelta !== cur.valDelta;
        });

      if (changed) {
        const now = new Date();
        db.history.push({
          timestamp: now.toISOString(),
          label: now.toLocaleDateString('es-CO', { day: '2-digit', month: 'short' }),
          snapshots
        });
        if (db.history.length > 45) {
          db.history = [db.history[0], ...db.history.slice(-44)];
        }
      }
    }
  } else if (errors.length > 0) {
    db.syncStatus.error = errors.join(' · ');
  }

  saveDb(db);
}

main().catch((err) => {
  console.error('Error en sync-github (OP.GG MCP):', err);
  process.exit(1);
});
