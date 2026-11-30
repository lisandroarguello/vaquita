import env from '#start/env'
import { defineConfig } from '@adonisjs/lucid'
import { conexionDe } from '#infra/conexion_db'

const dbConfig = defineConfig({
  connection: 'postgres',
  connections: {
    postgres: {
      client: 'pg',
      /**
       * Como se arma esto vive en `app/infra/conexion_db.ts`, que acepta
       * `DATABASE_URL` (lo unico que dan las plataformas) o las cinco
       * variables sueltas (el contenedor local y el CI), y tiene tests.
       */
      connection: conexionDe({
        DATABASE_URL: env.get('DATABASE_URL'),
        DB_HOST: env.get('DB_HOST'),
        DB_PORT: env.get('DB_PORT'),
        DB_USER: env.get('DB_USER'),
        DB_PASSWORD: env.get('DB_PASSWORD'),
        DB_DATABASE: env.get('DB_DATABASE'),
        NODE_ENV: env.get('NODE_ENV'),
      }),
      migrations: {
        naturalSort: true,
        paths: ['database/migrations'],
      },
    },
  },
})

export default dbConfig
