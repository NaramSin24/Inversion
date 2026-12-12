# Mi inversión

Cartera de inversión y simulador para el móvil. Una sola página web, sin servidor: **los datos se guardan solo en el propio móvil** (este repositorio no contiene ningún dato personal).

## Qué hace
- Patrimonio total: inversiones (núcleo indexado y satélite) y cuentas bancarias.
- Peso actual de cada ETF frente a su peso objetivo.
- Reparto de la aportación del mes para acercarse a los pesos objetivo sin vender.
- Historial de aportaciones y planes automáticos.
- Simulador a largo plazo con tres escenarios, inflación y subida anual de la aportación.
- Estimación de impuestos si se vendiera hoy (escala estatal del ahorro, 19 % a 30 %).
- Copia de seguridad en un archivo .json.
- Asistente con IA (opcional): informe de la cartera, resumen de noticias de los ETF y preguntas sobre tus datos. Funciona con un servidor propio de Cloudflare Workers AI (código en `cloudflare/ia-worker.js`, sin ningún secreto). La app solo envía un resumen de los datos a ese servidor y guarda las respuestas en el móvil.

Herramienta de cálculo personal: no es asesoramiento financiero.
