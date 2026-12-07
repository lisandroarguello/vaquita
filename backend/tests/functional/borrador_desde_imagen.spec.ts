import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'

/**
 * ING-3 por HTTP — `POST /api/v1/drafts/image`.
 *
 * Lo mismo que el de texto y por el mismo motivo: la tuberia ya esta cubierta
 * por `tests/unit/`, y aca se verifica solo lo que se ve del lado de HTTP. Con
 * una adicion propia del ticket: **que la imagen se rechace por lo que dicen
 * sus bytes y no por lo que declara el cliente**, que es la decision central de
 * `app/ingesta/imagen.ts` y la que mas facil se desarma sin un test que la
 * sostenga.
 *
 * **Lo que estos casos hacen cuando hay clave en el entorno, medido y no
 * supuesto:** los dos que mandan un PNG valido de diez bytes llegan hasta la
 * API, que rechaza esa imagen con un 400, y la respuesta vuelve como 200
 * degradado con `motivo: "red"`. Son dos llamadas rechazadas sin consumir
 * tokens, y lo que los casos afirman —200 y la forma del cuerpo— vale igual con
 * clave y sin clave. Ninguno depende de que un modelo lea nada.
 */

const CLAVE = 'una-clave-de-prueba-larga'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]).toString(
  'base64'
)

async function limpiar() {
  await db.rawQuery(
    `DELETE FROM auth_access_tokens WHERE tokenable_id IN
       (SELECT id FROM users WHERE email LIKE '%@imagen.example')`
  )
  await db.rawQuery(`DELETE FROM users WHERE email LIKE '%@imagen.example'`)
}

async function conSesion(client: any) {
  const r = await client.post('/api/v1/auth/signup').json({
    email: 'ana@imagen.example',
    password: CLAVE,
    display_name: 'Ana',
  })
  return r.body().token.value as string
}

test.group('ING-3 | el endpoint de borrador por imagen', (group) => {
  group.each.setup(() => limpiar())
  group.each.teardown(() => limpiar())

  test('sin sesion no se puede: una imagen cuesta mas que un texto', async ({ client }) => {
    const r = await client.post('/api/v1/drafts/image').json({ imagen_base64: PNG })
    r.assertStatus(401)
  })

  test('sin imagen o con la imagen vacia: 422 con la forma de error del proyecto', async ({
    client,
    assert,
  }) => {
    const token = await conSesion(client)
    for (const cuerpo of [{}, { imagen_base64: '' }]) {
      const r = await client.post('/api/v1/drafts/image').json(cuerpo).bearerToken(token)
      r.assertStatus(422)
      assert.isArray(r.body().errors)
      assert.isString(r.body().errors[0].message)
    }
  })

  test('un pdf se rechaza con 422 y dice que el tipo no sirve', async ({ client, assert }) => {
    const token = await conSesion(client)
    const pdf = Buffer.from('%PDF-1.7\n').toString('base64')
    const r = await client
      .post('/api/v1/drafts/image')
      .json({ imagen_base64: pdf })
      .bearerToken(token)
    r.assertStatus(422)
    assert.match(r.body().errors[0].message, /formato|tipo|png|jpe?g/i)
  })

  test('el 422 de la imagen invalida nombra el campo, para que la pantalla sepa donde mostrarlo', async ({
    client,
    assert,
  }) => {
    const token = await conSesion(client)
    const pdf = Buffer.from('%PDF-1.7\n').toString('base64')
    const r = await client
      .post('/api/v1/drafts/image')
      .json({ imagen_base64: pdf })
      .bearerToken(token)
    assert.equal(r.body().errors[0].field, 'imagen_base64')
  })

  test('una imagen valida nunca contesta 500, con clave o sin clave', async ({
    client,
    assert,
  }) => {
    // Es ING-6 y es la razon del ticket: sin clave contesta 200 degradado con
    // `sin_proveedor`; con clave, 200 con lo que el modelo haya podido leer.
    // Las dos cosas son 200, y por eso este test vale en las dos maquinas.
    const token = await conSesion(client)
    const r = await client
      .post('/api/v1/drafts/image')
      .json({ imagen_base64: PNG })
      .bearerToken(token)
    r.assertStatus(200)
    assert.property(r.body(), 'degradado')
    assert.property(r.body(), 'enmascarado')
  })

  test('la respuesta avisa que la entrada no se pudo filtrar', async ({ client, assert }) => {
    // Lo que distingue a este endpoint del de texto para quien lo consume: una
    // foto sale sin pasar por ING-7, y el cliente tiene que poder decirlo.
    const token = await conSesion(client)
    const r = await client
      .post('/api/v1/drafts/image')
      .json({ imagen_base64: PNG })
      .bearerToken(token)
    assert.isFalse(r.body().entrada_filtrada)
  })

  test('el de texto sigue diciendo que si filtro la entrada', async ({ client, assert }) => {
    // El contrapeso: si el campo quedara en false para los dos, no distinguiria
    // nada y la pantalla mostraria el aviso siempre.
    const token = await conSesion(client)
    const r = await client
      .post('/api/v1/drafts/text')
      .json({ texto: 'Compre en el super 15450,00' })
      .bearerToken(token)
    r.assertStatus(200)
    assert.isTrue(r.body().entrada_filtrada)
  })
})

test.group('ING-3 | una foto de verdad pesa, y tiene que entrar', (group) => {
  group.each.setup(() => limpiar())
  group.each.teardown(() => limpiar())

  test('una imagen de 1,5 MB no se come un 413 del body parser', async ({ client, assert }) => {
    /**
     * Esto no es paranoia: el parser de JSON de Adonis corta en 1 MB por
     * omision, y una foto de ticket pasa ese limite sin esfuerzo. Con el valor
     * de fabrica este test daba 413 —la peticion ni llegaba al controlador—, y
     * el sintoma en produccion habria sido "elegi la foto y no pasa nada", con
     * los tests de la tuberia todos en verde porque ninguno manda bytes.
     *
     * El tamaño se elige por encima de ese 1 MB y bien por debajo del tope, que
     * es lo que mide el limite del parser y no el de la aplicacion.
     */
    const token = await conSesion(client)
    /**
     * Los bytes son grandes pero **no** son una imagen, a proposito: lo que se
     * esta midiendo es si el pedido **llega** al controlador, y la prueba de que
     * llego es el 422 de `leerImagen`. Mandar un PNG valido de 1,5 MB probaria
     * lo mismo y encima subiria dos megas a la API del modelo en cada corrida.
     */
    const grande = Buffer.alloc(1_500_000, 0x41).toString('base64')
    assert.isAbove(grande.length, 1_000_000)

    const r = await client
      .post('/api/v1/drafts/image')
      .json({ imagen_base64: grande })
      .bearerToken(token)
    assert.notEqual(r.status(), 413, 'el body parser rechazo la foto antes del controlador')
    r.assertStatus(422)
  })
})
