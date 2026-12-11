const { lolToPoints, valToPoints } = require('./ranks');

const OPGG_MCP_ENDPOINT = 'https://mcp-api.op.gg/mcp';
const CLIENT_APP = 'InfanteChallenge/1.0';

const PLATFORM_TO_OPGG_REGION = {
  la1: 'LAN',
  la2: 'LAS',
  na1: 'NA',
  br1: 'BR',
  euw1: 'EUW',
  eune1: 'EUNE',
  tr1: 'TR',
  ru: 'RU',
  kr: 'KR',
  jp1: 'JP',
  oc1: 'OCE',
  sg2: 'SG',
  tw2: 'TW',
  vn2: 'VN'
};

const NUM_TO_LOL_DIV = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  I: 'I',
  II: 'II',
  III: 'III',
  IV: 'IV'
};

// Valorant competitiveTier / tierId mapping (3 = Iron 1 ... 27 = Radiant)
const VAL_TIER_ID_MAP = {
  3: { tier: 'IRON', division: 1 },
  4: { tier: 'IRON', division: 2 },
  5: { tier: 'IRON', division: 3 },
  6: { tier: 'BRONZE', division: 1 },
  7: { tier: 'BRONZE', division: 2 },
  8: { tier: 'BRONZE', division: 3 },
  9: { tier: 'SILVER', division: 1 },
  10: { tier: 'SILVER', division: 2 },
  11: { tier: 'SILVER', division: 3 },
  12: { tier: 'GOLD', division: 1 },
  13: { tier: 'GOLD', division: 2 },
  14: { tier: 'GOLD', division: 3 },
  15: { tier: 'PLATINUM', division: 1 },
  16: { tier: 'PLATINUM', division: 2 },
  17: { tier: 'PLATINUM', division: 3 },
  18: { tier: 'DIAMOND', division: 1 },
  19: { tier: 'DIAMOND', division: 2 },
  20: { tier: 'DIAMOND', division: 3 },
  21: { tier: 'ASCENDANT', division: 1 },
  22: { tier: 'ASCENDANT', division: 2 },
  23: { tier: 'ASCENDANT', division: 3 },
  24: { tier: 'IMMORTAL', division: 1 },
  25: { tier: 'IMMORTAL', division: 2 },
  26: { tier: 'IMMORTAL', division: 3 },
  27: { tier: 'RADIANT', division: 1 }
};

let rpcCounter = 0;
let valAgentsCache = null;
let valMapsCache = null;

function parseRiotId(riotId) {
  if (!riotId || typeof riotId !== 'string' || !riotId.includes('#')) {
    return null;
  }
  const hashIdx = riotId.lastIndexOf('#');
  const gameName = riotId.slice(0, hashIdx).trim();
  const tagLine = riotId.slice(hashIdx + 1).trim();
  if (!gameName || !tagLine) return null;
  return { gameName, tagLine };
}

/**
 * Parses OP.GG MCP compact class-tuple text format into plain JS values.
 * Example input:
 *   class Foo: a,b
 *   Foo("hello", [1, 2])
 */
