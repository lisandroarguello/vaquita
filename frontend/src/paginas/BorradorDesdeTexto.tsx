import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { leerBorrador } from '../api/borradores'
import type { Borrador, MotivoDeDegradacion, RespuestaDeBorrador } from '../api/borradores'
import { centavosATextoDeCampo } from '../dinero'

/**
 * FE-5 — pegar un mensaje, mirar lo que el modelo leyo, y recien ahi cargarlo.
 *
 * **El criterio del ticket decide la forma de esta pantalla:** los campos de
 * confianza baja requieren confirmacion explicita. No alcanza con resaltarlos.
 * El riesgo no es que el modelo se equivoque —se va a equivocar—, es que se
 * equivoque y nadie lo mire; un tilde obligatorio por campo dudoso obliga a
 * posar los ojos ahi una vez, que es todo lo que hace falta.
 *
 * **Y por eso mismo la confirmacion no aparece cuando no hay nada en baja.** Una
 * que aparece siempre se tilda sin leer a la semana, y entonces no protege de
 * nada. Es la misma regla que vale para los chequeos de este proyecto: el que
 * acusa lo que estaba bien se apaga solo.
 *
 * **Esta pantalla no crea el gasto.** Le pasa los valores al formulario de FE-4,
 * que es el unico lugar que sabe repartir. Duplicar el reparto aca seria tener
 * dos caminos para cargar un gasto y uno solo testeado de verdad.
 */

/** Lo que esta pantalla le deja al formulario de FE-4 en el estado de la ruta. */
export interface GastoSugerido {
  descripcion: string
  montoTexto: string
  fecha: string | null
}

/**
 * Que decirle a la persona por cada motivo de ING-6.
 *
 * El `Record` sobre el tipo cerrado no es ceremonia: si el backend agrega un
 * motivo, esto no compila hasta que alguien decida el mensaje. Un `default`
 * generico dejaria el motivo nuevo mostrandose como "hubo un problema" para
 * siempre y sin que nadie se entere.
 *
 * Los textos no son intercambiables. `sin_datos` dice que el modelo leyo bien y
 * no habia un gasto: culpar al sistema ahi es mentir y ademas no dice que hacer.
 * `sin_proveedor` es una funcion apagada, no una falla. Y lo que de verdad
 * fallo, se nombra como falla y se invita a reintentar.
 */
const QUE_PASO: Record<MotivoDeDegradacion, string> = {
  sin_datos: 'No encontramos un gasto en ese mensaje. Fijate que tenga el monto, o cargalo a mano.',
  sin_proveedor: 'La lectura automática no está disponible en este momento.',
  timeout: 'La lectura tardó demasiado. Probá de nuevo o cargalo a mano.',
  limite: 'La lectura está al límite de uso por ahora. Probá en un rato o cargalo a mano.',
  red: 'No pudimos leer el mensaje. Probá de nuevo o cargalo a mano.',
  no_es_json: 'La lectura devolvió algo que no pudimos interpretar. Mejor cargalo a mano.',
  no_cumple_el_esquema: 'La lectura devolvió datos incompletos. Mejor cargalo a mano.',
}

const COMO_SE_LLAMA: Record<'cbu' | 'tarjeta' | 'alias', string> = {
  cbu: 'un CBU',
  tarjeta: 'un número de tarjeta',
  alias: 'un alias',
}

