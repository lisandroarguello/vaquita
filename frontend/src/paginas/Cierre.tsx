import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { contar } from '../plural'
import { ErrorApi, pedir } from '../api/cliente'
import { cargarGrupo, claveDeGrupo } from '../api/grupos'
import { cargarPlan, claveDeCierre, registrarPago } from '../api/cierre'
import type { Plan, Transferencia } from '../api/cierre'
import { montoATexto } from '../dinero'

/**
 * FE-6 — la pantalla de cierre.
 *
 * Es donde se ve para que sirvio el dominio: el plan minimo al lado del numero
 * de transferencias que haria alguien a mano. "2 transferencias" no dice nada;
 * "2 en vez de 4" dice que el grupo se cierra con dos viajes al banco menos.
 *
 * Y es la pantalla con mas riesgo de la aplicacion, porque lo que muestra se
 * copia a una transferencia de verdad. De ahi las tres reglas:
 *
 * - **El plan se muestra entero o no se muestra.** Nunca una transferencia
 *   mientras el resto carga, ni un plan que el backend no pudo verificar.
 * - **Un pago no se registra dos veces.** El boton se bloquea mientras el
 *   pedido viaja, y el 409 del backend se muestra pidiendo una confirmacion
 *   aparte; nunca se reintenta solo con `allow_duplicate`.
 * - **Una transferencia sin alias se muestra igual.** Ocultarla esconderia una
 *   deuda que existe.
 */
export function Cierre() {
  const { id = '' } = useParams()

  const detalle = useQuery({ queryKey: claveDeGrupo(id), queryFn: () => cargarGrupo(id) })
  const cierre = useQuery({ queryKey: claveDeCierre(id), queryFn: () => cargarPlan(id) })

  if (detalle.isLoading || cierre.isLoading) {
    return (
      <main>
        <p role="status" aria-live="polite">
          Calculando cómo cierra el grupo…
        </p>
      </main>
    )
  }

  const error = detalle.error ?? cierre.error

  if (error !== null) {
    /**
     * El 404 no es una falla: un grupo ajeno, uno inexistente y uno del que te
     * desactivaron contestan los tres 404 a proposito, porque un 403
     * confirmaria que el grupo existe. Reintentar un 404 da 404.
     */
    const noDisponible = error instanceof ErrorApi && error.esNoDisponible
    return (
      <main>
        {noDisponible ? (
          <p>Este grupo no está disponible.</p>
        ) : (
          <>
            {/* Un plan que no cierra llega como 500 con el detalle: se muestra
                el detalle y **ninguna** transferencia. */}
            <p role="alert">
              {error instanceof ErrorApi
                ? error.errores.map((e) => e.message).join(' ')
                : 'No pudimos calcular el cierre.'}
            </p>
            <button
              type="button"
              onClick={() => {
                void detalle.refetch()
                void cierre.refetch()
              }}
            >
              Probar de nuevo
            </button>
          </>
        )}
        <Link to={`/grupos/${id}`}>Volver al grupo</Link>
      </main>
    )
  }

  if (detalle.data === undefined || cierre.data === undefined) return null

  return (
    <Vista
      grupoId={id}
      plan={cierre.data}
      nombre={detalle.data.group.name}
      cerrado={detalle.data.group.status === 'closed'}
      miMembresia={detalle.data.group.my_membership_id}
    />
  )
}

function Vista({
  grupoId,
  plan,
  nombre,
  cerrado,
  miMembresia,
}: {
  grupoId: string
  plan: Plan
  nombre: string
  cerrado: boolean
  miMembresia: string
}) {
  const ahorradas = plan.naive_transfer_count - plan.transfer_count

  return (
    <main>
      <Link to={`/grupos/${grupoId}`}>Volver al grupo</Link>
      <h2>Cómo cierra {nombre}</h2>
      {cerrado && <p>Este grupo está cerrado: queda como historial.</p>}

      {plan.transfers.length === 0 ? (
        <p>No hay nada que transferir: el grupo ya está saldado.</p>
      ) : (
        <>
          {/* El numero solo no dice nada; la comparacion si. */}
          <p role="status" aria-label="Transferencias del plan" aria-live="polite">
            {contar(plan.transfer_count, 'transferencia', 'transferencias')} en vez de{' '}
            {plan.naive_transfer_count}
            {ahorradas > 0 && `: ${ahorradas} menos que haciéndolo a mano`}
          </p>

          <ul>
            {plan.transfers.map((transferencia) => (
              <Fila
                key={`${transferencia.from_membership_id}-${transferencia.to_membership_id}`}
                grupoId={grupoId}
                transferencia={transferencia}
                moneda={plan.currency}
                cerrado={cerrado}
                esMiCobro={transferencia.to_membership_id === miMembresia}
              />
            ))}
          </ul>
        </>
      )}
    </main>
  )
}

