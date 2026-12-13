// Servidor de IA de «Mi inversión» (Cloudflare Workers AI).
// Va aparte del servidor del banco: si algo falla aquí, el banco no se entera.
//
// Qué necesita en Cloudflare:
//   · Enlace de tipo «Workers AI» con el nombre de variable AI
//   · Secreto APP_TOKEN con la misma llave que muestra la app
//   · (Opcional, para sincronizar) enlace «Espacio de nombres de KV» con el nombre DATOS.
//     Ahí se guarda tu copia CIFRADA en el móvil: este servidor no puede leerla.
//
// Con el plan gratuito de Workers no se cobra nada: si un día se gasta la
// cuota gratuita, la IA deja de contestar hasta el día siguiente.

const MODELOS = [
  '@cf/openai/gpt-oss-120b',            // el mejor de los gratuitos para redactar en español
  '@cf/google/gemma-4-26b-a4b-it',      // reserva, más barato
  '@cf/meta/llama-4-scout-17b-16e-instruct',
];

const REGLAS = `Eres el asistente de la app personal «Mi inversión» de un inversor particular español.
Escribe siempre en español de España, claro y breve, con euros en formato español (1.234,56 €).
Usa solo los datos que te pasan; si falta un dato, dilo en vez de inventarlo.
Formato: párrafos cortos y listas con guiones. Puedes usar **negrita**. Nada de tablas.`;

const ORIGENES = ['https://naramsin24.github.io'];

