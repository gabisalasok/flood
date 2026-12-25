// HIDROMET · Río Paraguay (Solo datos oficiales en vivo)
// Fuentes: Instituto Nacional del Agua (alerta.ina.gob.ar/a5) + Open-Meteo

const STATIONS = {
  formosa: {
    key: 'formosa',
    name: 'Puerto Formosa',
    city: 'Formosa',
    lat: -26.1775,
    lon: -58.1781,
    alert: 7.80,
    evac: 8.30,
    low: 1.60,
    maxScale: 11.5,
    seriesRhn: 6951,
    seriesPna: 57,
    pronoSeriesId: 3127,
    fallbackHeight: 9.95,
    fallbackDeltaCm: 19,
    fallbackTime: '2026-12-25T15:00:00.000Z'
  },
  pilcomayo: {
    key: 'pilcomayo',
    name: 'Puerto Pilcomayo',
    city: 'Clorinda',
    lat: -25.2847,
    lon: -57.7186,
    alert: 5.35,
    evac: 6.00,
    low: 1.00,
    maxScale: 11.2,
    seriesRhn: null,
    seriesPna: 55,
    pronoSeriesId: 1525,
    fallbackHeight: 9.35,
    fallbackDeltaCm: 11,
    fallbackTime: '2026-12-25T18:00:00.000Z'
  },
  bermejo: {
    key: 'bermejo',
    name: 'Puerto Bermejo',
    city: 'Pto. Bermejo',
    lat: -26.9267,
    lon: -58.5067,
    alert: 6.50,
    evac: 7.00,
    low: 1.20,
    maxScale: 10.5,
    seriesRhn: null,
    seriesPna: 58,
    pronoSeriesId: null,
    fallbackHeight: 8.39,
    fallbackDeltaCm: 13,
    fallbackTime: '2026-12-25T18:00:00.000Z'
  },
  cerrito: {
    key: 'cerrito',
    name: 'Isla del Cerrito',
    city: 'Cerrito',
    lat: -27.2958,
    lon: -58.6231,
    alert: 6.20,
    evac: 6.80,
    low: 1.20,
    maxScale: 10.5,
    seriesRhn: 34035,
    seriesPna: 59,
    pronoSeriesId: null,
    fallbackHeight: 8.91,
    fallbackDeltaCm: 2,
    fallbackTime: '2026-12-25T17:00:00.000Z'
  }
};

const DOWNSTREAM_STATIONS = {
  velaz: { seriesId: 6918, alert: 4.5, evac: 5.5, fallback: 5.01 },
  corrientes: { seriesId: 19, alert: 6.50, evac: 7.00, fallback: 8.15 },
  barranqueras: { seriesId: 20, alert: 6.00, evac: 6.50, fallback: 7.92 }
};

const state = {
  selectedKey: 'formosa',
  liveData: {
    stations: {},
    downstream: {},
    forecasts: {},
    weather: {},
    lastSync: null,
    usedFallback: false
  }
};

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '--');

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
  const end = new Date(now.getTime() + 2 * 24 * 3600 * 1000);
  const iso = (d) => d.toISOString().slice(0, 19);
  return { start: iso(start), end: iso(end) };
}

async function fetchInaSeries(seriesId, start, end) {
  if (!seriesId) return [];
  const url = `https://alerta.ina.gob.ar/a5/obs/puntual/series/${seriesId}/observaciones?timestart=${encodeURIComponent(start)}&timeend=${encodeURIComponent(end)}&format=json`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data
    .filter((p) => typeof p.valor === 'number' && p.timestart)
    .sort((a, b) => new Date(a.timestart) - new Date(b.timestart));
}

