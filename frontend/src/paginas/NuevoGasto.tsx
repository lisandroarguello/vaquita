import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ErrorApi } from '../api/cliente'
import { cargarGrupo, claveDeBalances, claveDeGrupo } from '../api/grupos'
import type { Integrante } from '../api/grupos'
import { cargarSugerencia, claveDeSugerencia, crearGasto } from '../api/gastos'
import type { ModoDeDivision, Parte } from '../api/gastos'
import { montoATexto } from '../dinero'
import { montoACentavos } from '../monto'
import { diferenciaExacta, diferenciaPorcentual } from '../reparto'
import type { GastoSugerido } from './BorradorDesdeTexto'

/**
 * FE-4 — cargar un gasto, con los tres modos de division.
 *
 * Lo que decide la forma de esta pantalla es una sola frase del Readme: "faltan
 * $120,00" se arregla solo; "los montos no suman" manda a rehacer la cuenta a
 * mano. De ahi salen las dos reglas que sigue todo lo demas:
 *
 * - la cuenta se muestra **en vivo**, mientras se escribe, y dice el monto;
 * - cada error se muestra **donde esta el problema**: el del monto en el monto,
 *   el de un renglon en su renglon, y el del conjunto en el bloque del reparto.
 *
 * El 422 del backend trae el `field` apuntando al renglon (`shares[1].percentage`)
 * justamente para que esto sea posible, y seria una pena aplanarlo a un cartel
 * al pie.
 */
