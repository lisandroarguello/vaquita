import { defineConfig } from '@adonisjs/core/bodyparser'

const bodyParserConfig = defineConfig({
  /**
   * The bodyparser middleware will parse the request body
   * for the following HTTP methods.
   */
  allowedMethods: ['POST', 'PUT', 'PATCH', 'DELETE'],

  /**
   * Config for the "application/x-www-form-urlencoded"
   * content-type parser
   */
  form: {
    convertEmptyStringsToNull: true,
    types: ['application/x-www-form-urlencoded'],
  },

  /**
   * Config for the JSON parser
   */
  json: {
    /**
     * ING-3. El valor por omision de Adonis para el parser de JSON es 1 MB, y
     * una foto de ticket en base64 pasa ese limite sin esfuerzo: 3,75 MiB de
     * bytes —el tope del tercero— son 5 MB de base64. Con 1 MB, una foto normal
     * se come un 413 del body parser **antes** de llegar al validador, y el
     * mensaje que ve la persona no dice nada util.
     *
     * 6 MB: los 5 del base64 mas el margen del prefijo de data-url y el resto
     * del JSON. El tope de verdad lo pone el validador, que puede explicar que
     * paso; este numero solo tiene que no estorbarle.
     */
    limit: '6mb',
    convertEmptyStringsToNull: true,
    types: [
      'application/json',
      'application/json-patch+json',
      'application/vnd.api+json',
      'application/csp-report',
    ],
  },

  /**
   * Config for the "multipart/form-data" content-type parser.
   * File uploads are handled by the multipart parser.
   */
  multipart: {
    /**
     * Enabling auto process allows bodyparser middleware to
     * move all uploaded files inside the tmp folder of your
     * operating system
     */
    autoProcess: true,
    convertEmptyStringsToNull: true,
    processManually: [],

    /**
     * Maximum limit of data to parse including all files
     * and fields
     */
    limit: '20mb',
    types: ['multipart/form-data'],
  },
})

export default bodyParserConfig