async function fetchInaForecast(calId) {
  const url = `https://alerta.ina.gob.ar/a5/sim/calibrados/${calId}/corridas/last?includeProno=true&format=json`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchWeather(lat, lon) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,precipitation&hourly=precipitation_probability,precipitation&forecast_days=4&timezone=America/Argentina/Buenos_Aires`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function summarizeSeries(rhnObs, pnaObs, fallbackHeight, fallbackDeltaCm, fallbackTime) {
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
    return { current: fallbackHeight, delta24Cm: fallbackDeltaCm, timestamp: fallbackTime, sourceLabel, series: [], usedFallback: true };
  }

  const latest = primary[primary.length - 1];
  const latestMs = new Date(latest.timestart).getTime();
  const targetPrevMs = latestMs - 24 * 3600 * 1000;

  let bestPrev = null;
  let bestDist = Infinity;
  for (let i = primary.length - 2; i >= 0; i--) {
    const t = new Date(primary[i].timestart).getTime();
    const ageH = (latestMs - t) / 3600000;
    if (ageH >= 6 && ageH <= 48) {
      const dist = Math.abs(t - targetPrevMs);
      if (dist < bestDist) {
        bestDist = dist;
        bestPrev = primary[i];
      }
    }
  }
  if (!bestPrev && primary.length >= 2) bestPrev = primary[primary.length - 2];

  const delta24Cm = bestPrev ? Math.round((latest.valor - bestPrev.valor) * 100) : 0;
  const chartObs = (hasPna ? pnaObs : primary).slice(-14).map((p) => ({ time: p.timestart, val: p.valor }));
  if (hasRhn && hasPna) {
    const lastPnaMs = new Date(pnaObs[pnaObs.length - 1].timestart).getTime();
    const extraRhn = rhnObs.filter((p) => new Date(p.timestart).getTime() > lastPnaMs);
    if (extraRhn.length) {
      const lp = extraRhn[extraRhn.length - 1];
      chartObs.push({ time: lp.timestart, val: lp.valor });
    }
  }

  return { current: latest.valor, delta24Cm, timestamp: latest.timestart, sourceLabel, series: chartObs, usedFallback: false };
}

function summarizeWeather(raw) {
  if (!raw || !raw.current || !raw.hourly) {
    return { temp: 32, humidity: 58, rainNow: 0, prob24: 20, rain24: 0, rain72: 0, usedFallback: true };
  }
  const nowIso = raw.current.time;
  const times = raw.hourly.time || [];
  let startIdx = times.findIndex((t) => t >= nowIso.slice(0, 13));
  if (startIdx < 0) startIdx = 0;

  let rain24 = 0;
  let rain72 = 0;
  let prob24 = 0;
  for (let i = startIdx; i < Math.min(times.length, startIdx + 72); i++) {
    const p = Number(raw.hourly.precipitation[i] || 0);
    const pr = Number(raw.hourly.precipitation_probability[i] || 0);
    if (i < startIdx + 24) {
      rain24 += p;
      if (pr > prob24) prob24 = pr;
    }
    rain72 += p;
  }

  return {
    temp: raw.current.temperature_2m,
    humidity: raw.current.relative_humidity_2m,
    rainNow: raw.current.precipitation || 0,
    prob24,
    rain24: Number(rain24.toFixed(1)),
    rain72: Number(rain72.toFixed(1)),
    usedFallback: false
  };
}

function computeFloodRisk({ stationCfg, height, delta24Cm, forecastPoints, cerritoHeight, corrientesHeight, weather }) {
  const { alert, evac, low } = stationCfg;

  let fAltura = 0;
  if (height > low && height < alert) {
    fAltura = ((height - low) / (alert - low)) * 38;
  } else if (height >= alert && height < evac) {
    fAltura = 38 + ((height - alert) / (evac - alert)) * 34;
  } else if (height >= evac) {
    fAltura = 72 + Math.min(28, ((height - evac) / 1.8) * 28);
  }

  let fTendencia = clamp(30 + delta24Cm * 2.2, 0, 100);
  if (forecastPoints && forecastPoints.length) {
    const maxMain = Math.max(...forecastPoints.map((p) => p.main));
    const jump = maxMain - height;
    if (jump > 0.1) fTendencia = Math.min(100, fTendencia + Math.min(35, jump * 40));
  }
  if (height >= evac && delta24Cm >= -2) fTendencia = Math.max(fTendencia, 58);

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
  if (height >= evac + 0.50) probability = Math.max(probability, 76);
  else if (height >= evac) probability = Math.max(probability, 70);
  else if (height >= alert) probability = Math.max(probability, 40);
  probability = clamp(probability, 0, 100);

  let level = 'green';
  let label = 'NORMAL';
  if (probability >= 70) {
    level = 'red';
    label = 'CRÍTICO · EVACUACIÓN';
  } else if (probability >= 35) {
    level = 'amber';
    label = 'ALERTA';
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

function renderHydroChart(cfg, obsSeries, forecastPoints, currentHeight) {
  const wrap = document.getElementById('hydroChartWrap');
  const pronoMain = (forecastPoints || []).map((p) => ({
    time: p.time,
    val: p.main,
    low: p.inferior ?? p.main,
    high: p.superior ?? p.main
  }));

  const allVals = [
    cfg.alert, cfg.evac, currentHeight,
    ...obsSeries.map((p) => p.val),
    ...pronoMain.flatMap((p) => [p.low, p.high, p.val])
  ].filter(Number.isFinite);

  const minY = Math.max(0, Math.floor(Math.min(...allVals) - 0.8));
  const maxY = Math.ceil(Math.max(...allVals) + 0.6);

  const W = 720;
  const H = 220;
  const pad = { top: 14, right: 16, bottom: 26, left: 42 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const totalPoints = Math.max(2, obsSeries.length + pronoMain.length);
  const xAt = (idx) => pad.left + (idx / (totalPoints - 1)) * plotW;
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
  obsSeries.forEach((pt, idx) => {
    const x = xAt(idx);
    const y = yAt(pt.val);
    obsPath += (idx === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`);
    obsDots += `<circle cx="${x}" cy="${y}" r="2.8" fill="#0f172a"><title>${formatShortTime(pt.time)}: ${pt.val.toFixed(2)} m</title></circle>`;
    if (idx === 0 || idx === obsSeries.length - 1 || idx % 3 === 0) {
      labels += `<text x="${x}" y="${H - 6}" text-anchor="middle" fill="#64748b" font-size="10" font-family="JetBrains Mono">${formatShortDate(pt.time)}</text>`;
    }
  });

  let pronoBand = '';
  let pronoPath = '';
  let pronoDots = '';
  if (pronoMain.length) {
    const offset = Math.max(0, obsSeries.length - 1);
    const topPts = [];
    const botPts = [];
    pronoMain.forEach((pt, i) => {
      const x = xAt(offset + i);
      topPts.push(`${x},${yAt(pt.high)}`);
      botPts.unshift(`${x},${yAt(pt.low)}`);
      pronoPath += (i === 0 ? `M ${x} ${yAt(pt.val)}` : ` L ${x} ${yAt(pt.val)}`);
      pronoDots += `<circle cx="${x}" cy="${yAt(pt.val)}" r="2.8" fill="#7400df"><title>INA ${formatShortDate(pt.time)}: ${pt.val.toFixed(2)} m</title></circle>`;
      if (i > 0 && (i === pronoMain.length - 1 || i % 3 === 0)) {
        labels += `<text x="${x}" y="${H - 6}" text-anchor="middle" fill="#7400df" font-size="10" font-family="JetBrains Mono">${formatShortDate(pt.time)}</text>`;
      }
    });
    pronoBand = `<polygon points="${topPts.concat(botPts).join(' ')}" fill="rgba(116,0,223,0.10)" />`;
  }

  wrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}">
      ${grid}
      ${thresholds}
      ${pronoBand}
      ${obsPath ? `<path d="${obsPath}" fill="none" stroke="#0f172a" stroke-width="2.2" stroke-linejoin="round"/>` : ''}
      ${pronoPath ? `<path d="${pronoPath}" fill="none" stroke="#7400df" stroke-width="2" stroke-dasharray="4 3"/>` : ''}
      ${obsDots}
      ${pronoDots}
      ${labels}
    </svg>
  `;
}

function render() {
  const cfg = STATIONS[state.selectedKey];
  const liveStation = state.liveData.stations[state.selectedKey] || {
    current: cfg.fallbackHeight, delta24Cm: cfg.fallbackDeltaCm, timestamp: cfg.fallbackTime, sourceLabel: 'Respaldo', series: []
  };
  const cerritoLive = state.liveData.stations.cerrito || { current: STATIONS.cerrito.fallbackHeight };
  const corrLive = state.liveData.downstream.corrientes || { current: DOWNSTREAM_STATIONS.corrientes.fallback };
  const weather = state.liveData.weather[state.selectedKey] || summarizeWeather(null);

  const height = liveStation.current;
  const delta24Cm = liveStation.delta24Cm;
  const corrientesHeight = corrLive.current;
  const cerritoHeight = cerritoLive.current;

  const forecastPoints = state.liveData.forecasts[cfg.pronoSeriesId] || [];
  const risk = computeFloodRisk({ stationCfg: cfg, height, delta24Cm, forecastPoints, cerritoHeight, corrientesHeight, weather });

  document.body.setAttribute('data-alert', risk.level);

  document.getElementById('stripLabel').textContent = risk.label;
  document.getElementById('stripSummary').textContent = `${cfg.name} · ${fmt(height)} m (Evac ${fmt(cfg.evac)} m) · ${risk.probability}%`;
  document.getElementById('modePill').textContent = state.liveData.usedFallback ? 'RESPALDO' : 'EN VIVO';
  document.getElementById('lastSync').textContent = state.liveData.lastSync ? formatShortTime(state.liveData.lastSync) : '—';

  document.getElementById('gaugePercent').textContent = `${risk.probability}%`;
  document.getElementById('gaugeArc').style.strokeDashoffset = (150.8 * (1 - risk.probability / 100)).toFixed(2);
  document.getElementById('stateChip').textContent = risk.level === 'red' ? 'ROJO' : risk.level === 'amber' ? '#FFAB30' : 'VERDE';
  document.getElementById('factorRow').textContent = `H:${risk.fAltura} · T:${risk.fTendencia} · R:${risk.fRemanso} · L:${risk.fLluvia}`;

  document.getElementById('riverStationTitle').textContent = cfg.name.toUpperCase();
  document.getElementById('riverSourceBadge').textContent = `${liveStation.sourceLabel} · ${formatShortTime(liveStation.timestamp)}`;
  document.getElementById('riverHeight').textContent = fmt(height);
  document.getElementById('thresholdFill').style.width = `${clamp((height / cfg.maxScale) * 100, 0, 100)}%`;
  document.getElementById('markerAlert').style.left = `${clamp((cfg.alert / cfg.maxScale) * 100, 0, 100)}%`;
  document.getElementById('markerEvac').style.left = `${clamp((cfg.evac / cfg.maxScale) * 100, 0, 100)}%`;

  const sign = delta24Cm > 0 ? '+' : '';
  document.getElementById('riverDelta24').textContent = `24h: ${sign}${delta24Cm}cm`;
  document.getElementById('labelThresholds').textContent = `A:${fmt(cfg.alert)} E:${fmt(cfg.evac)}`;
  document.getElementById('riverForecastMax').textContent = forecastPoints.length ? `+7d: ${fmt(Math.max(...forecastPoints.map((p) => p.main)))}m` : '';

  document.getElementById('weatherCityTitle').textContent = `CLIMA · ${cfg.city.toUpperCase()}`;
  document.getElementById('wDrainage').textContent = height >= cfg.evac ? 'Drenaje bloqueado' : height >= cfg.alert ? 'Drenaje lento' : 'Drenaje libre';
  document.getElementById('wTemp').textContent = `${Math.round(weather.temp)}`;
  document.getElementById('wRainNow').textContent = `${fmt(weather.rainNow, 1)} mm/h`;
  document.getElementById('wRainProb').textContent = `${Math.round(weather.prob24)}%`;
  document.getElementById('wRainSums').textContent = `${weather.rain24}/${weather.rain72} mm`;
  document.getElementById('wHumidity').textContent = `${Math.round(weather.humidity)}%`;

  const formosaH = state.liveData.stations.formosa?.current ?? STATIONS.formosa.fallbackHeight;
  const slope = formosaH - corrientesHeight;
  document.getElementById('hydraulicSlope').textContent = `Δ ${fmt(slope)}m · ${corrientesHeight >= 6.5 ? 'Remanso' : 'Libre'}`;

  const nodes = [
    { key: 'pilcomayo', name: 'Pto. Pilcomayo', h: state.liveData.stations.pilcomayo?.current ?? STATIONS.pilcomayo.fallbackHeight, a: 5.35, e: 6.00, pick: true },
    { key: 'formosa', name: 'Pto. Formosa', h: formosaH, a: 7.80, e: 8.30, pick: true },
    { key: 'velaz', name: 'Pto. Velaz (Bermejo)', h: state.liveData.downstream.velaz?.current ?? DOWNSTREAM_STATIONS.velaz.fallback, a: 4.50, e: 5.50, pick: false },
    { key: 'bermejo', name: 'Pto. Bermejo', h: state.liveData.stations.bermejo?.current ?? STATIONS.bermejo.fallbackHeight, a: 6.50, e: 7.00, pick: true },
    { key: 'cerrito', name: 'Isla del Cerrito', h: cerritoHeight, a: 6.20, e: 6.80, pick: true },
    { key: 'corrientes', name: 'Corrientes (Paraná)', h: corrientesHeight, a: 6.50, e: 7.00, pick: false }
  ];

  const cWrap = document.getElementById('corridorNodes');
  cWrap.innerHTML = nodes.map((n) => {
    const cls = n.h >= n.e ? 'c-red' : n.h >= n.a ? 'c-amber' : 'c-green';
    const sel = n.key === state.selectedKey ? 'selected' : '';
    return `
      <div class="c-row ${sel}" ${n.pick ? `data-pick-station="${n.key}"` : ''}>
        <div><span class="c-dot ${cls}"></span>${n.name}</div>
        <span class="mono micro">E:${fmt(n.e, 1)}</span>
        <strong class="mono">${fmt(n.h)} m</strong>
      </div>
    `;
  }).join('');
  cWrap.querySelectorAll('[data-pick-station]').forEach((el) => {
    el.addEventListener('click', () => selectStation(el.getAttribute('data-pick-station')));
  });

  document.getElementById('hydroChartTitle').textContent = `${cfg.name.toUpperCase()} · SERIE + PRONÓSTICO INA`;
  renderHydroChart(cfg, liveStation.series || [], forecastPoints, height);
}

async function loadAllData() {
  const btn = document.getElementById('refreshBtn');
  btn.disabled = true;
  const { start, end } = buildInaRange();
  let anyFallback = false;

  try {
    await Promise.all([
      ...Object.values(STATIONS).map(async (cfg) => {
        try {
          const [rhn, pna] = await Promise.all([
            cfg.seriesRhn ? fetchInaSeries(cfg.seriesRhn, start, end).catch(() => []) : Promise.resolve([]),
            cfg.seriesPna ? fetchInaSeries(cfg.seriesPna, start, end).catch(() => []) : Promise.resolve([])
          ]);
          const sum = summarizeSeries(rhn, pna, cfg.fallbackHeight, cfg.fallbackDeltaCm, cfg.fallbackTime);
          if (sum.usedFallback) anyFallback = true;
          state.liveData.stations[cfg.key] = sum;
        } catch { anyFallback = true; }
      }),
      ...Object.entries(DOWNSTREAM_STATIONS).map(async ([k, cfg]) => {
        try {
          const obs = await fetchInaSeries(cfg.seriesId, start, end);
          state.liveData.downstream[k] = summarizeSeries(obs, null, cfg.fallback, 0, null);
        } catch {
          anyFallback = true;
          state.liveData.downstream[k] = { current: cfg.fallback, delta24Cm: 0 };
        }
      }),
      fetchInaForecast(312).then((data) => {
        if (data && Array.isArray(data.series)) {
          data.series.forEach((s) => {
            const grouped = {};
            (s.pronosticos || []).forEach((p) => {
              if (!grouped[p.timestart]) grouped[p.timestart] = { time: p.timestart };
              grouped[p.timestart][p.qualifier] = p.valor;
            });
            state.liveData.forecasts[s.series_id] = Object.values(grouped)
              .filter((g) => Number.isFinite(g.main))
              .sort((a, b) => new Date(a.time) - new Date(b.time));
          });
        }
      }).catch(() => { anyFallback = true; }),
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
    btn.disabled = false;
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
  document.getElementById('refreshBtn').addEventListener('click', loadAllData);
}

bindEvents();
render();
loadAllData();
setInterval(loadAllData, 5 * 60 * 1000);
