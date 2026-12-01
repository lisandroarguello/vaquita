/*
|--------------------------------------------------------------------------
| Environment variables service
|--------------------------------------------------------------------------
|
| The `Env.create` method creates an instance of the Env service. The
| service validates the environment variables and also cast values
| to JavaScript data types.
|
*/

import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  APP_KEY: Env.schema.string(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']),

  /*
  |----------------------------------------------------------
  | Variables for configuring database connection
  |----------------------------------------------------------
  |
  | Dos formas, y las dos opcionales **a proposito**: el contenedor de
  | desarrollo y el CI definen las cinco sueltas; Neon, Railway y Render dan
  | solo `DATABASE_URL`. Si las cinco siguieran siendo obligatorias, el
  | servicio publicado no pasaria la validacion del entorno y moriria antes de
  | intentar conectarse. Que no falte ninguna de las dos formas lo decide
  | `app/infra/conexion_db.ts`, que falla con un mensaje que las nombra.
  */
  DATABASE_URL: Env.schema.string.optional(),
  DB_HOST: Env.schema.string.optional({ format: 'host' }),
  DB_PORT: Env.schema.number.optional(),
  DB_USER: Env.schema.string.optional(),
  DB_PASSWORD: Env.schema.string.optional(),
  DB_DATABASE: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Semillas
  |----------------------------------------------------------
  |
  | Contrasena de las cuentas de prueba que crea el seeder. Opcional: en
  | desarrollo cae a un default conocido. En un entorno publicado se define,
  | para que la contrasena real no viva en el repositorio.
  */
  SEED_PASSWORD: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | La ingesta (ING-1 a ING-7)
  |----------------------------------------------------------
  |
  | Las tres opcionales, y la clave sobre todo: **sin clave la aplicacion
  | arranca igual** y la ingesta degrada con motivo `sin_proveedor` (ING-6). Si
  | fuera obligatoria, un entorno sin ingesta no pasaria la validacion y el
  | servicio no levantaria por una funcion que ni se usa.
  |
  | `LLM_MODELO` tiene default en el codigo y no aca, para que el default este
  | al lado de donde se usa.
  */
  ANTHROPIC_API_KEY: Env.schema.string.optional(),
  LLM_MODELO: Env.schema.string.optional(),
})
