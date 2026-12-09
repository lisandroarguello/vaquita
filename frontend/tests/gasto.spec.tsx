import { describe, expect, test } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../src/App'
import { CLAVE } from '../src/auth/token'
import { USUARIO, instalarBackend, montar } from './ayudas'
import type { Manejador, Pedido } from './ayudas'

/**
 * FE-4 — el formulario de gasto con los tres modos.
 *
 * Criterio de hecho del Readme: **el error de suma se muestra en el campo que
 * corresponde.** Y del plan: el modo exacto muestra en vivo "faltan $X", y el
 * 422 del backend se pinta en la parte que corresponde.
 *
 * Las dos cosas son la misma idea. El Readme la dice mejor que yo: "faltan
 * $120,00" se arregla solo; "los montos no suman" manda a rehacer la cuenta a
 * mano. Un cartel al pie del formulario, cuando el problema es de un renglon,
 * obliga a revisar los cinco.
 */

const ID = '22222222-2222-4222-8222-222222222222'
const ANA = 'aaaa1111-1111-4111-8111-111111111111'
const BRUNO = 'bbbb2222-2222-4222-8222-222222222222'
const IDA = 'dddd4444-4444-4444-8444-444444444444'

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
    { id: IDA, display_name: 'Dani', role: 'member', payout_alias: null, active: false },
  ],
  totals: { expense_count: 0, expense_total_cents: 0, payment_count: 0 },
}

const BALANCES = {
  currency: 'ARS',
  my_membership_id: ANA,
  balances: [
    { membership_id: ANA, display_name: 'Ana', balance_cents: 0 },
    { membership_id: BRUNO, display_name: 'Bruno', balance_cents: 0 },
  ],
  sums_to_zero: true,
}

/**
 * La sugerencia de ING-5 se pide sola al abrir la pantalla, asi que **toda**
 * prueba de este formulario tiene que declarar esa ruta: el backend de mentira
 * falla a proposito con las rutas que el test no declaro, y eso es justamente
 * lo que avisa que una pantalla empezo a pedir algo nuevo.
 *
 * Por omision contesta `null` —un grupo sin costumbres todavia—, que es el caso
 * en el que el resto de los tests de FE-4 no tiene por que pensar.
 */
function conFormulario(
  alta: Manejador = { estado: 201, cuerpo: { expense: { id: 'e1' } } },
  sugerencias: Record<string, Manejador> = {}
) {
  window.localStorage.setItem(CLAVE, 'vaq_token_guardado')
  return instalarBackend({
    'GET /api/v1/me': { estado: 200, cuerpo: { user: USUARIO } },
    [`GET /api/v1/groups/${ID}`]: { estado: 200, cuerpo: DETALLE },
    [`GET /api/v1/groups/${ID}/balances`]: { estado: 200, cuerpo: BALANCES },
    [`GET /api/v1/groups/${ID}/expenses/suggestion`]: {
      estado: 200,
      cuerpo: { sugerencia: null },
    },
    [`POST /api/v1/groups/${ID}/expenses`]: alta,
    ...sugerencias,
  })
}

const RUTA = `/grupos/${ID}/gastos/nuevo`

async function completarBase(usuario: ReturnType<typeof userEvent.setup>, monto = '30000') {
  await usuario.type(await screen.findByLabelText(/descripción/i), 'Cabaña, 5 noches')
  await usuario.type(screen.getByLabelText(/^monto/i), monto)
}

const alta = (pedidos: Pedido[]) => pedidos.find((p) => p.metodo === 'POST')

describe('gasto | lo que trae el formulario', () => {
  test('arranca en partes iguales, con quien carga como pagador y la fecha de hoy', async () => {
    conFormulario()

    montar(<App />, { ruta: RUTA })

    expect(await screen.findByRole('heading', { name: /cargar un gasto/i })).toBeInTheDocument()
    // Lo mas probable es que cargue el gasto quien lo pago: es una vaquita.
    expect(screen.getByLabelText(/quién pagó/i)).toHaveValue(ANA)
    // La fecha de hoy, no una fija: el valor se compara con la forma, no con un
    // dia, para que el test no caduque manana.
    expect((screen.getByLabelText(/fecha/i) as HTMLInputElement).value).toMatch(
      /^\d{4}-\d{2}-\d{2}$/
    )
    expect(screen.getByLabelText(/partes iguales/i)).toBeChecked()
  })

  test('quien ya no participa no se puede elegir', async () => {
    conFormulario()

    montar(<App />, { ruta: RUTA })
    await screen.findByRole('heading', { name: /cargar un gasto/i })

    // Un integrante inactivo en el reparto es un 422 del backend ("alguien que
    // no es integrante activo"): ofrecerlo es ofrecer un error.
    const pagador = screen.getByLabelText(/quién pagó/i)
    expect(pagador).not.toHaveTextContent(/dani/i)
    expect(screen.queryByLabelText(/dani/i)).not.toBeInTheDocument()
  })
})

