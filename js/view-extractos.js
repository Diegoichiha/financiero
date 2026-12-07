// Pestaña Extractos: los indicadores del periodo y, cuenta por cuenta, lo que entró, lo que salió y con cuánto quedó.
import {
  h, money, pct, todayISO, dayShort, monthName, rangeLabel, daysBetween, addDays, download,
} from './util.js';
import { state, hooks, curPeriod, rangeOf, shiftOf, sum } from './store.js';
import { extracto, enQueSeFue, deDondeEntro, fueraDeCuentas, grupoDe, nombreGrupo } from './extracto.js';
import { medidor } from './charts.js';
import { editarMov, editarIngreso } from './view-lists.js';
import { modalTraspaso } from './cuentas-enlace.js';

let cuentaSel = ''; // '' = todas las cuentas

// Abrir esta pestaña mostrando una cuenta concreta (desde Resumen o Plan del mes).
export function verExtracto(id = '') {
  cuentaSel = id;
  hooks.goTab('extractos');
  window.scrollTo(0, 0);
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const conSigno = (v) => (Math.round(v) === 0 ? money(0) : (v > 0 ? '+ ' : '− ') + money(Math.abs(v)));

export function renderExtractos(root) {
  const cuentas = state.data.cuentasDinero;
  if (!cuentas.length) {
    root.replaceChildren(h('section', { class: 'card' }, h('div', { class: 'empty' },
      h('h3', {}, 'Aún no tienes cuentas'),
      h('div', {}, 'Agrega tus cuentas y billeteras en Plan del mes ("Tengo hoy"). Después aquí verás el extracto de cada una.'),
      h('button', { class: 'btn primary', onclick: () => hooks.goTab('plan') }, 'Ir a Plan del mes'))));
    return;
  }
  if (cuentaSel && !cuentas.some((c) => c.id === cuentaSel)) cuentaSel = '';

  const p = curPeriod();
  const r = rangeOf(p);
  const hoy = todayISO();
  const esMes = p.mode === 'mes';
  const periodo = esMes ? monthName(r.from) : rangeLabel(r.from, r.to);
  const enCurso = r.from <= hoy && hoy <= r.to;
  const sel = cuentaSel ? cuentas.filter((c) => c.id === cuentaSel) : cuentas;
  const nombreSel = cuentaSel ? sel[0].nombre : 'Todas las cuentas';
  const nombreDe = (id) => cuentas.find((c) => c.id === id)?.nombre || '';

  // ---- Elegir la cuenta ----
  const opcion = (id, nombre, saldo) => h('button', {
    type: 'button', class: 'cta', 'aria-pressed': String(cuentaSel === id), onclick: () => { cuentaSel = id; hooks.rerender(); },
  }, h('span', { class: 'nm' }, nombre), h('span', { class: 'sd num' + (saldo < 0 ? ' neg' : '') }, money(saldo)), h('span', { class: 'sb' }, 'saldo de hoy'));
  const selector = h('div', { class: 'cuentas-bar ext-cuentas', role: 'group', 'aria-label': 'Qué cuenta ver' },
    opcion('', 'Todas las cuentas', sum(cuentas, (c) => c.saldo)), ...cuentas.map((c) => opcion(c.id, c.nombre, c.saldo)));
  const pasar = cuentas.length > 1
    ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => modalTraspaso() }, '⇄ Pasar plata entre cuentas'))
    : null;

  if (r.from > hoy) {
    root.replaceChildren(h('div', { class: 'stack' }, selector, pasar,
      h('section', { class: 'card' }, h('div', { class: 'muted' }, `${periodo} todavía no empieza: aún no hay movimientos.`))));
    return;
  }

  const x = extracto(sel, r.from, r.to);

  // ---- Indicadores ----
  // En el periodo en curso se compara contra los MISMOS días del anterior (no contra el periodo completo).
  const ant = rangeOf(shiftOf(p, -1));
  const mismosDias = addDays(ant.from, daysBetween(r.from, hoy));
  const xa = extracto(sel, ant.from, enCurso && mismosDias < ant.to ? mismosDias : ant.to);
  const nombreAnt = esMes ? monthName(ant.from).split(' ')[0].toLowerCase() : 'la semana anterior';
  const antes = (valor) => (valor > 0 ? `${enCurso ? 'Mismos días de' : 'En'} ${nombreAnt}: ${money(valor)}` : null);

  const kpi = (clase, titulo, valor, ...notas) => h('section', { class: 'card kpi ' + clase },
    h('div', { class: 'tile-label' }, titulo), h('div', { class: 'tile-value num' }, valor),
    ...notas.filter(Boolean).map((n) => h('div', { class: 'card-sub num' }, n)));
  const neto = x.entra - x.sale;
  const kpis = h('div', { class: 'kpis' },
    kpi('entra', 'Entró', money(x.entra), plural(x.nEntra, 'ingreso', 'ingresos'), antes(xa.entra)),
    kpi('sale', 'Salió', money(x.sale), plural(x.nSale, 'pago', 'pagos'), antes(xa.sale)),
    kpi(neto < 0 ? 'mal' : 'bien', 'Entró menos salió', conSigno(neto),
      neto < 0 ? 'Salió más de lo que entró' : neto > 0 ? 'Entró más de lo que salió' : 'Quedó en ceros',
      x.entra > 0 ? `De cada $100 que entraron salieron $${Math.round((x.sale / x.entra) * 100)}` : null),
    kpi('saldo', enCurso ? 'Tengo hoy' : `Saldo al ${dayShort(r.to)}`, money(x.saldoFinal),
      `El ${dayShort(r.from)} empezaste con ${money(x.saldoInicial)}`,
      Math.round(x.entreCuentas) ? `Entre cuentas: ${conSigno(x.entreCuentas)}` : null,
      x.nAjustes ? `Cambios a mano: ${conSigno(x.ajustes)}` : null));

  // ---- Resumen por cuenta ----
  const porCuenta = cuentas.map((c) => ({ c, e: extracto([c], r.from, r.to) }));
  const hayAjustes = porCuenta.some(({ e }) => e.nAjustes);
  const hayPasos = porCuenta.some(({ e }) => e.nTraspasos);
  const colFinal = enCurso ? 'Tengo hoy' : 'Terminó con';
  const celdas = (e) => [
    h('td', { class: 'r', 'data-label': 'Empezó con' }, money(e.saldoInicial)),
    h('td', { class: 'r entra', 'data-label': 'Entró' }, e.entra ? '+ ' + money(e.entra) : money(0)),
    h('td', { class: 'r sale', 'data-label': 'Salió' }, e.sale ? '− ' + money(e.sale) : money(0)),
    hayPasos ? h('td', { class: 'r', 'data-label': 'Entre cuentas' }, conSigno(e.entreCuentas)) : null,
    hayAjustes ? h('td', { class: 'r', 'data-label': 'Ajustes' }, conSigno(e.ajustes)) : null,
    h('td', { class: 'r', 'data-label': colFinal }, h('b', {}, money(e.saldoFinal))),
  ];
  const total = extracto(cuentas, r.from, r.to);
  const tCuentas = h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('div', {}, h('div', { class: 'card-title' }, 'Resumen por cuenta'),
      h('div', { class: 'card-sub' }, `${periodo} · empezó con + entró − salió${hayPasos ? ' ± entre cuentas' : ''}${hayAjustes ? ' ± ajustes' : ''} = ${colFinal.toLowerCase()}`))),
    h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl res' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Cuenta'),
        ['Empezó con', 'Entró', 'Salió', hayPasos ? 'Entre cuentas' : null, hayAjustes ? 'Ajustes' : null, colFinal].filter(Boolean).map((t) => h('th', { class: 'r' }, t)))),
      h('tbody', {}, porCuenta.map(({ c, e }) => h('tr', { class: cuentaSel === c.id ? 'elegida' : '' },
        h('td', {}, h('button', { type: 'button', class: 'linkish', title: 'Ver solo esta cuenta', onclick: () => { cuentaSel = c.id; hooks.rerender(); } }, c.nombre)),
        ...celdas(e)))),
      cuentas.length > 1 ? h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), ...celdas(total))) : null)));

  // ---- En qué se fue, de dónde entró y datos clave ----
  const barra = (nombre, valor, de) => h('div', { class: 'meter-row' },
    h('div', { class: 'top' }, h('span', {}, nombre), h('span', { class: 'num' }, `${money(valor)} · ${pct(valor / de)}`)),
    medidor(valor, de, false));
  const reparto = (titulo, sub, items, de, vacio) => h('section', { class: 'card w2' },
    h('div', {}, h('div', { class: 'card-title' }, titulo), h('div', { class: 'card-sub' }, sub)),
    items.length ? h('div', {}, items.map((g) => barra(g.nombre, g.valor, de))) : h('div', { class: 'muted' }, vacio));

  const gastos = x.filas.filter((f) => f.clase === 'gasto');
  const grupos = enQueSeFue(x.filas);
  const fuentes = deDondeEntro(x.filas);
  const mayor = gastos.reduce((a, f) => (!a || f.delta < a.delta ? f : a), null);
  const diasVividos = daysBetween(r.from, hoy < r.to ? hoy : r.to) + 1;
  const diarios = sum(gastos.filter((f) => ['dia', 'hormiga'].includes(grupoDe(f.ref))), (f) => f.ref.monto);
  const gmfTotal = sum(x.filas, (f) => f.gmf);
  const dato = (nombre, meta, valor) => h('div', { class: 'list-item' },
    h('div', {}, h('div', { class: 'name' }, nombre), meta ? h('div', { class: 'meta' }, meta) : null),
    h('span', { class: 'amt num' }, valor));
  const cDatos = h('section', { class: 'card w2' },
    h('div', {}, h('div', { class: 'card-title' }, 'Datos clave'), h('div', { class: 'card-sub' }, nombreSel)),
    h('div', {},
      dato('Pago más grande', mayor ? `${mayor.concepto} · ${dayShort(mayor.fecha)}` : 'Sin pagos', mayor ? money(-mayor.delta) : '—'),
      dato('Día a día y hormiga, por día', `${money(diarios)} en ${plural(diasVividos, 'día', 'días')}`, money(diarios / diasVividos)),
      dato('4x1000 que te cobraron', 'Ya está dentro de lo que salió', money(gmfTotal)),
      dato('Movimientos', 'Renglones del extracto', String(x.filas.length))));

  const repartos = h('div', { class: 'grid' },
    reparto('En qué se fue', `Reparte los ${money(x.sale)} que salieron`, grupos, x.sale, 'No ha salido plata en este periodo.'),
    reparto('De dónde entró', `Reparte los ${money(x.entra)} que entraron`, fuentes, x.entra, 'No ha entrado plata a tus cuentas en este periodo.'),
    cDatos);

  // ---- Extracto (como el del banco): lo más reciente arriba ----
  const filaExtracto = (f) => {
    const abrir = { gasto: () => editarMov(f.ref), ingreso: () => editarIngreso(f.ref), traspaso: () => modalTraspaso(f.ref) }[f.clase] || null;
    const paso = f.clase === 'traspaso';
    const detalle = [
      cuentaSel ? null : nombreDe(f.cuentaId),
      f.clase === 'gasto' ? nombreGrupo(grupoDe(f.ref)) : f.clase === 'ingreso' ? 'Ingreso' : paso ? 'Entre tus cuentas' : 'Ajuste',
      f.gmf ? `incluye ${money(f.gmf)} de 4x1000` : null,
    ].filter(Boolean).join(' · ');
    // En ingresos y pasos entre cuentas: cuánto tenía esa cuenta y con cuánto quedó.
    const antesDespues = f.clase === 'ingreso' || paso
      ? h('div', { class: 'card-sub num tenia' }, `${nombreDe(f.cuentaId)} tenía ${money(f.tenia)} → quedó con ${money(f.saldoCuenta)}`)
      : null;
    const entra = f.delta > 0;
    return h('tr', {},
      h('td', { class: 'fecha num' }, dayShort(f.fecha), f.hora ? h('div', { class: 'card-sub num' }, f.hora) : null),
      h('td', { class: 'mov' },
        abrir ? h('button', { type: 'button', class: 'linkish', title: 'Abrir para corregirlo', onclick: abrir }, f.concepto) : h('span', {}, f.concepto),
        h('div', { class: 'card-sub' }, h('span', { class: 'solo-movil num' }, `${dayShort(f.fecha)}${f.hora ? ' ' + f.hora : ''} · `), detalle),
        antesDespues),
      h('td', { class: 'r entra' + (entra ? '' : ' vacia') + (paso ? ' neutra' : '') }, entra ? '+ ' + money(f.delta) : ''),
      h('td', { class: 'r sale' + (entra ? ' vacia' : '') }, entra ? '' : '− ' + money(-f.delta)),
      h('td', { class: 'r saldo' + (f.saldo < 0 ? ' neg' : '') }, money(f.saldo)));
  };
  const csv = () => {
    const esc = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"';
    const filas = [['fecha', 'hora', 'cuenta', 'movimiento', 'entra', 'sale', 'saldo', 'la cuenta tenia', 'la cuenta quedo con']];
    for (const f of x.filas) filas.push([f.fecha, f.hora, nombreDe(f.cuentaId), f.concepto, f.delta > 0 ? Math.round(f.delta) : '', f.delta < 0 ? Math.round(-f.delta) : '', Math.round(f.saldo), Math.round(f.tenia), Math.round(f.saldoCuenta)]);
    download(`extracto-${cuentaSel || 'cuentas'}-${r.from}.csv`, '﻿' + filas.map((f) => f.map(esc).join(',')).join('\n'), 'text/csv');
  };
  const sinAnotar = state.data.config.ajustesDesde && r.from < state.data.config.ajustesDesde;
  const cExtracto = h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('div', {}, h('div', { class: 'card-title' }, `Extracto · ${nombreSel}`),
      h('div', { class: 'card-sub' }, `${periodo} · lo más reciente arriba. Toca un movimiento para corregirlo.`)),
    x.filas.length ? h('button', { class: 'btn sm', onclick: csv }, 'Descargar CSV') : null),
    x.filas.length
      ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl ext' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Fecha'), h('th', {}, 'Movimiento'), h('th', { class: 'r' }, 'Entra'), h('th', { class: 'r' }, 'Sale'), h('th', { class: 'r' }, 'Saldo'))),
        h('tbody', {}, x.filas.map(filaExtracto),
          h('tr', { class: 'inicio' }, h('td', { class: 'fecha num' }, dayShort(r.from)),
            h('td', { class: 'mov' }, 'Saldo al empezar', h('div', { class: 'card-sub solo-movil' }, dayShort(r.from))),
            h('td', { class: 'vacia' }), h('td', { class: 'vacia' }), h('td', { class: 'r saldo' }, money(x.saldoInicial))))))
      : h('div', { class: 'muted' }, `Sin movimientos en este periodo. El saldo se mantiene en ${money(x.saldoFinal)}.`),
    h('div', { class: 'card-sub' }, 'Las compras con tarjeta de crédito o ADDI no aparecen aquí hasta que pagas la factura o la cuota desde una cuenta.'),
    sinAnotar ? h('div', { class: 'card-sub' }, `Los saldos se calculan hacia atrás desde el de hoy. Lo que cambiaste a mano en un saldo antes del ${dayShort(state.data.config.ajustesDesde)} no quedó anotado, así que un saldo antiguo puede no coincidir con el banco.`) : null);

  // ---- Lo que no está ligado a ninguna cuenta ----
  let cFuera = null;
  if (!cuentaSel) {
    const { ingresos, pagos } = fueraDeCuentas(r.from, r.to);
    if (ingresos.length || pagos.length) {
      const porQue = (m) => (m.tarjetaCompra || /tarjeta|cr[eé]dito/i.test(m.medio || '') ? 'con tarjeta' : /efectivo/i.test(m.medio || '') ? 'en efectivo' : 'sin cuenta');
      const linea = (nombre, meta, valor, abrir) => h('div', { class: 'list-item' },
        h('div', {}, h('button', { type: 'button', class: 'linkish name', onclick: abrir }, nombre), h('div', { class: 'meta' }, meta)),
        h('span', { class: 'amt num' }, valor));
      const resumen = [
        ingresos.length ? `${plural(ingresos.length, 'ingreso', 'ingresos')} por ${money(sum(ingresos))}` : null,
        pagos.length ? `${plural(pagos.length, 'pago', 'pagos')} por ${money(sum(pagos))}` : null,
      ].filter(Boolean).join(' y ');
      cFuera = h('section', { class: 'card' },
        h('div', {}, h('div', { class: 'card-title' }, 'Fuera de las cuentas'),
          h('div', { class: 'card-sub' }, `${resumen} de este periodo no están ligados a ninguna cuenta: no mueven saldos y no se suman arriba.`)),
        h('details', {}, h('summary', {}, 'Ver cuáles son'),
          h('div', {},
            ingresos.map((i) => linea(i.fuente, `${dayShort(i.fecha)} · ingreso sin cuenta`, '+ ' + money(i.monto), () => editarIngreso(i))),
            pagos.map((m) => linea(m.concepto, `${dayShort(m.fecha)} · ${porQue(m)}`, '− ' + money(m.monto), () => editarMov(m)))),
          h('div', { class: 'card-sub' }, 'Ojo: si le pones una cuenta a uno de estos, su valor se suma o se resta del saldo de hoy.')));
    }
  }

  root.replaceChildren(h('div', { class: 'stack' }, selector, pasar, kpis, tCuentas, repartos, cExtracto, cFuera));
}
