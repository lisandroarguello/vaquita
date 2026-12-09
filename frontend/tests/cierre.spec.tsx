import { describe, expect, test } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../src/App'
import { CLAVE } from '../src/auth/token'
import { USUARIO, instalarBackend, montar, respuestaDemorada } from './ayudas'
import type { Manejador, Pedido } from './ayudas'

/**
 * FE-6 — la pantalla de cierre.
 *
 * Es la pantalla donde se ve para que sirvio todo el dominio: el plan minimo de
 * transferencias, y al lado el numero de transferencias que haria alguien a
 * mano. Sin esa comparacion, "3 transferencias" no dice nada; con ella, dice
 * que el grupo se cierra con dos viajes al banco menos.
 *
 * Las dos cosas que esta pantalla no puede hacer mal:
 *
 * 1. **Mostrar un plan que no cierra.** El backend ya se niega (500 sin plan si
 *    `verificarPlan` falla), y la pantalla no puede tener un camino propio que
 *    dibuje transferencias sin ese respaldo: son instrucciones para mover plata.
 * 2. **Registrar dos veces la misma transferencia.** Un doble click sobre "ya
 *    transferi" cobra dos veces y deja a alguien con saldo a favor que nadie le
 *    debe. El backend contesta 409 con el pago que ya existe; la pantalla tiene
 *    que mostrarlo y pedir una confirmacion aparte, no reintentar sola.
 */

const ID = '22222222-2222-4222-8222-222222222222'
const ANA = 'aaaa1111-1111-4111-8111-111111111111'
const BRUNO = 'bbbb2222-2222-4222-8222-222222222222'
const CARO = 'cccc3333-3333-4333-8333-333333333333'

const DETALLE = {
  group: {
    id: ID,
    name: 'Finde en la costa',
    currency: 'ARS',
    status: 'open',
    my_membership_id: ANA,
    my_role: 'member',
  },
  members: [
    { id: ANA, display_name: 'Ana', role: 'member', payout_alias: null, active: true },
    { id: BRUNO, display_name: 'Bruno', role: 'admin', payout_alias: 'bruno.mp', active: true },
    { id: CARO, display_name: 'Caro', role: 'member', payout_alias: null, active: true },
  ],
  totals: { expense_count: 4, expense_total_cents: 9000000, payment_count: 0 },
}

/** Ana le paga a Bruno (que tiene alias) y Caro le paga a Ana (que no tiene). */
const PLAN = {
  currency: 'ARS',
  transfers: [
    {
      from_membership_id: ANA,
      to_membership_id: BRUNO,
      from: 'Ana',
      to: 'Bruno',
      amount_cents: 1200000,
      payout_alias: 'bruno.mp',
    },
    {
      from_membership_id: CARO,
      to_membership_id: ANA,
      from: 'Caro',
      to: 'Ana',
      amount_cents: 450000,
      payout_alias: null,
    },
  ],
  transfer_count: 2,
  naive_transfer_count: 4,
  verified: true,
}

const RUTA = `/grupos/${ID}/cierre`

function conCierre(
  plan: Manejador = { estado: 200, cuerpo: PLAN },
  pago: Manejador = { estado: 201, cuerpo: { payment: { id: 'p1' } } },
  detalle: Manejador = { estado: 200, cuerpo: DETALLE }
) {
  window.localStorage.setItem(CLAVE, 'vaq_token_guardado')
  return instalarBackend({
    'GET /api/v1/me': { estado: 200, cuerpo: { user: USUARIO } },
    [`GET /api/v1/groups/${ID}`]: detalle,
    [`GET /api/v1/groups/${ID}/settlement`]: plan,
    [`POST /api/v1/groups/${ID}/payments`]: pago,
    [`PATCH /api/v1/groups/${ID}/members/${ANA}`]: {
      estado: 200,
      cuerpo: { membership: { id: ANA, display_name: 'Ana', payout_alias: 'ana.mp' } },
    },
  })
}

