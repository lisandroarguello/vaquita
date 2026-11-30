/**
 * Como se arma la conexion a Postgres a partir del entorno.
 *
 * Existe como funcion pura y aparte de `config/database.ts` por una razon
 * concreta: es el pedazo de configuracion que **solo se ejecuta en el entorno
 * publicado**, donde un error no se descubre hasta que la aplicacion no
 * arranca y el log dice "connect ECONNREFUSED 127.0.0.1:5432". Separada se
 * puede probar con una tabla de casos sin levantar nada.
 *
 * Las dos formas que hay que aceptar:
 *
 * - **`DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_DATABASE`**, que
 *   es lo que usa el contenedor de desarrollo y el CI.
 * - **`DATABASE_URL`**, que es lo unico que dan Neon, Railway y Render. Si solo
 *   se leyeran las cinco variables sueltas, el servicio publicado se conectaria
 *   a `localhost` y no arrancaria.
 *
 * `DATABASE_URL` gana cuando esta: en la plataforma es la que existe de verdad,
 * y las cinco sueltas pueden quedar con los valores de ejemplo.
 */

export interface Entorno {
  DATABASE_URL?: string
  DB_HOST?: string
  DB_PORT?: number
  DB_USER?: string
  DB_PASSWORD?: string
  DB_DATABASE?: string
  NODE_ENV?: string
}

/** Lo que `pg` acepta como `connection`: una cadena con `ssl`, o los campos. */
export type Conexion =
  | { connectionString: string; ssl?: { rejectUnauthorized: boolean } }
  | {
      host: string
      port: number
      user: string
      password?: string
      database: string
    }

export function conexionDe(entorno: Entorno): Conexion {
  const url = entorno.DATABASE_URL?.trim()

  if (url !== undefined && url !== '') {
    return {
      connectionString: url,
      /**
       * TLS solo en produccion, y `rejectUnauthorized: false`.
       *
       * No es una concesion alegre: los Postgres gestionados (Neon, Railway)
       * presentan certificados firmados por una CA propia que no esta en el
       * almacen del contenedor, asi que la verificacion falla aunque la
       * conexion sea la correcta. La alternativa real es montar el certificado
       * de cada proveedor en la imagen; para un proyecto que se evalua una vez
       * y cuya base es descartable, el costo no se paga. **Queda escrito aca
       * para que sea una decision y no un descuido heredado.**
       *
       * En desarrollo y en los tests no hay TLS: el contenedor local no lo
       * ofrece, y pedirlo rompe la conexion.
       */
      ...(entorno.NODE_ENV === 'production' ? { ssl: { rejectUnauthorized: false } } : {}),
    }
  }

  const faltan = (['DB_HOST', 'DB_USER', 'DB_DATABASE'] as const).filter(
    (clave) => entorno[clave] === undefined || entorno[clave] === ''
  )
  if (faltan.length > 0) {
    /**
     * Fallar con un mensaje que dice que falta, y no conectarse a `localhost`
     * por omision. Es el error que se pierde una tarde entera de deploy: la
     * aplicacion arranca, se conecta a una base que no existe y el log habla de
     * `127.0.0.1` en un contenedor donde nadie configuro `127.0.0.1`.
     */
    throw new Error(`Falta como conectarse a la base: defini DATABASE_URL, o ${faltan.join(', ')}`)
  }

  return {
    host: entorno.DB_HOST as string,
    port: entorno.DB_PORT ?? 5432,
    user: entorno.DB_USER as string,
    password: entorno.DB_PASSWORD,
    database: entorno.DB_DATABASE as string,
  }
}
