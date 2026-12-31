/* MADA · motor común de los formularios públicos (cuestionario inicial y semanal).
   Página estática (GitHub Pages) → POST no-cors al doPost del Apps Script.
   Uso: MadaForm.mount({ root, brand, steps, draftKey, execUrl, base, numeric,
                         validateStep, transform, success, preview }).
   Otras opciones: requireAnswer (no se envía vacío), sentNote(día) + sentDays (aviso «ya lo enviaste» al volver a abrir),
   draftDays (días que vale el borrador), legacyDraftKey y migrateDraft (borradores de versiones anteriores), fixDraft(st, d) (un
   borrador de antes de una pregunta nueva), onChange.
   preview: true = vista previa para el nutricionista (se recorre entero y no envía nada).
   Sin dependencias. Tipos de campo: text, email, tel, number, date, textarea, meal,
   select, chips, checks, grid, slider, weights, sport_totals, sessions, planned, rows, consent,
   info (solo lectura: `items` = lista de textos, `figure` = SVG propio de la página, `link` = {href, text}).
   planned = los entrenos previstos de la semana (`items`, de MadaLink.sessions): una ficha por sesión y una clave `ses_…` por sesión
   al enviar, para que dos envíos se junten sesión a sesión. `retired` = campos que ya no se preguntan: si el borrador trae algo, se envía.
   Un campo con `noSend` no viaja; un paso con todos sus campos escondidos se salta.
   Cualquier campo admite `figure`: dibujo pequeño junto a la pregunta. */
