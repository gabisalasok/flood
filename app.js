// HIDROMET · Río Paraguay (Solo mediciones reales observadas, sin proyecciones)
// Fuentes oficiales: INA (alerta.ina.gob.ar/a5) + Open-Meteo

const STATIONS = {
  formosa: {
    key: 'formosa',
    name: 'Puerto Formosa',
    city: 'Formosa (AR)',
    lat: -26.1775,
    lon: -58.1781,
    alert: 7.80,
    evac: 8.30,
    low: 1.60,
    maxScale: 11.5,
    seriesRhn: 6951,
    seriesPna: 57,
    fallbackHeight: 9.95,
    fallbackDelta24Cm: 19,
    fallbackDelta72Cm: 74,
    fallbackTime: '2026-12-25T15:00:00.000Z'
  },
  alberdi: {
    key: 'alberdi',
    name: 'Alberdi (PY)',
    city: 'Alberdi (PY)',
    lat: -26.1888,
    lon: -58.1474,
    alert: 6.00,   // Cota oficial DMH-DINAC (estación INA 165)
    evac: 7.00,    // Cota oficial DMH-DINAC (estación INA 165)
    low: 1.50,
    maxScale: 11.5,
    seriesRhn: null,
    seriesPna: null,
    mirrorStation: 'formosa', // DMH-DINAC (public:false): comparte tramo frente a Pto. Formosa
    mirrorNote: 'Altura de referencia tomada de Puerto Formosa (INA · RHN). DMH Paraguay no expone feed abierto; cotas de Alberdi: A 6.00 m · E 7.00 m.',
    fallbackHeight: 9.97,
    fallbackDelta24Cm: 19,
    fallbackDelta72Cm: 74,
    fallbackTime: '2026-12-25T15:00:00.000Z'
  },
  pilcomayo: {
    key: 'pilcomayo',
    name: 'Puerto Pilcomayo',
    city: 'Clorinda (AR)',
    lat: -25.2847,
    lon: -57.7186,
    alert: 5.35,
    evac: 6.00,
    low: 1.00,
    maxScale: 11.2,
    seriesRhn: null,
    seriesPna: 55,
    fallbackHeight: 9.24,
    fallbackDelta24Cm: 11,
    fallbackDelta72Cm: 42,
    fallbackTime: '2026-12-24T03:00:00.000Z'
  },
  bermejo: {
    key: 'bermejo',
    name: 'Puerto Bermejo',
    city: 'Pto. Bermejo (AR)',
    lat: -26.9267,
    lon: -58.5067,
    alert: 6.50,
    evac: 7.00,
    low: 1.20,
    maxScale: 10.5,
    seriesRhn: null,
    seriesPna: 58,
    fallbackHeight: 8.13,
    fallbackDelta24Cm: 13,
    fallbackDelta72Cm: 38,
    fallbackTime: '2026-12-24T03:00:00.000Z'
  },
  cerrito: {
    key: 'cerrito',
    name: 'Isla del Cerrito',
    city: 'Cerrito (AR)',
    lat: -27.2958,
    lon: -58.6231,
    alert: 6.20,
    evac: 6.80,
    low: 1.20,
    maxScale: 10.5,
    seriesRhn: 34035,
    seriesPna: 59,
    fallbackHeight: 8.91,
    fallbackDelta24Cm: 2,
    fallbackDelta72Cm: 8,
    fallbackTime: '2026-12-25T17:00:00.000Z'
  }
};

const DOWNSTREAM_STATIONS = {
  velaz: { seriesId: 6918, alert: 4.5, evac: 5.5, fallback: 5.01 },
  corrientes: { seriesId: 19, alert: 6.50, evac: 7.00, fallback: 8.13 },
  barranqueras: { seriesId: 20, alert: 6.00, evac: 6.50, fallback: 7.91 }
};

const REFRESH_COOLDOWN_MS = 15000;
const FETCH_TIMEOUT_MS = 10000;

const state = {
  selectedKey: 'formosa',
  lastManualRefreshMs: 0,
  isFetching: false,
  liveData: {
    stations: {},
    downstream: {},
    weather: {},
    lastSync: null,
    usedFallback: false
  }
};

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '--');
const isValidHeight = (v) => typeof v === 'number' && Number.isFinite(v) && v >= -5 && v <= 35;

