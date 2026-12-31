/* MADA · Enlace del cliente (apartado 35). Enlace: portal.html#<secreto>.
   Qué ve cada uno lo decide la app (app/portal.py); aquí solo se pinta, siempre con textContent.
   - Del secreto salen el nombre de la fila y la clave (AES-GCM). Ni GitHub ni Google ven el contenido.
   - En el móvil se guarda cifrado: se abre sin cobertura mientras la última comprobación tenga menos de 14 días.
   - Cada versión lleva un número que solo sube: el móvil recuerda el último y no acepta una anterior.
   - Si el servidor dice que la fila ya no existe, o que Oier ha cerrado el enlace, se borra lo guardado y no se enseña nada.
   - Dentro de la ficha de MADA (mismo origen) recibe los datos por postMessage: ni red, ni móvil, ni service worker. */
(function (root) {
  'use strict';
  var doc = root.document, T = root.PORTAL_PAGINA || {}, L = root.Lista;
  var DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'], LETRA = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  var MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var CLAVES = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'];
  var SECRETO = /^[A-Za-z0-9_-]{43}$/, CADUCA = 14 * 864e5, REVISA = 36e5, MARCAS = 6 * 864e5;

  // ── fechas (funciones puras, con pruebas) ──
  function dosCifras(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + dosCifras(d.getMonth() + 1) + '-' + dosCifras(d.getDate()); }
  function mas(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function diaSemana(d) { return (d.getDay() + 6) % 7; }
  /** La fecha del próximo lunes, martes… contando hoy: la página enseña siempre los siete días que vienen. */
  function proximo(hoy, n) { return mas(hoy, (n - diaSemana(hoy) + 7) % 7); }
  function planDe(p, f) {
    var k = iso(f), t = p.tramos[0];
    p.tramos.forEach(function (x) { if (!x.desde || x.desde <= k) t = x; });
    return p.planes[t.p];
  }
  /** Lo de una fecha: su menú (con los cambios de día hechos en el móvil) y sus entrenos. */
  function diaDe(p, f, cambios) {
    var k = iso(f), n = diaSemana(f), pl = planDe(p, f), otro = cambios && cambios[k];
    var m = typeof otro === 'number' ? otro : n, i = pl.semana[m], x = p.fechas && p.fechas[k];
    return { plan: pl, i: i, menu: i === null || i === undefined ? null : pl.menus[i], de: m, movido: m !== n,
      ent: x ? x.ent : pl.ent[n], c: x ? x.c : (pl.ent_c || [])[n], s: pl.ent_s || [], sc: pl.ent_sc || [] };
  }
  /** Todo lo que hay que comprar de esos días, sumado por la misma función de la lista de la compra. */
  function compra(p, fechas, cambios, op) {
    var platos = [], ch = {}, secs = [], vistas = {};
    fechas.slice(0, 7).forEach(function (f, j) {
      var d = diaDe(p, f, cambios), ings = (d.c || []).concat(j ? [] : d.sc);      // lo que no tiene día fijo, una vez
      (d.menu ? d.menu.tomas : []).forEach(function (t, k) {
        ings = ings.concat(t.c && t.c.length ? t.c[elegida(op, p, d, k)] || t.c[0] : [], t.cc || []);
      });
      platos.push({ id: 'd' + j, name: DIAS[diaSemana(f)], ings: ings });
      ch[CLAVES[j]] = { desayuno: 'd' + j };
      (d.plan.secs || []).forEach(function (s) { if (!vistas[s.slug]) { vistas[s.slug] = 1; secs.push(s); } });
    });
    return L.sum({ slots: { desayuno: platos }, sections: secs }, ch);
  }
  function claveOp(p, d, k) { return p.planes.indexOf(d.plan) + '.' + d.i + '.' + k; }
  function elegida(op, p, d, k) { var n = (op || {})[claveOp(p, d, k)] || 0; return d.menu.tomas[k].op[n] ? n : 0; }
  function valido(p) {
    return !!(p && p.v === 1 && Array.isArray(p.pantallas) && p.t && Array.isArray(p.planes) && p.planes.length && Array.isArray(p.tramos) && p.tramos.length &&
      p.tramos.every(function (t) { return p.planes[t.p]; }) &&
      p.planes.every(function (x) { return Array.isArray(x.menus) && Array.isArray(x.semana) && x.semana.length === 7 && Array.isArray(x.ent); }));
  }
  var Portal = { iso: iso, proximo: proximo, planDe: planDe, diaDe: diaDe, compra: compra, valido: valido };
  root.Portal = Portal;
  if (typeof module !== 'undefined' && module.exports) module.exports = Portal;
  var app = doc && doc.getElementById('portal');
  if (!app) return;

  // ── estado ──
  var P = null, U = {}, V = {}, fila = null, clave = null, vista = false, sinRed = false, pidiendo = null, comprobado = 0, crudo = null, guardado = 0, turno = 0, ultima = 0;
  function cero() { var d = new Date(); return { pantalla: 'semana', dia: diaSemana(d), hoy: iso(d), hoyDia: diaSemana(d), cambiando: false, plato: null, ent: null, que: null, idioma: 'es', dias: null, borrar: false }; }
  function lee(k) { try { return JSON.parse(root.localStorage.getItem('mada_portal:' + fila + k)); } catch (e) { return null; } }
  function pon(k, v) {
    if (vista) return;
    var c = 'mada_portal:' + fila + k;
    try { if (v === null) root.localStorage.removeItem(c); else root.localStorage.setItem(c, JSON.stringify(v)); }
    catch (e) { try { root.localStorage.removeItem(c); } catch (x) {} }      // sin sitio: mejor nada que quedarse con lo de antes
  }
  function guardaU() { pon(':u', U); }
  function t(k) { return P.t[k] || ''; }
  function hueco(s, o) { return s.replace(/\{(\w+)\}/g, function (m, k) { return o[k] === undefined ? m : o[k]; }); }
  function fecha(d) { return d.getDate() + ' de ' + MES[d.getMonth()]; }

  // ── piezas ──
  function el(tag, cls, txt, at) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (Array.isArray(txt)) txt.forEach(function (x) { if (x) e.appendChild(typeof x === 'string' ? doc.createTextNode(x) : x); });
    else if (txt !== undefined && txt !== null) e.textContent = txt;
    if (at) Object.keys(at).forEach(function (a) { e.setAttribute(a, at[a]); });
    return e;
  }
  function boton(txt, fn, cls, at) { var b = el('button', cls || '', txt, at); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function elige(txt, si, fn, f) { return boton(txt, fn, '', { 'aria-pressed': si ? 'true' : 'false', 'data-f': f }); }
  function parrafo(txt, cls) { return txt ? el('p', cls || '', txt) : null; }
  function mete(a, hijos) { hijos.forEach(function (h) { if (h) a.appendChild(h); }); return a; }
  function marca(txt) { return el('div', 'sello', [el('i', '', null, { 'aria-hidden': 'true' }), txt]); }
  function brindis(txt) {
    var b = doc.querySelector('.brindis') || doc.body.appendChild(el('div', 'brindis', '', { role: 'status', 'aria-live': 'polite' }));
    b.textContent = txt; b.hidden = false;
    root.clearTimeout(brindis.t); brindis.t = root.setTimeout(function () { b.hidden = true; b.textContent = ''; }, 4000);
  }
  function dice(txt) {      // para el lector de pantalla: solo anuncia lo que cambia en una zona que ya estaba en la página
    var b = doc.querySelector('.voz') || doc.body.appendChild(el('div', 'voz', '', { role: 'status', 'aria-live': 'polite' }));
    b.textContent = ''; root.setTimeout(function () { b.textContent = txt; }, 100);
  }
  function cabecera(volver) {
    return el('header', '', [el('img', '', null, { src: 'portal/logo.svg', alt: 'mada', width: '112', height: '40' }),
      volver && boton(T.inicio, function () { ir('semana'); }, 'texto s')]);
  }
  function mensaje(txt, repetir) {
    P = null; app.textContent = '';
    mete(app, [cabecera(), el('p', 'grande', txt, { role: 'alert' }), repetir && boton(T.reintentar, function () { abrir(); }, 'lleno')]);
  }

  // ── pantallas ──
  function lineas(ls) {
    return ls.map(function (l) { return el('p', '', l.map(function (r) { return r[1] ? el('b', '', r[0]) : r[0]; })); });
  }
  function semana() {
    var hoy = new Date(), out = [], f = proximo(hoy, V.dia), d = diaDe(P, f, U.cambios);
    out.push(el('h1', '', t('semana.titulo'), { tabindex: '-1' }), parrafo(t('semana.intro')));
    out.push(el('div', 'dias', DIAS.map(function (n, i) {
      var b = elige(LETRA[i], i === V.dia, function () { V.dia = i; V.cambiando = false; pinta(); }, 'd' + i);
      b.setAttribute('aria-label', n + (i === diaSemana(hoy) ? ', hoy' : ''));
      if (i === diaSemana(hoy)) b.className = 'hoy';
      return b;
    }), { role: 'group', 'aria-label': 'Día de la semana' }));
    out.push(el('h2', 'dia', DIAS[V.dia] + ' ' + f.getDate() + '.'));
    (d.ent || []).forEach(function (e) { out.push(marca(el('p', '', [el('b', '', e.n), ' ' + e.t]))); });
    if (d.s.length) out.push(el('p', 'et', t('semana.sin_dia')));
    d.s.forEach(function (e) { out.push(marca(el('p', '', [el('b', '', e.n), ' ' + e.t]))); });
    if (d.movido) {
      out.push(parrafo(hueco(t('semana.cambiado'), { dia: DIAS[d.de] }), 's'));
      out.push(boton(t('semana.volver'), function () { U.cambios = {}; guardaU(); pinta(); }, '', { 'data-f': 'volver' }));
    }
    if (!d.menu) out.push(parrafo(t('semana.vacio')));
    else d.menu.tomas.forEach(function (m, k) {
      var cual = elegida(U.op, P, d, k), caja = el('div');
      if (m.op.length < 2) mete(caja, lineas(m.op[0]));
      else m.op.forEach(function (o, j) {
        if (j) caja.appendChild(el('p', 'o', 'o'));
        caja.appendChild(elige(o.map(function (l) { return el('span', '', l.map(function (r) { return r[1] ? el('b', '', r[0]) : r[0]; })); }), j === cual, function () {
          U.op = U.op || {}; U.op[claveOp(P, d, k)] = j; guardaU(); pinta();
        }, 'o' + k + '.' + j)).className = 'op';
      });
      mete(caja, lineas(m.com || []));
      out.push(el('div', 'toma', [el('h3', 'et', m.n), caja]));
    });
    // El remojo es para la comida del día siguiente. De madrugada, «esta noche» es la que está pasando: la comida es la de hoy
    var esHoy = V.dia === diaSemana(hoy), para = esHoy && hoy.getHours() < 5 ? f : mas(f, 1), rem = (diaDe(P, para, U.cambios).menu || {}).rem;
    if (rem) out.push(el('div', 'oscuro', [el('p', 'et', esHoy ? t('semana.remojo_t') : hueco(t('semana.remojo_otro'), { dia: DIAS[V.dia] })), parrafo(hueco(rem, { dia: DIAS[diaSemana(para)] }))]));
    out.push(parrafo(t('semana.casa'), 's'));
    if (V.cambiando) {
      out.push(el('p', '', [el('b', '', t('semana.cambiar_por'))]));
      out.push(el('div', 'fila', DIAS.map(function (n, i) {
        var g = proximo(hoy, i);
        return i === V.dia || planDe(P, g) !== d.plan ? null : boton(n.charAt(0).toUpperCase() + n.slice(1), function () { cambia(f, g); });
      }).concat(boton(t('semana.cancelar'), function () { V.cambiando = false; pinta(); }, 'texto'))));
    } else out.push(boton(t('semana.cambiar'), function () { V.cambiando = true; pinta(); }, '', { 'data-f': 'cambiar' }));
    var ahora = planDe(P, hoy), otras = P.pantallas.filter(function (x) {       // el plan de ahora puede no tener entrenos y el siguiente sí
      return x !== 'semana' && t(x + '.nombre') && !(x === 'entreno' && !(ahora.entrenos || []).length) && !(x === 'falta' && !(ahora.platos || []).length);
    });
    if (otras.indexOf('lista') >= 0) out.push(nav(['lista']));
    otras = otras.filter(function (x) { return x !== 'lista'; });
    if (otras.length) out.push(el('h2', '', t('semana.tuerce')), nav(otras));
    var pie = [parrafo(t('semana.pie'), 's'), deCuando(d.plan)];
    if (V.borrar) pie.push(parrafo(T.borrar_seguro), el('div', 'fila', [boton(T.borrar_si, borra, 'lleno', { 'data-f': 'borrar' }), boton(T.borrar_no, function () { V.borrar = false; pinta(); })]));
    else pie.push(boton(T.borrar, function () { V.borrar = true; pinta(); }, 'texto s', { 'data-f': 'borrar' }));
    out.push(el('div', 'pie', pie));
    return out;
  }
  /** De cuándo es lo que está leyendo. Va en todas las pantallas: un móvil sin conexión puede llevar días con lo mismo. */
  function deCuando(pl) {
    return parrafo((vista ? [] : [hueco(T.comprobado, { fecha: fecha(new Date(guardado)) })]).concat(hueco(t('semana.fecha'), { fecha: pl.fecha })).join(' '), 's');
  }
  function nav(cuales) { return el('nav', '', cuales.map(function (x) { return boton(t(x + '.nombre'), function () { ir(x); }, '', { 'data-f': 'n-' + x }); })); }
  function cambia(a, b) {
    var c = U.cambios = U.cambios || {}, ma = diaDe(P, a, c).de, mb = diaDe(P, b, c).de;
    c[iso(a)] = mb; c[iso(b)] = ma; guardaU(); V.cambiando = false; pinta();
  }

  function lista() {
    var hoy = new Date(), dias = V.dias || DIAS.map(function () { return true; });
    var out = [parrafo(t('lista.intro')), parrafo(t('lista.dias'), 'et')];
    out.push(el('div', 'dias', DIAS.map(function (n, i) {
      return el('span', '', [elige(LETRA[i], dias[i], function () { V.dias = dias.slice(); V.dias[i] = !dias[i]; pinta(); }, 'l' + i)]).firstChild;
    }), { role: 'group', 'aria-label': t('lista.dias') }));
    [].forEach.call(out[2].children, function (b, i) { b.style.width = '100%'; b.setAttribute('aria-label', DIAS[i]); });
    var fechas = DIAS.map(function (_, i) { return proximo(hoy, i); }).filter(function (_, i) { return dias[i]; });
    if (fechas.some(function (f) { var d = diaDe(P, f); return (d.c || []).length || d.sc.length; })) out.push(parrafo(t('lista.entreno'), 's'));
    var secs = Portal.compra(P, fechas, U.cambios, U.op), ya = U.ya || {};
    if (!secs.length) return out.concat(parrafo(t('lista.vacia')));
    secs.forEach(function (s) {
      out.push(el('h2', '', s.label.toLowerCase() + '.'));
      s.items.forEach(function (it) {
        var c = el('input', '', null, { type: 'checkbox', 'data-f': 'c-' + it.key }), si = ya[it.key] && it.g <= ya[it.key] * 1.01;
        c.checked = !!si;
        var fl = el('label', 'compra' + (si ? ' ya' : ''), [c, el('span', '', it.n), el('em', '', cuanto(s, it))]);
        c.addEventListener('change', function () {
          U.ya = U.ya || {}; U.yaEl = Date.now();
          if (c.checked) U.ya[it.key] = Math.ceil(it.cap || it.g); else delete U.ya[it.key];
          fl.className = 'compra' + (c.checked ? ' ya' : ''); guardaU();
        });
        out.push(fl);
      });
    });
    out.push(el('div', 'fila', [boton(t('lista.compartir'), function () { comparte(secs); }, 'lleno'),
      boton(t('lista.destachar'), function () { U.ya = {}; guardaU(); pinta(); })]));
    return out;
  }
  /** Como se pide en la tienda: «4 huevos» y «2 dientes», sin gramos; de las especias y el vinagre, solo el nombre. */
  function cuanto(s, it) {
    if (it.buy_label) return s.sec === 'deportivos' || /^\d+ (huevo|diente|gel)/.test(it.buy_label) ? it.buy_label : [it.buy_label, el('small', '', it.g_label)];
    return poco(s, it) ? '' : it.g_label;
  }
  function poco(s, it) { return s.sec === 'condimentos' && !it.buy_label && it.g <= 30; }
  function comparte(secs) {
    var ya = U.ya || {}, txt = L.shareText(secs.map(function (s) {
      return { label: s.label, items: s.items.filter(function (i) { return !(ya[i.key] && i.g <= ya[i.key] * 1.01); })
        .map(function (i) { return poco(s, i) ? { n: i.n, g_label: '' } : i; }) };
    }).filter(function (s) { return s.items.length; }), t('lista.nombre')).replace(/: $/gm, '');
    var nav = root.navigator;
    if (nav.share && !vista) { nav.share({ text: txt }).catch(function () {}); return; }
    var no = function () { brindis(t('lista.no_copiada')); };
    if (!nav.clipboard) return no();
    nav.clipboard.writeText(txt).then(function () { brindis(t('lista.copiada')); }, no);
  }

  function falta() {
    var pl = planDe(P, new Date()).platos || [], x = pl[V.plato];
    var out = [parrafo(t('falta.intro'))];
    if (!x) return out.concat(el('div', 'col', pl.map(function (p, i) { return boton(p.t, function () { V.plato = i; pinta(); arriba(); }, '', { 'data-f': 'p' + i }); })));
    out = [boton(t('falta.otro'), function () { V.plato = null; pinta(); arriba(); }, 'texto', { 'data-f': 'otro' }), el('h2', '', x.t.charAt(0).toLowerCase() + x.t.slice(1) + '.')];
    out.push(parrafo(t('falta.si_no'), 'et'));
    x.i.forEach(function (i) { out.push(el('div', 'ing', [el('h3', '', i.n)].concat(i.c.map(function (c) { return el('p', '', c); })))); });
    out.push(el('div', 'oscuro', [el('p', 'et', t('falta.etiqueta_t')), parrafo(t('falta.etiqueta'))]));
    out.push(parrafo(t('falta.nada'), 's'));
    return out;
  }

  function entreno() {
    var es = planDe(P, new Date()).entrenos || [], n = es.length === 1 ? 0 : V.ent, out = [parrafo(t('entreno.intro'))];
    if (es.length > 1) out.push(parrafo(t('entreno.cual'), 'et'), el('div', 'col', es.map(function (e, i) { return elige(e.n, i === n, function () { V.ent = i; pinta(); }, 'e' + i); })));
    if (es[n]) {
      out.push(parrafo(t('entreno.que'), 'et'), el('div', 'col', ['no', 'dia', 'man', 'tar', 'noc'].map(function (k) { return elige(t('entreno.' + k), k === V.que, function () { V.que = k; pinta(); dice((es[n].r[k] || []).join(' ')); }, 'q' + k); })));
      var r = V.que && es[n].r[V.que];
      out.push(el('div', '', r ? [el('div', 'oscuro', r.map(function (x, i) { return el('p', i ? '' : 'grande', x); }))] : []));
    }
    return out.concat(el('h2', '', t('entreno.lesion_t')), ['1', '2', '3'].map(function (i) { return parrafo(t('entreno.lesion_' + i)); }));
  }

  function torcido() {
    var d = planDe(P, new Date()).torcido;
    var bloque = function (k, hijos) { return el('details', '', [el('summary', '', t('torcido.' + k + '_t')), el('div', '', hijos)]); };
    var p = function (k) { return parrafo(t('torcido.' + k)); };
    return [parrafo(t('torcido.intro')),
      bloque('tarde', d.cenas.length ? [p('tarde_p')].concat(d.cenas.map(function (c) { return el('div', 'ing', [el('h3', '', c.t), parrafo(c.i), parrafo(c.m, 's')]); }),
        d.casa ? el('div', 'ing', [el('h3', '', t('torcido.casa_t')), parrafo(d.casa)]) : null) : [p('tarde_ninguna')]),
      bloque('hambre', [p('hambre_1'), parrafo(d.hambre), p('hambre_3')]),
      bloque('malo', d.malo.map(function (x) { return parrafo(x); }).concat(el('div', 'oscuro', [el('p', 'et', t('torcido.medico_t')), p('medico_1'), p('medico_2')]))),
      bloque('salido', [p('salido_1'), p('salido_2')]),
      bloque('ganas', [p('ganas_1'), el('ul', '', ['a', 'b', 'c'].map(function (k) { return k === 'c' && !d.cenas.length ? null : el('li', '', t('torcido.ganas_' + k)); })), p('ganas_2')])];
  }

  function fuera() {
    var F = P.fuera, c = F.tarjeta, out = [parrafo(t('fuera.intro'))];
    if (c) {
      var x = c[V.idioma] || c.es;
      out.push(el('h2', '', t('fuera.tarjeta_t')), el('div', 'fila', ['es', 'en', 'fr'].filter(function (k) { return c[k]; }).map(function (k) { return elige(c[k].n, k === V.idioma, function () { V.idioma = k; pinta(); }, 'i' + k); })));
      out.push(el('div', 'oscuro', x.p.reduce(function (a, p) { return a.concat(el('p', 'grande', p[0]), el('p', '', p[1])); }, []).concat(el('p', '', x.q)), { lang: V.idioma }));
      out.push(parrafo(t('fuera.tarjeta_pie'), 's'));
    }
    else out.push(el('div', 'oscuro', [parrafo(t('fuera.avisa'))]));
    if (F.lineas.length) out.push(el('h2', '', t('fuera.viaje_t')));
    F.lineas.forEach(function (l) { out.push(el('div', 'toma', [el('h3', 'et', l[0]), el('div', '', [parrafo(l[1])])])); });
    return out.concat(parrafo(t('fuera.comedor')), parrafo(t('fuera.cierre')));
  }
  var PINTA = { semana: semana, lista: lista, falta: falta, entreno: entreno, torcido: torcido, fuera: fuera };

  function pinta() {
    if (P.pantallas.indexOf(V.pantalla) < 0) V.pantalla = 'semana';
    var ya = new Date();                                       // ha pasado la medianoche con «hoy» delante: sigue siendo hoy
    if (V.hoy !== iso(ya)) { if (V.dia === V.hoyDia) { V.dia = diaSemana(ya); V.cambiando = false; } V.hoy = iso(ya); V.hoyDia = diaSemana(ya); }
    var a = doc.activeElement, foco = a && app.contains(a) ? a.getAttribute('data-f') : null, y = root.pageYOffset, casa = V.pantalla === 'semana';
    var hijos = PINTA[V.pantalla]();
    app.textContent = '';
    mete(app, [cabecera(!casa), sinRed && el('p', 'estado', hueco(T.sin_conexion, { fecha: fecha(new Date(guardado)) }), { role: 'status' }),
      casa ? null : el('h1', '', t(V.pantalla + '.titulo'), { tabindex: '-1' })].concat(hijos, casa ? null : el('div', 'pie', [deCuando(planDe(P, new Date()))])));
    if (foco) { var b = [].filter.call(app.querySelectorAll('[data-f]'), function (x) { return x.getAttribute('data-f') === foco; })[0]; if (b) b.focus({ preventScroll: true }); }
    root.scrollTo(0, y);
  }
  function arriba() { root.scrollTo(0, 0); var h = app.querySelector('h1'); if (h) h.focus({ preventScroll: true }); }
  function ir(x, desdeAtras) {
    var v = V; V = cero(); V.dia = v.dia; V.hoy = v.hoy; V.hoyDia = v.hoyDia; V.pantalla = x;
    if (!desdeAtras && !vista) root.history.pushState({ x: x }, '');
    pinta(); arriba();
  }
  root.addEventListener('popstate', function (e) { if (P) ir((e.state && e.state.x) || 'semana', true); });

  // ── datos ──
  function b64(b) { var s = '', a = new Uint8Array(b); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return root.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function deB64(s) { var x = root.atob(s.replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(x.length); for (var i = 0; i < x.length; i++) a[i] = x.charCodeAt(i); return a; }
  function bytes(s) { return new TextEncoder().encode(s); }
  function llaves(secreto, yo) {
    var C = root.crypto.subtle;
    return Promise.all([C.digest('SHA-256', bytes('mada-portal:fila:' + secreto)), C.digest('SHA-256', bytes('mada-portal:clave:' + secreto))]).then(function (h) {
      return C.importKey('raw', h[1], 'AES-GCM', false, ['decrypt']).then(function (k) { if (yo === turno) { fila = b64(h[0]); clave = k; } });
    });
  }
  function descifra(d) {
    if (!d || d.v !== 1 || typeof d.n !== 'number' || typeof d.iv !== 'string' || typeof d.ct !== 'string') return Promise.reject(new Error('forma'));
    return root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(d.iv), additionalData: bytes(fila + ':' + d.n) }, clave, deB64(d.ct)).then(function (b) {
      var p = JSON.parse(new TextDecoder().decode(b));
      if (p && p.cerrado === 1) return null;                    // cerrado: no trae nada más, ni dice por qué
      if (!valido(p)) throw new Error('forma');
      return p;
    });
  }
  function pide() {
    var ab = root.AbortController ? new root.AbortController() : null, reloj;
    return Promise.race([root.fetch(app.getAttribute('data-exec') + '?lista=' + fila, { credentials: 'omit', cache: 'no-store', signal: ab ? ab.signal : undefined }).then(function (r) { return r.json(); }),
      new Promise(function (_, no) { reloj = root.setTimeout(function () { no(new Error('tarde')); if (ab) ab.abort(); }, 30000); })])
      .then(function (j) { root.clearTimeout(reloj); return j; }, function (e) { root.clearTimeout(reloj); throw e; });
  }
  function entra(p) {
    P = p; V = V.pantalla ? V : cero(); U = lee(':u') || {};
    // fuera los cambios de días que ya han pasado y lo tachado de otra compra
    var hoy = iso(new Date()); Object.keys(U.cambios || {}).forEach(function (k) { if (k < hoy) delete U.cambios[k]; });
    if (U.ya && !(Date.now() - U.yaEl < MARCAS)) U.ya = {};
    pinta();
  }
  /** Mira si hay algo nuevo. Una sola vez a la vez: doble toque o volver a la página no repiten la petición. */
  function comprueba() {
    if (pidiendo) return pidiendo;
    comprobado = Date.now();
    var yo = turno, mia = pidiendo = pide().then(function (j) {
      if (yo !== turno) return;                                // mientras tanto han abierto otro enlace o lo han borrado del móvil
      if (j && j.ok === false && (j.error === 'sin_lista' || j.error === 'token')) { olvida(); mensaje(T.retirado); return; }
      if (!j || j.ok !== true) throw new Error('respuesta');
      return descifra(j.data).then(function (p) {
        if (yo !== turno) return;
        // Una versión anterior a la última vista (alguien ha restaurado la hoja): no se acepta. Se queda lo guardado, o nada
        var vista_n = Math.max(ultima, lee(':n') || 0);
        if (j.data.n < vista_n) { if (P) { sinRed = true; pinta(); } else mensaje(crudo ? T.caducado : T.cerrado, true); return; }
        ultima = j.data.n; pon(':n', ultima);
        if (!p) { olvida(); mensaje(T.cerrado, true); return; }
        var antes = crudo; crudo = j.data; guardado = Date.now(); pon('', { d: j.data, ok: guardado });
        sinRed = false;
        if (P && antes && antes.ct === j.data.ct) { pinta(); return; }          // lo mismo: solo cambia la fecha de «comprobada»
        if (P) { U.cambios = {}; U.op = {}; guardaU(); V.plato = V.ent = V.que = null; }        // los días y platos ya son otros
        var habia = P; entra(p); if (habia) brindis(T.actualizado);
      });
    }).catch(function () {
      if (yo !== turno) return;
      if (P) { sinRed = true; pinta(); } else mensaje(crudo ? T.caducado : T.sin_red, true);
    }).then(function () { if (pidiendo === mia) pidiendo = null; });
    return mia;
  }
  function olvida() { pon('', null); pon(':u', null); crudo = null; sinRed = false; }
  function borra() {
    olvida(); pon(':n', null); fila = null; turno++; pidiendo = null;
    if (!vista) root.history.replaceState(null, '', root.location.pathname);
    mensaje(T.borrado);
  }
  function caducado() { var d = Date.now() - guardado; return d > CADUCA || d < -864e5; }      // o el reloj del móvil está mal
  function abrir() {
    if (vista) return;
    var s = root.location.hash.slice(1);
    if (!SECRETO.test(s)) { mensaje(T.sin_enlace); return; }
    if (!root.crypto || !root.crypto.subtle || !root.TextDecoder) { mensaje(T.movil_viejo); return; }
    if (!P) { app.textContent = ''; mete(app, [cabecera(), el('p', 'grande', T.cargando, { role: 'status' })]); }
    var yo = ++turno; pidiendo = null; ultima = 0;
    llaves(s, yo).then(function () {
      var g = yo === turno && lee('');
      if (!g || !g.d) return;
      crudo = g.d; guardado = g.ok || 0;
      if (caducado()) return;
      return descifra(g.d).then(function (p) { if (yo === turno && p) entra(p); }, function () { if (yo === turno) crudo = null; });
    }).then(function () { if (yo === turno) return comprueba(); });
  }

  if (root.parent !== root) {                     // dentro de la ficha: solo vale lo que mande la propia app
    vista = true;
    root.addEventListener('message', function (e) {
      if (e.origin !== root.location.origin || e.source !== root.parent || !e.data || !valido(e.data.portal)) return;
      V = cero(); if (e.data.pantalla) V.pantalla = e.data.pantalla;
      U = {}; P = e.data.portal; pinta(); root.scrollTo(0, 0);
    });
    root.parent.postMessage('portal-listo', root.location.origin);
    return;
  }
  V = cero();
  root.addEventListener('hashchange', function () { P = null; crudo = null; sinRed = false; V = cero(); abrir(); });
  doc.addEventListener('visibilitychange', function () {       // abierta desde hace días en la pantalla de inicio
    if (doc.visibilityState !== 'visible' || !fila) return;
    if (P) { if (caducado()) mensaje(T.caducado, true); else pinta(); }
    if (Date.now() - comprobado > REVISA) comprueba();
  });
  root.setInterval(function () { if (P && doc.visibilityState === 'visible' && V.hoy !== iso(new Date())) pinta(); }, 60000);
  root.addEventListener('online', function () { if (fila) comprueba(); });
  abrir();
  if (root.navigator.serviceWorker) root.navigator.serviceWorker.register('sw.js', { scope: 'portal.html' }).catch(function () {});
  if (root.navigator.storage && root.navigator.storage.persist) root.navigator.storage.persist().catch(function () {});
})(typeof window !== 'undefined' ? window : globalThis);