describe('gasto | partes iguales', () => {
  test('no es "entre todos": se puede dejar a alguien afuera', async () => {
    const pedidos = conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    // Bruno no fue a la cabaña.
    await usuario.click(screen.getByLabelText(/bruno/i))
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    await waitFor(() => expect(alta(pedidos)).toBeDefined())
    expect(alta(pedidos)?.cuerpo).toEqual({
      paid_by: ANA,
      amount_cents: 3000000,
      description: 'Cabaña, 5 noches',
      incurred_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      split_mode: 'equal',
      // Solo el membership_id, que es lo que pide `equal`.
      shares: [{ membership_id: ANA }],
    })
  })

  test('un reparto sin nadie no sale a la red', async () => {
    const pedidos = conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/ana/i))
    await usuario.click(screen.getByLabelText(/bruno/i))
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/al menos una persona/i)
    expect(alta(pedidos)).toBeUndefined()
  })
})

describe('gasto | montos exactos, con la cuenta en vivo', () => {
  test('dice cuanto falta mientras se escribe', async () => {
    conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/montos exactos/i))

    // Sin completar nada falta todo.
    expect(await screen.findByText(/faltan .*30\.000,00/i)).toBeInTheDocument()

    await usuario.type(screen.getByLabelText(/monto de ana/i), '10000')
    expect(await screen.findByText(/faltan .*20\.000,00/i)).toBeInTheDocument()

    await usuario.type(screen.getByLabelText(/monto de bruno/i), '20000')
    // Y cuando cierra, lo dice: el aviso no se apaga, cambia de signo.
    expect(await screen.findByText(/cierra/i)).toBeInTheDocument()
  })

  test('dice cuanto sobra, no solo cuanto falta', async () => {
    conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/montos exactos/i))
    await usuario.type(await screen.findByLabelText(/monto de ana/i), '25000')
    await usuario.type(screen.getByLabelText(/monto de bruno/i), '20000')

    // "Faltan -$150,00" seria una forma de decirlo; no es la forma en que
    // alguien lee un numero.
    expect(await screen.findByText(/sobran .*15\.000,00/i)).toBeInTheDocument()
  })

  test('mientras no cierra, no se puede cargar', async () => {
    const pedidos = conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/montos exactos/i))
    await usuario.type(await screen.findByLabelText(/monto de ana/i), '10000')

    expect(screen.getByRole('button', { name: /cargar el gasto/i })).toBeDisabled()
    expect(alta(pedidos)).toBeUndefined()
  })

  test('cuando cierra, manda los montos de cada uno', async () => {
    const pedidos = conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/montos exactos/i))
    await usuario.type(await screen.findByLabelText(/monto de ana/i), '10000')
    await usuario.type(screen.getByLabelText(/monto de bruno/i), '20000')
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    await waitFor(() => expect(alta(pedidos)).toBeDefined())
    expect(alta(pedidos)?.cuerpo).toMatchObject({
      split_mode: 'exact',
      shares: [
        { membership_id: ANA, amount_cents: 1000000 },
        { membership_id: BRUNO, amount_cents: 2000000 },
      ],
    })
  })
})