function formatShortTime(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatShortDate(isoStr) {
  const d = new Date(isoStr);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
}

function buildInaRange() {
  const now = new Date();
  const start = new Date(now.getTime() - 10 * 24 * 3600 * 1000);
  const end = new Date(now.getTime() + 1 * 24 * 3600 * 1000);
  const iso = (d) => d.toISOString().slice(0, 19);
  return { start: iso(start), end: iso(end) };
}

async function fetchJsonSafe(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal, credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchInaSeries(seriesId, start, end) {
  if (!seriesId) return [];
  const url = `https://alerta.ina.gob.ar/a5/obs/puntual/series/${seriesId}/observaciones?timestart=${encodeURIComponent(start)}&timeend=${encodeURIComponent(end)}&format=json`;
  const data = await fetchJsonSafe(url);
  if (!Array.isArray(data)) return [];
  return data
    .filter((p) => p && isValidHeight(p.valor) && typeof p.timestart === 'string' && !Number.isNaN(Date.parse(p.timestart)))
    .sort((a, b) => new Date(a.timestart) - new Date(b.timestart));
}

async function fetchWeather(lat, lon) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,precipitation&hourly=precipitation_probability,precipitation&forecast_days=4&timezone=America/Argentina/Buenos_Aires`;
  return fetchJsonSafe(url);
}

function findReadingNear(series, targetMs, minAgeH, maxAgeH, latestMs) {
  let best = null;
  let bestDist = Infinity;
  for (let i = series.length - 2; i >= 0; i--) {
    const t = new Date(series[i].timestart).getTime();
    const ageH = (latestMs - t) / 3600000;
    if (ageH >= minAgeH && ageH <= maxAgeH) {
      const dist = Math.abs(t - targetMs);
      if (dist < bestDist) {
        bestDist = dist;
        best = series[i];
      }
    }
  }
  return best;
}

function classifyTrend(delta24Cm, delta72Cm) {
  if (delta24Cm <= -3) {
    return {
      code: 'falling',
      label: delta72Cm <= -10 ? 'BAJANTE SOSTENIDA' : 'EN BAJANTE',
      css: 'trend-falling'
    };
  }
  if (delta24Cm >= 3) {
    return {
      code: 'rising',
      label: 'EN CRECIDA',
      css: 'trend-rising'
    };
  }
  if (delta72Cm <= -6) {
    return {
      code: 'falling',
      label: 'ESTAC. (TRAS BAJANTE)',
      css: 'trend-falling'
    };
  }
  return {
    code: 'steady',
    label: 'ESTACIONARIO',
    css: 'trend-steady'
  };
}

function summarizeSeries(rhnObs, pnaObs, fallbackHeight, fallbackDeltaCm, fallbackDelta72Cm, fallbackTime) {
  const hasRhn = rhnObs && rhnObs.length > 0;
  const hasPna = pnaObs && pnaObs.length > 0;

  let primary = [];
  let sourceLabel = 'Respaldo';
  if (hasRhn && hasPna) {
    const lastRhn = new Date(rhnObs[rhnObs.length - 1].timestart);
    const lastPna = new Date(pnaObs[pnaObs.length - 1].timestart);
    if (lastRhn >= lastPna) {
      primary = rhnObs;
      sourceLabel = 'INA · RHN';
    } else {
      primary = pnaObs;
      sourceLabel = 'INA · PNA';
    }
  } else if (hasRhn) {
    primary = rhnObs;
    sourceLabel = 'INA · RHN';
  } else if (hasPna) {
    primary = pnaObs;
    sourceLabel = 'INA · PNA';
  }

  if (!primary.length) {
    const trend = classifyTrend(fallbackDeltaCm, fallbackDelta72Cm);
    return {
      current: fallbackHeight,
      delta24Cm: fallbackDeltaCm,
      delta72Cm: fallbackDelta72Cm,
      trend,
      timestamp: fallbackTime,
      sourceLabel,
      series: [],
      usedFallback: true
    };
  }

  const latest = primary[primary.length - 1];
  const latestMs = new Date(latest.timestart).getTime();

  const prev24 = findReadingNear(primary, latestMs - 24 * 3600 * 1000, 6, 48, latestMs)
    || (primary.length >= 2 ? primary[primary.length - 2] : null);
  const delta24Cm = prev24 ? Math.round((latest.valor - prev24.valor) * 100) : 0;

  const base72 = (hasPna && (latestMs - new Date(primary[0].timestart).getTime()) < 54 * 3600 * 1000) ? pnaObs : primary;
  const prev72 = findReadingNear(base72, latestMs - 72 * 3600 * 1000, 48, 110, latestMs);
  const delta72Cm = prev72 ? Math.round((latest.valor - prev72.valor) * 100) : delta24Cm;

  const chartObs = (hasPna ? pnaObs : primary).slice(-14).map((p) => ({ time: p.timestart, val: p.valor }));
  if (hasRhn && hasPna) {
    const lastPnaMs = new Date(pnaObs[pnaObs.length - 1].timestart).getTime();
    const extraRhn = rhnObs.filter((p) => new Date(p.timestart).getTime() > lastPnaMs);
    if (extraRhn.length) {
      const lp = extraRhn[extraRhn.length - 1];
      chartObs.push({ time: lp.timestart, val: lp.valor });
    }
  }

  return {
    current: latest.valor,
    delta24Cm,
    delta72Cm,
    trend: classifyTrend(delta24Cm, delta72Cm),
    timestamp: latest.timestart,
    sourceLabel,
    series: chartObs,
    usedFallback: false
  };
}

function summarizeWeather(raw) {
  if (!raw || !raw.current || !raw.hourly) {
    return { temp: 32, humidity: 58, rainNow: 0, prob24: 20, rain24: 0, rain72: 0, usedFallback: true };
  }
  const nowIso = String(raw.current.time || '');
  const times = Array.isArray(raw.hourly.time) ? raw.hourly.time : [];
  let startIdx = times.findIndex((t) => String(t) >= nowIso.slice(0, 13));
  if (startIdx < 0) startIdx = 0;

  let rain24 = 0;
  let rain72 = 0;
  let prob24 = 0;
  for (let i = startIdx; i < Math.min(times.length, startIdx + 72); i++) {
    const p = clamp(Number(raw.hourly.precipitation[i] || 0), 0, 500);
    const pr = clamp(Number(raw.hourly.precipitation_probability[i] || 0), 0, 100);
    if (i < startIdx + 24) {
      rain24 += p;
      if (pr > prob24) prob24 = pr;
    }
    rain72 += p;
  }

  return {
    temp: clamp(Number(raw.current.temperature_2m || 0), -20, 55),
    humidity: clamp(Number(raw.current.relative_humidity_2m || 0), 0, 100),
    rainNow: clamp(Number(raw.current.precipitation || 0), 0, 300),
    prob24,
    rain24: Number(rain24.toFixed(1)),
    rain72: Number(rain72.toFixed(1)),
    usedFallback: false
  };
}

function computeFloodRisk({ stationCfg, height, delta24Cm, delta72Cm, cerritoHeight, corrientesHeight, weather }) {
  const { alert, evac, low } = stationCfg;

  let fAltura = 0;
  if (height > low && height < alert) {
    fAltura = ((height - low) / (alert - low)) * 38;
  } else if (height >= alert && height < evac) {
    fAltura = 38 + ((height - alert) / (evac - alert)) * 34;
  } else if (height >= evac) {
    fAltura = 72 + Math.min(28, ((height - evac) / 1.8) * 28);
  }

  let fTendencia = 30;
  if (delta24Cm <= -3) {
    fTendencia = clamp(24 + delta24Cm * 1.8 + (delta72Cm <= -10 ? -6 : 0), 0, 30);
  } else if (delta24Cm >= 3) {
    fTendencia = clamp(35 + delta24Cm * 2.4 + (delta72Cm >= 30 ? 12 : 0), 35, 100);
  } else {
    fTendencia = delta72Cm <= -6 ? 18 : 30;
  }

  const corrAlert = 6.50;
  const corrEvac = 7.00;
  let fRemanso = 0;
  if (corrientesHeight < corrAlert) {
    fRemanso = clamp((corrientesHeight / corrAlert) * 35, 0, 35);
  } else if (corrientesHeight < corrEvac) {
    fRemanso = 35 + ((corrientesHeight - corrAlert) / (corrEvac - corrAlert)) * 35;
  } else {
    fRemanso = 70 + Math.min(30, ((corrientesHeight - corrEvac) / 1.5) * 30);
  }
  const slope = height - cerritoHeight;
  if (stationCfg.key !== 'cerrito' && height >= alert && slope < 1.25) {
    fRemanso = Math.min(100, fRemanso + 10);
  }

  const rawRain = (weather.rain24 / 60) * 65 + (weather.rain72 / 120) * 20 + (weather.prob24 / 100) * 15 + (weather.rainNow > 0 ? 12 : 0);
  let fLluvia = clamp(rawRain, 0, 100);
  if (height >= evac) fLluvia = clamp(Math.max(20, fLluvia * 1.6), 0, 100);
  else if (height >= alert) fLluvia = clamp(fLluvia * 1.35, 0, 100);

  let probability = Math.round(0.40 * fAltura + 0.20 * fTendencia + 0.20 * fRemanso + 0.20 * fLluvia);

  // Regla fija: altura >= evacuación = rojo (81%+) siempre; altura >= alerta = amarillo-naranja (61%+) mínimo
  if (height >= evac) {
    probability = Math.max(probability, 81);
  } else if (height >= alert) {
    probability = Math.max(probability, 61);
  }

  probability = clamp(probability, 0, 100);

  // Umbrales: Verde <= 60%, Amarillo-Anaranjado #ffab30 <= 80%, Rojo > 80% (y siempre Rojo si altura >= evac)
  let level = 'green';
  let label = 'NORMAL';
  if (height >= evac || probability > 80) {
    level = 'red';
    label = delta24Cm <= -3 ? 'EVACUACIÓN · EN BAJANTE' : 'CRÍTICO · EVACUACIÓN';
  } else if (height >= alert || probability > 60) {
    level = 'amber';
    label = delta24Cm <= -3 ? 'ALERTA · EN BAJANTE' : 'ALERTA';
  }

  return {
    probability,
    level,
    label,
    fAltura: Math.round(fAltura),
    fTendencia: Math.round(fTendencia),
    fRemanso: Math.round(fRemanso),
    fLluvia: Math.round(fLluvia)
  };
}

function renderHydroChart(cfg, obsSeries, currentHeight) {
  const wrap = document.getElementById('hydroChartWrap');
  const points = obsSeries.length ? obsSeries : [{ time: new Date().toISOString(), val: currentHeight }];

  const allVals = [cfg.alert, cfg.evac, currentHeight, ...points.map((p) => p.val)].filter(Number.isFinite);
  const minY = Math.max(0, Math.floor(Math.min(...allVals) - 0.8));
  const maxY = Math.ceil(Math.max(...allVals) + 0.6);

  const W = 720;
  const H = 220;
  const pad = { top: 14, right: 16, bottom: 26, left: 42 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const denom = Math.max(1, points.length - 1);
  const xAt = (idx) => pad.left + (idx / denom) * plotW;
  const yAt = (v) => pad.top + ((maxY - v) / (maxY - minY || 1)) * plotH;

  let grid = '';
  for (let i = 0; i <= 3; i++) {
    const val = minY + ((maxY - minY) * i) / 3;
    const y = yAt(val);
    grid += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="rgba(15,23,42,0.08)" stroke-width="1"/>`;
    grid += `<text x="${pad.left - 6}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="10" font-family="JetBrains Mono">${val.toFixed(1)}m</text>`;
  }

  const yAlert = yAt(cfg.alert);
  const yEvac = yAt(cfg.evac);
  const thresholds = `
    <line x1="${pad.left}" y1="${yAlert}" x2="${W - pad.right}" y2="${yAlert}" stroke="#ffab30" stroke-width="1.4" stroke-dasharray="4 4"/>
    <line x1="${pad.left}" y1="${yEvac}" x2="${W - pad.right}" y2="${yEvac}" stroke="#ef4444" stroke-width="1.4" stroke-dasharray="4 4"/>
  `;

  let obsPath = '';
  let obsDots = '';
  let labels = '';
  points.forEach((pt, idx) => {
    const x = xAt(idx);
    const y = yAt(pt.val);
    obsPath += (idx === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`);
    obsDots += `<circle cx="${x}" cy="${y}" r="3.2" fill="#0f172a"><title>${formatShortTime(pt.time)}: ${pt.val.toFixed(2)} m</title></circle>`;
    if (idx === 0 || idx === points.length - 1 || idx % 2 === 0) {
      labels += `<text x="${x}" y="${H - 6}" text-anchor="middle" fill="#64748b" font-size="10" font-family="JetBrains Mono">${formatShortDate(pt.time)}</text>`;
    }
  });

  wrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}">
      ${grid}
      ${thresholds}
      ${obsPath ? `<path d="${obsPath}" fill="none" stroke="#0f172a" stroke-width="2.4" stroke-linejoin="round"/>` : ''}
      ${obsDots}
      ${labels}
    </svg>
  `;
}

function formatDeltaCm(cm) {
  if (!Number.isFinite(cm)) return '—';
  const sign = cm > 0 ? '+' : '';
  return `${sign}${cm}cm`;
}

function getStationSummary(key) {
  const cfg = STATIONS[key];
  const direct = state.liveData.stations[key];
  if (direct) return direct;
  if (cfg.mirrorStation && state.liveData.stations[cfg.mirrorStation]) {
    const m = state.liveData.stations[cfg.mirrorStation];
    return {
      ...m,
      sourceLabel: `Ref. Formosa (${m.sourceLabel})`
    };
  }
  return {
    current: cfg.fallbackHeight,
    delta24Cm: cfg.fallbackDelta24Cm,
    delta72Cm: cfg.fallbackDelta72Cm,
    trend: classifyTrend(cfg.fallbackDelta24Cm, cfg.fallbackDelta72Cm),
    timestamp: cfg.fallbackTime,
    sourceLabel: 'Respaldo',
    series: []
  };
}

function render() {
  const cfg = STATIONS[state.selectedKey];
  const liveStation = getStationSummary(state.selectedKey);
  const cerritoLive = getStationSummary('cerrito');
  const corrLive = state.liveData.downstream.corrientes || { current: DOWNSTREAM_STATIONS.corrientes.fallback };
  const weather = state.liveData.weather[state.selectedKey] || summarizeWeather(null);

  const height = liveStation.current;
  const delta24Cm = liveStation.delta24Cm;
  const delta72Cm = liveStation.delta72Cm;
  const corrientesHeight = corrLive.current;
  const cerritoHeight = cerritoLive.current;

  const risk = computeFloodRisk({
    stationCfg: cfg,
    height,
    delta24Cm,
    delta72Cm,
    cerritoHeight,
    corrientesHeight,
    weather
  });

  document.body.setAttribute('data-alert', risk.level);

  document.getElementById('stripLabel').textContent = risk.label;
  document.getElementById('stripSummary').textContent = `${cfg.name} · ${fmt(height)} m (${formatDeltaCm(delta24Cm)}/24h) · ${risk.probability}%`;
  document.getElementById('modePill').textContent = state.liveData.usedFallback ? 'RESPALDO' : 'EN VIVO';
  document.getElementById('lastSync').textContent = state.liveData.lastSync ? formatShortTime(state.liveData.lastSync) : '—';

  document.getElementById('gaugePercent').textContent = `${risk.probability}%`;
  document.getElementById('gaugeArc').style.strokeDashoffset = (150.8 * (1 - risk.probability / 100)).toFixed(2);
  document.getElementById('stateChip').textContent = risk.level === 'red' ? 'ROJO' : risk.level === 'amber' ? '#FFAB30' : 'VERDE';
  document.getElementById('factorRow').textContent = `H:${risk.fAltura} · T:${risk.fTendencia} · R:${risk.fRemanso} · L:${risk.fLluvia}`;

  document.getElementById('riverStationTitle').textContent = cfg.name.toUpperCase();
  const trendPill = document.getElementById('trendPill');
  trendPill.textContent = liveStation.trend.label;
  trendPill.className = `trend-pill mono ${liveStation.trend.css}`;

  document.getElementById('riverSourceBadge').textContent = `${liveStation.sourceLabel} · ${formatShortTime(liveStation.timestamp)}`;
  document.getElementById('riverHeight').textContent = fmt(height);
  const mirrorEl = document.getElementById('mirrorNotice');
  if (cfg.mirrorNote) {
    mirrorEl.textContent = cfg.mirrorNote;
    mirrorEl.classList.remove('hidden');
  } else {
    mirrorEl.textContent = '';
    mirrorEl.classList.add('hidden');
  }
  document.getElementById('thresholdFill').style.width = `${clamp((height / cfg.maxScale) * 100, 0, 100)}%`;
  document.getElementById('markerAlert').style.left = `${clamp((cfg.alert / cfg.maxScale) * 100, 0, 100)}%`;
  document.getElementById('markerEvac').style.left = `${clamp((cfg.evac / cfg.maxScale) * 100, 0, 100)}%`;

  document.getElementById('riverDelta24').textContent = `24h: ${formatDeltaCm(delta24Cm)}`;
  document.getElementById('riverDelta72').textContent = `72h: ${formatDeltaCm(delta72Cm)}`;
  document.getElementById('labelThresholds').textContent = `A:${fmt(cfg.alert)} E:${fmt(cfg.evac)}`;

  document.getElementById('weatherCityTitle').textContent = `CLIMA · ${cfg.city.toUpperCase()}`;
  document.getElementById('wDrainage').textContent = height >= cfg.evac ? 'Drenaje bloqueado' : height >= cfg.alert ? 'Drenaje lento' : 'Drenaje libre';
  document.getElementById('wTemp').textContent = `${Math.round(weather.temp)}`;
  document.getElementById('wRainNow').textContent = `${fmt(weather.rainNow, 1)} mm/h`;
  document.getElementById('wRainProb').textContent = `${Math.round(weather.prob24)}%`;
  document.getElementById('wRainSums').textContent = `${weather.rain24}/${weather.rain72} mm`;
  document.getElementById('wHumidity').textContent = `${Math.round(weather.humidity)}%`;

  const formosaS = getStationSummary('formosa');
  const alberdiS = getStationSummary('alberdi');
  const slope = formosaS.current - corrientesHeight;
  document.getElementById('hydraulicSlope').textContent = `Δ ${fmt(slope)}m · ${corrientesHeight >= 6.5 ? 'Remanso' : 'Libre'}`;

  const nodes = [
    { key: 'pilcomayo', name: 'Pto. Pilcomayo (AR)', h: getStationSummary('pilcomayo').current, a: 5.35, e: 6.00, pick: true },
    { key: 'alberdi', name: 'Alberdi (PY · Ref. Formosa)', h: alberdiS.current, a: 6.00, e: 7.00, pick: true },
    { key: 'formosa', name: 'Pto. Formosa (AR)', h: formosaS.current, a: 7.80, e: 8.30, pick: true },
    { key: 'velaz', name: 'Pto. Velaz (Bermejo)', h: state.liveData.downstream.velaz?.current ?? DOWNSTREAM_STATIONS.velaz.fallback, a: 4.50, e: 5.50, pick: false },
    { key: 'bermejo', name: 'Pto. Bermejo (AR)', h: getStationSummary('bermejo').current, a: 6.50, e: 7.00, pick: true },
    { key: 'cerrito', name: 'Isla del Cerrito (AR)', h: cerritoHeight, a: 6.20, e: 6.80, pick: true },
    { key: 'corrientes', name: 'Corrientes (Paraná)', h: corrientesHeight, a: 6.50, e: 7.00, pick: false }
  ];

  const cWrap = document.getElementById('corridorNodes');
  cWrap.replaceChildren();
  nodes.forEach((n) => {
    const cls = n.h >= n.e ? 'c-red' : n.h >= n.a ? 'c-amber' : 'c-green';
    const row = document.createElement('div');
    row.className = `c-row${n.key === state.selectedKey ? ' selected' : ''}`;
    if (n.pick) {
      row.setAttribute('data-pick-station', n.key);
      row.addEventListener('click', () => selectStation(n.key));
    }

    const left = document.createElement('div');
    const dot = document.createElement('span');
    dot.className = `c-dot ${cls}`;
    left.append(dot, document.createTextNode(n.name));

    const mid = document.createElement('span');
    mid.className = 'mono micro';
    mid.textContent = `E:${fmt(n.e, 1)}`;

    const val = document.createElement('strong');
    val.className = 'mono';
    val.textContent = `${fmt(n.h)} m`;

    row.append(left, mid, val);
    cWrap.appendChild(row);
  });

  document.getElementById('hydroChartTitle').textContent = cfg.mirrorStation
    ? `${cfg.name.toUpperCase()} · REF. FORMOSA (10 DÍAS)`
    : `${cfg.name.toUpperCase()} · OBSERVADO (10 DÍAS)`;
  renderHydroChart(cfg, liveStation.series || [], height);
}

async function loadAllData(isManual = false) {
  if (state.isFetching) return;
  const nowMs = Date.now();
  if (isManual && nowMs - state.lastManualRefreshMs < REFRESH_COOLDOWN_MS) return;
  if (isManual) state.lastManualRefreshMs = nowMs;

  const btn = document.getElementById('refreshBtn');
  state.isFetching = true;
  btn.disabled = true;
  const { start, end } = buildInaRange();
  let anyFallback = false;

  try {
    await Promise.all([
      ...Object.values(STATIONS).filter((c) => !c.mirrorStation).map(async (cfg) => {
        try {
          const [rhn, pna] = await Promise.all([
            cfg.seriesRhn ? fetchInaSeries(cfg.seriesRhn, start, end).catch(() => []) : Promise.resolve([]),
            cfg.seriesPna ? fetchInaSeries(cfg.seriesPna, start, end).catch(() => []) : Promise.resolve([])
          ]);
          const sum = summarizeSeries(rhn, pna, cfg.fallbackHeight, cfg.fallbackDelta24Cm, cfg.fallbackDelta72Cm, cfg.fallbackTime);
          if (sum.usedFallback) anyFallback = true;
          state.liveData.stations[cfg.key] = sum;
        } catch { anyFallback = true; }
      }),
      ...Object.entries(DOWNSTREAM_STATIONS).map(async ([k, cfg]) => {
        try {
          const obs = await fetchInaSeries(cfg.seriesId, start, end);
          state.liveData.downstream[k] = summarizeSeries(obs, null, cfg.fallback, 0, 0, null);
        } catch {
          anyFallback = true;
          state.liveData.downstream[k] = { current: cfg.fallback, delta24Cm: 0, delta72Cm: 0 };
        }
      }),
      ...Object.values(STATIONS).map(async (cfg) => {
        try {
          const raw = await fetchWeather(cfg.lat, cfg.lon);
          state.liveData.weather[cfg.key] = summarizeWeather(raw);
        } catch { anyFallback = true; }
      })
    ]);

    state.liveData.lastSync = new Date().toISOString();
    state.liveData.usedFallback = anyFallback;
    render();
  } finally {
    state.isFetching = false;
    if (isManual) {
      setTimeout(() => { btn.disabled = false; }, REFRESH_COOLDOWN_MS);
    } else {
      btn.disabled = false;
    }
  }
}

function selectStation(key) {
  if (!STATIONS[key]) return;
  state.selectedKey = key;
  document.querySelectorAll('.tab').forEach((b) => {
    const active = b.getAttribute('data-station') === key;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  render();
}

function bindEvents() {
  document.querySelectorAll('.tab').forEach((b) => {
    b.addEventListener('click', () => selectStation(b.getAttribute('data-station')));
  });
  document.getElementById('refreshBtn').addEventListener('click', () => loadAllData(true));
}

bindEvents();
render();
loadAllData(false);
setInterval(() => loadAllData(false), 5 * 60 * 1000);