export default {
  async fetch(req, env) {
    const origen = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ORIGENES.includes(origen) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origen) ? origen : ORIGENES[0],
      'Access-Control-Allow-Headers': 'Content-Type, X-Llave',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Vary': 'Origin',
    };
    const json = (d, st = 200) => new Response(JSON.stringify(d), { status: st, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const ruta = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (ruta === '/' || ruta === '/ping') {
      const llaveOk = !!env.APP_TOKEN && req.headers.get('X-Llave') === env.APP_TOKEN;
      return json({ ok: true, servicio: 'ia', ia: !!env.AI, llave: !!env.APP_TOKEN, llaveOk, datos: !!env.DATOS });
    }
    if (!env.APP_TOKEN || req.headers.get('X-Llave') !== env.APP_TOKEN) return json({ error: 'Llave incorrecta' }, 401);

    // Índice de miedo y codicia de CNN (dato público, sin API oficial)
    if (ruta === '/miedo') {
      try {
        const r = await fetch('https://production.dataviz.cnn.io/index/fearandgreed/graphdata', {
          headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 'Accept': 'application/json', 'Referer': 'https://edition.cnn.com/', 'Origin': 'https://edition.cnn.com' },
          cf: { cacheTtl: 1800, cacheEverything: true },
        });
        if (!r.ok) return json({ error: 'CNN no responde (' + r.status + ')' }, 502);
        const d = await r.json(), f = d.fear_and_greed || {};
        if (typeof f.score !== 'number') return json({ error: 'CNN ha cambiado el formato' }, 502);
        const comp = {};
        for (const k of ['market_momentum_sp500', 'stock_price_strength', 'stock_price_breadth', 'put_call_options', 'market_volatility_vix', 'junk_bond_demand', 'safe_haven_demand'])
          if (d[k] && typeof d[k].score === 'number') comp[k] = { score: d[k].score, rating: d[k].rating || '' };
        return json({ score: f.score, rating: f.rating || '', t: f.timestamp || '', cierre: f.previous_close, semana: f.previous_1_week, mes: f.previous_1_month, ano: f.previous_1_year, comp });
      } catch (e) { return json({ error: 'No se pudo leer el índice de CNN' }, 502); }
    }

    // Índice de Precios de Vivienda del INE (trimestral, por comunidad autónoma)
    if (ruta === '/vivienda') {
      const zona = (new URL(req.url).searchParams.get('zona') || 'valenciana').toLowerCase();
      for (const tabla of [76201, 25171]) {
        try {
          const r = await fetch(`https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/${tabla}?nult=80`, { headers: { 'User-Agent': 'Mozilla/5.0 (MiInversion)', 'Accept': 'application/json' }, cf: { cacheTtl: 86400, cacheEverything: true } });
          if (!r.ok) continue;
          const d = await r.json();
          if (!Array.isArray(d)) continue;
          const sin = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
          const e = d.find(x => { const n = sin(x.Nombre); return n.includes(sin(zona)) && n.includes('general') && n.includes('indice') && !n.includes('variaci'); });
          if (!e || !Array.isArray(e.Data)) continue;
          const PER = { 19: 1, 20: 2, 21: 3, 22: 4 };
          const serie = e.Data.filter(x => typeof x.Valor === 'number').map(x => {
            let q = PER[x.FK_Periodo];
            if (!q && x.Fecha) q = Math.floor(new Date(x.Fecha).getUTCMonth() / 3) + 1;
            return { anio: x.Anyo, q, v: x.Valor };
          }).filter(x => x.anio && x.q).sort((a, b) => a.anio - b.anio || a.q - b.q);
          if (serie.length < 2) continue;
          return json({ nombre: e.Nombre, tabla, serie });
        } catch (e) { /* prueba la siguiente tabla */ }
      }
      return json({ error: 'No se pudo leer el índice del INE' }, 502);
    }

    // Copia cifrada para sincronizar dispositivos
    if (ruta === '/datos') {
      if (!env.DATOS) return json({ error: 'Falta el enlace KV con el nombre DATOS en el Worker ia' }, 500);
      if (req.method === 'GET') return json((await env.DATOS.get('datos', { type: 'json' })) || {});
      if (req.method === 'POST') {
        let d;
        try { d = await req.json(); } catch (e) { return json({ error: 'Petición no válida' }, 400); }
        if (typeof d.cifrado !== 'string' || !d.cifrado.startsWith('{') || d.cifrado.length > 20e6) return json({ error: 'Datos no válidos' }, 400);
        const ant = await env.DATOS.get('datos', { type: 'json' });
        const t = Number(d.t) || Date.now();
        if (ant && !d.forzar && t < Number(ant.t || 0)) return json({ error: 'En la nube hay datos más nuevos', t: ant.t }, 409);
        if (ant) await env.DATOS.put('datos-anterior', JSON.stringify(ant));
        await env.DATOS.put('datos', JSON.stringify({ cifrado: d.cifrado, t, disp: String(d.disp || '').slice(0, 30), subido: Date.now() }));
        return json({ ok: true, t });
      }
      return json({ error: 'Método no permitido' }, 405);
    }

    if (!env.AI) return json({ error: 'Falta el enlace de Workers AI (nombre de variable AI)' }, 500);
    if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

    let b;
    try { b = await req.json(); } catch (e) { return json({ error: 'Petición no válida' }, 400); }
    const ctx = String(b.contexto || '').slice(0, 12000);

    try {
      if (ruta === '/preguntar') {
        const q = String(b.pregunta || '').trim().slice(0, 1000);
        if (!q) return json({ error: 'Falta la pregunta' }, 400);
        const hist = (Array.isArray(b.historial) ? b.historial : []).slice(-6)
          .filter(m => m && (m.role === 'user' || m.role === 'assistant'))
          .map(m => ({ role: m.role, content: String(m.content || '').slice(0, 2000) }));
        const r = await pedir(env, [
          { role: 'system', content: REGLAS + '\n\nDATOS ACTUALES DE LA CARTERA:\n' + ctx },
          ...hist,
          { role: 'user', content: q },
        ], 1200);
        return json(r);
      }

      if (ruta === '/informe') {
        const r = await pedir(env, [
          { role: 'system', content: REGLAS },
          { role: 'user', content: `Redacta un informe de mi cartera con estos datos.
Estructura: 1) Resumen en dos frases. 2) Cómo va cada inversión (ganancia, peso frente a su objetivo). 3) Aportaciones: ritmo de los últimos meses. 4) Liquidez y cuentas. 5) Dos o tres cosas a vigilar, sin recomendar operaciones.
Máximo 350 palabras.

DATOS:
${ctx}` },
        ], 1500);
        return json(r);
      }

      if (ruta === '/noticias') {
        const consultas = [...new Set((Array.isArray(b.consultas) ? b.consultas : []).map(s => String(s).trim()).filter(Boolean))].slice(0, 6);
        consultas.push('bolsas mercados');
        const listas = await Promise.all(consultas.map(q => titulares(q)));
        const vistos = new Set(), todos = [];
        listas.forEach((l, i) => l.slice(0, 6).forEach(t => {
          const k = t.titulo.toLowerCase().slice(0, 60);
          if (!vistos.has(k)) { vistos.add(k); todos.push({ ...t, tema: consultas[i] }); }
        }));
        todos.sort((a, b) => (b.t || 0) - (a.t || 0));
        const lista = todos.slice(0, 30);
        if (!lista.length) return json({ texto: 'No he encontrado titulares recientes.', titulares: [] });
        const r = await pedir(env, [
          { role: 'system', content: REGLAS },
          { role: 'user', content: `Estos son titulares de la última semana sobre los mercados de mis ETF (${consultas.join(', ')}).
Resume en 5 a 8 guiones qué ha pasado y a qué parte de mi cartera afecta cada cosa. Usa solo lo que dicen los titulares, sin inventar cifras.
Termina con una frase de contexto, sin predicciones.

MIS INVERSIONES:
${ctx}

TITULARES:
${lista.map(t => `- [${t.tema}] ${t.titulo}${t.fuente ? ' (' + t.fuente + ')' : ''}${t.fecha ? ' · ' + t.fecha : ''}`).join('\n')}` },
        ], 1500);
        return json({ ...r, titulares: lista });
      }
      if (ruta === '/expertos') {
        const hoy = new Date(), anio = hoy.getUTCMonth() >= 9 ? hoy.getUTCFullYear() + 1 : hoy.getUTCFullYear();
        const temas = (Array.isArray(b.temas) ? b.temas : []).filter(x => x && x.es && x.en).slice(0, 6);
        temas.push({ es: 'previsiones bolsa', en: 'stock market outlook strategists' });
        const busq = [];
        for (const x of temas) { busq.push([googleRSS(String(x.es) + ' ' + anio + ' when:14d', 'es'), x.es]); busq.push([googleRSS(String(x.en) + ' ' + anio + ' when:14d', 'en'), x.en]); }
        const listas = await Promise.all([
          ...busq.map(([u, tema]) => leerRSS(u).then(l => l.slice(0, 5).map(i => ({ ...i, tema })))),
          ...BLOGS.map(([n, u]) => leerRSS(u, { fuente: n, desc: 260 }).then(l => l.filter(i => i.t > Date.now() - 15 * 864e5).slice(0, 3).map(i => ({ ...i, tema: 'blog' })))),
        ]);
        const vistos = new Set(), todos = [];
        for (const l of listas) for (const i of l) { const k = i.titulo.toLowerCase().slice(0, 60); if (!vistos.has(k)) { vistos.add(k); todos.push(i); } }
        todos.sort((a, b) => (b.t || 0) - (a.t || 0));
        const lista = todos.slice(0, 40);
        if (!lista.length) return json({ texto: 'No he encontrado opiniones recientes.', titulares: [] });
        const r = await pedir(env, [
          { role: 'system', content: REGLAS },
          { role: 'user', content: `Abajo tienes titulares y extractos de las dos últimas semanas, de medios y blogs de inversión de todo el mundo (en español e inglés), sobre las perspectivas de los mercados en los que invierto.
Haz un resumen en español de QUÉ DICEN LOS EXPERTOS. Tú no opinas ni haces previsiones: solo recoges las de otros.
Estructura:
**Tono general**: en qué coinciden la mayoría.
Un apartado por mercado que aparezca (EE. UU., bolsa mundial, emergentes, oro, Europa…): quién es optimista y quién pesimista, con las cifras u objetivos que den y su argumento.
**Voces que discrepan**: si las hay.
Reglas: cita cada dato con su número entre corchetes, por ejemplo [4], y di siempre quién lo dice (entidad, autor o medio). Usa solo lo que aparece en los titulares y extractos; si no queda claro quién lo dice, no lo atribuyas. Traduce al español lo que esté en inglés. Máximo 380 palabras.

MIS INVERSIONES:
${ctx.slice(0, 3000)}

FUENTES:
${lista.map((t, i) => `[${i + 1}] (${t.fuente || 'sin fuente'}${t.fecha ? ', ' + t.fecha : ''}) ${t.titulo}${t.desc ? ' — ' + t.desc : ''}`).join('\n')}` },
        ], 1800);
        return json({ ...r, titulares: lista });
      }
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 502);
    }
    return json({ error: 'Ruta desconocida' }, 404);
  },
};