export function NuevoGasto() {
  const { id = '' } = useParams()
  const navegar = useNavigate()
  const clienteDeQuery = useQueryClient()

  const detalle = useQuery({ queryKey: claveDeGrupo(id), queryFn: () => cargarGrupo(id) })

  /**
   * Solo los integrantes activos.
   *
   * Un inactivo en el reparto es un 422 del backend ("alguien que no es
   * integrante activo"), asi que ofrecerlo es ofrecer un error. Sus gastos
   * viejos siguen en el historial: lo que no se puede es sumarlo a uno nuevo.
   */
  const activos = useMemo(
    () => (detalle.data?.members ?? []).filter((i: Integrante) => i.active),
    [detalle.data]
  )

  const moneda = detalle.data?.group.currency ?? 'ARS'

  /**
   * Lo que FE-5 leyo de un mensaje pegado, si se vino de ahi.
   *
   * Llega por el estado de la ruta y no por la query string: son datos de la
   * persona —cuanto gasto y en que— y la barra de direcciones se comparte, se
   * guarda en el historial y se pega en un chat sin pensarlo.
   *
   * Es solo el valor inicial: desde aca se edita como cualquier otro gasto. La
   * revision de lo dudoso ya paso en la pantalla anterior, que es donde el
   * ticket la pide.
   */
  const sugerido = (useLocation().state as { sugerido?: GastoSugerido } | null)?.sugerido

  const [descripcion, setDescripcion] = useState(sugerido?.descripcion ?? '')
  const [montoTexto, setMontoTexto] = useState(sugerido?.montoTexto ?? '')
  const [fecha, setFecha] = useState(sugerido?.fecha ?? hoy)
  const [pagador, setPagador] = useState('')
  const [modo, setModo] = useState<ModoDeDivision>('equal')
  /** Quien participa, en modo `equal`. Vacio = todos los activos. */
  const [afuera, setAfuera] = useState<Set<string>>(new Set())
  const [montos, setMontos] = useState<Record<string, string>>({})
  const [porcentajes, setPorcentajes] = useState<Record<string, string>>({})

  /**
   * ING-5 — la descripcion sobre la que se consulto la costumbre del grupo.
   *
   * Se actualiza **al salir del campo** y no en cada tecla: una consulta por
   * letra son veinte pedidos para una respuesta que solo cambia cuando la frase
   * esta entera. Y al salir, y no con un temporizador, porque "cuando termine
   * de escribir" es una adivinanza y "cuando se fue del campo" es un hecho.
   */
  const [descripcionConsultada, setDescripcionConsultada] = useState(sugerido?.descripcion ?? '')

  const sugerencia = useQuery({
    queryKey: claveDeSugerencia(id, descripcionConsultada),
    queryFn: () => cargarSugerencia(id, descripcionConsultada),
  })

  /**
   * Solo en `equal`. El historial dice **quienes** participaron, no cuanto puso
   * cada uno: en modo exacto o por porcentajes un conjunto de participantes no
   * completa nada y dejaria la cuenta sin cerrar. Una sugerencia que aparece
   * donde no puede ayudar es ruido, y el ruido se aprende a ignorar.
   */
  const ofrecida =
    modo === 'equal' && (sugerencia.data?.sugerencia ?? null) !== null
      ? sugerencia.data!.sugerencia!
      : null

  function usarLaSugerencia() {
    if (ofrecida === null) return
    const adentro = new Set(ofrecida.participantes.map((p) => p.membership_id))
    setAfuera(new Set(activos.filter((i) => !adentro.has(i.id)).map((i) => i.id)))
  }

  const [errorDe, setErrorDe] = useState<Record<string, string>>({})
  const [errorDeRenglon, setErrorDeRenglon] = useState<{ id: string; motivo: string } | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  // El pagador por omision es quien carga: lo mas probable es que cargue el
  // gasto quien lo pago. Es una vaquita, no una rendicion de cuentas.
  const pagadorElegido = pagador === '' ? (detalle.data?.group.my_membership_id ?? '') : pagador

  const montoParseado = montoACentavos(montoTexto)
  const totalCentavos = montoParseado.ok ? montoParseado.centavos : 0

  const participan = activos.filter((i) => !afuera.has(i.id))

  const diferencia = useMemo(() => {
    if (modo === 'exact') {
      return diferenciaExacta(
        totalCentavos,
        activos.map((i) => {
          const texto = montos[i.id] ?? ''
          if (texto.trim() === '') return null
          const p = montoACentavos(texto)
          return p.ok ? p.centavos : null
        })
      )
    }
    if (modo === 'percentage') {
      return diferenciaPorcentual(activos.map((i) => porcentajes[i.id] ?? ''))
    }
    return null
  }, [modo, totalCentavos, activos, montos, porcentajes])

  /** El renglon que la cuenta en vivo señala, si hay uno. */
  const renglonInvalido =
    diferencia !== null && 'estado' in diferencia && diferencia.estado === 'invalido'
      ? { id: activos[diferencia.indice]?.id ?? '', motivo: diferencia.motivo }
      : null

  const cierra =
    modo === 'equal' ||
    (diferencia !== null && 'estado' in diferencia && diferencia.estado === 'cierra')

  const alta = useMutation({
    mutationFn: (gasto: Parameters<typeof crearGasto>[1]) => crearGasto(id, gasto),
    onSuccess: async () => {
      /**
       * Las dos claves, y no solo la del grupo: el gasto nuevo cambia **los
       * saldos**, que es el numero que la persona acaba de mover.
       *
       * Medido: hoy sacar la invalidacion de los saldos no rompe ningun test, y
       * no es un hueco de cobertura. Con el `staleTime` por omision (0, tanto en
       * `main.tsx` como en los tests) la pantalla del grupo vuelve a pedir los
       * saldos al montarse, asi que el efecto se consigue igual. Queda escrita
       * porque esa equivalencia depende de una configuracion que no esta aca: el
       * dia que alguien ponga un `staleTime` para no repetir pedidos, el numero
       * que la persona acaba de mover seria justo el que no se actualiza.
       */
      await Promise.all([
        clienteDeQuery.invalidateQueries({ queryKey: claveDeGrupo(id) }),
        clienteDeQuery.invalidateQueries({ queryKey: claveDeBalances(id) }),
      ])
      navegar(`/grupos/${id}`)
    },
    onError: (e, gasto) => repartirElError(e, gasto.shares),
  })

  /**
   * Pone cada error del backend donde esta el problema.
   *
   * `shares[1].percentage` apunta al **segundo renglon de la lista que mando
   * este formulario**, no al segundo integrante del grupo: en modo `equal` esa
   * lista puede tener menos gente. Por eso el indice se resuelve contra las
   * partes que se enviaron.
   */
  function repartirElError(error: unknown, partesEnviadas: Parte[]) {
    if (!(error instanceof ErrorApi)) {
      setAviso('No pudimos cargar el gasto. Probá de nuevo en un momento.')
      return
    }

    const nuevos: Record<string, string> = {}
    let quedaAlgoSinLugar = false

    for (const e of error.errores) {
      const renglon = /^shares\[(\d+)\]\.(\w+)$/.exec(e.field ?? '')
      if (renglon !== null) {
        const indice = Number(renglon[1])
        const id = partesEnviadas[indice]?.membership_id
        if (id !== undefined) {
          setErrorDeRenglon({ id, motivo: e.message })
          continue
        }
      }
      if (e.field === 'amount_cents' || e.field === 'description' || e.field === 'paid_by') {
        nuevos[e.field] = e.message
        continue
      }
      quedaAlgoSinLugar = true
    }

    setErrorDe(nuevos)
    // Lo que no se pudo ubicar en un campo se muestra tal cual y **no** se
    // reescribe: el mensaje del backend dice cuanto falta, y una version propia
    // pierde el monto, que es justo lo que se arregla solo.
    if (quedaAlgoSinLugar) setAviso(error.errores.map((e) => e.message).join(' '))
  }

  function enviar(evento: React.FormEvent) {
    evento.preventDefault()
    setErrorDe({})
    setErrorDeRenglon(null)
    setAviso(null)

    const errores: Record<string, string> = {}
    if (descripcion.trim() === '') errores.description = 'Contá qué se gastó.'
    if (!montoParseado.ok) errores.amount_cents = montoParseado.motivo

    if (Object.keys(errores).length > 0) {
      setErrorDe(errores)
      setAviso(Object.values(errores).join(' '))
      return
    }

    let shares: Parte[]
    if (modo === 'equal') {
      if (participan.length === 0) {
        setAviso('Elegí al menos una persona para repartir el gasto.')
        return
      }
      shares = participan.map((i) => ({ membership_id: i.id }))
    } else if (modo === 'exact') {
      shares = activos
        .filter((i) => (montos[i.id] ?? '').trim() !== '')
        .map((i) => {
          const p = montoACentavos(montos[i.id] ?? '')
          return { membership_id: i.id, amount_cents: p.ok ? p.centavos : 0 }
        })
    } else {
      shares = activos
        .filter((i) => (porcentajes[i.id] ?? '').trim() !== '')
        .map((i) => ({
          membership_id: i.id,
          // Con punto: es la forma que el dominio parsea, y la coma es solo
          // como se escribe de este lado.
          percentage: (porcentajes[i.id] ?? '').trim().replace(',', '.'),
        }))
    }

    alta.mutate({
      paid_by: pagadorElegido,
      amount_cents: totalCentavos,
      description: descripcion.trim(),
      incurred_on: fecha,
      split_mode: modo,
      shares,
    })
  }

  if (detalle.isLoading) {
    return (
      <main>
        <p role="status" aria-live="polite">
          Cargando el grupo…
        </p>
      </main>
    )
  }

  if (detalle.error !== null) {
    const noDisponible = detalle.error instanceof ErrorApi && detalle.error.esNoDisponible
    return (
      <main>
        <p>{noDisponible ? 'Este grupo no está disponible.' : 'No pudimos traer el grupo.'}</p>
        <Link to="/">Volver a tus grupos</Link>
      </main>
    )
  }

  return (
    <main>
      <Link to={`/grupos/${id}`}>Volver al grupo</Link>
      <h2>Cargar un gasto</h2>

      <form onSubmit={enviar} noValidate>
        <label htmlFor="descripcion">Descripción</label>
        <input
          id="descripcion"
          value={descripcion}
          maxLength={200}
          aria-invalid={errorDe.description !== undefined}
          onChange={(e) => setDescripcion(e.target.value)}
          onBlur={() => setDescripcionConsultada(descripcion)}
        />

        <label htmlFor="monto">Monto</label>
        <input
          id="monto"
          inputMode="decimal"
          value={montoTexto}
          aria-invalid={errorDe.amount_cents !== undefined}
          onChange={(e) => setMontoTexto(e.target.value)}
        />

        <label htmlFor="fecha">Fecha</label>
        <input id="fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />

        <label htmlFor="pagador">Quién pagó</label>
        <select
          id="pagador"
          value={pagadorElegido}
          aria-invalid={errorDe.paid_by !== undefined}
          onChange={(e) => setPagador(e.target.value)}
        >
          {activos.map((i) => (
            <option key={i.id} value={i.id}>
              {i.display_name}
            </option>
          ))}
        </select>

        <fieldset>
          <legend>Cómo se reparte</legend>
          {(
            [
              ['equal', 'En partes iguales'],
              ['exact', 'Con montos exactos'],
              ['percentage', 'Por porcentajes'],
            ] as const
          ).map(([valor, texto]) => (
            <span key={valor}>
              <input
                id={`modo-${valor}`}
                type="radio"
                name="split_mode"
                checked={modo === valor}
                onChange={() => setModo(valor)}
              />
              <label htmlFor={`modo-${valor}`}>{texto}</label>
            </span>
          ))}
        </fieldset>

        <fieldset>
          <legend>El reparto</legend>

          {/* Se ofrece, no se aplica: cambiar el reparto solo —aunque la
              costumbre sea clarisima— es mover plata de lugar sin que nadie lo
              pida, y quien carga el gasto puede no mirar este bloque si cree
              que ya esta resuelto. Y se dice en que se basa, porque una
              sugerencia con su razon se puede discutir y una sin razon solo se
              puede creer. */}
          {ofrecida !== null && (
            <p>
              {ofrecida.base === 'descripcion'
                ? 'Gastos parecidos: lo repartiste'
                : 'En este grupo lo repartiste'}{' '}
              entre {ofrecida.participantes.map((p) => p.display_name).join(', ')} en{' '}
              {ofrecida.sobre_cuantos_gastos}{' '}
              {ofrecida.sobre_cuantos_gastos === 1 ? 'gasto' : 'gastos'}.{' '}
              <button type="button" onClick={usarLaSugerencia}>
                Usar ese reparto
              </button>
            </p>
          )}

          {activos.map((integrante) => (
            <Renglon
              key={integrante.id}
              integrante={integrante}
              modo={modo}
              participa={!afuera.has(integrante.id)}
              monto={montos[integrante.id] ?? ''}
              porcentaje={porcentajes[integrante.id] ?? ''}
              invalido={
                renglonInvalido?.id === integrante.id || errorDeRenglon?.id === integrante.id
              }
              alCambiarParticipa={(participa) =>
                setAfuera((previo) => {
                  const nuevo = new Set(previo)
                  if (participa) nuevo.delete(integrante.id)
                  else nuevo.add(integrante.id)
                  return nuevo
                })
              }
              alCambiarMonto={(texto) =>
                setMontos((previo) => ({ ...previo, [integrante.id]: texto }))
              }
              alCambiarPorcentaje={(texto) =>
                setPorcentajes((previo) => ({ ...previo, [integrante.id]: texto }))
              }
            />
          ))}

          {/* La cuenta en vivo. No se apaga cuando cierra: cambia de signo, para
              que la ausencia de aviso nunca signifique "no se sabe". */}
          {diferencia !== null && (
            <p aria-live="polite">{textoDeLaDiferencia(diferencia, modo, moneda)}</p>
          )}
          {(renglonInvalido !== null || errorDeRenglon !== null) && (
            <p role="alert">{renglonInvalido?.motivo ?? errorDeRenglon?.motivo}</p>
          )}
        </fieldset>

        {aviso !== null && <p role="alert">{aviso}</p>}

        <button type="submit" disabled={alta.isPending || !cierra}>
          {alta.isPending ? 'Cargando…' : 'Cargar el gasto'}
        </button>
      </form>
    </main>
  )
}

