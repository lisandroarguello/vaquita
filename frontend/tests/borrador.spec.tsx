import { describe, expect, test } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../src/App'
import { CLAVE } from '../src/auth/token'
import { USUARIO, instalarBackend, montar } from './ayudas'

/**
 * FE-5 — pegar un mensaje y revisar el borrador antes de que se vuelva un gasto.
 *
 * **El criterio del ticket es uno solo y es el que manda sobre la forma de la
 * pantalla:** los campos de confianza baja requieren confirmacion explicita.
 *
 * Por que eso y no "marcarlos en amarillo": el riesgo de esta pantalla no es
 * que el modelo se equivoque —se va a equivocar—, es que se equivoque y la
 * persona no lo mire. Un resaltado se ignora; un boton que no se puede apretar
 * hasta tildar "lo revise" obliga a posar los ojos en el campo exactamente una
 * vez, que es todo lo que se necesita.
 *
 * Y la contracara, que esta igual de testeada: **cuando no hay nada en baja no
 * hay nada que confirmar**. Una confirmacion que aparece siempre se vuelve un
 * tramite que se tilda sin leer, y entonces no protege de nada. Es la misma
 * regla de los chequeos: el que acusa lo que estaba bien se apaga en una semana.
 *
 * Lo que esta pantalla **no** hace: crear el gasto. Entrega los valores al
 * formulario de FE-4, que es el unico lugar donde se decide el reparto. Duplicar
 * eso aca seria tener dos formas de cargar un gasto y una sola testeada.
 */

const ID = '22222222-2222-4222-8222-222222222222'
const ANA = 'aaaa1111-1111-4111-8111-111111111111'
const BRUNO = 'bbbb2222-2222-4222-8222-222222222222'

const DETALLE = {
  group: {
    id: ID,
    name: 'Finde en la costa',
    currency: 'ARS',
    status: 'open',
    my_membership_id: ANA,
    my_role: 'admin',
  },
  members: [
    { id: ANA, display_name: 'Ana', role: 'admin', payout_alias: 'ana.mp', active: true },
    { id: BRUNO, display_name: 'Bruno', role: 'member', payout_alias: null, active: true },
  ],
  totals: { expense_count: 0, expense_total_cents: 0, payment_count: 0 },
}

const BALANCES = { currency: 'ARS', balances: [] }

/** Un borrador con todo en alta: el caso donde no hay nada que confirmar. */
const TODO_SEGURO = {
  borrador: {
    descripcion: { valor: 'Compra en COTO CICSA', confianza: 'alta' },
    monto_cents: { valor: 1_545_000, confianza: 'alta' },
    fecha: { valor: '2026-11-28', confianza: 'alta' },
    pagador: null,
  },
  degradado: false,
  motivo: null,
  enmascarado: [],
}

/** El caso real de ING-4: el modelo dedujo el monto y la regla lo bajo a baja. */
const MONTO_DUDOSO = {
  borrador: {
    descripcion: { valor: 'Nafta de la ida', confianza: 'alta' },
    monto_cents: { valor: 1_245_050, confianza: 'baja' },
    fecha: null,
    pagador: null,
  },
  degradado: false,
  motivo: null,
  enmascarado: [],
}

const DOS_DUDOSOS = {
  borrador: {
    descripcion: { valor: 'Pago por transferencia', confianza: 'baja' },
    monto_cents: { valor: 875_050, confianza: 'baja' },
    fecha: { valor: '2026-11-30', confianza: 'alta' },
    pagador: null,
  },
  degradado: false,
  motivo: null,
  enmascarado: ['alias'],
}

function backend(respuestaDelBorrador: unknown, estado = 200) {
  return instalarBackend({
    'GET /api/v1/me': { estado: 200, cuerpo: USUARIO },
    [`GET /api/v1/groups/${ID}`]: { estado: 200, cuerpo: DETALLE },
    [`GET /api/v1/groups/${ID}/balances`]: { estado: 200, cuerpo: BALANCES },
    'POST /api/v1/drafts/text': { estado, cuerpo: respuestaDelBorrador },
  })
}

function conSesion() {
  window.localStorage.setItem(CLAVE, 'vaq_token_de_prueba')
}

