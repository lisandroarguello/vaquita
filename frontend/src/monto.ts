/**
 * Lo que una persona escribe en un campo de monto, convertido a centavos
 * enteros.
 *
 * Es una **reimplementacion deliberada** de `Money.fromDecimalString` del
 * dominio (`backend/app/domain/money.ts`): el frontend es otro paquete y no
 * puede importar el dominio. Lo que se copia son las reglas —y los tests las
 * fijan con los mismos casos— no el codigo.
 *
 * Las tres reglas, que son las del dominio y por los mismos motivos:
 *
 * 1. **No pasa por un float.** Los centavos salen de dos enteros, porque
 *    `0.07 * 100` da 7.000000000000001 y un parser que multiplique pierde o
 *    gana un centavo segun el numero.
 * 2. **No redondea** cuando sobran decimales. Redondear en silencio es la forma
 *    exacta en que se pierde un centavo sin que nadie se entere.
 * 3. **No adivina** cuando el texto es ambiguo. "1.500" son mil quinientos para
 *    quien lo escribe aca y un peso con cincuenta para un parser ingenuo.
 *
 * Y una cuarta, que es solo del frontend: devuelve un resultado en vez de
 * lanzar. Un campo de texto produce entradas invalidas todo el tiempo mientras
 * se escribe; eso no es una excepcion, es el estado normal de un formulario.
 */

/** Forma canonica, ya normalizada: "1234.56", "10". */
const MONTO_VALIDO = /^\d+(\.\d{1,2})?$/
/** Bien formado pero con demasiada precision: "10.5555". */
const DEMASIADOS_DECIMALES = /^\d+\.\d{3,}$/
/** Coma decimal: la coma fija que los puntos son miles. */
const CON_COMA_DECIMAL = /^(\d{1,3}(\.\d{3})+|\d+),\d{1,2}$/
/** Dos grupos de miles o mas: "1.234.567". Ningun decimal tiene dos puntos. */
const MILES_SIN_AMBIGUEDAD = /^\d{1,3}(\.\d{3}){2,}$/
/** Un unico grupo de tres cifras despues de un punto: "1.500", "10.555". */
const AMBIGUO = /^\d{1,3}\.\d{3}$/

export type Parseo = { ok: true; centavos: number } | { ok: false; motivo: string }

export function montoACentavos(entrada: string): Parseo {
  const texto = String(entrada ?? '').trim()

  if (texto === '') return { ok: false, motivo: 'Escribí un monto.' }

  // El signo se rechaza antes que todo lo demas: un gasto negativo no es un
  // gasto, y el mensaje sobre decimales en un texto con menos confunde.
  if (texto.startsWith('-')) return { ok: false, motivo: 'Un gasto no puede ser negativo.' }

  if (AMBIGUO.test(texto)) {
    const comoEntero = texto.replace(/\./g, '')
    return {
      ok: false,
      motivo:
        `"${texto}" es ambiguo: no se sabe si son ${comoEntero} o ${texto} con el punto como ` +
        `separador decimal. Escribilo como ${comoEntero} o como ${texto},00`,
    }
  }

  const normalizado = normalizar(texto)

  if (DEMASIADOS_DECIMALES.test(normalizado)) {
    return {
      ok: false,
      motivo: `"${texto}" tiene mas de dos decimales; un monto se expresa con dos decimales exactos.`,
    }
  }
  if (!MONTO_VALIDO.test(normalizado)) {
    return { ok: false, motivo: `"${texto}" no es un monto valido.` }
  }

  const [enteros = '0', decimales = ''] = normalizado.split('.')
  // Dos enteros y una suma: no hay multiplicacion por 100 de un decimal en
  // ningun punto del camino.
  return { ok: true, centavos: Number(enteros) * 100 + Number(decimales.padEnd(2, '0')) }
}

/**
 * Lleva el formato local a la forma canonica. Solo toca el texto cuando
 * reconoce el formato sin ambiguedad; en cualquier otro caso lo devuelve igual,
 * para que la validacion decida y el mensaje hable del texto que se escribio.
 */
function normalizar(texto: string): string {
  if (CON_COMA_DECIMAL.test(texto)) return texto.replace(/\./g, '').replace(',', '.')
  if (MILES_SIN_AMBIGUEDAD.test(texto)) return texto.replace(/\./g, '')
  return texto
}