export function BorradorDesdeTexto() {
  const { id = '' } = useParams()
  const navegar = useNavigate()

  const [texto, setTexto] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)

  /** Lo leido, ya editable: el borrador es un punto de partida, no un veredicto. */
  const [descripcion, setDescripcion] = useState('')
  const [montoTexto, setMontoTexto] = useState('')
  const [fecha, setFecha] = useState('')

  const [leido, setLeido] = useState<RespuestaDeBorrador | null>(null)
  /** Los campos dudosos que ya fueron mirados, por tilde o por edicion. */
  const [revisados, setRevisados] = useState<Set<string>>(new Set())

  const lectura = useMutation({
    mutationFn: (entrada: string) => leerBorrador(entrada),
    onSuccess: (respuesta) => {
      setLeido(respuesta)
      setRevisados(new Set())
      if (respuesta.borrador === null) {
        setAviso(respuesta.motivo === null ? MENSAJE_GENERICO : QUE_PASO[respuesta.motivo])
        return
      }
      setAviso(null)
      cargarEnLosCampos(respuesta.borrador)
    },
    // El error de red es la unica forma en que este endpoint falla de verdad:
    // todo lo que es "el modelo no pudo" llega como 200 degradado.
    onError: () => setAviso(MENSAJE_GENERICO),
  })

  function cargarEnLosCampos(borrador: Borrador) {
    setDescripcion(borrador.descripcion.valor)
    setMontoTexto(centavosATextoDeCampo(borrador.monto_cents.valor))
    setFecha(borrador.fecha?.valor ?? '')
  }

  const borrador = leido?.borrador ?? null

  const dudosos = borrador === null ? [] : camposEnBaja(borrador)
  const faltaRevisar = dudosos.filter((campo) => !revisados.has(campo))

  function marcarRevisado(campo: string) {
    setRevisados((previo) => new Set(previo).add(campo))
  }

  /** El tilde se puede sacar: una casilla que no se puede destildar miente. */
  function alternarRevisado(campo: string) {
    setRevisados((previo) => {
      const nuevo = new Set(previo)
      if (nuevo.has(campo)) nuevo.delete(campo)
      else nuevo.add(campo)
      return nuevo
    })
  }

  function leer(evento: React.FormEvent) {
    evento.preventDefault()
    if (texto.trim() === '') {
      // No se le pega al endpoint con un campo vacio: seria gastar una llamada
      // al modelo para que conteste lo que ya sabemos.
      setAviso('Pegá el mensaje que querés leer.')
      setLeido(null)
      return
    }
    setAviso(null)
    lectura.mutate(texto)
  }

  function seguir() {
    const sugerido: GastoSugerido = {
      descripcion,
      montoTexto,
      fecha: fecha === '' ? null : fecha,
    }
    navegar(`/grupos/${id}/gastos/nuevo`, { state: { sugerido } })
  }

  return (
    <main>
      <Link to={`/grupos/${id}`}>Volver al grupo</Link>
      <h2>Pegar un mensaje</h2>

      <form onSubmit={leer} noValidate>
        <label htmlFor="mensaje">Pegá el mensaje del banco o la billetera</label>
        <textarea
          id="mensaje"
          value={texto}
          maxLength={4000}
          rows={5}
          onChange={(e) => setTexto(e.target.value)}
        />
        <button type="submit" disabled={lectura.isPending}>
          {lectura.isPending ? 'Leyendo…' : 'Leer el mensaje'}
        </button>
      </form>

      {aviso !== null && (
        <>
          <p role="alert">{aviso}</p>
          {/* El camino manual queda a la vista en cualquier degradacion: si esta
              pantalla fuera un callejon sin salida, el 200 degradado del backend
              no serviria de nada. */}
          <Link to={`/grupos/${id}/gastos/nuevo`}>Cargarlo a mano</Link>
        </>
      )}

      {leido !== null && leido.enmascarado.length > 0 && (
        <p>
          Antes de enviarlo sacamos {leido.enmascarado.map((c) => COMO_SE_LLAMA[c]).join(' y ')} del
          mensaje. Por eso puede que la descripción haya quedado corta.
        </p>
      )}

      {borrador !== null && (
        <section>
          <h3>Lo que leímos</h3>

          <Campo
            id="descripcion"
            etiqueta="Descripción"
            confianza={borrador.descripcion.confianza}
            valor={descripcion}
            revisado={revisados.has('descripcion')}
            alCambiar={(v) => {
              setDescripcion(v)
              marcarRevisado('descripcion')
            }}
            alRevisar={() => alternarRevisado('descripcion')}
          />

          <Campo
            id="monto"
            etiqueta="Monto"
            confianza={borrador.monto_cents.confianza}
            valor={montoTexto}
            revisado={revisados.has('monto')}
            alCambiar={(v) => {
              setMontoTexto(v)
              marcarRevisado('monto')
            }}
            alRevisar={() => alternarRevisado('monto')}
          />

          <Campo
            id="fecha"
            etiqueta="Fecha"
            confianza={borrador.fecha?.confianza ?? 'baja'}
            /* Sin fecha no hay nada dudoso que confirmar: no es un dato que el
               modelo haya adivinado mal, es uno que no estaba. El formulario de
               FE-4 pone la de hoy. */
            exigeConfirmacion={borrador.fecha !== null}
            valor={fecha}
            revisado={revisados.has('fecha')}
            alCambiar={(v) => {
              setFecha(v)
              marcarRevisado('fecha')
            }}
            alRevisar={() => alternarRevisado('fecha')}
          />

          {faltaRevisar.length > 0 && (
            <p aria-live="polite">
              Confirmá {faltaRevisar.length === 1 ? 'el campo' : 'los campos'} que marcamos como
              dudoso{faltaRevisar.length === 1 ? '' : 's'} para seguir.
            </p>
          )}

          <button type="button" onClick={seguir} disabled={faltaRevisar.length > 0}>
            Seguir con el gasto
          </button>
        </section>
      )}
    </main>
  )
}

const MENSAJE_GENERICO = 'No pudimos leer el mensaje. Probá de nuevo o cargalo a mano.'

/** Los campos que el modelo —o la regla de ING-4— marco como dudosos. */
function camposEnBaja(borrador: Borrador): string[] {
  const dudosos: string[] = []
  if (borrador.descripcion.confianza === 'baja') dudosos.push('descripcion')
  if (borrador.monto_cents.confianza === 'baja') dudosos.push('monto')
  if (borrador.fecha !== null && borrador.fecha.confianza === 'baja') dudosos.push('fecha')
  return dudosos
}

function Campo({
  id,
  etiqueta,
  confianza,
  valor,
  revisado,
  exigeConfirmacion = true,
  alCambiar,
  alRevisar,
}: {
  id: string
  etiqueta: string
  confianza: 'alta' | 'media' | 'baja'
  valor: string
  revisado: boolean
  exigeConfirmacion?: boolean
  alCambiar: (valor: string) => void
  alRevisar: () => void
}) {
  const dudoso = confianza === 'baja' && exigeConfirmacion

  return (
    <div>
      <label htmlFor={`campo-${id}`}>{etiqueta}</label>
      <input
        id={`campo-${id}`}
        type={id === 'fecha' ? 'date' : 'text'}
        inputMode={id === 'monto' ? 'decimal' : undefined}
        value={valor}
        /* `aria-invalid` y no solo un color: el criterio de FE-8 es que lo que
           distingue un campo nunca dependa de ver. */
        aria-invalid={dudoso && !revisado}
        aria-describedby={dudoso ? `nota-${id}` : undefined}
        onChange={(e) => alCambiar(e.target.value)}
      />
      {dudoso && (
        <>
          <span id={`nota-${id}`}>Esto no estaba claro en el mensaje.</span>
          <input
            id={`revisado-${id}`}
            type="checkbox"
            checked={revisado}
            onChange={() => alRevisar()}
          />
          <label htmlFor={`revisado-${id}`}>Revisé {etiqueta.toLowerCase()}</label>
        </>
      )}
    </div>
  )
}