describe('gasto | porcentajes', () => {
  test('dice cuantos puntos faltan', async () => {
    conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/porcentajes/i))
    await usuario.type(await screen.findByLabelText(/porcentaje de ana/i), '50')
    await usuario.type(screen.getByLabelText(/porcentaje de bruno/i), '40')

    expect(await screen.findByText(/faltan 10/i)).toBeInTheDocument()
  })

  /**
   * Esto es lo que FE-4 necesita y lo que el 422 del backend hace: no "hay un
   * error en los porcentajes" sino "el error esta en **este** renglon".
   */
  test('un renglon mal escrito se marca en su renglon y no en el total', async () => {
    conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/porcentajes/i))
    await usuario.type(await screen.findByLabelText(/porcentaje de ana/i), '50')
    await usuario.type(screen.getByLabelText(/porcentaje de bruno/i), '50.005')

    expect(screen.getByLabelText(/porcentaje de bruno/i)).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText(/porcentaje de ana/i)).not.toHaveAttribute('aria-invalid', 'true')
    // Y no dice "faltan 49,995 puntos", que manda a corregir el renglon de Ana.
    expect(screen.queryByText(/faltan/i)).not.toBeInTheDocument()
  })

  test('manda el porcentaje como texto', async () => {
    const pedidos = conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/porcentajes/i))
    await usuario.type(await screen.findByLabelText(/porcentaje de ana/i), '33,33')
    await usuario.type(screen.getByLabelText(/porcentaje de bruno/i), '66,67')
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    await waitFor(() => expect(alta(pedidos)).toBeDefined())
    // Texto y no numero, y con punto: el dominio lo parsea con sus reglas, y un
    // `number` ya habria perdido la diferencia entre "33.33" y
    // "33.330000000000004".
    expect(alta(pedidos)?.cuerpo).toMatchObject({
      split_mode: 'percentage',
      shares: [
        { membership_id: ANA, percentage: '33.33' },
        { membership_id: BRUNO, percentage: '66.67' },
      ],
    })
  })
})

describe('gasto | el monto que escribe la persona', () => {
  test('un monto ambiguo se nombra como ambiguo y no sale a la red', async () => {
    const pedidos = conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await usuario.type(await screen.findByLabelText(/descripción/i), 'Nafta')
    await usuario.type(screen.getByLabelText(/^monto/i), '1.500')
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    const aviso = await screen.findByRole('alert')
    expect(aviso).toHaveTextContent(/ambiguo/i)
    expect(aviso).toHaveTextContent(/1500/)
    expect(screen.getByLabelText(/^monto/i)).toHaveAttribute('aria-invalid', 'true')
    expect(alta(pedidos)).toBeUndefined()
  })

  test('el formato local sin ambiguedad entra', async () => {
    const pedidos = conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await usuario.type(await screen.findByLabelText(/descripción/i), 'Cabaña')
    await usuario.type(screen.getByLabelText(/^monto/i), '1.234,56')
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    await waitFor(() => expect(alta(pedidos)).toBeDefined())
    expect(alta(pedidos)?.cuerpo).toMatchObject({ amount_cents: 123456 })
  })
})