function Fila({
  grupoId,
  transferencia,
  moneda,
  cerrado,
  esMiCobro,
}: {
  grupoId: string
  transferencia: Transferencia
  moneda: string
  cerrado: boolean
  esMiCobro: boolean
}) {
  const clienteDeQuery = useQueryClient()
  const [repetido, setRepetido] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const pago = useMutation({
    mutationFn: (permitirRepetido: boolean) =>
      registrarPago(grupoId, {
        from_membership_id: transferencia.from_membership_id,
        to_membership_id: transferencia.to_membership_id,
        amount_cents: transferencia.amount_cents,
        ...(permitirRepetido ? { allow_duplicate: true } : {}),
      }),
    onSuccess: async () => {
      setRepetido(null)
      setAviso(null)
      /**
       * Un pago cambia el plan entero —una transferencia puede desaparecer o
       * cambiar de monto—, los saldos y los totales del grupo. Dejar el plan
       * viejo en pantalla es dejar instrucciones que ya no valen.
       *
       * Alcanza con **una** invalidacion, y esto esta medido: `claveDeGrupo` es
       * `['grupo', id]`, que es prefijo de `['grupo', id, 'cierre']` y de
       * `['grupo', id, 'balances']`, y TanStack Query invalida por prefijo.
       * Invalidar las tres a mano no hacia nada extra, y un mutante que borrara
       * dos de las tres lineas no rompia ningun test: parecia cobertura y era
       * repeticion.
       */
      await clienteDeQuery.invalidateQueries({ queryKey: claveDeGrupo(grupoId) })
    },
    onError: (error) => {
      if (error instanceof ErrorApi && error.errores.some((e) => e.rule === 'duplicate_payment')) {
        // El unico error que ofrece repetir. Los demas no mejoran insistiendo.
        setRepetido(error.errores.map((e) => e.message).join(' '))
        setAviso(null)
        return
      }
      setRepetido(null)
      setAviso(
        error instanceof ErrorApi
          ? error.errores.map((e) => e.message).join(' ')
          : 'No pudimos registrar el pago. Probá de nuevo en un momento.'
      )
    },
  })

  return (
    <li aria-label={`${transferencia.from} le paga a ${transferencia.to}`}>
      <p>
        <strong>{transferencia.from}</strong> le paga a <strong>{transferencia.to}</strong>{' '}
        {montoATexto(transferencia.amount_cents, moneda)}
      </p>

      {transferencia.payout_alias !== null ? (
        <Alias alias={transferencia.payout_alias} de={transferencia.to} />
      ) : esMiCobro ? (
        <CargarMiAlias grupoId={grupoId} membresiaId={transferencia.to_membership_id} />
      ) : (
        // Se muestra igual: la deuda existe, y el alias se puede preguntar.
        <p>{transferencia.to} todavía no cargó dónde cobrar.</p>
      )}

      {!cerrado && (
        <button type="button" disabled={pago.isPending} onClick={() => pago.mutate(false)}>
          {pago.isPending ? 'Registrando…' : 'Ya transferí'}
        </button>
      )}

      {repetido !== null && (
        <>
          <p role="alert">{repetido}</p>
          <button type="button" disabled={pago.isPending} onClick={() => pago.mutate(true)}>
            Es otro pago, registrarlo igual
          </button>
        </>
      )}
      {aviso !== null && <p role="alert">{aviso}</p>}
    </li>
  )
}

/**
 * El alias, con un boton para copiarlo.
 *
 * Un alias se transcribe a mano a una app de banco, y una letra de menos manda
 * la plata a otra persona (o a ningun lado, que es el caso bueno).
 */
function Alias({ alias, de }: { alias: string; de: string }) {
  const [copiado, setCopiado] = useState(false)

  return (
    <p>
      <span>Cobra en {alias}</span>{' '}
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(alias)
          setCopiado(true)
        }}
      >
        Copiar el alias de {de}
      </button>
      {/* Confirmar que se copio, porque copiar no se ve. */}
      {copiado && <span role="status">Copiado</span>}
    </p>
  )
}

/**
 * Cargar el alias propio, ahi mismo.
 *
 * El backend no pide ser administrador para el alias propio, a proposito: es
 * donde a esa persona le entra la plata, y obligarla a pedirselo a un
 * administrador termina en un plan con `payout_alias: null`, que es una
 * instruccion de pago que no se puede ejecutar. Esta es la pantalla donde se
 * nota que falta, asi que es la pantalla donde se puede resolver.
 */
function CargarMiAlias({ grupoId, membresiaId }: { grupoId: string; membresiaId: string }) {
  const clienteDeQuery = useQueryClient()
  const [alias, setAlias] = useState('')
  const campo = `alias-${membresiaId}`

  const guardar = useMutation({
    mutationFn: (valor: string) =>
      pedir(`/groups/${grupoId}/members/${membresiaId}`, {
        metodo: 'PATCH',
        cuerpo: { payout_alias: valor },
      }),
    onSuccess: async () => {
      await Promise.all([
        clienteDeQuery.invalidateQueries({ queryKey: claveDeGrupo(grupoId) }),
      ])
    },
  })

  return (
    <p>
      <label htmlFor={campo}>Dónde cobrás</label>{' '}
      <input
        id={campo}
        value={alias}
        placeholder="tu.alias"
        onChange={(evento) => setAlias(evento.target.value)}
      />{' '}
      <button
        type="button"
        disabled={guardar.isPending || alias.trim() === ''}
        onClick={() => guardar.mutate(alias.trim())}
      >
        Guardar mi alias
      </button>
      {guardar.error !== null && (
        <span role="alert">
          {guardar.error instanceof ErrorApi
            ? guardar.error.errores.map((e) => e.message).join(' ')
            : 'No pudimos guardar el alias.'}
        </span>
      )}
    </p>
  )
}