// Pregunta a la IA, probando el siguiente modelo si uno falla
async function pedir(env, messages, max) {
  let ultimo;
  for (const modelo of MODELOS) {
    try {
      const r = await env.AI.run(modelo, { messages, max_tokens: max, temperature: 0.3 });
      const t = limpiar(texto(r));
      if (t) return { texto: t, modelo };
      ultimo = new Error('Respuesta vacía');
    } catch (e) { ultimo = e; }
  }
  const m = String(ultimo && ultimo.message || ultimo || '');
  if (/neuron|quota|limit|4006|capacity/i.test(m)) throw new Error('Se ha gastado la cuota gratuita de hoy. Vuelve a probar mañana.');
  throw new Error('La IA no ha contestado: ' + m);
}

// Las respuestas llegan con formas distintas según el modelo
function texto(r) {
  if (!r) return '';
  if (typeof r === 'string') return r;
  if (typeof r.response === 'string') return r.response;
  const c = r.choices && r.choices[0];
  if (c && c.message && typeof c.message.content === 'string') return c.message.content;
  if (c && typeof c.text === 'string') return c.text;
  if (Array.isArray(r.output)) {
    for (const o of r.output) {
      if (o && o.type === 'message' && Array.isArray(o.content)) {
        const t = o.content.map(x => x && (x.text || '')).join('');
        if (t) return t;
      }
    }
  }
  if (r.result) return texto(r.result);
  return '';
}
const limpiar = t => String(t || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();

// Titulares de Google Noticias (España, última semana)
const titulares = q => leerRSS(googleRSS(q + ' when:7d', 'es'));
function googleRSS(q, idioma) {
  const e = idioma === 'en' ? '&hl=en-US&gl=US&ceid=US:en' : '&hl=es&gl=ES&ceid=ES:es';
  return 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + e;
}
// Lee un canal RSS: titular, fuente, fecha, enlace y (si se pide) un extracto corto
async function leerRSS(url, op = {}) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (MiInversion; lector RSS personal)' }, cf: { cacheTtl: 1800 } });
    if (!r.ok) return [];
    const xml = await r.text();
    return xml.split(/<item[\s>]/).slice(1).map(it => {
      const tag = n => { const m = it.match(new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '>')); return m ? desXML(m[1]) : ''; };
      const fuente = op.fuente || tag('source');
      let titulo = tag('title');
      if (fuente && titulo.endsWith(' - ' + fuente)) titulo = titulo.slice(0, -(fuente.length + 3));
      const pd = Date.parse(tag('pubDate')) || 0;
      const link = tag('link');
      const desc = op.desc ? tag('description').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, op.desc) : '';
      return {
        titulo, fuente, t: pd, desc,
        fecha: pd ? new Date(pd).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' }) : '',
        link: /^https:\/\//.test(link) ? link : '',
      };
    }).filter(x => x.titulo);
  } catch (e) { return []; }
}
// Blogs de inversión con canal público
const BLOGS = [
  ['A Wealth of Common Sense (Ben Carlson)', 'https://awealthofcommonsense.com/feed/'],
  ['The Irrelevant Investor (Michael Batnick)', 'https://theirrelevantinvestor.com/feed/'],
  ['Of Dollars and Data (Nick Maggiulli)', 'https://ofdollarsanddata.com/feed/'],
  ['Abnormal Returns', 'https://abnormalreturns.com/feed/'],
];
const desXML = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
