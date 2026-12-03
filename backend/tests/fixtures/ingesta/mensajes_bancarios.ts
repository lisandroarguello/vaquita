/**
 * Los diez mensajes de ING-2, con la entrada y **la respuesta que dio el modelo
 * de verdad**.
 *
 * ## Que son estas respuestas
 *
 * Son grabadas, no escritas a mano: salieron de correr las diez entradas contra
 * `claude-sonnet-5-5` el 3 de diciembre de 2026, con el mismo filtro que usa la
 * aplicacion. Ese mismo dia, mas tarde, el prompt cambio —la regla de "si no
 * podes determinar el monto, contesta null y nada mas"—, asi que las diez se
 * volvieron a correr para ver si algo se movia: **los diez montos y las diez
 * fechas siguieron saliendo exactos**. Hasta ese dia estuvieron escritas a mano —no
 * habia clave de API— y el Readme lo decia asi. Ahora no hace falta la
 * aclaracion: esto es lo que contesto el modelo.
 *
 * **Lo que prueban:** que la tuberia —filtro, prompt, parseo, validacion,
 * degradacion, regla de confianza— convierte diez respuestas reales en diez
 * borradores correctos, sin red y en milisegundos.
 *
 * **Lo que siguen sin probar:** que el modelo acierte *manana*. Una grabacion es
 * una foto. Lo que mide al modelo es `tests/functional/ingesta_contrato.spec.ts`,
 * que corre a mano con `LLM_TEST=1` contra la API; conviene volver a correrlo
 * cada vez que se toque el prompt o se cambie de modelo.
 *
 * ## Que se encontro al grabarlas
 *
 * Los diez montos y las diez fechas salieron **exactos**. Lo que cambio fueron
 * las descripciones: el modelo escribe "Compra en COTO CICSA" donde la version a
 * mano decia "Supermercado Coto". Por eso lo esperado de cada caso se actualizo
 * a lo grabado: el test fija la tuberia contra una respuesta real, y exigir una
 * redaccion inventada seria fallar cuando el modelo acerto.
 *
 * Dos casos valen por si solos:
 *
 * - **"nota escrita a mano"**: el modelo dedujo 1.245.050 de "12450 con
 *   cincuenta" y se puso confianza `alta`. La regla determinista de ING-4 la
 *   baja a `baja`, porque ese numero no esta escrito en ningun lado. Es
 *   exactamente para lo que existe la regla, y aca se ve contra una respuesta
 *   real y no contra una inventada.
 * - **"con tarjeta enmascarable"**: el modelo nunca vio la tarjeta —el filtro la
 *   reemplazo antes de la llamada— y aun asi extrajo bien el monto.
 *
 * Los datos de las entradas son **generados**: ningun CBU, alias ni nombre de
 * aca pertenece a nadie.
 */

export interface CasoBancario {
  nombre: string
  entrada: string
  /** Lo que contesto el modelo, textual. Se le da al proveedor falso. */
  respuestaDelModelo: string
  esperado: {
    descripcion: string
    monto_cents: number
    fecha: string | null
    pagador: string | null
  }
  /** Clases que el filtro tiene que haber encontrado en la entrada. */
  enmascarado?: ('cbu' | 'tarjeta' | 'alias')[]
  /** Solo donde el caso existe para mostrar la regla de ING-4. */
  confianzaDelMonto?: 'alta' | 'media' | 'baja'
}

