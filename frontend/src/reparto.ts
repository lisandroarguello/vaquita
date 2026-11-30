/**
 * La cuenta en vivo del formulario de gasto (FE-4).
 *
 * Existe como modulo propio y no como un par de funciones adentro del
 * componente porque es **la unica logica de verdad** del formulario: lo demas
 * son campos y estados. Separada se puede probar con una tabla de casos, y es
 * donde viven los dos errores que mas cuestan —un centavo perdido y un
 * porcentaje mal leido.
 *
 * Todo en enteros, igual que el dominio: montos en **centavos** y porcentajes
 * en **centesimas de punto** (`"33.33"` son 3333). Un formulario que sumara
 * floats para avisar "faltan $0,00" cuando en realidad falta un centavo seria
 * peor que no avisar nada.
 */

export type Diferencia =
  | { estado: 'cierra'; centavos: 0 }
  | { estado: 'faltan'; centavos: number }
  | { estado: 'sobran'; centavos: number }

/**
 * Cuanto falta o sobra para que las partes sumen el total.
 *
 * Un campo vacio (`null`) cuenta como cero y **no** como invalido: mientras se
 * escribe, la mitad de los campos estan vacios, y el aviso tiene que seguir
 * diciendo cuanto falta en vez de apagarse justo cuando mas sirve.
 */
export function diferenciaExacta(totalCentavos: number, partes: (number | null)[]): Diferencia {
  const suma = partes.reduce<number>((acc, parte) => acc + (parte ?? 0), 0)
  const diferencia = totalCentavos - suma

  if (diferencia === 0) return { estado: 'cierra', centavos: 0 }
  if (diferencia > 0) return { estado: 'faltan', centavos: diferencia }
  return { estado: 'sobran', centavos: -diferencia }
}

export type ParseoDePorcentaje =
  | { ok: true; centesimas: number }
  | { ok: false; motivo: string }

/** Cien puntos, en centesimas. */
export const CIEN = 10000

/**
 * El porcentaje tiene **su propio parser**, y no se reusa el de montos.
 *
 * Es la leccion de DOM-3 en el backend: al reusar el parser de montos para
 * porcentajes se hereda una regla ajena, la de la ambiguedad de los miles. En
 * un monto "1.500" podria ser mil quinientos; en un porcentaje no, porque un
 * porcentaje no llega a mil y no tiene separador de miles. Ahi el unico
 * problema de "1.500" es que le sobra un decimal, y el mensaje dice eso.
 */
export function porcentajeACentesimas(entrada: string): ParseoDePorcentaje {
  const texto = String(entrada ?? '')
    .trim()
    .replace(',', '.')

  if (texto === '') return { ok: false, motivo: 'Escribí un porcentaje.' }

  if (/^\d+\.\d{3,}$/.test(texto)) {
    return {
      ok: false,
      motivo: `"${entrada}" tiene mas de dos decimales; un porcentaje se expresa con dos.`,
    }
  }
  if (!/^\d+(\.\d{1,2})?$/.test(texto)) {
    return { ok: false, motivo: `"${entrada}" no es un porcentaje valido.` }
  }

  const [enteros = '0', decimales = ''] = texto.split('.')
  const centesimas = Number(enteros) * 100 + Number(decimales.padEnd(2, '0'))

  // Mas de 100 no es un porcentaje de un reparto: no hay forma de que la suma
  // cierre y avisarlo en el renglon es mas util que en el total.
  if (centesimas > CIEN) return { ok: false, motivo: 'Un porcentaje no puede pasar de 100.' }

  return { ok: true, centesimas }
}

export type DiferenciaPorcentual =
  | { estado: 'cierra'; centesimas: 0 }
  | { estado: 'faltan'; centesimas: number }
  | { estado: 'sobran'; centesimas: number }
  /**
   * Un renglon que no se puede leer **no se trata como cero**: diria "faltan 50
   * puntos" cuando el problema es que ese renglon esta mal escrito, y la persona
   * iria a corregir los otros. El indice es para marcar el renglon que falla,
   * que es lo mismo que hace el 422 del backend con `shares[1].percentage`.
   */
  | { estado: 'invalido'; indice: number; motivo: string }

export function diferenciaPorcentual(textos: string[]): DiferenciaPorcentual {
  let suma = 0

  for (const [indice, texto] of textos.entries()) {
    // Vacio todavia no es un error: es un renglon que falta completar.
    if (texto.trim() === '') continue

    const parseo = porcentajeACentesimas(texto)
    if (!parseo.ok) return { estado: 'invalido', indice, motivo: parseo.motivo }
    suma += parseo.centesimas
  }

  if (suma === CIEN) return { estado: 'cierra', centesimas: 0 }
  if (suma < CIEN) return { estado: 'faltan', centesimas: CIEN - suma }
  return { estado: 'sobran', centesimas: suma - CIEN }
}
