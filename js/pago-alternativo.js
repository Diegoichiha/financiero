// Pago alternativo de la tarjeta (RappiCard): pagar menos que el pago mínimo y pasar la diferencia a cuotas fijas con interés.
import { h, money, num, dayShort } from './util.js';
import { hooks, tarjetaDelPago, aplicarPagoAlternativo, quitarPagoAlternativo } from './store.js';
import { pagoDeCorte, corteDelPago, corteMasN, cuotaPmt } from './creditos.js';
import { modal, field, moneyInput, toast } from './ui.js';

export const PLAZOS = [12, 24, 36, 48, 60];

export function modalPagoAlternativo(m, alTerminar) {
  const t = tarjetaDelPago(m);
  if (!t) return;
  const terminar = alTerminar || (() => hooks.rerender());
  const pa = m.pagoAlternativo;
  const corte = corteDelPago(m.mes || m.fecha.slice(0, 7), t);
  const pago = pagoDeCorte(corte, t);
  const primera = pagoDeCorte(corteMasN(corte, t, 1), t);
  const tasaIni = pa ? pa.tasaMV : (t.tasaMV ?? Math.max(0, ...(t.planes || []).map((p) => p.tasaMV || 0)));
  const fMinimo = moneyInput(pa ? pa.minimo : m.monto);
  const fAlt = moneyInput(pa ? pa.alternativo : 0, { placeholder: 'El que te muestra Rappi' });
  const fTasa = h('input', { type: 'number', min: 0, step: 0.01, value: tasaIni || '', placeholder: 'Ej. 2,11' });
  const fMeses = h('select', {}, PLAZOS.map((n) => h('option', { value: String(n) }, `${n} meses`)));
  fMeses.value = String(pa ? pa.meses : PLAZOS[0]);
  const plan = pa && (t.planes || []).find((x) => x.id === pa.planId); // por si ajustaste la cuota en Compras a cuotas activas
  const fCuota = moneyInput(pa ? (plan ? plan.cuota : pa.cuota) : 0);
  let cuotaManual = !!pa;
  const info = h('div', { class: 'callout full', 'aria-live': 'polite' });
  const refrescar = () => {
    const dif = Math.max(0, fMinimo.getValue() - fAlt.getValue());
    const tasa = Number(fTasa.value) || 0;
    // Cada plazo muestra su cuota y cuánto pagas de intereses, para comparar sin hacer cuentas.
    for (const op of fMeses.options) {
      const n = Number(op.value);
      const c = Math.round(cuotaPmt(dif, n, tasa));
      op.textContent = dif && fAlt.getValue() ? `${n} meses · cuota ${money(c)} · intereses ${money(c * n - dif)}` : `${n} meses`;
    }
    const n = Number(fMeses.value);
    if (!cuotaManual) fCuota.value = dif ? num(cuotaPmt(dif, n, tasa)) : '';
    const cuota = fCuota.getValue();
    info.textContent = dif && fAlt.getValue() && cuota
      ? `Pagas ${money(fAlt.getValue())} el ${dayShort(pago)} en vez de ${money(fMinimo.getValue())}. Los ${money(dif)} que no pagas pasan a ${n} cuotas de ${money(cuota)}, desde el pago del ${dayShort(primera)}: en total pagas ${money(cuota * n)} por esa diferencia${cuota * n > dif + 1 ? ` (${money(cuota * n - dif)} de intereses)` : ''}.`
      : 'Escribe el pago mínimo y el pago alternativo que te muestra la app de Rappi.';
  };
  fCuota.addEventListener('input', () => { cuotaManual = true; refrescar(); });
  [fMinimo, fAlt, fTasa].forEach((el) => el.addEventListener('input', () => { cuotaManual = false; refrescar(); }));
  fMeses.addEventListener('change', () => { cuotaManual = false; refrescar(); });
  refrescar();
  modal(`Pago alternativo · ${t.nombre} (pago del ${dayShort(pago)})`, [
    h('div', { class: 'card-sub full' }, 'Pagas menos que el pago mínimo y lo que no pagas se pasa a cuotas fijas con interés, desde el siguiente extracto. Rappi te muestra el valor después del corte: págalo exacto en su app antes de la fecha límite y elige ahí el mismo plazo.'),
    field('Pago mínimo total', fMinimo), field('Pago alternativo', fAlt),
    field('¿A cuántos meses pasas la diferencia?', fMeses, 'full'),
    field('Tasa de interés M.V. % (la de tu extracto)', fTasa), field('Cuota mensual (ajústala si Rappi dice otra)', fCuota),
    info,
    pa ? h('div', { class: 'card-sub full' }, 'Si antes del próximo corte pagas el resto (hasta completar el pago mínimo), Rappi ya no hace las cuotas: pulsa «Quitar pago alternativo» y el pago vuelve al mínimo completo.') : null,
  ], {
    guardar: pa ? 'Guardar cambios' : 'Hacer pago alternativo',
    onSave: () => {
      const minimo = fMinimo.getValue();
      const alternativo = fAlt.getValue();
      if (!minimo) return 'Escribe el pago mínimo total.';
      if (!alternativo) return 'Escribe el pago alternativo.';
      if (alternativo >= minimo) return 'El pago alternativo debe ser menor que el pago mínimo.';
      if (!fCuota.getValue()) return 'Falta la cuota mensual.';
      const r = aplicarPagoAlternativo(m.id, { minimo, alternativo, meses: Number(fMeses.value), tasaMV: Number(fTasa.value) || 0, cuota: fCuota.getValue() });
      toast(r ? `Este mes pagas ${money(alternativo)} · ${r.plan.cuotas} cuotas de ${money(r.plan.cuota)} desde el ${dayShort(r.pago)}` : 'No se encontró la tarjeta');
      terminar();
    },
    peligro: pa ? { label: 'Quitar pago alternativo', fn: () => { quitarPagoAlternativo(m.id); toast('Se quitó: vuelve el pago completo'); terminar(); } } : null,
  });
}
