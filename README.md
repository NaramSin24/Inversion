# Mi inversión

Cartera de inversión y simulador para el móvil. Una sola página web, sin servidor: **los datos se guardan solo en el propio móvil** (este repositorio no contiene ningún dato personal).

## Qué hace
- Patrimonio total: inversiones (núcleo indexado y satélite) y cuentas bancarias.
- Peso actual de cada ETF frente a su peso objetivo.
- Reparto de la aportación del mes para acercarse a los pesos objetivo sin vender.
- Historial de aportaciones y planes automáticos.
- Simulador a largo plazo con tres escenarios, inflación y subida anual de la aportación.
- Estimación de impuestos si se vendiera hoy (escala estatal del ahorro, 19 % a 30 %).
- Patrimonio neto: también vivienda, coche y otros bienes, y deudas (préstamos, hipoteca) con los meses que quedan.
- Rentabilidad real: TIR (XIRR) con las fechas de cada aportación y TWR con una foto diaria del valor.
- Exposición por países y sectores, con la composición aproximada de cada índice (MSCI y S&P, 2026).
- Simulador de una venta concreta (impuesto con las ganancias del año) y, en el simulador, reducir aportaciones unos años y objetivo de patrimonio.
- Informe en PDF para guardar o compartir.
- Sincronización entre dispositivos opcional: los datos se cifran en el dispositivo (AES-GCM con una frase) y se guardan en el servidor propio de Cloudflare.
- Copia de seguridad en un archivo .json.
- Asistente con IA (opcional): informe de la cartera, resumen de noticias de los ETF y preguntas sobre tus datos. Funciona con un servidor propio de Cloudflare Workers AI (código en `cloudflare/ia-worker.js`, sin ningún secreto). La app solo envía un resumen de los datos a ese servidor y guarda las respuestas en el móvil.

Herramienta de cálculo personal: no es asesoramiento financiero.