(function (global) {
  'use strict';

  function esc(s) {
    return (s == null ? '' : String(s)).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function localISO(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' +
           pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  // Lo que escribe el cliente en una casilla numérica → número; null si está vacía y NaN si no se entiende.
  // Las casillas son de texto con teclado numérico (`inputmode`), no `type=number`: según el idioma del teléfono,
  // aquellas se comían la coma sin avisar («7,5» horas → 75) y leían «11.000» pasos como 11.
  function parseNum(v, int) {
    var t = String(v == null ? '' : v).trim().replace(/\s*(kg|cm|min|km|h|ppm|m|w)\.?$/i, '');
    if (t === '') return null;
    if (int && /^\d{1,3}([.,\s]\d{3})+$/.test(t)) t = t.replace(/[.,\s]/g, '');      // 11.000 = once mil
    t = t.replace(/[,'’´]/, '.');                 // también 82'5
    return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? +t : NaN;
  }
  function num(v, int) { var n = parseNum(v, int); return n === null || isNaN(n) ? null : n; }
  function es(n) { return String(n).replace('.', ','); }
  function newId() {          // identificador del envío: el mismo en cada reintento, para que la hoja no lo apunte dos veces
    var out = 'w', i;
    try {
      var b = new Uint8Array(16); global.crypto.getRandomValues(b);
      for (i = 0; i < 16; i++) out += ('0' + b[i].toString(16)).slice(-2);
      return out;
    } catch (e) {
      out = 'w' + Date.now().toString(16);
      while (out.length < 33) out += Math.floor(Math.random() * 16).toString(16);
      return out;
    }
  }
  function mark(el, bad) { el.classList.toggle('invalid', bad); if (bad) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
  function smooth() { return global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }

  // Deportes: mismas claves que mada-app/app/training.py (SPORTS).
  // km = pide kilómetros en los totales semanales; dist = pide km y desnivel por sesión.
  var SPORTS = [
    { key: 'running', label: 'Carrera', km: true, dist: true, types: [['rodaje_suave', 'Rodaje suave'], ['rodaje', 'Rodaje'], ['series', 'Series / intervalos'], ['tirada_larga', 'Tirada larga'], ['trail', 'Trail / montaña'], ['competicion', 'Competición']] },
    { key: 'cycling', label: 'Bici', km: true, dist: true, types: [['salida_suave', 'Salida suave'], ['salida_larga', 'Salida larga'], ['series', 'Series / intervalos'], ['rodillo', 'Rodillo']] },
    { key: 'swimming', label: 'Natación', km: true, dist: false, types: [['tecnica', 'Técnica'], ['series', 'Series'], ['nado_largo', 'Nado largo']] },
    { key: 'gym', label: 'Gimnasio / fuerza', km: false, dist: false, types: [['fuerza', 'Fuerza'], ['hipertrofia', 'Hipertrofia'], ['circuito', 'Circuito']] },
    { key: 'crossfit', label: 'CrossFit / HIIT', km: false, dist: false, types: [['wod', 'WOD'], ['open_gym', 'Open gym']] },
    { key: 'team', label: 'Deporte de equipo', km: false, dist: false, types: [['entreno', 'Entreno'], ['partido', 'Partido']] },
    { key: 'other', label: 'Otro', km: true, dist: false, types: [] }
  ];
  var INTENSITIES = [['baja', 'Suave'], ['media', 'Media'], ['alta', 'Intensa']];
  var WEEKDAYS = [['lun', 'L'], ['mar', 'M'], ['mie', 'X'], ['jue', 'J'], ['vie', 'V'], ['sab', 'S'], ['dom', 'D']];
  var TIMES = [['ayunas', 'En ayunas, al levantarme'], ['manana', 'Mañana'], ['mediodia', 'Mediodía'], ['tarde', 'Tarde'], ['noche', 'Noche']];
  var MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  var DAY_KEYS = ['peso_lunes', 'peso_martes', 'peso_miercoles', 'peso_jueves', 'peso_viernes', 'peso_sabado', 'peso_domingo'];
  var TOTAL_FIELDS = ['sessions', 'hours', 'km', 'rpe', 'hr'];
  var INPUT_TYPES = ['text', 'email', 'tel', 'number', 'date', 'textarea', 'meal', 'select'];
  // Casillas numéricas de los entrenos: [mínimo, máximo, ¿entero?, aviso propio]
  var TOTAL_RANGE = { sessions: [0, 21, true], hours: [0, 60, false, 'van en horas (1,5 es hora y media)'], km: [0, 2000, false],
                      rpe: [0, 10, true, 'el esfuerzo va de 0 (paseo) a 10 (al límite)'], hr: [30, 240, true] };
  var TOTAL_LABEL = { sessions: 'sesiones', hours: 'horas', km: 'km', rpe: 'esfuerzo', hr: 'FC media' };
  var SESSION_RANGE = { duration_min: [5, 1440, true, 'va en minutos (90 es hora y media)'], distance_km: [0, 1000, false], elevation_m: [0, 20000, true],
                        avg_hr: [30, 240, true], avg_power_w: [0, 2000, true] };
  var SESSION_LABEL = { duration_min: 'Duración', distance_km: 'Km de la sesión', elevation_m: 'Desnivel', avg_hr: 'FC media', avg_power_w: 'Vatios medios' };
  var DRAFT_DAYS = 28;          // los borradores llevan respuestas de salud: fuera del teléfono a las cuatro semanas
  var SEND_TIMEOUT = 45000;
  var WORDMARK = '<span class="wordmark">mada<sup>©</sup></span>';
  // Escala de Bristol: [valor, etiqueta, descripción, dibujo de ICONS]. La usan el inicial digestivo y su semanal.
  var BRISTOL = [
    ['Tipo 1', 'Tipo 1', 'Bolitas duras y separadas, cuesta expulsarlas', 'b1'],
    ['Tipo 2', 'Tipo 2', 'Alargada, pero formada por bultos', 'b2'],
    ['Tipo 3', 'Tipo 3', 'Alargada, con grietas en la superficie', 'b3'],
    ['Tipo 4', 'Tipo 4', 'Alargada, lisa y blanda', 'b4'],
    ['Tipo 5', 'Tipo 5', 'Trozos blandos con los bordes definidos', 'b5'],
    ['Tipo 6', 'Tipo 6', 'Trozos pastosos con los bordes irregulares', 'b6'],
    ['Tipo 7', 'Tipo 7', 'Líquida, sin trozos sólidos', 'b7']
  ];

  // Entrenos previstos (parte 36). Mismos valores que app/entreno_respuestas.py: ESTADOS, MOTIVOS_SALUD.
  var PLANNED = {
    estados: [['hecha', 'La hice'], ['movida', 'La moví'], ['no', 'No la hice'], ['otra', 'Otra cosa']],
    motivos: ['Falta de tiempo', 'Cansancio', 'Molestia o lesión', 'Estaba enfermo/a', 'No me apetecía', 'Otro motivo'],
    comida: ['Sí', 'En parte', 'No'], estomago: ['Bien', 'Regular', 'Mal'],
    sintomas: ['Náuseas', 'Flato', 'Calambres abdominales', 'Diarrea', 'Reflujo', 'Vómitos'],
    esfuerzo: [['3', 'Suave'], ['5', 'Media'], ['8', 'Dura'], ['10', 'Al límite']]
  };

  function sportOf(key) { for (var i = 0; i < SPORTS.length; i++) if (SPORTS[i].key === key) return SPORTS[i]; return null; }
  function typeLabel(sportKey, typeKey) {
    var sp = sportOf(sportKey); if (!sp) return '';
    for (var i = 0; i < sp.types.length; i++) if (sp.types[i][0] === typeKey) return sp.types[i][1];
    return '';
  }

  function mount(cfg) {
    var root = typeof cfg.root === 'string' ? document.querySelector(cfg.root) : cfg.root;
    var steps = cfg.steps, fields = [], byId = {};
    steps.forEach(function (s) { s.fields.forEach(function (f) { fields.push(f); byId[f.id] = f; }); });
    function freshState() { return { chips: {}, checks: {}, grid: {}, sliders: {}, sessions: [], rows: {}, totals: {}, consent: {}, ses: {}, kept: {} }; }
    var st = freshState();
    var current = 0, seq = 0;
    var pending = null;           // {id, canon}: último intento de envío sin confirmar
    var draftSaved = true;        // false si el navegador no deja guardar (modo privado, almacenamiento lleno)

    // ── API que reciben showIf, validateStep y transform ──
    var api = {
      chip: function (id) { return st.chips[id] || ''; },
      checks: function (id) { return (st.checks[id] || []).slice(); },
      value: function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; },
      slider: function (id) { return st.sliders[id] == null ? null : st.sliders[id]; },
      sessions: function () { return st.sessions; },
      consent: function (id) { return !!st.consent[id]; },
      totals: function () { return SPORTS.some(function (sp) { return st.totals[sp.key]; }); },
      plannedState: function (k) { return st.ses[k] || {}; },
      planned: function () { return Object.keys(st.ses).map(function (k) { return st.ses[k]; }).filter(plannedDone); }
    };
    function plannedDone(o) { return !!(o && o.estado && (!o.extra || o.deporte || String(o.nombre || '').trim())); }

    function visible(f) {
      if (!f.showIf) return true;
      if (typeof f.showIf === 'function') return !!f.showIf(api);
      var k = Object.keys(f.showIf)[0];
      return st.chips[k] === f.showIf[k];
    }

    // ── HTML de cada campo ──
    // Dibujos de la escala de Bristol (formas abstractas, color del texto)
    function svg(body) { return '<svg viewBox="0 0 64 24" aria-hidden="true" focusable="false">' + body + '</svg>'; }
    function dots(list, o) { return list.map(function (c) { return '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="' + c[2] + '" fill="currentColor"' + (o ? ' opacity="' + o + '"' : '') + '/>'; }).join(''); }
    var ICONS = {
      b1: svg(dots([[8, 13, 4.2], [20, 8, 4.2], [31, 15, 4.2], [43, 9, 4.2], [55, 14, 4.2]])),
      b2: svg(dots([[13, 12, 6.6], [22, 13, 6.6], [31, 11, 6.6], [40, 13, 6.6], [50, 12, 6.6]])),
      // las grietas se recortan con una máscara: quedan transparentes sobre cualquier fondo (también el del chip marcado)
      b3: svg('<mask id="mada-b3"><rect width="64" height="24" fill="#fff"/><path d="M16 5.5l2.2 4M27 5.5l-1.6 3.4M37 5.5l2.2 4M48 5.5l-1.6 3.4M22 18.5l1.6-3.2M43 18.5l-1.6-3.2" stroke="#000" stroke-width="1.3" stroke-linecap="round" fill="none"/></mask>' +
              '<rect x="6" y="6" width="52" height="12" rx="6" fill="currentColor" mask="url(#mada-b3)"/>'),
      b4: svg('<path d="M9 15C21 6 41 19 55 9" stroke="currentColor" stroke-width="9" stroke-linecap="round" fill="none"/>'),
      b5: svg('<ellipse cx="13" cy="13" rx="7.5" ry="5.2" fill="currentColor"/><ellipse cx="32" cy="10" rx="7.5" ry="5.2" fill="currentColor"/><ellipse cx="51" cy="13" rx="7.5" ry="5.2" fill="currentColor"/>'),
      b6: svg(dots([[10, 13, 5], [15, 9.5, 3.8], [17, 15.5, 3.4], [6.5, 8.5, 2.4], [31, 11, 5], [36.5, 14.5, 4.2], [27.5, 15.5, 3], [38, 8.5, 2.4], [51, 12, 5], [56.5, 15.5, 3.4], [46.5, 15.5, 3], [55.5, 7.5, 2.4]], 0.72)),
      b7: svg('<path d="M5 15C5 9 16 11 22 8C30 4 38 9 44 7C52 5 61 10 59 15C58 20 46 19 38 20C27 21 6 21 5 15Z" fill="currentColor" opacity="0.5"/>')
    };

    // Opción = 'texto' | [valor, etiqueta] | [valor, etiqueta, subtítulo, dibujo]. `f.layout`: 'rows' (una fila por
    // opción, con dibujo de ICONS) o 'grid3' (rejilla de tres columnas con cabecera `f.head`; la opción `f.none` va a lo ancho).
    function chipsHTML(attr, id, opts, selected, f) {
      var layout = f && f.layout ? f.layout : '';
      // Sin layout propio, la forma sale de las opciones: cortas y pocas = fila de botones iguales; alguna larga = una por fila
      var auto = '';
      if (!layout && f) {
        var lens = opts.map(function (o) { return String(Array.isArray(o) ? o[1] : o).length; }), longest = Math.max.apply(null, lens);
        auto = opts.length <= 4 && longest <= 10 ? ' is-seg' : (longest > 24 ? ' is-list' : '');
      }
      var head = layout === 'grid3' && f.head ? '<div class="chips-head">' + f.head.map(function (h) { return '<span>' + esc(h) + '</span>'; }).join('') + '</div>' : '';
      return head + '<div class="chips' + (layout ? ' is-' + layout : '') + auto + '" role="group"' + (f && f.label ? ' aria-labelledby="' + esc(id) + '-lab"' : '') + ' ' + attr + '="' + esc(id) + '">' + opts.map(function (o) {
        var arr = Array.isArray(o), v = arr ? o[0] : o, l = arr ? o[1] : o, sub = arr ? o[2] : '', ico = arr ? ICONS[o[3]] : '';
        var on = Array.isArray(selected) ? selected.indexOf(v) >= 0 : selected === v;
        var inner = !layout ? esc(l) :
          (ico ? '<span class="chip-ico">' + ico + '</span>' : '') +
          '<span class="chip-text"><span class="chip-main">' + esc(l) + '</span>' + (sub ? '<span class="chip-sub">' + esc(sub) + '</span>' : '') + '</span>';
        var wide = layout === 'grid3' && f.none === v ? ' is-wide' : '';
        return '<button type="button" class="chip' + (on ? ' sel' : '') + wide + '" aria-pressed="' + on + '" data-val="' + esc(v) + '">' + inner + '</button>';
      }).join('') + '</div>';
    }

    function fieldHTML(f) {
      var isInput = INPUT_TYPES.indexOf(f.type) >= 0, tag = isInput ? 'label' : 'div';      // un <label> sin casilla no lo lee VoiceOver
      var lab = f.label ? '<' + tag + ' class="field-label" id="' + esc(f.id) + '-lab"' + (isInput ? ' for="' + esc(f.id) + '"' : '') + '>' + esc(f.label) +
        (f.req ? ' <span class="req" aria-hidden="true">*</span>' : (f.opt ? ' <span class="optional">· opcional</span>' : '')) + '</' + tag + '>' : '';
      var hint = f.hint ? '<div class="field-hint" id="' + esc(f.id) + '-hint">' + esc(f.hint) + '</div>' : '';
      var desc = f.hint ? ' aria-describedby="' + esc(f.id) + '-hint"' : '', need = f.req ? ' aria-required="true"' : '';
      var body = '', t = f.type;
      if (t === 'text' || t === 'email' || t === 'tel') {
        body = '<input type="' + t + '" id="' + f.id + '"' + desc + need + (f.ac ? ' autocomplete="' + f.ac + '"' : '') +
          (t === 'email' ? ' inputmode="email"' : (t === 'tel' ? ' inputmode="tel"' : '')) + ' placeholder="' + esc(f.ph || '') + '">';
      } else if (t === 'date') {
        body = '<input type="date" id="' + f.id + '"' + desc + (f.min ? ' min="' + f.min + '"' : '') + (f.max ? ' max="' + f.max + '"' : '') + '>';
      } else if (t === 'number') {
        body = '<div class="with-unit"><input type="text" id="' + f.id + '" inputmode="' + (f.int ? 'numeric' : 'decimal') + '" autocomplete="off"' + desc +
          ' placeholder="' + esc(f.ph || '') + '">' + (f.unit ? '<span class="unit">' + esc(f.unit) + '</span>' : '') + '</div>';
      } else if (t === 'textarea' || t === 'meal') {
        body = '<textarea id="' + f.id + '"' + desc + need + (t === 'meal' ? ' class="is-short"' : '') + ' placeholder="' + esc(f.ph || (t === 'meal' ? '—' : '')) + '"></textarea>';
      } else if (t === 'select') {
        var o = '<option value="">—</option>';
        for (var n = f.min; n <= f.max; n++) o += '<option value="' + n + '">' + n + (n === f.max ? '+' : '') + '</option>';
        body = '<select id="' + f.id + '"' + desc + '>' + o + '</select>';
      } else if (t === 'chips') {
        body = chipsHTML('data-chip', f.id, f.opts, st.chips[f.id], f);
      } else if (t === 'checks') {
        body = chipsHTML('data-checks', f.id, f.opts, st.checks[f.id] || [], f);
      } else if (t === 'grid') {
        body = (f.levels[0][1] === f.levels[0][2] ? '' : '<div class="grid-legend">') + (f.levels[0][1] === f.levels[0][2] ? '' : f.levels.map(function (l) { return l[1] + ' ' + l[2]; }).join(' · ') + '</div>') +
          f.foods.map(function (food) {
            return '<div class="grid-row"><div class="grid-name">' + esc(food) + '</div><div class="grid-opts">' +
              f.levels.map(function (l) { return '<button type="button" class="grid-dot' + (st.grid[food] === l[0] ? ' sel' : '') + '" data-food="' + esc(food) + '" data-lvl="' + l[0] + '" title="' + esc(l[2]) + '" aria-label="' + esc(food + ': ' + l[2]) + '" aria-pressed="' + (st.grid[food] === l[0]) + '">' + l[1] + '</button>'; }).join('') +
              '</div></div>';
          }).join('');
      } else if (t === 'slider') {
        return '<div class="card slider-block" data-fid="' + f.id + '"><div class="slider-head"><label class="field-label" style="margin-bottom:0" for="' + f.id + '">' + esc(f.label) +
          '</label><span class="slider-value unset" id="' + f.id + '-val">toca para valorar</span></div>' +
          '<input type="range" min="0" max="10" step="1" value="5" id="' + f.id + '" data-set="0" aria-valuetext="Sin valorar" aria-describedby="' + f.id + '-ends">' +
          '<div class="slider-ends" id="' + f.id + '-ends"><span><span class="sr">0 es </span>' + esc(f.minLabel) + '</span><span><span class="sr">y 10 es </span>' + esc(f.maxLabel) + '</span></div></div>';
      } else if (t === 'weights') {
        var ws = new Date(f.weekStart + 'T12:00:00');
        body = DAY_NAMES.map(function (d, i) {
          var dt = new Date(ws); dt.setDate(ws.getDate() + i);
          return '<div class="weight-row"><div class="weight-day"><div class="d">' + d + '</div><div class="f">' + dt.getDate() + ' ' + MONTHS[dt.getMonth()] + '</div></div>' +
            '<input type="text" inputmode="decimal" autocomplete="off" aria-label="Peso del ' + d.toLowerCase() + ' ' + dt.getDate() + ' de ' + MONTHS[dt.getMonth()] + ', en kilos" id="' + DAY_KEYS[i] + '" placeholder="—"><span class="kg" aria-hidden="true">kg</span></div>';
        }).join('');
      } else if (t === 'sport_totals') {
        body = '<div class="chips sport-chips" role="group" aria-labelledby="' + f.id + '-lab">' + SPORTS.map(function (sp) {
          return '<button type="button" class="chip sport-chip" aria-pressed="false" data-sport="' + sp.key + '">' + esc(sp.label) + '</button>';
        }).join('') + '</div><div id="sport-rows">' + SPORTS.map(function (sp) {
          function cell(fld, label, mode, off) {
            var id = 'tr_' + sp.key + '_' + fld;
            return '<div class="cell' + (off ? ' off' : '') + '"><input type="text" inputmode="' + mode + '" autocomplete="off" id="' + id + '" placeholder="—"' + (off ? ' disabled' : '') + '><label for="' + id + '">' + label + '</label></div>';
          }
          return '<div class="sport-row" id="sport-row-' + sp.key + '"><div class="name">' + esc(sp.label) + '</div><div class="sport-grid">' +
            cell('sessions', 'sesiones', 'numeric') +
            cell('hours', 'horas', 'decimal') +
            cell('km', 'km', 'decimal', !sp.km) +
            cell('rpe', 'esfuerzo 0-10', 'numeric') +
            (f.noHr ? '' : cell('hr', 'FC media', 'numeric')) + '</div></div>';
        }).join('') + '</div>';
      } else if (t === 'sessions') {
        body = '<div class="sessions" id="' + f.id + '-box"></div><button type="button" class="btn-add" data-s-add="' + f.id + '">+ Añadir sesión</button>' +
          (f.note ? '<div class="field-hint" style="margin-top:12px;margin-bottom:0">' + esc(f.note) + '</div>' : '');
      } else if (t === 'planned') {
        return '<div id="' + f.id + '-box" data-planned="' + f.id + '"></div>';
      } else if (t === 'rows') {
        body = '<div class="rows" id="' + f.id + '-box"></div><button type="button" class="btn-add" data-r-add="' + f.id + '">' + esc(f.addLabel || '+ Añadir') + '</button>';
      } else if (t === 'info') {
        body = (f.figure ? '<div class="info-figure">' + f.figure + '</div>' : '') +
          (f.items ? '<ul class="info-list">' + f.items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
          (f.link ? '<a class="btn-link" href="' + esc(f.link.href) + '">' + esc(f.link.text) + '</a>' : '');
      } else if (t === 'consent') {
        body = '<label class="consent"><input type="checkbox" id="' + f.id + '"><span>' + esc(f.text) + '</span></label>' +
          (f.legal ? '<details class="legal"><summary>Leer la información de protección de datos</summary><p>' + esc(f.legal) + '</p></details>' : '');
      }
      var inner = t === 'meal' ? '<label class="meal-label" for="' + f.id + '">' + esc(f.label) + '</label>' + hint + body : lab + hint + body;
      // `figure` (SVG propio de la página) en un campo con respuesta: dibujo pequeño a la izquierda
      if (f.figure && t !== 'info') inner = '<div class="with-figure"><div class="fig">' + f.figure + '</div><div class="fig-body">' + inner + '</div></div>';
      return '<div class="card" data-fid="' + f.id + '">' + inner + '</div>';
    }

    // ── Bloque de sesiones (cuestionario inicial) ──
    function newSession(sport) {
      seq += 1;
      return { id: 's' + seq, sport: sport || '', type: '', name: '', times_per_week: 1, duration_min: '', intensity: '',
               weekdays: [], time_of_day: '', distance_km: '', elevation_m: '', avg_hr: '', avg_power_w: '' };
    }
    function sessionHTML(f, s, i) {
      var sp = sportOf(s.sport);
      var typeOpts = sp ? sp.types.concat([['otro', 'Otro']]) : [];
      var attrLabel = { 'data-s-sport': 'Deporte', 'data-s-type': 'Tipo de sesión', 'data-s-int': 'Intensidad', 'data-s-day': 'Días', 'data-s-tod': '¿Cuándo sueles hacerla?' };
      function mini(attr, opts, sel, multi, cls) {
        return '<div class="chips is-mini' + (cls ? ' ' + cls : '') + '" role="group" aria-label="' + attrLabel[attr] + '">' + opts.map(function (o) {
          var on = multi ? sel.indexOf(o[0]) >= 0 : sel === o[0];
          return '<button type="button" class="chip' + (on ? ' sel' : '') + '" aria-pressed="' + on + '"' + (attr === 'data-s-day' ? ' aria-label="' + DAY_NAMES[WEEKDAYS.map(function (w) { return w[0]; }).indexOf(o[0])] + '"' : '') + ' ' + attr + '="' + o[0] + '">' + esc(o[1]) + '</button>';
        }).join('') + '</div>';
      }
      function input(key, label, mode) {
        return '<div><label class="mini-label" for="' + s.id + '-' + key + '">' + label + '</label><input type="text" inputmode="' + mode + '" autocomplete="off" id="' + s.id + '-' + key + '" data-s-field="' + key + '" value="' + esc(s[key]) + '" placeholder="—"></div>';
      }
      var h = '<div class="session" data-sid="' + s.id + '"><div class="session-head"><span>Sesión ' + (i + 1) + '</span>' +
        '<button type="button" class="link-btn" data-s-remove="1" aria-label="Quitar la sesión ' + (i + 1) + '">Quitar</button></div>' +
        '<div class="mini-label">Deporte</div>' + mini('data-s-sport', SPORTS.map(function (x) { return [x.key, x.label]; }), s.sport);
      if (!sp) return h + '</div>';
      if (typeOpts.length > 1) h += '<div class="mini-label">Tipo de sesión</div>' + mini('data-s-type', typeOpts, s.type);
      if (s.type === 'otro' || typeOpts.length <= 1) {
        h += '<label class="mini-label" for="' + s.id + '-name">Nombre de la sesión</label><input type="text" id="' + s.id + '-name" data-s-field="name" value="' + esc(s.name) + '" placeholder="' + (s.sport === 'other' ? 'Ej. Brick bici + carrera, pádel…' : 'Ej. Cuestas, técnica…') + '">';
      }
      h += '<div class="pair"><div><div class="mini-label">Veces por semana</div><div class="stepper">' +
        '<button type="button" data-s-step="-1" aria-label="Una vez menos por semana">−</button><span class="stepper-val" aria-live="polite">' + s.times_per_week + '</span>' +
        '<button type="button" data-s-step="1" aria-label="Una vez más por semana">+</button></div></div>' +
        input('duration_min', 'Duración (min)', 'numeric') + '</div>' +
        '<div class="mini-label">Intensidad</div>' + mini('data-s-int', INTENSITIES, s.intensity) +
        '<div class="mini-label">Días <span class="optional">· opcional</span></div>' + mini('data-s-day', WEEKDAYS, s.weekdays, true, 'is-days') +
        '<div class="mini-label">¿Cuándo sueles hacerla?</div>' + mini('data-s-tod', TIMES, s.time_of_day);
      var extra = '';
      if (sp.dist) extra += input('distance_km', 'Km de la sesión', 'decimal') + input('elevation_m', 'Metros de subida, si hay cuestas', 'numeric');
      if (f.hr ? f.hr(api) : true) extra += input('avg_hr', 'FC media (ppm)', 'numeric');
      if (s.sport === 'cycling' && (f.power ? f.power(api) : false)) extra += input('avg_power_w', 'Vatios medios', 'numeric');
      if (extra) h += '<div class="mini-label">Si lo sabes <span class="optional">· opcional</span></div><div class="pair is-wrap">' + extra + '</div>';
      return h + '</div>';
    }
    function renderSessions() {
      fields.forEach(function (f) {
        if (f.type !== 'sessions') return;
        var box = document.getElementById(f.id + '-box'); if (!box) return;
        box.innerHTML = st.sessions.map(function (s, i) { return sessionHTML(f, s, i); }).join('') ||
          '<div class="optional">' + esc(f.empty || 'Añade una sesión por cada tipo de entreno que hagas.') + '</div>';
      });
    }
    // ── Entrenos previstos de la semana ──
    function dayOf(iso) { var d = new Date(iso + 'T12:00:00'); return isNaN(d) ? '' : DAY_NAMES[(d.getDay() + 6) % 7] + ' ' + d.getDate(); }
    function weekDay(f, i) { var d = new Date(f.weekStart + 'T12:00:00'); d.setDate(d.getDate() + i); return localISO(d).slice(0, 10); }
    function plannedCard(f, it, o) {
      var h = '', id = it.key, him = !!f.tercera, uid = esc(id);
      function mini(k, opts, multi, cls, label) {
        var sel = o[k] == null ? '' : String(o[k]);
        return '<div class="mini-label" id="' + uid + '-' + k + '-lab">' + esc(label) + '</div><div class="chips is-mini' + (cls || '') + '" role="group" aria-labelledby="' + uid + '-' + k + '-lab">' + opts.map(function (x) {
          var v = Array.isArray(x) ? x[0] : x, l = Array.isArray(x) ? x[1] : x, on = multi ? sel.split(', ').indexOf(v) >= 0 : sel === v;
          return '<button type="button" class="chip' + (on ? ' sel' : '') + '" aria-pressed="' + on + '"' + (Array.isArray(x) && x[2] ? ' aria-label="' + esc(x[2]) + '"' : '') + ' data-p-key="' + k + '"' + (multi ? ' data-p-multi="1"' : '') + ' data-val="' + esc(v) + '">' + esc(l) + '</button>';
        }).join('') + '</div>';
      }
      function text(k, label, ph) {
        return '<label class="mini-label" for="' + uid + '-' + k + '">' + esc(label) + '</label><input type="text" maxlength="800" id="' + uid + '-' + k + '" data-p-field="' + k + '" value="' + esc(o[k]) + '" placeholder="' + esc(ph || '') + '">';
      }
      function days(label, away) {
        var opts = WEEKDAYS.map(function (d, i) { return [weekDay(f, i), d[1], dayOf(weekDay(f, i))]; });
        return mini('dia', opts, false, ' is-days', label) + (away ? '<div class="chips is-mini" style="margin-top:6px">' +
          '<button type="button" class="chip' + (o.dia === 'otra' ? ' sel' : '') + '" aria-pressed="' + (o.dia === 'otra') + '" data-p-key="dia" data-val="otra">A otra semana</button></div>' : '');
      }
      if (it.extra) {
        return '<div class="card planned" data-pid="' + uid + '"><div class="planned-head"><span class="planned-name">' + (him ? 'Otro entreno' : 'Otro entreno que hice') + '</span>' +
          '<button type="button" class="link-btn" data-p-remove="1">Quitar</button></div>' + mini('deporte', SPORTS.map(function (x) { return [x.key, x.label]; }), false, '', 'Deporte') +
          text('nombre', him ? '¿Qué hizo?' : '¿Qué hiciste?', 'Pádel, ruta por el monte…') +
          '<label class="mini-label" for="' + uid + '-min">Minutos <span class="optional">· si lo ' + (him ? 'sabéis' : 'sabes') + '</span></label><input type="text" inputmode="numeric" autocomplete="off" id="' + uid + '-min" data-p-field="min" value="' + esc(o.min) + '" placeholder="60">' +
          days('¿Qué día?') + '</div>';
      }
      h += '<div class="card planned" data-pid="' + uid + '"><div class="planned-head"><span class="planned-name">' + esc(it.nombre) + '</span><span class="planned-when">' +
        esc([it.dia ? dayOf(it.dia) : 'sin día fijo', it.min ? it.min + ' min' : ''].filter(Boolean).join(' · ')) + '</span></div>';
      if (it.vista) return h + '<div class="planned-seen">Ya ' + (him ? 'me contasteis' : 'me contaste') + ' cómo fue. Gracias.</div></div>';
      h += '<div class="chips is-seg" role="group" aria-label="' + esc(it.nombre + (it.dia ? ', ' + dayOf(it.dia) : '')) + '">' + (him ? [['hecha', 'La hizo'], ['movida', 'La movió'], ['no', 'No la hizo'], ['otra', 'Otra cosa']] : PLANNED.estados).filter(function (x) { return it.dia || x[0] !== 'movida' || o.estado === 'movida'; }).map(function (x) {
        return '<button type="button" class="chip' + (o.estado === x[0] ? ' sel' : '') + '" aria-pressed="' + (o.estado === x[0]) + '" data-p-key="estado" data-val="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
      if (o.estado === 'movida') h += days('¿A qué día?', true);
      if (o.estado === 'hecha' && !it.dia) h += days('¿Qué día?');
      if (o.estado === 'no') h += mini('motivo', PLANNED.motivos.map(function (m) { return him && m === 'No me apetecía' ? [m, 'No le apetecía'] : m; }), false, '', '¿Qué pasó?') + (o.motivo ? text('nota', '¿Quieres contar algo más?', '') : '');
      if (o.estado === 'otra') h += text('otra', him ? '¿Qué hizo?' : '¿Qué hiciste?', 'Salí en bici en vez de correr…');
      if ((o.estado === 'hecha' || o.estado === 'movida') && it.clave) {
        if (it.comida) h += mini('comida', PLANNED.comida, false, ' is-seg', (him ? '¿Comió lo previsto ' : '¿Comiste lo previsto ') + it.comida + '?') +
          (o.comida && o.comida !== 'Sí' ? text('comida_que', him ? '¿Qué tomó?' : '¿Qué tomaste?', 'Solo un plátano, nada…') : '');
        h += mini('estomago', PLANNED.estomago, false, ' is-seg', '¿Qué tal el estómago?') +
          (o.estomago && o.estomago !== 'Bien' ? mini('sintomas', PLANNED.sintomas, true, '', him ? '¿Qué notó?' : '¿Qué notaste?') : '') +
          mini('esfuerzo', PLANNED.esfuerzo, false, ' is-seg', '¿Cómo de dura fue?') + text('nota', him ? '¿Cómo se encontró?' : '¿Cómo te encontraste?', 'Opcional');
      }
      return h + '</div>';
    }
    function plannedItems(f) {
      return f.items.concat(Object.keys(st.ses).filter(function (k) { return st.ses[k] && st.ses[k].extra; }).map(function (k) { return { key: k, extra: true }; }));
    }
    function renderPlanned() {
      fields.forEach(function (f) {
        if (f.type !== 'planned') return;
        var box = document.getElementById(f.id + '-box'); if (!box) return;
        var left = f.items.filter(function (it) { return !it.vista && !(st.ses[it.key] || {}).estado; });
        box.innerHTML = (left.length > 1 ? '<button type="button" class="btn-all" data-p-all="' + f.id + '">' + (left.length === f.items.filter(function (it) { return !it.vista; }).length ? 'Todo salió como estaba previsto' : 'El resto, como estaba previsto') + '</button>' : '') +
          plannedItems(f).map(function (it) { return plannedCard(f, it, st.ses[it.key] || {}); }).join('') +
          '<button type="button" class="btn-add planned-add" data-p-add="' + f.id + '">+ ' + (f.tercera ? 'Hizo' : 'Hice') + ' otro entreno</button>';
      });
    }
    // Una clave por sesión y, para las series de siempre, los totales por deporte (`d`: salen de las sesiones), dep_pauta y dep_gi
    function collectPlanned(f, data) {
      var by = {}, ate = [], gi = [], asked = false;
      plannedItems(f).forEach(function (it) {
        var o = st.ses[it.key];
        if (it.vista || !plannedDone(o)) return;
        var sport = it.extra ? (o.deporte || 'other') : it.deporte, done = o.estado === 'hecha' || o.estado === 'movida';
        var v = { nombre: it.extra ? (String(o.nombre || '').trim() || (sportOf(sport) || {}).label) : it.nombre, deporte: sport, min: it.extra ? num(o.min, true) : it.min, estado: o.estado };
        if (it.clave) v.clave = 1;
        if (o.dia && o.dia !== 'otra' && (o.estado === 'movida' || !it.dia)) v.dia = o.dia;
        (o.estado === 'no' ? ['motivo', 'nota'] : o.estado === 'otra' ? ['otra'] : it.clave ? ['comida', 'comida_que', 'estomago', 'sintomas', 'esfuerzo', 'nota'] : []).forEach(function (k) {
          if ((k === 'comida_que' && o.comida === 'Sí') || (k === 'sintomas' && o.estomago === 'Bien')) return;
          var x = String(o[k] == null ? '' : o[k]).trim(); if (x) v[k] = k === 'esfuerzo' ? +x : x;
        });
        Object.keys(v).forEach(function (k) { if (v[k] == null || v[k] === '') delete v[k]; });
        data[it.key] = JSON.stringify(v);
        if (v.comida) ate.push(v.comida);
        if (v.estomago) { asked = true; if (v.sintomas) gi = gi.concat(v.sintomas.split(', ')); else if (v.estomago !== 'Bien') gi.push('Sin decir cuál'); }
        if (!done) return;
        var b = by[sport] = by[sport] || { n: 0, min: 0, all: true, rpe: [] };
        b.n += 1; if (v.min) b.min += v.min; else b.all = false;
        if (v.esfuerzo != null) b.rpe.push(v.esfuerzo);
      });
      if (ate.length) data.dep_pauta = ate.every(function (x) { return x === 'Sí'; }) ? 'Sí' : ate.every(function (x) { return x === 'No'; }) ? 'No' : 'A medias';
      if (asked) data.dep_gi = gi.filter(function (x, i) { return gi.indexOf(x) === i; }).join(', ') || 'Ninguna';
      var own = JSON.parse(data.entrenos_json || '[]'), has = own.map(function (e) { return e.sport; });
      SPORTS.forEach(function (sp) {
        var b = by[sp.key]; if (!b || has.indexOf(sp.key) >= 0) return;
        own.push({ sport: sp.key, sessions: b.n, minutes: b.all && b.min ? b.min : null, km: null, hr: null, d: 1,
                   rpe: b.rpe.length ? Math.round(b.rpe.reduce(function (x, y) { return x + y; }, 0) / b.rpe.length) : null });
      });
      if (own.length) data.entrenos_json = JSON.stringify(own);
    }
    function cleanSessions() {
      return st.sessions.map(function (s) {
        var sp = sportOf(s.sport); if (!sp) return null;
        var name = (s.type && s.type !== 'otro' ? typeLabel(s.sport, s.type) : String(s.name || '').trim()) || sp.label;
        var o = { id: s.id, sport: s.sport, type: s.type && s.type !== 'otro' ? s.type : 'libre', name: name,
                  times_per_week: s.times_per_week || null, duration_min: num(s.duration_min, true), intensity: s.intensity || null,
                  weekdays: WEEKDAYS.map(function (d) { return d[0]; }).filter(function (d) { return s.weekdays.indexOf(d) >= 0; }),
                  time_of_day: s.time_of_day || null,
                  distance_km: sp.dist ? num(s.distance_km) : null, elevation_m: sp.dist ? num(s.elevation_m, true) : null,
                  avg_hr: num(s.avg_hr, true), avg_power_w: s.sport === 'cycling' ? num(s.avg_power_w, true) : null };
        return o;      // toda ficha con deporte viaja; las que no tienen deporte (recién añadidas) no
      }).filter(Boolean);
    }

    // ── Filas repetibles (competiciones, medicación…) ──
    function rowHTML(f, r, i) {
      return '<div class="row-item" data-rid="' + i + '">' + f.columns.map(function (c) {
        var v = r[c.key] || '';
        if (c.type === 'chips') {
          return '<div class="is-full"><div class="mini-label">' + esc(c.label) + '</div><div class="chips is-mini">' + c.opts.map(function (o) {
            return '<button type="button" class="chip' + (v === o ? ' sel' : '') + '" aria-pressed="' + (v === o) + '" data-r-col="' + c.key + '" data-val="' + esc(o) + '">' + esc(o) + '</button>';
          }).join('') + '</div></div>';
        }
        return '<div' + (c.full ? ' class="is-full"' : '') + '><label class="mini-label" for="' + f.id + '-' + i + '-' + c.key + '">' + esc(c.label) + '</label><input type="' + (c.type || 'text') + '" id="' + f.id + '-' + i + '-' + c.key + '" data-r-col="' + c.key + '" value="' + esc(v) + '" placeholder="' + esc(c.ph || '') + '"></div>';
      }).join('') + '<button type="button" class="link-btn is-full" data-r-remove="1">Quitar</button></div>';
    }
    function renderRows(id) {
      var f = byId[id], box = document.getElementById(id + '-box'); if (!box) return;
      box.innerHTML = (st.rows[id] || []).map(function (r, i) { return rowHTML(f, r, i); }).join('');
    }

    // ── Esqueleto ──
    root.innerHTML =
      '<div id="form-area">' + (cfg.preview ? '<div class="preview-flag">Vista previa · no se envía nada</div>' : '') +
      '<div class="head-rule"><div class="brand">' + WORDMARK + '<span class="kicker">' + esc(cfg.brand.kicker) + '</span></div>' +
      '<h1 class="greeting" id="greeting">' + esc(cfg.brand.greeting) + '</h1><div class="week-meta" id="week-label">' + esc(cfg.brand.meta || '') + '</div></div>' +
      '<div class="progress-sticky"><div class="progress-row"><span class="step-label" id="step-name"></span><span class="step-count" id="step-count"></span></div>' +
      '<div class="progress-track"><div class="progress-fill" id="progress"></div></div>' +
      '<div class="progress-steps" id="progress-steps" aria-hidden="true">' + steps.map(function () { return '<span></span>'; }).join('') + '</div></div>' +
      '<div class="info-banner" id="sent-note" role="status"></div><div class="error-banner" id="error-banner" role="alert"></div><div id="steps">' +
      steps.map(function (s, i) {
        return '<section class="step' + (i === 0 ? ' active' : '') + '" data-name="' + esc(s.name) + '"><h2 class="step-title" tabindex="-1">' + esc(s.title) + '</h2>' +
          '<div class="step-desc">' + esc(s.desc || '') + '</div>' + s.fields.map(fieldHTML).join('') + '</section>';
      }).join('') + '</div></div>' +
      '<div class="success" id="success"><div class="check-ring"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg></div>' +
      '<h2 id="success-title" tabindex="-1">' + esc(cfg.success.title) + '</h2><p>' + esc(cfg.success.text) + '</p>' +
      (cfg.success.steps ? '<ol class="success-steps">' + cfg.success.steps.map(function (s) {
        return '<li><b>' + esc(s[0]) + '</b><span>' + esc(s[1]) + '</span></li>'; }).join('') + '</ol>' : '') +
      (cfg.success.note ? '<p class="success-note">' + esc(cfg.success.note) + '</p>' : '') + '</div>' +
      '<div class="nav" id="nav"><div class="nav-inner"><button type="button" class="btn btn-back" id="btn-back" style="visibility:hidden">Atrás</button>' +
      '<button type="button" class="btn btn-next" id="btn-next">Continuar</button></div></div>';

    var stepEls = Array.prototype.slice.call(root.querySelectorAll('.step'));
    var btnNext = document.getElementById('btn-next'), btnBack = document.getElementById('btn-back');
    var banner = document.getElementById('error-banner');

    function applyShowIf() {
      fields.forEach(function (f) {
        if (!f.showIf) return;
        var card = root.querySelector('[data-fid="' + f.id + '"]');
        if (card) card.style.display = visible(f) ? '' : 'none';
      });
      if (btnNext && !btnNext.disabled) { btnNext.textContent = near(current, 1) < 0 ? 'Enviar' : 'Continuar'; count(); }
    }
    function paintSlider(f) {
      var input = document.getElementById(f.id), val = document.getElementById(f.id + '-val');
      if (!input || st.sliders[f.id] == null) return;
      var v = +st.sliders[f.id];
      input.value = v; input.dataset.set = '1'; input.setAttribute('aria-valuetext', v + ' de 10');
      input.style.setProperty('--fill', (v * 10) + '%');
      // 2026-11-16: sin emojis (f.emojis se ignora); solo la nota sobre 10
      val.innerHTML = v + '<span class="of">/10</span>';
      val.classList.remove('unset');
    }
    function toggleTotals(key, on) {
      var chip = root.querySelector('.sport-chip[data-sport="' + key + '"]'), row = document.getElementById('sport-row-' + key);
      if (!chip || !row) return;
      chip.classList.toggle('sel', on); chip.setAttribute('aria-pressed', String(!!on)); row.classList.toggle('on', on); st.totals[key] = on;
      if (!on) TOTAL_FIELDS.forEach(function (fl) { var el = document.getElementById('tr_' + key + '_' + fl); if (el) el.value = ''; });
    }

    // ── Borrador ──
    function inputIds() {
      var ids = [];
      fields.forEach(function (f) {
        if (INPUT_TYPES.indexOf(f.type) >= 0) ids.push(f.id);
        else if (f.type === 'weights') ids = ids.concat(DAY_KEYS);
        else if (f.type === 'sport_totals') SPORTS.forEach(function (sp) { TOTAL_FIELDS.forEach(function (fl) { ids.push('tr_' + sp.key + '_' + fl); }); });
      });
      return ids;
    }
    function saveDraft() {
      if (cfg.preview) return;
      try {
        var d = { _st: st, _seq: seq, _step: current, _at: Date.now(), _pend: pending };
        inputIds().forEach(function (id) { var el = document.getElementById(id); if (el && el.value !== '') d[id] = el.value; });
        localStorage.setItem(cfg.draftKey, JSON.stringify(d));
        draftSaved = true;
      } catch (e) { draftSaved = false; }
    }
    function sentKey() { return cfg.draftKey + ':enviado'; }
    // Lo de hace más de 4 semanas (semanal, inicial y perímetros), fuera del navegador: lleva respuestas de salud.
    // Menos el borrador del que se está abriendo: quien vuelve a terminarlo no puede encontrarlo vacío.
    function purgeOldDrafts() {
      try {
        var limit = Date.now() - DRAFT_DAYS * 864e5, old = [];
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i) || '';
          if (k === cfg.draftKey || k === cfg.legacyDraftKey) continue;
          var m = /^mada_(?:q|perim)_.*_(\d{4}-\d{2}-\d{2})(_preview)?(:enviado)?$/.exec(k);
          if (m) { if (new Date(m[1] + 'T12:00:00').getTime() < limit) old.push(k); continue; }
          if (!/^mada_(perim|intake)_/.test(k)) continue;
          var v = localStorage.getItem(k), at = /:enviado$/.test(k) ? new Date(v).getTime() : +(/"_at":(\d+)/.exec(v) || [])[1];
          if (at && at < limit) old.push(k);
        }
        old.forEach(function (k) { localStorage.removeItem(k); });
      } catch (e) {}
    }
    function loadDraft() {
      var d = {}, raw = null;
      purgeOldDrafts();
      try {
        raw = localStorage.getItem(cfg.draftKey);
        if (raw == null && cfg.legacyDraftKey) raw = localStorage.getItem(cfg.legacyDraftKey);   // borrador de la página anterior
        d = JSON.parse(raw || '{}') || {};
      } catch (e) { d = {}; }
      if (typeof d !== 'object' || Array.isArray(d)) d = {};
      if (cfg.draftDays && d._at && Date.now() - d._at > cfg.draftDays * 864e5) d = {};       // unas medidas de hace dos semanas no son las de hoy
      // Un borrador dañado o de otra versión no puede romper el formulario: solo se acepta lo que tiene la forma esperada
      if (d._st && typeof d._st === 'object') {
        Object.keys(st).forEach(function (k) {
          var v = d._st[k];
          if (v != null && typeof v === 'object' && Array.isArray(v) === Array.isArray(st[k])) st[k] = v;
        });
      } else {
        // Formato anterior al motor común (sin _st): sliders como id → valor, deportes por sus casillas tr_*,
        // y _chips / _checks / _grid del cuestionario inicial v2. Así un borrador a medias no pierde nada.
        fields.forEach(function (f) {
          if (f.type !== 'slider' || d[f.id] == null || d[f.id] === '') return;
          var n = +d[f.id]; if (n >= 0 && n <= 10) st.sliders[f.id] = n;
        });
        SPORTS.forEach(function (sp) {
          if (TOTAL_FIELDS.some(function (fl) { var x = d['tr_' + sp.key + '_' + fl]; return x != null && x !== ''; })) st.totals[sp.key] = true;
        });
        ['chips', 'checks', 'grid'].forEach(function (k) {
          var v = d['_' + k]; if (v && typeof v === 'object' && !Array.isArray(v)) st[k] = v;
        });
        if (cfg.migrateDraft) cfg.migrateDraft(d, ctl);
      }
      Object.keys(st.ses).forEach(function (k) { var o = st.ses[k]; if (!o || typeof o !== 'object' || Array.isArray(o)) delete st.ses[k]; });
      Object.keys(st.kept).forEach(function (k) { if (typeof st.kept[k] !== 'string') delete st.kept[k]; });
      (cfg.retired || []).forEach(function (id) { if (!byId[id] && typeof d[id] === 'string' && d[id].trim()) st.kept[id] = d[id].trim(); });
      // Segundo nivel: cada valor con el tipo que el pintado espera
      Object.keys(st.chips).forEach(function (k) { if (typeof st.chips[k] !== 'string') delete st.chips[k]; });
      Object.keys(st.checks).forEach(function (k) { if (!Array.isArray(st.checks[k])) delete st.checks[k]; });
      if (cfg.fixDraft) cfg.fixDraft(st, d);
      Object.keys(st.rows).forEach(function (k) {
        if (!Array.isArray(st.rows[k])) delete st.rows[k];
        else st.rows[k] = st.rows[k].filter(function (r) { return r && typeof r === 'object'; });
      });
      st.sessions = st.sessions.filter(function (s) { return s && typeof s === 'object' && Array.isArray(s.weekdays); });
      seq = +d._seq || st.sessions.length;
      current = Math.max(0, Math.min(steps.length - 1, parseInt(d._step, 10) || 0));       // se sigue donde se dejó
      pending = d._pend && typeof d._pend === 'object' && typeof d._pend.id === 'string' ? d._pend : null;
      inputIds().forEach(function (id) { if (d[id] != null) { var el = document.getElementById(id); if (el) el.value = d[id]; } });
    }
    function press(el, on) { el.classList.toggle('sel', on); el.setAttribute('aria-pressed', String(!!on)); }
    function paintState() {
      Object.keys(st.chips).forEach(function (k) {
        if (!byId[k]) return;
        var g = root.querySelector('[data-chip="' + k + '"]');
        if (g) g.querySelectorAll('.chip').forEach(function (c) { press(c, c.dataset.val === st.chips[k]); });
      });
      Object.keys(st.checks).forEach(function (k) {
        if (!byId[k]) return;
        var g = root.querySelector('[data-checks="' + k + '"]');
        if (g) g.querySelectorAll('.chip').forEach(function (c) { press(c, st.checks[k].indexOf(c.dataset.val) >= 0); });
      });
      root.querySelectorAll('.grid-dot').forEach(function (dot) { press(dot, st.grid[dot.dataset.food] === dot.dataset.lvl); });
      fields.forEach(function (f) {
        if (f.type === 'slider') paintSlider(f);
        else if (f.type === 'rows') renderRows(f.id);
        else if (f.type === 'consent') { var el = document.getElementById(f.id); if (el) el.checked = !!st.consent[f.id]; }
      });
      Object.keys(st.totals).forEach(function (k) { if (st.totals[k]) toggleTotals(k, true); });
      renderSessions(); renderPlanned(); applyShowIf();
    }

    // ── Interacciones (delegadas) ──
    // Las fichas de sesión y las filas se vuelven a pintar enteras: se devuelve el foco al mismo botón (teclado y VoiceOver)
    function keepFocus(paint) {
      var el = document.activeElement, box = el && el.closest ? el.closest('.session, .row-item, .planned') : null, sel = '';
      if (box) {
        sel = box.dataset.pid ? '.planned[data-pid="' + box.dataset.pid + '"] ' : box.dataset.sid ? '.session[data-sid="' + box.dataset.sid + '"] ' : '#' + box.parentElement.id + ' .row-item[data-rid="' + box.dataset.rid + '"] ';
        Array.prototype.forEach.call(el.attributes, function (a) { if (/^data-/.test(a.name)) sel += '[' + a.name + '="' + a.value.replace(/["\\]/g, '\\$&') + '"]'; });
      }
      paint();
      var again = sel ? root.querySelector(sel) : null;
      if (again && again !== document.activeElement) again.focus({ preventScroll: true });
    }
    function changed(id) {
      if (cfg.onChange) cfg.onChange(id, api, ctl);
      renderSessions(); applyShowIf(); saveDraft();
    }
    // La escala sale en el 5 sin contestar: tocar justo ahí no cambia su valor y el navegador no avisa con `input`
    function setSlider(el) { if (byId[el.id] && st.sliders[el.id] == null) { st.sliders[el.id] = +el.value; paintSlider(byId[el.id]); applyShowIf(); saveDraft(); } }
    // Con el dedo tampoco llega `click`: vale levantarlo donde se apoyó (si era para bajar la página, no cuenta)
    var downY = 0;
    root.addEventListener('pointerdown', function (e) { downY = e.clientY; });
    root.addEventListener('pointerup', function (e) { if (e.target.type === 'range' && Math.abs(e.clientY - downY) < 12) setSlider(e.target); });
    root.addEventListener('keydown', function (e) {
      if (e.target.type === 'range' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSlider(e.target); }
    });
    root.addEventListener('click', function (e) {
      var t = e.target, b;
      if (t.type === 'range') return setSlider(t);
      if ((b = t.closest('[data-chip] .chip'))) {
        var k = b.parentElement.dataset.chip, was = b.classList.contains('sel');
        b.parentElement.querySelectorAll('.chip').forEach(function (c) { press(c, false); });
        if (!was) { press(b, true); st.chips[k] = b.dataset.val; } else { st.chips[k] = ''; }
        return changed(k);
      }
      if ((b = t.closest('[data-checks] .chip'))) {
        var g = b.parentElement, key = g.dataset.checks, f = byId[key];
        press(b, !b.classList.contains('sel'));
        if (f.none && b.classList.contains('sel')) {          // «Ninguna» excluye al resto y viceversa
          g.querySelectorAll('.chip').forEach(function (c) { if ((c.dataset.val === f.none) !== (b.dataset.val === f.none)) press(c, false); });
        }
        st.checks[key] = Array.prototype.map.call(g.querySelectorAll('.chip.sel'), function (c) { return c.dataset.val; });
        return changed(key);
      }
      if ((b = t.closest('.grid-dot'))) {
        var food = b.dataset.food, already = b.classList.contains('sel');
        b.parentElement.querySelectorAll('.grid-dot').forEach(function (x) { press(x, false); });
        if (!already) { press(b, true); st.grid[food] = b.dataset.lvl; } else { delete st.grid[food]; }
        return saveDraft();
      }
      if ((b = t.closest('.sport-chip'))) {
        toggleTotals(b.dataset.sport, !b.classList.contains('sel'));
        if (st.totals[b.dataset.sport]) { var first = document.getElementById('tr_' + b.dataset.sport + '_sessions'); if (first) first.focus(); }
        return saveDraft();
      }
      if ((b = t.closest('[data-s-add]'))) { st.sessions.push(newSession('')); renderSessions(); return saveDraft(); }
      var card = t.closest('.session');
      if (card) {
        var s = null; st.sessions.forEach(function (x) { if (x.id === card.dataset.sid) s = x; });
        if (!s) return;
        if (t.closest('[data-s-remove]')) st.sessions = st.sessions.filter(function (x) { return x !== s; });
        else if ((b = t.closest('[data-s-sport]'))) { if (s.sport !== b.dataset.sSport) { s.sport = b.dataset.sSport; s.type = ''; } }
        else if ((b = t.closest('[data-s-type]'))) s.type = s.type === b.dataset.sType ? '' : b.dataset.sType;
        else if ((b = t.closest('[data-s-int]'))) s.intensity = s.intensity === b.dataset.sInt ? '' : b.dataset.sInt;
        else if ((b = t.closest('[data-s-tod]'))) s.time_of_day = s.time_of_day === b.dataset.sTod ? '' : b.dataset.sTod;
        else if ((b = t.closest('[data-s-day]'))) { var d = b.dataset.sDay, ix = s.weekdays.indexOf(d); if (ix >= 0) s.weekdays.splice(ix, 1); else s.weekdays.push(d); }
        else if ((b = t.closest('[data-s-step]'))) s.times_per_week = Math.max(1, Math.min(14, (s.times_per_week || 1) + (+b.dataset.sStep)));
        else return;
        keepFocus(renderSessions); return saveDraft();
      }
      if ((b = t.closest('[data-p-all]'))) {
        byId[b.dataset.pAll].items.forEach(function (it) { if (!it.vista && !(st.ses[it.key] || {}).estado) st.ses[it.key] = Object.assign({}, st.ses[it.key], { estado: 'hecha' }); });
        renderPlanned(); applyShowIf(); saveDraft();
        var g = root.querySelector('.planned .chip.sel'); if (g) g.focus({ preventScroll: true });
        return;
      }
      if ((b = t.closest('[data-p-add]'))) {
        var nx = 1; while (st.ses['ses_extra_' + nx]) nx++;
        st.ses['ses_extra_' + nx] = { extra: true, estado: 'hecha' };
        renderPlanned(); saveDraft();
        var nw = root.querySelector('.planned[data-pid="ses_extra_' + nx + '"] .chip'); if (nw) nw.focus();
        return;
      }
      var pc = t.closest('.planned');
      if (pc) {
        var pid = pc.dataset.pid;
        if (t.closest('[data-p-remove]')) delete st.ses[pid];
        else if ((b = t.closest('[data-p-key]'))) {
          var po = st.ses[pid] = st.ses[pid] || {}, pk = b.dataset.pKey, pv = b.dataset.val;
          if (b.dataset.pMulti) {
            var pl = String(po[pk] || '').split(', ').filter(Boolean), pi = pl.indexOf(pv);
            if (pi >= 0) pl.splice(pi, 1); else pl.push(pv);
            po[pk] = pl.join(', ');
          } else po[pk] = po[pk] === pv ? '' : pv;
          if (pk === 'estado') { delete po.dia; }
        } else return;
        keepFocus(renderPlanned); applyShowIf(); return saveDraft();
      }
      if ((b = t.closest('[data-r-add]'))) { var rid = b.dataset.rAdd; (st.rows[rid] = st.rows[rid] || []).push({}); renderRows(rid); return saveDraft(); }
      var item = t.closest('.row-item');
      if (item) {
        var id = item.parentElement.id.replace(/-box$/, ''), list = st.rows[id] || [], idx = +item.dataset.rid;
        if (t.closest('[data-r-remove]')) list.splice(idx, 1);
        else if ((b = t.closest('button[data-r-col]'))) list[idx][b.dataset.rCol] = list[idx][b.dataset.rCol] === b.dataset.val ? '' : b.dataset.val;
        else return;
        keepFocus(function () { renderRows(id); }); return saveDraft();
      }
    });
    root.addEventListener('input', function (e) {
      var el = e.target;
      if (el.type === 'range') { st.sliders[el.id] = +el.value; paintSlider(byId[el.id]); applyShowIf(); return saveDraft(); }
      if (el.dataset.sField) {
        if (el.classList.contains('invalid')) mark(el, false);
        var card = el.closest('.session');
        st.sessions.forEach(function (s) { if (s.id === card.dataset.sid) s[el.dataset.sField] = el.value; });
        return saveDraft();
      }
      if (el.dataset.pField) {
        if (el.classList.contains('invalid')) mark(el, false);
        var pid = el.closest('.planned').dataset.pid; (st.ses[pid] = st.ses[pid] || {})[el.dataset.pField] = el.value;
        return saveDraft();
      }
      if (el.dataset.rCol) {
        var item = el.closest('.row-item'), id = item.parentElement.id.replace(/-box$/, '');
        st.rows[id][+item.dataset.rid][el.dataset.rCol] = el.value; return saveDraft();
      }
      if (el.classList.contains('invalid')) mark(el, false);
      applyShowIf(); saveDraft();
    });
    root.addEventListener('change', function (e) {
      var el = e.target;
      if (el.type === 'checkbox' && byId[el.id] && byId[el.id].type === 'consent') { st.consent[el.id] = el.checked; saveDraft(); }
    });

    // ── Control expuesto a onChange (p. ej. añadir una sesión al marcar un deporte) ──
    var ctl = {
      addSession: function (sport, values) {
        var s = newSession(sport);
        Object.keys(values || {}).forEach(function (k) { if (k in s && k !== 'id') s[k] = values[k]; });
        st.sessions.push(s);
      },
      hasSession: function (sport) { return st.sessions.some(function (s) { return s.sport === sport; }); }
    };

    // ── Wizard ──
    // El aviso sale justo encima de la primera casilla que hay que revisar; si no hay ninguna, arriba del todo
    function fail(message, i) {
      if (i != null && i !== current) show(i);
      var bad = Array.prototype.filter.call(stepEls[current].querySelectorAll('.invalid'), function (el) { return !el.closest('[style*="display: none"]'); })[0];
      var card = bad ? bad.closest('.card') : null, stepsBox = document.getElementById('steps');
      if (card) card.parentNode.insertBefore(banner, card); else stepsBox.parentNode.insertBefore(banner, stepsBox);
      banner.textContent = message; banner.style.display = 'block';
      if (card && banner.scrollIntoView) banner.scrollIntoView({ block: 'start', behavior: smooth() });
      else window.scrollTo({ top: 0, behavior: smooth() });
      return false;
    }
    // «Paso 3 de 11» cuenta solo los que se van a ver
    function count() {
      var on = steps.map(function (s, j) { return j === current || s.fields.some(visible); }), n = on.filter(Boolean).length, at = on.slice(0, current + 1).filter(Boolean).length;
      document.getElementById('progress').style.width = (at / n * 100) + '%';
      document.getElementById('step-count').textContent = 'Paso ' + at + ' de ' + n;
      Array.prototype.forEach.call(document.getElementById('progress-steps').children, function (seg, j) {
        seg.className = j < current ? 'done' : (j === current ? 'on' : ''); seg.style.display = on[j] ? '' : 'none';
      });
    }
    function show(i, first) {
      // Un borrador puede volver a un paso que hoy queda entero escondido: se abre el más cercano, nunca una pantalla vacía
      if (!steps[i].fields.some(visible)) i = near(i, 1) >= 0 ? near(i, 1) : Math.max(near(i, -1), 0);
      stepEls.forEach(function (s, j) { s.classList.toggle('active', i === j); });
      current = i;
      count();
      document.getElementById('step-name').textContent = stepEls[i].dataset.name;
      btnBack.style.visibility = i === 0 ? 'hidden' : 'visible';
      btnBack.style.display = i === 0 ? 'none' : '';
      btnNext.textContent = near(i, 1) < 0 ? 'Enviar' : 'Continuar';
      if (first) return;
      window.scrollTo({ top: 0, behavior: smooth() });
      var title = stepEls[i].querySelector('.step-title');         // el lector de pantalla empieza por el paso nuevo
      if (title) title.focus({ preventScroll: true });
    }
    // 2026-12-22: «828» por «82,8» llegó a la ficha de un cliente. Fuera de 30-250 kg no se deja seguir. Desde el
    // 25/12, lo mismo con cualquier casilla numérica (llegaron 75 horas de sueño, 11 pasos y un esfuerzo de 122).
    function badNumber(i) {
      var msg = null;
      function check(el, range, name, own) {          // range = [mínimo, máximo, ¿entero?, aviso]
        if (!el || el.disabled) return;
        var v = parseNum(el.value, range[2]), bad = v !== null && (isNaN(v) || (range[0] != null && v < range[0]) || (range[1] != null && v > range[1]));
        mark(el, bad);
        if (!bad || msg) return;
        var raw = el.value.trim();
        if (own) { msg = own(raw); return; }
        var skip = /-duration_min$/.test(el.id) ? '' : ' Si no lo sabes, déjalo en blanco.';      // el aviso nunca es un callejón sin salida
        if (isNaN(v)) { msg = 'Revisa «' + name + '»: escribe solo el número.' + skip; return; }
        msg = 'Revisa «' + name + '», has puesto ' + raw + ': ' + (range[3] || 'tiene que estar entre ' + es(range[0]) + ' y ' + es(range[1])) + '.' + skip;
      }
      (steps[i].fields || []).forEach(function (f) {
        if (!visible(f)) return;
        if (f.type === 'weights') DAY_KEYS.forEach(function (k) {
          check(document.getElementById(k), [30, 250], '', function (raw) { return 'Revisa el peso «' + raw + '»: puede que falte la coma (por ejemplo, 82,8).'; });
        });
        else if (f.type === 'number') check(document.getElementById(f.id), [f.min, f.max, f.int, f.help], f.label);
        else if (f.type === 'sport_totals') SPORTS.forEach(function (sp) {
          if (!st.totals[sp.key]) return;
          TOTAL_FIELDS.forEach(function (fl) { check(document.getElementById('tr_' + sp.key + '_' + fl), TOTAL_RANGE[fl], sp.label + ', ' + TOTAL_LABEL[fl]); });
          // Solo el esfuerzo o el pulso no se podía guardar y se perdía sin decirlo (informe 23)
          var put = function (fl) { var x = document.getElementById('tr_' + sp.key + '_' + fl); return !!x && !x.disabled && x.value.trim() !== ''; };
          if (!msg && (put('rpe') || put('hr')) && !put('sessions') && !put('hours') && !put('km')) {
            mark(document.getElementById('tr_' + sp.key + '_sessions'), true);
            msg = 'En «' + sp.label + '» falta cuántas sesiones, horas o kilómetros. Con uno de los tres vale.';
          }
        });
        else if (f.type === 'planned') Object.keys(st.ses).forEach(function (k) {
          if (st.ses[k].extra) check(document.getElementById(k + '-min'), [1, 1440, true, 'va en minutos (90 es hora y media)'], 'Minutos');
        });
        else if (f.type === 'sessions') st.sessions.forEach(function (x, n) {
          Object.keys(SESSION_RANGE).forEach(function (k) { check(document.getElementById(x.id + '-' + k), SESSION_RANGE[k], SESSION_LABEL[k] + '» de la sesión «' + (n + 1)); });
        });
      });
      return msg;
    }
    function stepOk(i) {
      var msg = (cfg.validateStep ? cfg.validateStep(steps[i].key, api) : null) || badNumber(i);
      if (msg) return fail(msg, i);
      banner.style.display = 'none';
      return true;
    }
    // El siguiente paso con algo que preguntar (los que quedan enteros escondidos se saltan); -1 = no hay más
    function near(i, dir) { for (var j = i + dir; j >= 0 && j < steps.length; j += dir) if (steps[j].fields.some(visible)) return j; return -1; }
    btnBack.addEventListener('click', function () { var j = near(current, -1); banner.style.display = 'none'; if (j >= 0) { show(j); saveDraft(); } });
    btnNext.addEventListener('click', function () {
      if (!stepOk(current)) return;
      var j = near(current, 1);
      if (j >= 0) { show(j); saveDraft(); } else submit();
    });

    // ── Envío ──
    function collect() {
      var data = {}, n = !!cfg.numeric;
      Object.keys(cfg.base || {}).forEach(function (k) { data[k] = cfg.base[k]; });
      Object.keys(st.kept).forEach(function (k) { data[k] = st.kept[k]; });
      fields.forEach(function (f) {
        if (!visible(f) || f.noSend) return;
        var el = document.getElementById(f.id), t = f.type;
        if (t === 'number') { var v = num(el.value, f.int); if (v !== null) data[f.id] = n ? v : String(v); }
        else if (INPUT_TYPES.indexOf(t) >= 0) { if (el.value.trim() !== '') data[f.id] = el.value.trim(); }
        else if (t === 'chips') { if (st.chips[f.id]) data[f.id] = st.chips[f.id]; }
        else if (t === 'checks') { if ((st.checks[f.id] || []).length) data[f.id] = st.checks[f.id].join(', '); }
        else if (t === 'grid') {
          var names = {}; f.levels.forEach(function (l) { names[l[0]] = l[2]; });
          var keys = f.foods.filter(function (food) { return st.grid[food]; });
          if (keys.length) data[f.id] = keys.map(function (food) { return food + ': ' + names[st.grid[food]]; }).join(' | ');
        }
        else if (t === 'slider') { if (st.sliders[f.id] != null) data[f.id] = +st.sliders[f.id]; }
        else if (t === 'weights') DAY_KEYS.forEach(function (k) { var w = document.getElementById(k); var v = w ? num(w.value) : null; if (v !== null) data[k] = v; });
        else if (t === 'sport_totals') {
          var out = [];
          SPORTS.forEach(function (sp) {
            if (!st.totals[sp.key]) return;
            var g = function (fl) { var x = document.getElementById('tr_' + sp.key + '_' + fl); return x ? num(x.value, TOTAL_RANGE[fl][2]) : null; };
            var hours = g('hours');
            var e = { sport: sp.key, sessions: g('sessions'), minutes: hours == null ? null : Math.round(hours * 60), km: sp.km ? g('km') : null, rpe: g('rpe'), hr: g('hr') };
            if (e.sessions || e.minutes || e.km) out.push(e);
          });
          if (out.length) data[f.id] = JSON.stringify(out);
        }
        else if (t === 'sessions') { var ss = cleanSessions(); if (ss.length) data[f.id] = JSON.stringify(ss); }
        else if (t === 'rows') {
          var rows = (st.rows[f.id] || []).filter(function (r) { return f.columns.some(function (c) { return String(r[c.key] || '').trim() !== ''; }); });
          if (rows.length) data[f.id] = JSON.stringify(rows);
        }
        else if (t === 'consent') { if (st.consent[f.id]) data[f.id] = localISO(new Date()); }
      });
      fields.forEach(function (f) { if (f.type === 'planned') collectPlanned(f, data); });
      return cfg.transform ? (cfg.transform(data, api) || data) : data;
    }
    function submit() {
      for (var i = 0; i < steps.length; i++) { if (!stepOk(i)) return; }
      var data = collect();
      if (cfg.requireAnswer && !cfg.preview && !Object.keys(data).some(function (k) { return !(k in (cfg.base || {})); })) {
        return fail('Todavía no has contestado nada. Contesta al menos una pregunta para poder enviarlo.');
      }
      if (cfg.preview) {       // vista previa: se llega al final, pero no se envía ni se toca ningún borrador
        document.getElementById('success-title').textContent = 'Vista previa';
        document.querySelector('#success p').textContent = 'Así lo verá tu cliente. No se ha enviado nada.';
        return finish();
      }
      btnNext.disabled = true; btnNext.innerHTML = '<span class="spinner" aria-hidden="true"></span>Enviando…';
      // Reintentar lo mismo lleva el mismo identificador; si ha cambiado algo, es otro envío
      var canon = JSON.stringify(data, function (k, v) { return /consent_at$/.test(k) ? 1 : v; });
      if (!pending || pending.canon !== canon) pending = { id: newId(), canon: canon };
      saveDraft();
      data.submission_id = pending.id;
      send(data).then(function (confirmed) {
          // Sin confirmación (el navegador no deja leer la respuesta) el borrador se queda: si no llegó, no se ha perdido
          // nada, y si se reenvía igual, la hoja lo reconoce por el identificador
          if (confirmed) {
            pending = null;
            try {
              localStorage.removeItem(cfg.draftKey);
              if (cfg.legacyDraftKey) localStorage.removeItem(cfg.legacyDraftKey);
              localStorage.setItem(sentKey(), new Date().toISOString());
            } catch (e) {}
          }
          if (cfg.success.textFor) { var tx = cfg.success.textFor(data); if (tx) document.querySelector('#success p').textContent = tx; }
          if (cfg.success.titleFor) { var tt = cfg.success.titleFor(data); if (tt) document.getElementById('success-title').textContent = tt; }
          sent = true; finish();
        })
        .catch(function (err) {
          btnNext.disabled = false; btnNext.textContent = 'Reintentar envío';
          var why = err && err.rechazado ? err.message : 'sin conexión';
          fail('No se pudo enviar (' + why + '). ' + (draftSaved ? 'Tus respuestas siguen guardadas en este dispositivo: prueba otra vez.'
            : 'No cierres esta página, porque tu navegador no deja guardar lo escrito, y prueba otra vez.'));
        });
    }
    function finish() {
      document.getElementById('form-area').style.display = 'none';
      document.getElementById('nav').style.display = 'none';
      document.getElementById('success').classList.add('active'); window.scrollTo(0, 0);
      document.getElementById('success-title').focus({ preventScroll: true });
    }
    // Si el navegador no guarda el borrador, al menos que avise antes de cerrar con respuestas escritas
    var sent = false;
    window.addEventListener('beforeunload', function (e) { if (!draftSaved && !sent && !cfg.preview) { e.preventDefault(); e.returnValue = ''; } });

    // credentials omit: la petición no lleva la sesión de Google del cliente (evita el fallo multi-cuenta de Apps Script).
    // 2026-12-22: se lee la respuesta. Antes iba en no-cors y se daba por enviado, y se borraba el borrador, aunque
    // doPost contestara {ok:false} (enlace caducado, demasiados envíos…). Si el navegador no deja leerla, se repite en
    // no-cors como antes, con el mismo submission_id para que no salga dos veces. Resuelve true si el servidor ha dicho que sí.
    function send(data) {
      function rejected(msg) { return Object.assign(new Error(msg), { rechazado: true }); }
      function post(mode) {
        var ab = typeof AbortController === 'function' ? new AbortController() : null, timer;
        var late = new Promise(function (_, no) { timer = setTimeout(function () { no(rejected('está tardando demasiado')); if (ab) ab.abort(); }, SEND_TIMEOUT); });
        var opts = { method: 'POST', mode: mode, credentials: 'omit', redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(data) };
        if (ab) opts.signal = ab.signal;
        var req = fetch(cfg.execUrl, opts).then(function (r) { return mode === 'cors' ? r.text() : null; });
        return Promise.race([req, late]).finally(function () { clearTimeout(timer); });
      }
      return post('cors').then(function (t) {
        var o = null;
        try { o = JSON.parse(t); } catch (e) {}
        if (o && o.ok === false) throw rejected(String(o.error || 'el servidor no lo ha aceptado').replace(/\.$/, ''));
        if (!o || o.ok !== true) throw rejected('el servidor no ha contestado bien');
        return true;
      }).catch(function (err) {
        if (err && err.rechazado) throw err;
        return post('no-cors').then(function () { return false; });
      });
    }

    try { loadDraft(); paintState(); }
    catch (e) {      // último recurso: un borrador que rompe el pintado se descarta en vez de dejar el formulario inservible
      st = freshState(); seq = 0; current = 0; pending = null;
      try { localStorage.removeItem(cfg.draftKey); } catch (e2) {}
      paintState();
    }
    show(current, true);
    // Ya enviado desde este teléfono: se dice, para que un formulario vacío no parezca que se perdió
    try {
      var at = cfg.sentNote && !cfg.preview ? new Date(localStorage.getItem(sentKey()) || '') : null;
      if (at && !isNaN(at) && Date.now() - at.getTime() < (cfg.sentDays || DRAFT_DAYS) * 864e5) {
        var box = document.getElementById('sent-note');
        box.textContent = cfg.sentNote(DAY_NAMES[(at.getDay() + 6) % 7].toLowerCase() + ' ' + at.getDate() + ' de ' + MONTHS[at.getMonth()]);
        box.style.display = 'block';
      }
    } catch (e) {}
    return { collect: collect, state: st, show: show };
  }

  // ── El enlace (parte 36). Copia de app/cuestionario_link.py: `fnv`, `codigo` y el formato de `s`; lo vigila test_pro_36_enlace ──
  // `c` = resumen de token + cuestionario: distinto en cada persona, no dice nada a quien lo lee. Lo de detrás de `#` no sale del teléfono.
  function utf8(s) { return typeof TextEncoder === 'function' ? new TextEncoder().encode(s) : unescape(encodeURIComponent(s)).split('').map(function (c) { return c.charCodeAt(0); }); }
  function fnv(s) {
    var h = 0x811c9dc5, b = utf8(s);
    for (var i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193) >>> 0;
    return h.toString(36);
  }
  function variant(token, code) {
    var out = null;
    ['', 'digestivo', 'tca'].forEach(function (p) { ['', 'e', 'c'].forEach(function (m) { [0, 1].forEach(function (y) { [0, 1].forEach(function (t) {
      if (fnv([token, p, m, y, t].join('|')) === code) out = { perfil: p, mov: m, menor: !!y, tercera: !!t };
    }); }); }); });
    return out;
  }
  // Lo previsto, solo si se hizo con este token y esta referencia: en el enlace de otra persona, o de otra semana, no sale nada
  function unpack(token, ref, s) {
    try {
      var cut = String(s || '').split('.'), raw = atob(cut[1].replace(/-/g, '+').replace(/_/g, '/'));
      var body = decodeURIComponent(Array.prototype.map.call(raw, function (c) { return '%' + ('0' + c.charCodeAt(0).toString(16)).slice(-2); }).join(''));
      return fnv(token + '|' + ref + '|' + body) === cut[0] ? body : '';
    } catch (e) { return ''; }
  }
  var SPORT_CODES = { r: 'running', c: 'cycling', s: 'swimming', g: 'gym', x: 'crossfit', t: 'team', o: 'other' };
  function plannedSessions(token, week, s) {
    var out = [], body = unpack(token, week, s);
    if (!body) return out;
    body.split('~').forEach(function (row) {
      var p = row.split('|'), fl = +p[3] || 0, when = [];
      if (p.length < 6) return;
      if (fl & 2) when.push('antes'); if (fl & 4) when.push('durante'); if (fl & 8) when.push('después');
      var base = { nombre: p[5], deporte: SPORT_CODES[p[1]] || 'other', min: +p[4] || null, clave: !!(fl & 1),
                   comida: when.length > 1 ? when.slice(0, -1).join(', ') + ' y ' + when[when.length - 1] : when[0] || '' };
      p[2].replace(/x(\d+)$/, function (_, n) {
        for (var i = 1; i <= Math.min(+n, 7); i++) out.push(Object.assign({ key: 'ses_' + p[0] + '_x' + i, dia: '', vista: false }, base, +n > 1 ? { nombre: p[5] + ' (' + i + ' de ' + n + ')' } : {}));
        return '';
      }).split('').forEach(function (c) {
        var seen = c >= 'a', i = seen ? c.charCodeAt(0) - 97 : +c, d = new Date(week + 'T12:00:00');
        if (!(i >= 0 && i < 7) || isNaN(d)) return;
        d.setDate(d.getDate() + i);
        var iso = localISO(d).slice(0, 10);
        out.push(Object.assign({ key: 'ses_' + p[0] + '_' + iso.replace(/-/g, ''), dia: iso, vista: seen }, base));
      });
    });
    return out.sort(function (a, b) { return (a.dia || '9') < (b.dia || '9') ? -1 : (a.dia || '9') > (b.dia || '9') ? 1 : 0; });
  }
  global.MadaLink = { fnv: fnv, variant: variant, unpack: unpack, sessions: plannedSessions, SPORT_CODES: SPORT_CODES, PLANNED: PLANNED };

  global.MadaForm = { mount: mount, SPORTS: SPORTS, BRISTOL: BRISTOL, esc: esc, localISO: localISO, parseNum: parseNum, mark: mark, TOKEN_RE: /^[A-Za-z0-9_-]{8,64}$/ };
})(window);
