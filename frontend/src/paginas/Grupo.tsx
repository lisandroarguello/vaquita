import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { contar } from '../plural'
import { ErrorApi } from '../api/cliente'
import {
  cargarBalances,
  cargarGrupo,
  claveDeBalances,
  claveDeGrupo,
  sumarIntegrante,
} from '../api/grupos'
import type { Balances, DetalleDeGrupo, Integrante, Saldo } from '../api/grupos'
import { montoATexto, saldoEnPalabras } from '../dinero'

/**
 * FE-3 — la vista de un grupo: integrantes, totales y el saldo de cada uno.
 *
 * El signo del saldo se comunica con **palabras**, y la flecha es decorativa
 * (`aria-hidden`). Es el criterio de hecho del ticket, y el motivo es que el
 * color no sobrevive a tres cosas que pasan todo el tiempo: quien no distingue
 * rojo de verde, una captura en escala de grises y un lector de pantalla.
 */
export function Grupo() {
  const { id = '' } = useParams()

  const detalle = useQuery({
    queryKey: claveDeGrupo(id),
    queryFn: () => cargarGrupo(id),
  })
  const balances = useQuery({
    queryKey: claveDeBalances(id),
    queryFn: () => cargarBalances(id),
  })

  if (detalle.isLoading || balances.isLoading) {
    return (
      <main>
        <p role="status" aria-live="polite">
          Cargando el grupo…
        </p>
      </main>
    )
  }

  /**
   * Los dos errores no son el mismo, y esta es la unica rama de la pantalla que
   * depende de eso.
   *
   * Un grupo ajeno, uno inexistente y uno del que te desactivaron devuelven los
   * tres **404**, a proposito: un 403 confirmaria que el grupo existe. Asi que
   * el 404 no es una falla del sistema y no puede decir "algo salio mal" ni
   * ofrecer reintentar, porque reintentar un 404 da 404.
   */
  const error = detalle.error ?? balances.error
  if (error !== null) {
    if (error instanceof ErrorApi && error.esNoDisponible) {
      return (
        <main>
          <p>Este grupo no está disponible.</p>
          <Link to="/">Volver a tus grupos</Link>
        </main>
      )
    }
    return (
      <main>
        <div role="alert">
          <p>No pudimos traer el grupo.</p>
          <button
            type="button"
            onClick={() => {
              void detalle.refetch()
              void balances.refetch()
            }}
          >
            Probar de nuevo
          </button>
        </div>
        <Link to="/">Volver a tus grupos</Link>
      </main>
    )
  }

  if (detalle.data === undefined || balances.data === undefined) return null

  return <Vista detalle={detalle.data} balances={balances.data} />
}

function Vista({ detalle, balances }: { detalle: DetalleDeGrupo; balances: Balances }) {
  const { group, members, totals } = detalle

  return (
    <main>
      <Link to="/">Volver a tus grupos</Link>
      <h2>{group.name}</h2>
      {group.status === 'closed' && <p>Este grupo está cerrado.</p>}
      {/* Un grupo cerrado no acepta gastos: el backend responde 409, y ofrecer
          el formulario seria ofrecer un error. */}
      {/* Las acciones de la pantalla, juntas y en una fila. El `nav` no es
          decoracion: agrupa, les da un nombre accesible y es lo que permite
          que los estilos las traten como acciones y no como tres enlaces
          sueltos en medio del texto. */}
      <nav aria-label="Acciones del grupo">
        {group.status !== 'closed' && (
          <Link to={`/grupos/${group.id}/gastos/nuevo`}>Cargar un gasto</Link>
        )}
        {/* La lectura de un mensaje se ofrece al lado de la carga manual y no en
            su lugar: si el modelo no esta disponible —o no entiende el mensaje—,
            el camino de siempre tiene que estar a la vista igual. */}
        {group.status !== 'closed' && (
          <Link to={`/grupos/${group.id}/gastos/desde-texto`}>
            Pegar un mensaje o una foto
          </Link>
        )}
        {/* El cierre se ofrece tambien en un grupo cerrado: ahi el plan es el
            historial de como quedo. */}
        <Link to={`/grupos/${group.id}/cierre`}>Ver cómo cierra</Link>
      </nav>

      <section role="group" aria-label="Totales del grupo">
        <p>{contar(totals.expense_count, 'gasto', 'gastos')}</p>
        <p>{montoATexto(totals.expense_total_cents, group.currency)} gastados</p>
        <p>{contar(totals.payment_count, 'pago registrado', 'pagos registrados')}</p>
      </section>

      <h3>Saldos</h3>
      {balances.sums_to_zero ? (
        <ul>
          {balances.balances.map((saldo) => (
            <FilaDeSaldo
              key={saldo.membership_id}
              saldo={saldo}
              moneda={balances.currency}
              esPropio={saldo.membership_id === balances.my_membership_id}
            />
          ))}
        </ul>
      ) : (
        /**
         * `sums_to_zero: false` es la invariante de DOM-4 rota: en el grupo
         * falta o sobra plata. No se muestra **ningun** saldo, ni con la
         * advertencia al lado: un numero en pantalla se copia igual a una
         * transferencia de verdad, y el aviso que lo acompaña no viaja con el.
         */
        <div role="alert">
          <p>
            Los saldos de este grupo no cierran: no suman cero. No los mostramos para que nadie
            transfiera un monto equivocado.
          </p>
          <p>Revisá los gastos del grupo, porque falta o sobra plata en alguno.</p>
        </div>
      )}

      <section role="group" aria-label="Integrantes">
        <h3>Integrantes</h3>
        {members.map((integrante) => (
          <FilaDeIntegrante key={integrante.id} integrante={integrante} />
        ))}
        {/* Solo al administrador: el backend contesta 403 a los demas, y
            ofrecer el formulario seria ofrecer un error. */}
        {group.my_role === 'admin' && <AltaDeIntegrante grupoId={group.id} />}
      </section>
    </main>
  )
}

