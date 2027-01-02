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
    maxScale: 12.5,
    seriesRhn: 6951,
    seriesPna: 57,
    fallbackHeight: 10.87,
    fallbackDelta24Cm: 6,
    fallbackDelta72Cm: 28,
    fallbackTime: '2027-01-01T23:00:00.000Z'
  },
  alberdi: {
    key: 'alberdi',
    name: 'Alberdi (PY)',
    city: 'Alberdi (PY)',
    lat: -26.1888,
    lon: -58.1474,
    alert: 6.00,
    evac: 7.00,
    low: 1.50,
    maxScale: 12.5,
    seriesRhn: null,
    seriesPna: null,
    mirrorStation: 'formosa',
    mirrorNote: 'Altura de referencia tomada de Puerto Formosa (INA · RHN). DMH Paraguay no expone feed abierto; cotas de Alberdi: A 6.00 m · E 7.00 m.',
    fallbackHeight: 10.87,
    fallbackDelta24Cm: 6,
    fallbackDelta72Cm: 28,
    fallbackTime: '2027-01-01T23:00:00.000Z'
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
    maxScale: 12.0,
    seriesRhn: null,
    seriesPna: 55,
    fallbackHeight: 9.71,
    fallbackDelta24Cm: 3,
    fallbackDelta72Cm: 14,
    fallbackTime: '2026-12-31T03:00:00.000Z'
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
    maxScale: 11.5,
    seriesRhn: null,
    seriesPna: 58,
    fallbackHeight: 8.89,
    fallbackDelta24Cm: 11,
    fallbackDelta72Cm: 32,
    fallbackTime: '2026-12-31T03:00:00.000Z'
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
    maxScale: 11.5,
    seriesRhn: 34035,
    seriesPna: 59,
    fallbackHeight: 8.97,
    fallbackDelta24Cm: -2,
    fallbackDelta72Cm: -6,
    fallbackTime: '2027-01-02T01:00:00.000Z'
  }
};

const DOWNSTREAM_STATIONS = {
  velaz: { seriesId: 6918, alert: 4.5, evac: 5.5, fallback: 4.70 },
  corrientes: { seriesId: 19, alert: 6.50, evac: 7.00, fallback: 8.38 },
  barranqueras: { seriesId: 20, alert: 6.00, evac: 6.50, fallback: 8.10 }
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

function formatDeltaCm(cm) {
  if (!Number.isFinite(cm)) return '—';
  const sign = cm > 0 ? '+' : '';
  return `${sign}${cm}cm`;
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
    return { code: 'rising', label: 'EN CRECIDA', css: 'trend-rising' };
  }
  if (delta72Cm <= -6) {
    return { code: 'falling', label: 'ESTAC. (TRAS BAJANTE)', css: 'trend-falling' };
  }
  return { code: 'steady', label: 'ESTACIONARIO', css: 'trend-steady' };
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
    return {
      current: fallbackHeight,
      delta24Cm: fallbackDeltaCm,
      delta72Cm: fallbackDelta72Cm,
      trend: classifyTrend(fallbackDeltaCm, fallbackDelta72Cm),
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

  const chartObs = (hasPna ? pnaObs : primary).slice(-9).map((p) => ({ time: p.timestart, val: p.valor }));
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
    series: chartObs.slice(-9),
    usedFallback: false
  };
}

