function createSeedData() {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const startTs = now - 10 * dayMs;
  const endTs = now + 20 * dayMs;

  const historyTimestamps = Array.from({ length: 11 }, (_, idx) =>
    new Date(startTs + idx * dayMs).toISOString()
  );

  // Progression curves (delta LP and delta RR across 11 days for the 4 friends)
  const curves = {
    p1: {
      lol: [0, 44, 98, 165, 224, 298, 280, 355, 428, 492, 548],
      val: [0, 19, 42, 85, 110, 92, 134, 176, 205, 238, 264]
    },
    p2: {
      lol: [0, 32, 74, 128, 165, 210, 248, 226, 204, 245, 272],
      val: [0, -16, 28, 84, 148, 210, 258, 302, 342, 378, 405]
    },
    p3: {
      lol: [0, -18, 15, 48, 30, 76, 118, 162, 198, 214, 186],
      val: [0, 22, 64, 108, 152, 194, 175, 156, 192, 224, 248]
    },
    p4: {
      lol: [0, 20, -12, -34, 10, 52, 94, 132, 115, 148, 174],
      val: [0, 18, 40, 22, 65, 48, 86, 112, 94, 128, 110]
    }
  };

  const history = historyTimestamps.map((timestamp, i) => ({
    timestamp,
    label: i === 0 ? 'Día 1' : i === 10 ? 'Hoy' : `Día ${i + 1}`,
    snapshots: {
      p1: { lolDelta: curves.p1.lol[i], valDelta: curves.p1.val[i] },
      p2: { lolDelta: curves.p2.lol[i], valDelta: curves.p2.val[i] },
      p3: { lolDelta: curves.p3.lol[i], valDelta: curves.p3.val[i] },
      p4: { lolDelta: curves.p4.lol[i], valDelta: curves.p4.val[i] }
    }
  }));

  return {
    challenge: {
      name: 'InfanteChallenge',
      subtitle: 'Split Entre Amigos · LoL SoloQ & Valorant Competitivo',
      startDate: new Date(startTs).toISOString().slice(0, 10),
      endDate: new Date(endTs).toISOString().slice(0, 10),
      scoringMode: 'combined', // 'combined' | 'best_game'
      autoSyncMinutes: 5,
      prizePool: 'Cena gratis al #1 · Castigo al #4',
      isDemoData: true
    },
    players: [
      {
        id: 'p1',
        name: 'Rafa',
        riotId: 'Rafa#LAN',
        avatar: 'assets/avatar-rafa.jpg',
        color: '#E5B85C',
        gamesMode: 'both',
        lolPlatform: 'la1',
        valRegion: 'latam',
        streak: 4,
        roleTag: 'Mid / Duelista',
        lol: {
          initial: { tier: 'GOLD', division: 'II', lp: 24 },
          current: { tier: 'PLATINUM', division: 'I', lp: 72 },
          peak: { tier: 'PLATINUM', division: 'I', lp: 72 },
          wins: 28,
          losses: 17,
          hotStreak: true,
          mainChamp: 'Sylas'
        },
        val: {
          initial: { tier: 'PLATINUM', division: 1, rr: 30 },
          current: { tier: 'PLATINUM', division: 3, rr: 94 },
          peak: { tier: 'PLATINUM', division: 3, rr: 94 },
          wins: 19,
          losses: 11,
          mainAgent: 'Jett'
        },
        lastSyncedAt: null,
        syncError: null
      },
      {
        id: 'p2',
        name: 'Infante',
        riotId: 'infante#LAN',
        avatar: 'assets/avatar-infante.jpg',
        color: '#FF4655',
        gamesMode: 'both',
        lolPlatform: 'la1',
        valRegion: 'latam',
        streak: 3,
        roleTag: 'Jungla / Iniciador',
        lol: {
          initial: { tier: 'PLATINUM', division: 'IV', lp: 15 },
          current: { tier: 'PLATINUM', division: 'II', lp: 87 },
          peak: { tier: 'PLATINUM', division: 'I', lp: 12 },
          wins: 24,
          losses: 19,
          hotStreak: false,
          mainChamp: 'Lee Sin'
        },
        val: {
          initial: { tier: 'GOLD', division: 3, rr: 40 },
          current: { tier: 'DIAMOND', division: 1, rr: 45 },
          peak: { tier: 'DIAMOND', division: 1, rr: 45 },
          wins: 23,
          losses: 12,
          mainAgent: 'Sova'
        },
        lastSyncedAt: null,
        syncError: null
      },
      {
        id: 'p3',
        name: 'Menor',
        riotId: 'Menor#LAN',
        avatar: 'assets/avatar-menor.jpg',
        color: '#34D399',
        gamesMode: 'both',
        lolPlatform: 'la1',
        valRegion: 'latam',
        streak: -2,
        roleTag: 'ADC / Controlador',
        lol: {
          initial: { tier: 'SILVER', division: 'I', lp: 50 },
          current: { tier: 'GOLD', division: 'III', lp: 36 },
          peak: { tier: 'GOLD', division: 'III', lp: 64 },
          wins: 21,
          losses: 18,
          hotStreak: false,
          mainChamp: 'Kai\'Sa'
        },
        val: {
          initial: { tier: 'GOLD', division: 2, rr: 18 },
          current: { tier: 'PLATINUM', division: 1, rr: 66 },
          peak: { tier: 'PLATINUM', division: 1, rr: 66 },
          wins: 20,
          losses: 14,
          mainAgent: 'Omen'
        },
        lastSyncedAt: null,
        syncError: null
      },
      {
        id: 'p4',
        name: 'Godie',
        riotId: 'Godie#LAN',
        avatar: 'assets/avatar-godie.jpg',
        color: '#38BDF8',
        gamesMode: 'both',
        lolPlatform: 'la1',
        valRegion: 'latam',
        streak: -1,
        roleTag: 'Top / Centinela',
        lol: {
          initial: { tier: 'GOLD', division: 'IV', lp: 10 },
          current: { tier: 'GOLD', division: 'III', lp: 84 },
          peak: { tier: 'GOLD', division: 'III', lp: 98 },
          wins: 19,
          losses: 17,
          hotStreak: false,
          mainChamp: 'Aatrox'
        },
        val: {
          initial: { tier: 'SILVER', division: 3, rr: 55 },
          current: { tier: 'GOLD', division: 1, rr: 65 },
          peak: { tier: 'GOLD', division: 1, rr: 83 },
          wins: 16,
          losses: 15,
          mainAgent: 'Cypher'
        },
        lastSyncedAt: null,
        syncError: null
      }
    ],
    history,
    matches: [
      {
        id: 'm1',
        playerId: 'p1',
        game: 'lol',
        character: 'Sylas',
        win: true,
        kda: '11 / 3 / 9',
        delta: 25,
        detail: 'SoloQ · 29m',
        timestamp: new Date(now - 28 * 60 * 1000).toISOString(),
        source: 'demo'
      },
      {
        id: 'm2',
        playerId: 'p2',
        game: 'val',
        character: 'Sova',
        win: true,
        kda: '22 / 13 / 8',
        delta: 21,
        detail: 'Ascent · 13-8',
        timestamp: new Date(now - 54 * 60 * 1000).toISOString(),
        source: 'demo'
      },
      {
        id: 'm3',
        playerId: 'p3',
        game: 'lol',
        character: 'Kai\'Sa',
        win: false,
        kda: '6 / 7 / 5',
        delta: -18,
        detail: 'SoloQ · 34m',
        timestamp: new Date(now - 95 * 60 * 1000).toISOString(),
        source: 'demo'
      },
      {
        id: 'm4',
        playerId: 'p1',
        game: 'val',
        character: 'Jett',
        win: true,
        kda: '26 / 15 / 4',
        delta: 23,
        detail: 'Haven · 13-9',
        timestamp: new Date(now - 140 * 60 * 1000).toISOString(),
        source: 'demo'
      },
      {
        id: 'm5',
        playerId: 'p4',
        game: 'val',
        character: 'Cypher',
        win: false,
        kda: '14 / 17 / 6',
        delta: -16,
        detail: 'Bind · 10-13',
        timestamp: new Date(now - 210 * 60 * 1000).toISOString(),
        source: 'demo'
      },
      {
        id: 'm6',
        playerId: 'p2',
        game: 'lol',
        character: 'Lee Sin',
        win: true,
        kda: '9 / 2 / 14',
        delta: 24,
        detail: 'SoloQ · 26m',
        timestamp: new Date(now - 280 * 60 * 1000).toISOString(),
        source: 'demo'
      },
      {
        id: 'm7',
        playerId: 'p3',
        game: 'val',
        character: 'Omen',
        win: true,
        kda: '19 / 12 / 11',
        delta: 20,
        detail: 'Lotus · 13-7',
        timestamp: new Date(now - 340 * 60 * 1000).toISOString(),
        source: 'demo'
      },
      {
        id: 'm8',
        playerId: 'p4',
        game: 'lol',
        character: 'Aatrox',
        win: true,
        kda: '8 / 4 / 7',
        delta: 22,
        detail: 'SoloQ · 31m',
        timestamp: new Date(now - 420 * 60 * 1000).toISOString(),
        source: 'demo'
      }
    ],
    lastGlobalSyncAt: null
  };
}

module.exports = { createSeedData };
