const { lolToPoints, valToPoints, parseHenrikValTier } = require('./ranks');

const PLATFORM_TO_REGIONAL = {
  la1: 'americas',
  la2: 'americas',
  na1: 'americas',
  br1: 'americas',
  euw1: 'europe',
  eune1: 'europe',
  tr1: 'europe',
  ru: 'europe',
  kr: 'asia',
  jp1: 'asia',
  oc1: 'sea',
  sg2: 'sea',
  tw2: 'sea',
  vn2: 'sea'
};

// In-memory cache of fetched match details to respect Riot Dev API rate limits (20 req/s, 100 req/2min)
const matchDetailCache = new Map();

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

async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers,
      signal: controller.signal
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function verifyRiotApiKey(riotApiKey) {
  // Lightweight status check against LA1 platform status endpoint
  const url = 'https://la1.api.riotgames.com/lol/status/v4/platform-data';
  const res = await fetchJsonWithTimeout(url, { 'X-Riot-Token': RGAPI-5c9658e7-7b9d-4fbc-b5b7-339b70bc45d1 });
  if (res.ok) {
    return { valid: true };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      valid: false,
      error: 'La Riot API Key es inválida o expiró (las claves de desarrollo de Riot caducan cada 24h).'
    };
  }
  return {
    valid: false,
    error: `Riot API respondió con estado HTTP ${res.status}.`
  };
}

