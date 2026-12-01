import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'

/**
 * ING-2 e ING-6 por HTTP — `POST /api/v1/drafts/text`.
 *
 * Los tests de `tests/unit/` ya cubren la tuberia con proveedores falsos: el
 * filtro, el parseo, los seis motivos de degradacion. Lo que se verifica aca es
 * lo que solo se ve del lado de HTTP y que ningun test unitario puede ver:
 *
 * - que la ruta **exija sesion** (una funcion que cuesta plata por llamada,
 *   abierta, es una factura para cualquiera con curl);
 * - que la validacion de entrada conteste 422 con la forma de error del
 *   proyecto;
 * - que **nunca** conteste 500, que es ING-6 y es la razon del ticket;
 * - y que el filtro de ING-7 corra **incluso cuando no hay proveedor**, que es
 *   el caso real de hoy.
 *
 * No hay un solo caso que llame a un modelo de verdad. Eso es
 * `ingesta_contrato.spec.ts`, que corre a mano con `LLM_TEST=1`.
 */

const CLAVE = 'una-clave-de-prueba-larga'
const CBU = '0170099220000067797470'

/** Si hay clave en el entorno, estos casos llamarian a la API de verdad. */
const HAY_CLAVE = (process.env.ANTHROPIC_API_KEY ?? '').trim() !== ''

async function limpiar() {
  await db.rawQuery(
    `DELETE FROM auth_access_tokens WHERE tokenable_id IN
       (SELECT id FROM users WHERE email LIKE '%@borrador.example')`
  )
  await db.rawQuery(`DELETE FROM users WHERE email LIKE '%@borrador.example'`)
}

async function conSesion(client: any) {
  const r = await client.post('/api/v1/auth/signup').json({
    email: 'ana@borrador.example',
    password: CLAVE,
    display_name: 'Ana',
  })
  return r.body().token.value as string
}

test.group('ING-2 | el endpoint de borrador por texto', (group) => {
  group.each.setup(() => limpiar())
  group.each.teardown(() => limpiar())

  test('sin sesion no se puede: la ingesta cuesta plata por llamada', async ({ client }) => {
    const r = await client.post('/api/v1/drafts/text').json({ texto: 'Compre algo por 1000' })
    r.assertStatus(401)
  })

  test('sin texto, con texto vacio o pasado de largo: 422', async ({ client }) => {
    const token = await conSesion(client)
    for (const cuerpo of [{}, { texto: '' }, { texto: '   ' }, { texto: 'x'.repeat(4001) }]) {
      const r = await client.post('/api/v1/drafts/text').json(cuerpo).bearerToken(token)
      r.assertStatus(422)
      // La forma unica de error del proyecto, tambien aca.
      r.assertBodyContains({ errors: [{}] })
    }
  })

  test('un texto al limite exacto entra', async ({ client }) => {
    // 4.000 es el tope y no "aproximadamente 4.000": el off-by-one de un tope
    // se descubre con el usuario adentro, no antes.
    const token = await conSesion(client)
    const r = await client
      .post('/api/v1/drafts/text')
      .json({ texto: 'x'.repeat(4000) })
      .bearerToken(token)
    r.assertStatus(200)
  })

  test('sin proveedor configurado contesta 200 degradado, no 500', async ({ client, assert }) => {
    const token = await conSesion(client)
    const r = await client
      .post('/api/v1/drafts/text')
      .json({ texto: 'Consumo en COTO por $ 15.450,00' })
      .bearerToken(token)

    r.assertStatus(200)
    const cuerpo = r.body()
    assert.isTrue(cuerpo.degradado)
    assert.equal(cuerpo.motivo, HAY_CLAVE ? cuerpo.motivo : 'sin_proveedor')
    assert.isNull(cuerpo.borrador)
  }).skip(HAY_CLAVE, 'hay ANTHROPIC_API_KEY en el entorno: este caso llamaria a la API de verdad')

  test('el filtro de ING-7 corre aunque no haya proveedor', async ({ client, assert }) => {
    /**
     * El orden de la tuberia, visto desde afuera. Si el filtro corriera despues
     * de la llamada —o adentro del proveedor— este caso no tendria nada que
     * informar, porque no hubo llamada. Que informe `cbu` prueba que el filtro
     * es el **primer** paso y no un paso de la llamada.
     */
    const token = await conSesion(client)
    const r = await client
      .post('/api/v1/drafts/text')
      .json({ texto: `Transferi a ${CBU} por el super` })
      .bearerToken(token)

    r.assertStatus(200)
    assert.deepEqual(r.body().enmascarado, ['cbu'])
    // Y el dato no vuelve en la respuesta: enmascarar y despues devolver el
    // numero en un campo de diagnostico seria deshacerlo en el ultimo paso.
    assert.notInclude(JSON.stringify(r.body()), CBU)
  }).skip(HAY_CLAVE, 'hay ANTHROPIC_API_KEY en el entorno: este caso llamaria a la API de verdad')
})
