# HIDROMET · Río Paraguay

Monitor hidrométrico minimalista en tiempo real para el corredor del **Río Paraguay** (Puerto Formosa, Puerto Pilcomayo, Puerto Bermejo e Isla del Cerrito) y su confluencia con el **Río Paraná** (Corrientes).

## Criterio de datos
- **Solo mediciones reales observadas**: sin proyecciones futuras ni simuladores manuales.
- **Análisis claro de bajante o crecida**: variaciones reales observadas en `24h` y `72h` con estado explícito (`EN BAJANTE`, `BAJANTE SOSTENIDA`, `ESTACIONARIO`, `EN CRECIDA`).
- **Fuentes oficiales**: INA (`alerta.ina.gob.ar/a5` · RHN/PNA) y Open-Meteo.

## Semáforo de estado actual
- **Verde (`#16a34a`, < 35%)**: nivel normal.
- **Amarillo-Anaranjado (`#ffab30`, 35%–69%)**: alerta activa o drenaje lento.
- **Rojo (`#ef4444`, ≥ 70%)**: cota de evacuación superada actualmente.

## Seguridad
- `robots.txt` + `<meta name="robots" content="noai, noimageai">` contra crawlers de IA/scrapers.
- Política CSP estricta (`script-src 'self'`, `connect-src` limitado únicamente a INA y Open-Meteo, `object-src 'none'`, `form-action 'none'`).
- Validación estricta de rangos numéricos y cooldown de 15 s en actualización manual.
