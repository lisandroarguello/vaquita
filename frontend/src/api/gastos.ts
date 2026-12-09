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

/**
 * ING-5 — el reparto que este grupo ya usa para esta clase de gasto.
 *
 * Determinista del lado del backend: no hay modelo de por medio, asi que esto
 * contesta igual sin clave de API y la pantalla puede **explicar** la
 * sugerencia —"lo repartiste asi en 3 gastos"— en vez de pedir fe.
 *
 * `null` no es un error: un grupo sin gastos no tiene costumbres y la pantalla
 * simplemente no ofrece nada.
 */
export type BaseDeLaSugerencia = 'descripcion' | 'grupo'

export interface SugerenciaDeReparto {
  participantes: { membership_id: string; display_name: string }[]
  base: BaseDeLaSugerencia
  sobre_cuantos_gastos: number
}

export function claveDeSugerencia(grupoId: string, descripcion: string) {
  return ['sugerencia', grupoId, descripcion] as const
}

export function cargarSugerencia(
  grupoId: string,
  descripcion: string
): Promise<{ sugerencia: SugerenciaDeReparto | null }> {
  // Sin descripcion no se manda el parametro: el backend contesta la costumbre
  // del grupo, y un `?descripcion=` vacio diria lo mismo con una url mas fea.
  const cola = descripcion.trim() === '' ? '' : `?descripcion=${encodeURIComponent(descripcion)}`
  return pedir(`/groups/${grupoId}/expenses/suggestion${cola}`)
}
