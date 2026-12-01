import { test } from '@japa/runner'
import { filtrarSensible } from '#ingesta/filtro_sensible'

/**
 * ING-7 — el filtro de datos sensibles.
 *
 * Es el pedazo mas testeable de la ingesta: una funcion pura de string a
 * string, sin red, sin modelo y sin base. Y es el que mas importa que este
 * bien, porque **corre dos veces y la primera es antes de llamar al LLM**:
 * filtrar solo la salida significa que el CBU ya viajo a un tercero.
 *
 * El orden de los grupos de este archivo no es casual. Primero lo que **no** se
 * puede dejar pasar, y despues —con la misma cantidad de casos— lo que **no se
 * puede tocar**. Un filtro que enmascara de mas es tan inutilizable como uno
 * que enmascara de menos: si "Cabaña $30.000,00" vuelve del filtro como
 * "Cabaña [tarjeta]", el usuario desactiva la ingesta y no vuelve. Esa es la
 * mitad que los filtros de este tipo suelen no tener.
 */

test.group('ING-7 | lo que no puede salir del sistema', () => {
  test('un CBU de 22 digitos se enmascara', ({ assert }) => {
    const r = filtrarSensible('Transferi a 0170099220000067797470 ayer')
    assert.equal(r.texto, 'Transferi a [cbu] ayer')
    assert.deepEqual(
      r.hallazgos.map((h) => h.clase),
      ['cbu']
    )
  })

  test('un CBU escrito con espacios o guiones tambien', ({ assert }) => {
    assert.equal(filtrarSensible('CBU 0170 0992 2000 0067 7974 70').texto, 'CBU [cbu]')
    assert.equal(filtrarSensible('cbu: 0170-0992-2000-0067-7974-70').texto, 'cbu: [cbu]')
  })

  test('una tarjeta valida por Luhn se enmascara', ({ assert }) => {
    // 4539 1488 0343 6467 — numero de prueba, valido por Luhn y de ningun banco.
    const r = filtrarSensible('Pague con la 4539148803436467')
    assert.equal(r.texto, 'Pague con la [tarjeta]')
  })

  test('una tarjeta en grupos de cuatro tambien', ({ assert }) => {
    assert.equal(filtrarSensible('tarjeta 4539 1488 0343 6467').texto, 'tarjeta [tarjeta]')
  })

  test('un alias bancario detras de su palabra clave se enmascara', ({ assert }) => {
    assert.equal(filtrarSensible('mi alias es ana.perez.mp').texto, 'mi alias es [alias]')
    assert.equal(filtrarSensible('CVU: lucia.gomez.uala').texto, 'CVU: [alias]')
  })

  test('varios datos en el mismo texto, todos', ({ assert }) => {
    const r = filtrarSensible('pasame al 0170099220000067797470 o al alias ana.perez.mp')
    assert.equal(r.texto, 'pasame al [cbu] o al alias [alias]')
    assert.lengthOf(r.hallazgos, 2)
  })

  test('el CBU gana sobre la tarjeta cuando uno contiene al otro', ({ assert }) => {
    /**
     * Los 22 digitos de un CBU contienen subcadenas de 16, y alguna puede pasar
     * Luhn por casualidad. Si la tarjeta se buscara primero, el resultado seria
     * un CBU partido a la mitad: seis digitos reales a la vista y una etiqueta
     * que miente sobre lo que habia. Por eso el orden del filtro es de lo mas
     * especifico a lo mas general, y eso es contrato, no detalle.
     */
    const r = filtrarSensible('0170099220000067797470')
    assert.equal(r.texto, '[cbu]')
    assert.deepEqual(
      r.hallazgos.map((h) => h.clase),
      ['cbu']
    )
  })
})

test.group('ING-7 | lo que no se puede tocar', () => {
  test('un monto con separadores no es una tarjeta', ({ assert }) => {
    const texto = 'Cabaña 5 noches $30.000,00 y la nafta $12.450,50'
    assert.equal(filtrarSensible(texto).texto, texto)
  })

  test('un telefono no es una tarjeta', ({ assert }) => {
    const texto = 'llamalo al 11 2345-6789'
    assert.equal(filtrarSensible(texto).texto, texto)
  })

  test('un numero largo que no pasa Luhn no es una tarjeta', ({ assert }) => {
    // 16 digitos, invalido por Luhn: un numero de pedido, una factura, un codigo.
    const texto = 'pedido 1234567812345678'
    assert.equal(filtrarSensible(texto).texto, texto)
  })

  test('una fecha o un CUIT no se enmascaran', ({ assert }) => {
    const texto = 'el 2026-12-01, CUIT 20-12345678-3'
    assert.equal(filtrarSensible(texto).texto, texto)
  })

  test('una palabra con puntos sin palabra clave adelante no es un alias', ({ assert }) => {
    /**
     * Esta es la decision que hace al filtro usable. Un alias de Argentina son
     * palabras separadas por puntos, que es **exactamente la forma de un
     * dominio, de un archivo y de media descripcion**: "super.chino",
     * "ticket.jpg", "nafta.ida.vuelta". Enmascarar por forma sola convierte
     * cualquier descripcion en [alias].
     *
     * Asi que el alias se enmascara **solo detras de su palabra clave**
     * (alias / cbu / cvu), que es como lo escribe la gente cuando lo esta
     * pasando. El costo esta medido y declarado: un alias suelto, sin ninguna
     * palabra que lo anuncie, pasa el filtro. Se elige ese falso negativo antes
     * que un filtro que nadie deja prendido.
     */
    const texto = 'compre en super.chino y guarde ticket.jpg'
    assert.equal(filtrarSensible(texto).texto, texto)
  })

  test('un mail no se confunde con un alias', ({ assert }) => {
    const texto = 'avisale a ana.perez@vaquita.example'
    assert.equal(filtrarSensible(texto).texto, texto)
  })

  test('el texto vacio y el texto sin nada sensible vuelven iguales', ({ assert }) => {
    assert.equal(filtrarSensible('').texto, '')
    assert.lengthOf(filtrarSensible('').hallazgos, 0)
    assert.equal(filtrarSensible('Supermercado 15000').texto, 'Supermercado 15000')
  })
})

test.group('ING-7 | el filtro es idempotente', () => {
  test('filtrar dos veces da lo mismo que filtrar una', ({ assert }) => {
    /**
     * No es una curiosidad matematica: el filtro **corre dos veces de verdad**,
     * a la entrada y a la salida. Si la segunda pasada tocara lo que dejo la
     * primera —por ejemplo porque `[cbu]` disparara otro patron— el texto que
     * ve el usuario no seria el que vio el modelo.
     */
    const una = filtrarSensible('alias ana.perez.mp y cbu 0170099220000067797470')
    const dos = filtrarSensible(una.texto)
    assert.equal(dos.texto, una.texto)
    assert.lengthOf(dos.hallazgos, 0)
  })
})
