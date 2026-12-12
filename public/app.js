(() => {
  'use strict';

  const AVATAR_PRESETS = [
    'assets/avatar-rafa.jpg',
    'assets/avatar-infante.jpg',
    'assets/avatar-menor.jpg',
    'assets/avatar-godie.jpg'
  ];

  const LOL_TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
  const LOL_DIVISIONS = ['IV', 'III', 'II', 'I'];
  const LOL_TIER_LABELS = {
    UNRANKED: 'Sin Clasificar', IRON: 'Hierro', BRONZE: 'Bronce', SILVER: 'Plata', GOLD: 'Oro',
    PLATINUM: 'Platino', EMERALD: 'Esmeralda', DIAMOND: 'Diamante', MASTER: 'Maestro',
    GRANDMASTER: 'Gran Maestro', CHALLENGER: 'Retador'
  };
  const VAL_TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'DIAMOND', 'ASCENDANT', 'IMMORTAL', 'RADIANT'];
  const VAL_DIVISIONS = [1, 2, 3];
  const VAL_TIER_LABELS = {
    UNRANKED: 'Sin Clasificar', IRON: 'Hierro', BRONZE: 'Bronce', SILVER: 'Plata', GOLD: 'Oro',
    PLATINUM: 'Platino', DIAMOND: 'Diamante', ASCENDANT: 'Ascendente', IMMORTAL: 'Inmortal', RADIANT: 'Radiante'
  };

  const LOCAL_STORAGE_KEY = 'infante_challenge_opgg_v2';
  const GH_TOKEN_STORAGE_KEY = 'infante_challenge_gh_token_v1';
  const GITHUB_REPO = 'AnotherSam-c/infante-challenge';
  const GITHUB_WORKFLOW = 'deploy-pages.yml';
  let isStaticHost = false;
  let staticDb = null;

  // Allow 1-click activation via URL hash (#sync_token=github_pat_...) without leaking to query logs
  try {
    if (window.location.hash && window.location.hash.includes('sync_token=')) {
      const m = window.location.hash.match(/sync_token=([^&]+)/);
      if (m && m[1]) {
        localStorage.setItem(GH_TOKEN_STORAGE_KEY, decodeURIComponent(m[1]).trim());
        history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  } catch {
    // ignore storage errors
  }

  function getGhToken() {
    try {
      return (localStorage.getItem(GH_TOKEN_STORAGE_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function setGhToken(token) {
    try {
      if (token) localStorage.setItem(GH_TOKEN_STORAGE_KEY, token.trim());
      else localStorage.removeItem(GH_TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function clientLolPts(r) {
    if (!r || !r.tier || r.tier === 'UNRANKED') return null;
    const idx = LOL_TIERS.indexOf(String(r.tier).toUpperCase());
    if (idx === -1) return null;
    const lp = Number(r.lp || 0);
    if (idx >= 7) return 2800 + lp;
    const dIdx = Math.max(0, LOL_DIVISIONS.indexOf(String(r.division || 'IV').toUpperCase()));
    return idx * 400 + dIdx * 100 + Math.max(0, Math.min(100, lp));
  }

  function clientValPts(r) {
    if (!r || !r.tier || r.tier === 'UNRANKED') return null;
    const tier = String(r.tier).toUpperCase();
    const idx = VAL_TIERS.indexOf(tier);
    if (idx === -1) return null;
    const rr = Number(r.rr || 0);
    if (tier === 'RADIANT') return 2400 + Math.max(0, rr);
    const div = Math.max(1, Math.min(3, Number(r.division || 1)));
    const effRr = tier === 'IMMORTAL' && div === 3 ? Math.max(0, rr) : Math.max(0, Math.min(100, rr));
    return idx * 300 + (div - 1) * 100 + effRr;
  }

  function clientFmtLol(r) {
    if (!r || !r.tier || r.tier === 'UNRANKED') return 'Sin Clasificar';
    const t = String(r.tier).toUpperCase();
    const lbl = LOL_TIER_LABELS[t] || t;
    return ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(t)
      ? `${lbl} · ${r.lp ?? 0} LP`
      : `${lbl} ${r.division || 'IV'} · ${r.lp ?? 0} LP`;
  }

  function clientFmtVal(r) {
    if (!r || !r.tier || r.tier === 'UNRANKED') return 'Sin Clasificar';
    const t = String(r.tier).toUpperCase();
    const lbl = VAL_TIER_LABELS[t] || t;
    return t === 'RADIANT' ? `${lbl} · ${r.rr ?? 0} RR` : `${lbl} ${r.division || 1} · ${r.rr ?? 0} RR`;
  }

  function clientComputeMetrics(p, scoringMode) {
    const gm = p.gamesMode || 'both';
    const playsLol = gm === 'both' || gm === 'lol';
    const playsVal = gm === 'both' || gm === 'val';
    const lInit = clientLolPts(p.lol?.initial);
    const lCur = clientLolPts(p.lol?.current);
    const vInit = clientValPts(p.val?.initial);
    const vCur = clientValPts(p.val?.current);
    const lolDelta = playsLol && lInit !== null && lCur !== null ? lCur - lInit : 0;
    const valDelta = playsVal && vInit !== null && vCur !== null ? vCur - vInit : 0;
    const totalClimb =
      gm === 'lol' ? lolDelta : gm === 'val' ? valDelta : scoringMode === 'best_game' ? Math.max(lolDelta, valDelta) : lolDelta + valDelta;
    const lw = playsLol ? Number(p.lol?.wins || 0) : 0;
    const ll = playsLol ? Number(p.lol?.losses || 0) : 0;
    const vw = playsVal ? Number(p.val?.wins || 0) : 0;
    const vl = playsVal ? Number(p.val?.losses || 0) : 0;
    const lg = lw + ll;
    const vg = vw + vl;
    const tg = lg + vg;
    return {
      playsLol, playsVal,
      lolCurrentPts: lCur, valCurrentPts: vCur,
      lolDelta, valDelta,
      lolDivisionsClimbed: Math.trunc(lolDelta / 100),
      valDivisionsClimbed: Math.trunc(valDelta / 100),
      lolWinrate: lg > 0 ? Math.round((lw / lg) * 1000) / 10 : 0,
      valWinrate: vg > 0 ? Math.round((vw / vg) * 1000) / 10 : 0,
      lolInitialLabel: clientFmtLol(p.lol?.initial),
      lolCurrentLabel: clientFmtLol(p.lol?.current),
      lolPeakLabel: clientFmtLol(p.lol?.peak || p.lol?.current),
      valInitialLabel: clientFmtVal(p.val?.initial),
      valCurrentLabel: clientFmtVal(p.val?.current),
      valPeakLabel: clientFmtVal(p.val?.peak || p.val?.current),
      totalClimb,
      totalWins: lw + vw,
      totalLosses: ll + vl,
      totalGames: tg,
      totalWinrate: tg > 0 ? Math.round(((lw + vw) / tg) * 1000) / 10 : 0
    };
  }

  function buildClientState(db) {
    const mode = db.challenge.scoringMode || 'combined';
    const enriched = db.players.map((p) => ({
      ...p,
      avatar: String(p.avatar || 'assets/avatar-rafa.jpg').replace(/^\//, ''),
      metrics: clientComputeMetrics(p, mode)
    }));
    const general = [...enriched].sort((a, b) => b.metrics.totalClimb - a.metrics.totalClimb || b.metrics.totalWinrate - a.metrics.totalWinrate);
    const lol = enriched.filter((p) => p.metrics.playsLol).sort((a, b) => b.metrics.lolDelta - a.metrics.lolDelta);
    const val = enriched.filter((p) => p.metrics.playsVal).sort((a, b) => b.metrics.valDelta - a.metrics.valDelta);
    return {
      challenge: db.challenge,
      players: enriched,
      leaderboards: { general: general.map((p) => p.id), lol: lol.map((p) => p.id), val: val.map((p) => p.id) },
      history: db.history || [],
      matches: [...(db.matches || [])].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 24),
      lastGlobalSyncAt: db.lastGlobalSyncAt,
      syncStatus: db.syncStatus || {
        source: 'OP.GG MCP',
        endpoint: 'https://mcp-api.op.gg/mcp',
        lastAttemptAt: db.lastGlobalSyncAt,
        lastSuccessAt: db.lastGlobalSyncAt,
        error: null
      },
      apiStatus: {
        provider: 'OP.GG MCP',
        endpoint: 'https://mcp-api.op.gg/mcp',
        connected: true,
        syncInProgress: false,
        autoSyncMinutes: 30,
        isStaticPages: true
      },
      catalog: {
        lolTiers: LOL_TIERS, lolDivisions: LOL_DIVISIONS, lolTierLabels: LOL_TIER_LABELS,
        valTiers: VAL_TIERS, valDivisions: VAL_DIVISIONS, valTierLabels: VAL_TIER_LABELS
      }
    };
  }

  async function loadStaticDb() {
    if (staticDb) return staticDb;
    const res = await fetch(`data/challenge.json?t=${Date.now()}`, { cache: 'no-store' });
    const remoteDb = await res.json();
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        // Prefer remote whenever GitHub Actions has synced more recently
        if (!remoteDb.lastGlobalSyncAt || (parsed._savedAt && parsed._savedAt > remoteDb.lastGlobalSyncAt)) {
          staticDb = parsed;
          return staticDb;
        }
      }
    } catch {
      // ignore storage errors
    }
    staticDb = remoteDb;
    return staticDb;
  }

  function saveStaticDb() {
    if (!staticDb) return;
    staticDb._savedAt = new Date().toISOString();
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(staticDb));
    } catch {
      // ignore storage quota errors
    }
  }

  const TIER_COLORS = {
    UNRANKED: { main: '#525b6e', accent: '#8b95a9' },
    IRON: { main: '#5c5452', accent: '#a19693' },
    BRONZE: { main: '#8c5230', accent: '#d28a5c' },
    SILVER: { main: '#7d92a3', accent: '#c4d8e8' },
    GOLD: { main: '#c89b3c', accent: '#f5cf6e' },
    PLATINUM: { main: '#249ea0', accent: '#5eead4' },
    EMERALD: { main: '#16a34a', accent: '#4ade80' },
    DIAMOND: { main: '#3b82f6', accent: '#93c5fd' },
    ASCENDANT: { main: '#10b981', accent: '#6ee7b7' },
    MASTER: { main: '#a855f7', accent: '#e879f9' },
    GRANDMASTER: { main: '#dc2626', accent: '#f87171' },
    IMMORTAL: { main: '#e11d48', accent: '#fb7185' },
    CHALLENGER: { main: '#eab308', accent: '#7dd3fc' },
    RADIANT: { main: '#fde047', accent: '#fef08a' }
  };

  function tierAccentColor(tierRaw) {
    const tier = String(tierRaw || 'UNRANKED').toUpperCase();
    return (TIER_COLORS[tier] || TIER_COLORS.UNRANKED).accent;
  }

  function valRankToTierId(tierRaw, divisionRaw) {
    const tier = String(tierRaw || 'UNRANKED').toUpperCase();
    if (tier === 'RADIANT') return 27;
    const idx = VAL_TIERS.indexOf(tier);
    if (idx < 0 || idx > 7) return null;
    const div = Math.max(1, Math.min(3, Number(divisionRaw || 1)));
    return 3 + idx * 3 + (div - 1);
  }

  let appState = null;
  let activeTab = 'general'; // 'general' | 'lol' | 'val' | 'h2h'
  let chartMetric = 'general'; // 'general' | 'lol' | 'val'
  let isolatedPlayerId = null;
  let selectedSettingsPlayerId = 'p1';
  let h2hLeftId = null;
  let h2hRightId = null;
  let chartHitPoints = [];

  function computeRecentMatchStats(playerId, matches) {
    const list = (matches || []).filter((m) => m.playerId === playerId);
    let wins = 0;
    let kills = 0;
    let deaths = 0;
    let assists = 0;
    let parsedKda = 0;

    for (const m of list) {
      if (m.win) wins++;
      if (typeof m.kda === 'string') {
        const parts = m.kda.split('/').map((s) => Number(s.trim()));
        if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
          kills += parts[0];
          deaths += parts[1];
          assists += parts[2];
          parsedKda++;
        }
      }
    }

    const count = list.length;
    return {
      count,
      wins,
      losses: count - wins,
      recentWr: count > 0 ? Math.round((wins / count) * 100) : null,
      kdaRatio: parsedKda > 0 ? (kills + assists) / Math.max(1, deaths) : null
    };
  }

  // Helpers
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDelta(val, unit = 'PTS') {
    const num = Number(val || 0);
    const sign = num > 0 ? '+' : '';
    return `${sign}${num} ${unit}`;
  }

  function deltaClass(val) {
    const num = Number(val || 0);
    if (num > 0) return 'delta-pos';
    if (num < 0) return 'delta-neg';
    return 'delta-zero';
  }

  function timeAgo(iso) {
    if (!iso) return 'Nunca';
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return 'Hace instantes';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `Hace ${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `Hace ${hrs}h`;
    const days = Math.floor(hrs / 24);
    return `Hace ${days}d`;
  }

  function showToast(message, type = 'info') {
    const region = document.getElementById('toast-region');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    region.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 4500);
  }

  // Official LoL (OP.GG) & Valorant Rank Emblems with authentic tier glow + SVG fallback for Unranked
  function renderRankSvg(tierRaw, game = 'lol', divisionRaw = null) {
    const tier = String(tierRaw || 'UNRANKED').toUpperCase();
    const palette = TIER_COLORS[tier] || TIER_COLORS.UNRANKED;

    if (game === 'lol' && LOL_TIERS.includes(tier)) {
      const url = `https://opgg-static.akamaized.net/images/medals_new/${tier.toLowerCase()}.png`;
      return `<img class="rank-insignia rank-insignia-img" src="${url}" alt="${escapeHtml(tier)}" loading="lazy" style="filter:drop-shadow(0 0 6px ${palette.main}88)" />`;
    }

    if (game === 'val' && VAL_TIERS.includes(tier)) {
      const tierId = valRankToTierId(tier, divisionRaw);
      if (tierId) {
        const url = `https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04/${tierId}/smallicon.png`;
        return `<img class="rank-insignia rank-insignia-img" src="${url}" alt="${escapeHtml(tier)}" loading="lazy" style="filter:drop-shadow(0 0 6px ${palette.main}88)" />`;
      }
    }

    if (game === 'val') {
      return `
        <svg class="rank-insignia" viewBox="0 0 36 36" fill="none" aria-hidden="true">
          <polygon points="18,2 33,13 27,33 9,33 3,13" fill="${palette.main}" fill-opacity="0.22" stroke="${palette.accent}" stroke-width="1.8"/>
          <polygon points="18,8 27,15 23,28 13,28 9,15" fill="${palette.main}" stroke="${palette.accent}" stroke-width="1.1"/>
          <circle cx="18" cy="18" r="3.2" fill="${palette.accent}"/>
        </svg>
      `;
    }

    return `
      <svg class="rank-insignia" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <path d="M18 2L31 8.5V21.5L18 34L5 21.5V8.5L18 2Z" fill="${palette.main}" fill-opacity="0.22" stroke="${palette.accent}" stroke-width="1.8"/>
        <path d="M18 7.5L26 11.8V20.2L18 28.2L10 20.2V11.8L18 7.5Z" fill="${palette.main}" stroke="${palette.accent}" stroke-width="1.1"/>
        <path d="M18 12.5L21.5 18L18 23.5L14.5 18L18 12.5Z" fill="${palette.accent}"/>
      </svg>
    `;
  }

  function renderStreakTag(streak) {
    const n = Number(streak || 0);
    if (n >= 2) {
      return `<span class="streak-tag streak-hot" title="Racha de victorias">▲ ${n}W</span>`;
    }
    if (n <= -2) {
      return `<span class="streak-tag streak-cold" title="Racha de derrotas">▼ ${Math.abs(n)}L</span>`;
    }
    if (n === 1) return `<span class="streak-tag">▲ 1W</span>`;
    if (n === -1) return `<span class="streak-tag">▼ 1L</span>`;
    return `<span class="streak-tag">—</span>`;
  }

  async function handleStaticRequest(url, options = {}) {
    const db = await loadStaticDb();
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};

    if (url === '/api/state') {
      return buildClientState(db);
    }
    if (url === '/api/challenge' && method === 'PUT') {
      Object.assign(db.challenge, body);
      saveStaticDb();
      return { ok: true, state: buildClientState(db) };
    }
    if (url.startsWith('/api/players/') && url.endsWith('/lock-baseline')) {
      const id = url.split('/')[3];
      const p = db.players.find((x) => x.id === id);
      if (p) {
        p.lol.initial = { ...p.lol.current };
        p.lol.peak = { ...p.lol.current };
        p.val.initial = { ...p.val.current };
        p.val.peak = { ...p.val.current };
        saveStaticDb();
      }
      return { ok: true, state: buildClientState(db) };
    }
    if (url.startsWith('/api/players/') && method === 'PUT') {
      const id = url.split('/')[3];
      const p = db.players.find((x) => x.id === id);
      if (p) {
        Object.assign(p, {
          name: body.name ?? p.name,
          riotId: body.riotId ?? p.riotId,
          roleTag: body.roleTag ?? p.roleTag,
          gamesMode: body.gamesMode ?? p.gamesMode,
          lolPlatform: body.lolPlatform ?? p.lolPlatform,
          valRegion: body.valRegion ?? p.valRegion,
          avatar: body.avatar ?? p.avatar
        });
        if (body.lol) p.lol = { ...p.lol, ...body.lol };
        if (body.val) p.val = { ...p.val, ...body.val };
        saveStaticDb();
      }
      return { ok: true, state: buildClientState(db) };
    }
    if (url === '/api/reset-history') {
      const zero = {};
      db.players.forEach((p) => {
        p.lol.initial = { ...p.lol.current };
        p.lol.peak = { ...p.lol.current };
        p.val.initial = { ...p.val.current };
        p.val.peak = { ...p.val.current };
        p.streak = 0;
        zero[p.id] = { lolDelta: 0, valDelta: 0 };
      });
      db.history = [{ timestamp: new Date().toISOString(), label: 'Inicio', snapshots: zero }];
      db.matches = [];
      db.challenge.isDemoData = false;
      saveStaticDb();
      return { ok: true, state: buildClientState(db) };
    }
    if (url === '/api/matches/manual') {
      const p = db.players.find((x) => x.id === body.playerId);
      if (p) {
        if (body.game === 'lol') {
          if (body.win) p.lol.wins++; else p.lol.losses++;
          if (body.newRank) p.lol.current = body.newRank;
        } else {
          if (body.win) p.val.wins++; else p.val.losses++;
          if (body.newRank) p.val.current = body.newRank;
        }
        p.streak = body.win ? (p.streak >= 0 ? p.streak + 1 : 1) : (p.streak <= 0 ? p.streak - 1 : -1);
        db.matches.unshift({
          id: `manual_${Date.now()}`,
          playerId: p.id,
          game: body.game,
          character: body.character || 'Partida',
          win: body.win,
          kda: body.kda || '-',
          delta: body.delta,
          detail: body.detail || '',
          timestamp: new Date().toISOString(),
          source: 'manual'
        });
        saveStaticDb();
      }
      return { ok: true, state: buildClientState(db) };
    }
    if (url.startsWith('/api/sync')) {
      throw new Error(
        'En GitHub Pages los rangos se actualizan automáticamente cada 30m vía OP.GG MCP (GitHub Actions). Abre "OP.GG MCP Activo" para forzar un sync ahora.'
      );
    }
    return buildClientState(db);
  }

  async function apiRequest(url, options = {}) {
    if (isStaticHost) {
      return handleStaticRequest(url, options);
    }
    const relUrl = url.startsWith('/') ? url.slice(1) : url;
    try {
      const res = await fetch(relUrl, {
        headers: { 'Content-Type': 'application/json' },
        ...options
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.status === 404 && url === '/api/state') {
        isStaticHost = true;
        return handleStaticRequest(url, options);
      }
      if (!contentType.includes('application/json')) {
        isStaticHost = true;
        return handleStaticRequest(url, options);
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Error HTTP ${res.status}`);
      }
      return data;
    } catch (err) {
      if (url === '/api/state' && !isStaticHost) {
        isStaticHost = true;
        return handleStaticRequest(url, options);
      }
      throw err;
    }
  }

  function openQuickKeyModal() {
    const { apiStatus, lastGlobalSyncAt } = appState;
    const serverBox = document.getElementById('quick-key-form');
    const ghPagesBox = document.getElementById('quick-key-ghpages');
    const hint = document.getElementById('quick-key-active-hint');

    if (apiStatus.isStaticPages) {
      serverBox.hidden = true;
      ghPagesBox.hidden = false;
      const hasToken = Boolean(getGhToken());
      const configuredBox = document.getElementById('gh-token-configured-box');
      const tokenForm = document.getElementById('gh-token-form');
      if (configuredBox) configuredBox.hidden = !hasToken;
      if (tokenForm) tokenForm.hidden = hasToken;
    } else {
      serverBox.hidden = false;
      ghPagesBox.hidden = true;
      if (hint) {
        hint.textContent = lastGlobalSyncAt
          ? `OP.GG MCP conectado · Último sync: ${timeAgo(lastGlobalSyncAt)}`
          : 'OP.GG MCP conectado · Listo para sincronizar';
      }
    }
    document.getElementById('quick-key-modal').hidden = false;
  }

  // Render Header & Summary Strip
  function renderHeaderAndSummary() {
    const { challenge, players, leaderboards, lastGlobalSyncAt } = appState;

    document.getElementById('challenge-title').textContent = challenge.name || 'InfanteChallenge';
    document.getElementById('challenge-subtitle').textContent =
      challenge.subtitle || 'LoL SoloQ & Valorant Competitivo';

    const demoBadge = document.getElementById('demo-badge');
    demoBadge.hidden = !challenge.isDemoData;

    const statusDot = document.getElementById('api-status-dot');
    const statusLabel = document.getElementById('api-status-label');
    statusDot.classList.add('connected');
    statusLabel.textContent = 'OP.GG MCP Activo';

    document.getElementById('last-sync-label').textContent = lastGlobalSyncAt
      ? `Último sync OP.GG: ${timeAgo(lastGlobalSyncAt)}`
      : 'Sin sincronizar aún';

    // Mode switch buttons
    document
      .getElementById('btn-mode-combined')
      .classList.toggle('active', challenge.scoringMode !== 'best_game');
    document
      .getElementById('btn-mode-best')
      .classList.toggle('active', challenge.scoringMode === 'best_game');

    const byId = Object.fromEntries(players.map((p) => [p.id, p]));

    // General Leader
    const topGeneral = byId[leaderboards.general[0]];
    if (topGeneral) {
      document.getElementById('stat-leader').textContent = `${topGeneral.name} (${formatDelta(
        topGeneral.metrics.totalClimb,
        'PTS'
      )})`;
      document.getElementById('stat-leader-sub').textContent = `${topGeneral.riotId} · ${topGeneral.metrics.totalWinrate}% WR (${topGeneral.metrics.totalGames} partidas)`;
    }

    // LoL Leader
    const topLol = byId[leaderboards.lol[0]];
    if (topLol) {
      document.getElementById('stat-lol-leader').textContent = `${topLol.name} (${formatDelta(
        topLol.metrics.lolDelta,
        'LP'
      )})`;
      document.getElementById('stat-lol-sub').textContent = `${topLol.metrics.lolCurrentLabel} · ${topLol.lol.mainChamp || 'SoloQ'}`;
    }

    // Valorant Leader
    const topVal = byId[leaderboards.val[0]];
    if (topVal) {
      document.getElementById('stat-val-leader').textContent = `${topVal.name} (${formatDelta(
        topVal.metrics.valDelta,
        'RR'
      )})`;
      document.getElementById('stat-val-sub').textContent = `${topVal.metrics.valCurrentLabel} · ${topVal.val.mainAgent || 'Competitivo'}`;
    }

    updateCountdown();
    document.getElementById('stat-prize').textContent =
      challenge.prizePool || 'Gloria eterna entre los 4 amigos';
  }

  function updateCountdown() {
    if (!appState?.challenge?.endDate) return;
    const end = new Date(`${appState.challenge.endDate}T23:59:59`).getTime();
    const diff = end - Date.now();
    const el = document.getElementById('stat-countdown');
    if (diff <= 0) {
      el.textContent = 'Reto Finalizado';
      return;
    }
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const mins = Math.floor((diff / (1000 * 60)) % 60);
    el.textContent = `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  }

  // Render Leaderboard Table (General / LoL / Valorant / H2H)
  function renderLeaderboard() {
    const thead = document.getElementById('leaderboard-thead');
    const tbody = document.getElementById('leaderboard-tbody');
    const scoringWrap = document.getElementById('scoring-switch-wrap');
    const tableScroll = document.getElementById('table-scroll');
    const h2hView = document.getElementById('h2h-view');
    const byId = Object.fromEntries(appState.players.map((p) => [p.id, p]));

    scoringWrap.style.display = activeTab === 'general' ? 'inline-flex' : 'none';

    if (activeTab === 'h2h') {
      if (tableScroll) tableScroll.hidden = true;
      if (h2hView) h2hView.hidden = false;
      renderHeadToHead();
      return;
    }

    if (tableScroll) tableScroll.hidden = false;
    if (h2hView) h2hView.hidden = true;

    if (activeTab === 'general') {
      thead.innerHTML = `
        <tr>
          <th>#</th>
          <th>Jugador</th>
          <th>League of Legends (SoloQ)</th>
          <th>Valorant (Competitivo)</th>
          <th>Winrate Global</th>
          <th>Racha</th>
          <th class="align-right">Subida Neta</th>
        </tr>
      `;

      tbody.innerHTML = appState.leaderboards.general
        .map((id, index) => {
          const p = byId[id];
          const m = p.metrics;
          const pos = index + 1;
          const wrClass = m.totalWinrate >= 55 ? 'high' : m.totalWinrate < 48 ? 'low' : '';
          const totalClass = m.totalClimb > 0 ? 'pos' : m.totalClimb < 0 ? 'neg' : '';

          const lolCol = m.playsLol
            ? `
              <div class="rank-cell">
                ${renderRankSvg(p.lol.current?.tier, 'lol', p.lol.current?.division)}
                <div class="rank-details">
                  <span class="rank-current" style="color:${tierAccentColor(p.lol.current?.tier)}">${escapeHtml(m.lolCurrentLabel)}</span>
                  <span class="rank-from">Inicio: ${escapeHtml(m.lolInitialLabel)} · <strong class="${deltaClass(m.lolDelta)}">${formatDelta(m.lolDelta, 'LP')}</strong></span>
                </div>
              </div>
            `
            : `<span class="rank-from">No participa en LoL</span>`;

          const valCol = m.playsVal
            ? `
              <div class="rank-cell">
                ${renderRankSvg(p.val.current?.tier, 'val', p.val.current?.division)}
                <div class="rank-details">
                  <span class="rank-current" style="color:${tierAccentColor(p.val.current?.tier)}">${escapeHtml(m.valCurrentLabel)}</span>
                  <span class="rank-from">Inicio: ${escapeHtml(m.valInitialLabel)} · <strong class="${deltaClass(m.valDelta)}">${formatDelta(m.valDelta, 'RR')}</strong></span>
                </div>
              </div>
            `
            : `<span class="rank-from">No participa en Valorant</span>`;

          return `
            <tr data-player-id="${escapeHtml(p.id)}">
              <td><span class="pos-badge pos-${pos}">#${pos}</span></td>
              <td>
                <div class="player-cell">
                  <img src="${escapeHtml(p.avatar)}" alt="${escapeHtml(p.name)}" class="player-avatar" />
                  <div class="player-meta">
                    <div class="player-name-row">
                      <span class="player-name">${escapeHtml(p.name)}</span>
                      <span class="riot-tag">${escapeHtml(p.riotId)}</span>
                    </div>
                    <span class="player-role">${escapeHtml(p.roleTag || 'Competidor')}</span>
                  </div>
                </div>
              </td>
              <td>${lolCol}</td>
              <td>${valCol}</td>
              <td>
                <div class="wr-block">
                  <div class="wr-top">
                    <span class="wr-pct">${m.totalWinrate}%</span>
                    <span class="wr-wl">${m.totalWins}V - ${m.totalLosses}D</span>
                  </div>
                  <div class="wr-track">
                    <div class="wr-fill ${wrClass}" style="width: ${Math.min(100, m.totalWinrate)}%"></div>
                  </div>
                </div>
              </td>
              <td>${renderStreakTag(p.streak)}</td>
              <td class="align-right">
                <span class="total-climb-score ${totalClass}">${formatDelta(m.totalClimb, 'PTS')}</span>
                <span class="total-climb-sub">${
                  appState.challenge.scoringMode === 'best_game' ? 'Mejor subida' : 'LP + RR netos'
                }</span>
              </td>
            </tr>
          `;
        })
        .join('');
      return;
    }

    // Single-game Leaderboard (LoL or Valorant)
    const isLol = activeTab === 'lol';
    const unit = isLol ? 'LP' : 'RR';
    const orderedIds = isLol ? appState.leaderboards.lol : appState.leaderboards.val;

    thead.innerHTML = `
      <tr>
        <th>#</th>
        <th>Jugador</th>
        <th>Rango Inicial</th>
        <th>Rango Actual</th>
        <th>Pico del Reto</th>
        <th>${isLol ? 'Main Campeón' : 'Main Agente'}</th>
        <th>Winrate ${isLol ? 'SoloQ' : 'Comp'}</th>
        <th class="align-right">Subida (${unit})</th>
      </tr>
    `;

    tbody.innerHTML = orderedIds
      .map((id, index) => {
        const p = byId[id];
        const m = p.metrics;
        const pos = index + 1;
        const gameData = isLol ? p.lol : p.val;
        const delta = isLol ? m.lolDelta : m.valDelta;
        const initLabel = isLol ? m.lolInitialLabel : m.valInitialLabel;
        const curLabel = isLol ? m.lolCurrentLabel : m.valCurrentLabel;
        const peakLabel = isLol ? m.lolPeakLabel : m.valPeakLabel;
        const wr = isLol ? m.lolWinrate : m.valWinrate;
        const wins = Number(gameData?.wins || 0);
        const losses = Number(gameData?.losses || 0);
        const mainPick = isLol ? p.lol.mainChamp || '—' : p.val.mainAgent || '—';
        const divs = isLol ? m.lolDivisionsClimbed : m.valDivisionsClimbed;
        const wrClass = wr >= 55 ? 'high' : wr < 48 ? 'low' : '';

        return `
          <tr data-player-id="${escapeHtml(p.id)}">
            <td><span class="pos-badge pos-${pos}">#${pos}</span></td>
            <td>
              <div class="player-cell">
                <img src="${escapeHtml(p.avatar)}" alt="${escapeHtml(p.name)}" class="player-avatar" />
                <div class="player-meta">
                  <div class="player-name-row">
                    <span class="player-name">${escapeHtml(p.name)}</span>
                    <span class="riot-tag">${escapeHtml(p.riotId)}</span>
                  </div>
                  <span class="player-role">${isLol ? p.lolPlatform.toUpperCase() : p.valRegion.toUpperCase()}</span>
                </div>
              </div>
            </td>
            <td>
              <div class="rank-cell">
                ${renderRankSvg(gameData?.initial?.tier, isLol ? 'lol' : 'val', gameData?.initial?.division)}
                <span class="rank-from">${escapeHtml(initLabel)}</span>
              </div>
            </td>
            <td>
              <div class="rank-cell">
                ${renderRankSvg(gameData?.current?.tier, isLol ? 'lol' : 'val', gameData?.current?.division)}
                <span class="rank-current" style="color:${tierAccentColor(gameData?.current?.tier)}">${escapeHtml(curLabel)}</span>
              </div>
            </td>
            <td><span class="rank-from">${escapeHtml(peakLabel)}</span></td>
            <td><span class="riot-tag">${escapeHtml(mainPick)}</span></td>
            <td>
              <div class="wr-block">
                <div class="wr-top">
                  <span class="wr-pct">${wr}%</span>
                  <span class="wr-wl">${wins}V - ${losses}D</span>
                </div>
                <div class="wr-track">
                  <div class="wr-fill ${wrClass}" style="width: ${Math.min(100, wr)}%"></div>
                </div>
              </div>
            </td>
            <td class="align-right">
              <span class="delta-pill ${deltaClass(delta)}">${formatDelta(delta, unit)}</span>
              <span class="total-climb-sub">${
                divs > 0 ? `+${divs} div.` : divs < 0 ? `${divs} div.` : 'Misma div.'
              }</span>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // Automatic Challenge Awards Strip (4 live cards)
  function renderAwards() {
    const container = document.getElementById('awards-strip');
    if (!container || !appState?.players?.length) return;

    const byId = Object.fromEntries(appState.players.map((p) => [p.id, p]));
    const generalIds = appState.leaderboards.general || appState.players.map((p) => p.id);

    // 1. MVP de Escalada (#1)
    const mvp = byId[generalIds[0]] || appState.players[0];

    // 2. Mejor KDA Reciente
    let kdaWinner = null;
    let bestKdaStats = null;
    let bestKdaScore = -1;
    for (const p of appState.players) {
      const st = computeRecentMatchStats(p.id, appState.matches);
      if (st.count >= 1 && st.kdaRatio !== null && st.kdaRatio > bestKdaScore) {
        bestKdaScore = st.kdaRatio;
        kdaWinner = p;
        bestKdaStats = st;
      }
    }
    if (!kdaWinner) {
      kdaWinner = [...appState.players].sort((a, b) => b.metrics.totalWinrate - a.metrics.totalWinrate)[0];
      bestKdaStats = computeRecentMatchStats(kdaWinner.id, appState.matches);
    }

    // 3. En Llamas (mejor racha o mejor winrate)
    let hotWinner = [...appState.players]
      .filter((p) => Number(p.streak || 0) > 0)
      .sort((a, b) => Number(b.streak || 0) - Number(a.streak || 0))[0];
    let hotIsStreak = true;
    if (!hotWinner) {
      hotIsStreak = false;
      hotWinner =
        [...appState.players]
          .filter((p) => p.metrics.totalGames > 0)
          .sort((a, b) => b.metrics.totalWinrate - a.metrics.totalWinrate)[0] || mvp;
    }

    // 4. Alerta Castigo (#4)
    const lastId = generalIds[generalIds.length - 1];
    const thirdId = generalIds[Math.max(0, generalIds.length - 2)];
    const lastPlayer = byId[lastId] || appState.players[appState.players.length - 1];
    const thirdPlayer = byId[thirdId] || lastPlayer;
    const gapToThird = Math.max(0, (thirdPlayer?.metrics?.totalClimb || 0) - (lastPlayer?.metrics?.totalClimb || 0));

    const cards = [
      {
        cls: 'award-mvp',
        player: mvp,
        kicker: 'MVP de Escalada',
        stat: formatDelta(mvp.metrics.totalClimb, 'PTS'),
        sub: `LoL ${formatDelta(mvp.metrics.lolDelta, 'LP')} · Val ${formatDelta(mvp.metrics.valDelta, 'RR')}`
      },
      {
        cls: 'award-kda',
        player: kdaWinner,
        kicker: 'Mejor KDA Reciente',
        stat: bestKdaStats?.kdaRatio !== null ? `${bestKdaStats.kdaRatio.toFixed(2)} KDA` : `${kdaWinner.metrics.totalWinrate}% WR`,
        sub:
          bestKdaStats?.count > 0
            ? `${bestKdaStats.wins}V - ${bestKdaStats.losses}D en ${bestKdaStats.count} recientes`
            : `${kdaWinner.metrics.totalWins}V - ${kdaWinner.metrics.totalLosses}D globales`
      },
      {
        cls: 'award-hot',
        player: hotWinner,
        kicker: hotIsStreak ? 'En Llamas (Racha)' : 'Mejor Winrate',
        stat: hotIsStreak ? `▲ ${hotWinner.streak}W` : `${hotWinner.metrics.totalWinrate}% WR`,
        sub: hotIsStreak
          ? `${hotWinner.lol.mainChamp || hotWinner.val.mainAgent || 'SoloQ'} · ${hotWinner.metrics.totalWinrate}% WR`
          : `${hotWinner.metrics.totalWins}V - ${hotWinner.metrics.totalLosses}D en total`
      },
      {
        cls: 'award-danger',
        player: lastPlayer,
        kicker: 'Alerta Castigo (#4)',
        stat: gapToThird > 0 ? `-${gapToThird} PTS vs #3` : 'Empatado #3',
        sub: appState.challenge?.prizePool || 'En zona de castigo'
      }
    ];

    container.innerHTML = cards
      .map(
        (c) => `
        <button type="button" class="award-card ${c.cls}" data-award-player="${escapeHtml(c.player.id)}">
          <img class="award-avatar" src="${escapeHtml(c.player.avatar)}" alt="${escapeHtml(c.player.name)}" />
          <div class="award-meta">
            <span class="award-kicker">${escapeHtml(c.kicker)}</span>
            <div class="award-title">
              <span>${escapeHtml(c.player.name)}</span>
              <span class="award-stat">${escapeHtml(c.stat)}</span>
            </div>
            <span class="award-sub">${escapeHtml(c.sub)}</span>
          </div>
        </button>
      `
      )
      .join('');

    container.querySelectorAll('[data-award-player]').forEach((btn) => {
      btn.onclick = () => openPlayerModal(btn.dataset.awardPlayer);
    });
  }

  // Head-to-Head (1v1) Interactive Comparator
  function renderHeadToHead() {
    const container = document.getElementById('h2h-view');
    if (!container || !appState?.players?.length) return;

    const byId = Object.fromEntries(appState.players.map((p) => [p.id, p]));
    const generalIds = appState.leaderboards.general || appState.players.map((p) => p.id);

    if (!h2hLeftId || !byId[h2hLeftId]) h2hLeftId = generalIds[0];
    if (!h2hRightId || !byId[h2hRightId] || h2hRightId === h2hLeftId) {
      h2hRightId = generalIds.find((id) => id !== h2hLeftId) || generalIds[0];
    }

    const left = byId[h2hLeftId];
    const right = byId[h2hRightId];
    if (!left || !right) return;

    const leftStats = computeRecentMatchStats(left.id, appState.matches);
    const rightStats = computeRecentMatchStats(right.id, appState.matches);

    const diff = left.metrics.totalClimb - right.metrics.totalClimb;
    const winsNeeded = Math.max(1, Math.ceil(Math.abs(diff) / 20));
    let verdictHtml = '';
    if (diff > 0) {
      verdictHtml = `<span><strong>${escapeHtml(left.name)}</strong> domina el duelo sobre <strong>${escapeHtml(right.name)}</strong></span><span class="h2h-verdict-gap">+${diff} PTS de ventaja (~${winsNeeded} victoria${winsNeeded === 1 ? '' : 's'} neta${winsNeeded === 1 ? '' : 's'} para empatar)</span>`;
    } else if (diff < 0) {
      verdictHtml = `<span><strong>${escapeHtml(right.name)}</strong> domina el duelo sobre <strong>${escapeHtml(left.name)}</strong></span><span class="h2h-verdict-gap">+${Math.abs(diff)} PTS de ventaja (~${winsNeeded} victoria${winsNeeded === 1 ? '' : 's'} neta${winsNeeded === 1 ? '' : 's'} para empatar)</span>`;
    } else {
      verdictHtml = `<span><strong>${escapeHtml(left.name)}</strong> y <strong>${escapeHtml(right.name)}</strong> están empatados</span><span class="h2h-verdict-gap">0 PTS de diferencia · La próxima partida define</span>`;
    }

    const buildOptions = (selectedId) =>
      appState.players
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.riotId)})</option>`
        )
        .join('');

    const buildDuelCard = (p, isLeading) => {
      const m = p.metrics;
      return `
        <div class="h2h-card ${isLeading ? 'leading' : ''}">
          <div class="h2h-card-head">
            <div class="h2h-player-id">
              <img class="h2h-avatar" src="${escapeHtml(p.avatar)}" alt="${escapeHtml(p.name)}" style="border-color:${escapeHtml(p.color)}" />
              <div>
                <div class="h2h-player-name">
                  <span>${escapeHtml(p.name)}</span>
                  ${isLeading ? '<span class="h2h-leader-tag">Arriba</span>' : ''}
                </div>
                <div class="riot-tag">${escapeHtml(p.riotId)} · ${escapeHtml(p.roleTag || 'Competidor')}</div>
              </div>
            </div>
            <span class="delta-pill ${deltaClass(m.totalClimb)}">${formatDelta(m.totalClimb, 'PTS')}</span>
          </div>

          <div class="h2h-ranks-grid">
            <div class="h2h-rank-row">
              <div class="rank-cell">
                ${renderRankSvg(p.lol.current?.tier, 'lol', p.lol.current?.division)}
                <div class="rank-details">
                  <span class="rank-current" style="color:${tierAccentColor(p.lol.current?.tier)}">${escapeHtml(m.lolCurrentLabel)}</span>
                  <span class="rank-from">LoL Inicio: ${escapeHtml(m.lolInitialLabel)}</span>
                </div>
              </div>
              <strong class="${deltaClass(m.lolDelta)} mono">${formatDelta(m.lolDelta, 'LP')}</strong>
            </div>

            <div class="h2h-rank-row">
              <div class="rank-cell">
                ${renderRankSvg(p.val.current?.tier, 'val', p.val.current?.division)}
                <div class="rank-details">
                  <span class="rank-current" style="color:${tierAccentColor(p.val.current?.tier)}">${escapeHtml(m.valCurrentLabel)}</span>
                  <span class="rank-from">Val Inicio: ${escapeHtml(m.valInitialLabel)}</span>
                </div>
              </div>
              <strong class="${deltaClass(m.valDelta)} mono">${formatDelta(m.valDelta, 'RR')}</strong>
            </div>
          </div>
        </div>
      `;
    };

    const barMetrics = [
      {
        title: 'Subida Total (PTS)',
        a: left.metrics.totalClimb,
        b: right.metrics.totalClimb,
        fmtA: formatDelta(left.metrics.totalClimb, 'PTS'),
        fmtB: formatDelta(right.metrics.totalClimb, 'PTS')
      },
      {
        title: 'Subida LoL (LP)',
        a: left.metrics.lolDelta,
        b: right.metrics.lolDelta,
        fmtA: formatDelta(left.metrics.lolDelta, 'LP'),
        fmtB: formatDelta(right.metrics.lolDelta, 'LP')
      },
      {
        title: 'Subida Valorant (RR)',
        a: left.metrics.valDelta,
        b: right.metrics.valDelta,
        fmtA: formatDelta(left.metrics.valDelta, 'RR'),
        fmtB: formatDelta(right.metrics.valDelta, 'RR')
      },
      {
        title: 'Winrate Combinado',
        a: left.metrics.totalWinrate,
        b: right.metrics.totalWinrate,
        fmtA: `${left.metrics.totalWinrate}% (${left.metrics.totalGames}P)`,
        fmtB: `${right.metrics.totalWinrate}% (${right.metrics.totalGames}P)`
      },
      {
        title: 'KDA Reciente',
        a: leftStats.kdaRatio ?? 0,
        b: rightStats.kdaRatio ?? 0,
        fmtA: leftStats.kdaRatio !== null ? `${leftStats.kdaRatio.toFixed(2)}` : '—',
        fmtB: rightStats.kdaRatio !== null ? `${rightStats.kdaRatio.toFixed(2)}` : '—'
      }
    ];

    const barsHtml = barMetrics
      .map((row) => {
        const minV = Math.min(row.a, row.b);
        const offset = minV < 0 ? Math.abs(minV) + 10 : 0;
        const adjA = Math.max(0, row.a + offset);
        const adjB = Math.max(0, row.b + offset);
        const sum = adjA + adjB;
        let pctA = sum > 0 ? Math.round((adjA / sum) * 100) : 50;
        pctA = Math.max(12, Math.min(88, pctA));
        const pctB = 100 - pctA;

        return `
          <div class="h2h-bar-row">
            <div class="h2h-bar-labels">
              <span class="h2h-bar-val-left">${escapeHtml(row.fmtA)}</span>
              <span class="h2h-bar-title">${escapeHtml(row.title)}</span>
              <span class="h2h-bar-val-right">${escapeHtml(row.fmtB)}</span>
            </div>
            <div class="h2h-bar-track">
              <div class="h2h-bar-fill-left" style="width:${pctA}%;background:${escapeHtml(left.color)}"></div>
              <div class="h2h-bar-fill-right" style="width:${pctB}%;background:${escapeHtml(right.color)}"></div>
            </div>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="h2h-controls">
        <div class="h2h-select-wrap">
          <select id="h2h-select-left" class="input-control" aria-label="Primer competidor">
            ${buildOptions(left.id)}
          </select>
        </div>
        <span class="h2h-vs-badge">VS</span>
        <div class="h2h-select-wrap">
          <select id="h2h-select-right" class="input-control" aria-label="Segundo competidor">
            ${buildOptions(right.id)}
          </select>
        </div>
        <button type="button" id="h2h-swap-btn" class="btn btn-secondary h2h-swap-btn" title="Intercambiar lados">
          ⇄ Invertir
        </button>
      </div>

      <div class="h2h-verdict">${verdictHtml}</div>

      <div class="h2h-arena">
        ${buildDuelCard(left, diff > 0)}
        ${buildDuelCard(right, diff < 0)}
      </div>

      <div class="h2h-bars">${barsHtml}</div>
    `;

    document.getElementById('h2h-select-left').addEventListener('change', (ev) => {
      const val = ev.target.value;
      if (val === h2hRightId) h2hRightId = h2hLeftId;
      h2hLeftId = val;
      renderHeadToHead();
    });

    document.getElementById('h2h-select-right').addEventListener('change', (ev) => {
      const val = ev.target.value;
      if (val === h2hLeftId) h2hLeftId = h2hRightId;
      h2hRightId = val;
      renderHeadToHead();
    });

    document.getElementById('h2h-swap-btn').addEventListener('click', () => {
      const tmp = h2hLeftId;
      h2hLeftId = h2hRightId;
      h2hRightId = tmp;
      renderHeadToHead();
    });
  }

  // Export High-Resolution Shareable PNG Card (Same-origin assets only -> CORS-safe toBlob)
  function loadImageSafe(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      const timer = setTimeout(() => resolve(null), 3500);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    });
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  async function exportShareCardPng() {
    if (!appState?.players?.length) return;

    const btn = document.getElementById('btn-share-card');
    if (btn) btn.disabled = true;

    try {
      const W = 1200;
      const H = 675;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');

      // Dark esports background
      ctx.fillStyle = '#0c1018';
      ctx.fillRect(0, 0, W, H);

      const goldGlow = ctx.createRadialGradient(140, 80, 10, 140, 80, 460);
      goldGlow.addColorStop(0, 'rgba(200, 155, 60, 0.19)');
      goldGlow.addColorStop(1, 'rgba(200, 155, 60, 0)');
      ctx.fillStyle = goldGlow;
      ctx.fillRect(0, 0, W, H);

      const crimsonGlow = ctx.createRadialGradient(1060, 610, 10, 1060, 610, 440);
      crimsonGlow.addColorStop(0, 'rgba(235, 58, 76, 0.16)');
      crimsonGlow.addColorStop(1, 'rgba(235, 58, 76, 0)');
      ctx.fillStyle = crimsonGlow;
      ctx.fillRect(0, 0, W, H);

      // Load local same-origin images (emblem + 4 avatars)
      const [emblemImg, ...avatarImgs] = await Promise.all([
        loadImageSafe('assets/emblem.jpg'),
        ...appState.players.map((p) => loadImageSafe(p.avatar))
      ]);
      const avatarMap = {};
      appState.players.forEach((p, idx) => {
        avatarMap[p.id] = avatarImgs[idx];
      });

      // Header
      if (emblemImg) {
        ctx.save();
        drawRoundedRectPath(ctx, 48, 36, 58, 58, 12);
        ctx.clip();
        ctx.drawImage(emblemImg, 48, 36, 58, 58);
        ctx.restore();
        drawRoundedRectPath(ctx, 48, 36, 58, 58, 12);
        ctx.strokeStyle = 'rgba(200, 155, 60, 0.55)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.fillStyle = '#f5f2eb';
      ctx.font = '700 32px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText(appState.challenge?.name || 'InfanteChallenge', 124, 62);

      ctx.fillStyle = '#9ea7b8';
      ctx.font = '500 15px "Inter", system-ui, sans-serif';
      ctx.fillText(appState.challenge?.subtitle || 'SoloQ LoL & Valorant Competitivo', 124, 86);

      // Right pill: prize + countdown
      const countdownEl = document.getElementById('stat-countdown');
      const prizeText = `${countdownEl?.textContent || ''} · ${appState.challenge?.prizePool || ''}`.replace(/^ · /, '');
      ctx.font = '600 14px "JetBrains Mono", monospace';
      const pillW = Math.min(480, ctx.measureText(prizeText).width + 32);
      drawRoundedRectPath(ctx, W - 48 - pillW, 44, pillW, 40, 20);
      ctx.fillStyle = 'rgba(200, 155, 60, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(200, 155, 60, 0.42)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#f0cb75';
      ctx.textAlign = 'center';
      ctx.fillText(prizeText, W - 48 - pillW / 2, 69);
      ctx.textAlign = 'left';

      // Player Leaderboard Rows (#1 -> #4)
      const byId = Object.fromEntries(appState.players.map((p) => [p.id, p]));
      const ordered = (appState.leaderboards.general || appState.players.map((p) => p.id)).map((id) => byId[id]);

      const startY = 122;
      const rowH = 114;
      const gapY = 14;

      ordered.forEach((p, idx) => {
        const y = startY + idx * (rowH + gapY);
        const m = p.metrics;
        const pos = idx + 1;

        drawRoundedRectPath(ctx, 48, y, W - 96, rowH, 16);
        ctx.fillStyle = pos === 1 ? 'rgba(30, 35, 48, 0.96)' : 'rgba(20, 25, 35, 0.94)';
        ctx.fill();
        ctx.strokeStyle =
          pos === 1
            ? 'rgba(240, 203, 117, 0.52)'
            : pos === ordered.length
              ? 'rgba(235, 58, 76, 0.40)'
              : 'rgba(220, 230, 255, 0.11)';
        ctx.lineWidth = pos === 1 ? 2 : 1.2;
        ctx.stroke();

        // Rank position #1..#4
        ctx.font = '700 28px "Space Grotesk", system-ui, sans-serif';
        ctx.fillStyle = pos === 1 ? '#f5cf6e' : pos === 2 ? '#c4d8e8' : pos === 3 ? '#d28a5c' : '#f87171';
        ctx.fillText(`#${pos}`, 74, y + 66);

        // Circular avatar
        const avX = 144;
        const avY = y + 23;
        const avSize = 68;
        const avImg = avatarMap[p.id];
        ctx.save();
        ctx.beginPath();
        ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2, 0, Math.PI * 2);
        ctx.clip();
        if (avImg) {
          ctx.drawImage(avImg, avX, avY, avSize, avSize);
        } else {
          ctx.fillStyle = '#252c3b';
          ctx.fillRect(avX, avY, avSize, avSize);
        }
        ctx.restore();
        ctx.beginPath();
        ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2, 0, Math.PI * 2);
        ctx.strokeStyle = p.color || '#c89b3c';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Name & Riot ID & Tag
        ctx.fillStyle = '#f5f2eb';
        ctx.font = '700 23px "Space Grotesk", system-ui, sans-serif';
        ctx.fillText(p.name, 232, y + 48);
        const nameW = ctx.measureText(p.name).width;

        if (pos === 1 || pos === ordered.length) {
          const badgeTxt = pos === 1 ? 'LÍDER #1' : 'CASTIGO #4';
          const bx = 244 + nameW;
          ctx.font = '700 11px "Inter", system-ui, sans-serif';
          const bw = ctx.measureText(badgeTxt).width + 16;
          drawRoundedRectPath(ctx, bx, y + 31, bw, 21, 10);
          ctx.fillStyle = pos === 1 ? 'rgba(245, 207, 110, 0.16)' : 'rgba(248, 113, 113, 0.16)';
          ctx.fill();
          ctx.fillStyle = pos === 1 ? '#f5cf6e' : '#f87171';
          ctx.fillText(badgeTxt, bx + 8, y + 45);
        }

        ctx.fillStyle = '#8b95a9';
        ctx.font = '500 13px "JetBrains Mono", monospace';
        ctx.fillText(`${p.riotId} · ${p.roleTag || 'Competidor'}`, 232, y + 73);

        // LoL Rank block
        const lolColor = tierAccentColor(p.lol.current?.tier);
        ctx.fillStyle = '#7c869b';
        ctx.font = '700 11px "Inter", system-ui, sans-serif';
        ctx.fillText('LOL SOLOQ', 530, y + 36);
        ctx.beginPath();
        ctx.arc(536, y + 54, 5, 0, Math.PI * 2);
        ctx.fillStyle = lolColor;
        ctx.fill();
        ctx.fillStyle = lolColor;
        ctx.font = '700 17px "Space Grotesk", system-ui, sans-serif';
        ctx.fillText(m.lolCurrentLabel, 548, y + 60);
        ctx.fillStyle = m.lolDelta > 0 ? '#4ade80' : m.lolDelta < 0 ? '#f87171' : '#8b95a9';
        ctx.font = '600 13px "JetBrains Mono", monospace';
        ctx.fillText(formatDelta(m.lolDelta, 'LP'), 530, y + 83);

        // Valorant Rank block
        const valColor = tierAccentColor(p.val.current?.tier);
        ctx.fillStyle = '#7c869b';
        ctx.font = '700 11px "Inter", system-ui, sans-serif';
        ctx.fillText('VALORANT', 785, y + 36);
        ctx.beginPath();
        ctx.arc(791, y + 54, 5, 0, Math.PI * 2);
        ctx.fillStyle = valColor;
        ctx.fill();
        ctx.fillStyle = valColor;
        ctx.font = '700 17px "Space Grotesk", system-ui, sans-serif';
        ctx.fillText(m.valCurrentLabel, 803, y + 60);
        ctx.fillStyle = m.valDelta > 0 ? '#4ade80' : m.valDelta < 0 ? '#f87171' : '#8b95a9';
        ctx.font = '600 13px "JetBrains Mono", monospace';
        ctx.fillText(formatDelta(m.valDelta, 'RR'), 785, y + 83);

        // Right-aligned Total Climb pill
        const totalStr = formatDelta(m.totalClimb, 'PTS');
        drawRoundedRectPath(ctx, W - 210, y + 29, 138, 56, 12);
        ctx.fillStyle =
          m.totalClimb > 0
            ? 'rgba(52, 211, 153, 0.14)'
            : m.totalClimb < 0
              ? 'rgba(248, 113, 113, 0.14)'
              : 'rgba(139, 149, 169, 0.10)';
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.fillStyle = m.totalClimb > 0 ? '#4ade80' : m.totalClimb < 0 ? '#f87171' : '#cbd5e1';
        ctx.font = '700 21px "JetBrains Mono", monospace';
        ctx.fillText(totalStr, W - 141, y + 65);
        ctx.textAlign = 'left';
      });

      // Footer
      ctx.fillStyle = '#6f7a8e';
      ctx.font = '500 13px "JetBrains Mono", monospace';
      const nowStr = new Date().toLocaleDateString('es-CO', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
      ctx.fillText(`Sincronizado vía OP.GG MCP · ${nowStr}`, 48, H - 24);
      ctx.textAlign = 'right';
      ctx.fillText('anothersam-c.github.io/infante-challenge', W - 48, H - 24);
      ctx.textAlign = 'left';

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('No se pudo generar la imagen PNG.');

      // Download PNG
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'InfanteChallenge-ranking.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      // Try copying to clipboard for instant paste in WhatsApp/Discord
      let copied = false;
      try {
        if (navigator.clipboard && window.ClipboardItem) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          copied = true;
        }
      } catch {
        copied = false;
      }

      showToast(
        copied
          ? '¡Imagen PNG descargada y copiada al portapapeles! Lista para pegar en Discord o WhatsApp.'
          : '¡Imagen PNG descargada (InfanteChallenge-ranking.png)! Lista para compartir.',
        'success'
      );
    } catch (err) {
      showToast(`No se pudo generar el PNG: ${err.message}`, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // Interactive Multi-Line Progression Chart on Canvas
  function getSnapshotScore(snap, player) {
    if (!snap) return 0;
    const lolD = Number(snap.lolDelta || 0);
    const valD = Number(snap.valDelta || 0);
    if (chartMetric === 'lol') return lolD;
    if (chartMetric === 'val') return valD;

    if (player.gamesMode === 'lol') return lolD;
    if (player.gamesMode === 'val') return valD;
    if (appState.challenge.scoringMode === 'best_game') return Math.max(lolD, valD);
    return lolD + valD;
  }

  function renderChartLegend() {
    const container = document.getElementById('chart-legend');
    container.innerHTML = appState.players
      .map((p) => {
        const dimmed = isolatedPlayerId && isolatedPlayerId !== p.id ? 'dimmed' : '';
        return `
          <button type="button" class="legend-item ${dimmed}" data-legend-player="${escapeHtml(p.id)}">
            <span class="legend-swatch" style="background:${escapeHtml(p.color)}"></span>
            <span>${escapeHtml(p.name)}</span>
          </button>
        `;
      })
      .join('');
  }

  function drawClimbChart(hoverIndex = null) {
    const canvas = document.getElementById('climb-canvas');
    const wrap = document.getElementById('canvas-wrap');
    if (!canvas || !wrap || !appState) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = wrap.getBoundingClientRect();
    const width = Math.max(280, rect.width - 36);
    const height = Math.max(220, rect.height - 28);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const history = appState.history || [];
    if (history.length === 0) return;

    const pad = { top: 18, right: 22, bottom: 30, left: 48 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    // Collect min/max values
    let minVal = 0;
    let maxVal = 100;
    for (const pt of history) {
      for (const p of appState.players) {
        const v = getSnapshotScore(pt.snapshots?.[p.id], p);
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }
    const rangePad = Math.max(30, Math.round((maxVal - minVal) * 0.12));
    minVal = Math.floor((minVal - rangePad) / 25) * 25;
    maxVal = Math.ceil((maxVal + rangePad) / 25) * 25;
    if (maxVal === minVal) maxVal = minVal + 100;

    const xFor = (i) =>
      history.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (history.length - 1)) * plotW;
    const yFor = (v) => pad.top + plotH - ((v - minVal) / (maxVal - minVal)) * plotH;

    // Horizontal reference lines (clean subtle ticks, not a background grid mesh)
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const steps = 4;
    for (let s = 0; s <= steps; s++) {
      const val = Math.round(minVal + ((maxVal - minVal) * s) / steps);
      const y = yFor(val);
      ctx.strokeStyle = val === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.05)';
      ctx.lineWidth = val === 0 ? 1.2 : 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(165, 174, 192, 0.72)';
      ctx.fillText(val > 0 ? `+${val}` : `${val}`, pad.left - 8, y);
    }

    // X-axis labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const stride = Math.max(1, Math.ceil(history.length / 7));
    history.forEach((pt, idx) => {
      if (idx % stride === 0 || idx === history.length - 1) {
        ctx.fillStyle = 'rgba(165, 174, 192, 0.72)';
        ctx.fillText(pt.label || `#${idx + 1}`, xFor(idx), height - pad.bottom + 9);
      }
    });

    // Hover vertical guide
    if (hoverIndex !== null && history[hoverIndex]) {
      const hx = xFor(hoverIndex);
      ctx.strokeStyle = 'rgba(214, 163, 71, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, height - pad.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Store x coordinates for mouse hover detection
    chartHitPoints = history.map((_, idx) => xFor(idx));

    // Draw each friend's progression curve
    for (const player of appState.players) {
      const isDimmed = isolatedPlayerId && isolatedPlayerId !== player.id;
      ctx.save();
      ctx.globalAlpha = isDimmed ? 0.18 : 1;
      ctx.strokeStyle = player.color || '#E5B85C';
      ctx.lineWidth = isolatedPlayerId === player.id ? 3 : 2.3;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      ctx.beginPath();
      history.forEach((pt, idx) => {
        const val = getSnapshotScore(pt.snapshots?.[player.id], player);
        const x = xFor(idx);
        const y = yFor(val);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Draw data nodes
      history.forEach((pt, idx) => {
        const val = getSnapshotScore(pt.snapshots?.[player.id], player);
        const x = xFor(idx);
        const y = yFor(val);
        const isHovered = hoverIndex === idx;
        ctx.beginPath();
        ctx.arc(x, y, isHovered ? 5 : 3, 0, Math.PI * 2);
        ctx.fillStyle = isHovered ? '#ffffff' : player.color;
        ctx.fill();
        if (isHovered) {
          ctx.lineWidth = 2;
          ctx.strokeStyle = player.color;
          ctx.stroke();
        }
      });

      ctx.restore();
    }
  }

  // Render Recent Matches Feed
  function renderMatchesFeed() {
    const gameFilter = document.getElementById('feed-game-filter').value;
    const playerFilter = document.getElementById('feed-player-filter').value;
    const listEl = document.getElementById('matches-list');
    const byId = Object.fromEntries(appState.players.map((p) => [p.id, p]));

    // Sync player dropdown options preserving current selection
    const pSelect = document.getElementById('feed-player-filter');
    const prevVal = pSelect.value || 'all';
    pSelect.innerHTML =
      `<option value="all">Los 4 amigos</option>` +
      appState.players
        .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`)
        .join('');
    pSelect.value = appState.players.some((p) => p.id === prevVal) ? prevVal : 'all';

    const filtered = (appState.matches || []).filter((m) => {
      if (gameFilter !== 'all' && m.game !== gameFilter) return false;
      if (playerFilter !== 'all' && m.playerId !== playerFilter) return false;
      return true;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="empty-feed">No hay partidas registradas para este filtro todavía.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((m) => {
        const p = byId[m.playerId];
        if (!p) return '';
        const unit = m.game === 'lol' ? 'LP' : 'RR';
        const badgeClass = m.game === 'lol' ? 'badge-lol' : 'badge-val';
        const badgeText = m.game === 'lol' ? 'LOL' : 'VAL';
        const outcomeClass = m.win ? 'outcome-win' : 'outcome-loss';
        const deltaText =
          m.delta !== null && m.delta !== undefined
            ? `${m.delta > 0 ? '+' : ''}${m.delta} ${unit}`
            : m.win
              ? 'VICTORIA'
              : 'DERROTA';

        return `
          <div class="match-item">
            <div class="match-left">
              <img src="${escapeHtml(p.avatar)}" alt="${escapeHtml(p.name)}" class="match-avatar" />
              <div class="match-info">
                <div class="match-top-line">
                  <span class="game-badge ${badgeClass}">${badgeText}</span>
                  <span class="match-player">${escapeHtml(p.name)}</span>
                  <span class="match-char">· ${escapeHtml(m.character)}</span>
                </div>
                <div class="match-sub-line">
                  KDA ${escapeHtml(m.kda)} · ${escapeHtml(m.detail || '')}
                </div>
              </div>
            </div>
            <div class="match-right">
              <span class="match-outcome ${outcomeClass}">${escapeHtml(deltaText)}</span>
              <span class="match-time">${timeAgo(m.timestamp)}</span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Player Detail Modal
  function openPlayerModal(playerId) {
    const p = appState.players.find((x) => x.id === playerId);
    if (!p) return;
    const m = p.metrics;

    document.getElementById('player-modal-hero').innerHTML = `
      <img src="${escapeHtml(p.avatar)}" alt="${escapeHtml(p.name)}" />
      <div>
        <div class="player-name-row">
          <h2 id="player-modal-name" class="modal-title">${escapeHtml(p.name)}</h2>
          <span class="riot-tag">${escapeHtml(p.riotId)}</span>
        </div>
        <p class="modal-subtitle">
          ${escapeHtml(p.roleTag || 'Competidor')} · Escalada Total:
          <strong class="${deltaClass(m.totalClimb)}">${formatDelta(m.totalClimb, 'PTS')}</strong>
        </p>
      </div>
    `;

    const syncWarning = p.syncError
      ? `<div class="info-callout" style="margin-bottom:14px;color:hsl(355,85%,76%)">${escapeHtml(p.syncError)}</div>`
      : '';

    document.getElementById('player-modal-body').innerHTML = `
      ${syncWarning}
      <div class="player-cards-split">
        <div class="game-stat-box">
          <div class="game-stat-head">
            <span class="game-badge badge-lol">LEAGUE OF LEGENDS (${escapeHtml(p.lolPlatform.toUpperCase())})</span>
            <span class="delta-pill ${deltaClass(m.lolDelta)}">${formatDelta(m.lolDelta, 'LP')}</span>
          </div>
          <div class="rank-cell" style="margin-bottom:12px">
            ${renderRankSvg(p.lol.current?.tier, 'lol', p.lol.current?.division)}
            <div class="rank-details">
              <span class="rank-current" style="color:${tierAccentColor(p.lol.current?.tier)}">${escapeHtml(m.lolCurrentLabel)}</span>
              <span class="rank-from">Campeón principal: ${escapeHtml(p.lol.mainChamp || '—')}</span>
            </div>
          </div>
          <div class="stat-kv-row"><span>Rango Inicial</span><strong>${escapeHtml(m.lolInitialLabel)}</strong></div>
          <div class="stat-kv-row"><span>Pico en el Reto</span><strong>${escapeHtml(m.lolPeakLabel)}</strong></div>
          <div class="stat-kv-row"><span>Récord SoloQ</span><strong>${p.lol.wins}V - ${p.lol.losses}D (${m.lolWinrate}%)</strong></div>
        </div>

        <div class="game-stat-box">
          <div class="game-stat-head">
            <span class="game-badge badge-val">VALORANT (${escapeHtml(p.valRegion.toUpperCase())})</span>
            <span class="delta-pill ${deltaClass(m.valDelta)}">${formatDelta(m.valDelta, 'RR')}</span>
          </div>
          <div class="rank-cell" style="margin-bottom:12px">
            ${renderRankSvg(p.val.current?.tier, 'val', p.val.current?.division)}
            <div class="rank-details">
              <span class="rank-current" style="color:${tierAccentColor(p.val.current?.tier)}">${escapeHtml(m.valCurrentLabel)}</span>
              <span class="rank-from">Agente principal: ${escapeHtml(p.val.mainAgent || '—')}</span>
            </div>
          </div>
          <div class="stat-kv-row"><span>Rango Inicial</span><strong>${escapeHtml(m.valInitialLabel)}</strong></div>
          <div class="stat-kv-row"><span>Pico en el Reto</span><strong>${escapeHtml(m.valPeakLabel)}</strong></div>
          <div class="stat-kv-row"><span>Récord Competitivo</span><strong>${p.val.wins}V - ${p.val.losses}D (${m.valWinrate}%)</strong></div>
        </div>
      </div>

      <div class="modal-footer" style="justify-content:space-between;flex-wrap:wrap">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-modal-lock-baseline" data-pid="${escapeHtml(p.id)}">
          Fijar rango actual como Inicial (0 PTS)
        </button>
        <div style="display:flex;gap:8px">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-modal-edit-player" data-pid="${escapeHtml(p.id)}">
            Editar Perfil / Rangos
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-modal-sync-player" data-pid="${escapeHtml(p.id)}">
            Sincronizar Riot API
          </button>
        </div>
      </div>
    `;

    document.getElementById('player-modal').hidden = false;

    document.getElementById('btn-modal-edit-player').onclick = () => {
      document.getElementById('player-modal').hidden = true;
      selectedSettingsPlayerId = p.id;
      openSettingsModal('players');
    };

    document.getElementById('btn-modal-lock-baseline').onclick = async () => {
      try {
        const res = await apiRequest(`/api/players/${p.id}/lock-baseline`, { method: 'POST' });
        appState = res.state;
        renderAll();
        openPlayerModal(p.id);
        showToast(`Rango inicial de ${p.name} fijado a su rango actual.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };

    document.getElementById('btn-modal-sync-player').onclick = async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Sincronizando…';
      try {
        const res = await apiRequest(`/api/sync/${p.id}`, { method: 'POST' });
        appState = res.state;
        renderAll();
        openPlayerModal(p.id);
        showToast(`${p.name} sincronizado con Riot API.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Sincronizar Riot API';
      }
    };
  }

  // Settings Modal (4 Friends + Riot API + Rules)
  function buildTierOptions(game, selectedTier) {
    const tiers = game === 'lol' ? ['UNRANKED', ...appState.catalog.lolTiers] : ['UNRANKED', ...appState.catalog.valTiers];
    const labels = game === 'lol' ? appState.catalog.lolTierLabels : appState.catalog.valTierLabels;
    return tiers
      .map(
        (t) =>
          `<option value="${t}" ${t === selectedTier ? 'selected' : ''}>${escapeHtml(labels[t] || t)}</option>`
      )
      .join('');
  }

  function buildDivisionOptions(game, selectedDiv) {
    const divs = game === 'lol' ? appState.catalog.lolDivisions : appState.catalog.valDivisions;
    return divs
      .map((d) => `<option value="${d}" ${String(d) === String(selectedDiv) ? 'selected' : ''}>${d}</option>`)
      .join('');
  }

  function renderSettingsPlayerEditor() {
    const tabsEl = document.getElementById('settings-player-tabs');
    tabsEl.innerHTML = appState.players
      .map((p) => {
        const active = p.id === selectedSettingsPlayerId ? 'active' : '';
        return `
          <button type="button" class="psel-btn ${active}" data-psel="${escapeHtml(p.id)}">
            <img src="${escapeHtml(p.avatar)}" alt="${escapeHtml(p.name)}" />
            <div style="min-width:0">
              <div style="font-weight:700;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.name)}</div>
              <div class="mono" style="font-size:0.7rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.riotId)}</div>
            </div>
          </button>
        `;
      })
      .join('');

    tabsEl.querySelectorAll('[data-psel]').forEach((btn) => {
      btn.onclick = () => {
        selectedSettingsPlayerId = btn.dataset.psel;
        renderSettingsPlayerEditor();
      };
    });

    const p = appState.players.find((x) => x.id === selectedSettingsPlayerId) || appState.players[0];
    const form = document.getElementById('player-edit-form');

    form.innerHTML = `
      <div class="form-row-3">
        <label class="field-label">
          <span>Nombre del Amigo</span>
          <input type="text" id="pe-name" class="input-control" value="${escapeHtml(p.name)}" required />
        </label>
        <label class="field-label">
          <span>Riot ID (Nombre#TAG)</span>
          <input type="text" id="pe-riotid" class="input-control mono" value="${escapeHtml(p.riotId)}" placeholder="Ej. Infante#LAN" required />
        </label>
        <label class="field-label">
          <span>Rol / Apodo</span>
          <input type="text" id="pe-role" class="input-control" value="${escapeHtml(p.roleTag || '')}" placeholder="Mid / Duelista" />
        </label>
      </div>

      <div class="form-row-4">
        <label class="field-label">
          <span>Juegos en el Reto</span>
          <select id="pe-gamesmode" class="input-control">
            <option value="both" ${p.gamesMode === 'both' ? 'selected' : ''}>Ambos (LoL + Valorant)</option>
            <option value="lol" ${p.gamesMode === 'lol' ? 'selected' : ''}>Solo League of Legends</option>
            <option value="val" ${p.gamesMode === 'val' ? 'selected' : ''}>Solo Valorant</option>
          </select>
        </label>
        <label class="field-label">
          <span>Servidor LoL</span>
          <select id="pe-lolplatform" class="input-control">
            <option value="la1" ${p.lolPlatform === 'la1' ? 'selected' : ''}>LAN (LA1)</option>
            <option value="la2" ${p.lolPlatform === 'la2' ? 'selected' : ''}>LAS (LA2)</option>
            <option value="na1" ${p.lolPlatform === 'na1' ? 'selected' : ''}>NA (NA1)</option>
            <option value="br1" ${p.lolPlatform === 'br1' ? 'selected' : ''}>Brasil (BR1)</option>
            <option value="euw1" ${p.lolPlatform === 'euw1' ? 'selected' : ''}>EUW (EUW1)</option>
          </select>
        </label>
        <label class="field-label">
          <span>Región Valorant</span>
          <select id="pe-valregion" class="input-control">
            <option value="latam" ${p.valRegion === 'latam' ? 'selected' : ''}>LATAM</option>
            <option value="na" ${p.valRegion === 'na' ? 'selected' : ''}>NA</option>
            <option value="br" ${p.valRegion === 'br' ? 'selected' : ''}>BR</option>
            <option value="eu" ${p.valRegion === 'eu' ? 'selected' : ''}>EU</option>
          </select>
        </label>
        <div class="field-label">
          <span>Avatar</span>
          <div class="avatar-choices" id="pe-avatars">
            ${AVATAR_PRESETS.map(
              (src) => `
              <button type="button" class="avatar-option ${p.avatar === src ? 'selected' : ''}" data-avatar="${src}">
                <img src="${src}" alt="Avatar" />
              </button>
            `
            ).join('')}
          </div>
          <input type="hidden" id="pe-avatar-val" value="${escapeHtml(p.avatar)}" />
        </div>
      </div>

      <!-- LoL Initial & Current Ranks -->
      <div class="game-config-section">
        <div class="subsection-header">
          <span class="subsection-title">League of Legends · Rango Inicial vs Actual</span>
          <span class="riot-tag">Campeón: <input type="text" id="pe-lol-champ" value="${escapeHtml(p.lol.mainChamp || '')}" style="background:transparent;border:none;color:inherit;width:85px;font-family:inherit" placeholder="Sylas" /></span>
        </div>
        <div class="form-row-3">
          <label class="field-label">
            <span>Liga Inicial (Día 0)</span>
            <select id="pe-lol-init-tier" class="input-control">${buildTierOptions('lol', p.lol.initial?.tier)}</select>
          </label>
          <label class="field-label">
            <span>División Inicial</span>
            <select id="pe-lol-init-div" class="input-control">${buildDivisionOptions('lol', p.lol.initial?.division)}</select>
          </label>
          <label class="field-label">
            <span>LP Iniciales</span>
            <input type="number" id="pe-lol-init-lp" class="input-control" value="${Number(p.lol.initial?.lp || 0)}" min="0" max="2000" />
          </label>
        </div>
        <div class="form-row-3">
          <label class="field-label">
            <span>Liga Actual</span>
            <select id="pe-lol-cur-tier" class="input-control">${buildTierOptions('lol', p.lol.current?.tier)}</select>
          </label>
          <label class="field-label">
            <span>División Actual</span>
            <select id="pe-lol-cur-div" class="input-control">${buildDivisionOptions('lol', p.lol.current?.division)}</select>
          </label>
          <label class="field-label">
            <span>LP Actuales</span>
            <input type="number" id="pe-lol-cur-lp" class="input-control" value="${Number(p.lol.current?.lp || 0)}" min="0" max="2000" />
          </label>
        </div>
      </div>

      <!-- Valorant Initial & Current Ranks -->
      <div class="game-config-section">
        <div class="subsection-header">
          <span class="subsection-title">Valorant · Rango Inicial vs Actual</span>
          <span class="riot-tag">Agente: <input type="text" id="pe-val-agent" value="${escapeHtml(p.val.mainAgent || '')}" style="background:transparent;border:none;color:inherit;width:85px;font-family:inherit" placeholder="Jett" /></span>
        </div>
        <div class="form-row-3">
          <label class="field-label">
            <span>Liga Inicial (Día 0)</span>
            <select id="pe-val-init-tier" class="input-control">${buildTierOptions('val', p.val.initial?.tier)}</select>
          </label>
          <label class="field-label">
            <span>División Inicial</span>
            <select id="pe-val-init-div" class="input-control">${buildDivisionOptions('val', p.val.initial?.division)}</select>
          </label>
          <label class="field-label">
            <span>RR Iniciales</span>
            <input type="number" id="pe-val-init-rr" class="input-control" value="${Number(p.val.initial?.rr || 0)}" min="0" max="1000" />
          </label>
        </div>
        <div class="form-row-3">
          <label class="field-label">
            <span>Liga Actual</span>
            <select id="pe-val-cur-tier" class="input-control">${buildTierOptions('val', p.val.current?.tier)}</select>
          </label>
          <label class="field-label">
            <span>División Actual</span>
            <select id="pe-val-cur-div" class="input-control">${buildDivisionOptions('val', p.val.current?.division)}</select>
          </label>
          <label class="field-label">
            <span>RR Actuales</span>
            <input type="number" id="pe-val-cur-rr" class="input-control" value="${Number(p.val.current?.rr || 0)}" min="0" max="1000" />
          </label>
        </div>
      </div>

      <div class="modal-footer" style="justify-content:space-between;flex-wrap:wrap">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-secondary" id="btn-export-json" title="Descarga data/challenge.json con los 4 perfiles actuales">
            Exportar JSON
          </button>
          ${appState.apiStatus.isStaticPages ? `<button type="button" class="btn btn-secondary" id="btn-publish-global" title="Guarda los cambios en GitHub para que los vean los 4 amigos">Publicar para todos</button>` : ''}
        </div>
        <button type="submit" class="btn btn-primary" id="btn-save-player">
          Guardar Cambios de ${escapeHtml(p.name)}
        </button>
      </div>
    `;

    form.querySelectorAll('[data-avatar]').forEach((btn) => {
      btn.onclick = () => {
        form.querySelectorAll('[data-avatar]').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        document.getElementById('pe-avatar-val').value = btn.dataset.avatar;
      };
    });

    const publishGlobalBtn = document.getElementById('btn-publish-global');
    if (publishGlobalBtn) {
      publishGlobalBtn.onclick = async () => {
        const token = getGhToken();
        if (!token) {
          openQuickKeyModal();
          showToast('Pega primero tu Token de GitHub para publicar cambios para todos.', 'info');
          return;
        }
        publishGlobalBtn.disabled = true;
        publishGlobalBtn.textContent = 'Publicando…';
        try {
          const payload = {
            challenge: appState.challenge,
            players: appState.players.map(({ metrics, ...rest }) => rest),
            history: appState.history,
            matches: appState.matches,
            lastGlobalSyncAt: appState.lastGlobalSyncAt,
            syncStatus: appState.syncStatus
          };
          const headers = {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json'
          };
          const getRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/data/challenge.json`, { headers });
          if (!getRes.ok) throw new Error(`GitHub rechazó la lectura (HTTP ${getRes.status}). Verifica el permiso Contents.`);
          const fileMeta = await getRes.json();
          const jsonStr = JSON.stringify(payload, null, 2) + '\n';
          const b64 = btoa(unescape(encodeURIComponent(jsonStr)));
          const putRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/data/challenge.json`, {
            method: 'PUT',
            headers,
            body: JSON.stringify({
              message: 'chore: actualizar configuración/jugadores desde la web',
              content: b64,
              sha: fileMeta.sha,
              branch: 'main'
            })
          });
          if (!putRes.ok) throw new Error(`GitHub rechazó el guardado (HTTP ${putRes.status}). Verifica el permiso Contents: Read & write.`);
          showToast('¡Cambios publicados en GitHub! Se desplegarán para todos en ~25s.', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          publishGlobalBtn.disabled = false;
          publishGlobalBtn.textContent = 'Publicar para todos';
        }
      };
    }

    document.getElementById('btn-export-json').onclick = () => {
      const exportPayload = {
        challenge: appState.challenge,
        players: appState.players.map(({ metrics, ...rest }) => rest),
        history: appState.history,
        matches: appState.matches,
        lastGlobalSyncAt: appState.lastGlobalSyncAt
      };
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'challenge.json';
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('Archivo challenge.json descargado.', 'success');
    };
  }

  function openSettingsModal(initialTab = 'players') {
    switchSettingsTab(initialTab);
    renderSettingsPlayerEditor();

    // Populate OP.GG MCP status
    const { challenge, lastGlobalSyncAt } = appState;
    const statusEl = document.getElementById('opgg-status-text');
    const lastSyncEl = document.getElementById('opgg-last-sync-text');
    if (statusEl) statusEl.textContent = 'Conectado · Sin API Key';
    if (lastSyncEl) lastSyncEl.textContent = lastGlobalSyncAt ? timeAgo(lastGlobalSyncAt) : 'Sin sincronizar aún';

    // Populate Rules form
    document.getElementById('rule-name').value = challenge.name || '';
    document.getElementById('rule-subtitle').value = challenge.subtitle || '';
    document.getElementById('rule-start').value = challenge.startDate || '';
    document.getElementById('rule-end').value = challenge.endDate || '';
    document.getElementById('rule-autosync').value = challenge.autoSyncMinutes || 5;
    document.getElementById('rule-scoring').value = challenge.scoringMode || 'combined';
    document.getElementById('rule-prize').value = challenge.prizePool || '';

    document.getElementById('settings-modal').hidden = false;
  }

  function switchSettingsTab(tabName) {
    ['players', 'api', 'rules'].forEach((t) => {
      document.getElementById(`stab-${t}`).classList.toggle('active', t === tabName);
      document.getElementById(`spanel-${t}`).hidden = t !== tabName;
    });
  }

  // Manual Match Modal Helpers
  function syncManualMatchRankSelectors() {
    const playerId = document.getElementById('mm-player').value;
    const game = document.getElementById('mm-game').value;
    const p = appState.players.find((x) => x.id === playerId) || appState.players[0];
    if (!p) return;

    const cur = game === 'lol' ? p.lol.current : p.val.current;
    document.getElementById('mm-tier').innerHTML = buildTierOptions(game, cur?.tier || 'GOLD');
    document.getElementById('mm-division').innerHTML = buildDivisionOptions(
      game,
      cur?.division || (game === 'lol' ? 'IV' : 1)
    );
    document.getElementById('mm-points-label').textContent =
      game === 'lol' ? 'LP Actuales' : 'RR Actuales';
    document.getElementById('mm-points').value =
      game === 'lol' ? Number(cur?.lp || 0) : Number(cur?.rr || 0);
    document.getElementById('mm-character').value =
      game === 'lol' ? p.lol.mainChamp || '' : p.val.mainAgent || '';
  }

  function openManualMatchModal() {
    const pSel = document.getElementById('mm-player');
    pSel.innerHTML = appState.players
      .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${escapeHtml(p.riotId)})</option>`)
      .join('');
    syncManualMatchRankSelectors();
    document.getElementById('match-modal').hidden = false;
  }

  function renderAll() {
    if (!appState) return;
    renderHeaderAndSummary();
    renderLeaderboard();
    renderAwards();
    renderChartLegend();
    drawClimbChart();
    renderMatchesFeed();
  }

  // Event Wiring
  function bindEvents() {
    // Main Leaderboard Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
        });
        // Sync chart metric only when tab matches a chart series (general / lol / val)
        if (['general', 'lol', 'val'].includes(activeTab)) {
          chartMetric = activeTab;
          document.querySelectorAll('[data-metric]').forEach((pill) => {
            pill.classList.toggle('active', pill.dataset.metric === chartMetric);
          });
          drawClimbChart();
        }
        renderLeaderboard();
      });
    });

    // Quick Scoring Mode Chips
    ['btn-mode-combined', 'btn-mode-best'].forEach((id) => {
      document.getElementById(id).addEventListener('click', async (ev) => {
        const scoringMode = ev.currentTarget.dataset.mode;
        try {
          const res = await apiRequest('/api/challenge', {
            method: 'PUT',
            body: JSON.stringify({ scoringMode })
          });
          appState = res.state;
          renderAll();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    // Leaderboard Row Click -> Player Detail Modal
    document.getElementById('leaderboard-tbody').addEventListener('click', (ev) => {
      const row = ev.target.closest('tr[data-player-id]');
      if (row) openPlayerModal(row.dataset.playerId);
    });

    // Chart Metric Pills
    document.querySelectorAll('[data-metric]').forEach((pill) => {
      pill.addEventListener('click', () => {
        chartMetric = pill.dataset.metric;
        document.querySelectorAll('[data-metric]').forEach((p) => p.classList.toggle('active', p === pill));
        drawClimbChart();
      });
    });

    // Chart Legend Isolate Toggle
    document.getElementById('chart-legend').addEventListener('click', (ev) => {
      const item = ev.target.closest('[data-legend-player]');
      if (!item) return;
      const pid = item.dataset.legendPlayer;
      isolatedPlayerId = isolatedPlayerId === pid ? null : pid;
      renderChartLegend();
      drawClimbChart();
    });

    // Chart Hover Tooltip
    const canvas = document.getElementById('climb-canvas');
    const tooltip = document.getElementById('chart-tooltip');
    canvas.addEventListener('mousemove', (ev) => {
      if (!appState?.history?.length || !chartHitPoints.length) return;
      const rect = canvas.getBoundingClientRect();
      const mouseX = ev.clientX - rect.left;

      let closestIdx = 0;
      let minDist = Infinity;
      chartHitPoints.forEach((px, idx) => {
        const d = Math.abs(px - mouseX);
        if (d < minDist) {
          minDist = d;
          closestIdx = idx;
        }
      });

      drawClimbChart(closestIdx);
      const pt = appState.history[closestIdx];
      const unit = chartMetric === 'lol' ? 'LP' : chartMetric === 'val' ? 'RR' : 'PTS';
      const rows = [...appState.players]
        .map((p) => ({
          name: p.name,
          color: p.color,
          val: getSnapshotScore(pt.snapshots?.[p.id], p)
        }))
        .sort((a, b) => b.val - a.val)
        .map(
          (r) => `
          <div class="tooltip-row">
            <span class="tooltip-name"><span class="legend-swatch" style="background:${escapeHtml(r.color)}"></span>${escapeHtml(r.name)}</span>
            <span class="mono">${r.val > 0 ? '+' : ''}${r.val} ${unit}</span>
          </div>
        `
        )
        .join('');

      tooltip.innerHTML = `<div class="tooltip-title">${escapeHtml(pt.label)}</div>${rows}`;
      tooltip.hidden = false;

      const leftPos = Math.min(rect.width - 190, Math.max(12, chartHitPoints[closestIdx] + 14));
      tooltip.style.left = `${leftPos}px`;
      tooltip.style.top = '18px';
    });

    canvas.addEventListener('mouseleave', () => {
      tooltip.hidden = true;
      drawClimbChart(null);
    });

    window.addEventListener('resize', () => drawClimbChart(null));

    // Feed Filters
    document.getElementById('feed-game-filter').addEventListener('change', renderMatchesFeed);
    document.getElementById('feed-player-filter').addEventListener('change', renderMatchesFeed);

    // Sync Now Button (OP.GG MCP — Local Server OR Global GitHub Pages Workflow Dispatch)
    async function triggerGitHubGlobalSync(btnEl) {
      const token = getGhToken();
      if (!token) {
        openQuickKeyModal();
        showToast('Configura el Token de GitHub una sola vez para sincronizar para todos desde la página.', 'info');
        return;
      }

      if (btnEl) {
        btnEl.disabled = true;
        btnEl.classList.add('spinning');
      }
      const syncText = document.getElementById('sync-btn-text');
      const setLabel = (txt) => { if (syncText) syncText.textContent = txt; };

      const headers = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      };

      try {
        setLabel('Iniciando sync…');
        const dispatchTime = Date.now() - 5000;
        const dispatchRes = await fetch(
          `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_WORKFLOW}/dispatches`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ ref: 'main' })
          }
        );

        if (dispatchRes.status === 401 || dispatchRes.status === 403) {
          throw new Error('Token sin permisos de Actions (Read & write) o expirado. Revisa el token en "OP.GG MCP Activo".');
        }
        if (!dispatchRes.ok) {
          throw new Error(`No se pudo iniciar el sync en GitHub (HTTP ${dispatchRes.status}).`);
        }

        showToast('Sync OP.GG iniciado para todos (~25-35s)…', 'info');
        setLabel('Sincronizando OP.GG…');

        // Poll GitHub Actions run until completion (max ~95s)
        let completed = false;
        let conclusion = null;
        for (let attempt = 0; attempt < 24; attempt++) {
          await new Promise((r) => setTimeout(r, 4000));
          const runsRes = await fetch(
            `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_WORKFLOW}/runs?per_page=3`,
            { headers, cache: 'no-store' }
          );
          if (!runsRes.ok) continue;
          const runsJson = await runsRes.json();
          const run = (runsJson.workflow_runs || []).find(
            (r) => new Date(r.created_at).getTime() >= dispatchTime
          );
          if (!run) continue;
          if (run.status === 'in_progress') {
            setLabel('Publicando para todos…');
          }
          if (run.status === 'completed') {
            completed = true;
            conclusion = run.conclusion;
            break;
          }
        }

        if (completed && conclusion === 'success') {
          // Wait briefly for GitHub Pages CDN to serve the fresh JSON
          await new Promise((r) => setTimeout(r, 2500));
          staticDb = null;
          try { localStorage.removeItem(LOCAL_STORAGE_KEY); } catch {}
          appState = await apiRequest('/api/state');
          renderAll();
          showToast('¡Listo! Rangos de OP.GG actualizados y publicados para los 4 amigos.', 'success');
        } else if (completed) {
          throw new Error(`El workflow terminó con estado: ${conclusion || 'error'}.`);
        } else {
          showToast('El sync sigue ejecutándose en GitHub; recarga en unos segundos para ver los cambios.', 'info');
        }
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.classList.remove('spinning');
        }
        setLabel('Sincronizar OP.GG');
      }
    }

    async function triggerOpggSync(btnEl) {
      if (appState.apiStatus.isStaticPages) {
        return triggerGitHubGlobalSync(btnEl);
      }
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.classList.add('spinning');
      }
      const syncText = document.getElementById('sync-btn-text');
      if (syncText) syncText.textContent = 'Sincronizando OP.GG…';
      try {
        const res = await apiRequest('/api/sync', { method: 'POST' });
        appState = res.state;
        renderAll();
        const okCount = (res.results || []).filter((r) => r.ok).length;
        showToast(`OP.GG MCP sincronizado (${okCount}/${appState.players.length} perfiles actualizados).`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.classList.remove('spinning');
        }
        if (syncText) syncText.textContent = 'Sincronizar OP.GG';
      }
    }

    document.getElementById('btn-sync-now').addEventListener('click', (ev) => {
      triggerOpggSync(ev.currentTarget);
    });

    // Header Modals Open/Close & PNG Share
    document.getElementById('btn-share-card').addEventListener('click', exportShareCardPng);
    document.getElementById('btn-open-settings').addEventListener('click', () => openSettingsModal('players'));
    document.getElementById('btn-api-status').addEventListener('click', openQuickKeyModal);
    document.getElementById('btn-log-match').addEventListener('click', openManualMatchModal);

    document.getElementById('btn-close-quick-key').onclick = () => {
      document.getElementById('quick-key-modal').hidden = true;
    };
    const quickSyncBtn = document.getElementById('btn-submit-quick-key');
    if (quickSyncBtn) {
      quickSyncBtn.addEventListener('click', async () => {
        document.getElementById('quick-key-modal').hidden = true;
        await triggerOpggSync(document.getElementById('btn-sync-now'));
      });
    }

    const ghTokenForm = document.getElementById('gh-token-form');
    if (ghTokenForm) {
      ghTokenForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const input = document.getElementById('gh-sync-token-input');
        const val = input.value.trim();
        if (!val) return;
        setGhToken(val);
        input.value = '';
        document.getElementById('quick-key-modal').hidden = true;
        showToast('Token guardado en este navegador. Iniciando sincronización para todos…', 'success');
        await triggerGitHubGlobalSync(document.getElementById('btn-sync-now'));
      });
    }

    const btnClearGhToken = document.getElementById('btn-clear-gh-token');
    if (btnClearGhToken) {
      btnClearGhToken.addEventListener('click', () => {
        setGhToken('');
        openQuickKeyModal();
        showToast('Token eliminado de este navegador.', 'info');
      });
    }

    const btnGhSyncNow = document.getElementById('btn-gh-sync-now');
    if (btnGhSyncNow) {
      btnGhSyncNow.addEventListener('click', async () => {
        document.getElementById('quick-key-modal').hidden = true;
        await triggerGitHubGlobalSync(document.getElementById('btn-sync-now'));
      });
    }

    document.getElementById('btn-close-player-modal').onclick = () => {
      document.getElementById('player-modal').hidden = true;
    };
    document.getElementById('btn-close-settings-modal').onclick = () => {
      document.getElementById('settings-modal').hidden = true;
    };
    document.getElementById('btn-close-match-modal').onclick = () => {
      document.getElementById('match-modal').hidden = true;
    };
    document.getElementById('btn-cancel-match').onclick = () => {
      document.getElementById('match-modal').hidden = true;
    };

    // Close modals when clicking backdrop
    ['player-modal', 'settings-modal', 'match-modal', 'quick-key-modal'].forEach((id) => {
      const backdrop = document.getElementById(id);
      backdrop.addEventListener('click', (ev) => {
        if (ev.target === backdrop) backdrop.hidden = true;
      });
    });

    // Settings Modal Tabs
    document.querySelectorAll('[data-stab]').forEach((btn) => {
      btn.addEventListener('click', () => switchSettingsTab(btn.dataset.stab));
    });

    // Save Player Form
    document.getElementById('player-edit-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const payload = {
        name: document.getElementById('pe-name').value,
        riotId: document.getElementById('pe-riotid').value,
        roleTag: document.getElementById('pe-role').value,
        gamesMode: document.getElementById('pe-gamesmode').value,
        lolPlatform: document.getElementById('pe-lolplatform').value,
        valRegion: document.getElementById('pe-valregion').value,
        avatar: document.getElementById('pe-avatar-val').value,
        lol: {
          mainChamp: document.getElementById('pe-lol-champ').value,
          initial: {
            tier: document.getElementById('pe-lol-init-tier').value,
            division: document.getElementById('pe-lol-init-div').value,
            lp: Number(document.getElementById('pe-lol-init-lp').value || 0)
          },
          current: {
            tier: document.getElementById('pe-lol-cur-tier').value,
            division: document.getElementById('pe-lol-cur-div').value,
            lp: Number(document.getElementById('pe-lol-cur-lp').value || 0)
          }
        },
        val: {
          mainAgent: document.getElementById('pe-val-agent').value,
          initial: {
            tier: document.getElementById('pe-val-init-tier').value,
            division: Number(document.getElementById('pe-val-init-div').value || 1),
            rr: Number(document.getElementById('pe-val-init-rr').value || 0)
          },
          current: {
            tier: document.getElementById('pe-val-cur-tier').value,
            division: Number(document.getElementById('pe-val-cur-div').value || 1),
            rr: Number(document.getElementById('pe-val-cur-rr').value || 0)
          }
        }
      };

      try {
        const res = await apiRequest(`/api/players/${selectedSettingsPlayerId}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        appState = res.state;
        renderAll();
        renderSettingsPlayerEditor();
        showToast(`Perfil de ${payload.name} actualizado.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Save Challenge Rules Form
    document.getElementById('challenge-rules-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const res = await apiRequest('/api/challenge', {
          method: 'PUT',
          body: JSON.stringify({
            name: document.getElementById('rule-name').value,
            subtitle: document.getElementById('rule-subtitle').value,
            startDate: document.getElementById('rule-start').value,
            endDate: document.getElementById('rule-end').value,
            autoSyncMinutes: Number(document.getElementById('rule-autosync').value || 5),
            scoringMode: document.getElementById('rule-scoring').value,
            prizePool: document.getElementById('rule-prize').value
          })
        });
        appState = res.state;
        renderAll();
        document.getElementById('settings-modal').hidden = true;
        showToast('Reglas del reto actualizadas.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Reset Day Zero Baseline
    document.getElementById('btn-reset-day-zero').addEventListener('click', async () => {
      try {
        const res = await apiRequest('/api/reset-history', { method: 'POST' });
        appState = res.state;
        renderAll();
        document.getElementById('settings-modal').hidden = true;
        showToast('¡Reto iniciado desde Día 0! Todos los rangos actuales quedaron fijados como base.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Manual Match Modal Events
    document.getElementById('mm-player').addEventListener('change', syncManualMatchRankSelectors);
    document.getElementById('mm-game').addEventListener('change', syncManualMatchRankSelectors);
    document.getElementById('mm-win').addEventListener('change', (ev) => {
      const isWin = ev.target.value === 'true';
      const deltaInput = document.getElementById('mm-delta');
      const abs = Math.abs(Number(deltaInput.value || 20));
      deltaInput.value = isWin ? abs : -abs;
    });

    document.getElementById('manual-match-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const game = document.getElementById('mm-game').value;
      const points = Number(document.getElementById('mm-points').value || 0);
      const newRank =
        game === 'lol'
          ? {
              tier: document.getElementById('mm-tier').value,
              division: document.getElementById('mm-division').value,
              lp: points
            }
          : {
              tier: document.getElementById('mm-tier').value,
              division: Number(document.getElementById('mm-division').value || 1),
              rr: points
            };

      try {
        const res = await apiRequest('/api/matches/manual', {
          method: 'POST',
          body: JSON.stringify({
            playerId: document.getElementById('mm-player').value,
            game,
            win: document.getElementById('mm-win').value === 'true',
            delta: Number(document.getElementById('mm-delta').value || 0),
            character: document.getElementById('mm-character').value.trim(),
            kda: document.getElementById('mm-kda').value.trim(),
            detail: document.getElementById('mm-detail').value.trim(),
            newRank
          })
        });
        appState = res.state;
        document.getElementById('match-modal').hidden = true;
        renderAll();
        showToast('Partida y nuevo rango guardados.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  async function init() {
    bindEvents();
    try {
      appState = await apiRequest('/api/state');
      renderAll();
      // Auto-refresh UI state every 45s to pick up background Riot API syncs
      setInterval(async () => {
        try {
          appState = await apiRequest('/api/state');
          renderAll();
        } catch {
          // ignore transient poll failures
        }
      }, 45000);
      setInterval(updateCountdown, 30000);
    } catch (err) {
      showToast(`Error cargando InfanteChallenge: ${err.message}`, 'error');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
