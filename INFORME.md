# Informe de Datos — Monitor independiente con datos oficiales (Río Paraguay)

**Autoría y Dirección de Sistemas:** Gabriel Salas  
**Repositorio:** `https://github.com/gabisalasok/flood`  
**Acceso Web:** `https://gabisalasok.github.io/flood/`

---

## 1. ¿Qué es esta aplicación?
Es un monitor hidrometeorológico independiente, web, minimalista y de acceso público en tiempo real basado en datos oficiales, diseñado para seguir el estado real del **Río Paraguay** en su tramo medio-inferior y su confluencia con el **Río Paraná**, cubriendo los pasos y ciudades ribereñas clave:
- **Puerto Formosa** (Formosa, Argentina)
- **Clorinda** (Formosa, Argentina — hidrómetro en Puerto Pilcomayo + clima propio)
- **Herradura** (Formosa, Argentina — altura de referencia tomada de Puerto Formosa + clima propio)
- **Alberdi** (Ñeembucú, Paraguay — altura de referencia tomada de Puerto Formosa; cruce fluvial directo)
- **Puerto Pilcomayo** (Clorinda, Formosa, Argentina)
- **Puerto Bermejo** (Chaco, Argentina)
- **Isla del Cerrito** (Confluencia Paraguay–Paraná, Chaco, Argentina)
- **Corrientes / Barranqueras** (Río Paraná, como referencia del efecto remanso o tapón hidráulico aguas abajo)

---

## 2. ¿Cuál es su fin y qué busca realmente?
La aplicación busca **informar con responsabilidad, precisión y cero sensacionalismo** a vecinos, familias ribereñas y personas que cruzan entre Paraguay (Alberdi) y Argentina (Formosa) ante eventos de crecida, desborde o bloqueo de drenaje urbano:

1. **Evitar la desinformación de redes sociales:** centraliza en una sola pantalla lecturas reales de organismos oficiales sin cadenas virales ni rumores.
2. **Explicar por qué el río "no corre":** compara en tiempo real la altura del tramo Paraguay frente a la altura del Paraná en la confluencia (Corrientes / Cerrito). Cuando el Paraná está alto, frena el escurrimiento natural y bloquea los desagües pluviales urbanos.
3. **No generar pánico infundado:**
   - **No tiene simuladores manuales** que permitan alterar valores y fabricar capturas falsas.
   - **No muestra proyecciones futuras especulativas** ni curvas hacia fechas próximas que puedan alarmar antes de que un hecho ocurra.
   - **Clarifica cuando el río está en bajante:** distingue de forma explícita entre **EN CRECIDA**, **ESTACIONARIO**, **EN BAJANTE** y **BAJANTE SOSTENIDA** usando la variación real observada de las últimas `24 h` y `72 h`.
4. **Lectura visual inmediata por semáforo:** cambia toda su señal visual entre **Verde (`0%–60%`)**, **Amarillo-Anaranjado (`#ffab30`, `61%–80%`)** y **Rojo (`81%–100%`)**.

---

## 3. ¿Cómo toma la información?
Cada vez que una persona abre la página (y automáticamente cada **5 minutos** mientras permanece abierta), el navegador consulta de forma directa y sin intermediarios:

1. **Instituto Nacional del Agua (INA · API A5):**
   - **Telemetría horaria automática RHN/SSRH** (ej. serie `6951` en Puerto Formosa y `34035` en Isla del Cerrito).
   - **Registros oficiales diarios de Prefectura Naval Argentina (PNA)** integrados en INA (`55` Pilcomayo, `57` Formosa, `58` Bermejo, `59` Cerrito, `19` Corrientes, `20` Barranqueras) y afluente Bermejo en Puerto Velaz (`6918`).
   - **Alberdi (PY):** utiliza las cotas oficiales de **DMH–DINAC Paraguay** (`Alerta: 6.00 m`, `Evacuación: 7.00 m`, registradas en estación INA `165`) y referencia hidrométrica directa del mismo tramo frente a Puerto Formosa debido a que el feed `alturas_dinac` tiene acceso restringido (`public: false`) para consulta abierta directa, enlazando siempre al portal oficial de la DMH.
2. **Open-Meteo (Modelos meteorológicos globales):**
   - Obtiene en vivo temperatura, humedad, lluvia actual (`mm/h`), probabilidad máxima de lluvia en `24 h` y acumulado previsto a `24 h` y `72 h` para las coordenadas exactas de cada localidad (incluida Alberdi).

---

## 4. Fórmula de riesgo
El índice de **Riesgo Actual (0% a 100%)** evalúa exclusivamente condiciones **presentes y variaciones observadas**:

$$\text{Riesgo Actual} = 0.40\cdot F_{\text{Altura}} + 0.20\cdot F_{\text{Tendencia Real}} + 0.20\cdot F_{\text{Remanso}} + 0.20\cdot F_{\text{Lluvia}}$$

- **`F_Altura` (40%):** posición del nivel actual respecto a las cotas oficiales de *Alerta* y *Evacuación* de cada puerto.
- **`F_Tendencia Real` (20%):** variación observada en las últimas `24 h` y `72 h`. Si el río baja (`<= -3 cm/24h`), este factor desciende para reflejar la bajante real.
- **`F_Remanso` (20%):** grado de taponamiento en la descarga hacia el Río Paraná (Corrientes e Isla del Cerrito).
- **`F_Lluvia` (20%):** lluvia actual y prevista en `24 h / 72 h`, amplificada cuando el río supera la cota de alerta/evacuación porque los desagües por gravedad quedan bloqueados.

**Regla fija de seguridad:** si el nivel actual observado alcanza o supera la cota oficial de *Evacuación*, el indicador marca **Rojo (81%+)** siempre, incluso si el río está estacionario y sin lluvias. Si alcanza o supera la cota de *Alerta*, nunca muestra Verde (mínimo **61%**, Amarillo-Anaranjado `#ffab30`).

---

## 5. Sostenibilidad, coste y ciberseguridad
- **Coste operativo:** **$0/mes** (alojamiento estático en GitHub Pages + API abierta INA A5 + Open-Meteo).
- **Seguridad aplicada:** `robots.txt` y meta `noai, noimageai` contra crawlers de IA/scrapers, **Content Security Policy (CSP)** estricta (`script-src 'self'`, conexiones limitadas únicamente a INA y Open-Meteo), validación estricta de rangos numéricos y cooldown de 15 s en actualización manual.

---
**Gabriel Salas**  
Técnico en comunicación y diseño visual
