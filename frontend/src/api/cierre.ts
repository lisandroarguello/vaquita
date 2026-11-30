import { pedir } from './cliente'

/**
 * El cierre del grupo: el plan minimo de transferencias (API-6) y el registro
 * de una transferencia hecha (API-7).
 *
 * **Vaquita no mueve plata.** Lo que esta pantalla muestra son instrucciones, y
 * lo que `POST /payments` guarda es la afirmacion de que la plata se movio
 * afuera. De ahi sale todo lo demas: si el registro no es confiable, los saldos
 * tampoco.
 */

export interface Transferencia {
  /** Los ids para operar, los nombres para mostrar. Dos personas del mismo
   * grupo pueden llamarse igual, asi que el `POST` va por id. */
  from_membership_id: string
  to_membership_id: string
  from: string
  to: string
  amount_cents: number
  /** Donde cobra quien recibe. Llega en `null` cuando no lo cargo, y eso **no**
   * oculta la transferencia: la deuda existe igual y el alias es una comodidad,
   * no un requisito para transferir. */
  payout_alias: string | null
}

export interface Plan {
  currency: string
  transfers: Transferencia[]
  transfer_count: number
  /**
   * El plan ingenuo —cada uno con saldo distinto de cero contra un unico
   * intermediario— que es lo que sale de hacerlo a mano. Es contra esto que se
   * compara el minimo, y es el numero que hace visible para que sirvio todo el
   * dominio.
   */
  naive_transfer_count: number
  verified: boolean
}

export interface PagoNuevo {
  from_membership_id: string
  to_membership_id: string
  amount_cents: number
  /**
   * La salida explicita para el pago repetido a proposito: dos pagos identicos
   * son legitimos (la misma persona, el mismo monto, dos deudas distintas). Sin
   * esto, la guarda del 409 los haria imposibles.
   */
  allow_duplicate?: boolean
}

export const claveDeCierre = (id: string) => ['grupo', id, 'cierre'] as const

export function cargarPlan(grupoId: string): Promise<Plan> {
  return pedir<Plan>(`/groups/${grupoId}/settlement`)
}

export function registrarPago(grupoId: string, pago: PagoNuevo): Promise<unknown> {
  return pedir(`/groups/${grupoId}/payments`, { metodo: 'POST', cuerpo: pago })
}