function parseOpggText(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Try plain JSON first
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // fall through to class-tuple parser
    }
  }

  const schemas = {};
  const lines = trimmed.split('\n');
  let exprStartIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      exprStartIdx = i + 1;
      continue;
    }
    const m = line.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
    if (m) {
      schemas[m[1]] = m[2]
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean);
      exprStartIdx = i + 1;
    } else {
      exprStartIdx = i;
      break;
    }
  }

  const expr = lines.slice(exprStartIdx).join('\n').trim();
  if (!expr) return null;

  let pos = 0;
  const len = expr.length;

  function skipWs() {
    while (pos < len && /\s/.test(expr[pos])) pos++;
  }

  function parseValue() {
    skipWs();
    if (pos >= len) return null;
    const ch = expr[pos];

    if (ch === '"') return parseString();
    if (ch === '[') return parseArray();
    if (ch === '{') return parseObject();
    if (ch === '-' || (ch >= '0' && ch <= '9')) return parseNumber();

    // Identifier: null, true, false, or ClassName(...)
    const start = pos;
    while (pos < len && /[A-Za-z0-9_]/.test(expr[pos])) pos++;
    const ident = expr.slice(start, pos);

    if (ident === 'null') return null;
    if (ident === 'true') return true;
    if (ident === 'false') return false;

    skipWs();
    if (pos < len && expr[pos] === '(') {
      pos++; // consume '('
      const args = [];
      skipWs();
      while (pos < len && expr[pos] !== ')') {
        args.push(parseValue());
        skipWs();
        if (expr[pos] === ',') {
          pos++;
          skipWs();
        }
      }
      if (expr[pos] === ')') pos++;
      const fields = schemas[ident];
      if (fields && fields.length > 0) {
        const obj = {};
        for (let i = 0; i < fields.length; i++) {
          obj[fields[i]] = i < args.length ? args[i] : null;
        }
        return obj;
      }
      return args;
    }

    return ident;
  }

  function parseString() {
    pos++; // consume '"'
    let out = '';
    while (pos < len && expr[pos] !== '"') {
      if (expr[pos] === '\\' && pos + 1 < len) {
        const next = expr[pos + 1];
        if (next === 'n') out += '\n';
        else if (next === 'r') out += '\r';
        else if (next === 't') out += '\t';
        else if (next === 'u' && pos + 5 < len) {
          out += String.fromCharCode(parseInt(expr.slice(pos + 2, pos + 6), 16));
          pos += 4;
        } else {
          out += next;
        }
        pos += 2;
      } else {
        out += expr[pos++];
      }
    }
    if (expr[pos] === '"') pos++;
    return out;
  }

  function parseNumber() {
    const start = pos;
    if (expr[pos] === '-') pos++;
    while (pos < len && /[0-9.eE+-]/.test(expr[pos])) pos++;
    const num = Number(expr.slice(start, pos));
    return Number.isNaN(num) ? 0 : num;
  }

  function parseArray() {
    pos++; // consume '['
    const arr = [];
    skipWs();
    while (pos < len && expr[pos] !== ']') {
      arr.push(parseValue());
      skipWs();
      if (expr[pos] === ',') {
        pos++;
        skipWs();
      }
    }
    if (expr[pos] === ']') pos++;
    return arr;
  }

  function parseObject() {
    pos++; // consume '{'
    const obj = {};
    skipWs();
    while (pos < len && expr[pos] !== '}') {
      const key = expr[pos] === '"' ? parseString() : String(parseValue());
      skipWs();
      if (expr[pos] === ':') pos++;
      obj[key] = parseValue();
      skipWs();
      if (expr[pos] === ',') {
        pos++;
        skipWs();
      }
    }
    if (expr[pos] === '}') pos++;
    return obj;
  }

  try {
    return parseValue();
  } catch {
    return null;
  }
}

async function callOpggTool(name, args = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(OPGG_MCP_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: ++rpcCounter,
        method: 'tools/call',
        params: {
          name,
          arguments: { ...args, client_app: CLIENT_APP }
        }
      }),
      signal: controller.signal
    });

    const rawText = await res.text();
    let payload = null;
    try {
      payload = JSON.parse(rawText);
    } catch {
      const dataLine = rawText.split('\n').find((line) => line.startsWith('data:'));
      if (dataLine) {
        payload = JSON.parse(dataLine.slice(5).trim());
      }
    }

    if (!res.ok || !payload) {
      return { ok: false, error: `OP.GG MCP respondió HTTP ${res.status}` };
    }
    if (payload.error) {
      return { ok: false, error: payload.error.message || 'Error en OP.GG MCP' };
    }
    const textContent = payload.result?.content?.[0]?.text ?? '';
    if (payload.result?.isError) {
      return { ok: false, error: textContent || 'Error consultando OP.GG MCP' };
    }
    return { ok: true, raw: textContent, data: parseOpggText(textContent) };
  } catch (err) {
    return { ok: false, error: `No se pudo conectar con OP.GG MCP: ${err.message}` };
  } finally {
    clearTimeout(timer);
  }
}

