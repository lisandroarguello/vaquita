/**
 * Los diez mensajes de ING-2, con la entrada y la respuesta del modelo para cada
 * uno.
 *
 * ## Que son estas respuestas, y que no son
 *
 * El plan decia "respuestas grabadas". **No estan grabadas: estan escritas a
 * mano**, porque todavia no hay clave de API con la que grabarlas. La diferencia
 * importa y no se puede tapar:
 *
 * - Lo que estos diez casos **si** prueban: que la tuberia —filtro, prompt,
 *   parseo, validacion, degradacion— aguanta las diez formas en que llega un
 *   mensaje real (home banking, billetera virtual, resumen, nota a mano) y las
 *   formas en que un modelo contesta.
 * - Lo que **no** prueban: que el modelo extraiga bien. Ningun test con un
 *   proveedor falso puede probar eso. Lo unico que lo prueba es el test de
 *   contrato contra la API real (`ingesta_contrato.spec.ts`), que corre a mano
 *   con `LLM_TEST=1` y hoy esta sin correr.
 *
 * Cuando haya clave, estas respuestas se reemplazan por las de verdad y los
 * casos que el modelo falle quedan como estan —fallando— hasta arreglarlos. Eso
 * es el valor de tener la entrada separada de la respuesta.
 *
 * Los datos son **generados**: ningun CBU, alias ni nombre de aca pertenece a
 * nadie.
 */

export interface CasoBancario {
  nombre: string
  entrada: string
  /** Lo que se le hace contestar al proveedor falso. */
  respuestaDelModelo: string
  esperado: {
    descripcion: string
    monto_cents: number
    fecha: string | null
    pagador: string | null
  }
  /** Clases que el filtro tiene que haber encontrado en la entrada. */
  enmascarado?: ('cbu' | 'tarjeta' | 'alias')[]
}

const respuesta = (
  descripcion: string,
  monto_cents: number,
  fecha: string | null,
  pagador: string | null,
  confianza: 'alta' | 'media' | 'baja' = 'alta'
) =>
  JSON.stringify({
    descripcion: { valor: descripcion, confianza },
    monto_cents: { valor: monto_cents, confianza },
    fecha: fecha === null ? null : { valor: fecha, confianza },
    pagador: pagador === null ? null : { valor: pagador, confianza: 'media' },
  })

export const MENSAJES_BANCARIOS: CasoBancario[] = [
  {
    nombre: 'debito en comercio, formato home banking',
    entrada: 'Consumo con tarjeta de debito en COTO CICSA por $ 15.450,00 el 28/11/2026.',
    respuestaDelModelo: respuesta('Supermercado Coto', 1_545_000, '2026-11-28', null),
    esperado: {
      descripcion: 'Supermercado Coto',
      monto_cents: 1_545_000,
      fecha: '2026-11-28',
      pagador: null,
    },
  },
  {
    nombre: 'transferencia enviada, con CBU en el cuerpo',
    entrada:
      'Transferencia enviada por $ 30.000,00 a GOMEZ LUCIA, CBU 0170099220000067797470, el 29/11/2026.',
    respuestaDelModelo: respuesta('Transferencia a Lucia', 3_000_000, '2026-11-29', null),
    esperado: {
      descripcion: 'Transferencia a Lucia',
      monto_cents: 3_000_000,
      fecha: '2026-11-29',
      pagador: null,
    },
    enmascarado: ['cbu'],
  },
  {
    nombre: 'billetera virtual, con alias',
    entrada: 'Pagaste $ 8.750,50 a alias nafta.shell.ruta2 desde tu cuenta. 30/11/2026',
    respuestaDelModelo: respuesta('Nafta', 875_050, '2026-11-30', null),
    esperado: { descripcion: 'Nafta', monto_cents: 875_050, fecha: '2026-11-30', pagador: null },
    enmascarado: ['alias'],
  },
  {
    nombre: 'credito en cuotas, el monto que importa es el total',
    entrada: 'Compra en 3 cuotas de $ 7.000,00. Total $ 21.000,00 en MERPAGO*CABANIA. 01/12/2026',
    respuestaDelModelo: respuesta('Cabaña', 2_100_000, '2026-12-01', null),
    esperado: { descripcion: 'Cabaña', monto_cents: 2_100_000, fecha: '2026-12-01', pagador: null },
  },
  {
    nombre: 'nota escrita a mano, sin fecha',
    entrada: 'puse yo la nafta de la ida, 12450 con cincuenta',
    respuestaDelModelo: respuesta('Nafta de la ida', 1_245_050, null, 'yo', 'media'),
    esperado: {
      descripcion: 'Nafta de la ida',
      monto_cents: 1_245_050,
      fecha: null,
      pagador: 'yo',
    },
  },
  {
    nombre: 'con el pagador nombrado',
    entrada: 'Bruno pago el supermercado, $ 32.000,00, el 2026-11-27',
    respuestaDelModelo: respuesta('Supermercado', 3_200_000, '2026-11-27', 'Bruno'),
    esperado: {
      descripcion: 'Supermercado',
      monto_cents: 3_200_000,
      fecha: '2026-11-27',
      pagador: 'Bruno',
    },
  },
  {
    nombre: 'monto sin centavos y con separador de miles',
    entrada: 'Debito automatico ABL $ 4.830 - 05/12/2026',
    respuestaDelModelo: respuesta('ABL', 483_000, '2026-12-05', null),
    esperado: { descripcion: 'ABL', monto_cents: 483_000, fecha: '2026-12-05', pagador: null },
  },
  {
    nombre: 'resumen con varias lineas, se extrae la que tiene el gasto',
    entrada: [
      'Resumen de cuenta — noviembre 2026',
      'Saldo anterior $ 112.300,00',
      'Peaje AUSA $ 2.200,00 el 26/11/2026',
      'Saldo actual $ 110.100,00',
    ].join('\n'),
    respuestaDelModelo: respuesta('Peaje', 220_000, '2026-11-26', null),
    esperado: { descripcion: 'Peaje', monto_cents: 220_000, fecha: '2026-11-26', pagador: null },
  },
  {
    nombre: 'en ingles, como lo manda una plataforma',
    entrada: 'Your payment of ARS 18,900.00 to AIRBNB was successful on Dec 2, 2026.',
    respuestaDelModelo: respuesta('Alojamiento Airbnb', 1_890_000, '2026-12-02', null),
    esperado: {
      descripcion: 'Alojamiento Airbnb',
      monto_cents: 1_890_000,
      fecha: '2026-12-02',
      pagador: null,
    },
  },
  {
    nombre: 'con tarjeta enmascarable y descripcion pobre',
    entrada: 'Pago aprobado 4539148803436467 por $ 5.000,00 en PAGO FACIL',
    respuestaDelModelo: respuesta('Pago Facil', 500_000, null, null, 'baja'),
    esperado: { descripcion: 'Pago Facil', monto_cents: 500_000, fecha: null, pagador: null },
    enmascarado: ['tarjeta'],
  },
]