function summarizeWeather(raw) {
  if (!raw || !raw.current || !raw.hourly) {
    return { temp: 30, humidity: 64, rainNow: 0, prob24: 25, rain24: 0, rain72: 4, usedFallback: true };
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

// Geometría orgánica de pétalos redondeados inspirada en la imagen de referencia
function buildRoundedPetalPath(cx, cy, rIn, rOut, aStart, aEnd, corner = 11) {
  const span = aEnd - aStart;
  const rMid = (rIn + rOut) / 2;
  const cIn = Math.min(corner, (rOut - rIn) * 0.35, (rIn * span) * 0.42);
  const cOut = Math.min(corner, (rOut - rIn) * 0.35, (rOut * span) * 0.42);

  const pt = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];

  const aInPad = cIn / Math.max(12, rIn);
  const aOutPad = cOut / Math.max(12, rOut);

  const [p1x, p1y] = pt(rIn + cIn, aStart);
  const [p2x, p2y] = pt(rOut - cOut, aStart);
  const [p3x, p3y] = pt(rOut, aStart + aOutPad);
  const [p4x, p4y] = pt(rOut, aEnd - aOutPad);
  const [p5x, p5y] = pt(rOut - cOut, aEnd);
  const [p6x, p6y] = pt(rIn + cIn, aEnd);
  const [p7x, p7y] = pt(rIn, aEnd - aInPad);
  const [p8x, p8y] = pt(rIn, aStart + aInPad);

  const [c1x, c1y] = pt(rOut, aStart);
  const [c2x, c2y] = pt(rOut, aEnd);
  const [c3x, c3y] = pt(rIn, aEnd);
  const [c4x, c4y] = pt(rIn, aStart);

  return [
    `M ${p1x.toFixed(2)} ${p1y.toFixed(2)}`,
    `L ${p2x.toFixed(2)} ${p2y.toFixed(2)}`,
    `Q ${c1x.toFixed(2)} ${c1y.toFixed(2)} ${p3x.toFixed(2)} ${p3y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 0 1 ${p4x.toFixed(2)} ${p4y.toFixed(2)}`,
    `Q ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${p5x.toFixed(2)} ${p5y.toFixed(2)}`,
    `L ${p6x.toFixed(2)} ${p6y.toFixed(2)}`,
    `Q ${c3x.toFixed(2)} ${c3y.toFixed(2)} ${p7x.toFixed(2)} ${p7y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 0 0 ${p8x.toFixed(2)} ${p8y.toFixed(2)}`,
    `Q ${c4x.toFixed(2)} ${c4y.toFixed(2)} ${p1x.toFixed(2)} ${p1y.toFixed(2)} Z`
  ].join(' ');
}

function renderPetalWheel(wrapEl, items) {
  if (!wrapEl) return;
  const size = 400;
  const cx = 200;
  const cy = 200;
  const rIn = 30;
  const rOut = 178;
  const n = items.length;
  const gap = 0.045;
  const step = (Math.PI * 2) / n;

  let tracks = '';
  let fills = '';
  let labels = '';

  items.forEach((item, idx) => {
    const a0 = -Math.PI / 2 + idx * step + gap / 2;
    const a1 = -Math.PI / 2 + (idx + 1) * step - gap / 2;
    const midA = (a0 + a1) / 2;

    const trackD = buildRoundedPetalPath(cx, cy, rIn, rOut, a0, a1, 13);
    tracks += `<path d="${trackD}" fill="#3a3d45" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>`;

    const pct = clamp(item.pct, 0.14, 1);
    const rFill = rIn + (rOut - rIn) * pct;
    const fillD = buildRoundedPetalPath(cx, cy, rIn + 3, rFill - 2, a0 + 0.015, a1 - 0.015, 11);
    fills += `<path d="${fillD}" fill="${item.color}" opacity="${item.opacity ?? 0.96}"><title>${item.label}: ${item.value}</title></path>`;

    const rText = rIn + (rOut - rIn) * 0.64;
    const tx = cx + rText * Math.cos(midA);
    const ty = cy + rText * Math.sin(midA);
    const darkInk = pct >= 0.56 && (item.color === '#ffffff' || item.color === '#ffab30' || item.color === '#22c55e');
    const ink = darkInk ? '#18191c' : '#ffffff';
    const subInk = darkInk ? 'rgba(24,25,28,0.78)' : 'rgba(255,255,255,0.78)';

    labels += `
      <text x="${tx.toFixed(1)}" y="${(ty - 3).toFixed(1)}" text-anchor="middle" fill="${ink}" font-family="Space Grotesk, sans-serif" font-size="16" font-weight="700">${item.value}</text>
      <text x="${tx.toFixed(1)}" y="${(ty + 13).toFixed(1)}" text-anchor="middle" fill="${subInk}" font-family="Inter, sans-serif" font-size="10.5" font-weight="600">${item.label}</text>
    `;
  });

  wrapEl.innerHTML = `
    <svg viewBox="0 0 ${size} ${size}" role="img" aria-label="Variables hidrometeorológicas radiales">
      ${tracks}
      ${fills}
      <circle cx="${cx}" cy="${cy}" r="22" fill="#202124" stroke="#7400df" stroke-width="2"/>
      ${labels}
    </svg>
  `;
}

// Columna vertical ilustrativa de altura real del río (Propuesta A)
function renderRiverColumn(cfg, height, risk) {
  const wrap = document.getElementById('riverColumnWrap');
  if (!wrap) return;

  const W = 176;
  const H = 310;
  const colX = 64;
  const colW = 68;
  const topY = 18;
  const botY = 286;
  const colH = botY - topY;
  const maxM = cfg.maxScale;

  const yForM = (m) => botY - clamp(m / maxM, 0, 1) * colH;
  const waterY = yForM(height);
  const alertY = yForM(cfg.alert);
  const evacY = yForM(cfg.evac);
  const waterColor = risk.level === 'red' ? '#ef4444' : risk.level === 'amber' ? '#ffab30' : '#22c55e';

  let ticks = '';
  for (let m = 0; m <= Math.floor(maxM); m += 2) {
    const y = yForM(m);
    ticks += `<line x1="${colX - 8}" y1="${y}" x2="${colX}" y2="${y}" stroke="rgba(255,255,255,0.28)" stroke-width="1"/>`;
    ticks += `<text x="${colX - 12}" y="${y + 3.5}" text-anchor="end" fill="#a6abb6" font-family="JetBrains Mono" font-size="10">${m}m</text>`;
  }

  wrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Altura vertical del río en metros">
      <defs>
        <clipPath id="colClip">
          <rect x="${colX}" y="${topY}" width="${colW}" height="${colH}" rx="12"/>
        </clipPath>
      </defs>
      ${ticks}
      <!-- Contenedor columna ceniza -->
      <rect x="${colX}" y="${topY}" width="${colW}" height="${colH}" rx="12" fill="#32353b" stroke="rgba(255,255,255,0.12)" stroke-width="1.2"/>
      <!-- Agua vertical desde la base hasta la altura real -->
      <g clip-path="url(#colClip)">
        <rect x="${colX}" y="${waterY}" width="${colW}" height="${botY - waterY + 4}" fill="${waterColor}" opacity="0.88"/>
        <rect x="${colX}" y="${waterY}" width="${colW}" height="4" fill="#ffffff" opacity="0.85"/>
      </g>
      <!-- Líneas de corte Alerta y Evacuación -->
      <line x1="${colX - 4}" y1="${alertY}" x2="${colX + colW + 4}" y2="${alertY}" stroke="#ffab30" stroke-width="1.8" stroke-dasharray="4 3"/>
      <text x="${colX + colW + 7}" y="${alertY + 3.5}" fill="#ffab30" font-family="JetBrains Mono" font-size="9.5" font-weight="700">A ${cfg.alert.toFixed(1)}</text>

      <line x1="${colX - 4}" y1="${evacY}" x2="${colX + colW + 4}" y2="${evacY}" stroke="#ef4444" stroke-width="1.8" stroke-dasharray="4 3"/>
      <text x="${colX + colW + 7}" y="${evacY + 3.5}" fill="#ef4444" font-family="JetBrains Mono" font-size="9.5" font-weight="700">E ${cfg.evac.toFixed(1)}</text>

      <!-- Etiqueta vertical sobre el nivel del agua -->
      <text x="${colX + colW / 2}" y="${Math.min(botY - 12, waterY + 20)}" text-anchor="middle" fill="${risk.level === 'amber' ? '#1a1200' : '#ffffff'}" font-family="Space Grotesk" font-size="13" font-weight="700">${fmt(height)}m</text>
      <text x="${colX + colW / 2}" y="${H - 4}" text-anchor="middle" fill="#a6abb6" font-family="JetBrains Mono" font-size="9.5">ESCALA REAL</text>
    </svg>
  `;
}

// Barras verticales diarias (reemplaza línea horizontal para respetar lectura vertical de altura)
function renderDailyVerticalBars(cfg, series, currentHeight) {
  const wrap = document.getElementById('dailyBarsWrap');
  if (!wrap) return;

  const points = series.length ? series : [{ time: new Date().toISOString(), val: currentHeight }];
  const W = 360;
  const H = 124;
  const pad = { top: 14, right: 8, bottom: 22, left: 32 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxM = cfg.maxScale;
  const minM = Math.max(0, Math.floor(Math.min(cfg.alert - 1.5, ...points.map((p) => p.val)) - 0.5));
  const yFor = (v) => pad.top + ((maxM - v) / (maxM - minM || 1)) * plotH;

  const slotW = plotW / Math.max(1, points.length);
  const barW = Math.min(22, Math.max(10, slotW * 0.58));

  let bars = '';
  let labels = '';
  points.forEach((pt, i) => {
    const cx = pad.left + slotW * i + slotW / 2;
    const x = cx - barW / 2;
    const yTop = yFor(pt.val);
    const barH = Math.max(4, pad.top + plotH - yTop);
    const color = pt.val >= cfg.evac ? '#ef4444' : pt.val >= cfg.alert ? '#ffab30' : '#ffffff';
    const isLast = i === points.length - 1;
    bars += `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="4" fill="${color}" opacity="${isLast ? 1 : 0.68}" stroke="${isLast ? '#7400df' : 'none'}" stroke-width="1.5"><title>${formatShortTime(pt.time)}: ${pt.val.toFixed(2)} m</title></rect>`;
    if (i === 0 || isLast || i % 2 === 0) {
      labels += `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="#a6abb6" font-family="JetBrains Mono" font-size="9">${formatShortDate(pt.time)}</text>`;
    }
  });

  const yAlert = yFor(cfg.alert);
  const yEvac = yFor(cfg.evac);

  wrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Alturas verticales observadas por día">
      <line x1="${pad.left}" y1="${yAlert}" x2="${W - pad.right}" y2="${yAlert}" stroke="#ffab30" stroke-width="1" stroke-dasharray="3 3"/>
      <line x1="${pad.left}" y1="${yEvac}" x2="${W - pad.right}" y2="${yEvac}" stroke="#ef4444" stroke-width="1" stroke-dasharray="3 3"/>
      <text x="${pad.left - 4}" y="${pad.top + 8}" text-anchor="end" fill="#a6abb6" font-family="JetBrains Mono" font-size="9">${maxM.toFixed(0)}m</text>
      <text x="${pad.left - 4}" y="${pad.top + plotH}" text-anchor="end" fill="#a6abb6" font-family="JetBrains Mono" font-size="9">${minM.toFixed(0)}m</text>
      ${bars}
      ${labels}
    </svg>
  `;
}

// Propuesta B: 7 columnas verticales comparativas del corredor completo en metros reales
function renderBasinColumns(nodes, selectedKey) {
  const wrap = document.getElementById('basinColumnsWrap');
  if (!wrap) return;

  const W = 640;
  const H = 330;
  const pad = { top: 24, right: 16, bottom: 52, left: 38 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const maxM = 12.5;

  const yFor = (m) => pad.top + (1 - clamp(m / maxM, 0, 1)) * plotH;

  let grid = '';
  for (let m = 0; m <= 12; m += 2) {
    const y = yFor(m);
    grid += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>`;
    grid += `<text x="${pad.left - 6}" y="${y + 3.5}" text-anchor="end" fill="#a6abb6" font-family="JetBrains Mono" font-size="10">${m}m</text>`;
  }

  const slot = plotW / nodes.length;
  const colW = 46;
  let cols = '';

  nodes.forEach((n, i) => {
    const cx = pad.left + slot * i + slot / 2;
    const x = cx - colW / 2;
    const yWater = yFor(n.h);
    const yAlert = yFor(n.a);
    const yEvac = yFor(n.e);
    const fill = n.h >= n.e ? '#ef4444' : n.h >= n.a ? '#ffab30' : '#22c55e';
    const isSel = n.key === selectedKey;
    const stroke = isSel ? '#7400df' : 'rgba(255,255,255,0.14)';
    const strokeW = isSel ? 2.4 : 1;

    cols += `
      <g class="${n.pick ? 'basin-col-clickable' : ''}" ${n.pick ? `data-pick-station="${n.key}"` : ''}>
        <rect x="${x}" y="${pad.top}" width="${colW}" height="${plotH}" rx="10" fill="#32353b" stroke="${stroke}" stroke-width="${strokeW}"/>
        <rect x="${x + 2}" y="${yWater}" width="${colW - 4}" height="${Math.max(4, pad.top + plotH - yWater - 2)}" rx="8" fill="${fill}" opacity="0.9"/>
        <line x1="${x - 3}" y1="${yAlert}" x2="${x + colW + 3}" y2="${yAlert}" stroke="#ffab30" stroke-width="1.5" stroke-dasharray="3 2"/>
        <line x1="${x - 3}" y1="${yEvac}" x2="${x + colW + 3}" y2="${yEvac}" stroke="#ef4444" stroke-width="1.5" stroke-dasharray="3 2"/>
        <text x="${cx}" y="${Math.max(14, yWater - 7)}" text-anchor="middle" fill="#ffffff" font-family="Space Grotesk" font-size="12" font-weight="700">${fmt(n.h)}</text>
        <text x="${cx}" y="${pad.top + plotH + 16}" text-anchor="middle" fill="${isSel ? '#ffab30' : '#ffffff'}" font-family="Inter" font-size="10.5" font-weight="700">${n.short}</text>
        <text x="${cx}" y="${pad.top + plotH + 30}" text-anchor="middle" fill="#a6abb6" font-family="JetBrains Mono" font-size="9">E:${fmt(n.e, 1)}m</text>
      </g>
    `;
  });

  wrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Comparación vertical del corredor completo en metros">
      ${grid}
      ${cols}
    </svg>
  `;

  wrap.querySelectorAll('[data-pick-station]').forEach((el) => {
    el.addEventListener('click', () => selectStation(el.getAttribute('data-pick-station')));
  });
}

function getStationSummary(key) {
  const cfg = STATIONS[key];
  const direct = state.liveData.stations[key];
  if (direct) return direct;
  if (cfg.mirrorStation && state.liveData.stations[cfg.mirrorStation]) {
    const m = state.liveData.stations[cfg.mirrorStation];
    return { ...m, sourceLabel: `Ref. Formosa (${m.sourceLabel})` };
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

  document.getElementById('stateChip').textContent = risk.level === 'red' ? 'ROJO' : risk.level === 'amber' ? '#FFAB30' : 'VERDE';
  document.getElementById('riverStationTitle').textContent = cfg.name.toUpperCase();
  const trendPill = document.getElementById('trendPill');
  trendPill.textContent = liveStation.trend.label;
  trendPill.className = `trend-pill mono ${liveStation.trend.css}`;

  const mirrorEl = document.getElementById('mirrorNotice');
  if (mirrorEl) {
    if (cfg.mirrorNote) {
      mirrorEl.textContent = cfg.mirrorNote;
      mirrorEl.classList.remove('hidden');
    } else {
      mirrorEl.textContent = '';
      mirrorEl.classList.add('hidden');
    }
  }

  const hEl = document.getElementById('riverHeight');
  if (hEl) hEl.textContent = document.body.getAttribute('data-view') === 'b' ? `${fmt(height)} m` : fmt(height);

  const srcEl = document.getElementById('riverSourceBadge');
  if (srcEl) srcEl.textContent = `${liveStation.sourceLabel} · ${formatShortTime(liveStation.timestamp)}`;

  const riskInline = document.getElementById('riskScoreInline');
  if (riskInline) riskInline.textContent = `${risk.probability}%`;

  const deltasEl = document.getElementById('riverDeltas');
  if (deltasEl) deltasEl.textContent = `${formatDeltaCm(delta24Cm)} / ${formatDeltaCm(delta72Cm)}`;

  const threshEl = document.getElementById('labelThresholds');
  if (threshEl) threshEl.textContent = `${fmt(cfg.alert)} / ${fmt(cfg.evac)} m`;

  const drainEl = document.getElementById('wDrainage');
  if (drainEl) drainEl.textContent = height >= cfg.evac ? 'Bloqueado' : height >= cfg.alert ? 'Lento' : 'Libre';

  const wCityEl = document.getElementById('weatherCityTitle');
  if (wCityEl) wCityEl.textContent = `${cfg.city} · ${Math.round(weather.temp)}°C`;

  const riskColor = risk.level === 'red' ? '#ef4444' : risk.level === 'amber' ? '#ffab30' : '#22c55e';
  const wheelSummary = document.getElementById('wheelRiskSummary');
  if (wheelSummary) wheelSummary.textContent = `Riesgo ${risk.probability}%`;

  // Datos alrededor del río en el rosetón de pétalos
  const petalItems = [
    { label: 'Riesgo', value: `${risk.probability}%`, pct: risk.probability / 100, color: riskColor },
    { label: 'Altura', value: `${fmt(height)}m`, pct: height / cfg.maxScale, color: '#ffffff' },
    { label: 'Var 24h', value: formatDeltaCm(delta24Cm), pct: clamp(0.25 + Math.abs(delta24Cm) / 35, 0.16, 1), color: delta24Cm >= 3 ? '#ffab30' : '#ffffff' },
    { label: 'Remanso', value: `${risk.fRemanso}%`, pct: risk.fRemanso / 100, color: '#7400df' },
    { label: 'Lluvia 24h', value: `${weather.rain24}mm`, pct: clamp(weather.rain24 / 60, 0.16, 1), color: '#ffab30' },
    { label: 'Prob. 24h', value: `${Math.round(weather.prob24)}%`, pct: weather.prob24 / 100, color: '#ffab30' },
    { label: 'Humedad', value: `${Math.round(weather.humidity)}%`, pct: weather.humidity / 100, color: '#ffffff' },
    { label: 'Temp', value: `${Math.round(weather.temp)}°C`, pct: clamp(weather.temp / 45, 0.2, 1), color: '#ffffff' }
  ];

  renderPetalWheel(document.getElementById('petalWheelWrap'), petalItems);
  renderRiverColumn(cfg, height, risk);
  renderDailyVerticalBars(cfg, liveStation.series || [], height);

  const formosaS = getStationSummary('formosa');
  const alberdiS = getStationSummary('alberdi');
  const slope = formosaS.current - corrientesHeight;
  const slopeEl = document.getElementById('hydraulicSlope');
  if (slopeEl) slopeEl.textContent = `Δ ${fmt(slope)}m · ${corrientesHeight >= 6.5 ? 'Remanso activo' : 'Libre'}`;

  const nodes = [
    { key: 'pilcomayo', name: 'Pto. Pilcomayo (AR)', short: 'Pilcomayo', h: getStationSummary('pilcomayo').current, a: 5.35, e: 6.00, pick: true },
    { key: 'alberdi', name: 'Alberdi (PY · Ref. Formosa)', short: 'Alberdi*', h: alberdiS.current, a: 6.00, e: 7.00, pick: true },
    { key: 'formosa', name: 'Pto. Formosa (AR)', short: 'Formosa', h: formosaS.current, a: 7.80, e: 8.30, pick: true },
    { key: 'velaz', name: 'Pto. Velaz (Bermejo)', short: 'Velaz', h: state.liveData.downstream.velaz?.current ?? DOWNSTREAM_STATIONS.velaz.fallback, a: 4.50, e: 5.50, pick: false },
    { key: 'bermejo', name: 'Pto. Bermejo (AR)', short: 'Bermejo', h: getStationSummary('bermejo').current, a: 6.50, e: 7.00, pick: true },
    { key: 'cerrito', name: 'Isla del Cerrito (AR)', short: 'Cerrito', h: cerritoHeight, a: 6.20, e: 6.80, pick: true },
    { key: 'corrientes', name: 'Corrientes (Paraná)', short: 'Corrientes', h: corrientesHeight, a: 6.50, e: 7.00, pick: false }
  ];

  // Propuesta A corridor strip
  const cWrap = document.getElementById('corridorNodes');
  if (cWrap) {
    cWrap.replaceChildren();
    nodes.forEach((n) => {
      const cls = n.h >= n.e ? 'c-red' : n.h >= n.a ? 'c-amber' : 'c-green';
      const pill = document.createElement('div');
      pill.className = `c-pill${n.key === state.selectedKey ? ' selected' : ''}`;
      if (n.pick) {
        pill.setAttribute('data-pick-station', n.key);
        pill.addEventListener('click', () => selectStation(n.key));
      }

      const top = document.createElement('div');
      top.className = 'c-pill-top';
      const dot = document.createElement('span');
      dot.className = `c-dot ${cls}`;
      top.append(dot, document.createTextNode(n.short));

      const val = document.createElement('div');
      val.className = 'c-pill-val';
      val.textContent = `${fmt(n.h)} m`;

      const meta = document.createElement('div');
      meta.className = 'c-pill-meta';
      meta.textContent = `A:${fmt(n.a, 1)} E:${fmt(n.e, 1)}`;

      pill.append(top, val, meta);
      cWrap.appendChild(pill);
    });
  }

  // Propuesta B basin vertical columns
  renderBasinColumns(nodes, state.selectedKey);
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
