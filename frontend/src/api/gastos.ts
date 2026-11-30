import { pedir } from './cliente'

/**
 * El alta de gasto (API-4), con los tres modos de division.
 *
 * Las partes comparten la forma y usan campos distintos segun el modo: `equal`
 * solo necesita quien participa, `exact` el monto de cada uno y `percentage` su
 * porcentaje **como texto**. Ese texto no es un descuido: el dominio lo parsea
 * con sus propias reglas, y un `number` ya habria perdido la diferencia entre
 * "33.33" y "33.330000000000004".
 */
export type ModoDeDivision = 'equal' | 'exact' | 'percentage'

export interface Parte {
  membership_id: string
  amount_cents?: number
  percentage?: string
}

export interface GastoNuevo {
  paid_by: string
  amount_cents: number
  description: string
  /** `YYYY-MM-DD`, como texto: convertir a `Date` y volver pasa por el uso
   * horario, y un gasto del 1 de noviembre a la medianoche se guarda el 31 de
   * octubre sin que nadie lo note. */
  incurred_on: string
  split_mode: ModoDeDivision
  shares: Parte[]
}

export function crearGasto(grupoId: string, gasto: GastoNuevo): Promise<unknown> {
  return pedir(`/groups/${grupoId}/expenses`, { metodo: 'POST', cuerpo: gasto })
}