async function verifyOpggConnection() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(OPGG_MCP_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: ++rpcCounter,
        method: 'tools/list',
        params: {}
      }),
      signal: controller.signal
    });
    return { valid: res.ok, error: res.ok ? null : `OP.GG MCP HTTP ${res.status}` };
  } catch (err) {
    return { valid: false, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

async function getValLookupTables() {
  if (!valAgentsCache) {
    valAgentsCache = {};
    const res = await callOpggTool('valorant_list_agents', {});
    const list = Array.isArray(res.data) ? res.data : res.data?.data || [];
    for (const a of list) {
      const aid = a?.agent_id || a?.id;
      if (aid && a?.name) valAgentsCache[String(aid).toUpperCase()] = a.name;
    }
  }
  if (!valMapsCache) {
    valMapsCache = {};
    const res = await callOpggTool('valorant_list_maps', {});
    const list = Array.isArray(res.data) ? res.data : res.data?.data || [];
    for (const m of list) {
      const mid = m?.map_id || m?.id;
      if (mid && m?.name) valMapsCache[String(mid).toUpperCase()] = m.name;
    }
  }
  return { agents: valAgentsCache, maps: valMapsCache };
}

async function syncPlayerFromOpgg(player, options = {}) {
  const parsed = parseRiotId(player.riotId);
  if (!parsed) {
    return {
      ok: false,
      error: `Riot ID inválido "${player.riotId}". Usa el formato Nombre#TAG (ej. Infante#LAN).`
    };
  }

  const { gameName, tagLine } = parsed;
  const platform = (player.lolPlatform || 'la1').toLowerCase();
  const opggRegion = PLATFORM_TO_OPGG_REGION[platform] || 'LAN';
  const playsLol = player.gamesMode === 'both' || player.gamesMode === 'lol';
  const playsVal = player.gamesMode === 'both' || player.gamesMode === 'val';
  const startMs = options.startDate ? new Date(`${options.startDate}T00:00:00Z`).getTime() : 0;

  const updates = {
    lolUpdated: false,
    valUpdated: false,
    warnings: [],
    discoveredMatches: [],
    lolHistoryPoints: [],
    valHistoryPoints: []
  };

  // 1. League of Legends via OP.GG MCP
  if (playsLol) {
    const profileRes = await callOpggTool('lol_get_summoner_profile', {
      game_name: gameName,
      tag_line: tagLine,
      region: opggRegion,
      desired_output_fields: [
        'data.summoner.{game_name,tagline,level,puuid,updated_at,lp_histories}',
        'data.summoner.league_stats[].tier_info.{division,lp,tier}',
        'data.summoner.league_stats[].{game_type,win,lose,is_hot_streak,updated_at}',
        'data.summoner.most_champions.champion_stats[].{champion_name,play,win,lose}'
      ]
    });

    const summoner = profileRes.ok ? profileRes.data?.data?.summoner : null;
    if (summoner) {
      if (summoner.puuid) player.puuid = summoner.puuid;
      if (summoner.game_name && summoner.tagline) {
        player.riotId = `${summoner.game_name}#${summoner.tagline}`;
      }

      // Extract real OP.GG LP history points within the challenge window
      const rawLpHist = Array.isArray(summoner.lp_histories) ? summoner.lp_histories : [];
      const parsedLpHist = rawLpHist
        .filter((h) => h?.tier_info?.tier && h?.created_at)
        .map((h) => ({
          timestamp: new Date(h.created_at).toISOString(),
          rank: {
            tier: String(h.tier_info.tier).toUpperCase(),
            division: NUM_TO_LOL_DIV[h.tier_info.division] || 'IV',
            lp: Number(h.tier_info.lp || 0)
          }
        }))
        .filter((h) => !startMs || new Date(h.timestamp).getTime() >= startMs)
        .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

      updates.lolHistoryPoints = parsedLpHist;

      const leagueStats = Array.isArray(summoner.league_stats) ? summoner.league_stats : [];
      const soloQ = leagueStats.find((s) => String(s.game_type || '').toUpperCase() === 'SOLORANKED');

      if (soloQ?.tier_info?.tier) {
        const tier = String(soloQ.tier_info.tier).toUpperCase();
        const division = NUM_TO_LOL_DIV[soloQ.tier_info.division] || 'IV';
        const lp = Number(soloQ.tier_info.lp || 0);
        const newCurrent = { tier, division, lp };

        player.lol.current = newCurrent;
        player.lol.wins = Number(soloQ.win || 0);
        player.lol.losses = Number(soloQ.lose || 0);
        player.lol.hotStreak = Boolean(soloQ.is_hot_streak);

        // Lock baseline automatically on first real ranked sync:
        // prefer the earliest OP.GG lp_histories snapshot inside the challenge window
        if (!player.lol.initial || player.lol.initial.tier === 'UNRANKED') {
          player.lol.initial = parsedLpHist.length > 0 ? { ...parsedLpHist[0].rank } : { ...newCurrent };
        }

        // Compute peak across current rank + lp_histories
        for (const candidate of [...parsedLpHist.map((h) => h.rank), newCurrent]) {
          const pts = lolToPoints(candidate);
          const peakPts = lolToPoints(player.lol.peak);
          if (pts !== null && (peakPts === null || pts > peakPts)) {
            player.lol.peak = { ...candidate };
          }
        }
        updates.lolUpdated = true;
      } else {
        player.lol.current = { tier: 'UNRANKED', division: 'IV', lp: 0 };
        player.lol.wins = 0;
        player.lol.losses = 0;
        player.lol.hotStreak = false;
        updates.lolUpdated = true;
        updates.warnings.push(`${player.name} (${player.riotId}) aparece Sin Clasificar en LoL SoloQ en OP.GG (${opggRegion}).`);
      }

      const champStats = summoner.most_champions?.champion_stats;
      if (Array.isArray(champStats) && champStats.length > 0 && champStats[0]?.champion_name) {
        player.lol.mainChamp = champStats[0].champion_name;
      }

      // Recent SoloQ matches from OP.GG MCP (up to 20)
      const matchesRes = await callOpggTool('lol_list_summoner_matches', {
        game_name: gameName,
        tag_line: tagLine,
        region: opggRegion,
        limit: 20,
        desired_output_fields: [
          'data.game_history[].{created_at,game_length_second,game_type,id}',
          'data.game_history[].participants[].summoner.{game_name,tagline}',
          'data.game_history[].participants[].champion_name',
          'data.game_history[].participants[].stats.{kill,death,assist,result}'
        ]
      });

      const history = matchesRes.ok ? matchesRes.data?.data?.game_history : null;
      if (Array.isArray(history) && history.length > 0) {
        const recentSoloResults = [];
        for (const game of history) {
          if (String(game.game_type || '').toUpperCase() !== 'SOLORANKED') continue;
          const lengthSec = Number(game.game_length_second || 0);
          if (lengthSec > 0 && lengthSec < 240) continue; // skip remakes

          const participants = Array.isArray(game.participants) ? game.participants : [];
          const me =
            participants.find(
              (pt) =>
                pt?.summoner?.game_name?.toLowerCase() === gameName.toLowerCase() &&
                pt?.summoner?.tagline?.toLowerCase() === tagLine.toLowerCase()
            ) || participants[0];

          if (!me) continue;
          const resStr = String(me.stats?.result || '').toUpperCase();
          if (resStr === 'REMAKE') continue;
          const won = resStr === 'WIN';
          recentSoloResults.push(won);

          const durationMin = Math.max(1, Math.round(lengthSec / 60));
          updates.discoveredMatches.push({
            id: `lol_opgg_${game.id}_${player.id}`,
            playerId: player.id,
            game: 'lol',
            character: me.champion_name || 'Campeón',
            win: won,
            kda: `${me.stats?.kill ?? 0} / ${me.stats?.death ?? 0} / ${me.stats?.assist ?? 0}`,
            delta: null,
            detail: `SoloQ · ${durationMin}m`,
            timestamp: game.created_at ? new Date(game.created_at).toISOString() : new Date().toISOString(),
            source: 'opgg_mcp'
          });
        }

        const firstLol = updates.discoveredMatches.find((m) => m.game === 'lol');
        if (firstLol) {
          player.lol.mainChamp = firstLol.character;
        }
        if (recentSoloResults.length > 0) {
          const first = recentSoloResults[0];
          let count = 0;
          for (const w of recentSoloResults) {
            if (w === first) count++;
            else break;
          }
          player.streak = first ? count : -count;
        }
      }
    } else {
      updates.warnings.push(
        `OP.GG no devolvió perfil de LoL para "${player.riotId}" en ${opggRegion}${profileRes.error ? ` (${profileRes.error})` : ''}.`
      );
    }
  }

  // 2. Valorant via OP.GG MCP (valorant_list_player_matches)
  if (playsVal) {
    const valRes = await callOpggTool('valorant_list_player_matches', {
      game_name: gameName,
      tag_line: tagLine
    });

    if (valRes.ok && Array.isArray(valRes.data) && valRes.data.length > 0) {
      const compMatches = valRes.data.filter((m) => {
        if (String(m.queueId || '').toLowerCase() !== 'competitive') return false;
        if (startMs && m.gameStartDateTime && new Date(m.gameStartDateTime).getTime() < startMs) return false;
        return true;
      });

      if (compMatches.length > 0) {
        const { agents, maps } = await getValLookupTables();
        const latest = compMatches[0];
        const oldest = compMatches[compMatches.length - 1];
        const latestTier = VAL_TIER_ID_MAP[Number(latest.tierId)];
        const oldestTier = VAL_TIER_ID_MAP[Number(oldest.tierId)] || latestTier;

        // Build chronological Valorant tier points for chart
        updates.valHistoryPoints = [...compMatches]
          .reverse()
          .filter((m) => VAL_TIER_ID_MAP[Number(m.tierId)] && m.gameStartDateTime)
          .map((m) => ({
            timestamp: new Date(m.gameStartDateTime).toISOString(),
            rank: { ...VAL_TIER_ID_MAP[Number(m.tierId)], rr: 0 }
          }));

        if (latestTier) {
          const newValCurrent = {
            tier: latestTier.tier,
            division: latestTier.division,
            rr: Number(player.val?.current?.rr || 0)
          };
          player.val.current = newValCurrent;
          if (!player.val.initial || player.val.initial.tier === 'UNRANKED') {
            player.val.initial = {
              tier: oldestTier.tier,
              division: oldestTier.division,
              rr: 0
            };
          }
          for (const candidate of [...updates.valHistoryPoints.map((h) => h.rank), newValCurrent]) {
            const pts = valToPoints(candidate);
            const peakPts = valToPoints(player.val.peak);
            if (pts !== null && (peakPts === null || pts > peakPts)) {
              player.val.peak = { ...candidate };
            }
          }
        }

        let compWins = 0;
        let compLosses = 0;
        for (const m of compMatches) {
          if (m.won) compWins++;
          else if (!m.draw) compLosses++;

          const agentName = agents[String(m.characterId || '').toUpperCase()] || 'Agente';
          const mapName = maps[String(m.mapId || '').toUpperCase()] || 'Competitivo';
          const wonRounds = m.wonRounds ?? '';
          const lostRounds =
            typeof m.rounds === 'number' && typeof m.wonRounds === 'number'
              ? Math.max(0, m.rounds - m.wonRounds)
              : '';
          const scoreText = wonRounds !== '' && lostRounds !== '' ? ` · ${wonRounds}-${lostRounds}` : '';

          updates.discoveredMatches.push({
            id: `val_opgg_${m.matchId}_${player.id}`,
            playerId: player.id,
            game: 'val',
            character: agentName,
            win: Boolean(m.won),
            kda: `${m.kills ?? 0} / ${m.deaths ?? 0} / ${m.assists ?? 0}`,
            delta: null,
            detail: `${mapName}${scoreText}`,
            timestamp: m.gameStartDateTime
              ? new Date(m.gameStartDateTime).toISOString()
              : new Date().toISOString(),
            source: 'opgg_mcp'
          });
        }

        player.val.wins = compWins;
        player.val.losses = compLosses;
        const firstVal = updates.discoveredMatches.find((m) => m.game === 'val');
        if (firstVal) player.val.mainAgent = firstVal.character;
        updates.valUpdated = true;
      } else {
        updates.warnings.push(`OP.GG no tiene partidas competitivas recientes de Valorant para ${player.riotId}.`);
      }
    } else {
      updates.warnings.push(`OP.GG no tiene perfil público de Valorant disponible para ${player.riotId}.`);
    }
  }

  player.lastSyncedAt = new Date().toISOString();
  player.syncError = updates.lolUpdated || updates.valUpdated ? null : updates.warnings[0] || 'Sin datos en OP.GG MCP';
  player.syncWarnings = updates.warnings;

  return {
    ok: updates.lolUpdated || updates.valUpdated,
    ...updates
  };
}

module.exports = {
  OPGG_MCP_ENDPOINT,
  parseRiotId,
  parseOpggText,
  verifyOpggConnection,
  syncPlayerFromOpgg
};
