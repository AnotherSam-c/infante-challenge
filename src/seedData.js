function createEmptyPlayer({ id, name, riotId, avatar, color, roleTag }) {
  return {
    id,
    name,
    riotId,
    avatar,
    color,
    gamesMode: 'both',
    lolPlatform: 'la1',
    valRegion: 'latam',
    streak: 0,
    roleTag,
    lol: {
      initial: { tier: 'UNRANKED', division: 'IV', lp: 0 },
      current: { tier: 'UNRANKED', division: 'IV', lp: 0 },
      peak: { tier: 'UNRANKED', division: 'IV', lp: 0 },
      wins: 0,
      losses: 0,
      hotStreak: false,
      mainChamp: ''
    },
    val: {
      initial: { tier: 'UNRANKED', division: 1, rr: 0 },
      current: { tier: 'UNRANKED', division: 1, rr: 0 },
      peak: { tier: 'UNRANKED', division: 1, rr: 0 },
      wins: 0,
      losses: 0,
      mainAgent: ''
    },
    lastSyncedAt: null,
    syncError: null,
    syncWarnings: []
  };
}

function createSeedData() {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);

  return {
    challenge: {
      name: 'InfanteChallenge',
      subtitle: 'Split Entre Amigos · LoL SoloQ & Valorant Competitivo',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      scoringMode: 'combined', // 'combined' | 'best_game'
      autoSyncMinutes: 5,
      prizePool: 'Cena gratis al #1 · Castigo al #4',
      isDemoData: false
    },
    players: [
      createEmptyPlayer({
        id: 'p1',
        name: 'Rafa',
        riotId: 'rafiñan12#LAN',
        avatar: 'assets/avatar-rafa.jpg',
        color: '#E5B85C',
        roleTag: 'Mid / Duelista'
      }),
      createEmptyPlayer({
        id: 'p2',
        name: 'Infante',
        riotId: 'AnotherSamuel#GGwp',
        avatar: 'assets/avatar-infante.jpg',
        color: '#FF4655',
        roleTag: 'Jungla / Iniciador'
      }),
      createEmptyPlayer({
        id: 'p3',
        name: 'Menor',
        riotId: 'МИНОР эп#BWC',
        avatar: 'assets/avatar-menor.jpg',
        color: '#34D399',
        roleTag: 'ADC / Controlador'
      }),
      createEmptyPlayer({
        id: 'p4',
        name: 'Godie',
        riotId: 'ELN Godie#SAPO',
        avatar: 'assets/avatar-godie.jpg',
        color: '#38BDF8',
        roleTag: 'Top / Centinela'
      })
    ],
    history: [
      {
        timestamp: nowIso,
        label: today,
        snapshots: {
          p1: { lolDelta: 0, valDelta: 0 },
          p2: { lolDelta: 0, valDelta: 0 },
          p3: { lolDelta: 0, valDelta: 0 },
          p4: { lolDelta: 0, valDelta: 0 }
        }
      }
    ],
    matches: [],
    lastGlobalSyncAt: null,
    syncStatus: {
      source: 'OP.GG MCP',
      endpoint: 'https://mcp-api.op.gg/mcp',
      lastAttemptAt: null,
      lastSuccessAt: null,
      error: null
    }
  };
}

module.exports = { createSeedData };