/**
 * Sumar un integrante por mail (FE-9).
 *
 * Existe porque sin esto un grupo nuevo se queda con **una sola persona**: el
 * endpoint estaba desde API-2 y no tenia pantalla, asi que el recorrido por
 * navegador no llegaba nunca a tener saldos cruzados ni plan de cierre.
 *
 * Los errores de este endpoint no son intercambiables, y el que mas importa es
 * el `404`: aca significa "ese mail no tiene cuenta", no "este grupo no esta
 * disponible", que es lo que significa en el resto de la aplicacion. Tratarlo
 * como el otro saca de la pantalla a alguien que solo escribio un mail mal.
 */
function AltaDeIntegrante({ grupoId }: { grupoId: string }) {
  const clienteDeQuery = useQueryClient()
  const [mail, setMail] = useState('')

  const alta = useMutation({
    mutationFn: (email: string) => sumarIntegrante(grupoId, email),
    onSuccess: async () => {
      // El campo se limpia **solo en el exito**: si el alta fallo, el mail
      // escrito es justo lo que hay que corregir.
      setMail('')
      /**
       * `claveDeGrupo` es prefijo de la de los saldos, y TanStack invalida por
       * prefijo: con una invalidacion se vuelven a pedir las dos consultas de
       * la pantalla, que es lo que corresponde — alguien nuevo entra en la
       * lista de integrantes **y** en la de saldos, con cero.
       */
      await clienteDeQuery.invalidateQueries({ queryKey: claveDeGrupo(grupoId) })
    },
  })

  const error = alta.error instanceof ErrorApi ? alta.error : null
  // El error del campo es el que viene con `field: "email"`: el mail sin cuenta
  // y el "ya esta en el grupo". Un 403 o un 500 no son del campo.
  const enElCampo = error?.mensajeDe('email') ?? null
  const suelto = error !== null && enElCampo === null ? error.errores.map((e) => e.message).join(' ') : null

  return (
    <form
      onSubmit={(evento) => {
        evento.preventDefault()
        /**
         * El `trim()` es **redundante hoy y queda a proposito**, medido: un
         * `input type="email"` ya recorta los espacios de los extremos por el
         * algoritmo de sanitizacion del valor del estandar, asi que un mutante
         * que lo saque no rompe ningun test. Lo que lo justifica es el dia que
         * este input pase a `type="text"` —por un placeholder, por un estilo—:
         * ahi los espacios llegan enteros y el backend rechaza el mail por la
         * forma, con un mensaje que no dice que sobraba un espacio.
         */
        const limpio = mail.trim()
        // Un mail vacio no se manda: el pedido seria un 400 seguro, y el
        // validador del backend no tiene nada mejor que decir que esto.
        if (limpio === '') return
        alta.mutate(limpio)
      }}
    >
      <label htmlFor="mail-nuevo-integrante">Mail de quien se suma</label>
      <input
        id="mail-nuevo-integrante"
        type="email"
        value={mail}
        aria-invalid={enElCampo !== null}
        onChange={(evento) => setMail(evento.target.value)}
      />
      {/* El `aria-label` es fijo y el texto visible cambia: un control que se
          renombra mientras actua deja de ser el mismo control para quien lo
          navega por teclado o con un lector de pantalla. */}
      <button type="submit" aria-label="Sumar al grupo" disabled={alta.isPending}>
        {alta.isPending ? 'Sumando…' : 'Sumar al grupo'}
      </button>
      {enElCampo !== null && <p>{enElCampo}</p>}
      {suelto !== null && <p role="alert">{suelto}</p>}
      {alta.error !== null && error === null && (
        <p role="alert">No pudimos sumar a esa persona. Probá de nuevo en un momento.</p>
      )}
    </form>
  )
}

function FilaDeSaldo({
  saldo,
  moneda,
  esPropio,
}: {
  saldo: Saldo
  moneda: string
  esPropio: boolean
}) {
  const signo = saldoEnPalabras(saldo.balance_cents)
  const flecha = signo.tono === 'acreedor' ? '↑' : signo.tono === 'deudor' ? '↓' : '=';

  return (
    <li aria-label={saldo.display_name} data-tono={signo.tono}>
      <span>
        {saldo.display_name}
        {esPropio && ' (vos)'}
      </span>
      {/* Decorativa: ayuda a leer de un vistazo y no es la fuente del signo.
          Un lector de pantalla que anunciara "flecha arriba doce mil" no diria
          si le deben o debe. */}
      <span data-flecha aria-hidden="true">
        {flecha}
      </span>
      <span>
        {signo.texto}
        {signo.tono !== 'saldado' && ` ${montoATexto(saldo.balance_cents, moneda)}`}
      </span>
    </li>
  )
}

function FilaDeIntegrante({ integrante }: { integrante: Integrante }) {
  return (
    <p>
      {integrante.display_name} — {integrante.role === 'admin' ? 'administra' : 'integrante'}
      {/* El alias es a donde se transfiere: es el dato operativo del cierre, y
          sin el una instruccion de pago no se puede ejecutar. */}
      {integrante.payout_alias !== null && ` — cobra en ${integrante.payout_alias}`}
      {!integrante.active && ' — ya no participa'}
    </p>
  )
}
