// Extracto de las cuentas: qué entró y qué salió de cada una en un periodo y con cuánto quedó después de cada movimiento.
// Entra = ingresos con cuenta. Sale = pagos hechos desde una cuenta (con su 4x1000). Ajuste = cuando cambias un saldo a mano.
// Traspaso = plata que pasa de una cuenta tuya a otra: no es ingreso ni gasto (solo su 4x1000 cuenta como salida).
// El saldo de cada renglón se calcula hacia atrás desde el saldo de hoy.
import { state, sum, gmfDe } from './store.js';
import { todayISO } from './util.js';

// Día en que la plata se movió. Un pago hecho por adelantado (con fecha posterior) cuenta el día en que se pagó.
export function fechaMovida(x, hoy = todayISO()) {
  if (x.movidoEl && x.movidoEl < x.fecha) return x.movidoEl;
  return x.fecha > hoy ? hoy : x.fecha;
}

// Todos los movimientos de las cuentas pedidas, del más reciente al más antiguo.
function movimientosDeCuentas(ids) {
  const D = state.data;
  const hoy = todayISO();
  const filas = [];
  const agregar = (clase, ref, delta, concepto, orden, extra) => filas.push({
    clase, ref, cuentaId: ref.cuentaId, fecha: fechaMovida(ref, hoy), hora: ref.hora || '', delta, concepto, orden, reg: ref.hora ? ref.reg || 0 : 0, ...extra,
  });
  D.ingresos.forEach((i, n) => { if (ids.has(i.cuentaId)) agregar('ingreso', i, Number(i.monto) || 0, i.fuente, n); });
  D.movimientos.forEach((m, n) => {
    if (m.estado === 'pagado' && ids.has(m.cuentaId)) agregar('gasto', m, -((Number(m.monto) || 0) + gmfDe(m)), m.concepto, n, { gmf: gmfDe(m) });
  });
  (D.ajustesSaldo || []).forEach((a, n) => { if (ids.has(a.cuentaId)) agregar('ajuste', a, Number(a.delta) || 0, 'Cambiaste el saldo a mano', n); });
  const nombre = (id) => D.cuentasDinero.find((c) => c.id === id)?.nombre || 'otra cuenta';
  (D.traspasos || []).forEach((t, n) => {
    const monto = Number(t.monto) || 0;
    // Dos renglones: sale de una cuenta (lado 0) y llega a la otra (lado 1).
    if (ids.has(t.de)) agregar('traspaso', t, -(monto + gmfDe(t)), `Pasaste a ${nombre(t.a)}`, n, { cuentaId: t.de, gmf: gmfDe(t), lado: 0 });
    if (ids.has(t.a)) agregar('traspaso', t, monto, `Llegó de ${nombre(t.de)}`, n, { cuentaId: t.a, lado: 1 });
  });
  const peso = { ingreso: 0, traspaso: 1, gasto: 2, ajuste: 3 };
  // Lo que no tiene hora (pagos automáticos, o anotado con fecha de otro día) se acomoda dentro de su día así: los ingresos al comienzo y lo
  // demás al final, para no mostrar un pago antes de la plata con la que se hizo.
  const marca = (f) => `${f.fecha} ${f.hora || (f.clase === 'ingreso' ? '00:00' : '24:00')}`;
  return filas.sort((a, b) => marca(b).localeCompare(marca(a)) || b.reg - a.reg || peso[b.clase] - peso[a.clase] || b.orden - a.orden || (b.lado || 0) - (a.lado || 0));
}

