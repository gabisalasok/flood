# HIDROMET · Río Paraguay

Monitor hidrométrico minimalista en tiempo real para el corredor del **Río Paraguay** (Puerto Formosa, Puerto Pilcomayo, Puerto Bermejo e Isla del Cerrito) y su confluencia con el **Río Paraná** (Corrientes).

## Fuentes oficiales en vivo
- **INA (Instituto Nacional del Agua · API A5 / RHN / PNA)**: alturas observadas y pronóstico oficial `tabprono_paraguay`.
- **Open-Meteo**: condiciones climáticas actuales y probabilidad/acumulado de lluvia a 24 h y 72 h.

## Semáforo y cálculo de riesgo
- **Verde (`#16a34a`, < 35%)**: nivel normal.
- **Amarillo-Anaranjado (`#ffab30`, 35%–69%)**: alerta activa o drenaje lento.
- **Rojo (`#ef4444`, ≥ 70%)**: cota de evacuación superada, efecto remanso activo o riesgo crítico.

Sin simuladores ni manipulación manual de valores para evitar capturas engañosas.