async function pegarYLeer(texto: string) {
  const usuario = userEvent.setup()
  await usuario.type(await screen.findByLabelText(/pegá el mensaje/i), texto)
  await usuario.click(screen.getByRole('button', { name: /leer el mensaje/i }))
  return usuario
}

const RUTA = `/grupos/${ID}/gastos/desde-texto`

describe('FE-5 | lo que el modelo leyo, antes de que sea un gasto', () => {
  test('muestra el borrador con el monto en pesos y no en centavos', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    expect(await screen.findByDisplayValue('Compra en COTO CICSA')).toBeInTheDocument()
    // 1545000 centavos son $15.450,00. Si esta pantalla mostrara el numero
    // crudo, la persona confirmaria un monto mil veces mas grande.
    expect(screen.getByDisplayValue('15.450,00')).toBeInTheDocument()
    expect(screen.getByDisplayValue('2026-11-28')).toBeInTheDocument()
  })

  test('manda el texto al endpoint con la sesion puesta', async () => {
    conSesion()
    const pedidos = backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    await waitFor(() => {
      const pedido = pedidos.find((p) => p.ruta.endsWith('/drafts/text'))
      expect(pedido?.cuerpo).toEqual({ texto: 'Consumo en COTO por 15.450,00' })
      expect(pedido?.autorizacion).toBe('Bearer vaq_token_de_prueba')
    })
  })
})

describe('FE-5 | la confirmacion de lo dudoso', () => {
  test('con un campo en baja no se puede seguir sin confirmarlo', async () => {
    conSesion()
    backend(MONTO_DUDOSO)
    montar(<App />, { ruta: RUTA })

    const usuario = await pegarYLeer('puse yo la nafta, 12450 con cincuenta')

    const seguir = await screen.findByRole('button', { name: /seguir con el gasto/i })
    expect(seguir).toBeDisabled()

    await usuario.click(screen.getByRole('checkbox', { name: /revis.*monto/i }))
    expect(seguir).toBeEnabled()
  })

  test('confirmar uno de los dos campos dudosos no alcanza', async () => {
    conSesion()
    backend(DOS_DUDOSOS)
    montar(<App />, { ruta: RUTA })

    const usuario = await pegarYLeer('Pagaste 8.750,50 a alias nafta.shell.ruta2')

    const seguir = await screen.findByRole('button', { name: /seguir con el gasto/i })
    await usuario.click(screen.getByRole('checkbox', { name: /revis.*monto/i }))
    expect(seguir).toBeDisabled()

    await usuario.click(screen.getByRole('checkbox', { name: /revis.*descripci/i }))
    expect(seguir).toBeEnabled()
  })

  test('sin campos en baja no hay nada que confirmar', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    expect(await screen.findByRole('button', { name: /seguir con el gasto/i })).toBeEnabled()
    // La contracara del criterio, y va en un test porque es lo que evita que la
    // confirmacion se vuelva un tramite: si apareciera siempre, se tilda sin leer.
    expect(screen.queryByRole('checkbox', { name: /revis/i })).not.toBeInTheDocument()
  })

  test('editar un campo dudoso tambien cuenta como revisarlo', async () => {
    conSesion()
    backend(MONTO_DUDOSO)
    montar(<App />, { ruta: RUTA })

    const usuario = await pegarYLeer('puse yo la nafta, 12450 con cincuenta')

    const seguir = await screen.findByRole('button', { name: /seguir con el gasto/i })
    expect(seguir).toBeDisabled()

    // Quien corrige el monto lo miro mas que quien tilda una casilla. Pedirle
    // ademas el tilde seria pedirle que confirme lo que acaba de escribir.
    await usuario.clear(screen.getByLabelText(/^monto$/i))
    await usuario.type(screen.getByLabelText(/^monto$/i), '12.450,50')
    expect(seguir).toBeEnabled()
  })
})

