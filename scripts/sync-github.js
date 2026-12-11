const fs = require('fs');
const path = require('path');
const { computePlayerMetrics } = require('../src/ranks');
const { createSeedData } = require('../src/seedData');
const { syncPlayerFromApis } = require('../src/riotClient');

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

async function main() {
  const db = loadDb();
  const riotApiKey = (process.env.RIOT_API_KEY || '').trim();
  const henrikApiKey = (process.env.HENRIK_API_KEY || '').trim();

  if (!riotApiKey && !henrikApiKey) {
    console.log('Sin RIOT_API_KEY ni HENRIK_API_KEY en el entorno: exportando public/data/challenge.json actual.');
    saveDb(db);
    return;
  }

  const existingMatchIds = new Set((db.matches || []).map((m) => m.id));
  let anyUpdated = false;

  for (const player of db.players) {
    const prevMetrics = computePlayerMetrics(player, db.challenge.scoringMode);
    const outcome = await syncPlayerFromApis(player, { riotApiKey, henrikApiKey });
    const nextMetrics = computePlayerMetrics(player, db.challenge.scoringMode);

    if (outcome.ok) {
      anyUpdated = true;
      console.log(`✓ Sincronizado ${player.name} (${player.riotId})`);
    } else {
      console.warn(`⚠ No se pudo sincronizar ${player.name}: ${outcome.error || 'sin cambios'}`);
    }

    if (Array.isArray(outcome.discoveredMatches)) {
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
  }

  if (anyUpdated) {
    db.challenge.isDemoData = false;
    if (db.matches.some((m) => m.source === 'riot_api' || m.source === 'valorant_api')) {
      db.matches = db.matches.filter((m) => m.source !== 'demo');
    }
    db.lastGlobalSyncAt = new Date().toISOString();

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

  saveDb(db);
}

main().catch((err) => {
  console.error('Error en sync-github:', err);
  process.exit(1);
});
