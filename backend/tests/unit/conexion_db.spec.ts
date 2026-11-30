import { test } from '@japa/runner'
import { conexionDe } from '#infra/conexion_db'

/**
 * La configuracion de la conexion, que es lo primero que se rompe en un deploy.
 *
 * Estos tests no prueban que la base conteste: prueban que **a donde se intenta
 * conectar** sale del entorno que da la plataforma. Es el error con el que se
 * pierde la primera tarde de deploy —el servicio arranca, busca `localhost` y
 * el log habla de una IP que nadie configuro— y es un error que se puede fijar
 * sin levantar nada.
 */
test.group('conexion a la base', () => {
  test('con DATABASE_URL se conecta ahi, y no a localhost', ({ assert }) => {
    const conexion = conexionDe({
      DATABASE_URL: 'postgres://usuario:clave@ep-algo.neon.tech/vaquita',
      // Las cinco sueltas pueden seguir con los valores de ejemplo: en la
      // plataforma la que existe de verdad es la URL.
      DB_HOST: '127.0.0.1',
      DB_PORT: 5433,
      DB_USER: 'vaquita',
      DB_DATABASE: 'vaquita',
      NODE_ENV: 'production',
    })

    assert.deepEqual(conexion, {
      connectionString: 'postgres://usuario:clave@ep-algo.neon.tech/vaquita',
      ssl: { rejectUnauthorized: false },
    })
  })

  test('en desarrollo la URL no pide TLS', ({ assert }) => {
    // El contenedor local no ofrece TLS, y pedirlo rompe la conexion.
    const conexion = conexionDe({
      DATABASE_URL: 'postgres://vaquita:vaquita@127.0.0.1:5433/vaquita',
      NODE_ENV: 'development',
    })

    assert.deepEqual(conexion, {
      connectionString: 'postgres://vaquita:vaquita@127.0.0.1:5433/vaquita',
    })
  })

  test('sin DATABASE_URL usa las cinco variables sueltas', ({ assert }) => {
    const conexion = conexionDe({
      DB_HOST: '127.0.0.1',
      DB_PORT: 5433,
      DB_USER: 'vaquita',
      DB_PASSWORD: 'vaquita',
      DB_DATABASE: 'vaquita',
      NODE_ENV: 'development',
    })

    assert.deepEqual(conexion, {
      host: '127.0.0.1',
      port: 5433,
      user: 'vaquita',
      password: 'vaquita',
      database: 'vaquita',
    })
  })

  test('una DATABASE_URL vacia no cuenta como definida', ({ assert }) => {
    // Una variable declarada y sin valor es lo que deja un panel de
    // configuracion a medio llenar. Tomarla como valida intenta conectarse a
    // la cadena vacia y el error no nombra el problema.
    const conexion = conexionDe({
      DATABASE_URL: '   ',
      DB_HOST: '127.0.0.1',
      DB_PORT: 5433,
      DB_USER: 'vaquita',
      DB_DATABASE: 'vaquita',
    })

    assert.property(conexion, 'host')
  })

  test('sin nada configurado falla diciendo que falta', ({ assert }) => {
    // No cae a `localhost` por omision: ese default es el que convierte un
    // error de configuracion en media tarde de buscar por que el contenedor se
    // conecta a si mismo.
    assert.throws(
      () => conexionDe({ NODE_ENV: 'production' }),
      /DATABASE_URL.*DB_HOST|DB_HOST.*DATABASE_URL/
    )
  })

  test('el puerto por omision es el de Postgres, no el del contenedor local', ({ assert }) => {
    const conexion = conexionDe({ DB_HOST: 'db.interno', DB_USER: 'u', DB_DATABASE: 'd' })

    // 5432. El 5433 es una particularidad del contenedor de desarrollo, elegido
    // para no chocar con un Postgres instalado en la maquina.
    assert.deepInclude(conexion, { port: 5432 })
  })
})
