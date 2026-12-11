const LOL_TIERS = [
  'IRON',
  'BRONZE',
  'SILVER',
  'GOLD',
  'PLATINUM',
  'EMERALD',
  'DIAMOND',
  'MASTER',
  'GRANDMASTER',
  'CHALLENGER'
];

const LOL_DIVISIONS = ['IV', 'III', 'II', 'I'];

const LOL_TIER_LABELS = {
  UNRANKED: 'Sin Clasificar',
  IRON: 'Hierro',
  BRONZE: 'Bronce',
  SILVER: 'Plata',
  GOLD: 'Oro',
  PLATINUM: 'Platino',
  EMERALD: 'Esmeralda',
  DIAMOND: 'Diamante',
  MASTER: 'Maestro',
  GRANDMASTER: 'Gran Maestro',
  CHALLENGER: 'Retador'
};

const VAL_TIERS = [
  'IRON',
  'BRONZE',
  'SILVER',
  'GOLD',
  'PLATINUM',
  'DIAMOND',
  'ASCENDANT',
  'IMMORTAL',
  'RADIANT'
];

const VAL_DIVISIONS = [1, 2, 3];

const VAL_TIER_LABELS = {
  UNRANKED: 'Sin Clasificar',
  IRON: 'Hierro',
  BRONZE: 'Bronce',
  SILVER: 'Plata',
  GOLD: 'Oro',
  PLATINUM: 'Platino',
  DIAMOND: 'Diamante',
  ASCENDANT: 'Ascendente',
  IMMORTAL: 'Inmortal',
  RADIANT: 'Radiante'
};

function lolToPoints(rankObj) {
  if (!rankObj || !rankObj.tier || rankObj.tier === 'UNRANKED') {
    return null;
  }
  const tier = String(rankObj.tier).toUpperCase();
  const lp = Number(rankObj.lp || 0);
  const tierIdx = LOL_TIERS.indexOf(tier);
  if (tierIdx === -1) return null;

  // Master, Grandmaster, Challenger share the Apex LP ladder starting at 2800 (above Diamond I 100 LP)
  if (tierIdx >= 7) {
    return 2800 + lp;
  }
  const div = String(rankObj.division || 'IV').toUpperCase();
  const divIdx = Math.max(0, LOL_DIVISIONS.indexOf(div));
  return tierIdx * 400 + divIdx * 100 + Math.max(0, Math.min(100, lp));
}

function valToPoints(rankObj) {
  if (!rankObj || !rankObj.tier || rankObj.tier === 'UNRANKED') {
    return null;
  }
  const tier = String(rankObj.tier).toUpperCase();
  const rr = Number(rankObj.rr || 0);
  const tierIdx = VAL_TIERS.indexOf(tier);
  if (tierIdx === -1) return null;

  if (tier === 'RADIANT') {
    return 2400 + Math.max(0, rr);
  }
  const div = Number(rankObj.division || 1);
  const clampedDiv = Math.max(1, Math.min(3, div));
  // Immortal 3 can exceed 100 RR
  const effectiveRr = tier === 'IMMORTAL' && clampedDiv === 3 ? Math.max(0, rr) : Math.max(0, Math.min(100, rr));
  return tierIdx * 300 + (clampedDiv - 1) * 100 + effectiveRr;
}