function Renglon({
  integrante,
  modo,
  participa,
  monto,
  porcentaje,
  invalido,
  alCambiarParticipa,
  alCambiarMonto,
  alCambiarPorcentaje,
}: {
  integrante: Integrante
  modo: ModoDeDivision
  participa: boolean
  monto: string
  porcentaje: string
  invalido: boolean
  alCambiarParticipa: (participa: boolean) => void
  alCambiarMonto: (texto: string) => void
  alCambiarPorcentaje: (texto: string) => void
}) {
  if (modo === 'equal') {
    return (
      <span>
        <input
          id={`participa-${integrante.id}`}
          type="checkbox"
          checked={participa}
          onChange={(e) => alCambiarParticipa(e.target.checked)}
        />
        {/* `equal` no es "entre todos": es en partes iguales **entre estos**,
            asi que se puede dejar afuera a quien no participo. */}
        <label htmlFor={`participa-${integrante.id}`}>{integrante.display_name}</label>
      </span>
    )
  }

  if (modo === 'exact') {
    return (
      <span>
        <label htmlFor={`monto-${integrante.id}`}>Monto de {integrante.display_name}</label>
        <input
          id={`monto-${integrante.id}`}
          inputMode="decimal"
          value={monto}
          aria-invalid={invalido}
          onChange={(e) => alCambiarMonto(e.target.value)}
        />
      </span>
    )
  }

  return (
    <span>
      <label htmlFor={`porcentaje-${integrante.id}`}>Porcentaje de {integrante.display_name}</label>
      <input
        id={`porcentaje-${integrante.id}`}
        inputMode="decimal"
        value={porcentaje}
        aria-invalid={invalido}
        onChange={(e) => alCambiarPorcentaje(e.target.value)}
      />
    </span>
  )
}

/** Hoy, en `YYYY-MM-DD` local y sin pasar por UTC. */
function hoy(): string {
  const d = new Date()
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mes}-${dia}`
}

/** Centesimas de punto a texto, con enteros: `1000` es "10,00". */
function puntosATexto(centesimas: number): string {
  return `${Math.floor(centesimas / 100)},${String(centesimas % 100).padStart(2, '0')}`
}

function textoDeLaDiferencia(
  diferencia:
    | NonNullable<ReturnType<typeof diferenciaExacta>>
    | ReturnType<typeof diferenciaPorcentual>,
  modo: ModoDeDivision,
  moneda: string
): string {
  if (diferencia.estado === 'cierra') return 'El reparto cierra.'
  if (diferencia.estado === 'invalido') return ''

  if (modo === 'exact' && 'centavos' in diferencia) {
    const monto = montoATexto(diferencia.centavos, moneda)
    return diferencia.estado === 'faltan' ? `Faltan ${monto}` : `Sobran ${monto}`
  }
  if ('centesimas' in diferencia) {
    const puntos = puntosATexto(diferencia.centesimas)
    return diferencia.estado === 'faltan' ? `Faltan ${puntos} puntos` : `Sobran ${puntos} puntos`
  }
  return ''
}