// Extracto de una o varias cuentas entre dos fechas: saldo al empezar + entra − sale ± entre cuentas ± ajustes = saldo al terminar.
// Cada renglón trae además cuánto tenía SU cuenta antes (`tenia`) y con cuánto quedó (`saldoCuenta`).
export function extracto(cuentas, desde, hasta) {
  let saldo = sum(cuentas, (c) => Number(c.saldo) || 0);
  let saldoFinal = saldo;
  const filas = [];
  const deCadaUna = new Map(cuentas.map((c) => [c.id, Number(c.saldo) || 0]));
  for (const f of movimientosDeCuentas(new Set(cuentas.map((c) => c.id)))) {
    f.saldoCuenta = deCadaUna.get(f.cuentaId);
    f.tenia = f.saldoCuenta - f.delta;
    deCadaUna.set(f.cuentaId, f.tenia);
    if (f.fecha > hasta) { saldo -= f.delta; saldoFinal = saldo; continue; }
    if (f.fecha < desde) break;
    f.saldo = saldo;
    saldo -= f.delta;
    filas.push(f);
  }
  const de = (clase) => filas.filter((f) => f.clase === clase);
  const gmfPasos = sum(de('traspaso'), (f) => f.gmf);
  return {
    filas,
    saldoInicial: saldo,
    saldoFinal,
    entra: sum(de('ingreso'), (f) => f.delta),
    sale: -sum(de('gasto'), (f) => f.delta) + gmfPasos,
    entreCuentas: sum(de('traspaso'), (f) => f.delta + (f.gmf || 0)),
    ajustes: sum(de('ajuste'), (f) => f.delta),
    nEntra: de('ingreso').length,
    nSale: de('gasto').length,
    nAjustes: de('ajuste').length,
    nTraspasos: de('traspaso').length,
  };
}

// Cuánto tenía la cuenta y con cuánto quedó con cada ingreso (según lo registrado). La llave es el propio ingreso.
export function saldosPorIngreso() {
  const mapa = new Map();
  for (const f of extracto(state.data.cuentasDinero, '0000-01-01', '9999-12-31').filas) {
    if (f.clase === 'ingreso') mapa.set(f.ref, { tenia: f.tenia, quedo: f.saldoCuenta });
  }
  return mapa;
}

// ---------- En qué se fue y de dónde entró (cada reparto suma exactamente lo que salió o lo que entró) ----------
export const GRUPOS = [
  { id: 'creditos', nombre: 'Créditos y tarjeta' },
  { id: 'fijos', nombre: 'Pagos fijos' },
  { id: 'mercado', nombre: 'Mercado' },
  { id: 'compromisos', nombre: 'Compromisos' },
  { id: 'dia', nombre: 'Día a día' },
  { id: 'hormiga', nombre: 'Hormiga' },
  { id: 'banco', nombre: '4x1000 y cobros del banco' },
];

export function grupoDe(m) {
  if (m.compromisoId) return 'compromisos';
  if (m.categoria === 'bancario') return 'banco';
  if (m.categoria === 'mercado') return 'mercado';
  if (m.categoria === 'carro' || m.categoria === 'deudas') return 'creditos';
  if (m.tipo === 'recurrente') return 'fijos';
  if (m.tipo === 'hormiga') return 'hormiga';
  return 'dia';
}
export const nombreGrupo = (id) => GRUPOS.find((g) => g.id === id)?.nombre || id;

export function enQueSeFue(filas) {
  const por = {};
  for (const f of filas) {
    if (f.clase === 'traspaso' && f.gmf) por.banco = (por.banco || 0) + f.gmf;
    if (f.clase !== 'gasto') continue;
    const g = grupoDe(f.ref);
    por[g] = (por[g] || 0) + (Number(f.ref.monto) || 0);
    if (f.gmf) por.banco = (por.banco || 0) + f.gmf;
  }
  return GRUPOS.map((g) => ({ ...g, valor: por[g.id] || 0 })).filter((g) => g.valor > 0).sort((a, b) => b.valor - a.valor);
}

export function deDondeEntro(filas) {
  const por = new Map();
  for (const f of filas) {
    if (f.clase !== 'ingreso') continue;
    const nombre = String(f.concepto || 'Ingreso').trim();
    const llave = nombre.toLowerCase();
    const e = por.get(llave) || { nombre, valor: 0 };
    e.valor += f.delta;
    por.set(llave, e);
  }
  return [...por.values()].sort((a, b) => b.valor - a.valor);
}

// Lo registrado en el periodo que NO está ligado a ninguna cuenta (efectivo, tarjeta, "ya estaba en mi saldo"…): no mueve saldos.
export function fueraDeCuentas(desde, hasta) {
  const D = state.data;
  const ids = new Set(D.cuentasDinero.map((c) => c.id));
  const fuera = (x) => !ids.has(x.cuentaId) && x.fecha >= desde && x.fecha <= hasta;
  const orden = (a, b) => `${b.fecha} ${b.hora || ''}`.localeCompare(`${a.fecha} ${a.hora || ''}`);
  return {
    ingresos: D.ingresos.filter(fuera).sort(orden),
    pagos: D.movimientos.filter((m) => m.estado === 'pagado' && fuera(m)).sort(orden),
  };
}