function formatLolRank(rankObj) {
  if (!rankObj || !rankObj.tier || rankObj.tier === 'UNRANKED') {
    return 'Sin Clasificar';
  }
  const tier = String(rankObj.tier).toUpperCase();
  const label = LOL_TIER_LABELS[tier] || tier;
  if (['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(tier)) {
    return `${label} · ${rankObj.lp ?? 0} LP`;
  }
  return `${label} ${rankObj.division || 'IV'} · ${rankObj.lp ?? 0} LP`;
}

function formatValRank(rankObj) {
  if (!rankObj || !rankObj.tier || rankObj.tier === 'UNRANKED') {
    return 'Sin Clasificar';
  }
  const tier = String(rankObj.tier).toUpperCase();
  const label = VAL_TIER_LABELS[tier] || tier;
  if (tier === 'RADIANT') {
    return `${label} · ${rankObj.rr ?? 0} RR`;
  }
  return `${label} ${rankObj.division || 1} · ${rankObj.rr ?? 0} RR`;
}

function computePlayerMetrics(player, scoringMode = 'combined') {
  const gamesMode = player.gamesMode || 'both'; // 'both' | 'lol' | 'val'
  const playsLol = gamesMode === 'both' || gamesMode === 'lol';
  const playsVal = gamesMode === 'both' || gamesMode === 'val';

  const lolInitialPts = lolToPoints(player.lol?.initial);
  const lolCurrentPts = lolToPoints(player.lol?.current);
  const lolPeakPts = lolToPoints(player.lol?.peak);

  const valInitialPts = valToPoints(player.val?.initial);
  const valCurrentPts = valToPoints(player.val?.current);
  const valPeakPts = valToPoints(player.val?.peak);

  const lolDelta =
    playsLol && lolInitialPts !== null && lolCurrentPts !== null
      ? lolCurrentPts - lolInitialPts
      : 0;

  const valDelta =
    playsVal && valInitialPts !== null && valCurrentPts !== null
      ? valCurrentPts - valInitialPts
      : 0;

  let totalClimb = 0;
  if (gamesMode === 'lol') {
    totalClimb = lolDelta;
  } else if (gamesMode === 'val') {
    totalClimb = valDelta;
  } else if (scoringMode === 'best_game') {
    totalClimb = Math.max(lolDelta, valDelta);
  } else {
    totalClimb = lolDelta + valDelta;
  }

  const lolWins = playsLol ? Number(player.lol?.wins || 0) : 0;
  const lolLosses = playsLol ? Number(player.lol?.losses || 0) : 0;
  const lolGames = lolWins + lolLosses;
  const lolWinrate = lolGames > 0 ? Math.round((lolWins / lolGames) * 1000) / 10 : 0;

  const valWins = playsVal ? Number(player.val?.wins || 0) : 0;
  const valLosses = playsVal ? Number(player.val?.losses || 0) : 0;
  const valGames = valWins + valLosses;
  const valWinrate = valGames > 0 ? Math.round((valWins / valGames) * 1000) / 10 : 0;

  const totalWins = lolWins + valWins;
  const totalLosses = lolLosses + valLosses;
  const totalGames = totalWins + totalLosses;
  const totalWinrate = totalGames > 0 ? Math.round((totalWins / totalGames) * 1000) / 10 : 0;

  return {
    playsLol,
    playsVal,
    lolInitialPts,
    lolCurrentPts,
    lolPeakPts,
    lolDelta,
    lolDivisionsClimbed: Math.trunc(lolDelta / 100),
    lolGames,
    lolWinrate,
    lolInitialLabel: formatLolRank(player.lol?.initial),
    lolCurrentLabel: formatLolRank(player.lol?.current),
    lolPeakLabel: formatLolRank(player.lol?.peak || player.lol?.current),
    valInitialPts,
    valCurrentPts,
    valPeakPts,
    valDelta,
    valDivisionsClimbed: Math.trunc(valDelta / 100),
    valGames,
    valWinrate,
    valInitialLabel: formatValRank(player.val?.initial),
    valCurrentLabel: formatValRank(player.val?.current),
    valPeakLabel: formatValRank(player.val?.peak || player.val?.current),
    totalClimb,
    totalWins,
    totalLosses,
    totalGames,
    totalWinrate
  };
}

function parseHenrikValTier(tierPatched) {
  if (!tierPatched || /unrated|unranked/i.test(tierPatched)) {
    return { tier: 'UNRANKED', division: 1 };
  }
  const clean = String(tierPatched).trim().toUpperCase();
  if (clean.startsWith('RADIANT')) {
    return { tier: 'RADIANT', division: 1 };
  }
  const parts = clean.split(/\s+/);
  const tier = VAL_TIERS.includes(parts[0]) ? parts[0] : 'UNRANKED';
  const division = Math.max(1, Math.min(3, parseInt(parts[1] || '1', 10) || 1));
  return { tier, division };
}

module.exports = {
  LOL_TIERS,
  LOL_DIVISIONS,
  LOL_TIER_LABELS,
  VAL_TIERS,
  VAL_DIVISIONS,
  VAL_TIER_LABELS,
  lolToPoints,
  valToPoints,
  formatLolRank,
  formatValRank,
  computePlayerMetrics,
  parseHenrikValTier
};
