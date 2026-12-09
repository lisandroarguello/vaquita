/**
 * ING-5 — el reparto que este grupo usa para esta clase de gasto.
 *
 * Codigo puro, como todo `app/domain/`: entra el historial ya leido y sale una
 * propuesta. No sabe de base, de HTTP ni de modelos.
 *
 * **Y no le pregunta a ningun modelo, a proposito.** Una sugerencia de reparto
 * tiene que poder explicarse a quien la recibe —"lo repartiste asi en los
 * ultimos cuatro gastos de nafta"—, porque del otro lado hay gente dividiendo
 * plata. Ademas: se demuestra sin clave de API y se testea sin red.
 *
 * El esquema no tiene categorias, asi que **el "tipo" de gasto lo define la
 * descripcion**: dos gastos son del mismo tipo si comparten alguna palabra que
 * signifique algo. Es grueso, y la alternativa —un clasificador— seria inventar
 * tambien sus errores, que aca se ven como un reparto que nadie pidio.
 */

export interface RepartoPasado {
  descripcion: string
  /** Ids de membresia. Puede venir con repetidos o vacio; esto lo tolera. */
  participantes: string[]
  /** `AAAA-MM-DD`. Solo se usa para desempatar, nunca para filtrar. */
  fecha: string
}

export type BaseDeLaSugerencia = 'descripcion' | 'grupo'

export interface Sugerencia {
  participantes: string[]
  /** De donde salio: de gastos parecidos, o de la costumbre del grupo entero. */
  base: BaseDeLaSugerencia
  /** Cuantos gastos respaldan **este** conjunto. Va a la pantalla tal cual. */
  sobreCuantosGastos: number
}

/**
 * Las palabras vacias que si pasarian el filtro de largo.
 *
 * La lista es corta y no pretende ser el español entero: las de tres letras o
 * menos ya caen por largo, y lo unico que hace falta evitar es que dos
 * descripciones cualesquiera se parezcan por un conector. Si faltara alguna, el
 * sintoma seria una sugerencia demasiado especifica —no una sin sentido—, y se
 * arregla agregandola aca.
 */
const VACIAS = new Set([
  'para',
  'pero',
  'como',
  'esta',
  'este',
  'esto',
  'unos',
  'unas',
  'entre',
  'todos',
  'todas',
  'desde',
  'hasta',
  'sobre',
  'cuando',
  'porque',
])

/**
 * Las palabras de una descripcion que sirven para decidir el tipo de gasto.
 *
 * Normaliza tildes y mayusculas (`Café` y `cafe` son la misma palabra), exige
 * cuatro letras —"pan", "luz" o "sal" se parecerian a demasiadas cosas— y
 * **descarta lo que tenga digitos**: el numero de una descripcion es casi
 * siempre el monto, y dos montos iguales no dicen nada sobre quien participo.
 */
export function palabrasSignificativas(texto: string): string[] {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 4 && !/[0-9]/.test(p) && !VACIAS.has(p))
}

/**
 * La propuesta, o `null` cuando no hay de donde sacarla.
 *
 * `null` es un resultado y no un error: un grupo sin gastos no tiene costumbres
 * todavia, y la pantalla simplemente no ofrece nada. Inventar un reparto ahi
 * seria lo unico peor que no sugerir.
 */
export function sugerirParticipantes(
  descripcion: string,
  historial: RepartoPasado[]
): Sugerencia | null {
  const conParticipantes = historial.filter((g) => g.participantes.length > 0)
  if (conParticipantes.length === 0) return null

  const palabras = new Set(palabrasSignificativas(descripcion))
  const parecidos = conParticipantes.filter((g) =>
    palabrasSignificativas(g.descripcion).some((p) => palabras.has(p))
  )

  /**
   * **Lo especifico le gana a lo frecuente.** Si hay gastos parecidos, la
   * sugerencia sale de esos aunque sean minoria: que el grupo reparta el super
   * entre todos no dice nada sobre como reparte la nafta, y el ticket pide
   * justamente lo segundo. La costumbre del grupo es el ultimo recurso.
   */
  const base: BaseDeLaSugerencia = parecidos.length > 0 ? 'descripcion' : 'grupo'
  return elMasUsado(base === 'descripcion' ? parecidos : conParticipantes, base)
}

/** El conjunto de participantes mas repetido; a igual frecuencia, el mas reciente. */
function elMasUsado(gastos: RepartoPasado[], base: BaseDeLaSugerencia): Sugerencia {
  const porConjunto = new Map<string, { participantes: string[]; veces: number; ultima: string }>()

  for (const g of gastos) {
    // Ordenado y sin repetidos: un reparto es un conjunto, no una lista. Sin
    // esto, [ana, bruno] y [bruno, ana] contarian como dos costumbres distintas
    // y cada una se llevaria la mitad de la evidencia.
    const participantes = [...new Set(g.participantes)].sort()
    const clave = participantes.join('|')
    const previo = porConjunto.get(clave)
    porConjunto.set(clave, {
      participantes,
      veces: (previo?.veces ?? 0) + 1,
      ultima: previo === undefined || g.fecha > previo.ultima ? g.fecha : previo.ultima,
    })
  }

  // El desempate por fecha es lo que hace reproducible la respuesta: sin el,
  // dos conjuntos usados una vez cada uno dependerian del orden de la consulta,
  // y la misma pregunta daria dos respuestas distintas.
  const mejor = [...porConjunto.values()].sort(
    (a, b) => b.veces - a.veces || (a.ultima < b.ultima ? 1 : a.ultima > b.ultima ? -1 : 0)
  )[0]

  return { participantes: mejor.participantes, base, sobreCuantosGastos: mejor.veces }
}