export const MENSAJES_BANCARIOS: CasoBancario[] = [
  {
    nombre: 'debito en comercio, formato home banking',
    entrada: 'Consumo con tarjeta de debito en COTO CICSA por $ 15.450,00 el 28/11/2026.',
    respuestaDelModelo:
      '{"descripcion":{"valor":"Compra en COTO CICSA","confianza":"alta"},"monto_cents":{"valor":1545000,"confianza":"alta"},"fecha":{"valor":"2026-11-28","confianza":"alta"},"pagador":null}',
    esperado: {
      descripcion: 'Compra en COTO CICSA',
      monto_cents: 1_545_000,
      fecha: '2026-11-28',
      pagador: null,
    },
    confianzaDelMonto: 'alta',
  },
  {
    nombre: 'transferencia enviada, con CBU en el cuerpo',
    entrada:
      'Transferencia enviada por $ 30.000,00 a GOMEZ LUCIA, CBU 0170099220000067797470, el 29/11/2026.',
    respuestaDelModelo:
      '{"descripcion":{"valor":"Transferencia a Lucía Gomez","confianza":"media"},"monto_cents":{"valor":3000000,"confianza":"alta"},"fecha":{"valor":"2026-11-29","confianza":"alta"},"pagador":null}',
    esperado: {
      descripcion: 'Transferencia a Lucía Gomez',
      monto_cents: 3_000_000,
      fecha: '2026-11-29',
      pagador: null,
    },
    enmascarado: ['cbu'],
  },
  {
    nombre: 'billetera virtual, con alias',
    entrada: 'Pagaste $ 8.750,50 a alias nafta.shell.ruta2 desde tu cuenta. 30/11/2026',
    respuestaDelModelo:
      '{"descripcion":{"valor":"Pago por transferencia","confianza":"baja"},"monto_cents":{"valor":875050,"confianza":"alta"},"fecha":{"valor":"2026-11-30","confianza":"alta"},"pagador":null}',
    esperado: {
      descripcion: 'Pago por transferencia',
      monto_cents: 875_050,
      fecha: '2026-11-30',
      pagador: null,
    },
    enmascarado: ['alias'],
  },
  {
    nombre: 'credito en cuotas, el monto que importa es el total',
    entrada: 'Compra en 3 cuotas de $ 7.000,00. Total $ 21.000,00 en MERPAGO*CABANIA. 01/12/2026',
    respuestaDelModelo:
      '{"descripcion":{"valor":"Cabaña (compra en 3 cuotas)","confianza":"media"},"monto_cents":{"valor":2100000,"confianza":"alta"},"fecha":{"valor":"2026-12-01","confianza":"media"},"pagador":null}',
    esperado: {
      descripcion: 'Cabaña (compra en 3 cuotas)',
      monto_cents: 2_100_000,
      fecha: '2026-12-01',
      pagador: null,
    },
  },
  {
    nombre: 'nota escrita a mano, sin fecha',
    entrada: 'puse yo la nafta de la ida, 12450 con cincuenta',
    respuestaDelModelo:
      '{"descripcion":{"valor":"Nafta de la ida","confianza":"alta"},"monto_cents":{"valor":1245050,"confianza":"alta"},"fecha":null,"pagador":null}',
    esperado: {
      descripcion: 'Nafta de la ida',
      monto_cents: 1_245_050,
      fecha: null,
      pagador: null,
    },
    // El modelo dijo "alta"; la regla de ING-4 la baja porque 1.245.050 no esta
    // escrito en la entrada. Este caso es la razon de ser de esa regla.
    confianzaDelMonto: 'baja',
  },
  {
    nombre: 'con el pagador nombrado',
    entrada: 'Bruno pago el supermercado, $ 32.000,00, el 2026-11-27',
    respuestaDelModelo:
      '{"descripcion":{"valor":"Supermercado","confianza":"alta"},"monto_cents":{"valor":3200000,"confianza":"alta"},"fecha":{"valor":"2026-11-27","confianza":"alta"},"pagador":{"valor":"Bruno","confianza":"alta"}}',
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
    // Grabada con espacios: el modelo a veces formatea el JSON y a veces no.
    // Se guarda como vino, que es el punto de una grabacion.
    respuestaDelModelo:
      '{ "descripcion": { "valor": "ABL", "confianza": "alta" }, "monto_cents": { "valor": 483000, "confianza": "alta" }, "fecha": { "valor": "2026-12-05", "confianza": "media" }, "pagador": null }',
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
    respuestaDelModelo:
      '{"descripcion":{"valor":"Peaje AUSA","confianza":"alta"},"monto_cents":{"valor":220000,"confianza":"alta"},"fecha":{"valor":"2026-11-26","confianza":"alta"},"pagador":null}',
    esperado: {
      descripcion: 'Peaje AUSA',
      monto_cents: 220_000,
      fecha: '2026-11-26',
      pagador: null,
    },
    // Eligio el gasto y no los saldos, que son los numeros mas grandes del texto.
    confianzaDelMonto: 'alta',
  },
  {
    nombre: 'en ingles, como lo manda una plataforma',
    entrada: 'Your payment of ARS 18,900.00 to AIRBNB was successful on Dec 2, 2026.',
    respuestaDelModelo:
      '{ "descripcion": { "valor": "Airbnb", "confianza": "media" }, "monto_cents": { "valor": 1890000, "confianza": "alta" }, "fecha": { "valor": "2026-12-02", "confianza": "alta" }, "pagador": null }',
    esperado: {
      descripcion: 'Airbnb',
      monto_cents: 1_890_000,
      fecha: '2026-12-02',
      pagador: null,
    },
    // La coma es de miles y no decimal: la regla de ING-4 lo entiende igual.
    confianzaDelMonto: 'alta',
  },
  {
    nombre: 'con tarjeta enmascarable y descripcion pobre',
    entrada: 'Pago aprobado 4539148803436467 por $ 5.000,00 en PAGO FACIL',
    respuestaDelModelo:
      '{"descripcion":{"valor":"Pago en Pago Facil","confianza":"baja"},"monto_cents":{"valor":500000,"confianza":"alta"},"fecha":null,"pagador":null}',
    esperado: {
      descripcion: 'Pago en Pago Facil',
      monto_cents: 500_000,
      fecha: null,
      pagador: null,
    },
    enmascarado: ['tarjeta'],
  },
]