describe('FE-5 | cuando no se pudo leer', () => {
  test('"no hay un gasto aca" se dice distinto de "fallo el formato"', async () => {
    conSesion()
    backend({ borrador: null, degradado: true, motivo: 'sin_datos', enmascarado: [] })
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('manana nos juntamos a las 8')

    /**
     * El motivo es lo unico que esta pantalla tiene para elegir que decir, y
     * `sin_datos` significa que el modelo leyo bien y no habia gasto. Decirle
     * "hubo un problema" a quien pego un mensaje que efectivamente no tiene un
     * gasto es culpar al sistema de algo que no paso, y encima no le dice que
     * hacer.
     */
    const aviso = await screen.findByRole('alert')
    expect(aviso).toHaveTextContent(/no encontramos un gasto/i)
    expect(aviso).not.toHaveTextContent(/problema|error/i)
  })

  test('sin clave configurada se dice que la lectura no esta disponible', async () => {
    conSesion()
    backend({ borrador: null, degradado: true, motivo: 'sin_proveedor', enmascarado: [] })
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    expect(await screen.findByRole('alert')).toHaveTextContent(/no est[áa] disponible/i)
  })

  test('cualquier degradacion deja a mano el camino manual', async () => {
    conSesion()
    backend({ borrador: null, degradado: true, motivo: 'timeout', enmascarado: [] })
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    /**
     * ING-6 entero existe para esto: el fallo del modelo no puede dejar a la
     * persona sin poder cargar el gasto. Si esta pantalla fuera un callejon sin
     * salida, la degradacion del backend no serviria de nada.
     */
    await screen.findByRole('alert')
    expect(screen.getByRole('link', { name: /cargarlo a mano/i })).toHaveAttribute(
      'href',
      `/grupos/${ID}/gastos/nuevo`
    )
  })

  test('un 500 no deja la pantalla muda', async () => {
    conSesion()
    backend({ errors: [{ message: 'Se rompio' }] }, 500)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  test('sin texto no se le pega al endpoint', async () => {
    conSesion()
    const pedidos = backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    const usuario = userEvent.setup()
    await screen.findByLabelText(/pegá el mensaje/i)
    await usuario.click(screen.getByRole('button', { name: /leer el mensaje/i }))

    expect(pedidos.some((p) => p.ruta.endsWith('/drafts/text'))).toBe(false)
    expect(await screen.findByRole('alert')).toHaveTextContent(/peg[áa]/i)
  })
})

describe('FE-5 | lo que se saco antes de enviarlo', () => {
  test('avisa que se enmascaro un alias, sin mostrarlo', async () => {
    conSesion()
    backend(DOS_DUDOSOS)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Pagaste 8.750,50 a alias nafta.shell.ruta2')

    // Que se le diga importa: la descripcion quedo pobre **por esto**, y sin el
    // aviso parece que el modelo no entendio.
    const nota = await screen.findByText(/sacamos un alias/i)
    expect(nota).toBeInTheDocument()
    /**
     * El aviso nombra la **clase** de dato, nunca el dato. El alias sigue en el
     * cuadro de texto —lo escribio la persona y es suyo—, asi que la afirmacion
     * se hace sobre el aviso y no sobre la pantalla entera: el primer intento de
     * este test miraba todo el `body` y fallaba por el texto pegado, que es
     * exactamente lo que no habia que mirar.
     */
    expect(nota.textContent).not.toContain('nafta.shell.ruta2')
  })
})

describe('FE-5 | como se llega', () => {
  test('el grupo ofrece pegar un mensaje al lado de cargar a mano', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: `/grupos/${ID}` })

    // Las dos puertas juntas: la automatica no reemplaza a la manual, porque la
    // automatica se puede caer y la manual no.
    expect(await screen.findByRole('link', { name: /pegar un mensaje/i })).toHaveAttribute(
      'href',
      `/grupos/${ID}/gastos/desde-texto`
    )
    expect(screen.getByRole('link', { name: /cargar un gasto/i })).toBeInTheDocument()
  })
})

describe('FE-5 | lo que sigue', () => {
  test('seguir lleva los valores al formulario de gasto', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    const usuario = await pegarYLeer('Consumo en COTO por 15.450,00')
    await usuario.click(await screen.findByRole('button', { name: /seguir con el gasto/i }))

    // El formulario de FE-4, ya con lo que el modelo leyo adentro: esta pantalla
    // no crea el gasto, se lo pasa al unico lugar que sabe repartirlo.
    expect(await screen.findByRole('heading', { name: /cargar un gasto/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/descripción/i)).toHaveValue('Compra en COTO CICSA')
    expect(screen.getByLabelText(/^monto$/i)).toHaveValue('15.450,00')
    expect(screen.getByLabelText(/fecha/i)).toHaveValue('2026-11-28')
  })
})
