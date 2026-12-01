import type { BorradorDeGasto } from './esquema_borrador.js'

/**
 * ING-4 — la regla determinista sobre la confianza del monto.
 *
 * El modelo informa su confianza por campo, y encima va esta regla que **no le
 * pregunta**: si el monto no aparece textualmente en la entrada, la confianza
 * baja a `baja`.
 *
 * **Por que no alcanza con la del modelo.** Un modelo pone "alta" en casi todo,
 * incluso cuando dedujo el numero juntando "12450" con "con cincuenta". Y el
 * monto es el unico campo donde equivocarse es equivocarse con dinero. Esta
 * regla es ademas la parte de ING-4 que **se puede testear sin el modelo**, que
 * es lo que un criterio de confianza necesita para no ser decorativo.
 *
 * **Solo baja, nunca sube.** Si el modelo dijo "baja" y el numero esta
 * textualmente, se queda en "baja": el que leyo el texto completo fue el modelo
 * y puede estar viendo una ambiguedad que esta funcion no ve. Subir confianza
 * seria sobreescribir al unico que tuvo todo el contexto.
 */

/**
 * Los centavos que un texto como "15.450,00" **puede** estar queriendo decir.
 *
 * Devuelve varias lecturas a proposito, y el criterio es asimetrico: ante la
 * duda, la regla **no** baja la confianza. Un aviso que salta sobre un monto que
 * estaba bien extraido es el que hace que el usuario aprenda a ignorar los
 * avisos; uno que no salta deja el campo como "alta" y el costo es que una
 * persona no mira algo que estaba bien de todas formas.
 *
 * Las lecturas:
 *
 * - **Todos los separadores son de miles**: `15.450` → 15.450 pesos.
 * - **El ultimo separador es decimal**, si lo siguen una o dos cifras:
 *   `15,45` → 15 pesos con 45.
 *
 * Un numero pelado se lee en pesos y no en centavos (`15450` → $15.450), porque
 * asi lo escribe la gente. La consecuencia buscada: un modelo que devuelva
 * `15450` centavos para ese texto **no** matchea, y la confianza baja. Que es
 * justo lo que uno quiere que se revise.
 */
function centavosPosibles(token: string): number[] {
  const limpio = token.replace(/[^\d.,]/g, '')
  if (limpio === '' || !/\d/.test(limpio)) return []

  const lecturas = new Set<number>()
  const digitos = limpio.replace(/[.,]/g, '')
  if (digitos.length > 15) return [] // fuera del rango seguro: no es un monto

  // Lectura 1: todo separador es de miles.
  lecturas.add(Number(digitos) * 100)

  // Lectura 2: el ultimo separador es el decimal, si lo siguen 1 o 2 cifras.
  const conDecimales = /^(.*)[.,](\d{1,2})$/.exec(limpio)
  if (conDecimales !== null) {
    const entera = conDecimales[1].replace(/[.,]/g, '')
    const decimales = conDecimales[2].padEnd(2, '0')
    if (entera !== '') lecturas.add(Number(entera) * 100 + Number(decimales))
  }

  return [...lecturas].filter((n) => Number.isSafeInteger(n))
}

/**
 * Si el monto esta escrito en el texto.
 *
 * Los candidatos se cortan por lo que **no** es parte de un numero, y las barras
 * y los guiones cuentan como corte: `28/11/2026` no es un monto, y si sus
 * pedazos entraran como candidatos, un modelo que devuelva "2026 pesos" pasaria
 * como textualmente presente.
 */
export function montoAparece(texto: string, cents: number): boolean {
  /**
   * Las fechas se sacan **antes** de buscar numeros, y esto se descubrio con un
   * test fallando, no pensandolo: `28/11/2026` se partia en `28`, `11` y `2026`,
   * y un modelo que devolviera "$2.026" pasaba como textualmente presente sobre
   * un texto donde el unico numero era la fecha. Es exactamente el caso que la
   * regla existe para agarrar.
   *
   * Lo que **no** se saca es un año suelto ("resumen de noviembre 2026"), porque
   * no se distingue de un monto sin ambiguedad. Queda como falso negativo de la
   * regla —es decir, confianza alta donde podria haber bajado—, que es el lado
   * para el que se eligio equivocarse.
   */
  const sinFechas = texto.replace(/\b\d{1,4}[/-]\d{1,2}[/-]\d{2,4}\b/g, ' ')
  const candidatos = sinFechas.match(/\d[\d.,]*/g) ?? []
  return candidatos.some((token) => centavosPosibles(token).includes(cents))
}

/**
 * Devuelve **una copia** del borrador con la confianza del monto ajustada.
 *
 * Copia y no mutacion: el borrador original sigue sirviendo para comparar que
 * cambio la regla, que es lo que se va a querer registrar el dia que haya que
 * medir cuanto corrige al modelo.
 */
export function bajarConfianzaSiElMontoNoEsta(
  borrador: BorradorDeGasto,
  textoDeEntrada: string
): BorradorDeGasto {
  if (montoAparece(textoDeEntrada, borrador.monto_cents.valor)) return { ...borrador }
  return {
    ...borrador,
    monto_cents: { ...borrador.monto_cents, confianza: 'baja' },
  }
}
