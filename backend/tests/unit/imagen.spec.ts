import { test } from '@japa/runner'
import { leerImagen, TOPE_DE_BYTES } from '#ingesta/imagen'

/**
 * ING-3 — lo que se acepta como imagen antes de mandarsela a un tercero.
 *
 * **El tipo que declara el cliente no se usa para nada, y eso es la mitad del
 * ticket.** Un `content-type` lo escribe quien manda el pedido; creerle es
 * dejar que decida que bytes salen de esta aplicacion hacia una API que cobra.
 * Lo unico que decide es lo que dicen los bytes, que es la unica fuente que el
 * cliente no controla sin fabricar una imagen de verdad.
 *
 * Lo que esta funcion **no** hace: no mira el contenido. Una imagen valida de
 * algo que no es un ticket pasa, y tiene que pasar: lo que hay dibujado lo
 * decide el modelo, y degradar antes de preguntarle seria adivinar.
 */

/** Las cabeceras reales de cada formato, escritas a mano y no copiadas de la libreria. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01])
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const GIF = Buffer.from('GIF89a' + '\u0001\u0002', 'latin1')
const WEBP = Buffer.concat([
  Buffer.from('RIFF', 'latin1'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'latin1'),
])

function enBase64(bytes: Buffer) {
  return bytes.toString('base64')
}

test.group('ING-3 | los formatos que el modelo acepta', () => {
  const casos = [
    { nombre: 'png', bytes: PNG, medio: 'image/png' },
    { nombre: 'jpeg', bytes: JPEG, medio: 'image/jpeg' },
    { nombre: 'gif', bytes: GIF, medio: 'image/gif' },
    { nombre: 'webp', bytes: WEBP, medio: 'image/webp' },
  ]

  for (const caso of casos) {
    test(`${caso.nombre} entra, y el medio sale de los bytes`, ({ assert }) => {
      const r = leerImagen(enBase64(caso.bytes))
      assert.isTrue(r.ok, `${caso.nombre} deberia entrar`)
      if (r.ok) assert.equal(r.imagen.medio, caso.medio)
    })
  }

  test('el medio que sale es el de los bytes, no el que podria declarar el cliente', ({
    assert,
  }) => {
    // Un cliente que jurara "image/png" sobre bytes de jpeg no cambia nada:
    // `leerImagen` no recibe la declaracion. Esto lo deja escrito como test y
    // no solo como comentario, para que nadie le agregue el parametro despues.
    const r = leerImagen(enBase64(JPEG))
    assert.isTrue(r.ok)
    if (r.ok) assert.equal(r.imagen.medio, 'image/jpeg')
  })
})

test.group('ING-3 | lo que no entra', () => {
  test('un pdf no entra, aunque sea un archivo legitimo', ({ assert }) => {
    const pdf = enBase64(Buffer.from('%PDF-1.7\n', 'latin1'))
    const r = leerImagen(pdf)
    assert.isFalse(r.ok)
    if (!r.ok) assert.equal(r.motivo, 'tipo_no_soportado')
  })

  test('texto suelto en base64 no entra', ({ assert }) => {
    const r = leerImagen(enBase64(Buffer.from('esto es un mensaje, no una foto')))
    assert.isFalse(r.ok)
    if (!r.ok) assert.equal(r.motivo, 'tipo_no_soportado')
  })

  test('un WAV no entra, aunque tambien empiece con RIFF', ({ assert }) => {
    // WEBP es un contenedor RIFF, igual que WAV y AVI. Si la firma se mirara
    // solo por el prefijo, un audio pasaria como imagen y el 400 lo daria la
    // API del otro lado, quince segundos y una llamada paga despues.
    const wav = Buffer.concat([
      Buffer.from('RIFF', 'latin1'),
      Buffer.from([0x24, 0x00, 0x00, 0x00]),
      Buffer.from('WAVE', 'latin1'),
    ])
    const r = leerImagen(wav.toString('base64'))
    assert.isFalse(r.ok)
    if (!r.ok) assert.equal(r.motivo, 'tipo_no_soportado')
  })
  test('lo que no es base64 se rechaza como tal, y no como tipo', ({ assert }) => {
    // Importa que los dos motivos sean distintos: "mandaste un archivo que no
    // sirve" y "mandaste algo que ni se puede decodificar" se arreglan de
    // formas distintas del lado del cliente.
    const r = leerImagen('esto no es base64 ni por casualidad !!!')
    assert.isFalse(r.ok)
    if (!r.ok) assert.equal(r.motivo, 'no_es_base64')
  })

  test('vacio se rechaza por vacio', ({ assert }) => {
    const r = leerImagen('')
    assert.isFalse(r.ok)
    if (!r.ok) assert.equal(r.motivo, 'vacia')
  })

  test('una imagen mas grande que el tope no entra', ({ assert }) => {
    const gigante = Buffer.concat([PNG, Buffer.alloc(TOPE_DE_BYTES)])
    const r = leerImagen(enBase64(gigante))
    assert.isFalse(r.ok)
    if (!r.ok) assert.equal(r.motivo, 'demasiado_grande')
  })

  test('una imagen justo en el tope entra: el limite no se corre de lugar', ({ assert }) => {
    // El caso de al lado del anterior. Sin este, un `>=` en vez de un `>`
    // rechazaria imagenes validas y ningun test lo acusaria.
    const justa = Buffer.concat([PNG, Buffer.alloc(TOPE_DE_BYTES - PNG.length)])
    assert.equal(justa.length, TOPE_DE_BYTES)
    const r = leerImagen(enBase64(justa))
    assert.isTrue(r.ok)
  })

  test('el tope se mide en bytes decodificados y no en largo de la cadena', ({ assert }) => {
    // Un base64 pesa 4/3 de los bytes que representa. Medir la cadena dejaria
    // el tope real en tres cuartos del que dice la constante, y nadie lo
    // notaria hasta que una foto normal fuera rechazada.
    const justa = Buffer.concat([PNG, Buffer.alloc(TOPE_DE_BYTES - PNG.length)])
    const texto = enBase64(justa)
    assert.isAbove(texto.length, TOPE_DE_BYTES, 'el base64 tiene que ser mas largo que los bytes')
    assert.isTrue(leerImagen(texto).ok)
  })

  test('el prefijo de data-url se tolera: es lo que entrega un FileReader', ({ assert }) => {
    const r = leerImagen(`data:image/png;base64,${enBase64(PNG)}`)
    assert.isTrue(r.ok)
    if (r.ok) assert.equal(r.imagen.medio, 'image/png')
  })

  test('el prefijo de data-url tampoco decide el tipo', ({ assert }) => {
    const r = leerImagen(`data:image/png;base64,${enBase64(JPEG)}`)
    assert.isTrue(r.ok)
    if (r.ok) assert.equal(r.imagen.medio, 'image/jpeg')
  })
})