async function syncPlayerFromApis(player, { riotApiKey, henrikApiKey }) {
  const parsed = parseRiotId(player.riotId);
  if (!parsed) {
    return {
      ok: false,
      error: `Riot ID inválido "${player.riotId}". Usa el formato Nombre#TAG (ej. Infante#LAN).`
    };
  }

  const { gameName, tagLine } = parsed;
  const platform = (player.lolPlatform || 'la1').toLowerCase();
  const regional = PLATFORM_TO_REGIONAL[platform] || 'americas';
  const valRegion = (player.valRegion || 'latam').toLowerCase();
  const playsLol = player.gamesMode === 'both' || player.gamesMode === 'lol';
  const playsVal = player.gamesMode === 'both' || player.gamesMode === 'val';

  const updates = {
    lolUpdated: false,
    valUpdated: false,
    warnings: [],
    discoveredMatches: []
  };

  let puuid = player.puuid || null;

  // 1. Riot Account-v1 + League of Legends Sync
  if (riotApiKey) {
    const riotHeaders = { 'X-Riot-Token': riotApiKey };
    const accountUrl = `https://${regional}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
    const accountRes = await fetchJsonWithTimeout(accountUrl, riotHeaders);

    if (!accountRes.ok) {
      if (accountRes.status === 404) {
        return {
          ok: false,
          error: `No se encontró la cuenta de Riot "${gameName}#${tagLine}". Verifica el nombre y el #TAG.`
        };
      }
      if (accountRes.status === 401 || accountRes.status === 403) {
        return {
          ok: false,
          error: 'Riot API Key expirada o sin permisos (401/403). Renueva tu clave en developer.riotgames.com.'
        };
      }
      if (accountRes.status === 429) {
        return {
          ok: false,
          error: 'Límite de peticiones de Riot alcanzado (429). Espera unos segundos e intenta de nuevo.'
        };
      }
      return {
        ok: false,
        error: `Error consultando Riot Account-v1 (HTTP ${accountRes.status}).`
      };
    }

    puuid = accountRes.data.puuid;
    player.puuid = puuid;
    if (accountRes.data.gameName && accountRes.data.tagLine) {
      player.riotId = `${accountRes.data.gameName}#${accountRes.data.tagLine}`;
    }

    if (playsLol && puuid) {
      // Try modern League-v4 by-puuid first, fallback to Summoner-v4 + by-summoner
      let entries = null;
      const byPuuidLeagueUrl = `https://${platform}.api.riotgames.com/lol/league/v4/entries/by-puuid/${encodeURIComponent(puuid)}`;
      const leagueByPuuidRes = await fetchJsonWithTimeout(byPuuidLeagueUrl, riotHeaders);

      if (leagueByPuuidRes.ok && Array.isArray(leagueByPuuidRes.data)) {
        entries = leagueByPuuidRes.data;
      } else {
        const summonerUrl = `https://${platform}.api.riotgames.com/lol/summoner/v4/summoners/by-puuid/${encodeURIComponent(puuid)}`;
        const summonerRes = await fetchJsonWithTimeout(summonerUrl, riotHeaders);
        if (summonerRes.ok && summonerRes.data?.id) {
          const bySummonerUrl = `https://${platform}.api.riotgames.com/lol/league/v4/entries/by-summoner/${encodeURIComponent(summonerRes.data.id)}`;
          const leagueRes = await fetchJsonWithTimeout(bySummonerUrl, riotHeaders);
          if (leagueRes.ok && Array.isArray(leagueRes.data)) {
            entries = leagueRes.data;
          }
        } else if (summonerRes.status === 404) {
          updates.warnings.push(`Sin perfil de LoL activo en la región ${platform.toUpperCase()}.`);
        }
      }

      if (Array.isArray(entries)) {
        const soloQ = entries.find((e) => e.queueType === 'RANKED_SOLO_5x5');
        if (soloQ) {
          const newCurrent = {
            tier: soloQ.tier,
            division: soloQ.rank || 'I',
            lp: Number(soloQ.leaguePoints || 0)
          };
          player.lol.current = newCurrent;
          player.lol.wins = Number(soloQ.wins || 0);
          player.lol.losses = Number(soloQ.losses || 0);
          player.lol.hotStreak = Boolean(soloQ.hotStreak);

          // If initial was UNRANKED, initialize baseline automatically
          if (!player.lol.initial || player.lol.initial.tier === 'UNRANKED') {
            player.lol.initial = { ...newCurrent };
          }

          // Update peak rank
          const currentPts = lolToPoints(newCurrent);
          const peakPts = lolToPoints(player.lol.peak);
          if (currentPts !== null && (peakPts === null || currentPts > peakPts)) {
            player.lol.peak = { ...newCurrent };
          }
          updates.lolUpdated = true;
        } else {
          player.lol.current = { tier: 'UNRANKED', division: 'IV', lp: 0 };
          updates.lolUpdated = true;
          updates.warnings.push(`${player.name} aún no tiene rango en SoloQ (LoL) este split.`);
        }
      }

      // Fetch recent Ranked SoloQ (queue=420) matches via Match-v5
      const matchIdsUrl = `https://${regional}.api.riotgames.com/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids?queue=420&count=3`;
      const matchIdsRes = await fetchJsonWithTimeout(matchIdsUrl, riotHeaders);
      if (matchIdsRes.ok && Array.isArray(matchIdsRes.data)) {
        const recentResults = [];
        for (const matchId of matchIdsRes.data) {
          let matchData = matchDetailCache.get(matchId);
          if (!matchData) {
            const detailUrl = `https://${regional}.api.riotgames.com/lol/match/v5/matches/${encodeURIComponent(matchId)}`;
            const detailRes = await fetchJsonWithTimeout(detailUrl, riotHeaders);
            if (detailRes.ok && detailRes.data?.info) {
              matchData = detailRes.data;
              matchDetailCache.set(matchId, matchData);
            }
          }
          if (matchData?.info?.participants) {
            const p = matchData.info.participants.find((part) => part.puuid === puuid);
            if (p) {
              recentResults.push(Boolean(p.win));
              const durationMin = Math.round((matchData.info.gameDuration || 1500) / 60);
              updates.discoveredMatches.push({
                id: `lol_${matchId}_${player.id}`,
                playerId: player.id,
                game: 'lol',
                character: p.championName || 'Campeón',
                win: Boolean(p.win),
                kda: `${p.kills} / ${p.deaths} / ${p.assists}`,
                delta: null,
                detail: `SoloQ · ${durationMin}m`,
                timestamp: new Date(matchData.info.gameEndTimestamp || matchData.info.gameCreation || Date.now()).toISOString(),
                source: 'riot_api'
              });
            }
          }
        }
        if (updates.discoveredMatches.length > 0) {
          player.lol.mainChamp = updates.discoveredMatches[0].character;
        }
        // Compute streak sign from most recent matches if available
        if (recentResults.length > 0) {
          const first = recentResults[0];
          let count = 0;
          for (const w of recentResults) {
            if (w === first) count++;
            else break;
          }
          player.streak = first ? count : -count;
        }
      }
    }
  } else if (playsLol) {
    updates.warnings.push('Configura tu Riot API Key (RGAPI-...) para sincronizar League of Legends automáticamente.');
  }

  // 2. Valorant Competitive MMR & Matches Sync (via HenrikDev Valorant API)
  if (playsVal) {
    const valHeaders = {};
    if (henrikApiKey) {
      valHeaders.Authorization = henrikApiKey;
    }
    const mmrUrl = `https://api.henrikdev.xyz/valorant/v2/mmr/${encodeURIComponent(valRegion)}/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
    try {
      const mmrRes = await fetchJsonWithTimeout(mmrUrl, valHeaders);
      if (mmrRes.ok && mmrRes.data?.data?.current_data) {
        const currentData = mmrRes.data.data.current_data;
        const parsedTier = parseHenrikValTier(currentData.currenttierpatched);
        const newValCurrent = {
          tier: parsedTier.tier,
          division: parsedTier.division,
          rr: Number(currentData.ranking_in_tier || 0)
        };
        player.val.current = newValCurrent;

        if (!player.val.initial || player.val.initial.tier === 'UNRANKED') {
          player.val.initial = { ...newValCurrent };
        }

        const curValPts = valToPoints(newValCurrent);
        const peakValPts = valToPoints(player.val.peak);
        if (curValPts !== null && (peakValPts === null || curValPts > peakValPts)) {
          player.val.peak = { ...newValCurrent };
        }

        // Extract latest act wins/games if present in by_season
        const seasons = mmrRes.data.data.by_season || {};
        const activeSeasons = Object.values(seasons).filter(
          (s) => s && typeof s.number_of_games === 'number' && s.number_of_games > 0
        );
        if (activeSeasons.length > 0) {
          const latestSeason = activeSeasons[activeSeasons.length - 1];
          const wins = Number(latestSeason.wins || 0);
          const total = Number(latestSeason.number_of_games || wins);
          player.val.wins = wins;
          player.val.losses = Math.max(0, total - wins);
        }

        updates.valUpdated = true;

        // Fetch recent Valorant competitive matches
        const valMatchesUrl = `https://api.henrikdev.xyz/valorant/v3/matches/${encodeURIComponent(valRegion)}/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}?mode=competitive&size=3`;
        const valMatchesRes = await fetchJsonWithTimeout(valMatchesUrl, valHeaders);
        if (valMatchesRes.ok && Array.isArray(valMatchesRes.data?.data)) {
          for (const m of valMatchesRes.data.data) {
            const matchId = m.metadata?.matchid;
            const allPlayers = m.players?.all_players || [];
            const me = allPlayers.find(
              (ap) =>
                (puuid && ap.puuid === puuid) ||
                (ap.name?.toLowerCase() === gameName.toLowerCase() &&
                  ap.tag?.toLowerCase() === tagLine.toLowerCase())
            );
            if (matchId && me) {
              const teamKey = (me.team || 'Blue').toLowerCase();
              const teamInfo = m.teams?.[teamKey];
              const won = Boolean(teamInfo?.has_won);
              const roundsWon = teamInfo?.rounds_won ?? '';
              const roundsLost = teamInfo?.rounds_lost ?? '';
              const scoreText =
                roundsWon !== '' && roundsLost !== '' ? ` · ${roundsWon}-${roundsLost}` : '';
              updates.discoveredMatches.push({
                id: `val_${matchId}_${player.id}`,
                playerId: player.id,
                game: 'val',
                character: me.character || 'Agente',
                win: won,
                kda: `${me.stats?.kills ?? 0} / ${me.stats?.deaths ?? 0} / ${me.stats?.assists ?? 0}`,
                delta: null,
                detail: `${m.metadata?.map || 'Mapa'}${scoreText}`,
                timestamp: m.metadata?.game_start
                  ? new Date(m.metadata.game_start * 1000).toISOString()
                  : new Date().toISOString(),
                source: 'valorant_api'
              });
            }
          }
          const latestValMatch = updates.discoveredMatches.find((x) => x.game === 'val');
          if (latestValMatch) {
            player.val.mainAgent = latestValMatch.character;
          }
        }
      } else if (mmrRes.status === 401 || mmrRes.status === 403) {
        updates.warnings.push(
          'Valorant MMR requiere una HenrikDev API Key gratuita (HDEV-...) en Configuración > API, ya que las claves personales de Riot solo exponen MMR de LoL.'
        );
      } else if (mmrRes.status === 404) {
        updates.warnings.push(
          `No se hallaron datos competitivos de Valorant en región "${valRegion}" para ${player.riotId}.`
        );
      }
    } catch {
      updates.warnings.push('No se pudo conectar al servicio de MMR de Valorant en este momento.');
    }
  }

  player.lastSyncedAt = new Date().toISOString();
  player.syncError = null;

  return {
    ok: updates.lolUpdated || updates.valUpdated,
    ...updates
  };
}

module.exports = {
  parseRiotId,
  verifyRiotApiKey,
  syncPlayerFromApis
};