const pagos = (pedidos: Pedido[]) => pedidos.filter((p) => p.metodo === 'POST')

/** La fila de una transferencia, por lo que dice: "Ana le paga a Bruno". */
const fila = (de: string, para: string) =>
  screen.getByRole('listitem', { name: new RegExp(`${de}.*${para}`, 'i') })

describe('cierre | el plan', () => {
  test('mientras carga no muestra ningun plan', async () => {
    const demorada = respuestaDemorada()
    conCierre(demorada.manejador)

    montar(<App />, { ruta: RUTA })

    // El texto propio de esta pantalla, no cualquier `role="status"`: medido,
    // el gate de sesion de FE-1 tambien dibuja uno que dice "Cargando tu
    // sesion", y una asercion mas laxa se ponia verde con **ese** elemento —
    // tanto con el gate puesto como sin el.
    expect(await screen.findByText(/calculando cómo cierra/i)).toBeInTheDocument()
    // Ni una transferencia a medias: el plan se muestra entero o no se muestra.
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)

    demorada.responder({ estado: 200, cuerpo: PLAN })
    expect(await screen.findByRole('listitem', { name: /ana.*bruno/i })).toBeInTheDocument()
  })

  test('dice cuantas transferencias se ahorran, no solo cuantas hay', async () => {
    conCierre()

    montar(<App />, { ruta: RUTA })

    // "2 transferencias" solo no dice nada. Lo que dice algo es "2 en vez de 4".
    const resumen = await screen.findByRole('status', { name: /transferencias/i })
    expect(resumen).toHaveTextContent(/2/)
    expect(resumen).toHaveTextContent(/4/)
  })

  test('cada transferencia dice quien le paga a quien, y cuanto', async () => {
    conCierre()

    montar(<App />, { ruta: RUTA })
    await screen.findByRole('listitem', { name: /ana.*bruno/i })

    expect(fila('Ana', 'Bruno')).toHaveTextContent(/12\.000,00/)
    expect(fila('Caro', 'Ana')).toHaveTextContent(/4\.500,00/)
  })

  test('un grupo sin nada que transferir lo dice, y no muestra una lista vacia', async () => {
    conCierre({
      estado: 200,
      cuerpo: { ...PLAN, transfers: [], transfer_count: 0, naive_transfer_count: 0 },
    })

    montar(<App />, { ruta: RUTA })

    expect(await screen.findByText(/no hay nada que transferir/i)).toBeInTheDocument()
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  test('si el backend no pudo verificar el plan, no se muestra ninguna transferencia', async () => {
    conCierre({
      estado: 500,
      cuerpo: {
        errors: [{ rule: 'invariant_violated', message: 'El plan no cierra: sobran 100 centavos' }],
      },
    })

    montar(<App />, { ruta: RUTA })

    // El backend ya se niega a mandar un plan a medias. La pantalla no puede
    // tener un camino propio que dibuje transferencias sin ese respaldo.
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  test('un grupo que no esta disponible no ofrece reintentar', async () => {
    conCierre({ estado: 404, cuerpo: { errors: [{ message: 'El grupo no existe' }] } })

    montar(<App />, { ruta: RUTA })

    expect(await screen.findByText(/no esta disponible|no está disponible/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /probar de nuevo/i })).not.toBeInTheDocument()
  })
})

describe('cierre | el alias de cobro', () => {
  test('el alias se puede copiar sin seleccionarlo a mano', async () => {
    conCierre()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await screen.findByRole('listitem', { name: /ana.*bruno/i })

    // Un alias se transcribe a mano a una app de banco: una letra de menos y la
    // plata va a otra persona.
    await usuario.click(within(fila('Ana', 'Bruno')).getByRole('button', { name: /copiar/i }))

    expect(await navigator.clipboard.readText()).toBe('bruno.mp')
  })

  test('sin alias la transferencia se muestra igual, y avisa que falta', async () => {
    // Una transferencia hacia **otra** persona sin alias: la fila propia tiene
    // su propio caso, porque ahi el alias se puede cargar.
    conCierre({
      estado: 200,
      cuerpo: {
        ...PLAN,
        transfers: [
          {
            from_membership_id: ANA,
            to_membership_id: CARO,
            from: 'Ana',
            to: 'Caro',
            amount_cents: 450000,
            payout_alias: null,
          },
        ],
        transfer_count: 1,
      },
    })

    montar(<App />, { ruta: RUTA })
    const deCaro = await screen.findByRole('listitem', { name: /ana.*caro/i })

    // Ocultarla esconderia una deuda que existe, y el plan dejaria de sumar
    // cero en pantalla. El alias es una comodidad, no un requisito: la plata se
    // puede mover igual preguntandole a la persona.
    expect(deCaro).toHaveTextContent(/4\.500,00/)
    // Un plan de una sola transferencia no dice "1 transferencias".
    const resumen = screen.getByRole('status', { name: /transferencias del plan/i })
    expect(resumen).toHaveTextContent('1 transferencia en vez de')
    expect(resumen).not.toHaveTextContent('1 transferencias')
    expect(deCaro).toHaveTextContent(/no cargó dónde cobrar|no cargo donde cobrar/i)
    expect(within(deCaro).queryByRole('button', { name: /copiar/i })).not.toBeInTheDocument()
  })

  test('si quien cobra sos vos, lo podes cargar ahi mismo', async () => {
    const pedidos = conCierre()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    const deCaro = await screen.findByRole('listitem', { name: /caro.*ana/i })

    // El alias propio no necesita un administrador: es donde a esa persona le
    // entra la plata.
    await usuario.type(within(deCaro).getByLabelText(/dónde cobrás|donde cobras/i), 'ana.mp')
    await usuario.click(within(deCaro).getByRole('button', { name: /guardar/i }))

    await waitFor(() =>
      expect(pedidos.find((p) => p.metodo === 'PATCH')?.cuerpo).toEqual({ payout_alias: 'ana.mp' })
    )
  })

  test('el formulario del alias solo aparece en la fila propia', async () => {
    conCierre()

    montar(<App />, { ruta: RUTA })
    const deCaro = await screen.findByRole('listitem', { name: /caro.*ana/i })
    expect(within(deCaro).getByLabelText(/dónde cobrás|donde cobras/i)).toBeInTheDocument()

    // Caro tambien esta sin alias, pero no es asunto de Ana: en el plan no hay
    // ninguna transferencia hacia Caro, y si la hubiera el alias no es suyo.
    expect(screen.getAllByLabelText(/dónde cobrás|donde cobras/i)).toHaveLength(1)
  })
})

describe('cierre | marcar una transferencia como hecha', () => {
  test('manda los ids y el monto de esa transferencia, no de otra', async () => {
    const pedidos = conCierre()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await screen.findByRole('listitem', { name: /ana.*bruno/i })

    await usuario.click(within(fila('Caro', 'Ana')).getByRole('button', { name: /ya transfer/i }))

    await waitFor(() => expect(pagos(pedidos)).toHaveLength(1))
    expect(pagos(pedidos)[0]?.cuerpo).toEqual({
      from_membership_id: CARO,
      to_membership_id: ANA,
      amount_cents: 450000,
    })
  })

  test('el plan y los saldos se vuelven a pedir despues de registrar', async () => {
    const pedidos = conCierre()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await screen.findByRole('listitem', { name: /ana.*bruno/i })

    await usuario.click(within(fila('Ana', 'Bruno')).getByRole('button', { name: /ya transfer/i }))

    // Registrar un pago cambia el plan entero: puede desaparecer una
    // transferencia, o cambiar de monto. Dejar el plan viejo en pantalla es
    // dejar instrucciones que ya no valen.
    await waitFor(() =>
      expect(
        pedidos.filter((p) => p.ruta === `/api/v1/groups/${ID}/settlement`).length
      ).toBeGreaterThanOrEqual(2)
    )
  })

  test('mientras se registra, el boton de esa fila no se puede volver a tocar', async () => {
    const demorada = respuestaDemorada()
    const pedidos = conCierre({ estado: 200, cuerpo: PLAN }, demorada.manejador)

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await screen.findByRole('listitem', { name: /ana.*bruno/i })

    const boton = within(fila('Ana', 'Bruno')).getByRole('button', { name: /ya transfer/i })
    await usuario.click(boton)

    // El doble click es el riesgo real de esta pantalla, y el 409 del backend es
    // la segunda red: la primera es no mandar el segundo pedido.
    await waitFor(() => expect(boton).toBeDisabled())
    // Un boton deshabilitado no recibe el click: lo que se verifica es que no
    // salio un segundo pedido.
    await usuario.click(boton)
    expect(pagos(pedidos)).toHaveLength(1)

    demorada.responder({ estado: 201, cuerpo: { payment: { id: 'p1' } } })
  })

  test('un pago repetido se muestra y se confirma aparte, no se reintenta solo', async () => {
    const pedidos = conCierre({ estado: 200, cuerpo: PLAN }, (pedido) =>
      (pedido.cuerpo as { allow_duplicate?: boolean }).allow_duplicate === true
        ? { estado: 201, cuerpo: { payment: { id: 'p2' } } }
        : {
            estado: 409,
            cuerpo: {
              errors: [
                {
                  rule: 'duplicate_payment',
                  message: 'Ya hay un pago igual registrado. Si es otro pago distinto, repetilo',
                },
              ],
              existing_payment: { id: 'p1', amount_cents: 1200000 },
            },
          }
    )

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await screen.findByRole('listitem', { name: /ana.*bruno/i })

    await usuario.click(within(fila('Ana', 'Bruno')).getByRole('button', { name: /ya transfer/i }))

    const aviso = await screen.findByRole('alert')
    expect(aviso).toHaveTextContent(/ya hay un pago igual/i)
    // Reintentar solo con `allow_duplicate` seria cobrar dos veces en silencio,
    // que es exactamente lo que el 409 vino a evitar.
    expect(pagos(pedidos)).toHaveLength(1)

    await usuario.click(screen.getByRole('button', { name: /es otro pago|registrarlo igual/i }))

    await waitFor(() => expect(pagos(pedidos)).toHaveLength(2))
    expect(pagos(pedidos)[1]?.cuerpo).toMatchObject({ allow_duplicate: true })
  })

  test('a quien no puede registrar el pago se le dice eso, y no se le ofrece repetir', async () => {
    conCierre({ estado: 200, cuerpo: PLAN }, {
      estado: 403,
      cuerpo: {
        errors: [
          {
            rule: 'forbidden_role',
            message: 'Solo el pagador, el cobrador o un administrador pueden registrar el pago',
          },
        ],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await screen.findByRole('listitem', { name: /ana.*bruno/i })

    await usuario.click(within(fila('Caro', 'Ana')).getByRole('button', { name: /ya transfer/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/administrador/i)
    // Un 403 no mejora insistiendo: repetir el pedido da 403 otra vez.
    expect(
      screen.queryByRole('button', { name: /es otro pago|registrarlo igual/i })
    ).not.toBeInTheDocument()
  })

  test('en un grupo cerrado no se ofrece registrar nada', async () => {
    conCierre({ estado: 200, cuerpo: PLAN }, { estado: 201 }, {
      estado: 200,
      cuerpo: { ...DETALLE, group: { ...DETALLE.group, status: 'closed' } },
    })

    montar(<App />, { ruta: RUTA })
    await screen.findByRole('listitem', { name: /ana.*bruno/i })

    // El backend contesta 409 `group_closed`: ofrecer el boton es ofrecer un
    // error. El plan se sigue viendo, porque es el historial de como quedo.
    expect(screen.queryAllByRole('button', { name: /ya transfer/i })).toHaveLength(0)
    expect(screen.getByText(/cerrado/i)).toBeInTheDocument()
  })
})