describe('gasto | lo que contesta el backend', () => {
  test('el 422 del conjunto se muestra en el bloque del reparto', async () => {
    conFormulario({
      estado: 422,
      cuerpo: {
        errors: [{ field: 'shares', rule: 'no_cierra', message: 'faltan $120,00' }],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    // El mensaje del backend dice cuanto falta: se muestra tal cual, porque
    // reescribirlo pierde el monto.
    expect(await screen.findByRole('alert')).toHaveTextContent(/faltan \$120,00/)
  })

  test('el 422 de un renglon marca ese renglon', async () => {
    conFormulario({
      estado: 422,
      cuerpo: {
        errors: [
          {
            field: 'shares[1].percentage',
            rule: 'decimales',
            message: 'ese porcentaje tiene tres decimales',
          },
        ],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/porcentajes/i))
    await usuario.type(await screen.findByLabelText(/porcentaje de ana/i), '50')
    await usuario.type(screen.getByLabelText(/porcentaje de bruno/i), '50')
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    // `shares[1]` es Bruno: el indice del error del backend es el de la lista
    // que mando el formulario, y marcar el renglon equivocado es peor que no
    // marcar ninguno.
    await waitFor(() =>
      expect(screen.getByLabelText(/porcentaje de bruno/i)).toHaveAttribute('aria-invalid', 'true')
    )
    expect(screen.getByLabelText(/porcentaje de ana/i)).not.toHaveAttribute('aria-invalid', 'true')
  })

  test('el 400 del monto se muestra en el monto', async () => {
    conFormulario({
      estado: 400,
      cuerpo: {
        errors: [
          { field: 'amount_cents', rule: 'withoutDecimals', message: 'el monto va en centavos' },
        ],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    await waitFor(() =>
      expect(screen.getByLabelText(/^monto/i)).toHaveAttribute('aria-invalid', 'true')
    )
  })

  test('un grupo cerrado lo dice con sus palabras', async () => {
    conFormulario({
      estado: 409,
      cuerpo: {
        errors: [{ rule: 'group_closed', message: 'El grupo esta cerrado' }],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/cerrado/i)
  })

  test('con el gasto cargado vuelve al grupo', async () => {
    conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    // Volver al grupo es donde se ve el efecto: los saldos cambiaron.
    expect(await screen.findByRole('heading', { name: 'Finde en la costa' })).toBeInTheDocument()
  })

  test('los saldos del grupo se vuelven a pedir', async () => {
    const pedidos = conFormulario()

    // Este caso arranca **en la pantalla del grupo**, y no en el formulario: con
    // la cache vacia, volver al grupo pide los saldos igual y el test no
    // distinguiria invalidar de no invalidar. El riesgo real es el otro: la
    // pantalla ya tenia los saldos cargados de antes del gasto.
    montar(<App />, { ruta: `/grupos/${ID}` })
    const usuario = userEvent.setup()
    await screen.findByRole('heading', { name: 'Finde en la costa' })
    await usuario.click(screen.getByRole('link', { name: /cargar un gasto/i }))
    await completarBase(usuario)
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))
    await screen.findByRole('heading', { name: 'Finde en la costa' })

    // Sin invalidar la cache, la pantalla del grupo muestra los saldos de antes
    // del gasto: el numero que la persona acaba de cambiar es justo el que no
    // se actualiza.
    await waitFor(() =>
      expect(
        pedidos.filter((p) => p.ruta === `/api/v1/groups/${ID}/balances`).length
      ).toBeGreaterThanOrEqual(2)
    )
  })
})

/**
 * Estos dos casos salieron de dos mutantes que sobrevivieron a todo lo de
 * arriba, y los dos son el mismo descuido: los tests siempre completaban **los
 * dos** renglones, asi que la lista que se envia coincidia con la lista de
 * integrantes y nada distinguia una de la otra.
 */
describe('gasto | cuando no se completan todos los renglones', () => {
  test('un renglon vacio no se manda como cero', async () => {
    const pedidos = conFormulario()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/montos exactos/i))
    await usuario.type(await screen.findByLabelText(/monto de ana/i), '30000')

    // Ana paga todo y Bruno no participa: el reparto cierra igual. Mandar a
    // Bruno con 0 seria un 422 del backend, que pide al menos un centavo por
    // parte.
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    await waitFor(() => expect(alta(pedidos)).toBeDefined())
    expect(alta(pedidos)?.cuerpo).toMatchObject({
      shares: [{ membership_id: ANA, amount_cents: 3000000 }],
    })
  })

  test('el 422 de un renglon se pinta en el renglon que se envio', async () => {
    const pedidos = conFormulario({
      estado: 422,
      cuerpo: {
        errors: [
          { rule: 'share_invalida', field: 'shares[0].amount_cents', message: 'Esa parte no va.' },
        ],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await completarBase(usuario)
    await usuario.click(screen.getByLabelText(/montos exactos/i))
    // Solo Bruno: `shares[0]` es **Bruno**, aunque sea el segundo integrante del
    // grupo. El indice del backend cuenta sobre la lista que se envio.
    await usuario.type(await screen.findByLabelText(/monto de bruno/i), '30000')
    await usuario.click(screen.getByRole('button', { name: /cargar el gasto/i }))

    await waitFor(() => expect(alta(pedidos)).toBeDefined())
    await waitFor(() =>
      expect(screen.getByLabelText(/monto de bruno/i)).toHaveAttribute('aria-invalid', 'true')
    )
    expect(screen.getByLabelText(/monto de ana/i)).not.toHaveAttribute('aria-invalid', 'true')
  })
})

/**
 * ING-5 — el reparto que el grupo ya usa para esta clase de gasto.
 *
 * Dos decisiones que estos tests fijan, y que son el ticket entero:
 *
 * 1. **Se ofrece, no se aplica.** Cambiar el reparto solo, aunque la costumbre
 *    sea clarisima, es mover plata de lugar sin que nadie lo pida; y el que
 *    carga el gasto puede no mirar el bloque del reparto si cree que ya esta.
 * 2. **Se dice en que se basa.** "Lo repartiste asi en 3 gastos de nafta" se
 *    puede discutir; una sugerencia sin su razon solo se puede creer. Es
 *    ademas lo unico que distingue una costumbre firme de un unico gasto
 *    suelto que casualmente quedo primero.
 */

const SUGERENCIA_NAFTA = {
  sugerencia: {
    participantes: [{ membership_id: ANA, display_name: 'Ana' }],
    base: 'descripcion',
    sobre_cuantos_gastos: 3,
  },
}

describe('gasto | la sugerencia de reparto (ING-5)', () => {
  test('ofrece el reparto de siempre, diciendo en cuantos gastos se basa', async () => {
    conFormulario(undefined, {
      [`GET /api/v1/groups/${ID}/expenses/suggestion`]: { estado: 200, cuerpo: SUGERENCIA_NAFTA },
    })
    montar(<App />, { ruta: RUTA })

    const oferta = await screen.findByText(/repartiste.*3 gastos/i)
    expect(oferta).toBeInTheDocument()
    // Con el nombre adentro: "el reparto de siempre" no dice a quien incluye.
    expect(oferta).toHaveTextContent(/ana/i)
  })

  test('no se aplica sola: el reparto no cambia hasta que alguien lo pide', async () => {
    conFormulario(undefined, {
      [`GET /api/v1/groups/${ID}/expenses/suggestion`]: { estado: 200, cuerpo: SUGERENCIA_NAFTA },
    })
    montar(<App />, { ruta: RUTA })

    await screen.findByText(/repartiste/i)
    // La sugerencia deja a Bruno afuera. Mientras no se acepte, Bruno sigue
    // participando: cambiarlo solo seria mover plata sin que nadie lo pida.
    expect(screen.getByRole('checkbox', { name: /bruno/i })).toBeChecked()
  })

  test('al usarla, participan los sugeridos y solo ellos', async () => {
    const usuario = userEvent.setup()
    conFormulario(undefined, {
      [`GET /api/v1/groups/${ID}/expenses/suggestion`]: { estado: 200, cuerpo: SUGERENCIA_NAFTA },
    })
    montar(<App />, { ruta: RUTA })

    await usuario.click(await screen.findByRole('button', { name: /usar ese reparto/i }))

    expect(screen.getByRole('checkbox', { name: /ana/i })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /bruno/i })).not.toBeChecked()
  })

  test('sin costumbres todavia no se ofrece nada', async () => {
    conFormulario()
    montar(<App />, { ruta: RUTA })

    await screen.findByRole('heading', { name: /cargar un gasto/i })
    // Un grupo nuevo: inventar una sugerencia ahi seria inventar el reparto.
    expect(screen.queryByRole('button', { name: /usar ese reparto/i })).not.toBeInTheDocument()
  })

  test('se vuelve a preguntar con la descripcion escrita, al salir del campo', async () => {
    const usuario = userEvent.setup()
    const pedidos = conFormulario(undefined, {
      [`GET /api/v1/groups/${ID}/expenses/suggestion?descripcion=Nafta%20de%20la%20vuelta`]: {
        estado: 200,
        cuerpo: SUGERENCIA_NAFTA,
      },
    })
    montar(<App />, { ruta: RUTA })

    await usuario.type(await screen.findByLabelText(/descripción/i), 'Nafta de la vuelta')
    // Al salir del campo y no en cada tecla: una consulta por letra son veinte
    // pedidos para una respuesta que solo cambia cuando la frase esta entera.
    await usuario.tab()

    expect(await screen.findByText(/repartiste.*3 gastos/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(
        pedidos.filter((p) => p.ruta.includes('/expenses/suggestion?descripcion=')).length
      ).toBe(1)
    })
  })

  test('con montos exactos no se ofrece: ahi el reparto no es un conjunto', async () => {
    const usuario = userEvent.setup()
    conFormulario(undefined, {
      [`GET /api/v1/groups/${ID}/expenses/suggestion`]: { estado: 200, cuerpo: SUGERENCIA_NAFTA },
    })
    montar(<App />, { ruta: RUTA })

    await screen.findByText(/repartiste/i)
    await usuario.click(screen.getByLabelText(/montos exactos/i))

    /**
     * El historial dice **quienes** participaron, no cuanto puso cada uno. En
     * modo exacto o por porcentajes, aplicar un conjunto de participantes no
     * completa nada y deja la cuenta sin cerrar: la sugerencia no tiene que
     * aparecer donde no puede ayudar.
     */
    expect(screen.queryByRole('button', { name: /usar ese reparto/i })).not.toBeInTheDocument()
  })
})
